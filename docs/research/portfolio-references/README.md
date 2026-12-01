# 인터랙티브 포트폴리오 레퍼런스

> 조사일 2026-11-30. 23곳 — 백엔드 성향 6, AI 챗 4, 터미널·OS형 5, 프론트엔드 8(완성도 기준).
> 백엔드 전용 인터랙티브 포트폴리오는 표본 자체가 적어, 백엔드 6곳 중 3곳(API Doc, itslokeshx, Charles Chow)은 학생·개인 작업이다.
> 캡처는 `shots/`에 있다 (1440×900 JPEG, 사이트당 2장: `-1` 첫 화면, `-2` 스크롤/조작 후. samwho만 홈과 글 한 편으로 4장).

> 실제 백엔드에 연결된 라이브 요소(실시간 메트릭, API 플레이그라운드)는 포트폴리오에서 쓸 만한 사례가 없어
> 제품 회사의 공개 데모에서 따로 모았다 → [live-demos.md](live-demos.md)

## 읽는 법

기술 스택 칸의 표기:

- **관측** — 캡처 시점에 응답 헤더·스크립트 경로·폰트·캔버스에서 직접 확인한 것
- **공개** — 작성자가 글이나 저장소에 밝힌 것 (출처 링크)
- **알려짐** — 널리 알려졌지만 이번 조사에서 직접 확인하지는 않은 것. 인용 전 재확인 필요

## 한눈에

