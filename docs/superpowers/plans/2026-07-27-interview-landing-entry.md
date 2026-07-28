# 블로그 랜딩 → 면접 진입 전환 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 블로그 홈(`blog.chan99k.dev`) Hero 바로 아래에 코드블록 모티프의 "면접 진입 CTA"를 추가하고, 면접 SPA(`interview.chan99k.dev`)가 (1) 저장된 키로 자동 진입하고 (2) 진입 프레임을 랜딩 CTA와 픽셀 일치시켜 도착 측 grow 애니메이션으로 매끄럽게 전환하도록 만든다.

**Architecture:** A안(서브도메인 top-level 이동). 블로그 CTA는 크리덴셜을 이관하지 않는 단순 링크(Server Component). 모든 키 입력·검증은 면접 오리진에서 일어난다. owner 무마찰은 "관리자 키(=큰 한도 체험 키)를 localStorage에 기억 → 자동 verify"로 달성하며, 게이트 로직은 불변이고 owner 특수분기는 없다.

**Tech Stack:** 블로그 — Next.js 16 SSG(`output: 'export'`), Tailwind CSS 4, Server Component. 면접 — Vite + React 18 + TypeScript, Vitest(node env), 기존 워커(Hono, 정적 서빙).

## Global Constraints

- 설계 SSOT: `docs/superpowers/specs/2026-07-27-interview-landing-entry-design.md`
- **게이트 로직 불변**: 워커 인증·세션·rate limit·예산 코드는 건드리지 않는다. owner도 `verify`→쿠키→세션 경로를 그대로 통과한다(우회 경로 금지 — ADR-023).
- **크리덴셜 격리**: 체험 키/관리자 키는 블로그 오리진·URL·브라우저 히스토리·Worker 로그에 남기지 않는다. CTA는 값을 전달하지 않는 순수 네비게이션.
- **SSG 미오염**: 블로그는 `output: 'export'` 유지. CTA는 Server Component(상호작용 없는 앵커) — `'use client'` 불필요(frontend.md).
- **관리자 키 시드**(실제 키 문자열·한도값을 KV에 주입)는 **배포 준비 작업 — 이 플랜 밖**.
- 커밋: Conventional Commits 1.0.0 — type 영문, subject 한국어(마침표 없음), **Co-Authored-By 금지**. 한국어 메시지는 Write로 임시파일 작성 후 `git commit -F <file>`(UTF-8), 커밋 후 삭제.
- **커밋 전 검증**: `src/**` 변경 커밋은 예외 없이 `npm run build` + `npx eslint .` 통과 후 커밋(frontend-testing.md, git.md). 면접 SPA 변경은 `npm run typecheck` + `npm run build` + 해당 단위 테스트.
- 컴포넌트(RTL) 테스트는 프로젝트 방침(frontend-testing.md)대로 보류 — 순수 로직만 단위 테스트, UI는 build/typecheck + `wrangler dev` 스모크로 검증.
- 콘텐츠 커밋과 코드 커밋을 섞지 않는다. 이 플랜은 전부 코드 커밋.

## File Structure

```
src/                                        # 블로그(SSG)
├── components/
│   └── InterviewCTA.tsx                     # 신규 — Hero 아래 면접 진입 CTA(Server Component)
└── app/
    └── page.tsx                             # 수정 — Hero 직후 <InterviewCTA/> 삽입

workers/interview/web/src/                   # 면접 SPA
├── lib/
│   ├── keyStore.ts                          # 신규 — localStorage 키 저장/로드/삭제(순수)
│   └── keyStore.test.ts                     # 신규 — 단위 테스트
├── App.tsx                                  # 수정 — 저장된 키로 자동 진입 배선
├── screens/
│   └── KeyGate.tsx                          # 수정 — verify 성공 시 키 저장
└── styles.css                               # 수정 — 코드블록 모티프 토큰/진입 프레임 스타일
```

---

## Task 1: 블로그 홈 면접 진입 CTA (pixel-match 기준점)

이 Task를 먼저 해서 **면접 진입 프레임이 맞출 시각적 기준**을 확정한다(Task 4가 이를 미러링).

**Files:**
- Create: `src/components/InterviewCTA.tsx`
- Modify: `src/app/page.tsx`

**Interfaces:**
- Produces: Hero와 동일한 코드블록 모티프의 CTA. `interview.chan99k.dev`로 향하는 앵커. 상호작용 로직 없음(Server Component).

- [ ] **Step 1: InterviewCTA 컴포넌트 작성**

`src/components/InterviewCTA.tsx` — Hero(`page.tsx`)의 코드블록 스타일(토큰·폰트·클래스)을 그대로 이어받는다. 링크는 절대 URL(다른 오리진).

