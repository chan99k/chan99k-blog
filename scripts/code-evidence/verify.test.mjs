// 코드 근거 검증 규칙 테스트. fixture 는 손으로 쓴 것만 쓴다(실제 응답에는 팀원의 이름과 이메일이 있다).
import { describe, expect, it } from 'vitest'
import {
  checkSnapshot,
  keepCapturedAt,
  scrubText,
  serializeSnapshot,
  splitMessage,
  verifyEvidence,
} from './verify.mjs'

const OWNER = 1001
const TEAMMATE = 2002

const rawOf = (pulls, repo = {}) => ({
  repo: { fullName: 'acme/shop', private: false, htmlUrl: 'https://github.com/acme/shop', ...repo },
  pulls,
})

const ownPull = (number, extra = {}) => ({
  number,
  title: `기능 ${number}`,
  body: `본문 ${number}`,
  authorId: OWNER,
  mergedAt: '2026-01-10T16:30:00Z',
  commits: [{ sha: `${number}`.padEnd(40, 'a'), message: `feat: 기능 ${number}`, authorId: OWNER }],
  files: [{ path: 'src/a.ts', additions: 3, deletions: 1 }],
  ...extra,
})

const verify = (raw, opts = {}) => verifyEvidence(raw, { ownerId: OWNER, capturedAt: '2026-12-12', ...opts })

describe('근거로 들이는 규칙 (설계 3.2)', () => {
  it('비공개 저장소는 아무것도 들이지 않는다', () => {
    expect(verify(rawOf([ownPull(1)], { private: true }))).toEqual({ snapshot: null, rejected: [{ reason: 'private_repo' }] })
  })

  it('공개 여부를 알 수 없으면(필드 없음) 비공개로 본다', () => {
    expect(verify(rawOf([ownPull(1)], { private: undefined })).snapshot).toBeNull()
  })

  it('소유자가 쓰고 머지된 PR 만 들인다. 남의 PR 과 머지 안 된 PR 은 번호와 이유만 남긴다', () => {
    const { snapshot, rejected } = verify(
      rawOf([ownPull(3), { ...ownPull(2), authorId: TEAMMATE, title: '팀원의 PR' }, { ...ownPull(1), mergedAt: null }]),
    )
    expect(snapshot.pulls.map((p) => p.number)).toEqual([3])
    expect(rejected).toEqual([
      { pull: 1, reason: 'not_merged' },
      { pull: 2, reason: 'not_owner' },
    ])
    expect(JSON.stringify(rejected)).not.toContain('팀원의 PR')
  })

  it('제외 목록은 저장소 이름#번호 와 소유자/이름#번호 를 모두 받는다', () => {
    const pulls = [ownPull(1), ownPull(2), ownPull(3)]
    const { snapshot, rejected } = verify(rawOf(pulls), { exclude: ['shop#1', 'acme/shop#2', 'other#3'] })
    expect(snapshot.pulls.map((p) => p.number)).toEqual([3])
    expect(rejected.map((r) => r.reason)).toEqual(['excluded', 'excluded'])
  })

  it('PR 안에서도 소유자 계정에 연결된 커밋만 들인다(계정 연결이 없는 커밋은 null)', () => {
    const pull = ownPull(5, {
      commits: [
        { sha: 'a'.repeat(40), message: 'feat: 내 커밋', authorId: OWNER },
        { sha: 'b'.repeat(40), message: 'fix: 팀원 커밋', authorId: TEAMMATE },
        { sha: 'c'.repeat(40), message: 'chore: 연결 없음', authorId: null },
      ],
    })
    const { snapshot, rejected } = verify(rawOf([pull]))
    expect(snapshot.pulls[0].commits.map((c) => c.subject)).toEqual(['feat: 내 커밋'])
    expect(rejected).toEqual([
      { pull: 5, sha: 'bbbbbbb', reason: 'commit_not_owner' },
      { pull: 5, sha: 'ccccccc', reason: 'commit_not_owner' },
    ])
  })

  it('링크는 PR 주소와 PR 이 붙잡아 두는 커밋 주소다. 머지 시각은 서울 날짜만 남긴다', () => {
    const { snapshot } = verify(rawOf([ownPull(7)]))
    const pull = snapshot.pulls[0]
    expect(snapshot).toMatchObject({ schemaVersion: 1, repo: 'acme/shop', url: 'https://github.com/acme/shop' })
    expect(pull.url).toBe('https://github.com/acme/shop/pull/7')
    expect(pull.commits[0].url).toBe(`https://github.com/acme/shop/pull/7/commits/${'7'.padEnd(40, 'a')}`)
    // 2026-01-10T16:30Z 는 서울로 1월 11일이다
    expect(pull.mergedAt).toBe('2026-01-11')
    expect(pull.capturedAt).toBe('2026-12-12')
    expect(pull.files).toEqual([{ path: 'src/a.ts', additions: 3, deletions: 1 }])
  })

  it('PR 은 번호 순으로 고정한다', () => {
    const { snapshot } = verify(rawOf([ownPull(9), ownPull(2), ownPull(5)]))
    expect(snapshot.pulls.map((p) => p.number)).toEqual([2, 5, 9])
  })

  it('ownerId 가 정수가 아니면 던진다(로그인 이름으로 비교하지 않는다)', () => {
    expect(() => verifyEvidence(rawOf([]), { ownerId: 'owner', capturedAt: '2026-12-12' })).toThrow()
  })
})

