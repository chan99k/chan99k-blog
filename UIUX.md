# UIUX.md — chan99k's Blog UI/UX Specification

> Figma MCP 입력용 프로덕션 레벨 UI/UX 스펙. 이 문서 단독으로 모든 컴포넌트를 재현 가능해야 함.
> AGENTS: 모든 UI 변경 전 이 문서를 먼저 읽으세요.

---

## 1. 디자인 토큰

### 1.1 색상 시스템

#### 라이트 모드
```css
--bg-base: #FCFDFF;
--bg-surface: #FFFFFF;
--bg-subtle: #F5F7FC;
--text-primary: #1E2231;
--text-secondary: #6B7280;
--text-muted: #9CA3AF;
--accent: #1B2B5E;
--border: rgba(27,43,94,0.09);
--border-subtle: rgba(27,43,94,0.06);
```

#### 다크 모드
```css
--bg-base: #171C2A;
--bg-surface: #1E2231;
--bg-subtle: #252B3B;
--text-primary: #F0EDE6;
--text-secondary: rgba(240,237,230,0.6);
--text-muted: rgba(240,237,230,0.35);
--accent: #7B9FD4;
--border: rgba(255,255,255,0.08);
--border-subtle: rgba(255,255,255,0.05);
```

#### 색상 대비 준수
- text-primary / bg-base: 최소 4.5:1 (WCAG AA)
- text-secondary / bg-base: 최소 4.5:1
- accent / bg-surface: 최소 3:1 (대형 텍스트)

### 1.2 타이포그래피

#### 폰트 패밀리
```css
--font-heading: 'Pretendard Variable', 'IBM Plex Sans KR', sans-serif;
--font-label: 'JetBrains Mono', 'IBM Plex Sans KR', monospace;
--font-body: 'Pretendard', 'IBM Plex Sans KR', sans-serif;
--font-code: 'JetBrains Mono', monospace;
```

#### 타입 스케일
| 용도 | 크기 | Weight | Letter-spacing | Line-height |
|------|------|--------|----------------|-------------|
| Hero heading | 48~56px | 700 | -0.03em | 1.1 |
| Section heading | 34~36px | 700 | -0.02em | 1.2 |
| Post title | 24px | 700 | -0.01em | 1.3 |
| Body text | 16px | 400 | 0 | 1.75 |
| Nav link | 12~13px | 400 | 0 | 1.5 |
| Meta/label | 10~11px | 400 | 0.08em | 1.4 |
| Code block | 14px | 400 | 0 | 1.6 |

### 1.3 스페이싱 시스템

기본 단위: 8px

```
space-1:  8px   (0.5rem)
space-2:  16px  (1rem)
space-3:  24px  (1.5rem)
space-4:  32px  (2rem)
space-5:  40px  (2.5rem)
space-6:  48px  (3rem)
space-8:  64px  (4rem)
space-10: 80px  (5rem)
space-12: 96px  (6rem)
```

### 1.4 브레이크포인트

```css
/* Tailwind 기본값 */
sm:  640px   /* 모바일 가로 */
md:  768px   /* 태블릿 세로 */
lg:  1024px  /* 태블릿 가로 / 데스크탑 */
xl:  1280px  /* 데스크탑 */
2xl: 1536px  /* 대형 데스크탑 */
```

### 1.5 Border Radius

```css
--radius-sm:  4px   /* 태그, 작은 버튼 */
--radius-md:  8px   /* 카드, 코드블록 */
--radius-lg:  12px  /* 검색 오버레이 */
--radius-xl:  16px  /* 바텀시트 */
--radius-pill: 9999px /* 입력바, 칩 */
```

### 1.6 Shadow

```css
/* 라이트 모드 */
--shadow-sm:  0 1px 2px rgba(27,43,94,0.05);
--shadow-md:  0 4px 16px rgba(27,43,94,0.08);
--shadow-lg:  0 8px 24px rgba(27,43,94,0.12);

/* 다크 모드 */
--shadow-sm:  0 1px 2px rgba(0,0,0,0.2);
--shadow-md:  0 4px 16px rgba(0,0,0,0.3);
--shadow-lg:  0 8px 24px rgba(0,0,0,0.4);
```

---

## 2. 로고 시스템

### 2.1 구조
```
chan99k's
└─┬─┘└┬┘
  │   └─ 's: weight 400 + italic
  └───── chan99k: weight 700
```