```tsx
// 홈 Hero 아래 면접 진입 CTA. 크리덴셜을 전달하지 않는 순수 네비게이션 앵커.
// 코드블록 모티프를 이어받아 interview 진입 프레임과 pixel-match의 기준점이 된다.
export default function InterviewCTA() {
  return (
    <section className="animate-fade-in animate-delay-1 mb-16">
      <a
        href="https://interview.chan99k.dev"
        className="block rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-8 shadow-sm transition-opacity hover:opacity-90"
        style={{ fontFamily: "var(--font-code)" }}
      >
        <p className="code-label mb-3">{"// start_interview()"}</p>
        <div className="flex items-center justify-between">
          <span className="text-body text-[var(--text-primary)]">
            AI 모의면접 시작하기
          </span>
          <span className="text-[var(--accent)]">→</span>
        </div>
      </a>
    </section>
  );
}
```

주의: `animate-delay-1`이 Hero 다음 순서가 되도록, 아래 최근 글 섹션의 delay 클래스와 겹치는지 확인하고 필요 시 delay 인덱스를 한 칸씩 재조정한다(현재 최근글=delay-1, 프로젝트=delay-2). CTA가 delay-1을 쓰면 최근글은 delay-2, 프로젝트는 delay-3로 밀거나, CTA를 Hero와 같은 즉시 표시로 둔다 — 실제 페이지에서 애니메이션 순서를 눈으로 확인해 결정.

- [ ] **Step 2: 홈에 배선**

`src/app/page.tsx`의 Hero `</section>` 직후, "Recent Posts" 섹션 앞에 삽입:

```tsx
import InterviewCTA from "@/components/InterviewCTA";
// ...
{/* Hero */}
<section>...</section>

<InterviewCTA />

{/* Recent Posts */}
```

- [ ] **Step 3: 빌드 + lint 검증**

Run: `cd ~/chan99k-workspace/projects/chan99k-blog && npm run build && npx eslint .`
Expected: velite 스키마 통과 + SSG 생성 + draft 누출 스모크(postbuild) 통과, lint 0 에러. (콘텐츠 변경 없음 → draft 관련 회귀 없음)

- [ ] **Step 4: 커밋**

subject `feat: 홈에 면접 진입 CTA 추가`

```bash
cd ~/chan99k-workspace/projects/chan99k-blog
printf '%s\n' 'feat: 홈에 면접 진입 CTA 추가' > /tmp/cm.txt
git add src/components/InterviewCTA.tsx src/app/page.tsx
git commit -F /tmp/cm.txt && rm -f /tmp/cm.txt
```

---

## Task 2: 면접 프론트 키 저장 모듈 (`lib/keyStore.ts`)

**Files:**
- Create: `workers/interview/web/src/lib/keyStore.ts`
- Test: `workers/interview/web/src/lib/keyStore.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function loadKey(): string | null;   // 저장된 키 또는 null
  export function saveKey(key: string): void;  // 마지막 성공 키 저장(종류 무관)
  export function clearKey(): void;            // 무효 키 정리
  ```
- Consumes: `localStorage`(브라우저). 없거나 접근 실패(프라이빗 모드 등)면 조용히 no-op/null.

- [ ] **Step 1: 실패 테스트 작성**

`src/lib/keyStore.test.ts` (vitest node env — `localStorage`가 없으므로 스텁 주입):

```ts
import { describe, it, expect, beforeEach, vi } from "vitest";
import { loadKey, saveKey, clearKey } from "./keyStore";

function installLocalStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
}

describe("keyStore", () => {
  beforeEach(() => vi.unstubAllGlobals());

  it("save 후 load로 같은 키를 돌려준다", () => {
    installLocalStorage();
    expect(loadKey()).toBeNull();
    saveKey("ADMIN-KEY");
    expect(loadKey()).toBe("ADMIN-KEY");
  });

  it("clear 후 load는 null", () => {
    installLocalStorage();
    saveKey("K");
    clearKey();
    expect(loadKey()).toBeNull();
  });

  it("localStorage가 없으면 load는 null, save/clear는 throw하지 않는다", () => {
    // 스텁 미설치 상태(node env엔 localStorage 없음)
    expect(loadKey()).toBeNull();
    expect(() => saveKey("K")).not.toThrow();
    expect(() => clearKey()).not.toThrow();
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd workers/interview/web && npx vitest run src/lib/keyStore.test.ts`
Expected: FAIL — 모듈 없음.

- [ ] **Step 3: 최소 구현**

`src/lib/keyStore.ts`:

```ts
const STORAGE_KEY = "interview_key";

// localStorage 부재/접근 실패(프라이빗 모드 등)에도 앱이 죽지 않도록 방어.
function storage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadKey(): string | null {
  return storage()?.getItem(STORAGE_KEY) ?? null;
}

export function saveKey(key: string): void {
  try {
    storage()?.setItem(STORAGE_KEY, key);
  } catch {
    // 저장 실패는 무시 — 다음 방문에 재입력될 뿐
  }
}

export function clearKey(): void {
  try {
    storage()?.removeItem(STORAGE_KEY);
  } catch {
    // no-op
  }
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd workers/interview/web && npx vitest run src/lib/keyStore.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: 커밋**

subject `feat: 면접 프론트 키 저장 모듈 추가`

```bash
cd ~/chan99k-workspace/projects/chan99k-blog
printf '%s\n' 'feat: 면접 프론트 키 저장 모듈 추가' > /tmp/cm.txt
git add workers/interview/web/src/lib/keyStore.ts workers/interview/web/src/lib/keyStore.test.ts
git commit -F /tmp/cm.txt && rm -f /tmp/cm.txt
```

---

## Task 3: 저장된 키로 자동 진입 배선

**Files:**
- Modify: `workers/interview/web/src/App.tsx`
- Modify: `workers/interview/web/src/screens/KeyGate.tsx`

**Interfaces:**
- Consumes: `loadKey`/`saveKey`/`clearKey`(Task 2), `verify`/`createSession`/`ApiError`(기존 client).
- 동작: mount 시 저장된 키 있으면 자동 verify→createSession→Chat 직행. 무효 키(401)면 `clearKey` 후 KeyGate 표시. KeyGate에서 수동 성공 시 `saveKey`.
- 검증: 오케스트레이션/표현 계층 — typecheck + Task 4 이후 `wrangler dev` 스모크(RTL 보류).

- [ ] **Step 1: App.tsx 자동 진입 배선**

`src/App.tsx` — mount 시 저장 키로 조용히 진입 시도. 실패해도 KeyGate로 자연 폴백.

```tsx
import { useState, useEffect } from "react";
import { KeyGate } from "./screens/KeyGate";
import { Chat } from "./screens/Chat";
import { loadKey, clearKey } from "./lib/keyStore";
import { verify, createSession } from "./api/client";

type Phase = "checking" | "gate" | "chat";

