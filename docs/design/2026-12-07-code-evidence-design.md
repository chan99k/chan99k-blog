---
title: 커밋과 PR 을 근거로 들이는 설계 (초안)
status: draft (소유자 결정과 아키텍처 리뷰 반영, 2026-12-11)
updated: 2026-12-11
created: 2026-12-07
base: origin/main f1af10b
related: ADR-045, ADR-049, C9K-432
---

# 커밋과 PR 을 근거로 들이는 설계 (초안)

> 이 문서는 설계 초안이다. 결정은 소유자가 하고, 확정되면 ADR-050 으로 옮긴다.
> 구조 변경은 아키텍처 리뷰(6절)에서 소유자가 정한 범위만 담았다.

## 1. 풀려는 것

채팅은 지금 발행한 글, 프로젝트, FAQ, 승인 표현만 근거로 쓴다(ADR-045 결정 2). 채용자가 묻고 싶은 것의 상당 부분은
"실제로 어떤 코드를 어떻게 바꿨나"인데, 그 근거인 커밋과 PR 은 자료에 없다. 이 문서는 공개 저장소의 커밋과 PR 을
**원본 링크가 붙은 근거**로 들이는 방법을 정한다.

지켜야 하는 불변 조건은 그대로다.

- 근거로만 답한다. 근거는 누구나 열어 볼 수 있는 원본 위치가 있어야 한다
- 같은 근거에는 같은 답이다
- 공개 범위를 바꾸는 일과 배포는 소유자가 한다
- 질문과 답의 본문은 저장하지 않는다. 개인정보는 운영에 필요한 만큼만 둔다

## 2. 지금 구조 (읽은 코드 기준)

```
 content/*.mdx ──velite build──> .velite/*.json
                                      │
                    npm run deploy / Actions deploy 잡
                                      │
              workers/interview/scripts/corpus-plan.mjs (planPublicCorpus)
              published 만 고르고 묶음 토큰 상한(2만) 검사
                                      │
                                      v
   CORPUS KV ── public:bundle             (항상 붙는 묶음: 소개, FAQ, 승인 표현, 문서 목록)
             └─ public:doc:<kind>:<slug>   (문서 한 편의 sections, paragraphs)
                                      │
                 kvPublicCorpus (parseBundle, parseDoc 로 모양 검사)
                                      │
   AnswerChat ── list_sections / read_section 도구로 섹션을 가져옴
              └─ Citation.issueSectionAliases: 문단마다 s1, s2 별칭 발급
              └─ resolveCitations: 발급한 별칭만 받아 출처(ChatSource)로 바꿈
                                      │
                       화면의 출처 패널 (url 로 원문 문단에 이동)
```

이 설계에 바로 영향을 주는 사실 넷이다.

1. **원본은 git 이다**(ADR-045 결정 3). KV 에 있는 것은 빌드 산출물의 사본이다.
2. **build 잡에는 시크릿이 없다**(C9K-493). 빌드 중에 토큰을 들고 GitHub API 를 부를 수 없다.
3. **출처 링크는 `permalink#pid` 로 만든다.** `Citation.ts` 의 `issueParagraphAliases` 가
   `url: \`${doc.permalink}#${p.id}\`` 를 고정으로 쓴다. 블로그 안 문단에는 맞지만 GitHub 의 커밋이나 PR 주소에는 맞지 않는다.
4. **문서 종류가 `post | project` 두 개로 굳어 있다.** `DocKind`, `parseDocName` 정규식, `parseBundle`/`parseDoc`,
   `corpus-plan.mjs` 의 사본, 화면의 `SourceKind` 가 같은 목록을 따로 들고 있다.

## 3. 결정할 것과 추천

### 3.1 언제 GitHub 에서 가져오나

