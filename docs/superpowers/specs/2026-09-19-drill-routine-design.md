---
scope: personal
disclosure: internal
created: 260919
project: chan99k-blog
status: draft
version: 1.2                     # 1.1 (2026-09-20): D1 scope, D2 no stuck button, D3 subject prefix, D4 uuidv7 id; 1.2 (2026-09-21): D5 no index key, D6 idempotent open, D7 abandoned is derived
supersedes:
superseded_by:
review_trigger: [second user onboards, more than one missed cron fire a month, sub-project 2 backend starts, Web Speech API fails on the phone I actually use]
tags: [interview, drill, cloudflare-workers, design-doc]
related:
  - "[[2026-09-17-interview-coach-platform-problem-definition]]"
---

# Drill routine

> Sub-project 1 of the interview coach platform. Make the interview worker call me every day instead of waiting for me to show up. Lightweight design doc; two-week scope; one author.

## Problem Statement

Right now the interview worker only runs when I show up. I follow an invite link, open a session, and sit through a four-phase interview. That means review happens "when I think of it," which in practice means it doesn't happen. I want to flip this: every day at a fixed time the worker pings me on Slack with a link, I open it, and I answer one question plus two or three follow-ups about a single post, out loud, in five to ten minutes. Whatever I get stuck on gets recorded. No new runtime; this all stays inside the existing worker.

Three new pieces are needed: a scheduler and notification that wake me up, a selector that picks today's post, and a record of where I got stuck. The first two are cheap to change later. The record is not. In sub-project 2 the Kotlin backend has to take over these records and aggregate them by concept, and if the shape is sloppy now, that migration means tearing it all up. So the part of this doc that deserves the most care is the shape and location of the stuck record.

> Core question: when the worker starts calling me instead of the other way around, which decisions get expensive to reverse, and how do we pin them down now?

## Status Quo

The interview worker (`workers/interview`) has been live since 2026-08-17 on `blog.chan99k.dev`, sharing one origin with the static blog (ADR-034). It is a Hono app in four layers (domain, application, infrastructure, interfaces) with the boundary enforced by ESLint (ADR-035).

How a session starts today: a visitor arrives with an invite link (reviewer) or through Cloudflare Access on `/admin` (owner). `StartSession` creates a session in KV, `AnswerTurn` runs one turn: it checks the token limit and the monthly budget, loads the session, builds the system prompt from the persona plus all published posts (ADR-026, full-context injection, no RAG yet), streams the model response over SSE, then saves the session and accrues cost. Model calls go through Cloudflare AI Gateway with payload logging off (ADR-038) and exit through a Durable Object pinned to Tokyo (ADR-042).

State lives entirely in Workers KV, four namespaces: `KEYS` (invite records), `SESSIONS` (conversation, TTL), `COUNTERS` (per-key turn usage, TTL), `CORPUS` (persona and published posts). Nothing is persisted beyond TTL. There is no database (ADR-027 defers it).

What does not exist yet:
- Nothing runs on a schedule. The worker has no Cron Trigger and no outbound notification of any kind.
- There is no notion of "today's post." The model gets every published post on every turn and chooses its own line of questioning.
- There is no record of the answerer's performance. When a session expires from KV, the conversation is gone. The model's judgment of an answer is never extracted; it only appears inside the streamed reply.
- Voice input does not exist. The UI is a text chat.

Cost and friction of staying here: zero infra cost, but zero repetition. One session per invite, started by a human, nothing to look back on afterward.

## Constraints

- **Time.** Two weeks to a running routine. If something has to slip, the microphone slips first; a typed drill that actually fires every day beats a spoken one that does not.
- **Team.** One person, plus an AI that will read this doc while implementing.
- **Runtime.** No new runtime. Everything lands in `workers/interview` under the existing four-layer rule (ADR-035). The Kotlin backend is sub-project 2 and does not exist yet.
- **Platform.** Cloudflare Workers Free plan. Cron Triggers are available on Free [사실, Cloudflare docs]. The exact number of triggers per worker and the subrequest budget inside a scheduled handler still need checking [미검증]. KV remains the only store; no DB (ADR-027).
- **Cost.** The global monthly model budget of 15,000 KRW (ADR-024) applies to drills too. Owner is exempt from per-key turn counters but not from the global cap. One drill a day at roughly 4 model turns must fit comfortably inside it.
- **Access.** Owner only for this sub-project. Cloudflare Access on `/admin` stays the owner gate (ADR-036). No new auth.
- **Notification.** Slack incoming webhook. The URL is a secret and goes in via `wrangler secret`, never in config or code [사실, backend.md secret rule]. Which channel is an open question (Q2).
- **Product principles.** Principle 3 applies from day one: stuck records are coach data and must be readable by the owner only. No drill data may be exposed on any public route. Principle 1: no writing AI anywhere in the drill flow.
- **Don't break.** `output: 'export'` stays. Assets-first serving stays; the drill page is a Next client component like the current interview UI, not a server route. Model calls keep the AI Gateway path and the payload-logging-off header (ADR-038) and the Tokyo egress relay (ADR-042).
- **Exit strategy.** ADR-028 asks that any decision raising Cloudflare lock-in be recorded as an ADR. Cron Triggers and KV are already-accepted lock-in; nothing new here unless we adopt Durable Objects for scheduling state.
- **Legal.** None for this sub-project. All data is the owner's own.

