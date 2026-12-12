// 코드 근거(커밋, PR)를 들일지 정하는 규칙 (설계 초안 docs/design/2026-12-07-code-evidence-design.md 3.2, 6절 후보 2).
// GitHub 를 부르지 않는 순수 module 이다. adapter(github.mjs)가 API 응답을 아래 "원자료" 모양으로 줄여 넘기고,
// 여기서 통과한 것만 스냅샷이 된다. 버린 것은 rejected 로 돌려주고 부른 쪽이 화면에 출력만 한다(파일에 쓰지 않는다).
//
// 원자료(raw):
//   { repo: { fullName, private, htmlUrl },
//     pulls: [{ number, title, body, authorId, mergedAt (ISO 또는 null),
//               commits?: [{ sha, message, authorId (계정 연결이 없으면 null) }],
//               files?: [{ path, additions, deletions }] }] }
// 원자료에는 로그인 이름, 이메일, 리뷰를 담지 않는다. 사람은 GitHub user id 로만 비교한다(로그인 이름은 바뀔 수 있다).
//
// 스냅샷(content/code/<owner>--<repo>.snapshot.json):
//   { schemaVersion: 1, repo, url,
//     pulls: [{ number, title, body, url, mergedAt (서울 날짜), capturedAt (서울 날짜),
//               commits: [{ sha, subject, body, url }], files: [{ path, additions, deletions }] }] }

export const SNAPSHOT_VERSION = 1

const SEOUL_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** ISO 시각을 서울 날짜(YYYY-MM-DD)로. 머지 시각은 일 단위만 남긴다 */
export const seoulDay = (iso) => SEOUL_DAY.format(new Date(iso))

// ─────────────────────────────────────────────────────────────
// 글자 정리: 팀원의 신원을 지운다 (3.3)

/** 커밋 메시지 끝의 trailer 가운데 사람을 적는 줄. 팀원의 이름과 이메일이 들어 있다 */
const PERSON_TRAILER = /^[ \t]*(co-authored-by|signed-off-by|reviewed-by|acked-by|tested-by|reported-by|suggested-by|helped-by)[ \t]*:.*$/gim
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
/**
 * `@login` 멘션. 앞이 글자, 숫자, 경로 문자면 멘션이 아니다(이메일, `npm i pkg@1`, `a/@b` 는 그대로).
 * GitHub 로그인은 영숫자와 하이픈 39자까지이고 하이픈으로 시작하지 않는다. `@org/team` 도 통째로 지운다
 */