| 안 | 방법 | 장점 | 단점 |
|---|---|---|---|
| A. 스냅샷을 git 에 커밋 (추천) | 소유자가 로컬에서 수집 스크립트를 돌려 `content/code/` 에 JSON 을 쓰고 PR 로 넣는다 | 원본은 git 원칙 유지. 빌드가 결정적(같은 커밋 = 같은 자료 = 같은 답). 시크릿 없는 build 잡 그대로. 공개 승인이 PR 리뷰라는 눈에 보이는 행위가 된다 | 새 PR 이 생겨도 스크립트를 다시 돌려야 들어온다 |
| B. 배포 때 수집 | deploy 잡이 GitHub API 를 부른다 | 손이 안 간다 | 같은 커밋을 다시 배포해도 자료가 달라진다(롤백이 자료를 되돌리지 못한다). 토큰이 배포 잡에 하나 더 늘어난다. 실패 지점 추가 |
| C. 질문 때 실시간 조회 | 워커가 답하는 중에 GitHub 을 부른다 | 항상 최신 | 같은 근거 같은 답이 깨진다. 지연, 비용, 레이트 리밋(비인증 시간당 60회) |

A 를 추천한다. 근거 수집이 핵심 도메인이고 "검증된 근거" 규칙을 수집 시점에 지키기로 했으므로, 수집을 사람이 보는
시점(스냅샷 PR)에 두는 것이 그 정의와 맞는다.

### 3.2 무엇을 근거로 인정하나 (검증 규칙)

아래 규칙은 GitHub 를 부르는 코드와 떼어 순수 module 하나(`scripts/code-evidence/verify.mjs`)에 둔다(6절 후보 2).
통과하지 못한 것은 스냅샷에 넣지 않고, 버린 이유는 화면에 출력만 한다.

| 항목 | 규칙 | 이유 |
|---|---|---|
| 저장소 | 수집 시점에 `private: false` | 누구나 열 수 있어야 근거다 |
| PR | 작성자 계정이 소유자(GitHub user id 로 비교, 로그인 이름은 바뀔 수 있다)이고 **머지됨** | PR 작성자는 GitHub 계정으로 확인된다. 머지는 다른 사람이 받아들였다는 약한 제3자 확인이다 |
| 커밋 | PR 안의 커밋만. 작성자가 소유자 계정에 연결된 것(`author.id`) | 커밋 작성자 이메일은 아무나 적을 수 있다. 계정 연결이 없으면 넣지 않는다 |
| 닫힌 PR, 머지 안 된 PR | 넣지 않는다 | 결과가 반영되지 않은 작업을 "한 일"로 읽게 된다 |
| 링크 | PR 주소와 `pull/<n>/commits/<sha>` 를 쓴다 | 브랜치를 지우거나 강제 push 해도 PR 이 커밋을 붙잡아 둔다. 저장소 기본 주소의 `commit/<sha>` 는 참조가 사라지면 깨질 수 있다 |