## Premises

1. **P1 - The worker is the runtime (accepted).** Everything in this sub-project ships inside `workers/interview`. If something turns out to need a long-running process, that is a signal to stop and reconsider, not to add a runtime quietly.
2. **P2 - Stuck records outlive the worker (accepted).** A stuck record is written once and never expires. It must be exportable as plain JSON so the Kotlin backend in sub-project 2 can ingest it without reading KV. Everything else in this doc (sessions, counters) may keep expiring.
3. **P3 - Rotation is enough for now (accepted).** Today's post is chosen by round-robin over published posts. Weakness-first scheduling is sub-project 2, because it needs concepts, and concepts need the graph. The selector just has to be replaceable.
4. **P4 - Browser speech recognition is good enough for Korean (conditional).** The Web Speech API on Chrome handles Korean well enough for drills [내 의견]. iOS Safari support is partial and needs a real check [미검증]. If it fails, typing is the fallback and the routine still runs; the mic is not on the critical path (see Constraints, Time).
5. **P5 - One call per day, no nagging (accepted).** One Slack message at a fixed time. No reminder, no streak pressure. A missed day is recorded as missed and the next day fires as usual.
6. **P6 - The drill reuses the interview pipeline (accepted).** A drill is a session with a different system prompt and a fixed post, not a new use case tree. `AnswerTurn`'s gates (token limit, budget, ownership) stay exactly as they are because they are the cost defense.
7. **P7 - The model's verdict is a second signal, not the truth (accepted).** The answerer's own declaration ("I don't know", said or typed as the answer) is the primary stuck signal. The model's verdict (sufficient / insufficient / wrong) is the secondary one. Both are extracted from the same structured tail of the reply, but they mean different things: the first is a transcription of what the answerer said, the second is a judgment. When they disagree, both are kept. Nothing in this doc treats the model verdict as authoritative. (D2 갱신 2026-09-20): there is no "I don't know" button; the declaration is part of the answer text, and the raw answer is stored so the primary signal can be re-derived without the model if needed.
8. **P8 - Free-plan Cron is reliable enough (conditional).** Cloudflare states Cron Triggers run on Free with no SLA. A missed fire means a missed drill, which is acceptable for one user [내 의견]. Revisit when a second user is on the platform.

## Approaches Considered

The axis is where and in what shape stuck records live. Scheduling and notification are the same in all three (Cron Trigger plus Slack webhook) and are cheap, so they are not compared here. On the scheduler itself see the note under Recommended Approach, Scheduling.

### Approach A: KV, no TTL, append-only JSON records
- Carrier: existing worker, one new KV namespace `DRILLS`, Cron Trigger, Slack webhook
- Effort: 25 to 35 h (M)
- Risk: Low
- Lock-in delta: none beyond what is already accepted

**Architecture:**
```
Cron (daily)  --> scheduled()  --> pick post (round-robin over CORPUS)
                                --> put DRILLS:drill:{date}  {status: pending, postSlug}
                                --> Slack webhook: link /drill?d={date}

Browser       --> GET /api/admin/drill/{date}        (owner via Access)
              --> POST /api/admin/drill/{date}/turn  = AnswerTurn with drill prompt
                                --> strip verdict tail, then
                                --> put DRILLS:stuck:{keyId}:{date}:{n}   never expires
                                    (month listing = prefix list on stuck:{keyId}:{yyyy-mm}, no index key)
```
Record shape (the expensive part):
```json
{ "schemaVersion": 1, "id": "019995a0-....", "keyId": "owner-...",
  "date": "2026-09-18", "postSlug": "spring-idempotency-design", "turn": 2,
  "question": "...", "answer": "...", "selfReport": "stuck",
  "modelVerdict": "insufficient", "modelReason": "...", "createdAt": "..." }
```
(D2, D3, D4 갱신 2026-09-20): the `/stuck` route and `ownerFlag` are gone, `keyId` sits in the KV key, and `id` is a UUIDv7. See Recording.

**Trade-offs:**
- Pro: nothing new to learn or operate; same store, same layer rules, same test style. Export is `wrangler kv key list` plus `get`, or one admin route that dumps a month.
- Pro: the record is a self-describing JSON document with a schema version, which is exactly what a later importer wants.
- Con: no queries. "All stuck records for post X" means listing by prefix and filtering in code. Fine at one record a day, useless at platform scale, which is why sub-project 2 exists.
- Con: KV writes are eventually consistent; the drill page must not read back a record it just wrote and expect it to be there.

