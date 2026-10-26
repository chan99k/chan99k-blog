---
title: "docker-compose에서 k3s로: 프로덕션 환경 마이그레이션 실전 가이드"
summary: "EC2 인스턴스에서 docker-compose로 운영하던 선물 펀딩 플랫폼 Giftify를 네이티브 k3s Kubernetes 환경으로 마이그레이션한 경험을 공유한다. 이 글은 단순한 설치 가이드가 아닌, 실제 운영 환경에서 겪은 문제들과 해결 과정을 다룬다."
publishedAt: 2026-02-27
category: infra
tags: ["kubernetes", "k3s", "docker-compose", "devops", "infrastructure", "migration"]
status: draft
project: giftify
source: "vault:01-Projects/blog/260227-BLOG-33-docker-to-k3s-migration.md"
---
## 개요

EC2 인스턴스에서 docker-compose로 운영하던 선물 펀딩 플랫폼 Giftify를 네이티브 k3s Kubernetes 환경으로 마이그레이션한 경험을 공유한다. 이 글은 단순한 설치 가이드가 아닌, 실제 운영 환경에서 겪은 문제들과 해결 과정을 다룬다.

## 왜 마이그레이션이 필요했는가

### docker-compose의 한계

docker-compose는 빠른 프로토타이핑과 개발 환경에는 적합하지만, 프로덕션 운영에서는 다음과 같은 제약이 있었다:

1. **무중단 배포 불가**: `docker-compose down && up`은 항상 다운타임 발생
2. **제한적인 헬스체크**: 단순 healthcheck만 가능, liveness/readiness/startup 분리 불가
3. **수동 복구**: 컨테이너 crash 시 재시작 정책이 단순하고, 자동 복구 로직 부재
4. **확장성 부족**: 수평 확장(replicas)이 제한적이고 로드밸런싱 기능 없음
5. **선언적 관리 어려움**: `.env` 파일과 `docker-compose.yml` 분산, 버전 관리 복잡

### k3s 선택 이유

전통적인 Kubernetes 대신 k3s를 선택한 이유:

- **경량화**: 바이너리 크기 < 70MB, 메모리 사용량 최소화
- **단일 바이너리**: 설치가 간단하고 의존성 없음
- **containerd 내장**: Docker 데몬 불필요, 오버헤드 감소
- **systemd 통합**: EC2 재부팅 시 자동 시작
- **프로덕션 검증**: Rancher Labs의 공식 Kubernetes 배포판

## 아키텍처 변화

### 전환 전: docker-compose

```
EC2 t3.large (8GB RAM)
├── docker-compose
│   ├── api-server:8080 (직접 빌드)
│   ├── postgres:5432 (Docker Volume)
│   ├── redis:6379
│   ├── prometheus:9090
│   └── grafana:3000
└── 포트 직접 노출
```

**문제점:**
- 모든 포트가 호스트에 직접 노출
- 환경별 설정이 `.env` 파일로만 관리
- 롤링 업데이트 불가능
- 컨테이너 간 네트워크 격리 부족

### 전환 후: k3s + Kustomize

```
EC2 t3.large (8GB RAM)
├── k3s (systemd service)
│   ├── Traefik Ingress (포트 80/443)
│   ├── Namespace: giftify
│   │   ├── api-server (GHCR 이미지)
│   │   ├── postgres (StatefulSet + 10Gi PVC)
│   │   ├── redis
│   │   ├── redpanda (Kafka 호환)
│   │   ├── prometheus
│   │   ├── grafana
│   │   └── cloudflared (Tunnel)
│   └── kustomize overlays (dev/prod 분리)
└── Cloudflare Tunnel (인바운드 포트 불필요)
```

**개선 효과:**
- 무중단 롤링 업데이트 (`kubectl rollout`)
- 선언적 설정 관리 (Kustomize base/overlay)
- Traefik L7 라우팅으로 단일 엔드포인트
- Startup Probe로 긴 기동 시간 대응 (최대 10분)
- Cloudflare Tunnel로 인바운드 포트 폐쇄 (보안 강화)

## 마이그레이션 핵심 단계

### 1. 데이터 백업

