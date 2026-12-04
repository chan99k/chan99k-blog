import { describe, it, expect } from 'vitest'
import {
  expressionFile,
  fileNameOf,
  isLiveRecord,
  parseExportArgs,
  planExpressions,
  refInFile,
  setsMatchingKeys,
} from './expressions-plan.mjs'

const SID = '11111111-1111-4111-8111-111111111111'
const LIVE = new Set([SID])
const candidate = (id, status, over = {}) => ({
  id,
  text: `모델 초안 ${id}`,
  evidence: { turn: 1, quote: `답변 원문의 구절 ${id}` },
  status,
  approvedText: status === 'approved' ? `승인한 문단 ${id}` : null,
  decidedAt: status === 'pending' ? null : '2026-12-02T16:30:00.000Z',
  ...over,
})
const set = (candidates, over = {}) => ({
  schemaVersion: 1,
  sessionId: SID,
  keyId: 'owner:me@example.com',
  classifiedAt: '2026-12-02T16:00:00.000Z',
  truncated: false,
  candidates,
  ...over,
})

describe('planExpressions (승인한 문단만 파일이 된다)', () => {
  const sets = [set([candidate('c1', 'approved'), candidate('c2', 'pending'), candidate('c3', 'discarded')])]
  const { write } = planExpressions(sets, [], LIVE)
  const all = write.map((w) => w.body).join('\n')

  it('승인한 후보 하나만 파일이 된다', () => {
    expect(write.map((w) => w.name)).toEqual([`${SID}-c1.md`])
  })

  it('대기와 버림 상태의 후보, 모델의 초안, 근거가 된 답변 원문은 파일에 없다', () => {
    expect(all).not.toContain('c2')
    expect(all).not.toContain('c3')
    expect(all).not.toContain('모델 초안')
    expect(all).not.toContain('답변 원문의 구절')
  })

  it('주체의 주소는 파일에 없다', () => {
    expect(all).not.toContain('owner:')
    expect(all).not.toContain('@example.com')
  })

  it('파일은 draft 로 시작하고 승인 날짜는 서울 날짜다', () => {
    expect(write[0].body).toBe(`---\nref: "${SID}:c1"\napprovedAt: 2026-12-03\nstatus: draft\n---\n\n승인한 문단 c1\n`)
  })

  it('이미 옮긴 후보는 다시 쓰지 않는다', () => {
    const again = planExpressions(sets, [`${SID}:c1`], LIVE)
    expect(again.write).toEqual([])
    expect(again.skipped).toEqual([{ ref: `${SID}:c1`, reason: 'exists' }])
  })

  it('모르는 판의 문서, 모양이 틀린 후보는 건너뛴다', () => {
    const r = planExpressions(
      [
        set([candidate('c1', 'approved')], { schemaVersion: 2 }),
        set([candidate('c1', 'approved', { approvedText: '  ' }), candidate('x', 'approved')]),
        null,
      ],
      [],
      LIVE,
    )
    expect(r.write).toEqual([])
    expect(r.skipped.map((s) => s.reason)).toEqual(['unreadable-set', 'unreadable-candidate', 'unreadable-candidate', 'unreadable-set'])
  })
})

