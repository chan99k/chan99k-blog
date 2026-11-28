---
scope: personal
disclosure: internal
created: 260923
project: chan99k-blog
status: implemented
scale: full
tags: [interview, drill, cloudflare-workers, spec]
jira_issue: C9K-78
linear_issue:
related:
  - "[[2026-09-19-drill-routine-design]]"
  - "[[2026-09-17-interview-coach-platform-problem-definition]]"
---

# Drill routine fires once a day and leaves a permanent stuck record

> Linear 대응: Issue (1 PR per sub-issue, 8 sub-issues)

## Scope

This spec covers everything needed for the drill routine to fire once a day and leave a permanent stuck record, inside `workers/interview` and the Next `/today` page. In: the `scheduled()` entry and `OpenDrill` use case with per-date idempotency; `DrillSelector` and `Notifier` ports with their KV and Slack adapters; `buildDrillPrompt` and the `<self>`/`<verdict>` tail parser; the `DRILLS` KV namespace with `drill`, `stuck` and `cursor` keys; `RecordStuck`; four owner-only routes under `/api/admin/drill`; and the `/today` client page with Web Speech dictation and typed fallback. Out: extending a drill into the four-phase session (D1), weakness-first selection (sub-project 2), any reviewer-reachable route touching `DRILLS`, audio storage, retries on Slack failure, running a drill on the local runtime (`npm run local`, recorded as 지금은 필요 없음), and the Kotlin import side of the export contract. The `wrangler.deploy.toml` edits (new namespace id, cron expression, webhook secret) are listed as manual steps, not code.

## Context

- 상위 설계: [[2026-09-19-drill-routine-design]] v1.2. Decisions implemented: P2, P6, P7, D1, D2, D3, D4, D5, D6, D7.
- 선행 조건: none in code. Before first deploy: `DRILLS` KV namespace created and its id placed in `wrangler.deploy.toml`; Slack webhook for the drill channel (Q2) stored with `wrangler secret put SLACK_DRILL_WEBHOOK_URL`; cron expression under `[triggers]`. Q5 and Q6 are checked against Cloudflare docs before the `wrangler.toml` edit and the answer recorded in the design doc 확인 필요 table.
- 용어 (2026-09-23 결정): the screen, Slack and URL say 오늘의 질문 and `/today`; "드릴" never reaches the user or the model. Code, KV, routes under `/api/admin/drill` and this spec keep the name Drill. Mapping recorded in `.claude/rules/domain-language.yaml`.
- Facts from code [사실, read 2026-09-21]:
  - `CorpusReader.publishedPosts()` returns bodies, not slugs. The port gains `publishedSlugs()` and `post(slug)`.
  - Owner key is `owner:{email lowercased}`, minted by `AuthenticateOwner`. `scheduled()` derives `keyId` from `env.OWNER_EMAIL` the same way.
  - `src/index.ts` default-exports `createApp(...)`. It becomes `{ fetch: app.fetch, scheduled }` and keeps the `EgressRelay` re-export.
  - `AnswerTurn` builds the system prompt inside the use case. It takes an optional `promptFor` override instead of being copied.
  - Sessions expire after 3600 s. A drill left open longer than that becomes `abandoned` (D7).
  - `INTERVIEW_ERROR_CODES` is a closed list. Adding `DRILL_NOT_FOUND` and `DRILL_NOT_OPEN` forces the frontend error map to be updated, by design.
  - `scripts/upload-corpus.mjs` stores velite `post.raw` under `posts:{slug}`. [미검증] whether `raw` starts with a heading line. See C6 in 관련 자료.
- 제약: ADR-035 layer rule via ESLint; `AnswerTurn` gate order untouched (content -> TOKEN_LIMIT -> BUDGET_EXCEEDED -> session -> ownership); no `/api/interview/*` route reads `DRILLS`; `cf-aig-collect-log-payload: false` on every model call; Korean commit messages; vitest with in-memory adapters, Claude and Slack mocked.

## Domain Model

All types live in `src/domain/drill/` and import nothing from hono or Cloudflare.

