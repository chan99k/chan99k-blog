# Backend 규칙 — 면접 Worker (`workers/interview/`)

> 2026-08-15 갱신. 백엔드는 더 이상 "Phase 2에 생길 것"이 아니라 존재하는 코드다.
> 블로그 정적 산출물과 면접 API를 **같은 Worker가 같은 오리진에서** 서빙한다(ADR-034).

## 확정된 아키텍처 결정 (ADR 요약)

구현 전 해당 ADR 원문을 반드시 읽는다 (`ADR.md`).

| 결정 | ADR | 요지 |
|------|-----|------|
| 배포 구조 | ADR-034 | Pages 폐기, Worker 하나가 `out/` + `/api/*`. 자산 우선(무과금), `run_worker_first` 미사용 |
| 계층 경계 | ADR-035 | domain → application → infrastructure/interfaces. ESLint `no-restricted-imports`로 기계 검사 |
| 접근 모델 | ADR-036 | owner(`/admin` Cloudflare Access) + reviewer(초대 링크). **인증 없는 모델 호출 경로 0** |
| 질문 SSOT | ADR-037 | 질문은 워커 도메인 소유. 브라우저는 표시용 사본, 전송은 `questionId` |
| 비용 통제 | ADR-024(개정 036) | owner 카운터 면제, reviewer 총 15턴 AND 21일, 전역 월 15,000원 |
| RAG | ADR-026 | Cloudflare Vectorize + 4-phase 플로우 (pgvector 아님). 미착수 |
| DB | ADR-027 | GCP e2-micro PostgreSQL — 필요 시점에 셋업, 그 전까지 무DB |
| 벤더 종속 | ADR-028 | Cloudflare exit strategy 준수 — 이탈 비용을 높이는 결정은 ADR로 기록 |
| IaC | ADR-032(개정 034) | 인프라=Terraform / 시크릿·코드배포=wrangler |
| 모델 호출 경로 | ADR-038 | Workers→api.anthropic.com 직접 호출은 403. AI Gateway 경유가 필수이며 `ANTHROPIC_BASE_URL` 설정으로 바꾼다 |
| 로컬 연습 | ADR-039 | `npm run local` = Node 런타임 + `claude` CLI(개인 구독). owner 전용·`127.0.0.1`·검증 수단 아님 |
| 상류 지역 차단 | ADR-041 | HKG egress는 Anthropic이 막는다. 실패 턴은 환불하고 재시도는 브라우저가 한다 |
| egress 위치 고정 | ADR-042 | 모델 호출은 `EgressRelay` DO(`apac-ne`)를 거쳐 나간다. `apac-se`는 홍콩이라 금지 |

## 계층 규칙 (ADR-035)

```
domain/          순수. hono·@cloudflare/workers-types import 금지
application/     ports.ts(인터페이스) + usecases/
infrastructure/  어댑터 — kv/, claude/, crypto/, access/
interfaces/http/ app.ts(createApp) + 라우트 = 얇은 어댑터. 로직 없음
─────────────────────────────────────────────────────────────────
local/           src/ 밖. Node 전용 연습 런타임 (ADR-039).
                 node:* 사용 가능 — 대신 src/**가 여기를 참조하면 ESLint가 막는다
```

- 어댑터를 고르는 곳은 **엔트리뿐**이다 — `src/index.ts`(워커) / `local/server.ts`(연습).
  라우트·미들웨어는 `c.get("container")`로 받는다. `containerFor`를 라우트에서 직접
  import하면 런타임을 바꿀 수 없게 되고, CLI 어댑터가 워커 번들에 딸려 들어간다

- 새 기능은 유스케이스부터 쓴다. 라우트에 분기가 쌓이면 계층을 잘못 고른 신호다
- **입력 검증은 형식이면 interfaces, 의미면 application 에 둔다.** interfaces/http 는
  "파싱할 수 있나"(타입, 필수 필드, 날짜 형식)만 보고, "업무상 허용되나"(길이 상한,
  공백 금지)는 application 이하가 본다. 예: `drill.ts` 의 날짜 형식과 달력 검사는
  interfaces, `AnswerTurn` 의 공백 금지와 길이 상한은 application 이다
- 블로그(`src/**`)는 워커의 **순수 도메인만** `@interview-domain/<모듈>` 형태로 참조한다.
  그 외 경로는 ESLint가 막는다
- 도메인 규칙을 계층 밖(운영 스크립트 등)에서 복사해야 하면 SSOT가 어디인지 주석으로 명시

## 원칙