describe('planExpressions: 리뷰에서 나온 경우 (PR #23)', () => {
  it('지웠거나 기록이 없는 세션의 후보는 승인 상태여도 옮기지 않는다', () => {
    const r = planExpressions([set([candidate('c1', 'approved')])], [], new Set())
    expect(r.write).toEqual([])
    expect(r.skipped).toEqual([{ ref: null, reason: 'deleted-session' }])
  })

  it('세션 id 나 후보 id 가 경로를 벗어나는 모양이면 파일을 만들지 않는다', () => {
    const evil = '../../../etc/passwd'
    const r = planExpressions(
      [set([candidate('c1', 'approved')], { sessionId: evil }), set([candidate('../x', 'approved')])],
      [],
      new Set([evil, SID]),
    )
    expect(r.write).toEqual([])
    // 둘 다 건너뛴 이유가 남는다. 빈 배열에 대한 every 는 늘 참이라 그것으로는 아무것도 확인하지 못했다(C9K-439)
    expect(r.skipped).toEqual([
      { ref: null, reason: 'unreadable-set' },
      { ref: null, reason: 'unreadable-candidate' },
    ])
    // 대조군: 같은 호출에 멀쩡한 후보가 있으면 그것만 파일이 되고, 이름은 디렉터리를 벗어나지 않는다
    const mixed = planExpressions(
      [set([candidate('c1', 'approved')], { sessionId: evil }), set([candidate('../x', 'approved'), candidate('c2', 'approved')])],
      [],
      new Set([evil, SID]),
    )
    expect(mixed.write.map((w) => w.name)).toEqual([fileNameOf(SID, 'c2')])
    expect(mixed.write[0].name).toMatch(/^[0-9a-f-]+-c2\.md$/)
  })

  it('제어 문자가 든 문단은 옮기지 않는다', () => {
    const r = planExpressions([set([candidate('c1', 'approved', { approvedText: '문단\u001b[31m' })])], [], LIVE)
    expect(r.write).toEqual([])
    expect(r.skipped[0].reason).toBe('unreadable-candidate')
  })

  it('본문에 --- 줄이 있어도 frontmatter 는 맨 앞 한 덩어리이고 ref 와 status 가 그대로 읽힌다', () => {
    const text = '첫 문단\n---\nref: "evil:c9"\nstatus: published\n---\n끝'
    const { write } = planExpressions([set([candidate('c1', 'approved', { approvedText: text })])], [], LIVE)
    expect(refInFile(write[0].body)).toBe(`${SID}:c1`)
    const fm = /^---\n([\s\S]*?)\n---/.exec(write[0].body)[1]
    expect(fm).toContain('status: draft')
    expect(fm).not.toContain('published')
  })
})

describe('isLiveRecord', () => {
  const s = set([])
  const record = { schemaVersion: 1, sessionId: SID, keyId: 'owner:me@example.com', deletedAt: null }
  it('같은 주체의 같은 세션이고 지우지 않았을 때만 살아 있다', () => {
    expect(isLiveRecord(record, s)).toBe(true)
    expect(isLiveRecord({ ...record, deletedAt: '2026-12-03T00:00:00.000Z' }, s)).toBe(false)
    expect(isLiveRecord({ ...record, keyId: 'owner:other@example.com' }, s)).toBe(false)
    expect(isLiveRecord({ ...record, schemaVersion: 2 }, s)).toBe(false)
    expect(isLiveRecord(null, s)).toBe(false)
  })
})

describe('refInFile', () => {
  it('만든 파일에서 ref 를 다시 읽는다', () => {
    expect(refInFile(expressionFile({ ref: `${SID}:c1`, approvedAt: '2026-12-03', text: '문단' }))).toBe(`${SID}:c1`)
    expect(refInFile('frontmatter 없음')).toBeNull()
  })

  it('파일 이름은 ref 의 : 를 - 로 바꾼 것이다', () => {
    expect(fileNameOf(SID, 'c2')).toBe(`${SID}-c2.md`)
  })
})

describe('KV 의 후보에서 CORPUS 업로드 목록까지 (끝났다는 기준: 승인하지 않은 후보와 답변 원문은 없다)', async () => {
  const { planPublicCorpus } = await import('../workers/interview/scripts/corpus-plan.mjs')
  const bundleOf = (expressions) => JSON.parse(planPublicCorpus({ posts: [], expressions }, []).put[0].body)
  const sets = [set([candidate('c1', 'approved'), candidate('c2', 'pending'), candidate('c3', 'discarded')])]
  const { write } = planExpressions(sets, [], LIVE)
  // velite 가 읽는 모양으로 옮긴다. status 는 파일의 frontmatter 그대로다
  const asVelite = write.map((w) => ({
    slug: w.name.replace(/\.md$/, ''),
    status: /^status: (\w+)$/m.exec(w.body)[1],
    approvedAt: '2026-12-03',
    raw: w.body.split('\n---\n')[1],
  }))

  it('스크립트가 만든 파일은 draft 라서 업로드 목록에 아무것도 없다', () => {
    expect(asVelite.map((e) => e.status)).toEqual(['draft'])
    expect(bundleOf(asVelite).expressions).toEqual([])
  })

  it('소유자가 published 로 바꾼 뒤에도 업로드되는 것은 승인한 문단뿐이다', () => {
    const published = asVelite.map((e) => ({ ...e, status: 'published' }))
    const bodies = bundleOf(published).expressions.map((e) => e.text).join('\n')
    expect(bodies).toBe('승인한 문단 c1')
    expect(bodies).not.toContain('답변 원문')
    expect(bodies).not.toContain('모델 초안')
  })
})