```ts
// Drill.ts
export type DrillStatus = "pending" | "open" | "closed" | "missed" | "abandoned";
export interface Drill {
  schemaVersion: 1;
  id: string;            // UUIDv7, value field only; KV key is the natural key
  keyId: string;         // "owner:{email}"
  date: string;          // YYYY-MM-DD in Asia/Seoul, see drillDate
  postSlug: string;
  status: DrillStatus;
  sessionId: string | null;
  openedAt: string | null;   // ISO 8601
  closedAt: string | null;
}
export function drillDate(now: Date): string;
// Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(now) -> "YYYY-MM-DD"
// Used by scheduled() and by the manual open route. The only place a date is computed.

// StuckRecord.ts
export type SelfReport = "stuck" | "answered";
export type ModelVerdict = "sufficient" | "insufficient" | "wrong";
export interface StuckRecord {
  schemaVersion: 1;
  id: string;            // UUIDv7
  keyId: string;
  date: string;
  postSlug: string;
  turn: number;          // 1-based, server computed
  question: string;      // assistant text of the previous turn, tail stripped
  answer: string;        // user content of this turn
  selfReport: SelfReport | null;
  modelVerdict: ModelVerdict | null;
  modelReason: string | null;
  createdAt: string;
}

// VerdictTail.ts
export interface ParsedReply {
  visible: string;       // reply with the tail removed
  turn: number | null;   // parsed from the tail, informational only
  selfReport: SelfReport | null;
  modelVerdict: ModelVerdict | null;
  modelReason: string | null;
  done: boolean;
}
export function parseVerdictTail(full: string): ParsedReply;
// Tail grammar, must sit at the end of the reply, whitespace and newlines tolerated between tags:
//   <self turn="n">stuck|answered</self><verdict turn="n">sufficient|insufficient|wrong</verdict><reason>...</reason>[<done/>]
// Missing tags or an unknown enum value -> visible = full, every field null, done = false. A tail anywhere in the text is removed (2026-09-28).
// Never throws. The turn attribute is parsed but never used for the KV key; the server value session.turnCount + 1 wins.

// DrillPrompt.ts
export function buildDrillPrompt(persona: string, post: string): string;
// persona + the single post body + DRILL_INSTRUCTIONS (a constant in this file, not in CORPUS) + INJECTION_DEFENSE from domain/interview/Prompt.ts

// DrillCursor.ts
export interface DrillCursor { lastSlug: string | null }
export function nextSlug(published: string[], cursor: DrillCursor): string | null;
// published is sorted ascending. Returns the slug after lastSlug, wrapping to the first.
// Returns the first slug when lastSlug is null or not in the list. Returns null for an empty list
// (the domain returns verdicts, never throws); OpenDrill maps null to CORPUS_READ_ERROR.

// Id.ts
export function uuidv7(ms: number, random: Uint8Array): string;
// RFC 9562 layout from a caller-supplied clock and 10 random bytes, so the domain stays pure.
// Callers in S3/S4 pass Date.now() and crypto.getRandomValues(new Uint8Array(10)).
```

`Message { role: "user" | "assistant"; content: string }` is reused from `src/domain/interview/Session.ts`.

KV layout in the `DRILLS` namespace, no TTL on any key:

| Key | Value | Notes |
|---|---|---|
| `drill:{keyId}:{date}` | `Drill` JSON | one per owner per day |
| `stuck:{keyId}:{date}:{turn}` | `StuckRecord` JSON | turn zero-padded to 2 digits, e.g. `02` |
| `cursor:{keyId}` | `DrillCursor` JSON | advanced by `OpenDrill` only |

Month listing is `list({ prefix: "stuck:{keyId}:{yyyy-mm}" })`. There is no index key (D5).

Port additions in `src/application/ports.ts`:

```ts
interface CorpusReader {
  // existing members unchanged
  publishedSlugs(): Promise<string[]>;   // list("posts:"), strip prefix, sort ascending
  post(slug: string): Promise<string | null>;
}
interface DrillStore {
  findDrill(keyId: string, date: string): Promise<Drill | null>;
  saveDrill(drill: Drill): Promise<void>;
  saveStuck(record: StuckRecord): Promise<void>;
  listStuck(keyId: string, yearMonth: string): Promise<StuckRecord[]>;  // yearMonth "YYYY-MM"
  findCursor(keyId: string): Promise<DrillCursor | null>;
  saveCursor(keyId: string, cursor: DrillCursor): Promise<void>;
}
interface DrillSelector {
  pick(published: string[], cursor: DrillCursor): Promise<string | null>;   // null only for an empty list
}
interface Notifier {
  notify(message: { text: string }): Promise<void>;   // throws on non-2xx
}
```

