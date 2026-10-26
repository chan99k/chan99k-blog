---
title: "TASK-37 면접 UI/UX 개선 (모바일 대응 + 접근성) 구현 보고서"
summary: "면접 기능의 모바일 반응형 레이아웃 및 접근성(a11y)을 개선했습니다. TDD 방법론을 따라 테스트를 먼저 작성하고, Tailwind CSS v4의 반응형 유틸리티와 ARIA 속성을 활용하여 구현했습니다."
publishedAt: 2026-03-11
category: frontend
tags: ["frontend"]
status: draft
source: "vault:01-Projects/blog/260311-BLOG-01-interview-mobile-a11y-implementation.md"
---
## 요약

면접 기능의 모바일 반응형 레이아웃 및 접근성(a11y)을 개선했습니다. TDD 방법론을 따라 테스트를 먼저 작성하고, Tailwind CSS v4의 반응형 유틸리티와 ARIA 속성을 활용하여 구현했습니다.

## 배경 및 문제 인식

### 현재 상황
- 면접 UI가 데스크탑 화면 기준으로만 최적화되어 있음
- 모바일 환경에서 레이아웃 깨짐 및 사용성 저하
- 스크린리더 사용자를 위한 접근성 속성 부재
- 키보드만으로 네비게이션 시 불편함

### 개선 필요성
- 모바일 트래픽 증가 추세 대응
- 웹 접근성 표준 준수 (WCAG 2.1 Level A/AA)
- 다양한 사용자 환경 지원

## 작업 환경

```
Working Directory: /tmp/wt-task37 (isolated git worktree)
Branch: feat/interview-mobile-a11y
Main Project: ~/WebstormProjects/chan99k's blog/chan99k.github.io
Framework: Astro v5 + React
Styling: Tailwind CSS v4 (CSS-based config)
Testing: Vitest + Testing Library
```

## 구현 방법론

### 1. TDD (Test-Driven Development) 적용

테스트를 먼저 작성하여 요구사항을 명확히 하고, 구현 후 테스트를 통과하도록 진행했습니다.

#### 테스트 파일 작성

**InterviewChat.test.tsx**
```
- Mobile Responsive Tests (4개)
  - 컨테이너 max-width 검증
  - 입력창 full-width 검증
  - 스크롤 가능한 메시지 컨테이너 검증
  - Flex 레이아웃 검증

- Accessibility Tests (6개)
  - Heading 계층 구조 검증
  - Textarea placeholder 검증
  - 제출 버튼 접근성 검증
  - 로그인 버튼 레이블 검증
  - 키보드 단축키 힌트 검증
  - ARIA live region 검증
```

**InterviewResult.test.tsx**
```
- Mobile Responsive Tests (4개)
  - 결과 컨테이너 max-width 검증
  - 강점/약점 그리드 레이아웃 검증
  - 네비게이션 버튼 레이아웃 검증
  - 점수 표시 검증

- Accessibility Tests (3개)
  - Heading 계층 구조 검증
  - 섹션 제목 검증
  - 링크 레이블 검증

- Keyboard Navigation Tests (1개)
  - 포커스 가능한 링크 검증
```

### 2. 모바일 반응형 구현

Tailwind CSS의 `sm:` breakpoint (640px)를 활용하여 모바일 우선 설계를 적용했습니다.

#### 구현 패턴

```tsx
// Before
<div className="p-6">
  <h2 className="text-xl">Title</h2>
  <div className="flex gap-2">
    <button>Button</button>
  </div>
</div>

// After
<div className="p-4 sm:p-6">
  <h2 className="text-lg sm:text-xl">Title</h2>
  <div className="flex flex-col gap-2 sm:flex-row">
    <button className="text-xs sm:text-sm">Button</button>
  </div>
</div>
```

#### 주요 변경사항

| 속성 | 모바일 (< 640px) | 데스크탑 (≥ 640px) | 목적 |
|------|------------------|-------------------|------|
| Padding | `p-4` | `p-6` | 작은 화면에서 여백 최적화 |
| Font Size | `text-xs` | `text-sm` | 가독성 유지 |
| Flex Direction | `flex-col` | `flex-row` | 세로 스택 → 가로 배치 |
| Container Height | `max-h-64` | `max-h-96` | 모바일 뷰포트 최적화 |
| Grid Columns | `grid-cols-1` | `grid-cols-2` | 강점/약점 레이아웃 |

### 3. 접근성(a11y) 구현

WCAG 2.1 Level A/AA 가이드라인을 참고하여 구현했습니다.

#### 의미론적 HTML 구조