describe('setsMatchingKeys: KV 키와 본문의 주인 대조 (C9K-439)', () => {
  const key = (keyId, sessionId) => `candidate:${keyId}:${sessionId}`
  const ME = 'owner:me@example.com'

  it('키의 주체와 세션 id 가 본문과 같을 때만 문서로 받는다', () => {
    const ok = set([candidate('c1', 'approved')])
    const { sets, mismatched } = setsMatchingKeys([{ key: key(ME, SID), value: ok }])
    expect(sets).toEqual([ok])
    expect(mismatched).toBe(0)
  })

  it('본문의 keyId 나 sessionId 가 키와 다르면 빼고 센다. 워커의 승인 API 와 같은 기준이다', () => {
    const OTHER_SID = '22222222-2222-4222-8222-222222222222'
    const { sets, mismatched } = setsMatchingKeys([
      { key: key('owner:other@example.com', SID), value: set([candidate('c1', 'approved')]) },
      { key: key(ME, OTHER_SID), value: set([candidate('c1', 'approved')]) },
    ])
    expect(sets).toEqual([])
    expect(mismatched).toBe(2)
  })

  it('JSON 이 아니거나 없는 값은 대조하지 않고 그대로 넘긴다. 읽지 못한 문서로 세는 것은 planExpressions 다', () => {
    const { sets, mismatched } = setsMatchingKeys([
      { key: key(ME, SID), value: null },
      { key: key(ME, SID), value: undefined },
    ])
    expect(sets).toEqual([null, null])
    expect(mismatched).toBe(0)
  })
})

describe('parseExportArgs (C9K-439)', () => {
  it('플래그를 읽는다', () => {
    expect(parseExportArgs([])).toEqual({ local: false, persistTo: undefined, dryRun: false })
    expect(parseExportArgs(['--local', '--persist-to', '/tmp/x', '--dry-run'])).toEqual({
      local: true,
      persistTo: '/tmp/x',
      dryRun: true,
    })
  })

  it('--persist-to --local 순서로 주어도 --local 을 디렉터리로 읽지 않는다', () => {
    expect(parseExportArgs(['--persist-to', '--local'])).toEqual({ error: expect.stringContaining('--persist-to 뒤에 디렉터리') })
    expect(parseExportArgs(['--persist-to', '--dry-run', '--local'])).toEqual({ error: expect.stringContaining('--persist-to 뒤에 디렉터리') })
  })

  it('--persist-to 뒤에 아무것도 없으면 멈춘다', () => {
    expect(parseExportArgs(['--local', '--persist-to'])).toEqual({ error: expect.stringContaining('--persist-to 뒤에 디렉터리') })
  })

  it('모르는 플래그(--dryrun 같은 오타)는 실제 실행으로 흘리지 않고 멈춘다', () => {
    expect(parseExportArgs(['--dryrun'])).toEqual({ error: expect.stringContaining('--dryrun') })
    expect(parseExportArgs(['--local', '--persist-to', '/tmp/x', '--dry_run'])).toEqual({
      error: expect.stringContaining('--dry_run'),
    })
    expect(parseExportArgs(['stray'])).toEqual({ error: expect.stringContaining('stray') })
  })

  it('--persist-to 의 값은 모르는 플래그로 세지 않는다', () => {
    expect(parseExportArgs(['--local', '--persist-to', '/tmp/x'])).toEqual({
      local: true,
      persistTo: '/tmp/x',
      dryRun: false,
    })
  })

  it('--local 없이 --persist-to 를 주면 운영을 읽게 되므로 멈춘다', () => {
    expect(parseExportArgs(['--persist-to', '/tmp/x'])).toEqual({ error: expect.stringContaining('--local 과 함께') })
  })
})
