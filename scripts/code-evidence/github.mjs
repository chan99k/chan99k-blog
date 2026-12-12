// GitHub REST API adapter (설계 초안 3.2, 6절 후보 2). API 응답을 verify.mjs 의 "원자료" 모양으로 줄인다.
// 로그인 이름, 이메일, 리뷰, 남의 PR 의 커밋과 파일은 가져오지도 담지도 않는다(팀원의 신원은 우리 근거가 아니다).
// 어떤 PR 을 열지는 verify.mjs 의 pullRefusal 이 정한다. 이 파일에는 규칙을 두지 않는다.
//
// 요청 함수(request)를 주입받는다. 테스트는 손으로 쓴 응답을 돌려주는 함수를 넘기고, 실제 실행은 githubRequest 를 쓴다.

import { pullRefusal } from './verify.mjs'

const API = 'https://api.github.com'
const PER_PAGE = 100

export class GitHubNotFound extends Error {}

/**
 * 토큰을 실은 GET. 404 는 GitHubNotFound(비공개로 바뀐 저장소도 404 다), 그 밖의 실패는 Error 다.
 * 응답 본문은 오류 문구에 싣지 않는다(토큰이 섞일 일은 없지만 길고 쓸모가 없다)
 */
export function githubRequest(token, fetchImpl = fetch) {
  return async (path) => {
    const res = await fetchImpl(`${API}${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'code-evidence-harvest',
      },
    })
    if (res.status === 404) throw new GitHubNotFound(path)
    if (!res.ok) throw new Error(`GitHub ${res.status}: ${path}`)
    return res.json()
  }
}

/** 페이지를 끝까지 읽는다. 한 페이지가 PER_PAGE 보다 적으면 끝이다(Link 헤더에 기대지 않는다) */
async function allPages(request, path) {
  const out = []
  for (let page = 1; ; page++) {
    const sep = path.includes('?') ? '&' : '?'
    const items = await request(`${path}${sep}per_page=${PER_PAGE}&page=${page}`)
    out.push(...items)
    if (items.length < PER_PAGE) return out
  }
}

/** 토큰 주인의 GitHub user id. 소유자 비교는 이 id 로만 한다 */
export async function ownerIdOf(request) {
  const me = await request('/user')
  return me.id
}

const normalizePull = (p) => ({
  number: p.number,
  title: p.title ?? '',
  body: p.body ?? '',
  authorId: p.user?.id ?? null,
  mergedAt: p.merged_at ?? null,
})

const normalizeCommit = (c) => ({
  sha: c.sha,
  message: c.commit?.message ?? '',
  // 계정에 연결되지 않은 커밋은 author 가 null 이다. 이메일은 읽지 않는다
  authorId: c.author?.id ?? null,
})

const normalizeFile = (f) => ({ path: f.filename, additions: f.additions, deletions: f.deletions })

/**
 * 저장소 하나의 원자료. 저장소를 열 수 없으면(지워졌거나 비공개) null.
 * 닫힌 PR 을 모두 훑고, 근거가 될 수 있는 PR(소유자가 쓰고 머지됨, 제외 목록 밖)만 커밋과 파일을 더 읽는다
 */
export async function fetchRaw(request, fullName, { ownerId, exclude = [] }) {
  let repo
  try {
    repo = await request(`/repos/${fullName}`)
  } catch (error) {
    if (error instanceof GitHubNotFound) return null
    throw error
  }
  const raw = { repo: { fullName: repo.full_name, private: repo.private, htmlUrl: repo.html_url }, pulls: [] }
  if (repo.private !== false) return raw
  const closed = await allPages(request, `/repos/${repo.full_name}/pulls?state=closed&sort=created&direction=asc`)
  for (const listed of closed) {
    const pull = normalizePull(listed)
    if (pullRefusal(pull, { ownerId, exclude, fullName: repo.full_name })) {
      // 남의 PR 은 번호, 작성자 id, 머지 여부만 남긴다(제목과 본문은 팀원의 글이다)
      raw.pulls.push({ number: pull.number, title: '', body: '', authorId: pull.authorId, mergedAt: pull.mergedAt })
      continue
    }
    const base = `/repos/${repo.full_name}/pulls/${pull.number}`
    pull.commits = (await allPages(request, `${base}/commits`)).map(normalizeCommit)
    pull.files = (await allPages(request, `${base}/files`)).map(normalizeFile)
    raw.pulls.push(pull)
  }
  return raw
}