```bash
# PostgreSQL 덤프 (소유권 정보 제외)
docker-compose exec postgres pg_dump \
  -U giftify -d giftify_db \
  --no-owner --no-privileges \
  > backup_$(date +%Y%m%d).sql
```

**주의사항:**
- `--no-owner`: 복원 시 사용자 불일치 방지
- `--no-privileges`: 권한 스키마 충돌 방지
- `docker-compose down -v` 금지: 볼륨 데이터 손실 위험

### 2. k3s 설치 및 권한 설정

```bash
# k3s 설치 (1분 소요)
curl -sfL https://get.k3s.io | sh -

# kubeconfig 권한 설정 (일반 사용자 접근)
sudo chmod 644 /etc/rancher/k3s/k3s.yaml
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
echo 'export KUBECONFIG=/etc/rancher/k3s/k3s.yaml' >> ~/.bashrc
```

**핵심:**
- k3s는 root 권한으로 실행되므로 kubeconfig 접근 권한 필요
- systemd 통합으로 재부팅 시 자동 시작

### 3. GHCR 인증 설정

GitHub Container Registry에서 이미지를 pull 하려면 인증 필요:

```bash
# /etc/rancher/k3s/registries.yaml 생성
sudo vi /etc/rancher/k3s/registries.yaml
```

```yaml
mirrors:
  ghcr.io:
    endpoint:
      - "https://ghcr.io"
configs:
  "ghcr.io":
    auth:
      username: <GITHUB_USERNAME>
      password: <GITHUB_PAT>  # read:packages 권한
```

```bash
sudo systemctl restart k3s  # 설정 적용
```

### 4. Secrets 관리

기존 `.env` 파일을 Kubernetes Secret으로 전환:

```bash
cp infra/k3s/base/secrets.yaml.template infra/k3s/base/secrets.yaml
vi infra/k3s/base/secrets.yaml  # 환경 변수 입력
```

**변경 사항:**
- `SPRING_PROFILES_ACTIVE: prod`
- Auth0, TossPayments 키 그대로 이전
- 신규 추가: `TUNNEL_TOKEN` (Cloudflare), `MINIO_ROOT_*` (S3 호환)

### 5. 배포 및 검증

```bash
./infra/k3s/scripts/k3s-ec2-deploy.sh <IMAGE_TAG>

# Pod 상태 확인
kubectl get pods -n giftify

# API 헬스체크
kubectl exec -it deploy/redis -n giftify -- \
  wget -qO- http://api-server:8080/actuator/health
```

**롤아웃 대기 시간:**
- t3.large에서 api-server 기동: 1-3분
- startupProbe: 최대 10분 대기 (60회 * 10초)

### 6. 데이터 복원

```bash
# 백업 파일을 Pod로 복사
kubectl cp backup.sql giftify/postgres-0:/tmp/backup.sql

# PostgreSQL 내부에서 복원
kubectl exec -it postgres-0 -n giftify -- \
  psql -U giftify -d giftify_db -f /tmp/backup.sql

# api-server 재시작 (연결 재설정)
kubectl rollout restart deployment/api-server -n giftify
```

## 실전 문제 해결

### 문제 1: ImagePullBackOff

**증상:**
```
Events:
  Failed to pull image "ghcr.io/.../api-server:v1.0.0":
  rpc error: code = Unknown desc = failed to pull and unpack image
```

**원인:** GHCR 인증 실패

**해결:**
```bash
# registries.yaml 재확인
sudo cat /etc/rancher/k3s/registries.yaml

# GitHub PAT 권한 확인 (read:packages 필요)
# k3s 재시작
sudo systemctl restart k3s

# 2-3분 대기 후 Pod 재생성
kubectl delete pod <pod-name> -n giftify
```

### 문제 2: api-server CrashLoopBackOff

**증상:**
```
NAME                          READY   STATUS             RESTARTS
api-server-xxxxx-xxxxx        0/1     CrashLoopBackOff   5
```

**원인:** PostgreSQL이 아직 Ready 상태가 아닌데 api-server가 먼저 연결 시도

**해결:**
```yaml
# deployment.yaml
spec:
  containers:
    - name: api-server
      startupProbe:  # ← startup 단계에서 긴 대기 시간 허용
        httpGet:
          path: /actuator/health/readiness
          port: 8080
        initialDelaySeconds: 30
        periodSeconds: 10
        failureThreshold: 60  # 최대 600초 (10분)
```