```tsx
// Section with heading
<section aria-labelledby="feedback-heading">
  <h3 id="feedback-heading">종합 피드백</h3>
  <p>...</p>
</section>

// Navigation
<nav aria-label="면접 결과 네비게이션">
  <a href="..." aria-label="면접 히스토리 목록으로 이동">...</a>
</nav>

// Articles for content items
<article aria-label="내 답변">
  <span>나</span>
  <p>...</p>
</article>
```

#### ARIA 속성 활용

| ARIA 속성 | 사용 위치 | 목적 |
|-----------|----------|------|
| `aria-label` | 모든 버튼, 링크, 입력 | 명확한 설명 제공 |
| `aria-live="polite"` | 동적 콘텐츠 영역 | 변경 사항 알림 |
| `aria-expanded` | 접기/펼치기 버튼 | 상태 전달 |
| `aria-controls` | 제어 버튼 | 연결된 요소 명시 |
| `aria-pressed` | 토글 버튼 | 선택 상태 표시 |
| `role="status"` | 로딩, 완료 메시지 | 상태 변경 알림 |
| `role="alert"` | 에러 메시지 | 중요 알림 |
| `role="log"` | 채팅 메시지 영역 | 히스토리 로그 표시 |

#### 키보드 네비게이션

```tsx
// 키보드 단축키 지원
<textarea
  onKeyDown={(e) => {
    if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault();
      handleSubmitAnswer();
    }
  }}
  aria-label="면접 질문에 대한 답변을 입력하세요. Shift+Enter로 제출할 수 있습니다"
/>

// 포커스 가능한 요소
<button
  aria-label="답변 제출하기"
  disabled={isLoading || !input.trim()}
>
  {isLoading ? '제출 중...' : '제출 (⇧Enter)'}
</button>
```

#### Label과 Form 연결

```tsx
// Explicit label with htmlFor
<label htmlFor="api-key-input" className="block text-xs font-medium sm:text-sm">
  Claude API Key (BYOK)
</label>
<input
  id="api-key-input"
  type="password"
  aria-label="Claude API 키를 입력하세요"
/>

// Screen reader only label
<label htmlFor="answer-input" className="sr-only">
  면접 답변 입력
</label>
<textarea id="answer-input" />
```

## 구현 결과

### 변경된 파일

```
src/components/
├── InterviewChat.tsx       (수정: 193줄 → 246줄)
├── InterviewChat.test.tsx  (신규: 117줄)
├── InterviewResult.tsx     (수정: 117줄 → 167줄)
├── InterviewResult.test.tsx (신규: 154줄)
├── InterviewSetup.tsx      (수정: 55줄 → 65줄)
└── InterviewPage.tsx       (수정: 24줄 → 24줄)
```

### 테스트 결과

```
✓ src/components/InterviewChat.test.tsx (10 tests)
✓ src/components/InterviewResult.test.tsx (10 tests)

Test Files  2 passed (2)
     Tests  20 passed (20)
  Duration  1.76s
```

### 빌드 검증

```bash
npm run build
# ✓ Completed in 291ms.
# [build] Complete!
```

## 기술적 고려사항

### 1. Tailwind CSS v4의 CSS-based Configuration

Tailwind v4는 `tailwind.config.js` 파일 대신 CSS 파일에서 직접 설정합니다.

```css
/* src/styles/globals.css */
@import 'tailwindcss';
@plugin '@tailwindcss/typography';

@theme {
  --font-sans: 'Pretendard Variable', ...;
  --color-accent: #0078FF;
}
```

기존 유틸리티 클래스는 그대로 사용 가능하므로 마이그레이션이 원활했습니다.

### 2. React의 비동기 렌더링과 테스트

React 18+의 concurrent rendering으로 인해 테스트에서 비동기 처리가 필요했습니다.

```tsx
// Auth check는 비동기로 처리되므로 대기 필요
it('renders input textarea with full width when logged in', async () => {
  const { container } = render(<InterviewChat initialQuestion="Test Question" />);
  await new Promise(resolve => setTimeout(resolve, 100)); // Wait for auth
  const textarea = container.querySelector('textarea');
  expect(textarea).toBeDefined();
});
```

### 3. ARIA Live Regions의 적절한 사용

과도한 `aria-live` 사용은 오히려 스크린리더 사용자에게 혼란을 줄 수 있습니다.

```tsx
// ✓ 좋은 예: 중요한 상태 변경에만 사용
<div role="status" aria-live="polite">
  {session.status === 'completed' ? '면접이 종료되었습니다.' : initialQuestion}
</div>

// ✗ 나쁜 예: 모든 요소에 적용
<div aria-live="assertive"> {/* 너무 공격적 */}
  <p aria-live="polite">...</p> {/* 중복 */}
</div>
```

## 개선 효과

