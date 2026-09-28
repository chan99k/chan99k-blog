---
scope: personal
disclosure: internal
created: 260928
project: chan99k-blog
status: draft
scale: light
tags: [interview, drill, cloudflare-workers, spec]
jira_issue: C9K-82
linear_issue:
related:
  - "[[2026-09-23-drill-routine-spec]]"
  - "[[2026-09-28-drill-s3-open-drill-spec-light]]"
---

# A drill turn runs through AnswerTurn and leaves one stuck record per answer

> Linear 대응: Sub-issue (commit ~ PR)
> 상위: [[2026-09-23-drill-routine-spec]] S4

## Scope

Let `AnswerTurn` take a drill prompt, add `RecordStuck`, and add `AnswerDrillTurn`, the use case that joins them. No route, no SSE change, no tail stripping in the stream: S5 wraps `AnswerDrillTurn` in the route and strips the tail.

## Spec

| File | Change |
|---|---|
| `application/usecases/AnswerTurn.ts` | input gains `promptFor?: () => Promise<string>`; result gains `turn: number` and `question: string \| null` |
| `application/usecases/RecordStuck.ts` | new |
| `application/usecases/AnswerDrillTurn.ts` | new |
| `test/drill-turn.test.ts` | all AC below |

AnswerTurn
- `promptFor` is called where the default prompt is built today, after the session and ownership gates. Absent, the prompt is `buildSystemPrompt(persona, publishedPosts)` as before. Gate order unchanged.
- `turn` is `session.turnCount + 1`. `question` is the content of the last message before the new answer when it is an assistant message, else null.
- The interview route and its tests do not change.

RecordStuck(deps: { drills }, input: { drill, turn, question, answer, reply, now })
- Returns `{ selfReport, modelVerdict, done }`.
- Turn 1 is the page's "시작": no record, `done: false`, nulls.
- Turn 2 and later: `parseVerdictTail(reply)`; one `StuckRecord` with `id` from `uuidv7`, `question` = `parseVerdictTail(question).visible` (the stored reply still has its tail), `answer`, the three parsed fields (null when the tail is missing, E6), `createdAt = now`.
- `done = parsed.done || turn >= 5`. When done, save the drill `closed` with `closedAt = now` (E7).

AnswerDrillTurn(deps, input: { keyId, date, content, now })
1. `findDrill(keyId, date)`: null gives 404 `DRILL_NOT_FOUND`; status other than `open` gives 409 `DRILL_NOT_OPEN`. These KV reads come before the content gate and cost nothing.
2. `answerTurn` with `sessionId = drill.sessionId` and `promptFor` = `buildDrillPrompt(persona, post(drill.postSlug))`. A missing post gives 500 `CORPUS_READ_ERROR`.
3. Returns `{ stream, onComplete(full) }`. `onComplete` runs the `AnswerTurn` completion first (session save, budget accrue), then `recordStuck`, and returns `{ turn, selfReport, modelVerdict, done }` for S5's finish frame. A failing `saveStuck` rejects after the session was saved (E8).

Changes against the parent spec
- `AnswerDrillTurn` is new. The parent spec composed these steps in the S5 route; `backend.md` keeps branching out of routes.
- `AnswerTurn` exposes `turn` and `question` instead of letting the drill side read the session a second time.
- The session keeps the tail in the stored assistant message so the model sees its own format. S5's GET route strips it from `messages` before returning them.
- The refund half of AC12 is middleware behaviour and stays in S5. S4 proves no record is written when the model call fails.

## Acceptance Criteria

- [ ] Turn 1 reply writes no `stuck:` key and returns nulls with `done: false`. - vitest, Miniflare KV, fake model
- [ ] Turn 2 reply with a well-formed tail writes `stuck:{keyId}:{date}:02` whose fields match the tail and whose `question` is the turn-1 reply without its tail. - vitest (AC9 store half)
- [ ] Turn 2 reply with no tail writes the record with `selfReport`, `modelVerdict`, `modelReason` null. - vitest (AC10)
- [ ] `<done/>` closes the drill with `closedAt`; so does turn 5 without `<done/>`; a further turn gives 409 `DRILL_NOT_OPEN`. - vitest (AC11 use case half)
- [ ] Model call failure writes no `stuck:` key. - vitest (AC12 use case half)
- [ ] Missing drill gives 404 `DRILL_NOT_FOUND`; missing post gives 500 `CORPUS_READ_ERROR`. - vitest
- [ ] The existing interview suite passes unchanged; worker `npm test`, `typecheck:local`, root eslint, root tests and root build pass. - commands
