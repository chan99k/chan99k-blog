# 면접 프론트 UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** interview.chan99k.dev에서 동작하는 최소 AI 모의면접 프론트 UI(키 입력 → 채팅 → SSE 스트리밍)를 Vite+React SPA로 구축하고, 기존 interview-worker가 이를 정적 서빙하게 한다.

**Architecture:** Vite+React SPA를 `workers/interview/web/`에 두고, 기존 워커가 `[assets]` 바인딩으로 정적 서빙한다. `/api/*`는 기존 Hono 라우트, 그 외는 SPA. 동일 오리진이라 CORS 불필요 + `SameSite=Strict` 쿠키 동작. SSE는 워커 커스텀 포맷(`{type:text|finish|error}`)을 소비하는 자체 파서로 처리(useChat 미채택).

**Tech Stack:** Vite, React 18, TypeScript, Vitest(node env), Cloudflare Workers `[assets]`, Hono(기존).

## Global Constraints

- 스펙 SSOT: `docs/superpowers/specs/2026-07-24-interview-web-ui-design.md`
- 검증된 워커 API 로직(인증·세션·rate limit·예산·SSE 스트리밍)은 **미변경**. 유일한 워커 변경은 정적 서빙 추가(`[assets]` + catch-all fallback + Env 타입).
- 워커 프레임 계약(참조 `workers/interview/src/lib/sse.ts`): `data: {"type":"text","text":"..."}` / `data: {"type":"finish","finishReason":"stop"}` / `data: {"type":"error","message":"..."}`, 각 프레임은 `\n\n`로 구분.
- 워커 엔드포인트: `POST /api/trial/verify`(→ `{tier,dailyRemaining,monthlyRemaining}` + Set-Cookie), `POST /api/interview/sessions`(→ `{sessionId,mode,phase,status,createdAt}`), `POST /api/interview/sessions/:id/messages`(→ SSE).
- 모든 fetch는 `credentials: "include"` (쿠키 인증).
- 커밋: Conventional Commits 1.0.0 — type 영문, subject 한국어(마침표 없음), **Co-Authored-By 금지**. 한국어 메시지는 Write로 임시파일 작성 후 `git commit -F <file>`(UTF-8 보장), 커밋 후 삭제.
- 스코프 밖(구현 금지): phase 표시기, 채점(finish/score), 페르소나 선택, 세션 재개·히스토리 영속, 자동 재연결.
- 컴포넌트(RTL) 테스트는 프로젝트 방침(frontend-testing.md)대로 보류. 순수 로직(`sse.ts`,`client.ts`)만 단위 테스트, UI는 typecheck + `wrangler dev` 스모크로 검증.

## File Structure

```
workers/interview/web/                # 신규 Vite SPA
├── package.json                      # react, vite, typescript, vitest
├── vite.config.ts                    # @vitejs/plugin-react + /api dev proxy→8787
├── vitest.config.ts                  # node env (순수 로직 테스트용)
├── tsconfig.json
├── index.html
└── src/
    ├── main.tsx                      # React 마운트
    ├── App.tsx                       # 화면 전환 KeyGate↔Chat
    ├── styles.css                    # 블로그 팔레트 토큰 일부 복사
    ├── api/
    │   ├── sse.ts                    # 커스텀 SSE 파서 (순수)
    │   ├── sse.test.ts
    │   ├── client.ts                 # verify/createSession/sendMessage
    │   └── client.test.ts
    ├── hooks/
    │   └── useInterview.ts           # 세션·메시지·스트리밍 오케스트레이션
    └── screens/
        ├── KeyGate.tsx
        └── Chat.tsx

workers/interview/                    # 기존 워커 — 정적 서빙만 추가
├── wrangler.toml                     # [assets] 추가
├── src/index.ts                      # catch-all → env.ASSETS.fetch
└── src/types.ts                      # Env에 ASSETS 추가
```

---

## Task 1: Vite + React SPA 스캐폴딩

