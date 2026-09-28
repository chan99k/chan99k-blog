---
scope: personal
disclosure: internal
created: 260928
project: chan99k-blog
status: draft
scale: light
tags: [interview, drill, nextjs, spec]
jira_issue: C9K-84
linear_issue:
related:
  - "[[2026-09-23-drill-routine-spec]]"
  - "[[2026-09-28-drill-s5-routes-spec-light]]"
---

# The /today page runs one day's question with typing or dictation

> Linear 대응: Sub-issue (commit ~ PR)
> 상위: [[2026-09-23-drill-routine-spec]] S6

## Scope

The Next `/today` page, its API client, a working microphone in `Composer` behind an opt-in prop, and the finish frame reaching the page. No worker change. No new dependency.

## Spec

| File | Change |
|---|---|
| `src/app/today/page.tsx` | Server Component: metadata with `robots: { index: false, follow: false }`, `<Suspense>` around the client screen |
| `src/components/today/TodayQuestion.tsx` | Client screen |
| `src/components/today/useTodayQuestion.ts` | State flow |
| `src/components/interview/Composer.tsx` | optional `dictation` prop; absent keeps today's "준비 중" placeholder |
| `src/lib/speech.ts` | `speechRecognitionCtor(win)` and a small dictation wrapper |
| `src/lib/drillApi.ts` | `enterDrill(date)`, `openDrill()`, `sendDrillTurn(date, content, options)` |
| `src/lib/interviewApi.ts` | the retry loop moves into `withUpstreamRetry`; `sendMessage` behaves as before |
| `src/lib/sse.ts` | `onFinish(frame)` receives the parsed finish frame; existing callers ignore it |
| `src/lib/speech.test.ts`, `src/lib/drillApi.test.ts`, `src/lib/sse.test.ts` | AC below |

Flow
- The date is `?d=YYYY-MM-DD` read with `useSearchParams` (Next 16 requires the `<Suspense>` boundary under static export), else `drillDate(new Date())` from `@interview-domain/drill/Drill`.
- `enterDrill(date)`:
  - 401: notice "owner 로그인이 필요합니다" with a link to `/admin`.
  - 403: `messageFor` text.
  - 404 on today's date: a button that calls `openDrill()` then enters again (E2: the cron may have failed). 404 on another date: `DRILL_NOT_FOUND` text.
  - `open`: show messages; when empty, send `"시작"` automatically. A leading user message `"시작"` is never rendered.
  - `closed`, `missed`, `abandoned`: the "내일 다시" state.
- Each turn uses `sendDrillTurn`. The finish frame's `done: true`, a 409 `DRILL_NOT_OPEN`, or a 404 `SESSION_NOT_FOUND` (E5) switches to "내일 다시" and hides the input.
- `sendDrillTurn` shares the upstream retry with `sendMessage`. Owners are not metered, so retries spend no turns.

Dictation
- `speechRecognitionCtor(win)` returns `win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null`.
- `ko-KR`, `interimResults: false`, `continuous: true`. Final transcripts are appended to the textarea so the owner can edit before sending.
- An `error` event of `not-allowed` or `service-not-allowed` hides the mic for the rest of the page with no banner (E11). Other errors stop listening.

Changes against the parent spec
- AC17 tested the rendered page with a mocked window. The blog's vitest runs in node without a DOM library, and adding React Testing Library is deferred by `frontend-testing.md`. The feature detection becomes a pure function tested in node; the component renders the mic only when it returns a constructor.
- The open button on a 404 for today is new. The parent spec's `DRILL_NOT_FOUND` text points at the notification link, which does not exist on a day the cron failed.

## Acceptance Criteria

- [ ] `speechRecognitionCtor` returns null when both are undefined, the webkit constructor when only it exists, and the standard one when both exist. - vitest node (AC17 as amended)
- [ ] `enterDrill`, `openDrill` and `sendDrillTurn` call `/api/admin/drill/{date}`, `/api/admin/drill/open` and `/api/admin/drill/{date}/turn` with credentials, and turn a JSON error body into `ApiError(code, status)`. - vitest, mocked fetch
- [ ] `sendDrillTurn` retries `CLAUDE_API_ERROR` and does not retry `DRILL_NOT_OPEN`. - vitest, mocked fetch
- [ ] `parseSseStream` passes `{ turn, selfReport, modelVerdict, done }` from the finish frame to `onFinish`. - vitest
- [ ] Interview tests pass unchanged; `npx eslint .`, `npm test`, `npm run build` with the draft-leak check, and worker `npm test` pass. `out/today.html` exists and carries `noindex`. - commands