### 2.2 색상
```css
/* 라이트 모드 */
chan99k: #1E2231 (--text-primary)
's:      #1B2B5E (--accent)

/* 다크 모드 */
chan99k: #F0EDE6 (--text-primary)
's:      #7B9FD4 (--accent)
```

### 2.3 크기별 사용
| 위치 | 크기 | 용도 |
|------|------|------|
| Nav | 18px | 상단 네비게이션 |
| 카드 | 24px | 포스팅 카드 헤더 |
| 페이지 제목 | 32px | 랜딩 히어로 |

### 2.4 스타일
```css
font-family: var(--font-heading);
letter-spacing: -0.02em;
```

---

## 3. 레이아웃 시스템

### 3.1 기본 컨테이너
```
데스크탑 (>= 1024px):
+------------------------------------------------------------------+
|  패딩 48px                                                       |
|  +------------------------------------------------------------+  |
|  |  본문 최대 너비: 860px (중앙 정렬)                         |  |
|  +------------------------------------------------------------+  |
+------------------------------------------------------------------+

태블릿 (768px ~ 1023px):
패딩: 32px
최대 너비: 100% - 64px

모바일 (< 768px):
패딩: 24px
최대 너비: 100% - 48px
```

### 3.2 그리드 시스템

#### 데스크탑 (>= 1024px)
```
12컬럼 그리드
거터: 24px
마진: 48px

+--+--+--+--+--+--+--+--+--+--+--+--+
| 1| 2| 3| 4| 5| 6| 7| 8| 9|10|11|12|
+--+--+--+--+--+--+--+--+--+--+--+--+
  24px 거터 (gap)
```

#### 블로그 포스팅 레이아웃 (2컬럼)
```
+----------------------------------------------+ +----------+
|  본문 (8컬럼, 약 680px)                       | | 사이드바 |
|                                              | | (3컬럼,  |
|                                              | | 220px)   |
+----------------------------------------------+ +----------+
                   1컬럼 간격 (24px)
```

#### 태블릿 (768px ~ 1023px)
```
사이드바 숨김
본문: 100% - 64px 마진
```

#### 모바일 (< 768px)
```
단일 컬럼
마진: 24px
```

### 3.3 랜딩 페이지 뷰포트
```
뷰포트 1: AI 면접 채팅 인터페이스 (100vw × 100vh)
뷰포트 2: About Me (100vw × 100vh)
뷰포트 3~N: Project Showcase (각 100vw × 100vh)

scroll-snap-type: y mandatory;
scroll-snap-align: start;
```

---

## 4. 컴포넌트 스펙

### 4.1 Navigation

#### 4.1.1 데스크탑 (>= 768px)
```
+------------------------------------------------------------------+
|  [Logo 18px]         [blog]  [projects]  [about]  [search][dark] |
|  좌측 패딩 48px                                   우측 패딩 48px  |
+------------------------------------------------------------------+
높이: 56px
```

**구조**
```css
position: sticky;
top: 0;
z-index: 50;
background: var(--bg-surface);
backdrop-filter: blur(8px);
border-bottom: 1px solid var(--border-subtle);
```

**스크롤 시 변화**
```
스크롤 0~100px: blur(8px) → blur(12px) (linear)
```

**링크 스타일**
| 상태 | 색상 | Weight | 기타 |
|------|------|--------|------|
| default | --text-secondary | 400 | - |
| hover | --text-primary | 400 | transition 150ms ease |
| active (현재 페이지) | --accent | 400 | - |

**다크모드 토글**
```
위치: 우측, search 아이콘 오른쪽
크기: 20px
아이콘: 라이트 모드 → 달, 다크 모드 → 해
클릭 애니메이션: rotate 360deg, 200ms ease
```

#### 4.1.2 모바일 (< 768px)
```
+----------------------------------+
|  [Logo]                  [☰]     |
+----------------------------------+
높이: 52px
```

**햄버거 드로어**
```
진입 방향: 우측 → 좌측
너비: 280px
배경: var(--bg-surface)
애니메이션: transform translateX(280px → 0), 250ms cubic-bezier(0.4,0,0.2,1)

드로어 내부:
+----------------------------------+
|  [×]                             |
|                                  |
|  blog                            |
|  projects                        |
|  about                           |
|                                  |
|  [search]                        |
|  [dark mode toggle]              |
+----------------------------------+

링크 폰트: 16px, weight 400, --font-heading
링크 패딩: 16px 24px
```