**선택 이유:** cheapest path to a daily routine, and it keeps the only expensive decision (record shape) explicit and portable.

---

### Approach B: Cloudflare D1 for drill records
- Carrier: worker + D1 (SQLite) binding + Cron + Slack
- Effort: 35 to 45 h (M/L)
- Risk: Med
- Lock-in delta: new Cloudflare-specific store, needs an ADR under ADR-028

**Architecture:**
```
same Cron / Slack / drill routes as A, but
  drill, stuck_record tables in D1; SQL for "stuck by post", "stuck by month"
  export: wrangler d1 export --output drills.sql
```

**Trade-offs:**
- Pro: real queries from day one; the weakness-first selector in sub-project 2 could be prototyped here without a backend.
- Pro: schema migrations are explicit files, which is a better habit than JSON-in-KV.
- Con: it is a database, and ADR-027 deliberately deferred having one. It would also be a database that sub-project 2 throws away for MySQL, so the migration effort is spent twice.
- Con: D1 is Cloudflare-only. ADR-028 requires recording the lock-in and an exit path.

**거부 이유:** buys query power that nothing in sub-project 1 uses, at the cost of a store that has no future in the plan.

---

### Approach C: records pushed straight into the repo as JSON files
- Carrier: worker + GitHub Contents API (commit a file per record) + Cron + Slack
- Effort: 30 to 40 h (M)
- Risk: Med
- Lock-in delta: none on Cloudflare; adds a GitHub token secret to the worker

**Architecture:**
```
POST /api/admin/drill/{date}/stuck --> commit content/drills/2026/09/18-01.json to main
Kotlin backend later reads the directory from git, no KV involved
```

**Trade-offs:**
- Pro: records are versioned, reviewable, and already where the future backend can read them. Zero export step.
- Pro: fits the existing "MDX in git" authoring model.
- Con: a worker committing to `main` breaks the rule that deploys read the working tree and that `git push` is not a deploy; it also means a bot author on the blog history. Principle 3 gets awkward: coach data would sit in a repo that is public-adjacent.
- Con: GitHub API rate limits and token scope are a new failure mode inside a drill.

**거부 이유:** the privacy boundary of principle 3 is wrong for a git repo, and the write path couples a drill to GitHub availability.

## Recommended Approach: A (KV records, Cron Trigger, drill as a session variant)

### Subdomains

These are functional areas, not architectural layers. The table at the end maps each one onto the worker's actual layers (ADR-035).

#### Scheduling
Purpose: wake up once a day and produce a drill for today.
Tech: Cloudflare Cron Trigger calling the worker's `scheduled()` handler. The handler does nothing itself; it calls the `OpenDrill` use case. The same use case is reachable from an owner-only admin route so the schedule source can be swapped (Cloud Scheduler, manual) without touching logic.
```
scheduled(event, env, ctx) -> openDrill(container(env), { now })
POST /api/admin/drill/open -> same use case, owner via Access   (manual fallback)
```
`OpenDrill` is idempotent per date. It first reads `drill:{keyId}:{date}`; if the record exists it returns it and does nothing else, so a manual open after a cron fire, or a double fire, never rewrites the record or sends Slack twice. Only when the date is new does it pick a slug, write the drill, and notify. In the same pass it settles yesterday: a `drill:{keyId}:{yesterday}` still in `pending` is rewritten as `missed`, and one still in `open` whose session is gone is rewritten as `abandoned`. That is the only place those two terminal states are written; nothing watches TTL expiry. (D6, D7 갱신 2026-09-21)
On the scheduler choice: Cron Trigger is already a managed scheduler (Cloudflare runs it, we run no process). GCP Cloud Scheduler would swap one vendor's scheduler for another and add a public endpoint that needs its own auth, in exchange for retries and an execution log. Both call the same use case, so switching later is a day's work. Start with Cron; revisit on the miss threshold in Q1.
Constraint: a Free-plan miss is accepted (P8).

#### Selection
Purpose: choose today's post.
Tech: `DrillSelector` port with one implementation, `RoundRobinSelector`, reading published slugs from `CORPUS` and the last chosen slug from `DRILLS:cursor`. Sub-project 2 replaces the implementation with a weakness-first one; the port stays.
```ts
interface DrillSelector { pick(published: string[], now: Date): Promise<string> }
```

#### Notification
Purpose: tell me there is a drill.
Tech: `Notifier` port, `SlackWebhookNotifier` adapter. One message: post title, link `/drill?d=YYYY-MM-DD`. No retry inside the drill; if Slack fails the drill still exists and the admin page lists it.