- **SSG를 깨지 않는다** — 블로그는 `output: 'export'` 유지. 이를 바꾸는 결정은 ADR 선행 필수
- Claude API 호출부는 비용 상한(ADR-024)의 rate limit을 우회할 수 없는 구조로 작성.
  `consumeTurnAllowance`는 모델 호출 **이전**에 불려야 한다 — 비용이 새지 않는 유일한 위치
- 클라이언트가 보낸 문자열이 프롬프트의 assistant 슬롯에 들어가는 경로를 만들지 않는다.
  `toModelMessages`가 `role === "user"`만 `<answer>`로 감싸므로, 그 밖은 방어 밖이다
- **리뷰어가 쓴 본문이 저장되는 경로를 만들지 않는다.** 모델 요청은 항상
  `cf-aig-collect-log-payload: false`를 실어 AI Gateway 로그에 본문을 남기지 않는다
  (ADR-038). 대시보드 토글에 의존하지 않는 이유는 재생성 시 기본값으로 돌아가서다.
  타인 입력을 저장하는 새 경로(분석·이력 기능 등)를 열려면 화면 고지가 선행한다
- 시크릿(API 키, 서명 시드)은 Workers secret/환경변수로만 — 코드·커밋·테스트 픽스처 금지.
  `TOKEN_SIGNING_SECRET` 회전은 발급된 초대 링크를 전멸시킨다. 회수는 KV `revoked`로
- **`TOKEN_SIGNING_SECRET`은 예외적으로 로컬 사본이 필요하다.** 초대 토큰이 HMAC(대칭키)
  이라 발급자와 검증자가 같은 값을 알아야 하는데, Workers secret은 write-only다.
  워커에만 넣으면 검증은 되고 발급이 막힌다. 생성 시 Keychain
  (`interview-token-signing-secret`)에 함께 저장한다 — 절차는 `infra/terraform/README.md` 8번.
  비대칭키로 바꾸면 이 사본이 필요 없어진다(개인키만 로컬, 공개키만 워커). 발급 경로를
  `/admin` 백오피스로 옮길 때 재검토한다
- **초대 회수는 KV에서 레코드를 읽어 그 위에 `revoked: true`를 얹는다.** 발급 시점
  JSON에 얹어 덮어쓰면 워커가 그사이 기록한 `firstSeenAt`/`lastSeenAt`이 날아간다
  (2026-08-17 셀프테스트 초대에서 실제로 유실). 회수는 `kv key get` → 편집 → `kv key put`
  순서다. 회사 초대에서 이러면 방문 추적을 잃는다
- **Hono 미들웨어를 `try { await next() } catch`로 감싸지 않는다.** Hono는 핸들러가 던진
  오류를 미들웨어로 되던지지 않고 내부에서 붙잡아 `onError`로 보낸다. catch 블록은 영원히
  실행되지 않는다. 오류는 `await next()` 이후 **`c.error`**에 실려 온다. 턴 환불이 이 위에
  서 있으므로(ADR-041) 여기를 잘못 고치면 환불이 조용히 죽는다
- **모델 호출 실패는 턴을 환불한다(ADR-041).** `consume`이 돌려준 영수증으로 되돌린다.
  접두사에서 아무 키나 지우는 방식으로 바꾸지 않는다 — KV list가 방금 쓴 키를 못 봐서
  남의 턴을 지우거나 아무것도 못 지운다. 환불과 브라우저 재시도(`sendMessage`)는 한 쌍이라,
  환불을 걷어내면 재시도가 리뷰어 턴을 9배로 태운다
- **KV에 갓 쓴 키는 즉시 안 보일 수 있다.** 발급 직후 초대 링크가 401을 내는 일이 실제로
  있었다(2026-08-31). 회사에 링크를 주기 전에 시간을 두거나, 발급 직후 실패를 만료·회수로
  오진하지 않는다
- KV를 다루는 스크립트는 `-c wrangler.deploy.toml`을 붙인다. 기본 설정은 placeholder ID라
  엉뚱한 곳에 쓰고 성공한 것처럼 보인다. **`--remote`를 붙이지 않는다** — wrangler 3의
  kv 명령은 원격이 기본이고 `--local`이 옵트인이며, `--remote`(v4 플래그)를 주면
  yargs가 뒤 인자를 삼켜 실패한다. wrangler를 v4로 올릴 때 이 항목을 다시 본다

## 참고 문서 주의

`API_DESIGN.md`·`AI_INTERVIEW_SYSTEM.md`는 ADR-023~029 시점에 쓰였다. ADR-034~037로
배포 구조·접근 모델·질문 소유권이 바뀌었으므로 **대조 없이 따르지 않는다.**
충돌 시 ADR과 실제 코드가 우선한다.