소유자 단독 저장소(chan99k/*)는 머지도 소유자가 하므로 "머지 = 제3자 확인"이 성립하지 않는다. 원본은 누구나 열 수 있으니
근거로는 쓰고, 답에서 이 차이를 따로 드러내지 않는다(2026-12-07 소유자 결정). 다만 모델이 "팀이 리뷰했다"고 지어내지 않도록
자료에 리뷰 정보 자체를 넣지 않는다(3.3).

### 3.3 무엇을 담나 (개인정보와 크기)

담는 것: PR 번호, 제목, 본문(소유자가 쓴 글), 머지 시각(일 단위), 커밋 sha 와 메시지 첫 줄과 본문, 바뀐 파일 경로와 증감 줄 수.

담지 않는 것:

- 다른 사람의 리뷰 댓글과 이름, 커밋 작성자 이메일. 팀원의 글과 신원은 우리 근거가 아니고 개인정보다
- PR 본문의 `@멘션` 은 수집 때 통째로 지운다(2026-12-07 소유자 결정)
- diff 본문. 크고, 원본 링크를 열면 보인다. 코드 조각을 근거로 쓸지는 미룬다(2026-12-07 소유자 결정)

**PR 본문을 수집하지 않고 GitHub 화면을 출처 패널에 임베드하면 되지 않나?** 검토했고 두 가지 이유로 수집은 남긴다.

1. **임베드가 막혀 있다.** github.com 은 `X-Frame-Options: DENY` 를 보낸다(2026-12-07 응답 헤더로 확인). 다른 사이트의
   iframe 안에서는 PR 화면이 그려지지 않는다.
2. **모델이 읽을 글자가 필요하다.** 모델은 자료로 받은 글자만 근거로 쓰고 별칭으로 인용한다. 본문을 수집하지 않으면 모델은
   PR 제목 말고는 아는 것이 없어 "이 PR 에서 무엇을 했나"에 답할 수 없다.

그래서 역할을 나눈다. **모델에게는 수집한 본문을 주고, 사람에게는 원본을 연다.** 사람에게 근거를 보여 주는 방식은
바꿔 끼울 수 있게 기능부터 정의하고, 지금은 우리 사본을 그리는 패널을 첫 구현으로 쓴다(3.8).

### 3.4 공개 경계

첫 저장소는 Giftify 팀 저장소 둘이다(2026-12-07 소유자 결정, 둘 다 공개).

- https://github.com/prgrms-be-adv-devcourse/beadv4_4_Team201_BE
- https://github.com/prgrms-be-adv-devcourse/beadv4_4_Team201_FE

프로젝트 하나에 저장소가 여럿이므로, 화면 링크용인 기존 `github`(URL 하나, `projects/[slug]/page.tsx` 가 씀)는 그대로 두고
프로젝트 frontmatter 에 근거용 목록을 따로 더한다.

```yaml
# content/projects/giftify.mdx
codeEvidence:
  repos:
    - https://github.com/prgrms-be-adv-devcourse/beadv4_4_Team201_BE
    - https://github.com/prgrms-be-adv-devcourse/beadv4_4_Team201_FE
  exclude: []            # 빼고 싶은 PR, 예: ["BE#12"]
```

- 근거로 들이는 저장소 = 공개된 프로젝트(`draft: false`)의 `codeEvidence.repos`. 프로젝트를 draft 로 내리면 코드 근거도
  함께 빠진다. 공개 경계가 하나 더 늘지 않는다
- 스크립트가 쓰는 스냅샷은 저장소마다 따로 둔다(`content/code/<owner>--<repo>.snapshot.json`). 손 편집 파일과 생성 파일을
  섞으면 스크립트가 손 편집을 덮어쓸 수 있다
- 저장소 하나 = 자료 문서 하나(3.5)이고, 묶음에서는 두 저장소가 각각 한 줄로 프로젝트 아래에 묶인다

`scripts/check-draft-leak.mjs` 에 새 컬렉션을 더한다. `content/` 는 배포 가드의 접두사 안이라 가드 목록은 그대로다.
수집 스크립트(`scripts/code-evidence/`)는 빌드와 배포가 부르지 않으므로 가드 목록에 넣지 않는다.

### 3.5 자료 모양: 기존 문서 구조에 얹는다

새 도구를 만들지 않고 `list_sections` / `read_section` 을 그대로 쓴다. 저장소 하나를 문서 한 편으로 본다.

```
public:doc:repo:<owner>/<name>
  title:     "Giftify (팀 저장소)"
  permalink: https://github.com/<owner>/<name>
  sections:  [{ id: "pr-123", title: "#123 결제 멱등 키 도입" }, ...]   <- PR 하나 = 섹션 하나
  paragraphs:
    { id: "pr-123-body-1",   section: "pr-123", text: "...",
      origin: { url: ".../pull/123", where: "github", capturedAt: "2026-12-11" } }
    { id: "pr-123-c-1a2b3c", section: "pr-123", text: "커밋: ...",
      origin: { url: ".../pull/123/commits/1a2b3c...", where: "github", capturedAt: "2026-12-11" } }
    { id: "pr-123-files",    section: "pr-123", text: "바뀐 파일: src/pay/... (+120 -30) ...",
      origin: { url: ".../pull/123/files", where: "github", capturedAt: "2026-12-11" } }
```

```
 모델:  list_sections("repo:o/giftify")      -> PR 목록 (섹션 id 와 제목)
        read_section("repo:o/giftify","pr-123") -> 문단마다 s 별칭
 답:    "... 멱등 키로 중복 결제를 막았다 [[s4]]"
 서버:  s4 -> paragraphs[].origin -> 출처 패널에 GitHub 링크
```

묶음(`public:bundle`)에는 저장소마다 한 줄(제목, 요약)만 들어간다. PR 을 묶음에 나열하면 PR 이 수십 개만 돼도
토큰 상한(2만)을 압박한다(글 57편의 섹션 제목만으로 상한을 넘었던 2026-12-03 측정과 같은 이유).

**원본 위치(`origin`)는 자료를 만들 때 문단마다 풀어 둔다**(6절 후보 1). 글과 프로젝트 문단은
`{ url: "<permalink>#<pid>", where: "site" }`, 코드 근거 문단은 위처럼 GitHub 주소다. FAQ, 승인 표현, 소개처럼 원문 페이지가
없는 출처는 `origin` 을 비운다. 인용, 출처 패널, 프리셋 출처는 이 값을 옮기기만 하고 주소를 조립하지 않는다.

**공개 자료 조립은 빌드가 한다**(6절 후보 4). 워커 도메인의 순수 함수 `buildPublicCorpus` 를 velite `prepare` 가 부르고
`.velite/public-corpus.json` 을 낸다. 업로드는 그 결과를 KV 에 쓰고 남은 키를 지우기만 한다. 토큰 상한 초과가 배포 전
build 잡에서 걸리고, `corpus-plan.mjs` 가 들고 있던 판 번호와 상한의 사본이 없어진다.

바꿔야 하는 곳:

| 파일 | 변경 |
|---|---|
| `workers/interview/src/domain/chat/PublicCorpus.ts` | `DOC_KINDS`(`post`, `project`, `repo`) 상수 배열이 정본. 문단에 선택 필드 `origin`. `parseDocName` 정규식을 `DOC_KINDS` 로 만들고 `repo:<owner>/<name>` 을 받게 |
| `workers/interview/src/domain/chat/PublicCorpusBuild.ts` (새) | `buildPublicCorpus(velite 자료, 스냅샷)`: published 고르기, 문단별 `origin`, 묶음과 토큰 상한, 프로젝트가 공개일 때만 저장소 문서 |
| `workers/interview/src/domain/chat/Citation.ts` | 주소 조립을 지우고 `origin` 을 옮긴다. `SOURCE_KINDS` 상수 배열에 `repo` |
| `workers/interview/src/application/` (새 `PublicLibrary`) | 턴 시작에 묶음과 함께 만들고 `open(ref: DocRef)` 가 목록 밖 문서는 `null`. `runTool` 과 선택 첨부가 이것만 부르고 `isPublished` 는 지운다(6절 후보 5) |
| `workers/interview/src/domain/chat/ChatPrompt.ts` | 지시문에 "PR 과 커밋은 소유자가 한 일의 기록이다. 코드 품질을 평가하지 말고 기록된 내용만 말한다" 한 줄 |
| `velite.config.ts` | 프로젝트 `codeEvidence`, `code` 스냅샷 컬렉션, 문단 `origin`, `prepare` 에서 `buildPublicCorpus` |
| `src/lib/faqBuild.ts`, `src/lib/faq.ts` | 프리셋 출처도 `origin` 을 옮긴다. 라벨은 `Record<SourceKind, string>` 으로(종류가 늘었는데 라벨이 없으면 타입 검사 실패) |
| `src/components/chat/SourcePanel.tsx` | kind 분기 대신 `origin` 으로 링크를 그린다(3.8) |
| `workers/interview/scripts/upload-corpus.mjs`, `corpus-plan.mjs` | 계획 생성을 지우고 `.velite/public-corpus.json` 의 키를 쓰고 지우기만 |

**판 번호.** `origin` 과 새 kind 는 더하기만 하는 변경이라 판 1을 유지한다. 파서는 `origin` 이 없는 문단을 "원본 없음"으로
읽는다. 워커가 먼저 배포되고 업로드가 끝나기 전 잠깐은 링크만 빠지고 채팅은 그대로 된다. 판을 올려야 할 때는 파서가
1과 2를 함께 받는 배포를 한 번 거친다.

### 3.6 같은 근거, 같은 답

스냅샷이 git 커밋에 묶이므로 같은 배포는 같은 자료를 쓴다. PR 본문이 GitHub 에서 나중에 고쳐져도 다시 수집하기 전에는
자료가 바뀌지 않는다. 대신 원본 링크를 연 사람이 고쳐진 본문을 볼 수 있다. 스냅샷에 수집 시각을 PR 마다 남기고, 출처 패널은
"2026-12-07에 가져온 사본"처럼 날짜만 보인다. 수집을 다시 돌려도 내용이 같은 PR 은 예전 수집 시각을 유지해서
아무것도 안 바뀌면 diff 가 생기지 않는다. 정렬은 PR 번호와 커밋 순서로 고정한다.

### 3.7 깨진 근거

저장소가 비공개로 바뀌거나 지워지면 링크가 깨지고 더는 근거가 아니다. 수집 스크립트의 `--check` 모드는 같은 검증 module 을 새 원자료로
다시 돌려 커밋된 스냅샷과 비교한다. 저장소가 비공개로 바뀌었거나 PR 이 열리지 않으면 실패, PR 본문이 고쳐진 것은 경고다
(스냅샷이 고정된 근거다). 실패하면 소유자가 그 프로젝트의 `codeEvidence.repos` 에서 저장소를 빼고 배포한다.
`test.yml` 에 넣으면 네트워크에 기대는 테스트가 생기므로, 배포 전 수동 점검 항목으로 둔다(git.md 체크 목록에 한 줄).

### 3.8 원본 보기: 기능을 계약으로 먼저 정의한다 (2026-12-07 결정, 2026-12-11 범위 조정)

**풀려는 문제.** 채용자가 답의 한 문장을 보고 "정말 그 원본에 그렇게 적혀 있나"를 그 자리에서 확인하고, 원하면
원본 자체로 넘어가는 것. 성공 기준(원본을 연다)이 걸린 지점이기도 하다.

**기능 정의 (어떤 구현이든 지켜야 하는 계약)**

1. 인용 번호 하나를 누르면 그 출처의 **인용된 부분**이 보인다. 앞뒤 맥락(같은 섹션)도 볼 수 있다
2. 보이는 내용이 **원본과 같은 것인지** 알 수 있다. 사본이면 수집 날짜를 보이고, 원본이 있으면 원본으로 가는 링크가 있다
3. 원본으로 가는 동작은 **세어진다**. 처리방침과 동의 문구를 고친 뒤 `/r/...` 로 바꾸면서 이 항목을 계약에 더한다(5절)
4. 화면에 그리는 글자는 **서버가 자료에서 꺼낸 것**이다. 브라우저가 외부 페이지를 긁어 오지 않는다
5. 실패해도 답은 남는다. 보여 주기에 실패하면 원본 링크만 남긴다

**지금의 구현: 패널 하나, 계약 테스트.** 12월 7일에는 `SourceViewer` 포트와 adapter 넷(`SnapshotPanel`, `LinkOnly`,
`EmbedFrame`, `ApiRender`)을 적었다. 그런데 실제로 쓰이는 것은 사본 패널 하나다. `EmbedFrame` 은 GitHub 가 막고,
`ApiRender` 는 4번 계약을 깨고, `LinkOnly` 는 문단이 0개인 패널과 같다. 달라지는 것은 동작이 아니라 데이터(`origin.where`)라서
지금 포트를 나누면 분기만 늘어난다. 그래서 (2026-12-11 소유자 결정)

- 위 계약을 `SourcePanel` 의 계약 테스트로 적는다. 화면 테스트 관례대로 `renderToStaticMarkup` 으로 마크업을 보고
  (`chatRender.test.ts` 옆), 클릭 흐름은 store 테스트가 본다
- 패널은 `origin` 으로 그린다. `where: "site"` 는 지금처럼 같은 탭의 "글에서 보기"와 문단 포커스, `where: "github"` 는
  새 탭의 "GitHub에서 열기"(`rel="noopener noreferrer"`), `origin` 이 없으면 링크를 그리지 않는다
- 원본 링크는 당분간 `origin.url` 로 바로 간다
- 두 번째 구현이 실제로 필요해지는 날(예: 임베드를 허용하는 출처) 같은 계약 테스트를 기준으로 `SourceViewer` 타입을 연다

## 4. 흐름 정리

```
 소유자 로컬
   node scripts/code-evidence/harvest.mjs giftify   (gh 토큰은 로컬에만)
     ├─ GitHub adapter: API 응답을 최소 모양으로 정규화
     ├─ verifyEvidence(raw, { ownerId, exclude }) -> { snapshot, rejected }
     │    공개 저장소, 소유자 id 로 머지된 PR, 계정 연결 커밋, 멘션과 이메일 제거
     ├─ rejected 는 화면에 출력만
     └─ content/code/<owner>--<repo>.snapshot.json 갱신
   git diff 로 확인 -> PR -> 머지 (공개 승인)
 소유자 배포 (Actions deploy)
   build 잡: velite build -> buildPublicCorpus(published 만, 문단별 origin, 상한 검사)
             -> .velite/public-corpus.json
   deploy 잡: wrangler deploy -> 업로드(키 쓰기와 지우기만) -> KV public:doc:repo:...
 채팅
   PublicLibrary.open(ref) -> list_sections / read_section -> 별칭 -> origin -> 출처 패널
```

## 5. MCP 접점 (짧게)

목표: 채용자가 자기 에이전트에서 같은 근거로 묻는다. 최신 MCP 명세(2026-07-28 판)는 원격 서버를 stateless 로 돌리기
쉬워졌다. 워커 한 경로(`/api/mcp`, 가칭)에 붙이는 것을 전제로 한다. 인증 방식의 세부는 명세를 다시 읽고 정한다(확인 필요).

| 안 | 노출하는 도구 | 장점 | 단점 |
|---|---|---|---|
| A. `ask` 하나 (추천, 먼저) | 질문 -> 지금과 같은 답(글 + 출처 URL) | 불변 조건(근거로만, 같은 답), 턴 한도, 월 비용 상한을 모두 우리 코드가 지킨다. 기존 `AnswerChat` 재사용 | 상대 에이전트가 답을 다시 요약하며 출처를 떨굴 수 있다 |
| B. A + 읽기 도구 | `list_docs`, `read_section` (모델 호출 없음) | 공개 자료라 새로 새는 것이 없다. 비용 0 | 답을 만드는 쪽이 상대 모델이라 "근거로만 답한다"를 우리가 보장하지 못한다 |

공통 규칙:

- 초대 토큰으로만 연다. 초대 링크 module(`InviteLinks`)과 DO `InviteState` 를 그대로 거쳐 회수, 턴 수, 만료가 웹과 같다
- `CHAT_ENABLED` 가 꺼져 있으면 MCP 도 닫힌다
- 동의(ADR-045 결정 5)는 웹에서 받는다. 동의 전 `ask` 는 동의 페이지 주소를 담은 오류를 돌려준다
- 질문과 답 본문을 저장하지 않는 규칙도 같다

### 원본 열기 세기 (2026-12-07 소유자 결정: 센다, 처리방침 수정 뒤)

성공 기준 "답에 붙은 원본을 연다"를 관측하려고 출처의 "원본 열기"를 센다. 웹과 MCP 를 같은 방식으로 센다.

```
 출처 링크  https://blog.chan99k.dev/r/<턴 안 출처 토큰>
   워커: 초대 확인 -> 그 초대의 "원본 연 횟수" +1 (InviteState DO 필드) -> 302 로 GitHub 또는 글 문단
```

- 남기는 것은 초대별 횟수(와 필요하면 출처 종류별 횟수) 하나다. 어느 문단을 열었는지는 이미 턴 기록에 남는 인용 id 범위를 넘지 않는다
- 질문과 답 본문은 여전히 남기지 않는다
- 기록 항목이 하나 늘므로 **처리방침과 동의 문구를 고쳐야 한다**(ADR-045 결정 5). 이 수정이 이 기능의 선행 조건이다
- 열린 리다이렉트(아무 주소로나 보내는 것)가 되지 않게, 토큰은 서버가 발급한 출처만 가리키고 이동할 주소는 서버가 자료에서 꺼낸다
- 웹 화면은 링크를 우리 도메인으로 바꾸는 대신 클릭 때 비콘을 보내는 방법도 있다. MCP 는 비콘을 쓸 수 없어 리다이렉트로 통일하는 쪽을 추천한다

## 6. 아키텍처 리뷰 결정 (2026-12-11)

리뷰 보고서(`architecture-review-code-evidence.html`, 프로젝트 파일)의 후보 다섯 개를 모두 이 설계에 넣기로 소유자가 정했다.
세부는 3절 각 항목에 반영했다.

| 후보 | 결정 | 반영한 곳 |
|---|---|---|
| 1. 근거 문단이 자기 원본 위치를 갖는다 | velite 가 문단마다 `origin { url, where, capturedAt? }` 을 풀고 나머지는 옮기기만. 원문 없는 출처는 비움. 판 1 유지 | 3.5 |
| 2. 근거 검증을 순수 module 로 | `scripts/code-evidence/verify.mjs`, `verifyEvidence(raw, { ownerId, exclude }) -> { snapshot, rejected }`. GitHub adapter 가 최소 모양으로 정규화. fixture 는 손으로 쓴 것만(실제 응답에는 팀원 정보가 있다) | 3.2, 3.6, 3.7, 4 |
| 3. 원본 보기 | 포트 타입은 아직 만들지 않고 기능 5가지를 계약 테스트로. 원본 이동은 당분간 직접 링크 | 3.8 |
| 4. 공개 자료 규칙 공유 | 워커 도메인 `buildPublicCorpus` 를 velite 가 부르고 업로드는 쓰기와 지우기만. 종류 목록 정본은 워커 도메인, 라벨은 사이트에서 `Record<SourceKind, string>`. `posts:` 키 정리는 범위 밖. 왕복 테스트는 워커 테스트 | 3.5 |
| 5. 목록에 있는 문서만 연다 | application 의 `PublicLibrary.open(ref: DocRef)` 한 곳. 포트와 adapter 둘은 그대로. 문서 이름 풀이는 도구 경계에 | 3.5 |

## 7. 소유자 결정 (2026-12-07, 2026-12-11)

| # | 질문 | 결정 |
|---|---|---|
| 1 | 첫 저장소 | Giftify 팀 저장소 BE, FE 둘(공개). `giftify.mdx` 의 `codeEvidence.repos` 에 적는다(3.4) |
| 2 | 단독 저장소 PR 의 "리뷰 없음" 표시 | 드러내지 않는다 |
| 3 | 멘션, 원본 보기 | 멘션은 지운다. 원본 보기는 기능을 먼저 정의한다. 12-11 에 포트 타입 없이 계약 테스트로 범위 조정(3.3, 3.8) |
| 4 | diff 조각 | 미룬다 |
| 5 | MCP | `ask` 하나로 시작(A) |
| 6 | 원본 열기 세기 | 센다. 처리방침과 동의 문구 수정이 선행(5절). 그 전까지 원본 링크는 직접 이동 |
| 7 | 아키텍처 리뷰 후보 1~5 | 모두 반영(6절) |

## 8. 구현 조각

순서는 앞 조각이 뒤 조각의 바탕이 되도록 잡았다. 1~3은 코드 근거 없이도 지금 채팅에 쓸모가 있다.

1. 종류 목록 정본(`DOC_KINDS`, `SOURCE_KINDS`)과 `PublicLibrary.open`(후보 4 일부, 5)
2. 문단별 `origin` 과 `buildPublicCorpus` 를 velite 로, 업로드는 쓰기와 지우기만, 왕복 테스트(후보 1, 4)
3. `SourcePanel` 계약 테스트와 `origin` 기반 링크(후보 3)
4. 검증 module 과 fixture 테스트, GitHub adapter, 수집 스크립트와 `--check`(후보 2)
5. `repo` 문서 종류, 프로젝트 `codeEvidence`, 스냅샷 컬렉션, `check-draft-leak` 확장, Giftify BE/FE 첫 수집
6. ADR-050 과 `domain-language.yaml`, `prd.yaml` 갱신
7. 원본 열기 세기(처리방침, 동의 문구 수정 먼저)
8. (별도) MCP `ask` 접점

## 참고

- MCP 2026-07-28 판 변경 내역: https://modelcontextprotocol.io/specification/2026-07-28/changelog
- 발표 글: https://blog.modelcontextprotocol.io/posts/2026-07-28/