**인사이트:**
- `readinessProbe`: 트래픽 수신 가능 여부
- `livenessProbe`: 재시작 필요 여부
- `startupProbe`: 초기 기동 완료 확인 (느린 애플리케이션 대응)

### 문제 3: Flyway 마이그레이션 충돌

**증상:**
```
Detected resolved migration not applied to database: V0.0.15
```

**원인:**
- 기존 docker-compose DB에 V0.0.1 ~ V0.0.14 적용됨
- 새 이미지에 V0.0.15 추가
- k3s PVC는 빈 DB에서 시작하므로 V0.0.15만 있음

**해결책 1: 데이터 복원 (권장)**
- Phase 6에서 pg_dump로 백업한 데이터 복원
- Flyway 히스토리도 함께 복원됨

**해결책 2: Clean Start**
- 개발 환경이면 DB 재생성
- `kubectl delete pvc postgres-pvc -n giftify`
- Deployment 재시작

## k3s vs k3d: 선택 기준

### k3s (네이티브 Kubernetes)

```
호스트 OS
└── systemd
    └── k3s (단일 바이너리)
        └── containerd
            ├── Pod A
            └── Pod B
```

**장점:**
- 메모리 오버헤드 최소 (~180MB 절약)
- systemd 자동 시작 (재부팅 시 수동 개입 불필요)
- 포트 직접 바인딩 (Traefik → 호스트 80/443)

**적합:**
- EC2/온프레미스 리눅스 서버
- 프로덕션 환경
- 장기 운영 (재부팅 빈번)

### k3d (Docker 내부에서 k3s 실행)

```
호스트 OS
└── Docker Engine
    ├── k3s-server (컨테이너)
    │   └── containerd
    │       ├── Pod A
    │       └── Pod B
    └── k3d-loadbalancer (포트 매핑)
```

**장점:**
- 클러스터 빠른 생성/삭제 (`k3d cluster create/delete`)
- 로컬 Mac/Windows 개발 환경에 적합
- 다중 클러스터 동시 운영 가능

**적합:**
- 로컬 개발 (Mac/Windows)
- CI/CD 파이프라인 (ephemeral 클러스터)
- 클러스터 실험 (빠른 반복)

**Giftify 전략:**
- 로컬: k3d (개발자 PC)
- EC2: 네이티브 k3s (프로덕션)

## Kustomize로 환경 분리

### Base (공통 리소스)

```yaml
# infra/k3s/base/kustomization.yaml
resources:
  - namespace.yaml
  - secrets.yaml
  - apps/api-server/deployment.yaml
  - apps/postgres/statefulset.yaml
  - apps/redis/deployment.yaml
  - observability/prometheus/deployment.yaml
  - observability/grafana/deployment.yaml
```

### Overlays (환경별 오버라이드)

**Dev:**
```yaml
# infra/k3s/overlays/dev-k3s/kustomization.yaml
bases:
  - ../../base

patchesStrategicMerge:
  - api-server-dev.yaml

configMapGenerator:
  - name: api-server-config
    literals:
      - SPRING_PROFILES_ACTIVE=dev
```

**Prod:**
```yaml
# infra/k3s/overlays/prod/kustomization.yaml
bases:
  - ../../base

replicas:
  - name: api-server
    count: 1

patchesStrategicMerge:
  - minio-disable.yaml  # replicas: 0
```

**배포 명령:**
```bash
# Dev
kubectl apply -k infra/k3s/overlays/dev-k3s

# Prod
kubectl apply -k infra/k3s/overlays/prod
```

## Cloudflare Tunnel로 인바운드 포트 폐쇄

기존 docker-compose는 8080, 5432, 6379, 9090, 3000 포트를 호스트에 직접 노출했다. k3s + Cloudflare Tunnel로 **인바운드 포트를 완전히 폐쇄**했다.

### 동작 원리

```
[사용자]
   ↓ HTTPS
[Cloudflare Edge]
   ↓ Cloudflare Tunnel (아웃바운드 전용)
[cloudflared Pod] ← 터널 연결
   ↓ http://api-server:8080 (클러스터 내부)
[api-server Pod]
```