### 4.2 Post Card

#### 4.2.1 기본 구조
```
+------------------------------------------+
|  [카테고리 태그]                           |
|                                           |
|  포스팅 제목 (JetBrains Mono 700, 18px)   |
|                                           |
|  요약 텍스트 1~2줄                         |
|  (Pretendard 400, 14px, --text-secondary)|
|                                           |
|  2026-06-08  ·  5 min read  ·  1.2k views|
+------------------------------------------+
```

**스타일**
```css
width: 100%;
padding: 24px;
border: 1px solid var(--border);
border-radius: 8px;
background: var(--bg-surface);
```

#### 4.2.2 상태별 스타일
| 상태 | 스타일 |
|------|--------|
| default | 기본 스펙 |
| hover | background → --bg-subtle<br>transform: translateY(-2px)<br>box-shadow: 0 4px 16px rgba(27,43,94,0.08)<br>transition: 100ms ease |
| focus (키보드) | outline: 2px solid var(--accent)<br>outline-offset: 2px |

#### 4.2.3 카테고리 태그
```css
/* 라이트 모드 */
background: rgba(27,43,94,0.08);
color: var(--accent);

/* 다크 모드 */
background: rgba(123,159,212,0.15);
color: var(--accent);

/* 공통 */
font-size: 10px;
font-weight: 400;
letter-spacing: 0.08em;
text-transform: uppercase;
padding: 3px 8px;
border-radius: 4px;
```

#### 4.2.4 메타 정보
```
날짜 · 읽기시간 · 조회수
폰트: 11px, --text-muted
구분자: " · " (중점)
```

### 4.3 Code Block

#### 4.3.1 구조
```
+------------------------------------------+
|  kotlin                           [copy]  |
+------------------------------------------+
|  fun main() {                             |
|      println("Hello World")              |
|  }                                       |
+------------------------------------------+
```

**스타일**
```css
background: #1E2231; /* 라이트/다크 모두 동일 */
border-radius: 8px;
padding: 16px 20px;
font-family: var(--font-code);
font-size: 14px;
line-height: 1.6;
```

#### 4.3.2 헤더
```
+------------------------------------------+
|  kotlin                           [copy]  |
+------------------------------------------+
높이: 32px
border-bottom: 1px solid rgba(255,255,255,0.08)
```

**언어 라벨**
```
위치: 좌측
색상: var(--text-muted)
크기: 11px
```

**Copy 버튼**
```
위치: 우측
크기: 24px
default 텍스트: "copy"
클릭 시: "Copied!" (1.5초 후 원복)
색상: var(--text-muted) → var(--accent) (hover)
transition: 150ms ease
```

### 4.4 AI 면접 채팅 인터페이스

#### 4.4.1 초기 상태 (랜딩 뷰포트 1)
```
+------------------------------------------------------------------+
|                                                                  |
|                     chan99k's                                    |
|              [서브타이틀 — 랜덤 면접 질문 제시]                    |
|              (타이핑 애니메이션으로 등장)                          |
|                                                                  |
|                                                                  |
|                                                                  |
|  +------------------------------------------------------------+  |
|  |  질문을 입력하거나 아래 예시를 클릭해보세요         [전송]  |  |
|  +------------------------------------------------------------+  |
|                                                                  |
|  [Spring Batch ETL]  [멱등성 설계]  [Modular Monolith]          |
|                                                                  |
+------------------------------------------------------------------+
```

**레이아웃**
```css
width: 100vw;
height: 100vh;
display: flex;
flex-direction: column;
align-items: center;
justify-content: center;
background: var(--bg-base);
```

**컨테이너**
```css
max-width: 680px;
padding: 0 24px;
```

#### 4.4.2 입력바
```
+------------------------------------------------------------+
|  질문을 입력하거나 아래 예시를 클릭해보세요         [전송]  |
+------------------------------------------------------------+
높이: 56px
```

**스타일**
```css
border: 1px solid var(--border);
border-radius: 28px; /* pill */
padding: 16px 24px;
background: var(--bg-surface);
```