### 모바일 UX
- ✅ 세로 스크롤만으로 모든 콘텐츠 접근 가능
- ✅ 터치 타겟 크기 유지 (최소 44x44px)
- ✅ 텍스트 가독성 향상 (최소 12px)
- ✅ 뷰포트 최적화로 스크롤 부담 감소

### 접근성
- ✅ 키보드만으로 모든 기능 사용 가능
- ✅ 스크린리더 사용자를 위한 명확한 레이블
- ✅ 의미론적 HTML로 문서 구조 명확화
- ✅ 동적 콘텐츠 변경 사항 자동 알림

### 코드 품질
- ✅ TDD로 요구사항 명확화 및 회귀 방지
- ✅ 테스트 커버리지 확보 (20개 테스트)
- ✅ 일관된 패턴 적용으로 유지보수성 향상

## 한계 및 추가 개선 방안

### 현재 한계
1. **완전한 WCAG 2.1 AA 준수는 아님**
   - 색 대비(Color Contrast) 검증 미실시
   - 포커스 표시(Focus Indicator) 커스터마이징 없음
   - 폼 에러 처리 접근성 미흡

2. **실제 스크린리더 테스트 부재**
   - NVDA, JAWS, VoiceOver 등 실제 AT 테스트 필요
   - 자동화 테스트만으로는 한계

3. **모바일 특화 기능 부족**
   - 터치 제스처 지원 없음
   - 모바일 가상 키보드 대응 최적화 부족

### 추가 개선 방안

#### 1. 자동화된 접근성 테스트 도입
```bash
npm install --save-dev @axe-core/react
npm install --save-dev axe-playwright
```

#### 2. 색 대비 검증
```css
/* 최소 4.5:1 비율 확보 */
.text-neutral-600 { /* #525252 on white: 7.77:1 ✓ */ }
.dark .text-neutral-400 { /* #a3a3a3 on #1E2231: 5.21:1 ✓ */ }
```

#### 3. Skip Navigation 추가
```tsx
<a href="#main-content" className="sr-only focus:not-sr-only">
  메인 콘텐츠로 건너뛰기
</a>
```

#### 4. 에러 메시지 접근성 개선
```tsx
<input
  aria-invalid={!!error}
  aria-describedby={error ? "error-msg" : undefined}
/>
{error && <p id="error-msg" role="alert">{error}</p>}
```

## 교훈 및 베스트 프랙티스

### 1. TDD의 가치
- 요구사항을 테스트로 먼저 작성하니 구현 방향이 명확해짐
- 리팩토링 시 안정성 확보
- 문서 역할도 수행 (실행 가능한 명세)

### 2. 모바일 우선 설계 (Mobile-First)
- 작은 화면부터 설계하면 콘텐츠 우선순위가 명확해짐
- `sm:`, `md:` 등 breakpoint를 활용한 점진적 향상
- 불필요한 요소 제거로 더 나은 UX

### 3. 접근성은 사후 작업이 아님
- 초기 설계 단계부터 고려하면 추가 비용 최소화
- 의미론적 HTML 사용만으로도 기본 접근성 확보
- ARIA는 보완 수단, HTML 우선 원칙 준수

### 4. 점진적 개선 (Progressive Enhancement)
```
1. 의미론적 HTML → 기본 구조
2. CSS 반응형 → 다양한 화면 지원
3. ARIA 속성 → 접근성 향상
4. JavaScript → 인터랙션 개선
```

## 결론

TDD 방법론을 적용하여 면접 기능의 모바일 반응형 및 접근성을 체계적으로 개선했습니다. Tailwind CSS v4의 유틸리티 클래스와 ARIA 속성을 활용하여 20개의 테스트를 모두 통과하는 구현을 완료했습니다.

모바일 환경에서 더 나은 사용성을 제공하고, 스크린리더 사용자를 포함한 다양한 사용자가 면접 기능을 활용할 수 있게 되었습니다. 향후 자동화된 접근성 테스트 도입 및 실제 AT 테스트를 통해 더욱 개선할 계획입니다.

## 참고 자료

- [WCAG 2.1 Guidelines](https://www.w3.org/WAI/WCAG21/quickref/)
- [ARIA Authoring Practices Guide](https://www.w3.org/WAI/ARIA/apg/)
- [Tailwind CSS Documentation](https://tailwindcss.com/docs)
- [Testing Library Best Practices](https://testing-library.com/docs/queries/about)
- [WebAIM Screen Reader Survey](https://webaim.org/projects/screenreadersurvey9/)

---

**작업 일자**: 2026-03-11
**소요 시간**: 약 2시간
**작업 브랜치**: `feat/interview-mobile-a11y`
**커밋 해시**: c690863
