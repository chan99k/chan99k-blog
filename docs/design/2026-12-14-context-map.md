# 바운디드 컨텍스트와 컨텍스트 맵 (C9K-491)

> 상태: 초안 (2026-12-14). 결정은 ADR-052 에 적고, 용어집(`.claude/rules/domain-language.yaml`)의
> `bounded_contexts` 가 이 문서의 표를 따른다. 이 문서는 문서만 바꾼다. 코드 구조는 그대로 두고,
> 맵과 어긋나는 코드는 6절의 후속 작업으로 넘긴다(큰 구조 변경은 소유자가 직접 한다).

## 1. 왜 나누는가

용어집은 `bounded_context: blog` 하나인데 코드는 워커 도메인 폴더 6개(`post`, `drill`, `interview`,
`access`, `chat`, `budget`)로 움직인다. 폴더 사이에는 양방향 의존이 세 쌍 있고, 프런트는
`@interview-domain/*` 로 워커 도메인 모듈 19개를 직접 가져온다(2026-12-14 `origin/main` 기준).
폴더는 기술적 묶음이고 경계는 아니다. 무엇이 무엇의 규칙을 정하는지를 먼저 정해야 양방향 의존을
어느 쪽으로 풀지, 저장소 키를 누가 가지는지 답할 수 있다.

기준은 프로젝트 전략(DDD)이다.

- 핵심 도메인: 근거 수집과 검증, 근거 기반 응답과 출처 표시. "검증된 근거" 규칙은 수집 시점에
  지켜지므로 둘을 한 핵심으로 묶는다
- 지원 도메인: 글 저작과 발행, 접근 통제(초대, 회수)
- 일반 도메인: 인증, 비용 상한과 정산, 배포

## 2. 확인한 사실 (2026-12-14, `origin/main` c07f13c)

| 항목 | 내용 |
|---|---|
| 양방향 의존 1 | `access/InviteLink`, `access/KeyRecord` -> `chat/Consent`; `chat/OpsReport` -> `access/InviteLink`, `access/UsagePolicy` |
| 양방향 의존 2 | `budget/BudgetPolicy` -> `chat/Estimates`; `chat/ChatRecord` -> `budget/BudgetPolicy` |
| 양방향 의존 3 | `drill/DrillPrompt` -> `interview/Prompt`; `interview/HistoryStats`, `interview/SessionRecord` -> `drill/Drill` |
| 프런트 import | `@interview-domain/*` 19개: ErrorCode, access 1, chat 8, drill 2, interview 6, post 1 |
| KEYS | `owner:`(소유자 키), `invite:`(초대 레코드) |
| DRILLS | `drill:`, `stuck:`, `cursor:`(오늘의 질문), `session:`, `report:`, `transcript:`(면접 기록), `candidate:`, `classifying:`(표현 후보), `chat-turn:`, `unanswered:`(채팅 기록) |
| COUNTERS | `budget:`(월 장부). `turn:` 영수증은 ADR-049 이후 쓰지 않는다 |
| CORPUS | `public:`(채팅 공개 자료), `posts:`, `persona:`, `unanswered:`(면접이 읽는다) |
| 면접 근거 | `KvCorpusReader` 가 아직 `posts:` 를 읽는다. ADR-045 결정 2 는 면접도 `public:` 만 쓴다고 정했다 |
| 저작 상태 | `PostLifecycle` 은 draft, review, published, archived 넷이고 frontmatter 로는 draft, published 둘만 적는다. velite `status` 의 `preview` 는 모른다 |

## 3. 컨텍스트 다섯

```
                         +-------------------------------+
                         |  [핵심] 근거와 응답            |
                         |  Evidence & Answering         |
                         |  공개 자료, 코드 근거 검증,    |
                         |  인용과 원본 위치, 채용자 채팅 |
                         +-------------------------------+
                            ^             |          |
               공개 자료 계약 |             | 근거 열기 | 장부 기록
              (Published    |             | (OHS)    |
               Language)    |             v          v
 +----------------------+   |   +------------------+   +------------------+
 | [지원] 글 저작과 발행 |---+   | [지원] 모의면접   |   | [일반] 비용 상한  |
 | Authoring            |       | Mock Interview   |-->| Budget           |
 | PostLifecycle, velite|       | interview + drill|   | 월 상한, 몫 배분  |
 +----------------------+       +------------------+   +------------------+
                                        |  승인 표현(content/expressions)
                                        +------------> 글 저작과 발행

 +-----------------------------+        +----------------------------------+
 | [지원] 접근 통제             |------->| 근거와 응답 (채팅의 입장 판정)     |
 | Access: 초대 링크, InviteState|  OHS   +----------------------------------+
 | 동의, 회수, 열람 등급         |
 +-----------------------------+
 | [일반] 인증 (owner 키, Cloudflare Access) : 별도 모델 없음, 접근 통제와 KEYS 를 나눠 쓴다
 +---------------------------------------------------------------------------
```