**Files:**
- Create: `workers/interview/web/package.json`
- Create: `workers/interview/web/vite.config.ts`
- Create: `workers/interview/web/vitest.config.ts`
- Create: `workers/interview/web/tsconfig.json`
- Create: `workers/interview/web/index.html`
- Create: `workers/interview/web/src/main.tsx`
- Create: `workers/interview/web/src/App.tsx`
- Create: `workers/interview/web/src/styles.css`

**Interfaces:**
- Produces: 빌드/개발 가능한 빈 SPA. `App` 컴포넌트(현재 플레이스홀더). `import.meta.env.VITE_API_BASE`(기본 `""` = 동일 오리진).

- [ ] **Step 1: package.json 작성**

```json
{
  "name": "@chan99k/interview-web",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc -b && vite build",
    "preview": "vite preview",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "react": "^18.3.1",
    "react-dom": "^18.3.1"
  },
  "devDependencies": {
    "@types/react": "^18.3.12",
    "@types/react-dom": "^18.3.1",
    "@vitejs/plugin-react": "^4.3.4",
    "typescript": "^5.6.0",
    "vite": "^6.0.0",
    "vitest": "~2.1.0"
  }
}
```

- [ ] **Step 2: vite.config.ts (dev proxy 포함)**

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// dev: vite(5173) → wrangler dev(8787)로 /api 프록시.
// localhost는 same-site라 SameSite=Strict 쿠키가 포트가 달라도 전송된다.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": { target: "http://localhost:8787", changeOrigin: false },
    },
  },
  build: { outDir: "dist" },
});
```

- [ ] **Step 3: vitest.config.ts (node env)**

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
```

- [ ] **Step 4: tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "types": ["vite/client"]
  },
  "include": ["src"]
}
```

- [ ] **Step 5: index.html**

```html
<!doctype html>
<html lang="ko">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>AI 모의면접 · chan99k</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 6: src/styles.css (블로그 팔레트 토큰 일부 복사)**

```css
:root {
  --bg: #ffffff;
  --fg: #1a1a1a;
  --muted: #6b7280;
  --accent: #2563eb;
  --border: #e5e7eb;
  --user-bubble: #eef2ff;
  --error: #dc2626;
}
* { box-sizing: border-box; }
body { margin: 0; font-family: system-ui, sans-serif; background: var(--bg); color: var(--fg); }
```

- [ ] **Step 7: src/main.tsx**

```tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

- [ ] **Step 8: src/App.tsx (플레이스홀더)**

```tsx
export default function App() {
  return <main>면접 UI 준비 중</main>;
}
```

- [ ] **Step 9: 의존성 설치 + 빌드 확인**

Run: `cd workers/interview/web && npm install && npm run build`
Expected: `dist/` 생성, 에러 없음.

- [ ] **Step 10: 커밋**

커밋(Global Constraints의 UTF-8 방식): subject `chore: 면접 프론트 Vite+React SPA 스캐폴딩`

```bash
cd ~/chan99k-workspace/projects/chan99k-blog
printf '%s\n' 'chore: 면접 프론트 Vite+React SPA 스캐폴딩' > /tmp/cm.txt
git add workers/interview/web
git commit -F /tmp/cm.txt && rm -f /tmp/cm.txt
```

---

## Task 2: SSE 커스텀 파서 (`api/sse.ts`)

**Files:**
- Create: `workers/interview/web/src/api/sse.ts`
- Test: `workers/interview/web/src/api/sse.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface SseCallbacks {
    onText: (text: string) => void;
    onFinish: () => void;
    onError: (message: string) => void;
  }
  export function parseSseStream(
    body: ReadableStream<Uint8Array>,
    cb: SseCallbacks,
  ): Promise<void>;
  ```
- Consumes: 없음(순수). Task 4가 이 함수를 사용.

- [ ] **Step 1: 실패 테스트 작성**

`src/api/sse.test.ts`:

```ts
import { describe, it, expect, vi } from "vitest";
import { parseSseStream } from "./sse";