describe('팀원의 신원 지우기 (설계 3.3)', () => {
  it('멘션을 지운다. 이메일, 패키지 버전, 코드 안의 @ 는 멘션으로 보지 않는다', () => {
    expect(scrubText('리뷰 부탁 @kim-dev 님, @acme/backend 팀')).toBe('리뷰 부탁  님,  팀')
    expect(scrubText('npm i react@19 과 a/@b 경로')).toBe('npm i react@19 과 a/@b 경로')
    expect(scrubText('`@Transactional` 을 붙였다')).toBe('`@Transactional` 을 붙였다')
  })

  it('줄 첫머리와 괄호 뒤의 멘션도 지운다', () => {
    expect(scrubText('@lee 확인\n(@park)')).toBe('확인\n()')
  })

  it('이메일과 사람을 적는 trailer 줄을 지운다', () => {
    const message = 'feat: 결제\n\n본문 kim@example.com 참고\n\nCo-authored-by: Kim <kim@example.com>\nSigned-off-by: Lee <lee@example.com>'
    const clean = scrubText(message)
    expect(clean).not.toMatch(/@example\.com|Co-authored-by|Signed-off-by|Kim|Lee/)
    expect(clean).toBe('feat: 결제\n\n본문  참고')
  })

  it('PR 템플릿 주석을 지운다', () => {
    expect(scrubText('<!-- 템플릿 안내 -->\n## 변경\n내용')).toBe('## 변경\n내용')
  })

  it('커밋 메시지를 첫 줄과 본문으로 나눈다', () => {
    expect(splitMessage('feat: 결제\n\n- 멱등 키\n- 재시도')).toEqual({ subject: 'feat: 결제', body: '- 멱등 키\n- 재시도' })
    expect(splitMessage('fix: 한 줄')).toEqual({ subject: 'fix: 한 줄', body: '' })
  })

  it('스냅샷의 PR 제목, 본문, 커밋에 멘션이 남지 않는다', () => {
    const pull = ownPull(4, {
      title: '결제 @kim',
      body: 'cc @lee',
      commits: [{ sha: 'd'.repeat(40), message: 'feat: x\n\nCo-authored-by: Park <p@example.com>', authorId: OWNER }],
    })
    const text = JSON.stringify(verify(rawOf([pull])).snapshot)
    expect(text).not.toMatch(/@kim|@lee|Park|example\.com/)
  })
})

describe('수집 날짜 이어 쓰기 (설계 3.6)', () => {
  it('내용이 같은 PR 은 예전 수집 날짜를 쓴다. 다시 돌려도 파일이 그대로다', () => {
    const before = verifyEvidence(rawOf([ownPull(1), ownPull(2)]), { ownerId: OWNER, capturedAt: '2026-12-01' }).snapshot
    const again = verify(rawOf([ownPull(1), ownPull(2)])).snapshot
    expect(serializeSnapshot(keepCapturedAt(before, again))).toBe(serializeSnapshot(before))
  })

  it('바뀐 PR 과 새 PR 만 이번 날짜가 된다', () => {
    const before = verifyEvidence(rawOf([ownPull(1), ownPull(2)]), { ownerId: OWNER, capturedAt: '2026-12-01' }).snapshot
    const next = verify(rawOf([ownPull(1), ownPull(2, { body: '고친 본문' }), ownPull(3)])).snapshot
    expect(keepCapturedAt(before, next).pulls.map((p) => p.capturedAt)).toEqual(['2026-12-01', '2026-12-12', '2026-12-12'])
  })

  it('예전 스냅샷이 없으면 그대로다', () => {
    const next = verify(rawOf([ownPull(1)])).snapshot
    expect(keepCapturedAt(null, next)).toBe(next)
  })
})

describe('깨진 근거 점검 --check (설계 3.7)', () => {
  const committed = verifyEvidence(rawOf([ownPull(1), ownPull(2)]), { ownerId: OWNER, capturedAt: '2026-12-01' }).snapshot

  it('저장소를 열 수 없으면 실패다', () => {
    expect(checkSnapshot(committed, null).failures).toEqual([{ reason: 'repo_unavailable' }])
  })

  it('커밋된 PR 이 새 결과에 없으면 실패, 내용이 바뀌면 경고, 수집 날짜만 다르면 이상 없음', () => {
    const fresh = verify(rawOf([ownPull(2, { body: '고친 본문' }), ownPull(3)])).snapshot
    expect(checkSnapshot(committed, fresh)).toEqual({
      failures: [{ pull: 1, reason: 'pull_unavailable' }],
      warnings: [{ pull: 2, reason: 'pull_changed' }],
      added: [3],
    })
    const same = verify(rawOf([ownPull(1), ownPull(2)])).snapshot
    expect(checkSnapshot(committed, same)).toEqual({ failures: [], warnings: [], added: [] })
  })
})