| 컨텍스트 | 분류 | 맡는 것 | 지금의 코드 |
|---|---|---|---|
| 근거와 응답 | 핵심 | 공개 자료의 모양과 조립, 문단 원본 위치(`origin`), 코드 근거 검증, 답 조립과 인용, 숫자 확인, 선택 첨부, 답하지 못한 질문, 채팅 턴 기록 | `chat/` 의 ChatAnswer, ChatLimits, ChatPrompt, ChatRecord, Citation, NumberCheck, PublicCorpus, PublicCorpusBuild, Retention, Selection, Unanswered; `application/PublicLibrary`; `scripts/code-evidence/` |
| 모의면접 | 지원 (핵심의 고객, 플랫폼 단계에서 핵심) | 소유자 면접 세션, 질문 고르기, 오늘의 질문, 막힘 기록, 종료 리포트, 표현 후보 | `interview/`, `drill/` 를 한 컨텍스트로 본다 |
| 글 저작과 발행 | 지원 | 글, 프로젝트, FAQ, 승인 표현의 원본(git), 작성 단계(`PostLifecycle`), 공개 범위(`status`), 랜딩 표시 | `post/`, `velite.config.ts`, `content/`, `src/` 의 글과 랜딩 화면 |
| 접근 통제 | 지원 | 초대 링크 발급과 판정, 초대별 상태(InviteState), 동의, 회수, 열람 등급, 턴 한도와 줄 | `access/`, `chat/ChatGate`, `chat/Consent` |
| 비용 상한 | 일반 | 월 합계 상한(15,000원), 채팅과 면접 몫, 추정값, 정산과 환불 | `budget/`, `chat/Estimates`, ChatBudget DO, COUNTERS `budget:` |

인증(소유자 키 확인, Cloudflare Access)과 배포는 일반 도메인이지만 자기 모델이 거의 없어 컨텍스트로
세우지 않는다. 인증은 KEYS 의 `owner:` 를, 접근 통제는 `invite:` 를 가진다(ADR-049 결정 1 의
"소유자 키는 인증 쪽이 읽는다"와 같다).

`OpsReport` 는 어느 컨텍스트의 규칙도 아니다. 운영 화면이 접근 통제, 근거와 응답, 비용 상한을 함께
읽어 만드는 조회 모델이라 application 층에 둔다.

## 4. 관계

| 상류 | 하류 | 관계 | 계약 |
|---|---|---|---|
| 글 저작과 발행 | 근거와 응답 | 고객과 공급자. 하류(근거)가 요구를 정하고 상류(저작)가 맞춘다 | 공개 언어: `status: published` 하나가 공개 경계(ADR-045 결정 2), 문단 `origin`, 빌드가 내는 `.velite/public-corpus.json`. 조립 함수 `buildPublicCorpus` 는 근거 쪽이 가지고 빌드가 부른다 |
| 근거와 응답 | 모의면접 | 공개 호스트 서비스(OHS). 근거가 `PublicLibrary.open(ref)` 하나로 연다 | 면접도 `public:` 만 읽는다(ADR-045 결정 2). 지금은 `posts:` 를 읽어 어긋난다(6절 1) |
| 모의면접 | 글 저작과 발행 | 고객과 공급자(반대 방향의 짧은 고리) | 승인한 표현만 `content/expressions/` 로 커밋된다(ADR-045 결정 3). 후보와 원문은 모의면접 안에 머문다 |
| 접근 통제 | 근거와 응답 | OHS. 채팅은 판정 결과(입장 가능, 거절 사유, 남은 턴)만 받는다 | 동의와 턴 수는 접근 통제가 쓰고 채팅은 읽기만 한다(ADR-049) |
| 비용 상한 | 근거와 응답, 모의면접 | 순응자(Conformist). 두 컨텍스트는 상한 규칙을 바꾸지 못하고 따른다 | 예약, 정산, 환불. 추정값(`Estimates`)은 비용 상한이 가진다 |
| 공유 커널 | 모든 컨텍스트 | 공유 커널 | `ErrorCode` 하나. 늘리려면 ADR 로 정한다 |

### 프런트의 `@interview-domain` import

Next.js 앱은 컨텍스트가 아니라 여러 컨텍스트의 화면을 함께 싣는 층이다. 화면 하나가 자기 컨텍스트의
도메인 모듈을 직접 쓰는 것은 같은 사람이 같은 저장소에서 만드는 지금 규모에서 허용한다. 규칙은 하나다.

- 화면은 자기 컨텍스트의 모듈과 공유 커널(`ErrorCode`)만 가져온다. 채팅 화면이 `access/` 를,
  편집기가 `chat/` 을 가져오면 경계를 넘은 것이다. 예외는 운영 화면이고 조회 모델(`OpsReport`)을 쓴다