**핵심:**
- EC2에서 Cloudflare로 **아웃바운드 연결만** 생성
- 인바운드 22번(SSH)만 열려있어도 됨
- DDoS, 포트 스캔 공격 방어

### 설정 방법

1. Cloudflare Dashboard > Zero Trust > Networks > Tunnels
2. Tunnel 생성 → 토큰 복사
3. `secrets.yaml`에 `TUNNEL_TOKEN` 입력
4. Public Hostname 설정:
   - Subdomain: `api`
   - Service: `http://api-server:8080`

```bash
kubectl apply -f infra/k3s/base/secrets.yaml -n giftify
kubectl rollout restart deployment/cloudflared -n giftify
```

## 성능 및 리소스 사용

### 메모리 사용량 (t3.large 8GB 기준)

| 항목 | docker-compose | k3s |
|------|----------------|-----|
| 컨테이너 런타임 | Docker (~150MB) | containerd (~50MB) |
| 오케스트레이션 | docker-compose (0MB) | k3s (~100MB) |
| api-server | 512MB | 512MB (동일) |
| PostgreSQL | 256MB | 256MB (동일) |
| 기타 컨테이너 | ~500MB | ~500MB (동일) |
| **총합** | **~1.4GB** | **~1.4GB** |

**결론:** 메모리 사용량은 거의 동일하지만, k3s의 운영 편의성이 압도적으로 우수

### 배포 속도

| 작업 | docker-compose | k3s |
|------|----------------|-----|
| 이미지 pull | 30-60초 | 30-60초 |
| 컨테이너 재생성 | `down` 30초 + `up` 60초 = **90초** | `rollout` **무중단** |
| 헬스체크 완료 | 20초 | 60초 (startup probe) |
| **다운타임** | **90초** | **0초** |

## 교훈 및 권장사항

### 1. 점진적 마이그레이션

한 번에 모든 서비스를 이전하지 말고:
1. 비 프로덕션 환경에서 먼저 테스트
2. 트래픽이 적은 서비스부터 이전
3. 롤백 계획 준비 (docker-compose 환경 보존)

### 2. Startup Probe 필수

Spring Boot 애플리케이션은 기동 시간이 길다 (Flyway 마이그레이션, Bean 초기화):
- `livenessProbe`만 설정하면 기동 중 재시작 루프 발생
- `startupProbe`로 최대 10분 대기 시간 확보

### 3. PVC 백업 자동화

StatefulSet의 PVC는 Pod 삭제 시에도 유지된다:
- 정기 백업 스크립트 작성 (`pg_dump` CronJob)
- 백업 파일을 S3/MinIO로 업로드

### 4. Kustomize > Helm (초기 단계)

Helm은 강력하지만 러닝 커브가 높다:
- 초기에는 Kustomize로 충분
- base/overlay 패턴이 직관적
- 복잡도 증가 시 Helm 전환 고려

### 5. 로컬 개발은 k3d

EC2는 네이티브 k3s, 로컬은 k3d:
- 개발자 PC에서 `k3d cluster create --port '8080:80@loadbalancer'`
- 이미지 빌드 → `k3d image import` → `kubectl apply`
- 클러스터 초기화: `k3d cluster delete` (1초)

## 결론

docker-compose에서 k3s로의 전환은 단순한 기술 스택 변경이 아니라 **운영 철학의 전환**이다:

- **명령형 → 선언형**: shell script → YAML
- **수동 복구 → 자동 복구**: restart policy → self-healing
- **다운타임 → 무중단**: down/up → rolling update
- **포트 노출 → 격리**: host ports → ClusterIP + Ingress

초기 학습 비용은 있지만, 프로덕션 안정성과 운영 효율성 측면에서 투자 가치가 충분하다. 특히 k3s는 경량화되어 있어 소규모 프로젝트에서도 부담 없이 도입할 수 있다.

**다음 단계:**
- ArgoCD로 GitOps 파이프라인 구축
- Prometheus + Grafana 모니터링 대시보드 고도화
- HPA(Horizontal Pod Autoscaler) 적용

---

*이 글은 Giftify 프로젝트의 실제 마이그레이션 경험을 바탕으로 작성되었습니다.*