**Focus 상태**
```css
border-color: var(--accent);
box-shadow: 0 0 0 3px rgba(27,43,94,0.12); /* 라이트 */
box-shadow: 0 0 0 3px rgba(123,159,212,0.12); /* 다크 */
```

**전송 버튼**
```
크기: 32px (원형)
background: var(--accent)
아이콘: 화살표 (→)
아이콘 색상: white
```

#### 4.4.3 예시 칩
```
[Spring Batch ETL]  [멱등성 설계]  [Modular Monolith]
```

**스타일**
```css
border: 1px solid var(--border);
border-radius: 20px;
padding: 6px 16px;
font-size: 12px;
background: var(--bg-surface);
```

**Hover 상태**
```css
background: var(--bg-subtle);
transition: 100ms ease;
```

#### 4.4.4 타이핑 애니메이션
```
서브타이틀 (랜덤 면접 질문):
- 속도: 40ms per character
- 커서: blink 500ms ease infinite
- 색상: var(--accent)
```

#### 4.4.5 채팅 버블 (대화 시작 후)
```
사용자 버블 (우측 정렬):
+----------------------------------+
|                    Spring Batch  |
|                    멱등성은 어떻게 |
|                    보장하나요?    |
+----------------------------------+

background: var(--accent)
color: white
border-radius: 18px 18px 4px 18px
padding: 12px 16px
max-width: 70%
```

```
AI 버블 (좌측 정렬):
+----------------------------------+
|  멱등성 보장은 주로...            |
|  1. 트랜잭션 ID 기반 중복 체크   |
|  2. Skip Policy 활용             |
+----------------------------------+

background: var(--bg-surface)
border: 1px solid var(--border)
border-radius: 18px 18px 18px 4px
padding: 12px 16px
max-width: 70%
```

**진입 애니메이션**
```css
opacity: 0 → 1
transform: translateY(8px) → translateY(0)
transition: 200ms ease
```

### 4.5 About Me 섹션 (GSAP)

#### 4.5.1 구조 (랜딩 뷰포트 2)
```
+------------------------------------------------------------------+
|                                                                  |
|  // chan99k is a                                                 |
|  백엔드 개발자,                                                   |
|  기록하는 사람,                                                   |
|  & 파고드는 사람.                                                 |
|                                                                  |
+------------------------------------------------------------------+
```

**레이아웃**
```css
width: 100vw;
height: 100vh;
display: flex;
align-items: center;
justify-content: center;
background: var(--bg-base);
```

**텍스트**
```css
font-family: var(--font-heading);
font-size: 34px ~ 48px; /* 반응형 */
font-weight: 700;
line-height: 1.4;
```

**`//` 접두어**
```css
color: var(--accent);
```

#### 4.5.2 GSAP ScrollTrigger
```javascript
ScrollTrigger.create({
  trigger: section,
  pin: true,
  scrub: true,
  start: "top top",
  end: "+=100%"
});
```

**각 줄 reveal 애니메이션**
```
줄 1: 스크롤 0~25% → opacity 0→1, translateY 20px→0
줄 2: 스크롤 25~50% → opacity 0→1, translateY 20px→0
줄 3: 스크롤 50~75% → opacity 0→1, translateY 20px→0
줄 4: 스크롤 75~100% → opacity 0→1, translateY 20px→0
```

### 4.6 Project Showcase

#### 4.6.1 데스크탑 (>= 1024px)
```
+------------------------------+----------------------------------+
|                              |                                  |
|  [프로젝트 스크린샷/시각화]   |  프로젝트명 (24px, 700)          |
|  좌측 50%                    |  [태그1] [태그2] [태그3]         |
|                              |  설명 2~3줄 (16px, --text-sec)  |
|                              |  [포스팅 보기 →]                  |
|                              |  [GitHub →]                      |
|                              |                                  |
+------------------------------+----------------------------------+
```

**레이아웃**
```css
width: 100vw;
height: 100vh;
display: grid;
grid-template-columns: 1fr 1fr;
scroll-snap-align: start;
```

#### 4.6.2 모바일 (< 768px)
```
+----------------------------------+
|  프로젝트명                       |
|  [태그1] [태그2] [태그3]         |
|  [프로젝트 시각화]                 |
|  설명                             |
|  [포스팅 보기] [GitHub]           |
+----------------------------------+
```

**레이아웃**
```css
flex-direction: column;
padding: 24px;
```

