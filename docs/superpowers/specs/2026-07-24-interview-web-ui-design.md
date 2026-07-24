# 면접 프론트 UI 설계 — interview.chan99k.dev

- 날짜: 2026-07-24
- 위상: Phase 2 MVP (AI 모의면접)
- 관련 ADR: ADR-011(SSE), ADR-023(인증·쿠키), ADR-024(비용·rate limit)
- 선행 문서: `AI_INTERVIEW_SYSTEM.md`, `API_DESIGN.md`
- 대상 워커: `workers/interview/` (백엔드 MVP 완료 — 인증·세션·rate limit·예산·Claude SSE 스트리밍·컨텍스트 주입)

## 배경

면접 Worker(백엔드)는 인증(트라이얼 키 → 서명 쿠키), 세션 생성·소유권 검증,
rate limit, 예산 4계층, Claude SSE 스트리밍, 페르소나+발행글 컨텍스트 주입,
인젝션 방어까지 구현·테스트(13파일)되어 사실상 MVP 완성 상태다. 그러나 이를
사용할 **프론트 UI가 전무**하다 — 실사용의 유일한 블로커.

이 문서는 그 프론트 UI의 설계를 확정한다.

## 확정된 결정 (브레인스토밍 2026-07-24)

| 결정 | 선택 | 기각 대안 · 사유 |
|------|------|-----------------|
| UI 위치 | `interview.chan99k.dev` 분리 앱 | SSG 블로그 내 페이지 — backend.md/frontend.md "동적 기능 분리" 원칙과 충돌, Phase 3 독립 SaaS 경로 불연속 |
| SSE 소비 | 커스텀 파서 (워커 그대로) | useChat — 워커가 이미 커스텀 SSE로 통과·테스트됨. 재작업 대비 이득 없음 (MVP는 재연결·재개 불필요) |
| 기술 스택 | Vite + React SPA | Next.js 정적 export — 단일 클라이언트 페이지에 SSG 기계장치 과잉 |
| UI 스코프 | 최소 (워커 서피스와 일치) | phase 표시기·채점·페르소나 — 워커 미구현/미확정, YAGNI |

## 치명적 제약 — 동일 오리진 (쿠키)

워커의 `trial_token` 쿠키는 `SameSite=Strict; HttpOnly; Secure`로 발급된다.
UI와 API가 **다른 오리진**이면 크로스사이트 요청에 쿠키가 실리지 않아 인증이
전면 실패한다. 따라서 UI와 API는 **반드시 동일 오리진**이어야 한다.

해법: Vite SPA를 **기존 interview-worker가 정적 자산으로 서빙**한다.
`interview.chan99k.dev` 단일 오리진에서 `/api/*`는 기존 Hono 라우트가,
그 외 경로는 SPA를 반환한다.

```
                  interview.chan99k.dev  (단일 오리진)
                            |
         +------------------+-------------------+
         |        interview-worker (기존)         |
         |  +-----------------+  +-------------+ |
  GET /* |  | [assets] 정적    |  | /api/* 라우트 | |  POST /api/*
 --------+->| Vite SPA (dist) |  | (기존 Hono)  |<+----------
         |  +-----------------+  +-------------+ |
         +----------------------------------------+
```

- 동일 오리진 -> CORS 불필요 + `SameSite=Strict` 쿠키 그대로 동작
- 별도 오리진이면 쿠키 미전송으로 인증이 깨지므로 이 형태가 핵심

## 앱 구조

SPA 소스는 워커와 콜로케이트하여 배포 단위를 일치시킨다.

```
workers/interview/web/
├── index.html
├── vite.config.ts
├── package.json
├── src/
│   ├── main.tsx            # React 마운트
│   ├── App.tsx             # 화면 전환: KeyGate <-> Chat
│   ├── api/
│   │   ├── client.ts       # verify / createSession / sendMessage (fetch, credentials:'include')
│   │   └── sse.ts          # 커스텀 SSE 파서 ({type:text|finish|error} -> 콜백)
│   ├── screens/
│   │   ├── KeyGate.tsx     # 체험 키 입력 -> verify -> 성공 시 Chat 진입
│   │   └── Chat.tsx        # 세션 자동 생성 + 메시지 목록 + 입력창 + 스트리밍
│   ├── hooks/
│   │   └── useInterview.ts # 세션/메시지 상태 + 스트리밍 누적 로직
│   └── styles.css          # 블로그 @theme 토큰 일부 복사(브랜드 일관성)
```

각 단위의 책임:
- `api/client.ts`: 워커 3개 엔드포인트 호출만. UI 상태를 모른다.
- `api/sse.ts`: `ReadableStream` 바이트를 `data:` 라인으로 쪼개 JSON 파싱, 프레임
  타입별 콜백 호출. 순수 파싱 — React 의존 없음, 독립 테스트 가능.
