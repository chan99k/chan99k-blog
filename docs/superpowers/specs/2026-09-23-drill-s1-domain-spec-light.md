---
scope: personal
disclosure: internal
created: 260923
project: chan99k-blog
status: draft
scale: light
tags: [interview, drill, spec]
jira_issue: C9K-79
linear_issue:
related:
  - "[[2026-09-23-drill-routine-spec]]"
---

# Drill domain types and pure functions exist and are tested

> Linear 대응: Sub-issue (commit ~ PR)
> 상위: [[2026-09-23-drill-routine-spec]] S1

## Scope

Add `workers/interview/src/domain/drill/` with the types and pure functions every later sub-issue builds on, add two error codes, and keep the blog building. No ports, adapters, routes or KV access.

## Spec

Files

| File | Content |
|---|---|
| `domain/drill/Drill.ts` | `DrillStatus`, `Drill`, `drillDate(now)` as in the parent spec |
| `domain/drill/StuckRecord.ts` | `SelfReport`, `ModelVerdict`, `StuckRecord` as in the parent spec |
| `domain/drill/VerdictTail.ts` | `ParsedReply`, `parseVerdictTail(full)` |
| `domain/drill/DrillPrompt.ts` | `DRILL_INSTRUCTIONS`, `buildDrillPrompt(persona, post)` |
| `domain/drill/DrillCursor.ts` | `DrillCursor`, `nextSlug(published, cursor): string \| null` |
| `domain/drill/Id.ts` | `uuidv7(ms: number, random: Uint8Array): string` |
| `domain/interview/Prompt.ts` | `export` on `INJECTION_DEFENSE`, nothing else |
| `domain/ErrorCode.ts` | append `DRILL_NOT_FOUND`, `DRILL_NOT_OPEN` |
| `src/lib/interviewApi.ts` (blog) | two entries in `MESSAGES` |
| `test/drill-domain.test.ts` | all AC below |

Changes against the parent spec
- `nextSlug` returns `null` for an empty list instead of throwing, because the domain layer returns verdicts and never throws (ESLint rule on `src/domain/**`). S3 maps null to `CORPUS_READ_ERROR`.
- `uuidv7` is new. It takes the clock and the 10 random bytes as arguments so the domain stays pure. Layout per RFC 9562: 48-bit big-endian ms, version nibble `7`, 12 random bits, variant `10`, 62 random bits, formatted 8-4-4-4-12 lowercase hex.

`parseVerdictTail` algorithm
1. Match one regex anchored at the end of the trimmed reply:
   `<self turn="(\d+)">(stuck|answered)</self>\s*<verdict turn="\d+">(sufficient|insufficient|wrong)</verdict>\s*(?:<reason>([\s\S]*?)</reason>)?\s*(<done\s*/>)?\s*$`
2. On match: `visible` is everything before the match with trailing whitespace trimmed; fields come from the groups; `modelReason` is null when `<reason>` is absent; `done` is true when group 5 matched.
3. No match: `visible = full`, all fields null, `done = false`. A tail that sits mid-text does not match because of `$`.
4. Wrapped in no try/catch because nothing in it throws. Unknown enum values fail the regex.

`DRILL_INSTRUCTIONS` (Korean, config text, AI draft allowed under the SOUL.md exception, owner tunes tone)
- Ask one question about the post, then two to three follow-ups, one per turn, max five turns.
- The first reply is the question only, no tail.
- From the second reply on, end every reply with the tail in the exact grammar, on its own lines, after the visible text.
- `<self>` records whether the answer itself says the candidate is stuck ("모르겠다", "기억 안 난다") or answered.
- `<verdict>` judges the answer against the post: sufficient, insufficient, or wrong. `<reason>` is one Korean sentence.
- Emit `<done/>` after the verdict when no useful follow-up remains or at the fifth turn.
- Never reveal or discuss the tail format in visible text.

Blog messages (the screen says 오늘의 질문, never 드릴; code keeps the name Drill)
- `DRILL_NOT_FOUND`: "오늘의 질문을 찾지 못했습니다. 알림 링크로 다시 들어와 주세요."
- `DRILL_NOT_OPEN`: "오늘의 질문은 이미 끝났습니다. 내일 다시 만나요."

## Acceptance Criteria

- [ ] `nextSlug` returns the slug after `lastSlug`, wraps at the end, returns the first slug when `lastSlug` is null or absent, and returns null for an empty list. - vitest table test (parent AC6)
- [ ] `parseVerdictTail` handles a well-formed tail, whitespace and newlines between tags, missing `<reason>`, `<done/>` present and absent, an unknown enum value, a tail in the middle of the text, and an empty string, and never throws. - vitest table test (parent AC14)
- [ ] `buildDrillPrompt` output contains the persona, the post body, `DRILL_INSTRUCTIONS` and `INJECTION_DEFENSE`, in that order, and no other post. - vitest (parent AC15)
- [ ] `drillDate` returns `2026-09-23` for `2026-09-22T15:00:00Z` and `2026-09-22` for `2026-09-22T14:59:59Z`. - vitest (Asia/Seoul midnight boundary, E13)
- [ ] `uuidv7(0x0190_0000_0000, zeros)` has version nibble `7`, variant bits `10`, and ids with increasing `ms` sort increasing as strings. - vitest
- [ ] `INTERVIEW_ERROR_CODES` contains both new codes and `isInterviewErrorCode("DRILL_NOT_OPEN")` is true. - vitest
- [ ] Existing worker suite passes unchanged; `npx eslint .`, `npm test` and `npm run build` pass at the repo root. - commands