export default function App() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [sessionId, setSessionId] = useState<string | null>(null);

  // 저장된 키가 있으면 자동 진입 시도(owner 무마찰). 무효 키는 정리 후 게이트로.
  useEffect(() => {
    const stored = loadKey();
    if (!stored) {
      setPhase("gate");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        await verify(stored);
        const { sessionId } = await createSession();
        if (cancelled) return;
        setSessionId(sessionId);
        setPhase("chat");
      } catch {
        clearKey();
        if (!cancelled) setPhase("gate");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (phase === "checking") return null; // 첫 페인트 깜빡임 방지(Task 4에서 진입 프레임으로 대체)
  if (phase === "chat" && sessionId) return <Chat sessionId={sessionId} />;
  return (
    <KeyGate
      onEnter={(id) => {
        setSessionId(id);
        setPhase("chat");
      }}
    />
  );
}
```

주의: `phase === "checking"`에서 `null` 대신, Task 4에서 랜딩 CTA와 일치하는 **진입 프레임(플레이스홀더 컴포저)**을 렌더해 도착 첫 프레임을 픽셀 일치시킨다. 이 Step에선 로직 배선만 완료.

- [ ] **Step 2: KeyGate에서 성공 시 키 저장**

`src/screens/KeyGate.tsx`의 `submit` 성공 경로에 `saveKey` 추가:

```tsx
import { saveKey } from "../lib/keyStore";
// ...
await verify(key.trim());
saveKey(key.trim());              // 다음 방문 자동 진입용
const { sessionId } = await createSession();
onEnter(sessionId);
```

- [ ] **Step 3: typecheck + 빌드**

Run: `cd workers/interview/web && npm run typecheck && npm run build`
Expected: 타입 에러 없음, `dist/` 재생성.

- [ ] **Step 4: 커밋**

subject `feat: 면접 프론트 저장된 키로 자동 진입`

```bash
cd ~/chan99k-workspace/projects/chan99k-blog
printf '%s\n' 'feat: 면접 프론트 저장된 키로 자동 진입' > /tmp/cm.txt
git add workers/interview/web/src/App.tsx workers/interview/web/src/screens/KeyGate.tsx
git commit -F /tmp/cm.txt && rm -f /tmp/cm.txt
```

---

## Task 4: 진입 프레임 pixel-match + 도착 측 grow 애니메이션

**Files:**
- Modify: `workers/interview/web/src/styles.css`
- Modify: `workers/interview/web/src/App.tsx` (checking 프레임 = 진입 컴포저)
- Modify: `workers/interview/web/src/screens/KeyGate.tsx` / `Chat.tsx` (코드블록 모티프 + view-transition-name)

**Interfaces:**
- 목표: 도착 첫 프레임이 블로그 CTA(Task 1)와 위치·크기·배경·타이포 일치 → 깜빡임 은폐. 진입(게이트/체크) → Chat 전환 시 컴포저가 페이지 골격으로 커지는 grow.
- 검증: `npm run build` + `wrangler dev` 스모크에서 **육안 확인**(단위 테스트 대상 아님). 브라우저는 Task 1의 렌더된 CTA와 나란히 비교.

- [ ] **Step 1: styles.css에 코드블록 모티프 토큰/클래스 이식**

블로그 `src/app/globals.css`의 `@theme`에서 CTA가 쓰는 토큰(`--bg-surface`, `--border`, `--accent`, `--text-primary`, `--font-code`, `code-label` 스타일)을 면접 `styles.css`로 복사해 동일 팔레트를 확보한다. (열린 이슈: 장기적으로 단일 출처화 — 지금은 수동 복사 유지)

- [ ] **Step 2: 진입 프레임을 CTA와 픽셀 일치**

`App.tsx`의 `checking` 상태와 `KeyGate`의 최상단 컨테이너를, Task 1 CTA와 동일한 박스(같은 `max-width`·padding·border·배경·`// start_interview()` 라벨·"면접 시작하기 →" 행)로 맞춘다. 도착 즉시 이 프레임이 스피너/레이아웃 시프트 없이 그려져야 한다.

- [ ] **Step 3: 도착 측 grow 애니메이션**

같은 문서 내 전환이므로 View Transitions API로 컴포저 박스를 공유 요소로 모프시킨다. 진입 프레임과 Chat의 컴포저 컨테이너에 동일 `view-transition-name`을 부여하고, `phase`/`sessionId` 전환 setState를 `document.startViewTransition`으로 감싼다:

```tsx
function transitionTo(update: () => void) {
  // View Transitions 미지원 브라우저는 애니메이션 없이 즉시 전환(우아한 저하)
  const doc = document as Document & { startViewTransition?: (cb: () => void) => void };
  if (doc.startViewTransition) doc.startViewTransition(update);
  else update();
}
```

`setPhase("chat")`/`onEnter` 경로를 `transitionTo(...)`로 감싼다. CSS에서 해당 `::view-transition-group`에 grow 이징을 지정. (미지원 브라우저 = 깜빡임 없이 즉시 전환 — 기능 저하만, 깨지지 않음)

주의: 정확한 이징·타이밍·좌표는 **브라우저에서 Task 1 CTA와 대조하며 튜닝**한다. 이 Step은 "동작하는 grow" 확보가 목표.

- [ ] **Step 4: 빌드 + 스모크(육안)**

```bash
cd workers/interview/web && npm run build
cd .. && npx wrangler dev
```
브라우저에서 `localhost:8787` 진입 프레임이 블로그 CTA와 일치하는지, 진입→Chat grow가 재생되는지 확인. (KV placeholder면 실제 verify는 프로비저닝 후 — 이 스텝은 진입 프레임/애니메이션 시각 확인)

- [ ] **Step 5: 커밋**

subject `feat: 면접 진입 프레임 랜딩 일치 및 grow 전환`

```bash
cd ~/chan99k-workspace/projects/chan99k-blog
printf '%s\n' 'feat: 면접 진입 프레임 랜딩 일치 및 grow 전환' > /tmp/cm.txt
git add workers/interview/web/src/styles.css workers/interview/web/src/App.tsx workers/interview/web/src/screens
git commit -F /tmp/cm.txt && rm -f /tmp/cm.txt
```

---

## 완료 후 후속 (이 플랜 밖)

- **관리자 키 시드**: 큰 한도 `KeyRecord`를 `KEYS` KV에 주입(배포 준비 작업). owner는 최초 1회 이 키를 입력 → 이후 localStorage 자동 진입.
- **팔레트 단일 출처화**: 블로그 `@theme` ↔ 면접 `styles.css` 토큰 수동 복사를 공유 파일로 정리할지 결정(열린 이슈).
- **departure 측 강화**(선택): 클릭 시 랜딩에서 전체화면 단색 확장 후 전환 — 깜빡임을 더 숨기는 refinement. 현재 MVP 밖.
- **실제 전환 E2E 스모크**: `interview.chan99k.dev` 커스텀 도메인 라우팅 + KV 프로비저닝 완료 후 blog→interview 실물 전환 확인.
- **애니메이션 수단 재평가**: View Transitions API 브라우저 지원 범위 확인 후 CSS keyframe/FLIP 폴백 필요 여부 판단.
