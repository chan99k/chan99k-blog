import { describe, it, expect } from 'vitest'
import { expressionFile, fileNameOf, planExpressions, refInFile } from './expressions-plan.mjs'

const SID = '11111111-1111-4111-8111-111111111111'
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
  const { write } = planExpressions(sets, [])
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
    const again = planExpressions(sets, [`${SID}:c1`])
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
    )
    expect(r.write).toEqual([])
    expect(r.skipped.map((s) => s.reason)).toEqual(['unreadable-set', 'unreadable-candidate', 'unreadable-candidate', 'unreadable-set'])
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
  const { planCorpus } = await import('../workers/interview/scripts/corpus-plan.mjs')
  const sets = [set([candidate('c1', 'approved'), candidate('c2', 'pending'), candidate('c3', 'discarded')])]
  const { write } = planExpressions(sets, [])
  // velite 가 읽는 모양으로 옮긴다. status 는 파일의 frontmatter 그대로다
  const asVelite = write.map((w) => ({
    slug: w.name.replace(/\.md$/, ''),
    status: /^status: (\w+)$/m.exec(w.body)[1],
    raw: w.body.split('\n---\n')[1],
  }))

  it('스크립트가 만든 파일은 draft 라서 업로드 목록에 아무것도 없다', () => {
    expect(asVelite.map((e) => e.status)).toEqual(['draft'])
    expect(planCorpus([], [], [], asVelite).put).toEqual([])
  })

  it('소유자가 published 로 바꾼 뒤에도 업로드되는 것은 승인한 문단뿐이다', () => {
    const published = asVelite.map((e) => ({ ...e, status: 'published' }))
    const bodies = planCorpus([], [], [], published).put.map((p) => p.body).join('\n')
    expect(bodies).toBe('승인한 문단 c1')
    expect(bodies).not.toContain('답변 원문')
    expect(bodies).not.toContain('모델 초안')
  })
})
