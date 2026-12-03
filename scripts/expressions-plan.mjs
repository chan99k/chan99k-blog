// 승인한 표현 후보를 content/expressions/ 의 파일로 옮기는 계획 (C9K-430, 조각 7b).
// KV 도 파일도 건드리지 않는 순수 함수라서, 테스트가 실제 KV 없이 공개 경계를 검사할 수 있다.
// 실행부는 export-expressions.mjs 다.
//
// 공개 경계: 승인한(approved) 후보의 승인한 문단(approvedText) 하나만 파일이 된다. 대기와 버림 상태의
// 후보, 모델의 초안(text), 근거가 된 답변 조각(evidence.quote)은 파일에 들어가지 않는다. 만드는 파일은
// status: draft 로 시작한다. published 로 바꾸는 것은 소유자가 git 에서 하는 일이고, 그 전에는 빌드
// 산출물에도 CORPUS 업로드 목록에도 실리지 않는다(velite.config.ts, corpus-plan.mjs, check-draft-leak.mjs).
//
// 후보 문서의 모양은 워커 도메인이 SSOT 다(workers/interview/src/domain/interview/Candidate.ts).
// 이 파일은 TS 를 import 할 수 없는 운영 스크립트라 필요한 만큼만 다시 확인한다. 판(schemaVersion)이
// 1 이 아닌 문서는 모양을 짐작하지 않고 건너뛴다.

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const CANDIDATE_ID = /^c[1-9][0-9]?$/
const ISO_UTC_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
/** Candidate.ts 의 MAX_CANDIDATE_CHARS 와 같은 값 */
export const MAX_EXPRESSION_CHARS = 600
/** Candidate.ts 의 CONTROL_CHARS 와 같은 기준. 줄바꿈, 탭, \r 말고 제어 문자가 있는 문단은 옮기지 않는다 */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/

const SEOUL_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** 파일과 frontmatter 의 ref. 세션 하나 안의 후보 하나를 가리킨다 */
export const refOf = (sessionId, candidateId) => `${sessionId}:${candidateId}`

/** 파일 이름. ref 의 ":" 만 "-" 로 바꾼다. 이름이 곧 식별자라 같은 후보를 두 번 옮기지 않는다 */
export const fileNameOf = (sessionId, candidateId) => `${sessionId}-${candidateId}.md`

export function expressionFile({ ref, approvedAt, text }) {
  return `---\nref: "${ref}"\napprovedAt: ${approvedAt}\nstatus: draft\n---\n\n${text}\n`
}

/** 이미 있는 표현 파일의 본문에서 ref 를 읽는다. 없으면 null */
export function refInFile(body) {
  const fm = /^---\n([\s\S]*?)\n---/.exec(body)
  if (!fm) return null
  const m = /^ref:\s*"?([^"\n]+)"?\s*$/m.exec(fm[1])
  return m ? m[1] : null
}

/**
 * @param {unknown[]} sets KV 에서 읽어 JSON 으로 푼 후보 문서들
 * @param {Iterable<string>} existingRefs content/expressions/ 의 파일들이 가진 ref
 * @param {Set<string>} liveSessionIds 세션 기록이 있고 지우지 않은 세션의 id. 여기 없는 세션의 후보는 옮기지
 *   않는다. 분류가 지우기와 겹쳐 지운 세션에 후보 문서가 남은 경우를 막는다(워커의 승인 API 도 같은 기준이다)
 * @returns {{ write: Array<{name: string, ref: string, body: string}>, skipped: Array<{ref: string|null, reason: string}> }}
 */
export function planExpressions(sets, existingRefs, liveSessionIds) {
  const existing = new Set(existingRefs)
  const write = []
  const skipped = []
  for (const set of sets) {
    if (typeof set !== 'object' || set === null || set.schemaVersion !== 1 || !SESSION_ID.test(set.sessionId) || !Array.isArray(set.candidates)) {
      skipped.push({ ref: null, reason: 'unreadable-set' })
      continue
    }
    if (!liveSessionIds.has(set.sessionId)) {
      skipped.push({ ref: null, reason: 'deleted-session' })
      continue
    }
    for (const c of set.candidates) {
      if (typeof c !== 'object' || c === null || c.status !== 'approved') continue
      const ref = CANDIDATE_ID.test(c.id) ? refOf(set.sessionId, c.id) : null
      const text = typeof c.approvedText === 'string' ? c.approvedText.trim() : ''
      if (
        ref === null ||
        text === '' ||
        [...text].length > MAX_EXPRESSION_CHARS ||
        CONTROL_CHARS.test(text) ||
        !ISO_UTC_MS.test(c.decidedAt ?? '')
      ) {
        skipped.push({ ref, reason: 'unreadable-candidate' })
        continue
      }
      if (existing.has(ref)) {
        skipped.push({ ref, reason: 'exists' })
        continue
      }
      const approvedAt = SEOUL_DAY.format(new Date(c.decidedAt))
      write.push({ name: fileNameOf(set.sessionId, c.id), ref, body: expressionFile({ ref, approvedAt, text }) })
    }
  }
  return { write, skipped }
}