- `useInterview.ts`: 세션 id·메시지 배열·스트리밍 중 여부 상태. `client`/`sse`를
  조합. 화면(`Chat.tsx`)은 이 훅만 소비.
- `KeyGate`/`Chat`: 표현 계층. 로직은 훅·api에 위임.

## 데이터 플로우

```
[KeyGate] 키 입력 --POST /api/trial/verify--> 200 + Set-Cookie(trial_token)
    | 실패(401 INVALID_KEY) -> 에러 메시지, 재입력
    v 성공
[Chat 진입] --POST /api/interview/sessions--> 201 {sessionId}
    |
    v 사용자 입력 전송
--POST /api/interview/sessions/:id/messages (body:{content})--> SSE 스트림
    |  data:{type:"text",text} xN  -> 어시스턴트 말풍선에 누적 렌더
    |  data:{type:"finish"}        -> 입력창 재활성화
    |  data:{type:"error"}         -> 에러 표시, 재시도 허용
```

- 세션 생성은 Chat 진입 시 1회 자동. `postSlugs`/`mode`는 워커가 현재 미사용이므로
  기본값(미전송)으로 생성.
- 사용자 답변 원문은 그대로 전송(워커가 `<answer>` 래핑·인젝션 방어 담당).

## SSE 커스텀 파서 계약

워커 프레임(참조: `workers/interview/src/lib/sse.ts`):

```
data: {"type":"text","text":"<조각>"}\n\n     # 0..N회
data: {"type":"finish","finishReason":"stop"}\n\n
data: {"type":"error","message":"<사유>"}\n\n   # 실패 시 finish 대신
```

`sse.ts` 파서는 `fetch` 응답 body의 `ReadableStream`을 받아:
1. 바이트 -> 텍스트 디코드, 버퍼에 누적
2. `\n\n` 경계로 이벤트 분리, `data: ` 접두 제거 후 JSON 파싱
3. `type`별 콜백: `onText(text)` / `onFinish()` / `onError(message)`
4. 스트림 종료(정상 close)까지 반복. 부분 버퍼는 다음 청크와 이어붙임.

## 에러 처리

| 상황 | 워커 응답 | UI 동작 |
|------|-----------|---------|
| 무효 키 | 401 INVALID_KEY | "유효하지 않은 키" 인라인, 재입력 허용 |
| 입력 토큰 초과 | 400 TOKEN_LIMIT | "입력이 너무 깁니다" 안내, 전송 차단 |
| rate limit | 429 | "잠시 후 다시 시도" 안내 |
| 세션 소유권 | 403 SESSION_FORBIDDEN | 세션 초기화 후 KeyGate 재진입 |
| 예산 상한 | (checkBudget 차단) | "현재 체험이 마감되었습니다" 안내 |
| 스트림 중 error/끊김 | data:{type:error} 또는 네트워크 | 해당 턴 실패 표시 + 재전송 버튼 (자동 재연결 없음) |

## 스코프 밖 (명시적 제외)

- phase 표시기 — 워커가 `phase:1` 고정 저장, 진행 로직 없음 (백엔드 선행 필요)
- 채점(finish/score) — API_DESIGN "미확정", 워커 미구현
- 페르소나 선택 — MVP 단일 페르소나
- 세션 재개·히스토리 영속·자동 재연결 — Phase 3

## 워커 변경 범위

"워커 그대로" 원칙의 유일한 예외는 **정적 서빙 추가**뿐이다. 검증된 API 로직
(인증·세션·rate limit·예산·SSE 스트리밍)은 미변경.

1. `wrangler.toml`에 `[assets]` 바인딩 추가 (`web/dist` 지시)
2. `src/index.ts`에 SPA fallback — `/api/*` 외 GET은 정적 자산/`index.html` 반환
   (Hono `app.route` 순서상 API 우선, 그 외 assets)

## 열린 이슈 (후속 기록)

- **ADR-011 편차**: useChat 대신 커스텀 파서 채택 -> ADR-011에 편차 각주 추가 필요
  (실시간 방식은 SSE 유지, SDK만 미채택)
- 배포 시 `interview.chan99k.dev` 커스텀 도메인 라우팅 + KV 프로비저닝 + 시크릿
  (ANTHROPIC_API_KEY, TOKEN_SIGNING_SECRET)은 별도 배포 준비 작업 (이 스펙 밖)

## 성공 기준

1. 체험 키 입력 -> 검증 -> 채팅 진입 -> 질문에 답변 -> 스트리밍 응답 수신까지
   동일 오리진에서 쿠키 인증으로 동작
2. `api/sse.ts` 파서가 워커 프레임 3종을 독립 단위 테스트로 통과
3. 에러 코드별 사용자 문구 매핑 동작 (401/429/403/400)
4. `output:export` 블로그 SSG를 오염시키지 않음 (완전 분리 앱)