`src/domain/ErrorCode.ts` gains `"DRILL_NOT_FOUND"` and `"DRILL_NOT_OPEN"`. `INJECTION_DEFENSE` in `domain/interview/Prompt.ts` becomes exported so `buildDrillPrompt` can reuse it.

## API Contract

All routes sit under `/api/admin/drill`, behind `authMiddleware` and an owner-role check. A reviewer cookie gets 403 `ACCESS_FORBIDDEN` before any `DRILLS` read.

```
POST /api/admin/drill/open
Request:  {}
Response: { drill: Drill, created: boolean }
Status:   200 / 401 / 403 / 500 CORPUS_READ_ERROR
Effect:   when created: cursor advanced, drill saved as pending, yesterday settled, Slack sent.
          Slack failure is logged; status stays pending; response is still 200 with created: true.

GET /api/admin/drill/{date}
Response: { drill: Drill, messages: Message[] }   // history if open and session exists, else []
Status:   200 / 400 VALIDATION_ERROR (date not YYYY-MM-DD) / 401 / 403 / 404 DRILL_NOT_FOUND
Effect:   pending -> open. StartSession with an empty seed; sessionId and openedAt set. Idempotent afterwards.

POST /api/admin/drill/{date}/turn
Request:  { content: string }
Response: SSE, same frames as /api/interview: {type:"text"} (visible text only, tail stripped),
          {type:"finish", finishReason:"stop", turn, selfReport, modelVerdict, done}, {type:"error"}
Status:   200 / 400 VALIDATION_ERROR, TOKEN_LIMIT / 401 / 403 / 404 DRILL_NOT_FOUND, SESSION_NOT_FOUND
          / 409 DRILL_NOT_OPEN / 503 BUDGET_EXCEEDED / 502 CLAUDE_API_ERROR
Effect:   gate order unchanged. At stream end: session saved, budget accrued, StuckRecord written once
          (turn >= 2), drill -> closed when done. A failed model call refunds the turn and writes no record.

GET /api/admin/drill/export?month=YYYYMM
Response: StuckRecord[] sorted by (date, turn); [] for an empty month
Status:   200 / 400 VALIDATION_ERROR (month not 6 digits) / 401 / 403
Headers:  content-disposition: attachment; filename="drill-{YYYYMM}.json"
```

Cron entry in `src/index.ts`:

```ts
async function scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
  const keyId = "owner:" + env.OWNER_EMAIL.toLowerCase();
  ctx.waitUntil(openDrill(containerFor(env), { keyId, now: new Date(event.scheduledTime) }));
}
// logs date, postSlug, created and the notifier result; never the webhook URL
```

Slack body: `{ "text": "오늘의 질문: {title}\nhttps://blog.chan99k.dev/today?d={date}" }`. `{title}` is the slug: `post.raw` has no `# ` heading (C6 checked 2026-09-28).

## Data Flow

```
cron 07:00 KST                         OpenDrill                      DRILLS / CORPUS / Slack
   |                                       |                                   |
   |-- scheduled(event) ------------------>|                                   |
   |                                       |-- findDrill(keyId, today) ------->|  null
   |                                       |-- publishedSlugs() -------------->|  [a, b, c]  (empty -> CORPUS_READ_ERROR, nothing written)
   |                                       |-- settle yesterday: pending->missed, open w/o session->abandoned
   |                                       |-- findCursor / pick / saveCursor->|  lastSlug = b
   |                                       |-- saveDrill(pending, postSlug=b)->|
   |                                       |-- notify({text}) ---------------->|  200 (or logged failure)
   |                                       |                                   |
   | (second call the same day: findDrill returns the drill -> return {created:false}, no Slack)

browser /today?d=today                 routes                          use cases
   |                                       |                                   |
   |-- GET /api/admin/drill/{date} ------->|-- findDrill ---------------------->|
   |                                       |-- pending? StartSession(empty seed), saveDrill(open, sessionId)
   |<-- { drill: open, messages: [] } -----|                                   |
   |                                       |                                   |
   |-- POST .../turn { content: "시작" } -->|  (page sends this automatically when messages is empty)
   |                                       |-- answerTurn(promptFor = buildDrillPrompt(persona, post))
   |<== text frames (tail stripped) =======|                                   |
   |<== finish { turn:1, nulls, done:false }                                   |
   |                                       |-- onFinish: save session, accrue budget, parseVerdictTail
   |                                       |             turn 1 -> no record
   |                                       |                                   |
   |-- POST .../turn { content: answer } ->|  turn 2..5                        |
   |<== text frames =======================|                                   |
   |<== finish { turn:n, selfReport, modelVerdict, done }                      |
   |                                       |-- onFinish: RecordStuck -> saveStuck(stuck:{keyId}:{date}:{nn})
   |                                       |             done or n >= 5 -> saveDrill(closed, closedAt)
```