#### 4.6.3 배경
```
프로젝트별 --bg-subtle 변형
예: #F5F7FC → #F3F5FA → #F7F5FC (미세 톤 변화)
```

#### 4.6.4 전환 애니메이션
```css
scroll-snap-type: y mandatory;
transition: 300ms ease;
```

### 4.7 블로그 포스팅 레이아웃

#### 4.7.1 데스크탑 (>= 1024px)
```
+------------------------------------------------------------------+
|  NAV (sticky)                                                    |
+------------------------------------------------------------------+
|  패딩 48px                                                       |
|  +----------------------------------------------+ +----------+  |
|  |  제목 (JetBrains Mono 700, 32px)              | | 목차     |  |
|  |  메타: 날짜 · 읽기시간 · 조회수               | | (sticky) |  |
|  |  ─────────────────────────────────────────   | |          |  |
|  |  본문 (Pretendard 400, 16px, line-h 1.75)    | | 카테고리 |  |
|  |  최대 너비: 680px                             | | 태그     |  |
|  +----------------------------------------------+ +----------+  |
|   메인 영역: ~680px                               사이드바: 220px |
+------------------------------------------------------------------+
```

**그리드**
```css
display: grid;
grid-template-columns: 1fr 220px;
gap: 24px;
max-width: 1024px;
margin: 0 auto;
```

#### 4.7.2 모바일 (< 768px)
```
사이드바 숨김 (display: none)

TOC: 우하단 플로팅 버튼
+----------------------------------+
|                                  |
|  본문                             |
|                                  |
|                         [TOC 40px]|
+----------------------------------+
```

**플로팅 버튼**
```css
position: fixed;
bottom: 24px;
right: 24px;
width: 40px;
height: 40px;
border-radius: 50%;
background: var(--accent);
box-shadow: 0 4px 16px rgba(27,43,94,0.2);
```

**바텀 시트 (클릭 시)**
```
진입: 하단 → 상단
높이: 60vh
border-radius: 16px 16px 0 0
background: var(--bg-surface)
애니메이션: transform translateY(100%) → translateY(0), 300ms cubic-bezier(0.4,0,0.2,1)
```

#### 4.7.3 스크롤 진행 바
```
+------------------------------------------------------------------+
|  NAV                                                             |
+------------------------------------------------------------------+
█████████████████─────────────────────────────────────────────────
← 진행률 30% →
```

**스타일**
```css
position: fixed;
top: 56px; /* Nav 높이 */
left: 0;
height: 2px;
background: var(--accent);
width: var(--scroll-progress); /* 0% ~ 100% */
z-index: 51;
```

### 4.8 Cmd+K 검색 오버레이

#### 4.8.1 구조
```
+------------------------------------------------------------------+
|  어두운 오버레이 (rgba(0,0,0,0.5) + backdrop-blur 4px)            |
|                                                                  |
|  +------------------------------------------------------------+  |
|  |  [🔍]  검색어를 입력하세요...                     [ESC]  |  |
|  +------------------------------------------------------------+  |
|  |  결과 없음 / 최근 검색어                                   |  |
|  |  ─────────────────────────────────                         |  |
|  |  [포스팅 제목]                          [카테고리]  날짜   |  |
|  |  [포스팅 제목]                          [카테고리]  날짜   |  |
|  +------------------------------------------------------------+  |
|                                                                  |
+------------------------------------------------------------------+
```

**오버레이**
```css
position: fixed;
inset: 0;
background: rgba(0,0,0,0.5);
backdrop-filter: blur(4px);
z-index: 100;
```

**검색 박스**
```css
max-width: 560px;
margin: 80px auto 0;
border-radius: 12px;
background: var(--bg-surface);
box-shadow: 0 8px 24px rgba(0,0,0,0.2);
```

#### 4.8.2 입력바
```
+------------------------------------------------------------+
|  [🔍]  검색어를 입력하세요...                     [ESC]  |
+------------------------------------------------------------+
높이: 52px
```

**스타일**
```css
padding: 16px 20px;
border-bottom: 1px solid var(--border);
font-size: 16px;
```

#### 4.8.3 결과 아이템
```
+------------------------------------------------------------+
|  [포스팅 제목]                          [카테고리]  날짜   |
+------------------------------------------------------------+
높이: 48px
```

**스타일**
```css
padding: 12px 20px;
border-bottom: 1px solid var(--border-subtle);
```