| 사이트 | 분류 | 인터랙션 방식 | 핵심 스택 |
|---|---|---|---|
| [samwho.dev](https://samwho.dev/) | 백엔드 | 본문 속 시뮬레이션 | 정적 사이트 + 글별 JS 번들 |
| [eieio.games](https://eieio.games/) | 백엔드 | 실시간 멀티플레이 실험 모음 | Next.js, Cloudflare |
| [brandur.org](https://brandur.org/) | 백엔드 | (정적) 타이포·사진 중심 | S3 + CloudFront 정적 호스팅 |
| [Charles Chow](https://yaochongchow.github.io/) | 백엔드 | 스크롤 연출 + 스킬 탐색기 | 바닐라 JS, GitHub Pages |
| [API Doc Portfolio](https://portfolio-google-ia-dock-733503802301.europe-west1.run.app) | 백엔드 | API 문서 UI + 커맨드 입력 | React + Vite, Cloud Run |
| [itslokeshx](https://itslokeshx.vercel.app/) | 백엔드풍 | 시스템 콘솔 연출 + 터미널 | Next.js App Router, Vercel |
| [akrom.dev](https://akrom.dev/) | AI 챗 | 플로팅 챗 + 출처 칩 | Astro, Cloudflare |
| [Yuka T.](https://portfolio-frontend-nmjgda3laq-uc.a.run.app/) | AI 챗 | 히어로에 놓인 챗 + 빠른 질문 | Vite, FastAPI + FAISS, Cloud Run |
| [Ask Rich](https://www.myrobertson.com/ask-rich.html) | AI 챗 | 리크루터용 질문 프리셋 + 챗 | Cloudflare, 별도 챗 API |
| [mjdashtaki.com](https://mjdashtaki.com/) | AI 챗 | 1인칭 "AI Twin" 패널 | Next.js App Router, Vercel |
| [kuber.studio](https://kuber.studio/) | 터미널 | 단축 명령 터미널 | GitHub Pages |
| [term.m4tt72.com](https://term.m4tt72.com/) | 터미널 | 명령어 입력이 전부 | Vite 빌드, Cloudflare |
| [ujjwalvivek.com](https://ujjwalvivek.com/) | 시스템 | 커맨드 팔레트 + 자작 엔진 게임 | Zola + TypeScript, Rust/WASM |
| [dustinbrett.com](https://dustinbrett.com/) | OS형 | 브라우저 안의 데스크톱 OS | Next.js, Cloudflare |
| [henryheffernan.com](https://henryheffernan.com/) | OS형 3D | 3D 책상 → 모니터 속 OS | Three.js, Vercel |
| [bruno-simon.com](https://bruno-simon.com/) | 프론트 3D | 자동차를 몰아 탐색 | Three.js + Vite |
| [joshwcomeau.com](https://www.joshwcomeau.com/) | 프론트 | 인터랙티브 튜토리얼 | Next.js App Router |
| [rauno.me](https://rauno.me/) | 프론트 | 가로 스크롤 캔버스 | Next.js |
| [brittanychiang.com](https://brittanychiang.com/) | 프론트 | 스크롤 연동 내비 + 스포트라이트 | Next.js + Tailwind |
| [antfu.me](https://antfu.me/) | 프론트 | 제너러티브 배경 | Vue + Vite, Netlify |
| [maggieappleton.com](https://maggieappleton.com/) | 프론트 | 일러스트 에세이 정원 | Astro |
| [leerob.com](https://leerob.com/) | 프론트 | (정적) 극단적 단순함 | Next.js App Router |
| [brianlovin.com](https://brianlovin.com/) | 프론트 | (정적) 텍스트 목록 홈 + 내장 미니 앱 | Next.js App Router |

## 백엔드 성향

### samwho.dev — Sam Rose

![samwho 홈](shots/samwho-1.jpg)
![Load Balancing 글](shots/samwho-lb-2.jpg)

- **무엇**: 로드 밸런싱, 블룸 필터, 해싱, 메모리 할당, Big O 같은 백엔드 주제를 글 속 시뮬레이션으로 설명한다.
  글을 읽다가 슬라이더로 요청 속도를 올리면 서버가 요청을 떨구는 것이 바로 보인다.
- **스택 (관측)**: nginx 직접 서빙. 글마다 독립된 JS 번들(`/js/build/load-balancing/index.js?h=…`)을 싣는다.
  Next/Nuxt 같은 프레임워크 흔적이 없다. 시뮬레이션은 커스텀 엘리먼트(웹 컴포넌트)의 shadow DOM 안 `<canvas>`에 그리고,
  글 HTML에 `pixijs.com` 문자열이 있다 (PixiJS 사용으로 보인다).
- **배울 점**: 백엔드 개발자가 "보여줄 UI가 없다"는 문제를 가장 잘 푼 사례.
  색으로 용어를 고정한다(요청=초록, 드롭=주황, 서버=회색, 로드 밸런서=검정) — 본문 단어와 그림의 색이 일치한다.
- 다른 캡처: [홈 스크롤](shots/samwho-2.jpg), [글 상단](shots/samwho-lb-1.jpg)

### eieio.games — Nolen Royalty

![eieio 홈](shots/eieio-1.jpg)

- **무엇**: One Million Checkboxes, Every UUID Dot Com, ssh로 하는 MMO 스네이크 같은 실험을 카드 그리드로 모았다.
  카드마다 `site`, `blog`, `code` 같은 링크가 붙는다 (조합은 카드마다 다르고, `scaling`은 One Million Checkboxes에만 있다).
- **스택 (관측)**: Next.js(Pages Router), Cloudflare, Plausible 분석, 커스텀 웹폰트.
- **배울 점**: 프로젝트 하나에 "돌아가는 것 / 만든 이야기 / 코드"를 한 줄로 묶는 카드 구조.
  One Million Checkboxes처럼 스케일링 회고가 붙으면 그 글이 백엔드 역량의 증거가 된다.
- 스케일링 회고 글 — 실제 서비스 영상과 손그림 아키텍처 다이어그램(nginx → Flask → Redis pubsub)으로 설명한다:

![eieio 스케일링 글](shots/eieio-scaling-2.jpg)

- 다른 캡처: [그리드 스크롤](shots/eieio-2.jpg), [스케일링 글 상단](shots/eieio-scaling-1.jpg)

### brandur.org — Brandur Leach

![brandur 홈](shots/brandur-1.jpg)

- **무엇**: Postgres·API 설계 글로 알려진 백엔드 엔지니어의 사이트. 인터랙션은 거의 없고 타이포그래피와 사진이 전부다.
  글을 articles / atoms / fragments로 길이·성격별로 나눈다.
- **스택 (관측)**: S3 + CloudFront 정적 호스팅, Tailwind 흔적. **(알려짐)** 직접 만든 Go 정적 생성기.
- **배울 점**: 인터랙션 없이도 완성도가 나오는 기준선. 콘텐츠 유형을 길이별로 나누는 분류 체계.
- 다른 캡처: [홈 하단](shots/brandur-2.jpg), [Articles 목록](shots/brandur-articles.jpg)

### Charles Chow — Backend and Real-Time Systems Engineer

![yaochongchow 홈](shots/yaochongchow-1.jpg)

- **무엇**: 히어로에서 실제 텔레메트리 로그 화면을 기기 목업 안에 보여주고, "I build: Telemetry"가 바뀐다.
  아래에 Software / Machine Learning / Robotics / Education 탭으로 나뉜 스킬 탐색기가 있다.
- **스택 (관측)**: GitHub Pages, 프레임워크 없이 `script.js` + `apple.js`, Google Fonts
  (Playfair Display, Plus Jakarta Sans, IBM Plex Mono).
- **배울 점**: 백엔드 결과물을 "터미널 로그가 흐르는 화면"으로 시각화. 우측 고정 섹션 내비.
- 다른 캡처: [스킬 탐색기](shots/yaochongchow-2.jpg)

### API Doc Portfolio — Luis Mendez Villanueva

![geraq 프로필](shots/geraq-apidoc-1.jpg)

- **무엇**: 포트폴리오 전체가 API 문서다. 사이드바가 엔드포인트 목록이고, 프로필은 `GET /profile`,
  스킬은 `GET /skills`의 응답 JSON처럼 그려진다. 상단에 커맨드 입력창이 있다.
- **스택 (관측)**: React + Vite, Google Cloud Run, devicon 아이콘 폰트.
  **(공개)** [작성 글](https://dev.to/geraq/api-doc-portfolio-3lk2), [저장소](https://github.com/iGeraQ/portfolio-api-doc).
- **배울 점**: 백엔드 개발자에게 익숙한 문서 형식을 그대로 UI 메타포로 쓴다. 구현 비용이 낮다.
- 다른 캡처: [/skills 응답](shots/geraq-apidoc-2.jpg)

### itslokeshx — "Portfolio Like a System"

![itslokeshx 홈](shots/itslokeshx-1.jpg)

- **무엇**: `CONNECTED`, `SYSTEM ONLINE` 상태 표시와 부팅 로그가 찍히는 터미널 창, 스킬을 노드 그래프로 그린 About.
- **스택 (관측)**: Next.js App Router(Turbopack), Vercel, 캔버스 2개, Space Grotesk / Fira Code / Inter.
  `generator` 메타가 `v0.app`이다. **(공개)** [작성 글](https://dev.to/itslokeshx/i-built-a-portfolio-like-a-system-not-a-resume-1kh9), [저장소](https://github.com/itslokeshx/portfolio).
- **주의**: 연출은 좋지만 "50+ 프로젝트" 식의 숫자 카드는 근거가 약해 보인다. 형식만 참고.
- 다른 캡처: [About 노드 그래프](shots/itslokeshx-2.jpg)

## AI 챗이 붙은 포트폴리오

방문자가 포트폴리오 주인에 대해 질문하면 LLM이 답하는 유형. 캡처 때 질문을 던져 봤고, 실제 답변까지 받은 곳은 akrom, Yuka T., Ask Rich 세 곳이다.

### akrom.dev — Akramjon

![akrom 챗 응답](shots/akrom-chat.jpg)

- **무엇**: 우하단 플로팅 버튼을 누르면 "Ask about Akrom" 패널이 열린다. "What backend work have you done?"을 물으니
  프로젝트별 백엔드 스택을 정리해 답했고, 답 아래에 근거가 된 프로젝트·경력 항목이 칩으로 붙었다.
- **스택 (관측)**: Astro, Cloudflare. 챗은 같은 도메인의 `POST /api/chat`로 간다.
  **(공개, [작성 글](https://dev.to/akromdev/i-built-an-ai-chatbot-that-knows-everything-about-me-4jeb))** 로컬 임베딩 + JSON 파일로 벡터 DB 없이 구성, 월 비용 0.
- **배울 점**: 답변에 출처 칩을 붙여 "지어낸 답이 아니다"를 보여준다. 개인 사이트 분량이면 벡터 DB가 필요 없다는 판단.
- 다른 캡처: [홈](shots/akrom-1.jpg)

### Yuka T. — Portfolio Assistant

![yukaty 챗](shots/yukaty-chat.jpg)

- **무엇**: 챗이 플로팅 위젯이 아니라 히어로 한가운데에 있다. 답변 말투를 Professional / Plain으로 토글하고,
  The Pitch / How I Work / My Background / Technical Details 빠른 질문 버튼을 둔다.
- **스택 (관측)**: Vite 번들, Cloud Run. 화면에 "Powered by Gemini + RAG"라고 적혀 있다.
  빠른 질문 버튼은 API 호출 없이 바로 답이 떴다 — 미리 써 둔 응답이다.
  **(공개, [작성 글](https://dev.to/yukaty/a-portfolio-that-actually-gets-read-3j0n))** FastAPI + FAISS 백엔드, React 프런트.
- **배울 점**: 미리 써 둔 빠른 응답이 LLM이 느리거나 실패할 때의 안전망이 된다. 첫 방문자가 무엇을 물을지 고민하지 않아도 된다.
- **주의**: DEV 챌린지 출품작의 Cloud Run 임시 주소다. 언제든 내려갈 수 있다.
- 다른 캡처: [스킬·경력 섹션](shots/yukaty-2.jpg)

### Ask Rich — Rich Robertson

![askrich 답변](shots/askrich-answer.jpg)

- **무엇**: "기술 평가용 리크루터 코파일럿"이라고 스스로 규정한 전용 페이지. 왼쪽에 채용 담당자가 물을 법한 질문 6개
  (성과 수치, 팀 간 리더십, 아키텍처 깊이, 직무 적합성 등)를 두고, 답변에 출처 인용이 붙는다고 안내한다.
  아래 Related Reading은 부하 상황의 장애, 재시도와 멱등성, 큐 설계 글로 이어진다.
- **스택 (관측)**: Cloudflare. 챗 API는 별도 호스트(`api.myrobertson.com/api/chat`)다. 푸터에 `llms.txt`, `knowledge.json` 링크가 있다.
- **답변 (관측)**: 프리셋 질문 "Oracle CNS 마이그레이션의 측정 가능한 성과는?"에 세 줄 요약으로 답했다
  ($2M 규모 계약 일정 지원, 확장성 개선, 운영 준비도 개선). 답 아래에 접을 수 있는 `Citations (4)`와
  `Was this helpful? Yes / No` 피드백 버튼이 붙는다.
- **배울 점**: 면접관용 AI와 가장 가까운 사례. 질문을 "채용 평가 관점"으로 미리 설계하고, 챗 옆에 깊이 있는 글을 붙여 검증 경로를 준다. 답변마다 인용 수와 피드백 버튼을 붙인 것도 그대로 가져올 만하다.
- 다른 캡처: [첫 화면](shots/askrich-1.jpg), [하단 Related Reading](shots/askrich-2.jpg)

### mjdashtaki.com — "AI Twin"

![mjdashtaki 챗 패널](shots/mjdashtaki-chat.jpg)

- **무엇**: 우하단 "Ask MJ's AI Twin" 버튼으로 패널을 연다. 1인칭으로 답하는 설정이고,
  입력창 아래에 "답변은 내 글에서 가져오며 틀릴 수 있다"는 고지가 있다.
- **스택 (관측)**: Next.js App Router, Vercel. **(공개, [작성 글](https://dev.to/mjd/how-i-built-an-ai-chat-that-speaks-as-me-1hn3))** Supabase 사용.
- **캡처 한계**: 패널을 여는 데까지만 찍혔다. 질문 전송은 자동화가 입력창을 잡지 못해 실패했다.
- 다른 캡처: [홈](shots/mjdashtaki-1.jpg)

## 터미널 · OS형

### term.m4tt72.com

![m4tt72 터미널](shots/m4tt72-term-2.jpg)

- **무엇**: 화면 전체가 터미널. `help`를 치면 Productivity / Math / Customization / Network / Contact / Fun 등의 묶음으로 명령어가 나온다
  (캡처는 출력 뒷부분이라 앞쪽 묶음이 잘렸다). `theme`, `curl`, `weather` 같은 명령이 목록에 있다 — 동작은 확인하지 않았다.
- **스택 (관측)**: Vite 빌드 번들, Cloudflare, Cascadia Code. 번들에 `svelte` 문자열이 있다. **(알려짐)** TypeScript 오픈소스.
- **배울 점**: 명령어를 묶음으로 보여주는 `help` 출력. 터미널만 있으면 처음 온 사람이 막힌다는 한계도 같이 보인다.
- 다른 캡처: [첫 화면](shots/m4tt72-term-1.jpg)

### kuber.studio — Kuber Mehta

![kuber 터미널](shots/kuber-1.jpg)

- **무엇**: 화면 전체가 터미널. 명령마다 한 글자 단축키가 있다(`[who] or [w]`, `[projects] or [pj]`).
  `kuberwastaken.github.io`에서 이 주소로 넘어온다.
- **스택 (관측)**: GitHub Pages(커스텀 도메인).
- **확인 못 한 것**: 검색 결과에는 AI 어시스턴트가 있다고 나오지만 명령 목록에는 보이지 않았고, 자동 입력도 먹지 않아 확인하지 못했다.

### ujjwalvivek.com

![ujjwalvivek 홈](shots/ujjwalvivek-1.jpg)

- **무엇**: 히어로가 자작 엔진으로 도는 파티클 게임이고, `Ctrl+K` 커맨드 팔레트로 이동한다.
  글 제목이 로그 형식이다 ("Portfolio v4: 17 MB down to 1.6 MB").
- **스택 (공개, 사이트 본문)**: React에서 Zola + 순수 TypeScript로 다시 썼고, 헤더 게임과 배경은
  Rust/WASM 자작 엔진 두 개로 돈다고 밝힌다. 태그에 `webgpu`가 있다. **(관측)** 캔버스 1개(헤드리스 Chromium은 WebGPU를 지원하지 않아 폴백 경로였을 수 있다), Cloudflare,
  JetBrains Mono / Monaspace. [저장소](https://github.com/ujjwalvivek/portfolio).
- **배울 점**: 포트폴리오 자체의 성능 개선을 수치와 함께 글로 남긴 것이 그대로 역량 증거가 된다.
- 다른 캡처: [로그 목록](shots/ujjwalvivek-2.jpg)

### dustinbrett.com — daedalOS

![daedalOS 창 열림](shots/dustinbrett-2.jpg)

- **무엇**: 브라우저에서 도는 데스크톱 OS. 파일 탐색기, 작업 표시줄, 창 관리가 있고 블로그 글이 파일로 들어 있다. Doom도 돈다.
- **스택 (관측)**: Next.js(Pages Router), Cloudflare, 캔버스 2개(배경 은하 애니메이션).
  **(알려짐)** 오픈소스 `DustinBrett/daedalOS`.
- **배울 점**: 규모로 압도하는 유형. 따라 하기보다 "콘텐츠를 파일 시스템으로 본다"는 발상만 가져올 만하다.
- 다른 캡처: [바탕화면](shots/dustinbrett-1.jpg)

### henryheffernan.com

![henryheffernan 모니터 속 OS](shots/henryheffernan-os.jpg)

- **무엇**: 부팅 화면 → 3D 책상 → 모니터로 줌인하면 그 안에서 별도의 OS형 포트폴리오가 돈다.
- **스택 (관측)**: Three.js/WebGL, Vercel. 모니터 속 화면은 `os.henryheffernan.com`을 따로 불러온다
  — 3D 장면 안의 모니터에 실제 웹 페이지가 떠 있는 구조다.
- **배울 점**: 3D 껍데기와 실제 콘텐츠 앱을 분리한 구조 — 콘텐츠는 일반 웹앱이라 유지보수가 쉽다.
- 다른 캡처: [부팅 화면](shots/henryheffernan-1.jpg), [줌인 전 책상](shots/henryheffernan-2.jpg)

## 프론트엔드 (완성도 기준)

### bruno-simon.com

![bruno-simon 3D](shots/brunosimon-2.jpg)

- **무엇**: 자동차를 몰고 3D 세계를 돌아다니며 프로젝트를 본다. 3D 포트폴리오의 대표 사례.
- **스택 (관측)**: Three.js + Vite, nginx, Amatic SC / Nunito / Pally.
  번들에 `WebGPURenderer`와 Rapier(물리 엔진) 문자열이 있다.
- **주의**: GPU 없는 헤드리스 환경에서 로딩에 50초 가까이 걸렸다. 실기기 수치는 아니지만 무거운 유형인 것은 분명하다.
  캡처는 월드가 다 드러나기 전의 인트로 상태다.
- 다른 캡처: [로딩 화면](shots/brunosimon-1.jpg)

### joshwcomeau.com

![joshwcomeau 홈](shots/joshwcomeau-1.jpg)

- **무엇**: 글 안에 조작 가능한 데모를 넣는 인터랙티브 튜토리얼. 효과음 토글, 테마 전환, 손그림풍 일러스트.
- **스택 (관측)**: Next.js App Router, Vercel, 캔버스 1개, Fathom 분석, Wotfard / Cartograph CF.
- **배울 점**: samwho.dev와 같은 "본문 속 데모" 방식의 프론트엔드 버전. 마이크로 인터랙션의 밀도.
- 글 속 데모 — 슬라이더로 컨테이너 너비를 바꾸면 폼 레이아웃이 바뀌고, 바로 아래에 해당 CSS가 나온다:

![joshwcomeau 글 속 데모](shots/joshwcomeau-demo.jpg)

- 다른 캡처: [글 목록](shots/joshwcomeau-2.jpg)

### rauno.me

![rauno 홈](shots/rauno-1.jpg)

- **무엇**: 세로 스크롤이 가로 이동으로 바뀌는 캔버스. 상단 눈금자가 현재 위치를 보여준다.
- **스택 (관측)**: Next.js(Pages Router), Vercel, 커스텀 산세리프 웹폰트 하나.
- 다른 캡처: [가로 이동 후](shots/rauno-2.jpg)

### brittanychiang.com

![brittanychiang 홈](shots/brittanychiang-1.jpg)

- **무엇**: 좌측 고정 소개 + 우측 스크롤 본문의 2단 구성. **(알려짐)** 스크롤 위치에 따라 좌측 내비 강조가 옮겨가고
  마우스를 따라 스포트라이트가 움직인다 — 이번 헤드리스 캡처에서는 둘 다 재현되지 않았다(내비가 ABOUT에 머문다). 널리 복제된 레이아웃으로 알려져 있다.
- **스택 (관측)**: Next.js(Pages Router) + Tailwind, Vercel, Inter.
- **배울 점**: 경력 항목마다 기술 태그 칩을 붙이는 방식. 인터랙션은 적지만 정보 구조가 명확하다.
- 다른 캡처: [경력 스크롤](shots/brittanychiang-2.jpg)

### antfu.me

![antfu 홈](shots/antfu-1.jpg)

- **무엇**: 텍스트 위주 홈에 가지가 자라나는 제너러티브 배경. 프로젝트를 배지로 나열한다.
- **스택 (관측)**: Vue + Vite 번들, Netlify, 배경 캔버스 1개, DM Mono / Inter.
- 다른 캡처: [하단](shots/antfu-2.jpg)

### maggieappleton.com

![maggieappleton 홈](shots/maggieappleton-1.jpg)

- **무엇**: 에세이 / 노트 / 패턴 등 유형별로 나눈 디지털 가든. 글마다 직접 그린 일러스트가 붙는다.
- **스택 (관측)**: Astro, Vercel, Canela / Lato.
- 다른 캡처: [가든 그리드](shots/maggieappleton-2.jpg)

### leerob.com · brianlovin.com

![leerob 홈](shots/leerob-1.jpg)
![brianlovin 홈](shots/brianlovin-1.jpg)

- **무엇**: 둘 다 홈은 인터랙션을 걷어낸 텍스트 목록이다 — 인터랙티브 사례가 아니라 비교용 기준선으로 넣었다.
  leerob은 소개 길이를 Default / Long으로 토글한다. brianlovin은 프로젝트 목록에 HN 리더, AMA, Stack 같은 내장 앱 링크가 있다.
- **스택 (관측)**: 둘 다 Next.js App Router(Turbopack), Vercel.
- 다른 캡처: [leerob 스크롤](shots/leerob-2.jpg), [brianlovin 프로젝트 목록](shots/brianlovin-2.jpg), [brianlovin 내장 HN 리더](shots/brianlovin-hn.jpg)

## 묶어서 본 패턴

백엔드 개발자가 쓸 수 있는 인터랙션은 다섯 갈래로 나뉜다.

1. **본문 속 시뮬레이션** (samwho, joshwcomeau) — 개념을 조작 가능한 그림으로 보여준다. 품이 가장 많이 들지만 역량 증명력이 가장 높다.
2. **백엔드 형식을 UI 메타포로** (API Doc, itslokeshx, m4tt72) — API 문서, 상태 페이지, 터미널. 구현이 싸고 직군이 바로 읽힌다.
3. **돌아가는 것 + 회고 글** (eieio, ujjwalvivek) — 실제 서비스와 스케일링·성능 글을 한 카드에 묶는다.
4. **AI 챗** (akrom, Yuka T., Ask Rich, mjdashtaki) — 방문자가 직접 묻게 한다. 잘 된 곳은 공통으로 질문 프리셋을 주고,
   답변에 출처를 붙이고, LLM이 실패할 때의 대체 응답을 둔다.
5. **껍데기 연출** (daedalOS, henryheffernan, bruno-simon) — 인상은 강하지만 로딩과 접근성 비용이 크다.

스택은 Next.js가 23곳 중 9곳으로 가장 많다. 다만 samwho, brandur, ujjwalvivek은
프레임워크 런타임 없이 정적 페이지에 필요한 곳에만 JS를 싣는 쪽이다.

## 캡처하지 못한 곳

- **Arek H "System Status: ONLINE"** ([소개 글](https://dev.to/arek_h/system-status-online-a-terminal-inspired-portfolio-for-backend-architect-35h6)) — 배포 주소가 404. DEV 챌린지 출품작이라 Cloud Run 배포를 내린 것으로 보인다. 스킬을 "시스템 리소스"로, 연락처를 터미널 창으로 만든 백엔드 아키텍트 포트폴리오였다.
- **dineshd.dev** (OS형, [소개 글](https://dev.to/dineshgit17/i-over-engineered-my-portfolio-into-an-operating-system-no-regrets-e52)) — 접속 실패.
- **ringworks.io** ([소개 글](https://dev.to/markring/my-portfolios-ai-chatbot-hates-its-job-its-the-best-career-decision-ive-made-4jel)) — "일하기 싫어하는 챗봇"으로 소개된 포트폴리오였는데, 지금은 같은 주소에 임대 매물 사이트가 떠 있다.
- **bradleymatera.dev** (임베드형 리크루터 어시스턴트 ProjectHub) — 지금은 웹 에이전시 사이트이고 첫 화면에서 챗을 찾지 못했다.

## 링크 수명

2026-11-30 기준 표의 23곳은 모두 200으로 응답했다. 다만 **API Doc Portfolio**는 Arek H와 같은 DEV 챌린지 출품작이고
같은 방식(Cloud Run 임시 주소)으로 배포돼 있어 언제든 내려갈 수 있다 — 이 사이트는 캡처를 원본으로 본다.
**Yuka T.**도 같은 챌린지의 Cloud Run 임시 주소다. **itslokeshx**도 같은 챌린지 출품작이다(Vercel 배포).

## 재현

Playwright(Chromium 헤드리스)로 1440×900 뷰포트에서 로드 후 5~50초 대기하고 찍었다.
분석 스크립트(Google Analytics, Plausible, Fathom 등)와 일부 외부 호스트는 네트워크 허용 목록 밖이라 차단된 상태였다.
화면에 영향이 있었던 곳:

- **antfu** — Nuxt, Vue, pulls.review, Furifont 배지 아이콘이 비어 있다
- **ujjwalvivek** — `-2`의 JOURNEY ENGINE / SUBSTRATE 카드 본문이 비어 있다 (`cdn.ujjwalvivek.com` 차단)

캔버스 개수는 light DOM 기준이라 shadow DOM 안의 것은 세지 못했다.
`leerob`과 `antfu`는 페이지가 짧아 `-1`과 `-2`가 거의 같은 화면이다.
