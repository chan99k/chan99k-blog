---
title: "120 VU에서 안정적이던 시스템이 294 VU에서 멈춘 이유 — HikariCP 커넥션 풀 병목 분석"
summary: "Giftify 프로젝트에서 k6 부하테스트를 진행하면서, 정상 운영 범위(120 VU)에서는 모든 SLO를 충족하던 시스템이 VU 294에서 p95 2초를 넘기며 자동 중단되었다. 이 글에서는 Breakpoint Test 결과를 분석하여 첫 번째 병목이 어디였는지, 그리고 1200 VU가 들어왔다면 어떤 순서로 장애가 전파되었을지를 정리한다."
publishedAt: 2026-03-26
category: infra
tags: ["performance", "spring", "k6"]
status: draft
project: giftify
source: "vault:01-Projects/blog/drafts/260326-blog-draft-load-test-bottleneck.md"
---
# 120 VU에서 안정적이던 시스템이 294 VU에서 멈춘 이유

Giftify 프로젝트에서 k6 부하테스트를 진행하면서, 정상 운영 범위(120 VU)에서는 모든 SLO를 충족하던 시스템이 VU 294에서 p95 2초를 넘기며 자동 중단되었다. 이 글에서는 Breakpoint Test 결과를 분석하여 첫 번째 병목이 어디였는지, 그리고 1200 VU가 들어왔다면 어떤 순서로 장애가 전파되었을지를 정리한다.

---

## 테스트 환경

| 항목 | 스펙 |
|------|------|
| App VM | GCP e2-standard-2 (2vCPU / 8GB) |
| Kubernetes | k3s (단일 노드) |
| Application | Spring Boot 4.0.3, Java 25, api-server replica 1 |
| DB | PostgreSQL (StatefulSet, 단일 레플리카) |
| HikariCP | 기본 설정 (maximum-pool-size = 10) |
| k6 VM | GCP e2-medium, 동일 리전 (asia-northeast3-a) |

## 부하 단계별 주요 지표

아래 수치는 모두 Grafana + Prometheus에서 수집한 실제 데이터다.

### Stress Test (120 VU) — 정상 범위

```
RPS:          177.76 req/s
p95:          270.25ms
에러율:        0%

HikariCP Active:  Mean 5.04, Max 10
HikariCP Pending: Max 22
CPU Usage:        Mean 76.3%, Max 100%
GC STW:           Mean 4.11ms, Max 12.9ms
```

120 VU에서는 커넥션 풀이 간헐적으로 포화(Max 10)되지만, pending이 22건 수준으로
짧은 대기 후 금방 해소된다. p95 270ms로 SLO(500ms) 대비 여유가 있다.

### Spike Test (200 VU) — 경고 신호

```
RPS:          94.55 req/s (Dropped iterations: 1,080건)
p95:          1.39s
에러율:        0%

product_search p95: 1.34s (SLO 1s 위반)
cart_add p95:       1.42s
```

VU 200으로 급증하자 product_search의 p95가 1.34s로 SLO를 위반했다.
RPS가 오히려 Stress보다 낮아진 것은 응답 지연으로 iteration이 drop되었기 때문이다.
아직 에러는 0%지만, 시스템이 처리량 한계에 도달하고 있다는 신호다.

### Breakpoint Test (294 VU) — 시스템 중단

```
RPS:          154.65 req/s
p95:          2.01s -> abortOnFail 발동, 자동 중단
에러율:        0%
iterations:   47,684 완료 + 294 중단

HikariCP Active:          Mean 8.63, Max 10 (풀 완전 포화)
HikariCP Pending:         Max 190 (!!!)
Connection Acquire Time:  Max 400ms
CPU Usage:                피크 시 포화
GC STW:                   Mean 9.41ms, Max 19.4ms (Stress 대비 2배)
```

## 첫 번째 병목: HikariCP 커넥션 풀

데이터가 명확하게 알려준다. **DB 커넥션 풀이 가장 먼저 터졌다.**

```
                    Stress(120VU)    Breakpoint(294VU)    비율
HikariCP Active     Mean 5.04        Mean 8.63            1.7x
HikariCP Pending    Max 22           Max 190              8.6x
Conn Acquire Time   (측정 안 됨)      Max 400ms            -
```

풀 사이즈가 10인 상태에서 294 VU의 요청이 몰리니, 190건이 커넥션을 기다리고 있었다.
커넥션을 획득하는 데만 최대 400ms가 걸렸고, 이 대기 시간이 모든 API의 응답 시간에
그대로 더해져 p95가 2초를 넘겼다.

에러율이 0%인 것에 주목하자. 시스템이 "터진" 게 아니라 "느려진" 것이다.
HikariCP의 기본 connectionTimeout은 30초이므로, 요청이 타임아웃으로 실패하기 전에
k6의 abortOnFail(p95 > 2s, 30초 유예)이 먼저 테스트를 중단시켰다.

## 왜 CPU가 아니라 커넥션 풀인가

Stress Test에서 이미 CPU가 Max 100%에 도달했는데, 왜 CPU가 첫 번째 병목이 아닌가?