Rules:
- `turn = session.turnCount + 1`, computed on the server before the model call.
- The first reply (turn 1) carries no tail and writes no record. `RecordStuck` skips turn 1.
- From turn 2 every reply writes exactly one record, with nulls when the tail is missing.
- `<done/>` is the stop marker. `RecordStuck` also closes the drill when `turn >= 5`.
- The session stores the assistant reply with its tail, so the model sees its own format. The GET route strips it from `messages`.
- Tail stripping happens in a route-layer stream wrapper that holds back only a trailing proper prefix of `<self` (at most four characters) and cuts at `<self` (`safeVisibleEnd`, S5).

## Edge Cases

| # | Situation | Expected behaviour | Enforced in |
|---|---|---|---|
| E1 | Cron fires and owner calls `open` on the same date | Second call returns the existing drill with `created: false`; exactly one Slack message per date (D6) | `OpenDrill` read-before-write |
| E2 | Slack webhook returns non-2xx or throws | Drill stays `pending`, error logged with date and status code, no retry, `open` still returns 200 with `created: true` | `OpenDrill` wraps `Notifier.notify` |
| E3 | Yesterday's drill is still `pending` when today's `OpenDrill` runs | Yesterday becomes `missed` before today's record is written (D7) | `OpenDrill` settle step |
| E4 | Yesterday's drill is `open` and its session has expired (TTL 3600 s) | Yesterday becomes `abandoned`; stuck records already written stay untouched | `OpenDrill` settle step |
| E5 | `turn` POST on an `open` drill whose session no longer exists | 404 `SESSION_NOT_FOUND`, drill status unchanged; the page shows "내일 다시" and hides the input | `AnswerTurn` session gate, `/today` page |
| E6 | Model reply at turn >= 2 has no tail or a malformed tail | StuckRecord written with `selfReport`, `modelVerdict`, `modelReason` all null; turn is not refunded | `parseVerdictTail` never throws, `RecordStuck` |
| E7 | Model never emits `<done/>` | `RecordStuck` closes the drill when `turn >= 5`; finish frame carries `done: true` | `RecordStuck` hard cap |
| E8 | KV put for the StuckRecord fails after the stream completed | Error frame sent, session already saved; resending the same content rewrites the same `stuck:{keyId}:{date}:{turn}` key. Accepted: last write wins | `turn` route `onFinish` |
| E9 | Zero published posts in `CORPUS` | `open` returns 500 `CORPUS_READ_ERROR`; no drill, no cursor change, no Slack | `OpenDrill` before selection |
| E10 | `cursor.lastSlug` is no longer in the published list | Selection restarts from the first slug of the sorted list | `nextSlug` |
| E11 | Web Speech API absent or microphone permission denied | Mic button hidden, textarea only; no error banner | `/today` page feature detection |
| E12 | Reviewer cookie hits any `/api/admin/drill/*` route | 403 `ACCESS_FORBIDDEN` before any `DRILLS` read | owner-role middleware |
| E13 | Owner answers across midnight (Asia/Seoul) | `date` on the drill and its records stays the opening date; the next `OpenDrill` leaves the drill alone while its session exists | `Drill.date` fixed at open, settle step checks session |
| E14 | `export` for a month with no records | 200 with `[]` and the attachment header | `export` route |

생략 대장: running a drill on the local runtime (`npm run local`, CLI model) is 지금은 필요 없음. Revisit if API cost becomes a reason to skip days.

## Acceptance Criteria

