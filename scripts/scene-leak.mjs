/**
 * 첫 화면 장면의 문구(프로젝트 파일의 scene, C9K-435)가 새는지 찾는다. check-draft-leak.mjs 가 부르고
 * 테스트가 직접 부른다. 찾는 방식과 한계는 faq-leak.mjs 와 같다(12자 이상, 여러 이스케이프 모양).
 *
 * 숨겨진 장면 = draft 이거나 showOnLanding 이 false 이거나, 장면 구성(src/components/landing/scenes/index.ts
 * 의 SCENES)으로 그려지지 않은 프로젝트. 셋 다 서버가 scene 문구를 장면에 넘기지 않으므로 산출물 어디에도 없어야 한다.
 * 구성이 없는 프로젝트는 기본 장면(제목과 요약)으로 나오고 scene 을 그리지 않는다. 그런데도 문구를 넘기면
 * 화면에 안 보이는 채로 페이지 데이터(RSC payload)에 통째로 실린다(C9K-447). 프로젝트 소개 페이지는 본문과
 * highlights 를 그리지 scene 을 그리지 않는다. 그래서 scene 의 글자는 구성이 있는 장면으로 나갈 때만 공개다.
 *
 * 구성 목록은 빌드가 낸 첫 화면(out/index.html)에서 읽는다(composedSlugsFromLanding, C9K-455). 화면은 구성으로
 * 그린 장면의 section 에 data-scene-id 와 함께 data-scene-composed 표식을 붙인다(LandingStory). 표식은 SCENES 와
 * 같은 판정(resolveScenes)에서 나오고 서버가 문구를 넘겼는지(withComposedScene)와는 따로다. 그래서 page 가 문구를
 * 거르지 않아도 구성 없는 장면에는 표식이 없고, 그 문구가 실리면 이 검사가 잡는다. 예전에는 SCENES 의 소스를
 * 정규식으로 읽었는데, 정의 모양이 바뀌면 깨지고 어긋남을 잡는 시험이 빌드에서 돌지 않았다.
 * 표식이 하나도 없으면(표식 이름을 바꿨거나 장면이 안 그려졌으면) 빈 목록이다. 모든 문구를 숨긴 것으로 보므로
 * 검사가 가장 엄격해지는 쪽으로 실패한다. 첫 화면 파일이 없으면 check-draft-leak.mjs 가 멈춘다.
 *
 * 문구는 문자열 하나씩 찾는다(카드 제목, 본문, 기관, 설명 문단, 근거의 이름과 값). 12자 미만("270ms" 같은
 * 값)은 우연히 겹치기 쉬워 찾지 않는다. 첫 화면에 보이는 프로젝트의 scene 이나 발행된 문서에 이미 있는
 * 글자는 누출로 세지 않는다.
 */
import { MIN_PIECE, needleVariants } from './faq-leak.mjs'

/** 장면 표식을 읽는 첫 화면 산출물 */
export const LANDING_HTML = 'out/index.html'

/**
 * 첫 화면 HTML 에서 구성으로 그린 장면의 slug 를 뽑는다. 한 section 여는 태그 안에 data-scene-id 와
 * data-scene-composed 가 함께 있어야 센다. 소스가 아니라 렌더 결과를 읽으므로 SCENES 의 정의 모양과 무관하다.
 * 첫 화면의 글자(제목, 요약, 소개)는 React 가 이스케이프해 태그가 될 수 없고, 페이지 데이터(RSC payload)는
 * 태그 모양이 아니라서 표식을 흉내 내지 못한다
 * @param {string} html out/index.html 의 내용
 * @returns {string[]}
 */
export function composedSlugsFromLanding(html) {
  const slugs = []
  for (const [tag] of html.matchAll(/<section\b[^>]*>/g)) {
    if (!/\sdata-scene-composed(?=[\s=>/])/.test(tag)) continue
    const id = tag.match(/\sdata-scene-id="([^"]*)"/)?.[1]
    if (id) slugs.push(id)
  }
  return [...new Set(slugs)]
}

/**
 * 장면 문구가 숨겨진 프로젝트인지. draft 이거나 랜딩에서 뺐거나 장면 구성이 없는 것
 * @param {{slug: string, draft?: boolean, showOnLanding?: boolean}} project
 * @param {ReadonlySet<string>} composed 구성이 있는 slug(composedSlugsFromLanding)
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
 * @param {ReadonlySet<string>} composed 장면 구성이 있는 slug(composedSlugsFromLanding)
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
