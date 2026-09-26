---
scope: personal
disclosure: internal
created: 260926
project: chan99k-blog
status: draft
scale: light
tags: [interview, drill, cloudflare-workers, spec]
jira_issue: C9K-80
linear_issue:
related:
  - "[[2026-09-23-drill-routine-spec]]"
---

# Drill ports and their KV and Slack adapters exist and are tested

> Linear 대응: Sub-issue (commit ~ PR)
> 상위: [[2026-09-23-drill-routine-spec]] S2

## Scope

Add the drill ports, their production adapters, the `DRILLS` binding and the `CorpusReader` extension. No use case, route or container wiring: S3 wires the container, because `local/server.ts` assembles its own `Container` and would need stand-ins for fields nobody uses yet.

## Spec

| File | Change |
|---|---|
| `application/ports.ts` | `DrillStore`, `DrillSelector`, `Notifier`; `CorpusReader` gains `publishedSlugs()` and `post(slug)` |
| `infrastructure/kv/KvDrillStore.ts` | new |
| `infrastructure/kv/KvCorpusReader.ts` | two methods |
| `infrastructure/slack/SlackNotifier.ts` | new |
| `infrastructure/drill/CyclicDrillSelector.ts` | new, wraps `nextSlug` |
| `local/adapters.ts` | `fileCorpusReader` gains the two methods, reading `slug` and `raw` from `.velite/posts.json` |
| `types.ts` | `DRILLS: KVNamespace`, `SLACK_DRILL_WEBHOOK_URL?: string` |
| `wrangler.toml`, `wrangler.test.toml` | `DRILLS` binding with a placeholder id; no cron yet (S5) |
| `test/drill-adapters.test.ts` | all AC below |

Changes against the parent spec
- `DrillSelector.pick` returns `Promise<string | null>` to match `nextSlug`. `OpenDrill` already rejects an empty list before calling it.
- No in-memory test doubles. The existing suite tests adapters and use cases against Miniflare KV, which is isolated per test; S3 follows that.

KvDrillStore
- Keys: `drill:{keyId}:{date}`, `stuck:{keyId}:{date}:{turn padded to 2}`, `cursor:{keyId}`. JSON values, never `expirationTtl` (P2).
- `listStuck(keyId, "YYYY-MM")` lists the prefix `stuck:{keyId}:{YYYY-MM}`, follows `list_complete` and `cursor` to the end, gets every value, drops nulls and sorts by key. Zero padding makes key order equal (date, turn) order.
- KV list is eventually consistent, so a record written seconds ago can be missing from an export. Accepted, noted in code.

SlackNotifier(webhookUrl, fetchImpl = fetch)
- POSTs `{ text }` as JSON. Throws `Error("slack notify failed: {status}")` on non-2xx. The message never contains the URL, which is the secret. `fetchImpl` follows the injection pattern of `ClaudeInterviewerModel`.

KvCorpusReader
- `publishedSlugs()` lists `posts:` with pagination, strips the prefix, sorts ascending. `post(slug)` is `get("posts:" + slug)`.

## Acceptance Criteria

- [ ] A saved drill reads back equal; a missing date returns null. - vitest, Miniflare KV
- [ ] `saveStuck` writes `stuck:owner:x:2026-09-23:02` for turn 2 with no expiration. - `list` key metadata
- [ ] `listStuck("owner:x", "2026-09")` returns only that owner's September records sorted by (date, turn), ignoring another owner and another month. - vitest
- [ ] Cursor round-trips; a missing cursor returns null. - vitest
- [ ] `publishedSlugs` returns stripped, sorted slugs; `post` returns the body, or null for a missing slug. - vitest
- [ ] `CyclicDrillSelector.pick` returns what `nextSlug` returns, including null for an empty list. - vitest
- [ ] SlackNotifier sends one POST with the JSON body; on 500 it throws and the message does not contain the webhook URL. - vitest, injected fetch
- [ ] Worker `npm test` (typecheck + vitest), `typecheck:local`, root eslint, root tests and root build pass. - commands