**Hover 상태**
```css
background: var(--bg-subtle);
cursor: pointer;
transition: 100ms ease;
```

#### 4.8.4 진입 애니메이션
```css
opacity: 0 → 1
transform: scale(0.96) → scale(1)
transition: 150ms ease
```

**닫기**
```
트리거: ESC 키 또는 배경 클릭
종료 애니메이션: opacity 1 → 0, 150ms ease
```

### 4.9 사이드바 TOC

#### 4.9.1 구조
```
+-------------------+
|  이 글의 목차      |
|  ─────────────    |
|  1. 배경          |  ← 현재 섹션
|  2. 문제 정의      |
|  3. 해결 방법      |
|  4. 결과           |
+-------------------+
```

**레이아웃**
```css
position: sticky;
top: 72px; /* Nav 높이 56px + 16px */
padding-left: 12px;
border-left: 2px solid var(--border-subtle);
```

#### 4.9.2 항목 스타일
```css
font-family: var(--font-heading);
font-size: 12px;
color: var(--text-secondary);
line-height: 1.8;
```

**현재 섹션**
```css
color: var(--text-primary);
border-left-color: var(--accent);
font-weight: 400;
```

**Hover 상태**
```css
color: var(--text-primary);
transition: 150ms ease;
```

#### 4.9.3 Intersection Observer
```javascript
// 현재 보이는 섹션 감지
const observer = new IntersectionObserver(entries => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      setActiveSection(entry.target.id);
    }
  });
}, {
  rootMargin: '-80px 0px -80% 0px'
});
```

---

## 5. 애니메이션 & 모션 스펙

### 5.1 트랜지션 테이블
| 요소 | 속성 | 값 | 용도 |
|------|------|-----|------|
| 카드 hover lift | transform + box-shadow | 100ms ease | 포스팅 카드 hover |
| 링크 color 전환 | color | 150ms ease | Nav, 본문 링크 |
| Nav 링크 hover | color | 150ms ease | 네비게이션 |
| 드로어 슬라이드 | transform translateX | 250ms cubic-bezier(0.4,0,0.2,1) | 모바일 메뉴 |
| 검색 오버레이 진입 | opacity + scale | 150ms ease | Cmd+K 검색 |
| 다크모드 토글 | rotate 360deg | 200ms ease | 테마 전환 |
| TOC 바텀시트 | transform translateY | 300ms cubic-bezier(0.4,0,0.2,1) | 모바일 TOC |
| 스크롤 진행 바 | width | 0ms | 즉시 반영 |
| 채팅 버블 진입 | opacity + translateY | 200ms ease | AI 채팅 |
| 타이핑 커서 blink | opacity | 500ms ease infinite | 타이핑 효과 |

### 5.2 GSAP 애니메이션
```javascript
// About Me 섹션 reveal
gsap.timeline({
  scrollTrigger: {
    trigger: ".about-section",
    pin: true,
    scrub: true,
    start: "top top",
    end: "+=100%"
  }
})
.from(".line-1", { opacity: 0, y: 20 })
.from(".line-2", { opacity: 0, y: 20 }, "+=25%")
.from(".line-3", { opacity: 0, y: 20 }, "+=25%")
.from(".line-4", { opacity: 0, y: 20 }, "+=25%");
```

### 5.3 Scroll Snap
```css
.landing-container {
  scroll-snap-type: y mandatory;
  overflow-y: scroll;
  height: 100vh;
}

.viewport {
  scroll-snap-align: start;
  height: 100vh;
}
```

---

## 6. 접근성

### 6.1 키보드 네비게이션
```
Tab 순서:
1. Skip to main content 링크
2. Nav 로고
3. Nav 링크들 (blog → projects → about)
4. 검색 버튼
5. 다크모드 토글
6. 메인 콘텐츠 (포스팅 카드들)
7. 사이드바 TOC
```

### 6.2 Focus 상태
```css
*:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
```

### 6.3 ARIA 라벨
```html
<nav role="navigation" aria-label="Primary navigation">
  <a href="/" aria-current="page">blog</a>
  <a href="/projects">projects</a>
  <a href="/about">about</a>
</nav>

<button aria-label="Toggle dark mode" aria-pressed="false">
  <!-- 아이콘 -->
</button>

<div role="search" aria-label="Search posts">
  <!-- 검색 입력 -->
</div>
```

