/**
 * 첫 화면 장면의 문구(프로젝트 파일의 scene, C9K-435)가 새는지 찾는다. check-draft-leak.mjs 가 부르고
 * 테스트가 직접 부른다. 찾는 방식과 한계는 faq-leak.mjs 와 같다(12자 이상, 여러 이스케이프 모양).
 *
 * 숨겨진 프로젝트 = draft 이거나 showOnLanding 이 false 인 프로젝트. 이 둘의 scene 문구는 서버가 장면에
 * 넘기지 않으므로 산출물 어디에도 없어야 한다. 프로젝트 소개 페이지는 본문과 highlights 를 그리지
 * scene 을 그리지 않는다. 그래서 scene 의 글자는 첫 화면에 나갈 때만 공개다.
 *
 * 문구는 문자열 하나씩 찾는다(카드 제목, 본문, 기관, 설명 문단, 근거의 이름과 값). 12자 미만("270ms" 같은
 * 값)은 우연히 겹치기 쉬워 찾지 않는다. 첫 화면에 보이는 프로젝트의 scene 이나 발행된 문서에 이미 있는
 * 글자는 누출로 세지 않는다.
 */
import { MIN_PIECE, needleVariants } from './faq-leak.mjs'

/** 숨겨진 프로젝트인지. draft 이거나 랜딩에서 뺀 것 */
export const isHiddenScene = (project) => project.draft === true || project.showOnLanding === false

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
 * @param {string[]} [docTexts] 발행된 문서의 글자(publishedTexts)
 * @returns {string[]} 누출 설명
 */
export function findSceneLeaks(projects, files, docTexts = []) {
  const shown = new Set(projects.filter((p) => !isHiddenScene(p)).flatMap((p) => sceneStrings(p.scene)))
  const knownPublic = (text) => shown.has(text) || docTexts.some((t) => t.includes(text))
  const leaks = []
  for (const project of projects.filter(isHiddenScene)) {
    for (const text of sceneStrings(project.scene).filter((t) => t.length >= MIN_PIECE)) {
      if (knownPublic(text)) continue
      for (const needle of needleVariants(text)) {
        for (const file of files) {
          if (file.body.includes(needle)) {
            const label = text.length > 40 ? `${text.slice(0, 40)}…` : text
            leaks.push(`[scene:${project.slug}] 숨긴 프로젝트의 장면 문구 노출 "${label}": ${file.path}`)
          }
        }
      }
    }
  }
  return [...new Set(leaks)]
}
