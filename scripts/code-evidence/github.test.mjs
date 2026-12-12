// GitHub adapter 테스트. 요청 함수를 손으로 쓴 응답으로 바꿔 넣는다(실 네트워크 없음, 실제 응답 fixture 없음).
import { describe, expect, it } from 'vitest'
import { GitHubNotFound, fetchRaw, githubRequest, ownerIdOf } from './github.mjs'

const OWNER = 1001
const TEAMMATE = 2002

/** 경로마다 응답을 돌려주고 부른 경로를 적는다. 없는 경로는 404 */
function fakeRequest(routes) {
  const calls = []
  const request = async (path) => {
    calls.push(path)
    if (!(path in routes)) throw new GitHubNotFound(path)
    return routes[path]
  }
  return { request, calls }
}

const page = (path, n = 1) => `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${n}`
const PULLS = '/repos/acme/shop/pulls?state=closed&sort=created&direction=asc'

describe('GitHub adapter (설계 6절 후보 2)', () => {
  it('저장소가 없거나 404 면 null', async () => {
    const { request } = fakeRequest({})
    expect(await fetchRaw(request, 'acme/shop', { ownerId: OWNER })).toBeNull()
  })

  it('비공개 저장소는 PR 을 읽지 않는다', async () => {
    const { request, calls } = fakeRequest({ '/repos/acme/shop': { full_name: 'acme/shop', private: true, html_url: 'x' } })
    const raw = await fetchRaw(request, 'acme/shop', { ownerId: OWNER })
    expect(raw).toEqual({ repo: { fullName: 'acme/shop', private: true, htmlUrl: 'x' }, pulls: [] })
    expect(calls).toEqual(['/repos/acme/shop'])
  })

  it('최소 모양으로 줄이고, 남의 PR 과 머지 안 된 PR 은 커밋과 파일을 열지 않고 제목과 본문도 담지 않는다', async () => {
    const { request, calls } = fakeRequest({
      '/repos/acme/shop': { full_name: 'acme/shop', private: false, html_url: 'https://github.com/acme/shop' },
      [page(PULLS)]: [
        { number: 1, title: '내 PR', body: '본문', user: { id: OWNER, login: 'me' }, merged_at: '2026-01-01T00:00:00Z' },
        { number: 2, title: '팀원 PR', body: '팀원 본문', user: { id: TEAMMATE, login: 'kim' }, merged_at: '2026-01-02T00:00:00Z' },
        { number: 3, title: '닫힘', body: null, user: { id: OWNER }, merged_at: null },
      ],
      [page('/repos/acme/shop/pulls/1/commits')]: [
        { sha: 'a'.repeat(40), commit: { message: 'feat: x', author: { email: 'me@example.com', name: '나' } }, author: { id: OWNER, login: 'me' } },
        { sha: 'b'.repeat(40), commit: { message: 'fix: y', author: { email: 'kim@example.com' } }, author: null },
      ],
      [page('/repos/acme/shop/pulls/1/files')]: [{ filename: 'src/a.ts', additions: 2, deletions: 0, patch: '+secret diff' }],
    })
    const raw = await fetchRaw(request, 'acme/shop', { ownerId: OWNER })
    expect(raw.pulls).toEqual([
      {
        number: 1,
        title: '내 PR',
        body: '본문',
        authorId: OWNER,
        mergedAt: '2026-01-01T00:00:00Z',
        commits: [
          { sha: 'a'.repeat(40), message: 'feat: x', authorId: OWNER },
          { sha: 'b'.repeat(40), message: 'fix: y', authorId: null },
        ],
        files: [{ path: 'src/a.ts', additions: 2, deletions: 0 }],
      },
      { number: 2, title: '', body: '', authorId: TEAMMATE, mergedAt: '2026-01-02T00:00:00Z' },
      { number: 3, title: '', body: '', authorId: OWNER, mergedAt: null },
    ])
    expect(JSON.stringify(raw)).not.toMatch(/kim|example\.com|login|secret diff|팀원/)
    expect(calls.filter((c) => c.includes('/pulls/2') || c.includes('/pulls/3'))).toEqual([])
  })

  it('제외 목록에 있는 PR 은 열지 않는다', async () => {
    const { request, calls } = fakeRequest({
      '/repos/acme/shop': { full_name: 'acme/shop', private: false, html_url: '' },
      [page(PULLS)]: [{ number: 1, title: 't', body: '', user: { id: OWNER }, merged_at: '2026-01-01T00:00:00Z' }],
    })
    await fetchRaw(request, 'acme/shop', { ownerId: OWNER, exclude: ['shop#1'] })
    expect(calls.some((c) => c.includes('/pulls/1/'))).toBe(false)
  })

  it('한 페이지가 100건이면 다음 페이지를 읽는다', async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ number: i + 1, title: '', body: '', user: { id: TEAMMATE }, merged_at: null }))
    const { request, calls } = fakeRequest({
      '/repos/acme/shop': { full_name: 'acme/shop', private: false, html_url: '' },
      [page(PULLS, 1)]: full,
      [page(PULLS, 2)]: [{ number: 101, title: '', body: '', user: { id: TEAMMATE }, merged_at: null }],
    })
    const raw = await fetchRaw(request, 'acme/shop', { ownerId: OWNER })
    expect(raw.pulls).toHaveLength(101)
    expect(calls).toContain(page(PULLS, 2))
  })

  it('토큰 주인의 id 를 소유자 id 로 쓴다', async () => {
    const { request } = fakeRequest({ '/user': { id: OWNER, login: 'me' } })
    expect(await ownerIdOf(request)).toBe(OWNER)
  })

  it('요청은 토큰을 헤더에 싣고 404 를 GitHubNotFound 로 바꾼다', async () => {
    const seen = []
    const fetchImpl = async (url, init) => {
      seen.push([url, init.headers.Authorization])
      return { status: url.endsWith('/missing') ? 404 : 200, ok: !url.endsWith('/missing'), json: async () => ({ id: 1 }) }
    }
    const request = githubRequest('test-token', fetchImpl)
    expect(await request('/user')).toEqual({ id: 1 })
    await expect(request('/missing')).rejects.toBeInstanceOf(GitHubNotFound)
    expect(seen[0]).toEqual(['https://api.github.com/user', 'Bearer test-token'])
  })
})