#### Drill session
Purpose: run the five-to-ten-minute conversation.
Tech: reuses `StartSession` and `AnswerTurn` unchanged. What differs is the prompt builder: `buildDrillPrompt(persona, post)` injects one post instead of all, and instructs the model to ask one question, then two or three follow-ups, then stop. The model's reply ends with a structured tail that the worker strips before streaming to the browser:
```
<self turn="2">stuck</self>              did the answerer say they don't know? stuck | answered
<verdict turn="2">insufficient</verdict>
<reason>...</reason>
```
The tail is the extraction contract (P7). It is the second thing worth pinning: change the tag names later and every stored record's provenance changes. The alternative, a second model call per turn just to judge, doubles cost for the same information and was rejected.
(D2 갱신 2026-09-20): `<self>` was added when the "I don't know" button was dropped. The answerer just says "모르겠다" as the answer; the model transcribes that fact into `<self>`, and the turn still goes to the model so a reason is recorded (Q4). Every turn, including a declared-stuck one, costs one model call; at one drill a day that is a few won.
(D1 갱신 2026-09-20): extending a drill into the full four-phase session (PRD FR-2 "원하면") is out of the two-week scope (Q3). The drill ends after the last follow-up; no "continue" button.
Constraint: `AnswerTurn`'s gate order (token limit, budget, session ownership) is untouched.