Scheduling
- [ ] AC1. Given no drill for today, `OpenDrill` saves a `pending` drill for today, advances the cursor by one, and calls `Notifier.notify` exactly once. (usecase, in-memory)
- [ ] AC2. Given a drill already exists for today, `OpenDrill` writes nothing, does not call `notify`, and returns `created: false`. (usecase)
- [ ] AC3. Given yesterday's drill is `pending`, today's `OpenDrill` marks it `missed`. Given `open` with no live session, `abandoned`. Given `closed`, unchanged. (usecase)
- [ ] AC4. Given `Notifier.notify` throws, `OpenDrill` still returns the saved drill with `created: true`. (usecase)
- [ ] AC5. Given zero published slugs, `OpenDrill` throws `CORPUS_READ_ERROR` and writes nothing. (usecase)
- [ ] AC6. `nextSlug` returns the slug after `lastSlug`, wraps at the end, and returns the first slug when `lastSlug` is null or absent. (domain, pure)

Drill session
- [ ] AC7. `GET /api/admin/drill/{date}` on a `pending` drill returns 200 with status `open`, a non-null `sessionId`, and empty `messages`. A second GET returns the same `sessionId`. (route, vitest-pool-workers)
- [ ] AC8. `POST .../turn` streams text frames containing none of `<self`, `<verdict`, `<reason`, `<done`, and ends with a finish frame carrying `turn`, `selfReport`, `modelVerdict`, `done`. (route, mocked model)
- [ ] AC9. After a turn-1 reply no `stuck:` key exists. After a turn-2 reply with a well-formed tail exactly one `stuck:{keyId}:{date}:02` key exists and its fields match the tail. (route + store)
- [ ] AC10. After a turn-2 reply with no tail, the record exists with `selfReport`, `modelVerdict`, `modelReason` all null. (usecase)
- [ ] AC11. When the reply contains `<done/>`, or when `turn` reaches 5, the drill becomes `closed` and the finish frame has `done: true`. A further `turn` POST returns 409 `DRILL_NOT_OPEN`. (route)
- [ ] AC12. When the model call fails, the route returns 502, no `stuck:` key is written, and the usage counter is untouched. Owners are not metered, so there is no turn to refund. (route)

Access
- [ ] AC13. Every `/api/admin/drill/*` route returns 403 for a reviewer cookie and 401 with no cookie, and the drill store receives zero reads in those cases. (route, spy on store)

Parsing
- [ ] AC14. `parseVerdictTail` handles a well-formed tail, extra whitespace and newlines, missing `<reason>`, an unknown enum value, and a tail in the middle of the text (removed, the text before and after joined; changed 2026-09-28 after the model put the tail mid-reply in the first live run), and never throws. (domain, table test)
- [ ] AC15. `buildDrillPrompt` output contains the persona, the single post body, the drill instructions, and `INJECTION_DEFENSE`, and none of the other posts. (domain)

Export and UI
- [ ] AC16. `GET .../export?month=202609` returns records sorted by `(date, turn)` with the attachment header; an empty month returns `[]`; `month=2026-9` returns 400. (route)
- [ ] AC17. `speechRecognitionCtor(win)` returns null when `SpeechRecognition` and `webkitSpeechRecognition` are both undefined, and `/today` renders the mic only when it returns a constructor. (frontend vitest in node, mocked window; no DOM library)
- [ ] AC18. Owner completes one full drill on production and a record appears in that month's export. (manual, first deploy)

## Sub-issue Breakdown