const MENTION = /(^|[^A-Za-z0-9_`./@-])@[A-Za-z0-9][A-Za-z0-9-]{0,38}(?:\/[A-Za-z0-9_.-]+)?(?![A-Za-z0-9_-])/g
const HTML_COMMENT = /<!--[\s\S]*?-->/g

/** PR 본문과 커밋 메시지에서 멘션, 사람 trailer, 이메일, PR 템플릿 주석을 지우고 빈 줄을 정리한다 */
export function scrubText(text) {
  if (typeof text !== 'string') return ''
  return text
    .replace(/\r\n?/g, '\n')
    .replace(HTML_COMMENT, '')
    .replace(PERSON_TRAILER, '')
    .replace(EMAIL, '')
    .replace(MENTION, '$1')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 커밋 메시지를 첫 줄과 나머지로 나눈다. 둘 다 정리한 뒤의 글자다 */
export function splitMessage(message) {
  const clean = scrubText(message)
  const cut = clean.indexOf('\n')
  if (cut < 0) return { subject: clean, body: '' }
  return { subject: clean.slice(0, cut).trim(), body: clean.slice(cut + 1).trim() }
}

// ─────────────────────────────────────────────────────────────
// 들일지 정하는 규칙 (3.2)

/** 제외 목록의 표기. `<저장소 이름>#<PR 번호>` (예: beadv4_4_Team201_BE#12). 소유자를 붙인 `<owner>/<name>#<n>` 도 받는다 */
export function excludeKeys(fullName, number) {
  const name = fullName.split('/')[1]
  return [`${name}#${number}`, `${fullName}#${number}`]
}

/**
 * PR 하나를 근거로 들일 수 있나. 커밋과 파일을 가져오기 전에 adapter 가 이걸로 거른다(팀 저장소의 남의 PR 을 열지 않는다).
 * 들일 수 없으면 이유를, 들일 수 있으면 null 을 준다
 */
export function pullRefusal(pull, { ownerId, exclude = [], fullName }) {
  if (exclude.length && fullName && excludeKeys(fullName, pull.number).some((k) => exclude.includes(k))) return 'excluded'
  if (pull.authorId !== ownerId) return 'not_owner'
  if (!pull.mergedAt) return 'not_merged'
  return null
}

const REASON_TEXT = {
  private_repo: '비공개 저장소',
  excluded: '제외 목록에 있음',
  not_owner: '소유자가 쓴 PR 이 아님',
  not_merged: '머지되지 않음',
  commit_not_owner: '소유자 계정에 연결되지 않은 커밋',
}

export const reasonText = (reason) => REASON_TEXT[reason] ?? reason

/**
 * 원자료를 스냅샷으로. `capturedAt` 은 이번 수집 날짜(서울)다. 예전 수집 날짜를 이어 쓰는 것은 keepCapturedAt 이 한다.
 * 저장소가 비공개면 snapshot 은 null 이다.
 * rejected 의 항목: { pull?: number, sha?: string, reason }. 남의 PR 은 번호만 남긴다(제목은 팀원의 글이다)
 */
export function verifyEvidence(raw, { ownerId, exclude = [], capturedAt }) {
  if (!Number.isInteger(ownerId)) throw new Error('ownerId 는 GitHub user id(정수)여야 합니다')
  const { repo } = raw
  if (repo.private !== false) return { snapshot: null, rejected: [{ reason: 'private_repo' }] }
  const fullName = repo.fullName
  const url = `https://github.com/${fullName}`
  const rejected = []
  const pulls = []
  for (const pull of [...raw.pulls].sort((a, b) => a.number - b.number)) {
    const refusal = pullRefusal(pull, { ownerId, exclude, fullName })
    if (refusal) {
      rejected.push({ pull: pull.number, reason: refusal })
      continue
    }
    const pullUrl = `${url}/pull/${pull.number}`
    const commits = []
    for (const commit of pull.commits ?? []) {
      if (commit.authorId !== ownerId) {
        rejected.push({ pull: pull.number, sha: commit.sha.slice(0, 7), reason: 'commit_not_owner' })
        continue
      }
      // 브랜치가 지워지거나 강제 push 돼도 PR 이 커밋을 붙잡아 두는 주소를 쓴다
      commits.push({ sha: commit.sha, ...splitMessage(commit.message), url: `${pullUrl}/commits/${commit.sha}` })
    }
    pulls.push({
      number: pull.number,
      title: scrubText(pull.title),
      body: scrubText(pull.body),
      url: pullUrl,
      mergedAt: seoulDay(pull.mergedAt),
      capturedAt,
      commits,
      files: (pull.files ?? []).map(({ path, additions, deletions }) => ({ path, additions, deletions })),
    })
  }
  return { snapshot: { schemaVersion: SNAPSHOT_VERSION, repo: fullName, url, pulls }, rejected }
}

// ─────────────────────────────────────────────────────────────
// 수집 날짜 이어 쓰기 (3.6)

/** 수집 날짜를 뺀 PR 내용. 같으면 다시 수집해도 바뀐 것이 없다 */
const contentOf = (pull) => JSON.stringify({ ...pull, capturedAt: undefined })

/**
 * 내용이 같은 PR 은 예전 수집 날짜를 쓴다. 아무것도 바뀌지 않았으면 다시 돌려도 파일 diff 가 생기지 않는다.
 * previous 는 커밋된 스냅샷(없으면 null)
 */
export function keepCapturedAt(previous, next) {
  if (!previous || !next) return next
  const before = new Map(previous.pulls.map((p) => [p.number, p]))
  return {
    ...next,
    pulls: next.pulls.map((p) => {
      const old = before.get(p.number)
      return old && contentOf(old) === contentOf(p) ? { ...p, capturedAt: old.capturedAt } : p
    }),
  }
}

/** 파일에 쓰는 글자. 키 순서와 들여쓰기를 고정한다 */
export const serializeSnapshot = (snapshot) => `${JSON.stringify(snapshot, null, 2)}\n`

// ─────────────────────────────────────────────────────────────
// 깨진 근거 점검 (3.7)

/**
 * 커밋된 스냅샷을 새로 가져와 검증한 결과와 비교한다.
 * failures: 더는 근거가 아닌 것(저장소가 비공개가 됐거나 열리지 않음, PR 이 열리지 않거나 조건을 벗어남). 그 저장소를 빼고 배포한다
 * warnings: PR 내용이 바뀐 것. 스냅샷이 고정된 근거이므로 실패가 아니다. 다시 수집할지는 소유자가 정한다
 * added: 스냅샷에 없는 새 근거 PR 번호(다시 수집하면 들어온다)
 * fresh 가 null 이면 저장소를 열 수 없었다(지워졌거나 비공개)
 */
export function checkSnapshot(committed, fresh) {
  if (!fresh) return { failures: [{ reason: 'repo_unavailable' }], warnings: [], added: [] }
  const now = new Map(fresh.pulls.map((p) => [p.number, p]))
  const failures = []
  const warnings = []
  for (const pull of committed.pulls) {
    const current = now.get(pull.number)
    if (!current) failures.push({ pull: pull.number, reason: 'pull_unavailable' })
    else if (contentOf(current) !== contentOf(pull)) warnings.push({ pull: pull.number, reason: 'pull_changed' })
  }
  const had = new Set(committed.pulls.map((p) => p.number))
  const added = fresh.pulls.filter((p) => !had.has(p.number)).map((p) => p.number)
  return { failures, warnings, added }
}