#### Recording
Purpose: keep what I got stuck on, forever.
Tech: new KV namespace `DRILLS`, no TTL on records. Written once per turn by the `RecordStuck` use case when the stream ends and the tail has been parsed.
```
DRILLS:drill:{keyId}:{date}          { schemaVersion, id, keyId, date, postSlug, status, sessionId, openedAt, closedAt }
DRILLS:stuck:{keyId}:{date}:{turn}   { schemaVersion, id, keyId, date, postSlug, turn, question, answer,
                                       selfReport: "stuck"|"answered"|null,
                                       modelVerdict: "sufficient"|"insufficient"|"wrong"|null,
                                       modelReason, createdAt }
DRILLS:cursor:{keyId}                { lastSlug }
```
There is no month index key. An earlier draft kept `index:{keyId}:{yyyymm}` as an array of stuck keys, appended on every turn. On KV that is a read-modify-write with no atomic append, and freshly written keys can be invisible for up to a minute (backend.md), so two turns a minute apart could drop an entry. The date in the key is `YYYY-MM-DD`, so a prefix list on `stuck:{keyId}:{yyyy-mm}` gives the same month view with no second write and no lost update. Export uses that list. (D5 갱신 2026-09-21)
`keyId` is the subject axis the worker already has: the `KeyRecord` key that owns the session (today only the owner's). It goes into the KV key, not just the value, because KV can only list by prefix. Without it, "every stuck record of this person" is impossible to enumerate once there is more than one person, and these records never expire, so a later rename means rewriting all of them. ADR-043 found the same gap on session keys and deferred it because sessions expire; stuck records do not, so the deferral argument does not apply here. (D3 갱신 2026-09-20)

`id` is a UUIDv7 (`uuid` package, `v7()`), minted when the record is written. It is not the KV key; the natural key above stays for prefix listing. It exists so the record has a stable identity when it is imported into MySQL in sub-project 2: time-ordered, so it indexes well as a primary key, and globally unique across users. Existing `sessionId` keeps its current format; only new records get UUIDv7. (D4 갱신 2026-09-20)

`answer` stores the typed text or the speech transcript; audio is never stored. Owner reads back through `GET /api/admin/drill/export?month=` which returns the month as a JSON array. That route is the migration path for sub-project 2 and exists from version one.
Constraint: principle 3. Every `DRILLS` read sits behind the owner Access check; no route under `/api/interview/*` (reviewer-reachable) touches this namespace.

#### Input
Purpose: answer out loud.
Tech: Next client component on `/drill`, Web Speech API for dictation into the same textarea the typed path uses. The worker never sees audio; it receives text like any other turn. Feature-detected; absent or denied means the textarea alone.

#### Subdomain to layer

| Subdomain | domain/ | application/ | infrastructure/ | interfaces/ |
|-----------|---------|--------------|-----------------|-------------|
| Scheduling | - | `OpenDrill` | - | `scheduled()`, `POST /api/admin/drill/open` |
| Selection | `DrillCursor` | `DrillSelector` port | `RoundRobinSelector` (KV) | - |
| Notification | - | `Notifier` port | `SlackWebhookNotifier` | - |
| Drill session | `DrillPrompt`, `VerdictTail` | reuse `StartSession`, `AnswerTurn` | reuse Claude adapter | `/api/admin/drill/{date}`, `/turn` |
| Recording | `StuckRecord`, `Drill` | `RecordStuck` | `KvDrillStore`, `uuid.v7` | `/api/admin/drill/export` |
| Input | - | - | - | Next `/drill` client component |

New code follows the existing rule: use case first, route last, adapters chosen only in `src/index.ts` and `local/server.ts`.

### Architecture
```
   Cloudflare Cron ---> scheduled() ---> OpenDrill
                                           |  get drill:{keyId}:{date}; exists -> return, no Slack (D6)
                                           |  settle yesterday: pending -> missed, open w/o session -> abandoned (D7)
                                           |  RoundRobinSelector (CORPUS, DRILLS:cursor:{keyId})
                                           |  put DRILLS:drill:{keyId}:{date}
                                           +-> SlackWebhookNotifier ---> Slack: link /drill?d=

   Browser /drill (owner, Access) ---> GET  /api/admin/drill/{date}
          mic -> Web Speech -> text  ---> POST /api/admin/drill/{date}/turn ---> AnswerTurn
          ("모르겠다" is just an answer)         buildDrillPrompt(persona, one post)
                                                AI Gateway ---> EgressRelay(Tokyo) ---> Claude
                                                strip <self><verdict> tail ---> RecordStuck
                                                                                     |
                                                        DRILLS (KV, no TTL) <--------+
                                                           +-> GET /api/admin/drill/export?month=
```

### 기술 결정 요약

| 관점 | 결정 |
|------|------|
| Scheduler | Cloudflare Cron Trigger; logic in `OpenDrill` use case, also callable from an admin route |
| Selection | `DrillSelector` port, round-robin implementation, replaced in sub-project 2 |
| Notification | `Notifier` port, Slack incoming webhook, URL as `wrangler secret` |
| Session | existing `StartSession` / `AnswerTurn`, new `buildDrillPrompt` with one post |
| Signal extraction | structured `<self>` + `<verdict>` tail in model reply, stripped before streaming; no stuck button (D2) |
| Record store | KV namespace `DRILLS`, no TTL, `schemaVersion` on every record, monthly export route from day one |
| Month listing | prefix list on `stuck:{keyId}:{yyyy-mm}`; no index key, no read-modify-write (D5) |
| Open idempotency | `OpenDrill` reads `drill:{keyId}:{date}` first; existing record means no rewrite and no second Slack (D6) |
| Terminal states | `missed` and `abandoned` are written by the next day's `OpenDrill`, not by any TTL watcher (D7) |
| Record identity | KV key carries the subject: `stuck:{keyId}:{date}:{turn}` (D3); record value carries `id` as UUIDv7 (D4) |
| Scope | drill only; no extension into the four-phase session in this sub-project (D1) |
| Privacy | `DRILLS` only behind owner Access; never under `/api/interview/*` |
| Voice | browser Web Speech API, text only reaches the worker, typed fallback |

## Glossary

| Term | Definition |
|------|-----------|
| drill | One daily unit: one post, one question, two or three follow-ups, five to ten minutes. Implemented as a session with a drill prompt. |
| session | The existing interview conversation object in KV with a TTL. A drill is a session; not every session is a drill. |
| stuck record | The permanent record of one drill turn: question, answer, self report, model verdict. Never expires. The only data sub-project 2 imports. |
| self report | Whether the answerer declared not knowing, in words, as part of the answer: `stuck`, `answered`, or `null` (tail missing). Primary signal. Transcribed by the model, re-derivable from `answer`. |
| model verdict | The model's judgment per turn: `sufficient`, `insufficient`, `wrong`. Secondary signal, extracted from the verdict tail. |
| verdict tail | The structured `<self>` / `<verdict>` / `<reason>` block at the end of a model reply, stripped before streaming to the browser. |
| keyId | The `KeyRecord` key that owns the session; the subject axis. Prefixes every `DRILLS` key. |
| cursor | The last post slug the round-robin selector chose, per keyId. |
| export | The owner-only monthly JSON dump of stuck records; the migration path to the Kotlin backend. |

## Dependencies

| Dependency | Used for | If it fails | Fallback |
|-----------|----------|-------------|----------|
| Cloudflare Cron Trigger | daily wake-up | no drill opened that day | owner opens one manually via admin route; more than one miss a month triggers Q1 |
| Slack incoming webhook | notification | drill exists but I am not told | admin page lists today's drill; no retry |
| Cloudflare AI Gateway + Anthropic | model turns | drill cannot proceed | none; the turn is refunded per ADR-041, retry from the browser |
| EgressRelay DO (Tokyo) | model egress location | same as above | none, by design (ADR-042) |
| Workers KV | all state incl. `DRILLS` | drill cannot open or record | none; KV is the accepted single store |
| Web Speech API (browser) | dictation | mic button absent or errors | typed input, always present |
| Cloudflare Access | owner gate on `/admin` | cannot reach drill page | none; no alternative auth by design (ADR-036) |

## Security, Privacy, Legal

- **Security.** All drill routes live under `/api/admin/*` behind Cloudflare Access; the reviewer-reachable `/api/interview/*` tree never reads or writes `DRILLS`. The Slack webhook URL is a Workers secret. The Slack message carries only a post title and a date link, never drill content, since the channel is outside the Access boundary. The `scheduled()` handler and the manual admin route share one use case so there is no second, weaker entry.
- **Privacy.** Stored: question, answer text (typed or transcribed), self report, model verdict and reason, timestamps. Not stored: audio, browser metadata. Retention: forever, by design (P2); deletion is a manual KV delete or the export-then-purge path when records move to the Kotlin backend. Model requests keep `cf-aig-collect-log-payload: false` (ADR-038) so answer text does not land in AI Gateway logs. This is principle 3 in storage form: coach data has exactly one reader, the owner.
- **Legal.** None. All data is the owner's own; no third party's input enters the drill path. This section becomes mandatory in sub-project 3 when other users' answers are stored.

## Logging & Monitoring

- **Logs.** `scheduled()` logs date, chosen slug, and notifier result. Turn routes log session id, turn number, verdict value, and token counts. Never logged: answer text, question text, model reason, Slack webhook URL. The existing worker log rule (no reviewer body) extends to the owner's own body.
- **Monitoring.** No new stack. Cron fires are visible in the Cloudflare dashboard's scheduled-events log; a missed day is detected by hand, by the absence of `DRILLS:drill:{date}`, until the miss count justifies more (Q1). Budget exhaustion surfaces as `BUDGET_EXCEEDED` on the drill page, same as the interview.

## Stakeholders & Concerns

| Stakeholder | Concern | Answered in |
|------------|---------|-------------|
| Owner (me) | Will this actually fire every day and fit the budget? | Constraints, Dependencies, Premises P5 P8 |
| Owner, at sub-project 2 | What do I migrate and what do I throw away? | Glossary (stuck record, export), Recording subdomain, Premises P2 P3 |
| Implementing AI | Which existing code is reused untouched and where do new pieces go? | Subdomain to layer table, Premises P6 |
| Future collaborator | Why KV and not a database, why a verdict tail and not a second call? | Approaches Considered, Recommended Approach |
| Future users' trust (indirect) | Is coach data really private? | Security, Privacy, Legal |

## Views

### Information View
```
 KEYS (existing)                     DRILLS (new, no TTL)
 +-----------------+                 +------------------------------+
 | KeyRecord (key) |---keyId-------->| drill {keyId}:{date}         |
 +-----------------+                 |   id (uuidv7), postSlug      |
 CORPUS (existing, TTL-less)         |   status, openedAt, closedAt |
 +-----------------+                 +-----------+------------------+
 | published posts |---slug----------^           | 1..n
 +-----------------+                             v
 SESSIONS (existing, TTL)              +------------------------------+
 +-----------------+                   | stuck {keyId}:{date}:{turn}  |
 | session         |<---sessionId------|   id (uuidv7)                |
 |  messages[]     |                   |   question, answer           |
 +-----------------+                   |   selfReport, modelVerdict   |
                                       |   modelReason                |
                                       +------------------------------+
                                     cursor {keyId} -> lastSlug
                                     (month view = prefix list stuck {keyId}:{yyyy-mm}, D5)
```
The session is the working copy and expires; the stuck record is the durable copy and is what leaves. `sessionId` on the drill is a pointer, never a dependency: a stuck record must be readable after its session is gone. `keyId` is the one foreign reference that must survive: it is how sub-project 3 will partition records per user. (D3, D4 갱신 2026-09-20)
Correspondence: `stuck` here is the element type of the Interface View's export array.

### Interface View
Three outbound contracts, listed by reversal cost.
1. **Export** `GET /api/admin/drill/export?month=YYYYMM` returns `StuckRecord[]` with `schemaVersion`, built from a prefix list on `stuck:{keyId}:{yyyy-mm}` (D5). Additive changes only; a breaking change bumps `schemaVersion` and the exporter must still emit old records unchanged.
2. **Verdict tail**: the model reply ends with `<self turn="n">stuck|answered</self><verdict turn="n">sufficient|insufficient|wrong</verdict><reason>...</reason>`. Absent or malformed tail yields `selfReport: null, modelVerdict: null`, never a failed turn. (D2 갱신 2026-09-20)
3. **Admin routes** `GET /drill/{date}`, `POST /drill/{date}/turn` (SSE, same envelope as interview), `POST /drill/open`, `GET /drill/export`. All under `/api/admin`, owner only. (D2 갱신 2026-09-20: `/stuck` removed)
Correspondence: `POST /drill/{date}/turn` writes the `stuck` entity of the Information View once, at stream end.

### Interaction View
```
Cron        Worker              KV          Slack       Browser        Claude
 |--fire----->|                  |            |            |              |
 |            |--pick slug------>|            |            |              |
 |            |--put drill------>|            |            |              |
 |            |--notify----------------------->|            |              |
 |            |                  |            |--link----->|              |
 |            |<--GET drill/{date}------------------------|              |
 |            |<--POST turn (text)-------------------------|              |
 |            |--prompt(one post)------------------------------------->|
 |            |<--stream + verdict tail--------------------------------|
 |            |--strip tail, stream tokens----------------->|              |
 |            |--put stuck (self, verdict)->|           |              |
```
Correspondence: one `put stuck` per turn; the State View's `open -> closed` transition happens on the last follow-up. (D2 갱신 2026-09-20: the second write from a stuck button is gone)

### State View
| Current | Event | Next | Side effect |
|---------|-------|------|-------------|
| (none) | cron fires / manual open | `pending` | drill written, Slack sent |
| `pending` | owner opens page | `open` | session created with drill prompt |
| `pending` | next day's `OpenDrill` runs | `missed` | yesterday's record rewritten; new day's drill written; missed is terminal |
| `open` | last follow-up answered | `closed` | closedAt set |
| `open` | next day's `OpenDrill` finds the session gone | `abandoned` | yesterday's record rewritten; stuck records so far are kept |
| any | `OpenDrill` runs again the same day | unchanged | no write, no Slack (D6) |
Correspondence: `status` is the field on `drill` in the Information View. `missed` and `abandoned` are written only by the next `OpenDrill` pass; between the event and that pass the stored value is stale and readers treat `open` plus a missing session as abandoned (D7 갱신 2026-09-21).

## Quality Attribute Scenarios

| Attribute | Stimulus | Environment | Response | Measure |
|-----------|----------|-------------|----------|---------|
| Availability | Cron does not fire on a given day | Free plan, no SLA | no drill is created, nothing else breaks | next day's drill opens normally; `DRILLS:drill:{date}` absent for the missed day |
| Cost | 31 drills in a month at 4 turns each | global budget 15,000 KRW | total drill spend stays under a third of the cap | AI Gateway cost meta per month |
| Modifiability | selector swapped to weakness-first in sub-project 2 | `DrillSelector` port | no change outside the adapter and its test | diff touches only `infrastructure/drill/` and the container |
| Data durability | session TTL expires mid-drill | two stuck records written | records remain readable via export | `wrangler kv key get` after TTL |
| Robustness | model reply has no verdict tail or a malformed one | normal turn | stream completes, `selfReport: null, modelVerdict: null`, turn not refunded | unit test on the tail parser |
| Modifiability | a second user's records must be listed separately | `keyId` in every `DRILLS` key | prefix list on `stuck:{keyId}:` returns only that user's records, no rewrite | unit test on `KvDrillStore` with two keyIds |
| Robustness | cron fires and the owner hits `/drill/open` the same day | drill already `pending` or `open` | second call returns the existing drill; no rewrite, one Slack message | unit test on `OpenDrill` with an in-memory store and a counting notifier |
| Data durability | two stuck records written a minute apart | KV eventual consistency | both appear in the month export | unit test on export using prefix list; no index key to lose |

## Traceability

| Requirement (PRD) | Decision / view here | Verified by |
|-------------------|---------------------|-------------|
| FR-1 daily Slack notification with link | Scheduling + Notification subdomains; State View `(none) -> pending` | QAS Availability; Spec acceptance: message arrives with `/drill?d=` link |
| FR-2 drill mode: one post, 1 + 2~3 questions, 5~10 min | Drill session subdomain, `buildDrillPrompt`; P6 | Spec acceptance: prompt contains exactly one post; model stops after follow-ups (prompt test) |
| FR-3 spoken or typed answer | Input subdomain; P4 | Manual check on Chrome and iOS Safari; typed path covered by existing turn tests |
| FR-4 stuck record: self report + model verdict, both kept | Recording subdomain; Information View `stuck`; Interface View verdict tail; P7 | QAS Data durability, Robustness; unit tests on tail parser (`<self>` and `<verdict>` independently) and `RecordStuck` |
| FR-5 rotation now, weakness-first later | Selection subdomain, `DrillSelector` port; P3 | QAS Modifiability; unit test on `RoundRobinSelector` cursor |
| Principle 3 (coach data private) | Security section; routes under `/api/admin` only | Route test: `/api/interview/*` cannot reach `DRILLS`; ESLint import boundary |

## Open Questions

### 결정 필요
| # | Question | Proposed | Affects | Decide by |
|---|----------|----------|---------|-----------|
| Q1 | At how many missed cron fires a month do we move to Cloud Scheduler? | more than one | Scheduling only | after the first month of operation |
| Q2 | ~~Reuse the `#hermes` webhook or mint a dedicated `#drill` one?~~ Decided 2026-09-28: reuse `#hermes` for now. One message a day mixes little, and the value is piped from the existing Keychain item (`chan99k-slack-#hermes-webhook`) into `wrangler secret put`, so no interactive prompt and no paste. Moving to a dedicated channel later is a secret swap, no code change | done | a secret value | done |
| Q3 | ~~Is "extend to full four-phase session" (FR-2) in the two-week scope?~~ Decided 2026-09-20: no. Keep scope small; drill only (D1) | done | Drill session | done |
| Q4 | ~~When the owner flags stuck before answering, still send the turn for a verdict?~~ Decided 2026-09-20: yes, and there is no flag button. Saying "모르겠다" is the answer; the model transcribes it into `<self>` (D2) | done | Recording, cost | done |
| Q9 | Subject prefix in `DRILLS` keys. Raised by ADR-043 D on 2026-09-20. Decided the same day: add `keyId` now, because stuck records never expire and a later rename rewrites all of them (D3) | done | Recording | done |
| Q10 | UUIDv7 as record `id`. Decided 2026-09-20: yes, value field only, KV key stays natural (D4). `sessionId` format unchanged | done | Recording | done |
| Q11 | Month index key on KV. Found in the 2026-09-21 system-design audit: read-modify-write on KV can lose entries. Decided the same day: drop it, prefix list on `stuck:{keyId}:{yyyy-mm}` (D5) | done | Recording | done |
| Q12 | Same-day double `OpenDrill` (cron + manual). Decided 2026-09-21: read-before-write, existing record short-circuits (D6) | done | Scheduling | done |
| Q13 | Who writes `abandoned` when no process watches session TTL? Decided 2026-09-21: the next day's `OpenDrill` settles yesterday; readers derive it in between (D7) | done | Scheduling, Recording | done |

### 확인 필요
| # | Question | How |
|---|----------|-----|
| Q5 | ~~Free-plan Cron Trigger limits~~ Resolved 2026-09-28 from developers.cloudflare.com/workers/platform/limits: 5 Cron Triggers per **account** on Workers Free (250 on Paid), 15 min duration per cron invocation. The docs do not say whether a cron invocation counts toward the 100,000/day request limit; one run a day is negligible either way. The cron lives in the Terraform template (`infra/terraform/templates/wrangler.deploy.toml.tftpl`), not in a hand-edited `wrangler.deploy.toml` | done |
| Q6 | ~~KV Free-plan write limit~~ Resolved 2026-09-28 from developers.cloudflare.com/workers/platform/pricing: 1,000 keys written/day, 1,000 list requests/day, reset at 00:00 UTC, per account. One drill writes about 20 keys (drill, cursor, yesterday settle, 5 session saves, 4 stuck records, closing, budget accrual), well inside the limit. Also 1 write/second to the same key; no drill path writes one key twice within a second | done |
| Q7 | Web Speech API on iOS Safari for Korean: does `webkitSpeechRecognition` exist and return interim results? | test on a real phone |
| Q8 | ~~Can `scheduled()` call the existing container factory without a `Request`?~~ Resolved 2026-09-19: `containerFor(env)` takes only `Env` [사실, `interfaces/http/container.ts`]. No refactor. The only entry change is `src/index.ts`, which now exports `createApp(...)` as default and must become `{ fetch: app.fetch, scheduled }`. | done |
| C6 | ~~Slack 알림 제목 소스: `post.raw`에 `# ` heading이 있어서 글 제목을 쓸 수 있는가?~~ Resolved 2026-09-28 (spec `2026-09-23-drill-routine-spec.md` 관련 자료, Challenge C6): `post.raw`는 `# ` heading으로 시작하지 않는다. 그래서 Slack 알림 텍스트는 글 제목이 아니라 slug를 쓴다 (`OpenDrill.ts` 주석 "제목 대신 slug를 쓴다. post.raw에는 # 제목이 없다(C6)"). 제목을 쓰려면 `scripts/upload-corpus.mjs`가 `posts-meta:{slug}`에 `{ title }`을 따로 써야 하는데, 예정돼 있지 않다 | done |

## 생략한 절

| Section | Reason | Revisit |
|---------|--------|---------|
| Demand Evidence | PRD 2.1 already carries the evidence; single user, no external data yet | second user onboards |
| Service Level Objectives | single user, no SLA on the platform; the two numbers that matter (budget cap, cron misses) live in Constraints and Open Questions | second user onboards |
| 확장 계획 | PRD roadmap covers phases; what changes in sub-project 2 is already stated in P2, P3 and the Selection/Recording subdomains | sub-project 2 design starts |

## 관련 자료

- 2026-09-21: v1.2 changes came from re-reading v1.1 through the engineering plugin's `system-design` framework (Anthropic, knowledge-work-plugins). Three findings, all in error handling: D5, D6, D7.

- PRD: `docs/superpowers/specs/2026-09-17-interview-coach-platform-problem-definition.md`
- ADRs: 023 (auth), 024 (budget), 026 (context injection), 028 (exit strategy), 034 (single origin), 035 (layers), 036 (access model), 038 (AI Gateway), 041 (turn refund), 042 (egress relay), 043 (multi-user extension points; D3 here answers its point D for stuck records. Drafted 2026-09-20, check ADR.md for its commit status)
- Rules: `.claude/rules/backend.md`, `.claude/rules/backend-testing.md`
- Code: `workers/interview/src/application/usecases/AnswerTurn.ts`, `application/ports.ts`, `interfaces/http/container.ts`, `wrangler.deploy.toml`
- Vault: `raw/digests/AI 시대 설계 문서 논쟁 마이클 린치 코딩하는기술사.md` (why the optional sections exist)