| # | Sub-issue | Layer | Depends on | 완료 조건 | Covers |
|---|---|---|---|---|---|
| S1 | Drill domain types and pure functions | domain | none | `Drill`, `drillDate`, `StuckRecord`, `DrillCursor`, `parseVerdictTail`, `nextSlug`, `buildDrillPrompt`, `uuidv7` under `src/domain/drill/`; `DRILL_NOT_FOUND` and `DRILL_NOT_OPEN` added to `ErrorCode.ts` and to the blog's `MESSAGES` map (its `Record<InterviewErrorCode, string>` type breaks the build otherwise); ESLint layer rule passes. Detail: [[2026-09-23-drill-s1-domain-spec-light]] | AC6, AC14, AC15 |
| S2 | Ports and KV adapters | application, infrastructure | S1 | `DrillStore`, `DrillSelector`, `Notifier` in `ports.ts`; `CorpusReader` gains `publishedSlugs` and `post`; `KvDrillStore`, `KvCorpusReader` extension, `SlackNotifier`, `CyclicDrillSelector` (tests use Miniflare KV, no in-memory doubles; container wiring moves to S3); `DRILLS` binding in `wrangler.toml` and `wrangler.test.toml` | enables S3+ |
| S3 | `OpenDrill` use case with settle step | application | S2 | Idempotent open, cursor advance, yesterday settle, notifier failure tolerated and returned as `notified`; container wires `drills`, `selector`, `notifier`. Detail: [[2026-09-28-drill-s3-open-drill-spec-light]] | AC1–AC5 |
| S4 | `RecordStuck` and `AnswerTurn` `promptFor` override | application | S2 | `AnswerTurn` accepts optional `promptFor` and returns `turn` and `question`; interview callers unchanged and the existing interview suite passes untouched; `RecordStuck` writes one record per turn >= 2 and closes on `<done/>` or turn 5; `AnswerDrillTurn` joins drill lookup, `answerTurn` and `RecordStuck`. Detail: [[2026-09-28-drill-s4-record-stuck-spec-light]] | AC10, AC11 (usecase half), AC12 |
| S5 | Owner drill routes, tail stripping, `scheduled()` | interfaces/http | S3, S4 | Four routes under `/api/admin/drill`, owner-role check, SSE wrapper around `AnswerDrillTurn` that strips the tail and emits the extended finish frame, GET strips the tail from stored assistant messages, `EnterDrill` use case for the GET route, `scheduled()` export in `src/index.ts`. Detail: [[2026-09-28-drill-s5-routes-spec-light]] | AC7–AC9, AC11–AC13, AC16 |
| S6 | `/today` page | frontend | S5 | Next client page: open by date, auto-send `"시작"` when messages is empty, message list, textarea, Web Speech dictation with feature detection, "내일 다시" state (the error map entries land in S1), an open button when today's date is 404. Detail: [[2026-09-28-drill-s6-today-page-spec-light]] | AC17 |
| S7 | Deploy and first live drill | ops | S6 | `DRILLS` namespace, its binding and the cron added to the Terraform template that generates `wrangler.deploy.toml` (the template also gains the EGRESS Durable Object and migration that were only in the hand-edited live file), `terraform apply`, `SLACK_DRILL_WEBHOOK_URL` set, Q5/Q6 answered from Cloudflare docs, one real drill completed and exported | AC18 |
| S8 | Ubiquitous language sync | docs | S1–S6 | Terms that changed during implementation reflected in `.claude/rules/domain-language.yaml`; design doc 확인 필요 table updated; `prd.yaml` marks the drill routine implemented | none |

Notes
- S2 is the only issue touching both `wrangler.toml` files and the ports file, so it is the one other sessions could conflict with. Land it right after S1.
- S4 touches `AnswerTurn`, which the interview path uses. Its regression test is the existing suite, not a new file.
- S7 is manual. The local runtime is not a verification path (ADR-039).

## 관련 자료

- Design Doc: [[2026-09-19-drill-routine-design]] v1.2
- PRD: [[2026-09-17-interview-coach-platform-problem-definition]]
- ADRs: 035 (layers), 036 (access), 038 (AI Gateway header), 039 (local runtime is not a verification path), 041 (turn refund), 043 (subject prefix)
- Rules: `.claude/rules/backend.md`, `backend-testing.md`, `frontend.md`, `domain-language.yaml`
- Code: `workers/interview/src/application/ports.ts`, `usecases/AnswerTurn.ts`, `interfaces/http/routes/admin.ts`, `sse.ts`, `src/index.ts`, `scripts/upload-corpus.mjs`
- Manual steps before first deploy: `DRILLS` namespace id and `[triggers] crons` in `wrangler.deploy.toml`, `wrangler secret put SLACK_DRILL_WEBHOOK_URL`
- Challenge (2026-09-23) fixed six gaps inline: C1 `Message` reuse, C2 opener sent by the page, C3 `DRILL_NOT_OPEN`, C4 server turn wins over the tail attribute, C5 `drillDate`, C6 Slack title source. C6 checked 2026-09-28: `post.raw` never starts with a `# ` heading, so Slack shows the slug. A title would need the upload script to write `posts-meta:{slug}` with `{ title }`; not scheduled.
- Testing `scheduled()` directly: the installed vitest-pool-workers exports `createScheduledController` and `createExecutionContext` (checked 2026-09-28), so S5 tests it directly.
