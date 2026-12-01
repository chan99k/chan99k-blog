# 실제 백엔드에 연결된 라이브 요소 — 제품 데모 레퍼런스

> 조사일 2026-12-01. [포트폴리오 레퍼런스](README.md)의 보충 자료.
> 포트폴리오 사이트의 "상태 표시"나 "API 문서 UI"는 대부분 연출이었다. 실제 백엔드에 붙은 라이브 요소는
> 제품 회사의 공개 데모·무료 도구에서 찾았다. 8곳, 캡처 10장(`shots/live-*.jpg`, 1440×900).

표기는 README와 같다: **관측**은 캡처 시점에 직접 확인한 것, **알려짐**은 이번에 확인하지 않은 것.

## 한눈에

| 제품 | 유형 | 방문자가 하는 일 | 백엔드와의 연결 |
|---|---|---|---|
| [Plausible 공개 대시보드](https://plausible.io/plausible.io) | 실시간 메트릭 | 자사 사이트의 실제 통계를 둘러본다 | 운영 데이터 그대로 |
| [Grafana Play](https://play.grafana.org/) | 실시간 메트릭 | 공개 대시보드 269개를 로그인 없이 연다 | 실제 클러스터·로그 데이터 |
| [GitHub Status](https://www.githubstatus.com/) | 상태 페이지 | 서비스별 90일 가동률을 본다 | 공개 JSON API |
| [OpenStatus Checker](https://www.openstatus.dev/play/checker) | 측정 도구 | URL을 넣으면 28개 리전에서 지연 시간을 잰다 | 리전별 실측 |
| [ClickHouse SQL Playground](https://sql.clickhouse.com/) | 쿼리 플레이그라운드 | 공개 데이터셋에 SQL을 직접 돌린다 | 브라우저 → DB 직접 호출 |
| [Swagger Petstore](https://petstore.swagger.io/) | API 플레이그라운드 | 문서에서 바로 API를 호출한다 | 실제 응답 |
| [httpbin](https://httpbin.org/) | API 플레이그라운드 | HTTP 동작을 엔드포인트별로 시험한다 | 실제 응답 |
| [Go Playground](https://go.dev/play/) | 코드 실행 | 코드를 고쳐 서버에서 실행한다 | 서버 샌드박스 |

## 실시간 메트릭 · 상태

### Plausible — 자사 통계를 그대로 공개

![Plausible 대시보드](shots/live-plausible-1.jpg)

- **무엇**: 데모용 가짜 데이터가 아니라 plausible.io 자체의 방문 통계를 로그인 없이 보여준다.
  좌상단에 초록 점과 함께 "44 current visitors"가 뜨고, 순방문자·페이지뷰·이탈률이 전기 대비 증감과 함께 나온다.
  아래로 유입 경로, 상위 페이지, 국가 지도, 브라우저 분포가 이어진다.
- **스택 (관측)**: BunnyCDN 뒤에서 서빙. **(알려짐)** Elixir/Phoenix + ClickHouse 오픈소스.
- **가져올 것**: "현재 접속자 N명" 한 줄이 페이지가 살아 있다는 가장 싼 증거다.
  블로그라면 자기 사이트의 실제 통계 페이지를 공개하는 것만으로 같은 효과가 난다.
- 다른 캡처: [지도·브라우저 분포](shots/live-plausible-2.jpg)

### Grafana Play — 로그인 없이 여는 운영 대시보드

![Grafana Play Kubernetes 대시보드](shots/live-grafana-k8s.jpg)

- **무엇**: Grafana Cloud 위에서 도는 공개 샌드박스. 269개 대시보드를 로그인 없이 열 수 있다.
  Kubernetes 클러스터 대시보드는 상단에 CPU 사용률·요청·한도, 메모리 지표 여섯 개를 큰 숫자로 두고,
  아래에 네임스페이스별 CPU 사용 추이(누적 영역 차트)와 쿼터 표를 둔다. 30초마다 갱신된다.
- NGINX 로그 대시보드 — 24시간 요청 239만 건, 상태 코드별 건수, 국가별 요청 지도, 최근 요청 로그를 한 화면에 묶었다:

![Grafana Play NGINX 로그 대시보드](shots/live-grafana-nginx.jpg)

- **스택 (관측)**: Cloudflare 뒤의 Grafana. 대시보드 목록이 `/api/search`로 공개돼 있다. 패널 플러그인은 별도 CDN에서 받는다.
- **가져올 것**: 화면 구성의 문법 — 맨 위에 큰 숫자 몇 개(지금 상태), 그 아래 시계열(추이), 맨 아래 표(상세).
  요청 수·상태 코드·지연 시간처럼 백엔드가 이미 갖고 있는 수치만으로 채워진다.

### GitHub Status — 서비스별 90일 가동률

![GitHub Status](shots/live-githubstatus.jpg)

- **무엇**: Git Operations, API Requests, Actions 등 구성 요소마다 90일 막대와 가동률(예: 99.85 %)을 보여준다.
  막대 하나가 하루이고 장애가 있던 날은 색이 다르다.
- **스택 (관측)**: Atlassian 엣지에서 서빙(Statuspage). 화면이 `/api/v2/status.json`을 불러 현재 상태를 채운다.
- **가져올 것**: 구성 요소별 "하루 한 칸" 막대는 긴 설명 없이 신뢰도를 전달한다.
  상태가 공개 JSON으로도 나온다는 점 — 사람용 화면과 기계용 엔드포인트를 같이 둔다.

### OpenStatus Checker — URL 하나로 전 세계 지연 시간

![OpenStatus Checker](shots/live-openstatus.jpg)

- **무엇**: 가입 없이 URL을 넣고 Submit 하면 리전별 응답 시간이 한 줄씩 채워진다.
  `https://openstatus.dev`를 넣으니 프랑크푸르트 77ms, 싱가포르 65ms, 토론토 291ms 식으로 나왔다.
  행마다 상태 코드 색(2xx 초록)과 실행한 클라우드 아이콘이 붙는다.
- **스택 (관측)**: Next.js App Router, Vercel. 측정은 별도 호스트 `api.openstatus.dev`가 한다.
  리전 이름에 `koyeb_`, `railway_` 접두사가 보여 여러 클라우드에 체커를 둔 것으로 보인다.
- **가져올 것**: 방문자의 입력으로 백엔드가 실제로 일하는 것을 보여주는 가장 직접적인 형태.
  표 아래에 "Results of your check (0 / 27 regions)" 진행 카운터가 있어 "지금 돌고 있다"가 보인다.

## 쿼리 · API 플레이그라운드

### ClickHouse SQL Playground — 실행 통계까지 보여준다

![ClickHouse SQL Playground](shots/live-clickhouse.jpg)

- **무엇**: 왼쪽에 데이터셋별 예제 쿼리(amazon, hackernews, noaa 등), 가운데에 편집기와 Run 버튼.
  기본 쿼리를 돌리니 결과 표와 함께 **Query time 1.825s, Rows read 757,476,369**가 떴다.
- **스택 (관측)**: Next.js App Router, Cloudflare. 쿼리는 브라우저에서 `sql-clickhouse.clickhouse.com`으로 직접 POST 한다
  (읽기 전용 공개 계정으로 보인다). 실행하면 URL에 `query_id`가 붙어 결과를 공유할 수 있다.
- **가져올 것**: 결과보다 실행 통계가 주인공이다 — "7.5억 행을 1.8초에"가 제품의 주장이고 방문자가 직접 확인한다.
  백엔드 포트폴리오라면 처리량·지연 시간 같은 수치를 방문자가 재현할 수 있게 하는 방식.

### Swagger Petstore — 문서가 곧 클라이언트

![Swagger Petstore 실행 결과](shots/live-petstore.jpg)

- **무엇**: 엔드포인트를 펼쳐 Try it out → Execute 하면 그 자리에서 호출된다.
  `GET /store/inventory`를 실행하니 보낸 curl 명령, 요청 URL, 응답 코드 200과 본문 JSON이 차례로 나왔다.
- **스택 (관측)**: Swagger UI, nginx. 같은 도메인의 `/v2/swagger.json`을 읽어 화면을 만든다.
- **가져올 것**: OpenAPI 스펙만 있으면 거의 공짜로 얻는 플레이그라운드. 응답과 함께 curl을 보여줘 터미널로 옮기기 쉽다.
  [API Doc Portfolio](README.md)가 이 형식을 포트폴리오 메타포로 쓴 사례다 — 거기는 연출이고 여기는 실제 호출이다.

### httpbin — 기능별로 묶은 엔드포인트

![httpbin](shots/live-httpbin.jpg)

- **무엇**: Auth, Cookies, Redirects, Status codes처럼 HTTP 동작별로 엔드포인트를 묶었다. 각각 문서에서 바로 실행된다.
  하단에 사용 제한(IP당 초당 요청 수, 초과 시 429와 `Retry-After`)을 명시한다.
- **스택 (관측)**: Swagger UI 기반 화면. **(알려짐)** Flask 오픈소스.
- **가져올 것**: 공개 엔드포인트에 한도와 초과 시 동작을 적어 두는 것. 플레이그라운드를 열 때 반드시 같이 필요한 부분이다.

### Go Playground — 서버에서 실행되는 코드

![Go Playground 실행 결과](shots/live-goplay.jpg)

- **무엇**: 코드를 고치고 Run 하면 아래에 출력이 뜬다(`Hello, 世界` / `Program exited.`). Go 버전을 고르고, Share로 링크를 만든다.
- **스택 (관측)**: Run은 `POST go.dev/_/compile`, Format은 `POST go.dev/_/fmt`로 간다 — 브라우저가 아니라 서버가 컴파일·실행한다.
  페이지 하단에 샌드박스 제약(네트워크 차단, 고정된 시각, 실행 시간·메모리 한도)을 적어 둔다.
- **가져올 것**: 임의 코드를 받는 공개 엔드포인트의 제약을 숨기지 않고 문서화한다. 결과를 캐시하려고 시각을 고정했다는 설명까지 있다.

## 묶어서 본 패턴

1. **진짜 데이터를 쓴다** — Plausible, Grafana Play, GitHub Status는 샘플이 아닌 운영 데이터를 연다. 숫자가 어색하게 예쁘지 않아서 믿긴다.
2. **방문자의 입력으로 백엔드가 일한다** — OpenStatus, ClickHouse, Petstore, Go Playground. 가입 없이 한 번의 클릭으로 실행된다.
3. **실행 통계를 같이 보여준다** — 지연 시간, 읽은 행 수, 응답 코드, 보낸 curl. 결과보다 이 숫자들이 백엔드 역량의 증거다.
4. **제약을 명시한다** — httpbin의 요청 한도, Go Playground의 샌드박스 규칙. 공개 엔드포인트는 한도와 초과 시 동작이 설계의 일부다.
5. **결과를 공유할 수 있다** — ClickHouse의 `query_id` URL, Go의 Share, OpenStatus의 결과 링크.

이 블로그에 옮긴다면 비용 순으로: 실제 방문 통계 공개(1) → 면접 워커의 응답 지연·사용량 같은 운영 수치 노출(3) →
방문자가 직접 호출해 보는 엔드포인트(2, 반드시 4와 함께).

## 캡처하지 못한 곳

- **Cloudflare Radar**, **Cloudflare Speed Test** — 사람 확인(Turnstile) 단계에서 멈춘다. 확인 스크립트 호스트를 허용해도
  "Verify you are human" 체크박스가 남는데, 사람 확인을 자동화로 넘기지는 않았다.
- **Uptime Kuma 데모** — 데모 인스턴스가 초기 설정 화면(DB 선택)에서 시작해, 상태 페이지 화면까지 가지 못했다.
- **Hoppscotch** — 화면은 떴지만 Send 실행이 자동화에서 먹지 않았다.
- **PGlite REPL** — 브라우저 안에서 도는 Postgres. 입력창이 자동 입력을 받지 않았다.