이 규칙을 지키면 `@interview-domain` 은 "사실상의 공유 커널"이 아니라 컨텍스트마다 자기 화면에 내보이는
모델이 된다. 검사 장치(lint 규칙이나 테스트)는 후속 작업이다(6절 5).

## 5. 티켓의 질문별 결론

1. **양방향 의존 세 쌍.** `Consent` 는 접근 통제로, `Estimates` 는 비용 상한으로 옮기고, `OpsReport` 는
   application 층으로 보낸다. drill 과 interview 는 한 컨텍스트(모의면접)라 그 안의 양방향 의존은
   경계 문제가 아니다. 폴더를 합칠지는 소유자가 리팩터링 때 정한다
2. **프런트의 `@interview-domain` 19개.** 4절의 규칙으로 컨텍스트별 공개 모델로 본다. 공유 커널은
   `ErrorCode` 하나다
3. **DRILLS 에 세 가지가 섞인 것.** 키 접두사마다 주인을 정한다. `drill:`, `stuck:`, `cursor:`,
   `session:`, `report:`, `transcript:`, `candidate:`, `classifying:` 은 모의면접, `chat-turn:`,
   `unanswered:` 는 근거와 응답이다. 네임스페이스를 나누는 일은 데이터 이전이 따르므로 지금 하지 않고,
   저장소를 바꿀 때(ADR-028 의 객체 스토리지 이전 같은) 함께 한다
4. **월 합계 상한의 주인.** 비용 상한 컨텍스트다. 채팅과 면접은 몫을 받아 쓰는 순응자다
5. **owner 와 reviewer 레코드를 한 KEYS 에.** 그대로 둔다. 접두사가 이미 나뉘어 있고(`owner:`,
   `invite:`), 주인은 각각 인증과 접근 통제다. 쓰는 쪽이 겹치지 않으므로 나눠서 얻는 것이 적다
6. **면접 근거가 `posts:` 를 읽는 것.** 맵상 모의면접은 근거와 응답의 `PublicLibrary` 로만 근거를
   연다. 지금 코드는 ADR-045 결정 2 와 어긋난 채로 두고 후속 작업으로 넘긴다(6절 1)
7. **`PostLifecycle` 과 velite `preview`.** 서로 다른 축이다. `PostLifecycle` 은 저작 안의 작성 단계이고,
   velite `status` 는 저작이 밖으로 내보이는 공개 범위다. 근거와 응답은 공개 범위만 보고 `published` 만
   근거로 쓴다. `preview` 는 표시 규칙(제목과 요약만, noindex)일 뿐 근거가 아니다. 지금 `PostLifecycle`
   은 `preview` 를 draft 로 읽는다. 작성 도구가 `preview` 를 알게 할지는 브라우저 편집을 다시 열 때
   (ADR-051) 정한다

## 6. 후속 작업 (코드, 소유자 리팩터링 범위)

1. 모의면접의 근거 읽기를 `posts:` 에서 `PublicLibrary`(`public:`)로 바꾸고 CORPUS 의 `posts:` 업로드를
   걷는다. ADR-045 결정 2 를 코드에 맞춘다
2. `chat/Consent` 를 `access/` 로, `chat/Estimates` 를 `budget/` 으로, `chat/ChatGate` 를 `access/` 로
   옮긴다
3. `chat/OpsReport` 를 application 층으로 옮긴다
4. drill 과 interview 폴더를 모의면접 하나로 합칠지 정한다
5. 컨텍스트 사이 import 규칙(4절)을 검사하는 장치를 둔다. 워커 도메인 폴더 사이와 프런트의
   `@interview-domain` import 둘 다
6. `chat/` 폴더 이름을 근거와 응답에 맞게 바꿀지 정한다(코드 근거 수집이 들어오면 채팅만의 폴더가 아니다)

## 7. 열린 질문

- (정함, 2026-12-14) 모의면접은 지금 지원 도메인이다. 소유자가 연습하는 도구이고, 여러 구직자를 받는
  플랫폼 단계에서 핵심으로 올린다
- (정함, 2026-12-14) 랜딩의 `Evidence` 는 이름을 바꾸지 않는다. 같은 단어가 컨텍스트마다 다른 뜻일 수 있고,
  뜻은 용어가 속한 컨텍스트가 정한다. 근거와 응답이 근거를 용어로 올릴 때는 다른 키를 쓰고 서로를 적는다(ADR-052 결정 9)
- 다음 맵: 커밋과 PR 근거(근거와 응답 안의 수집 경로), 채용자 에이전트와 MCP 접근점(근거와 응답의
  두 번째 OHS). 이 문서의 4절 표에 줄을 더하는 방식으로 잇는다