### 6.4 색상 대비
| 조합 | 대비율 | 기준 |
|------|--------|------|
| text-primary / bg-base | 4.5:1+ | WCAG AA |
| text-secondary / bg-base | 4.5:1+ | WCAG AA |
| accent / bg-surface | 3:1+ | 대형 텍스트 |

### 6.5 모션 감소
```css
@media (prefers-reduced-motion: reduce) {
  * {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
  
  .gsap-animation {
    opacity: 1 !important;
    transform: none !important;
  }
}
```

### 6.6 대체 텍스트
```html
<!-- 필수 -->
<img src="screenshot.png" alt="Spring Batch ETL 아키텍처 다이어그램">

<!-- 장식용 이미지 -->
<img src="decoration.svg" alt="" role="presentation">
```

---

## 7. 반응형 브레이크포인트별 상세

### 7.1 데스크탑 (>= 1024px)
```
Nav: 56px 높이, 풀 메뉴 표시
본문: 680px + 사이드바 220px (그리드)
패딩: 48px
카드: 3컬럼 그리드 (gap 24px)
프로젝트 쇼케이스: 좌우 2분할
```

### 7.2 태블릿 (768px ~ 1023px)
```
Nav: 56px 높이, 풀 메뉴 유지
본문: 100% - 64px 마진, 사이드바 숨김
패딩: 32px
카드: 2컬럼 그리드 (gap 20px)
프로젝트 쇼케이스: 세로 배치
```

### 7.3 모바일 (< 768px)
```
Nav: 52px 높이, 햄버거 메뉴
본문: 100% - 48px 마진
패딩: 24px
카드: 1컬럼 (gap 16px)
TOC: 플로팅 버튼 + 바텀시트
AI 채팅 입력바: 너비 100% - 48px
```

### 7.4 타이포그래피 스케일링
```css
/* Hero heading */
@media (max-width: 768px) {
  font-size: 36px; /* 48~56px → 36px */
}

/* Section heading */
@media (max-width: 768px) {
  font-size: 28px; /* 34~36px → 28px */
}

/* Post title */
@media (max-width: 768px) {
  font-size: 20px; /* 24px → 20px */
}
```

---

## 8. 상태 관리

### 8.1 다크모드
```javascript
// localStorage 기반
const theme = localStorage.getItem('theme') || 'light';
document.documentElement.setAttribute('data-theme', theme);

// 토글
function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'light' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('theme', next);
}
```

```css
[data-theme="light"] {
  --bg-base: #FCFDFF;
  --text-primary: #1E2231;
  /* ... */
}

[data-theme="dark"] {
  --bg-base: #171C2A;
  --text-primary: #F0EDE6;
  /* ... */
}
```

### 8.2 검색 오버레이
```javascript
// Cmd+K / Ctrl+K
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
    e.preventDefault();
    openSearchOverlay();
  }
  if (e.key === 'Escape') {
    closeSearchOverlay();
  }
});
```

### 8.3 스크롤 진행률
```javascript
window.addEventListener('scroll', () => {
  const scrollTop = window.scrollY;
  const docHeight = document.documentElement.scrollHeight - window.innerHeight;
  const progress = (scrollTop / docHeight) * 100;
  document.documentElement.style.setProperty('--scroll-progress', `${progress}%`);
});
```

### 8.4 TOC 현재 섹션
```javascript
const sections = document.querySelectorAll('h2[id]');
const observer = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      document.querySelectorAll('.toc-link').forEach(link => {
        link.classList.remove('active');
      });
      document.querySelector(`.toc-link[href="#${entry.target.id}"]`)
        .classList.add('active');
    }
  });
}, {
  rootMargin: '-80px 0px -80% 0px'
});

sections.forEach(section => observer.observe(section));
```

---

## 9. 성능 최적화

### 9.1 폰트 로딩
```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&family=Pretendard:wght@400;700&display=swap" rel="stylesheet">
```

```css
@font-face {
  font-family: 'Pretendard';
  font-display: swap; /* FOUT 방지 */
  /* ... */
}
```