/**
 * 세션 기록 본문이 그 후보 문서의 살아 있는(지우지 않은) 세션인가. 워커의 isKnownRecord, belongsTo,
 * isDeleted 와 같은 기준을 필요한 만큼만 본다(SSOT 는 workers/interview/src/domain/interview/SessionRecord.ts).
 * 읽을 줄 모르는 판의 기록도 살아 있는 것으로 보지 않는다. 모르는 채로 옮기지 않는다
 */
export function isLiveRecord(record, set) {
  return (
    typeof record === 'object' &&
    record !== null &&
    record.schemaVersion === 1 &&
    record.sessionId === set?.sessionId &&
    record.keyId === set?.keyId &&
    record.deletedAt === null
  )
}

/**
 * KV 키와 본문의 주인을 대조한다(C9K-439). 키는 `candidate:{keyId}:{sessionId}` 이고 본문에도 keyId 와 sessionId 가
 * 있다. 워커의 승인 API 는 둘이 다르면 그 문서를 없는 것으로 본다(candidateSetBelongsTo,
 * SSOT 는 workers/interview/src/domain/interview/Candidate.ts). 여기서도 같은 기준으로 뺀다. 어긋난 문서는
 * 누군가 어댑터를 거치지 않고 값을 고친 것이고, 그 본문의 sessionId 로 파일 이름과 ref 를 만들면 다른 세션의
 * 표현처럼 옮겨진다.
 * JSON 이 아니거나 없는 값(null, undefined)은 대조하지 않고 null 로 넘긴다. 읽지 못한 문서로 세는 것은
 * planExpressions 다. 모양이 틀린 객체(keyId 가 문자열이 아님 등)는 키와 같을 수 없어 어긋난 것으로 센다
 *
 * @param {Array<{key: string, value: unknown}>} entries
 * @returns {{ sets: unknown[], mismatched: number }}
 */
export function setsMatchingKeys(entries) {
  const sets = []
  let mismatched = 0
  for (const { key, value } of entries) {
    if (typeof value !== 'object' || value === null) {
      sets.push(null)
      continue
    }
    const v = /** @type {Record<string, unknown>} */ (value)
    if (typeof v.keyId === 'string' && typeof v.sessionId === 'string' && key === `candidate:${v.keyId}:${v.sessionId}`) {
      sets.push(value)
    } else {
      mismatched += 1
    }
  }
  return { sets, mismatched }
}

/**
 * export-expressions.mjs 의 인자. 잘못 주면 error 를 돌려준다(스크립트가 찍고 멈춘다).
 * `--persist-to` 바로 뒤의 값이 다른 플래그(`--` 로 시작)이면 디렉터리로 읽지 않는다. 예전에는
 * `--persist-to --local` 이 `--local` 이라는 디렉터리를 읽었다(C9K-439)
 *
 * @param {string[]} argv process.argv.slice(2)
 * @returns {{ local: boolean, persistTo: string | undefined, dryRun: boolean } | { error: string }}
 */
export function parseExportArgs(argv) {
  // 모르는 플래그나 낱말(--dryrun 같은 오타)을 통과시키면 시험 실행이 실제 실행이 된다. 멈춘다.
  // --persist-to 바로 뒤의 값은 디렉터리라서 건너뛴다
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--persist-to') {
      i++
      continue
    }
    if (arg !== '--local' && arg !== '--dry-run') {
      return { error: `[expressions] 모르는 인자입니다: ${arg}. 쓸 수 있는 것: --dry-run, --local, --persist-to <dir>` }
    }
  }
  const local = argv.includes('--local')
  const dryRun = argv.includes('--dry-run')
  const at = argv.indexOf('--persist-to')
  let persistTo
  if (at !== -1) {
    const next = argv[at + 1]
    if (next === undefined || next === '' || next.startsWith('--')) {
      return { error: '[expressions] --persist-to 뒤에 디렉터리가 없습니다' }
    }
    persistTo = next
  }
  // --local 없이 --persist-to 를 주면 운영을 읽게 된다. 조용히 무시하지 않고 멈춘다
  if (persistTo !== undefined && !local) {
    return { error: '[expressions] --persist-to 는 --local 과 함께만 씁니다. 운영 KV 를 읽으려면 둘 다 빼세요' }
  }
  return { local, persistTo, dryRun }
}
