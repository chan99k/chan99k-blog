---
scope: personal
disclosure: internal
created: 260928
project: chan99k-blog
status: draft
scale: light
tags: [interview, drill, cloudflare-workers, spec]
jira_issue: C9K-81
linear_issue:
related:
  - "[[2026-09-23-drill-routine-spec]]"
  - "[[2026-09-26-drill-s2-ports-kv-spec-light]]"
---

# OpenDrill opens today's question once, settles yesterday and tolerates a failed notification

> Linear 대응: Sub-issue (commit ~ PR)
> 상위: [[2026-09-23-drill-routine-spec]] S3

## Scope

Add the `OpenDrill` use case and wire its three ports into both containers. No route, no `scheduled()`, no logging: S5 calls this use case and logs its result.

## Spec

| File | Change |
|---|---|
| `application/usecases/OpenDrill.ts` | new |
| `interfaces/http/container.ts` | `Container` gains `drills: DrillStore`, `selector: DrillSelector`, `notifier: Notifier`; `containerFor` wires `kvDrillStore(env.DRILLS)`, `cyclicDrillSelector()`, and `slackNotifier(url)` or an always-failing notifier when the secret is absent |
| `local/server.ts` | stand-ins that reject with "로컬 런타임은 오늘의 질문을 지원하지 않는다" (the local runtime does not run drills, parent spec Scope) |
| `test/open-drill.test.ts` | all AC below |

Signature

```ts
openDrill(
  deps: { drills: DrillStore; corpus: CorpusReader; selector: DrillSelector; notifier: Notifier; sessions: SessionStore },
  input: { keyId: string; now: Date },
): Promise<{ drill: Drill; created: boolean; notified: boolean }>
```

Order

1. `findDrill(keyId, drillDate(now))`. Found: return `{ drill, created: false, notified: false }`.
2. `publishedSlugs()`. Empty: throw `AppError("CORPUS_READ_ERROR", 500, ...)` and write nothing.
3. Settle yesterday (`drillDate(now - 24h)`; Asia/Seoul has no DST): `pending` becomes `missed`; `open` whose `sessionId` finds no session becomes `abandoned`; `closed`, `missed`, `abandoned` and an `open` with a live session stay as they are.
4. `findCursor` (null means `{ lastSlug: null }`), `pick`, `saveCursor({ lastSlug: slug })`.
5. `saveDrill` with `status: "pending"`, `id: uuidv7(now.getTime(), crypto.getRandomValues(new Uint8Array(10)))`, `sessionId`, `openedAt` and `closedAt` null.
6. `notify({ text: "오늘의 질문: {slug}\nhttps://blog.chan99k.dev/today?d={date}" })`. A throw is caught and yields `notified: false`; the drill stays `pending`.

Changes against the parent spec
- Step 2 moves before the settle step, so "zero posts writes nothing" (AC5, E9) holds. The parent Data Flow settled first.
- The Slack line shows the slug. `post.raw` holds the body without frontmatter, and the first lines of four real posts are a `## ` heading or prose, so a `# ` heading never exists (C6 checked 2026-09-28). A title needs the upload script to store frontmatter titles; that is a separate issue if ever wanted.
- The use case returns `notified` instead of logging. The application layer stays free of `console`; S5's cron entry and route log `date`, `postSlug`, `created` and `notified`.
- A missing `SLACK_DRILL_WEBHOOK_URL` does not stop the worker. The notifier throws "slack webhook not configured", which lands on the E2 path.

Known limit: cron and a manual `open` in the same instant can both see no drill and send two messages. KV has no compare-and-swap. Accepted for a single owner.

## Acceptance Criteria

- [ ] No drill today: saves a `pending` drill for today with the picked slug, cursor becomes that slug, notifier called once with the slug and `?d={date}`, returns `created: true, notified: true`. - vitest, Miniflare KV, recording notifier (AC1)
- [ ] Drill exists today: nothing written, notifier not called, returns `created: false`. - vitest (AC2)
- [ ] Yesterday `pending` becomes `missed`; `open` with no session becomes `abandoned`; `open` with a live session and `closed` stay unchanged. - vitest (AC3, E13)
- [ ] Notifier throws: drill saved `pending`, returns `created: true, notified: false`. - vitest (AC4)
- [ ] Zero published slugs: throws `CORPUS_READ_ERROR`; yesterday's `pending` drill, the cursor and today's key are untouched; notifier not called. - vitest (AC5, E9)
- [ ] `drill.id` has version nibble `7`. - vitest
- [ ] Worker `npm test`, `typecheck:local`, root eslint, root tests and root build pass. - commands