### 9.2 이미지 최적화
```html
<!-- WebP + fallback -->
<picture>
  <source srcset="image.webp" type="image/webp">
  <img src="image.jpg" alt="..." loading="lazy">
</picture>

<!-- 반응형 이미지 -->
<img 
  srcset="image-480w.jpg 480w,
          image-800w.jpg 800w,
          image-1200w.jpg 1200w"
  sizes="(max-width: 768px) 100vw,
         (max-width: 1024px) 50vw,
         680px"
  src="image-800w.jpg"
  alt="..."
  loading="lazy"
>
```

### 9.3 코드 스플리팅
```javascript
// GSAP는 About Me 섹션 도달 시 로드
const loadGSAP = () => import('gsap/ScrollTrigger');

const observer = new IntersectionObserver((entries) => {
  if (entries[0].isIntersecting) {
    loadGSAP().then(({ default: ScrollTrigger }) => {
      // GSAP 애니메이션 초기화
    });
    observer.disconnect();
  }
});
```

### 9.4 CSS 최적화
```css
/* 하드웨어 가속 */
.card {
  will-change: transform;
}

/* 리플로우 최소화 */
.toc {
  contain: layout style;
}
```

---

## 10. 구현 체크리스트

### 10.1 Phase 1: 기본 레이아웃
- [ ] 색상 토큰 정의 (라이트/다크)
- [ ] 타이포그래피 시스템
- [ ] 스페이싱 시스템
- [ ] 그리드 시스템
- [ ] Nav 컴포넌트 (데스크탑/모바일)
- [ ] 다크모드 토글

### 10.2 Phase 2: 콘텐츠 컴포넌트
- [ ] Post Card
- [ ] Code Block
- [ ] 블로그 포스팅 레이아웃
- [ ] 사이드바 TOC
- [ ] 스크롤 진행 바

### 10.3 Phase 3: 인터랙티브 UI
- [ ] Cmd+K 검색 오버레이
- [ ] AI 면접 채팅 인터페이스
- [ ] 타이핑 애니메이션
- [ ] 모바일 드로어

### 10.4 Phase 4: 랜딩 페이지
- [ ] About Me GSAP 애니메이션
- [ ] Project Showcase
- [ ] Scroll Snap
- [ ] 뷰포트 전환

### 10.5 Phase 5: 최적화
- [ ] 반응형 테스트 (모든 브레이크포인트)
- [ ] 접근성 검증 (키보드, 스크린리더)
- [ ] 성능 측정 (Lighthouse)
- [ ] 크로스 브라우저 테스트

---

## 11. 디자인 결정 사항 (변경 금지)

아래 항목은 확정된 디자인 결정으로, 변경 시 전체 디자인 시스템에 영향을 미칩니다.

### 11.1 색상 팔레트
- 라이트 모드 베이스: #FCFDFF (약간 푸른 기조의 흰색)
- 다크 모드 베이스: #171C2A (깊은 청회색)
- 액센트: #1B2B5E (라이트) / #7B9FD4 (다크)

### 11.2 폰트
- 헤딩: JetBrains Mono (개발자 블로그 정체성)
- 본문: Pretendard (한글 가독성)
- 코드: JetBrains Mono

### 11.3 로고
- "chan99k's" 형식 고정
- 's만 italic + 액센트 색상

### 11.4 레이아웃
- 본문 최대 너비: 860px (읽기 최적화)
- 랜딩 페이지: 풀스크린 뷰포트 단위
- 사이드바: 220px 고정

---

## 12. ASCII 다이어그램 범례

```
+---+  박스, 컴포넌트 경계
|   |  세로선
─────  가로선, 구분선
[   ]  버튼, 링크, 인터랙티브 요소
█████  진행 바, 채워진 영역
←  →  방향, 흐름
·      중점 구분자 (날짜 · 읽기시간 · 조회수)
```

---

## 13. 참고 자료

### 13.1 폰트
- JetBrains Mono: https://www.jetbrains.com/lp/mono/
- Pretendard: https://github.com/orioncactus/pretendard

### 13.2 라이브러리
- GSAP ScrollTrigger: https://greensock.com/scrolltrigger/
- Intersection Observer API: https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API

### 13.3 접근성
- WCAG 2.1: https://www.w3.org/WAI/WCAG21/quickref/
- ARIA: https://www.w3.org/TR/wai-aria-practices-1.1/

---

**문서 버전**: 1.0.0  
**최종 수정**: 2026-06-08  
**작성자**: claude (Sonnet 4.5)  
**검토자**: chan99k

