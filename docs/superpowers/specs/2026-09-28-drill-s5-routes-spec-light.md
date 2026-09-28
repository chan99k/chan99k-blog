---
scope: personal
disclosure: internal
created: 260928
project: chan99k-blog
status: draft
scale: light
tags: [interview, drill, cloudflare-workers, spec]
jira_issue: C9K-83
linear_issue:
related:
  - "[[2026-09-23-drill-routine-spec]]"
  - "[[2026-09-28-drill-s4-record-stuck-spec-light]]"
---

# Owner drill routes stream a clean reply and the cron opens the day's question

> Linear 대응: Sub-issue (commit ~ PR)
> 상위: [[2026-09-23-drill-routine-spec]] S5

## Scope

Four owner-only routes under `/api/admin/drill`, the `EnterDrill` use case behind the GET route, tail stripping in the stream, an extended finish frame, and the `scheduled()` entry. No page (S6), no `wrangler.deploy.toml` cron or secret (S7).

## Spec

| File | Change |
|---|---|
| `domain/drill/VerdictTail.ts` | `safeVisibleEnd(full): number` |
| `application/usecases/EnterDrill.ts` | new |
| `interfaces/http/owner.ts` | `ownerOnly` middleware |
| `interfaces/http/sse.ts` | `streamResponse` accepts an optional `raw()` source for `onFinish` and merges the object `onFinish` returns into the finish frame |
| `interfaces/http/routes/drill.ts` | four routes; registered in `app.ts` |
| `src/index.ts` | default export becomes `{ fetch, scheduled }` |
| `test/drill-routes.test.ts`, `test/drill-cron.test.ts`, `test/drill-domain.test.ts` | AC below |

ownerOnly
- Runs after `authMiddleware`. `keys.find(key)`; missing or not `isOwner` gives 403 `ACCESS_FORBIDDEN`. Nothing reads `DRILLS` before it (AC13).

Routes (all `authMiddleware`, `ownerOnly`)
- `POST /api/admin/drill/open`: `openDrill(container, { keyId: key, now })`, logs `date`, `postSlug`, `created`, `notified`, returns `{ drill, created }`.
- `GET /api/admin/drill/export?month=YYYYMM`: registered before `/:date`. Not six digits gives 400 `VALIDATION_ERROR`. Calls `drills.listStuck(key, "YYYY-MM")` directly; the route is one port call, so no use case. `content-disposition: attachment; filename="drill-YYYYMM.json"`.
- `GET /api/admin/drill/:date`: not `YYYY-MM-DD` gives 400. `enterDrill`, returns `{ drill, messages }`.
- `POST /api/admin/drill/:date/turn`: adds `rateLimitMiddleware` like the interview route. `answerDrillTurn`, then the stripped stream.

EnterDrill(deps: { drills, sessions }, input: { keyId, date, now })
- No drill: 404 `DRILL_NOT_FOUND`.
- `pending`: `startSession` with no seed and `sessionId = crypto.randomUUID()`, save the drill `open` with `sessionId` and `openedAt`. Two GETs racing can open two sessions; the later save wins. Accepted.
- Returns `messages` from the live session with every assistant message passed through `parseVerdictTail(...).visible`; `[]` when the drill is not `open` or its session is gone.

Tail stripping
- `safeVisibleEnd(full)`: the index of `<self` when present, else `full.length` minus the longest suffix that is a proper prefix of `<self`. Holds back at most four characters, not 400.
- The route wraps the model stream: after each chunk it emits `full.slice(emitted, safeVisibleEnd(full))`; at the end it emits the rest of `parseVerdictTail(full).visible`. A malformed tail yields `visible = full`, so held text is released.
- `onFinish` gets the raw text with its tail. The finish frame becomes `{ type: "finish", finishReason: "stop", turn, selfReport, modelVerdict, done }`. The interview route passes no `raw` and returns nothing, so its frames are unchanged.

scheduled(controller, env, ctx)
- `keyId = "owner:" + env.OWNER_EMAIL.toLowerCase()`, `now = new Date(controller.scheduledTime)`, `ctx.waitUntil(openDrill(containerFor(env), ...))` with the result logged and a rejection logged. The webhook URL never reaches a log.

Changes against the parent spec
- AC12 read "the turn is refunded". The drill routes are owner-only and owners are not metered, so no receipt exists to refund. AC12 becomes: a failed model call returns 502, writes no `stuck:` key, and leaves the usage counter untouched. `rateLimitMiddleware` stays on the turn route as the cost-guard convention.
- The 400-character hold-back becomes a four-character prefix hold-back.
- `EnterDrill` is new; the parent spec left the GET logic in the route.
- `scheduled()` is tested directly with `createScheduledController` from `cloudflare:test`, which resolves the parent spec's [미검증] note.

## Acceptance Criteria

- [ ] `safeVisibleEnd` holds back `<`, `<s`, `<sel` at the end, cuts at `<self`, and returns the full length for plain text. - vitest table
- [ ] GET on a `pending` drill returns `open`, a `sessionId`, `messages: []`; a second GET returns the same `sessionId`. - vitest, SELF.fetch (AC7)
- [ ] Turn frames contain none of `<self`, `<verdict`, `<reason`, `<done`; the finish frame carries `turn`, `selfReport`, `modelVerdict`, `done`. - vitest, fetchMock (AC8)
- [ ] After turn 1 no `stuck:` key; after turn 2 exactly `stuck:{keyId}:{date}:02`. GET afterwards returns assistant messages without tags. - vitest (AC9)
- [ ] A reply with `<done/>` gives `done: true`; the next turn gives 409 `DRILL_NOT_OPEN`. - vitest (AC11)
- [ ] Model failure gives 502, no `stuck:` key, usage counter unchanged. - vitest (AC12 as amended)
- [ ] Reviewer cookie gives 403 and no cookie gives 401 on all four routes, with zero `DRILLS` reads. - vitest, spy (AC13)
- [ ] Export returns sorted records with the attachment header; an empty month returns `[]`; `month=2026-9` gives 400. - vitest (AC16, E14)
- [ ] Turn on an `open` drill whose session is gone gives 404 `SESSION_NOT_FOUND`. - vitest (E5)
- [ ] `scheduled()` creates today's drill and sends one notification; a second run sends none. - vitest, createScheduledController
- [ ] Interview suite unchanged; worker `npm test`, `typecheck:local`, root eslint, root tests and root build pass. - commands