CPU 포화는 **처리량(RPS)의 상한**을 결정한다. Stress에서 RPS 178이 사실상 이 환경의
CPU 한계다. VU를 더 올려도 RPS가 178을 넘지 못하고 (Breakpoint에서 155로 오히려 하락),
처리 안 된 요청이 커넥션 풀 대기열에 쌓인다.

즉 인과관계는:

```
CPU 포화 (RPS 상한 ~178)
  -> VU 증가해도 RPS는 안 올라감
    -> 초과 요청이 HikariCP 대기열에 적체
      -> Pending 190건, Acquire Time 400ms
        -> 모든 API 응답 시간 증가
          -> p95 2.01s -> abortOnFail
```

CPU는 원인(root cause)이지만, 사용자가 체감하는 증상(symptom)은 커넥션 풀 대기다.
모니터링에서 먼저 경보를 울려야 하는 곳은 **HikariCP Pending**이다.

## 만약 1200 VU가 들어왔다면

294 VU에서 이미 Pending 190건이었으니, 1200 VU면 이런 순서로 장애가 전파된다:

```
1. HikariCP Pending 수백~수천 건
   -> connectionTimeout(30s) 초과
   -> SQLTransientConnectionException 발생
   -> HTTP 500 응답 시작

2. Tomcat 스레드 풀 고갈
   -> 기본 max-threads 200
   -> 모든 스레드가 커넥션 대기 중 블로킹
   -> 새 요청 수용 불가 -> 503 또는 커넥션 거부

3. k3s Pod 수준 장애
   -> liveness probe 실패 (응답 불가)
   -> Pod restart 반복
   -> 재시작 중에도 트래픽 유입 -> 연쇄 장애

4. 클라이언트 타임아웃
   -> 재시도 -> 부하 증폭 (retry storm)
```

핵심은 **커넥션 풀 고갈 → 스레드 풀 고갈 → Pod 장애**라는 연쇄 반응이다.
에러율 0%로 "느려지기만 하던" 시스템이, 임계점을 넘으면 "완전히 멈추는" 시스템으로
전환된다.

## 개선 방향

### 단기: HikariCP 풀 사이즈 조정

현재 기본값 10은 e2-standard-2(2vCPU)에서 보수적이다.
HikariCP 공식 가이드에 따르면 적정 풀 사이즈는:

```
connections = (core_count * 2) + effective_spindle_count
            = (2 * 2) + 1
            = 5 (최소)
```

다만 이건 최소값이고, PostgreSQL이 처리할 수 있는 범위 내에서 20~30으로 올리면
Breakpoint 기준 Pending이 대폭 줄어들 것으로 예상한다.

단, 풀 사이즈를 무작정 올리는 건 PostgreSQL 쪽 max_connections와 메모리 부담을
고려해야 한다. 현재 단일 레플리카 PostgreSQL에서 커넥션 하나당 약 10MB 메모리를
사용하므로, pool size 30이면 300MB다.

### 중기: Read Replica 분리

현재 모든 읽기/쓰기가 단일 PostgreSQL로 간다. 조회 API(product_search, funding_list 등)를
Read Replica로 분리하면 Primary DB의 커넥션 부담이 줄어든다.

Spring에서는 @Transactional(readOnly = true)가 붙은 서비스를 기준으로
AbstractRoutingDataSource로 라우팅할 수 있다. Giftify에서는 이미 조회 서비스와
명령 서비스가 분리되어 있으므로(QueryPaymentService, ConfirmPaymentService 등),
라우팅 기준이 명확하다.

### 장기: HPA + Replica 확장

k3s에 HPA(Horizontal Pod Autoscaler)를 설정해 CPU 사용률 기준으로 Pod를 자동 확장하면,
CPU 포화 자체를 완화할 수 있다. 다만 DB가 단일 레플리카인 상태에서 Pod만 늘리면
커넥션 풀 문제가 다시 발생하므로, Read Replica와 함께 진행해야 한다.

## 정리

| VU | 상태 | 첫 번째 병목 |
|----|------|-------------|
| 120 | 안정 (p95 270ms) | 없음 |
| 200 | 경고 (p95 1.39s, SLO 위반) | CPU 포화 시작 |
| 294 | 중단 (p95 2.01s) | HikariCP Pending 190건 |
| 1200 (추정) | 장애 | 커넥션 타임아웃 -> 스레드 고갈 -> Pod 재시작 |

120 VU에서 "안정적"이었다는 건, 시스템이 튼튼하다는 뜻이 아니라 **아직 병목에 도달하지 않았다**는 뜻이다. Breakpoint Test는 그 병목이 어디인지를 정확히 알려주는 도구다.

이번 테스트로 확인한 건 단순하다:
- **첫 번째 병목은 HikariCP 커넥션 풀** (pool size 10)
- **근본 원인은 CPU 포화** (2vCPU에서 RPS 상한 ~178)
- **개선 우선순위는 풀 사이즈 조정 → Read Replica → HPA**
