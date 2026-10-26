---
title: "웹 브라우저 프로세싱과 Reflow"
summary: "브라우저가 HTML을 화면에 그리기까지의 과정(Critical Rendering Path)을 이해하면, 왜 특정 CSS 속성이 느린지, 왜 DOM 조작을 최소화해야 하는지 알 수 있다. Reflow는 이 과정에서 가장 비용이 큰 단계다."
publishedAt: 2026-03-07
category: frontend
tags: ["frontend"]
status: draft
source: "vault:01-Projects/blog/drafts/웹 브라우저 프로세싱과 Reflow.md"
---
## TL;DR

브라우저가 HTML을 화면에 그리기까지의 과정(Critical Rendering Path)을 이해하면, 왜 특정 CSS 속성이 느린지, 왜 DOM 조작을 최소화해야 하는지 알 수 있다. Reflow는 이 과정에서 가장 비용이 큰 단계다.

---

## 1. Critical Rendering Path

```
HTML --> DOM Tree
                  \
                   --> Render Tree --> Layout(Reflow) --> Paint --> Composite
                  /
CSS  --> CSSOM
```

### 1.1 각 단계 설명

- **DOM Tree**: HTML 파싱 -> 노드 트리 구성
- **CSSOM**: CSS 파싱 -> 스타일 규칙 트리
- **Render Tree**: DOM + CSSOM 결합, `display: none` 제외
- **Layout (Reflow)**: 각 노드의 정확한 위치/크기 계산
- **Paint**: 픽셀 단위로 시각적 요소 그리기
- **Composite**: 레이어 합성 (GPU 활용)

[TODO: 각 단계별 시간 비용 비교 다이어그램]

---

## 2. Reflow란?

Render Tree에서 각 요소의 **기하학적 속성(위치, 크기)**을 계산하는 과정.

### 2.1 Reflow가 발생하는 경우

- [TODO: DOM 요소 추가/삭제]
- [TODO: 요소 크기 변경 (width, height, padding, margin)]
- [TODO: 폰트 크기 변경]
- [TODO: 윈도우 리사이즈]
- [TODO: offsetWidth, clientHeight 등 레이아웃 속성 읽기]

### 2.2 Reflow vs Repaint

| | Reflow | Repaint |
|---|--------|---------|
| 트리거 | 기하학적 변경 | 시각적 변경 (color, visibility) |
| 비용 | 높음 | 중간 |
| 하위 영향 | 자식/부모 모두 재계산 | 해당 요소만 |

[TODO: 비용 비교 벤치마크 수치]

---

## 3. Reflow 최적화 전략

### 3.1 DOM 배치 읽기/쓰기 분리

```javascript
// [TODO: Bad - 읽기/쓰기 교차로 강제 동기 레이아웃 발생]
// [TODO: Good - 읽기를 모아서 한번에, 쓰기를 모아서 한번에]
```

### 3.2 가상 DOM의 역할

- [TODO: React의 가상 DOM이 Reflow를 최소화하는 방법]
- [TODO: 배치 업데이트와 reconciliation]

### 3.3 CSS containment

```css
/* [TODO: contain 속성으로 Reflow 범위 제한] */
.widget {
  contain: layout style paint;
}
```

### 3.4 GPU 레이어 활용

- [TODO: transform, opacity는 Composite 단계에서 처리 -> Reflow 회피]
- [TODO: will-change 속성의 사용과 주의점]

---

## 4. 측정 도구

- [TODO: Chrome DevTools Performance 탭에서 Layout 이벤트 확인 방법]
- [TODO: Lighthouse의 CLS(Cumulative Layout Shift) 메트릭]

---

## References

- [TODO: Google - Rendering Performance]
- [TODO: MDN - Critical Rendering Path]
- [TODO: web.dev - Avoid large, complex layouts and layout thrashing]
