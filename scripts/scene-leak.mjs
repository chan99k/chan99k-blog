/**
 * 첫 화면 장면의 문구(프로젝트 파일의 scene, C9K-435)가 새는지 찾는다. check-draft-leak.mjs 가 부르고
 * 테스트가 직접 부른다. 찾는 방식과 한계는 faq-leak.mjs 와 같다(12자 이상, 여러 이스케이프 모양).
 *
 * 숨겨진 장면 = draft 이거나 showOnLanding 이 false 이거나, 장면 구성(src/components/landing/scenes/index.ts
 * 의 SCENES)이 없는 프로젝트. 셋 다 서버가 scene 문구를 장면에 넘기지 않으므로 산출물 어디에도 없어야 한다.
 * 구성이 없는 프로젝트는 기본 장면(제목과 요약)으로 나오고 scene 을 그리지 않는다. 그런데도 문구를 넘기면
 * 화면에 안 보이는 채로 페이지 데이터(RSC payload)에 통째로 실린다(C9K-447). 프로젝트 소개 페이지는 본문과
 * highlights 를 그리지 scene 을 그리지 않는다. 그래서 scene 의 글자는 구성이 있는 장면으로 나갈 때만 공개다.
 *
 * 구성 목록은 SCENES 의 소스를 읽어 키를 뽑는다(composedSceneSlugs). 이 스크립트는 TS 를 import 할 수 없어서다.
 * 뽑은 키가 실제 SCENES 와 같은지는 src/components/landing/scenes/scenes.test.ts 가 본다. 읽을 수 없는
 * 모양(펼침 연산자, 계산된 키)이면 던진다. 빈 목록으로 넘어가면 모든 문구를 숨긴 것으로 보게 되지만,
 * 잘못 읽어 키를 더 얻으면 검사가 느슨해지기 때문이다.
 *
 * 문구는 문자열 하나씩 찾는다(카드 제목, 본문, 기관, 설명 문단, 근거의 이름과 값). 12자 미만("270ms" 같은
 * 값)은 우연히 겹치기 쉬워 찾지 않는다. 첫 화면에 보이는 프로젝트의 scene 이나 발행된 문서에 이미 있는
 * 글자는 누출로 세지 않는다.
 */
import { MIN_PIECE, needleVariants } from './faq-leak.mjs'

/** 장면 구성 목록(SCENES)이 있는 파일. 빌드 입력(src/) 아래라 배포 가드가 이미 덮는다 */
export const SCENES_SOURCE = 'src/components/landing/scenes/index.ts'

/**
 * SCENES 소스에서 구성이 있는 slug 를 뽑는다. `giftify,` 같은 줄임 표기와 `"some-slug": x,` 같은 키 표기만 읽는다.
 * 값은 식별자여야 한다(구성은 scenes/<slug>.tsx 에 두고 이름으로 건다). 객체 리터럴, 펼침, 계산된 키는 던진다.
 * 빈 목록은 허용한다. 모든 문구를 숨긴 것으로 보므로 검사가 가장 엄격해지는 쪽이다
 * @param {string} source scenes/index.ts 의 내용
 * @returns {string[]}
 */
export function composedSceneSlugs(source) {
  // 주석을 먼저 지운다. 주석 안의 중괄호에서 목록이 끊기면 조용히 키를 잃는다
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  const body = code.match(/export const SCENES\b[^=]*=\s*\{([^}]*)\}/)?.[1]
  if (body === undefined) throw new Error(`[scene-leak] ${SCENES_SOURCE} 에서 SCENES 를 찾지 못했다`)
  // 값에 객체 리터럴이 있으면 첫 } 에서 끊겨 안쪽 키를 slug 로 읽는다. 읽지 않고 던진다
  if (body.includes('{')) throw new Error(`[scene-leak] ${SCENES_SOURCE} 의 SCENES 항목을 읽지 못했다: 값에 객체 리터럴이 있다`)
  const entries = body
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean)
  return entries.map((entry) => {
    const key = entry.match(/^(?:([A-Za-z_$][\w$]*)|"([^"]+)"|'([^']+)')\s*(?::[\s\S]*)?$/)
    if (!key) throw new Error(`[scene-leak] ${SCENES_SOURCE} 의 SCENES 항목을 읽지 못했다: ${entry}`)
    return key[1] ?? key[2] ?? key[3]
  })
}

/**
 * 장면 문구가 숨겨진 프로젝트인지. draft 이거나 랜딩에서 뺐거나 장면 구성이 없는 것
 * @param {{slug: string, draft?: boolean, showOnLanding?: boolean}} project
 * @param {ReadonlySet<string>} composed 구성이 있는 slug(composedSceneSlugs)
 */
export const isHiddenScene = (project, composed) =>
  project.draft === true || project.showOnLanding === false || !composed.has(project.slug)

/** scene 에서 화면에 나가는 문자열을 모두 모은다. 식별자(id, postSlug, kind)와 숫자는 화면에 나가지 않는다 */
export function sceneStrings(scene) {
  if (!scene) return []
  const evidence = (e) => {
    if (!e) return []
    if (e.kind === 'bars') return (e.rows ?? []).flatMap((r) => [r.label, r.display])
    if (e.kind === 'flow') return e.nodes ?? []
    return [e.caption]
  }
  return [
    scene.host,
    scene.period,
    ...(scene.paragraphs ?? []),
    ...(scene.brags ?? []).flatMap((b) => [b.tag, b.title, b.body, ...evidence(b.evidence)]),
  ].filter((t) => typeof t === 'string' && t.length > 0)
}

/**
 * @param {Array<{slug: string, draft?: boolean, showOnLanding?: boolean, scene?: object}>} projects .velite/projects.json
 * @param {Array<{path: string, body: string}>} files 산출물의 텍스트 파일
 * @param {ReadonlySet<string>} composed 장면 구성이 있는 slug(composedSceneSlugs)
 * @param {string[]} [docTexts] 발행된 문서의 글자(publishedTexts)
 * @returns {string[]} 누출 설명
 */
export function findSceneLeaks(projects, files, composed, docTexts = []) {
  const hidden = (p) => isHiddenScene(p, composed)
  const shown = new Set(projects.filter((p) => !hidden(p)).flatMap((p) => sceneStrings(p.scene)))
  const knownPublic = (text) => shown.has(text) || docTexts.some((t) => t.includes(text))
  const leaks = []
  for (const project of projects.filter(hidden)) {
    for (const text of sceneStrings(project.scene).filter((t) => t.length >= MIN_PIECE)) {
      if (knownPublic(text)) continue
      for (const needle of needleVariants(text)) {
        for (const file of files) {
          if (file.body.includes(needle)) {
            const label = text.length > 40 ? `${text.slice(0, 40)}…` : text
            leaks.push(`[scene:${project.slug}] ${reason(project, composed)} 장면 문구 노출 "${label}": ${file.path}`)
          }
        }
      }
    }
  }
  return [...new Set(leaks)]
}

/** 누출 설명에 붙이는 숨긴 이유 */
function reason(project, composed) {
  if (project.draft === true) return 'draft 프로젝트의'
  if (project.showOnLanding === false) return '랜딩에서 뺀 프로젝트의'
  if (!composed.has(project.slug)) return '장면 구성(SCENES)이 없는 프로젝트의'
  return '숨긴 프로젝트의'
}