// 문자열 청크 배열 → ReadableStream<Uint8Array>
function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      c.close();
    },
  });
}

describe("parseSseStream", () => {
  it("text 프레임을 순서대로 onText로 전달하고 finish로 종료", async () => {
    const onText = vi.fn();
    const onFinish = vi.fn();
    const onError = vi.fn();
    const stream = streamOf([
      `data: ${JSON.stringify({ type: "text", text: "안녕" })}\n\n`,
      `data: ${JSON.stringify({ type: "text", text: "하세요" })}\n\n`,
      `data: ${JSON.stringify({ type: "finish", finishReason: "stop" })}\n\n`,
    ]);
    await parseSseStream(stream, { onText, onFinish, onError });
    expect(onText.mock.calls.map((c) => c[0])).toEqual(["안녕", "하세요"]);
    expect(onFinish).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });

  it("프레임이 청크 경계에 걸쳐 쪼개져도 재조립한다", async () => {
    const onText = vi.fn();
    const onFinish = vi.fn();
    const frame = `data: ${JSON.stringify({ type: "text", text: "조각" })}\n\n`;
    const mid = Math.floor(frame.length / 2);
    const stream = streamOf([frame.slice(0, mid), frame.slice(mid),
      `data: ${JSON.stringify({ type: "finish", finishReason: "stop" })}\n\n`]);
    await parseSseStream(stream, { onText, onFinish, onError: vi.fn() });
    expect(onText).toHaveBeenCalledWith("조각");
    expect(onFinish).toHaveBeenCalledOnce();
  });

  it("error 프레임은 onError로 전달", async () => {
    const onError = vi.fn();
    const stream = streamOf([
      `data: ${JSON.stringify({ type: "error", message: "스트림 처리 실패" })}\n\n`,
    ]);
    await parseSseStream(stream, { onText: vi.fn(), onFinish: vi.fn(), onError });
    expect(onError).toHaveBeenCalledWith("스트림 처리 실패");
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd workers/interview/web && npx vitest run src/api/sse.test.ts`
Expected: FAIL — `parseSseStream` is not defined / 모듈 없음.

- [ ] **Step 3: 최소 구현**

`src/api/sse.ts`:

```ts
export interface SseCallbacks {
  onText: (text: string) => void;
  onFinish: () => void;
  onError: (message: string) => void;
}

// 워커 프레임: data: {json}\n\n (type: text|finish|error)
export async function parseSseStream(
  body: ReadableStream<Uint8Array>,
  cb: SseCallbacks,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep: number;
      while ((sep = buffer.indexOf("\n\n")) !== -1) {
        const event = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const line = event.trim();
        if (!line.startsWith("data:")) continue;
        const json = line.slice(5).trim();
        if (!json) continue;
        let frame: { type: string; text?: string; message?: string };
        try {
          frame = JSON.parse(json);
        } catch {
          continue; // 파싱 불가 프레임은 무시
        }
        if (frame.type === "text") cb.onText(frame.text ?? "");
        else if (frame.type === "finish") cb.onFinish();
        else if (frame.type === "error") cb.onError(frame.message ?? "스트림 오류");
      }
    }
  } finally {
    reader.releaseLock();
  }
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd workers/interview/web && npx vitest run src/api/sse.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: 커밋**

subject `feat: 면접 프론트 SSE 커스텀 파서 추가`

```bash
cd ~/chan99k-workspace/projects/chan99k-blog
printf '%s\n' 'feat: 면접 프론트 SSE 커스텀 파서 추가' > /tmp/cm.txt
git add workers/interview/web/src/api/sse.ts workers/interview/web/src/api/sse.test.ts
git commit -F /tmp/cm.txt && rm -f /tmp/cm.txt
```

---

## Task 3: API 클라이언트 (`api/client.ts`)

**Files:**
- Create: `workers/interview/web/src/api/client.ts`
- Test: `workers/interview/web/src/api/client.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export class ApiError extends Error { code: string; status: number; }
  export function verify(key: string): Promise<{ tier: string; dailyRemaining: number; monthlyRemaining: number }>;
  export function createSession(): Promise<{ sessionId: string }>;
  export function sendMessage(sessionId: string, content: string): Promise<Response>; // SSE body는 호출부가 parseSseStream에 전달
  ```
- Consumes: `import.meta.env.VITE_API_BASE`(기본 `""`).

- [ ] **Step 1: 실패 테스트 작성**

`src/api/client.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";
import { verify, createSession, sendMessage, ApiError } from "./client";

beforeEach(() => vi.restoreAllMocks());

describe("verify", () => {
  it("성공 시 tier 정보를 반환하고 credentials:include로 호출", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ tier: "trial", dailyRemaining: 5, monthlyRemaining: 50 }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const res = await verify("KEY-1");
    expect(res.tier).toBe("trial");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/trial/verify");
    expect(init.credentials).toBe("include");
    expect(JSON.parse(init.body)).toEqual({ key: "KEY-1" });
  });

  it("401이면 ApiError(code=INVALID_KEY)로 throw", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "INVALID_KEY", message: "유효하지 않은 키입니다" }), { status: 401 }),
    ));
    await expect(verify("bad")).rejects.toMatchObject({ code: "INVALID_KEY", status: 401 });
  });
});

describe("createSession", () => {
  it("201의 sessionId를 반환", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ sessionId: "s-1", phase: 1, status: "active" }), { status: 201 }),
    ));
    const res = await createSession();
    expect(res.sessionId).toBe("s-1");
  });
});

describe("sendMessage", () => {
  it("raw Response를 반환(SSE body 소비는 호출부 담당)", async () => {
    const resp = new Response("data: {}\n\n", { status: 200, headers: { "content-type": "text/event-stream" } });
    const fetchMock = vi.fn().mockResolvedValue(resp);
    vi.stubGlobal("fetch", fetchMock);
    const out = await sendMessage("s-1", "안녕");
    expect(out).toBe(resp);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/interview/sessions/s-1/messages");
    expect(JSON.parse(init.body)).toEqual({ content: "안녕" });
  });

  it("비-2xx면 body를 읽어 ApiError로 throw", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "RATE_LIMIT", message: "한도 초과" }), { status: 429 }),
    ));
    await expect(sendMessage("s-1", "안녕")).rejects.toMatchObject({ code: "RATE_LIMIT", status: 429 });
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd workers/interview/web && npx vitest run src/api/client.test.ts`
Expected: FAIL — 모듈 없음.

- [ ] **Step 3: 최소 구현**

`src/api/client.ts`:

```ts
const BASE: string = import.meta.env.VITE_API_BASE ?? "";

export class ApiError extends Error {
  constructor(public code: string, public status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

async function throwFromResponse(res: Response): Promise<never> {
  let code = "UNKNOWN";
  let message = `요청 실패 (${res.status})`;
  try {
    const body = (await res.json()) as { error?: string; message?: string };
    if (body.error) code = body.error;
    if (body.message) message = body.message;
  } catch {
    // JSON 아님 — 기본 메시지 유지
  }
  throw new ApiError(code, res.status, message);
}

export async function verify(
  key: string,
): Promise<{ tier: string; dailyRemaining: number; monthlyRemaining: number }> {
  const res = await fetch(`${BASE}/api/trial/verify`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key }),
  });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

export async function createSession(): Promise<{ sessionId: string }> {
  const res = await fetch(`${BASE}/api/interview/sessions`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

export async function sendMessage(sessionId: string, content: string): Promise<Response> {
  const res = await fetch(`${BASE}/api/interview/sessions/${sessionId}/messages`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content }),
  });
  if (!res.ok) return throwFromResponse(res);
  return res;
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd workers/interview/web && npx vitest run src/api/client.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: 커밋**

subject `feat: 면접 프론트 API 클라이언트 추가`

```bash
cd ~/chan99k-workspace/projects/chan99k-blog
printf '%s\n' 'feat: 면접 프론트 API 클라이언트 추가' > /tmp/cm.txt
git add workers/interview/web/src/api/client.ts workers/interview/web/src/api/client.test.ts
git commit -F /tmp/cm.txt && rm -f /tmp/cm.txt
```

---

## Task 4: useInterview 훅 + KeyGate/Chat 화면

**Files:**
- Create: `workers/interview/web/src/hooks/useInterview.ts`
- Create: `workers/interview/web/src/screens/KeyGate.tsx`
- Create: `workers/interview/web/src/screens/Chat.tsx`
- Modify: `workers/interview/web/src/App.tsx`

**Interfaces:**
- Consumes: `verify`,`createSession`,`sendMessage`,`ApiError`(Task 3), `parseSseStream`(Task 2).
- Produces:
  ```ts
  // useInterview.ts
  export interface ChatMessage { role: "user" | "assistant"; content: string }
  export interface UseInterview {
    messages: ChatMessage[];
    streaming: boolean;
    error: string | null;
    send: (content: string) => Promise<void>;
  }
  export function useInterview(sessionId: string): UseInterview;
  ```
- 검증 방식: 이 Task는 표현·오케스트레이션 계층 — 단위 테스트 대신 `npm run typecheck` + Task 5의 `wrangler dev` 스모크로 검증(Global Constraints: RTL 보류).

- [ ] **Step 1: useInterview 훅 구현**

`src/hooks/useInterview.ts`:

```tsx
import { useState, useCallback } from "react";
import { sendMessage, ApiError } from "../api/client";
import { parseSseStream } from "../api/sse";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}
export interface UseInterview {
  messages: ChatMessage[];
  streaming: boolean;
  error: string | null;
  send: (content: string) => Promise<void>;
}

export function useInterview(sessionId: string): UseInterview {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = useCallback(
    async (content: string) => {
      setError(null);
      setStreaming(true);
      // 사용자 메시지 + 어시스턴트 빈 말풍선을 미리 추가
      setMessages((prev) => [...prev, { role: "user", content }, { role: "assistant", content: "" }]);
      try {
        const res = await sendMessage(sessionId, content);
        if (!res.body) throw new Error("응답 본문이 없습니다");
        await parseSseStream(res.body, {
          onText: (text) =>
            setMessages((prev) => {
              const next = [...prev];
              next[next.length - 1] = {
                role: "assistant",
                content: next[next.length - 1].content + text,
              };
              return next;
            }),
          onFinish: () => setStreaming(false),
          onError: (message) => {
            setError(message);
            setStreaming(false);
          },
        });
      } catch (e) {
        const message = e instanceof ApiError ? mapError(e) : "전송 중 오류가 발생했습니다";
        setError(message);
        setStreaming(false);
      }
    },
    [sessionId],
  );

  return { messages, streaming, error, send };
}

// 워커 에러 코드 → 사용자 문구 (스펙 에러 처리 표)
export function mapError(e: ApiError): string {
  switch (e.code) {
    case "TOKEN_LIMIT":
      return "입력이 너무 깁니다. 더 짧게 작성해 주세요.";
    case "RATE_LIMIT":
      return "요청이 많습니다. 잠시 후 다시 시도해 주세요.";
    case "SESSION_FORBIDDEN":
      return "세션이 만료되었습니다. 키를 다시 입력해 주세요.";
    case "BUDGET_EXCEEDED":
      return "현재 체험이 마감되었습니다.";
    default:
      return e.message || "오류가 발생했습니다.";
  }
}
```

- [ ] **Step 2: KeyGate 화면 구현**

`src/screens/KeyGate.tsx`:

```tsx
import { useState } from "react";
import { verify, createSession, ApiError } from "../api/client";
import { mapError } from "../hooks/useInterview";

export function KeyGate({ onEnter }: { onEnter: (sessionId: string) => void }) {
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!key.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await verify(key.trim());
      const { sessionId } = await createSession();
      onEnter(sessionId);
    } catch (err) {
      setError(err instanceof ApiError ? mapError(err) : "검증에 실패했습니다.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ maxWidth: 420, margin: "15vh auto", padding: 24 }}>
      <h1 style={{ fontSize: 22 }}>AI 모의면접</h1>
      <p style={{ color: "var(--muted)" }}>체험 키를 입력하면 면접이 시작됩니다.</p>
      <input
        value={key}
        onChange={(e) => setKey(e.target.value)}
        placeholder="체험 키"
        style={{ width: "100%", padding: 10, border: "1px solid var(--border)", borderRadius: 8 }}
      />
      <button
        type="submit"
        disabled={busy}
        style={{ marginTop: 12, padding: "10px 16px", background: "var(--accent)", color: "#fff", border: 0, borderRadius: 8 }}
      >
        {busy ? "확인 중…" : "면접 시작"}
      </button>
      {error && <p style={{ color: "var(--error)", marginTop: 12 }}>{error}</p>}
    </form>
  );
}
```

- [ ] **Step 3: Chat 화면 구현**

`src/screens/Chat.tsx`:

```tsx
import { useState } from "react";
import { useInterview } from "../hooks/useInterview";

export function Chat({ sessionId }: { sessionId: string }) {
  const { messages, streaming, error, send } = useInterview(sessionId);
  const [draft, setDraft] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const content = draft.trim();
    if (!content || streaming) return;
    setDraft("");
    await send(content);
  }

  return (
    <div style={{ maxWidth: 720, margin: "0 auto", padding: 16, display: "flex", flexDirection: "column", height: "100vh" }}>
      <div style={{ flex: 1, overflowY: "auto" }}>
        {messages.map((m, i) => (
          <div
            key={i}
            style={{
              margin: "8px 0",
              padding: "10px 14px",
              borderRadius: 10,
              background: m.role === "user" ? "var(--user-bubble)" : "transparent",
              whiteSpace: "pre-wrap",
            }}
          >
            {m.content || (m.role === "assistant" && streaming ? "…" : "")}
          </div>
        ))}
        {error && <p style={{ color: "var(--error)" }}>{error}</p>}
      </div>
      <form onSubmit={submit} style={{ display: "flex", gap: 8, paddingTop: 8, borderTop: "1px solid var(--border)" }}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={streaming}
          placeholder={streaming ? "응답 생성 중…" : "답변을 입력하세요"}
          style={{ flex: 1, padding: 10, border: "1px solid var(--border)", borderRadius: 8 }}
        />
        <button type="submit" disabled={streaming} style={{ padding: "10px 16px", background: "var(--accent)", color: "#fff", border: 0, borderRadius: 8 }}>
          전송
        </button>
      </form>
    </div>
  );
}
```

- [ ] **Step 4: App.tsx 화면 전환 배선**

`src/App.tsx` 전체 교체:

```tsx
import { useState } from "react";
import { KeyGate } from "./screens/KeyGate";
import { Chat } from "./screens/Chat";

export default function App() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  return sessionId ? <Chat sessionId={sessionId} /> : <KeyGate onEnter={setSessionId} />;
}
```

- [ ] **Step 5: typecheck + 빌드 확인**

Run: `cd workers/interview/web && npm run typecheck && npm run build`
Expected: 타입 에러 없음, `dist/` 재생성.

- [ ] **Step 6: 커밋**

subject `feat: 면접 프론트 채팅 화면·스트리밍 훅 배선`

```bash
cd ~/chan99k-workspace/projects/chan99k-blog
printf '%s\n' 'feat: 면접 프론트 채팅 화면·스트리밍 훅 배선' > /tmp/cm.txt
git add workers/interview/web/src/App.tsx workers/interview/web/src/hooks workers/interview/web/src/screens
git commit -F /tmp/cm.txt && rm -f /tmp/cm.txt
```

---

## Task 5: 워커 정적 서빙 통합

**Files:**
- Modify: `workers/interview/wrangler.toml` (끝에 `[assets]` 추가)
- Modify: `workers/interview/src/types.ts` (Env에 `ASSETS`)
- Modify: `workers/interview/src/index.ts` (catch-all fallback)

**Interfaces:**
- Consumes: Task 1-4 산출 SPA(`web/dist`).
- Produces: 단일 오리진 배포 단위 — `/api/*`는 Hono, 그 외 GET은 SPA.
- 검증: `wrangler dev` 스모크(단위 테스트 아님). 기존 워커 테스트 13파일은 회귀 없어야 함.

- [ ] **Step 1: wrangler.toml에 [assets] 추가**

`workers/interview/wrangler.toml` 끝에 추가:

```toml
[assets]
directory = "./web/dist"
binding = "ASSETS"
# API가 아닌 경로는 SPA로 폴백. run_worker_first로 워커가 라우팅을 소유.
not_found_handling = "single-page-application"
run_worker_first = true
```

주의: `run_worker_first`는 wrangler ≥ 3.91 필요. `npx wrangler --version`으로 확인, 낮으면
`cd workers/interview && npm i -D wrangler@^3.114` 후 재확인.

- [ ] **Step 2: Env 타입에 ASSETS 추가**

`workers/interview/src/types.ts`의 `Env` 인터페이스에 추가:

```ts
export interface Env {
  KEYS: KVNamespace;
  SESSIONS: KVNamespace;
  COUNTERS: KVNamespace;
  CORPUS: KVNamespace;
  TOKEN_SIGNING_SECRET: string;
  TRIAL_KEY_SEED: string;
  ANTHROPIC_API_KEY: string;
  ASSETS: Fetcher; // 정적 SPA 서빙
}
```

- [ ] **Step 3: index.ts에 catch-all fallback 추가**

`workers/interview/src/index.ts`에서 `app.route("/", interview);` 다음 줄에 추가
(`app.onError` 정의 **이전**):

```ts
// API가 아닌 요청은 정적 SPA(web/dist)로 위임. run_worker_first=true이므로 워커가 먼저 실행됨.
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));
```

- [ ] **Step 4: 기존 워커 테스트 회귀 확인**

Run: `cd workers/interview && npm test`
Expected: typecheck 통과 + 기존 13파일 전부 PASS (ASSETS 추가로 인한 회귀 없음).
참고: 테스트 환경엔 실제 `web/dist` 자산이 없을 수 있으나, 기존 테스트는 `/api/*`만
호출하므로 catch-all에 도달하지 않는다. 만약 SELF fetch 기반 스모크가 catch-all을
건드려 실패하면, 해당 테스트는 `/api` 경로만 확인하도록 유지되었는지 점검.

- [ ] **Step 5: 로컬 통합 스모크 (수동)**

```bash
cd workers/interview/web && npm run build      # dist 생성
cd .. && npx wrangler dev                       # 8787
```
별도 터미널에서:
```bash
curl -s http://localhost:8787/health            # {"ok":true}
curl -s http://localhost:8787/ | head -c 200     # index.html (SPA) 반환 확인
```
Expected: `/health`는 JSON, `/`는 SPA HTML. (KV placeholder라 실제 면접 플로우는
프로비저닝 후 검증 — 이 스텝은 라우팅 분기만 확인.)

- [ ] **Step 6: 커밋**

subject `feat: 면접 워커에 SPA 정적 서빙 통합`

```bash
cd ~/chan99k-workspace/projects/chan99k-blog
printf '%s\n' 'feat: 면접 워커에 SPA 정적 서빙 통합' > /tmp/cm.txt
git add workers/interview/wrangler.toml workers/interview/src/types.ts workers/interview/src/index.ts
git commit -F /tmp/cm.txt && rm -f /tmp/cm.txt
```

---

## 완료 후 후속 (이 플랜 밖)

- ADR-011에 useChat 미채택 편차 각주 추가
- `interview.chan99k.dev` 커스텀 도메인 라우팅 + KV 프로비저닝 + 시크릿 배선(배포 준비 작업)
- 실제 면접 플로우 E2E 스모크(프로비저닝 완료 후)
