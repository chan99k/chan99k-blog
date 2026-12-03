import { describe, expect, it } from 'vitest'
import { composedSlugsFromLanding, findSceneLeaks, isHiddenScene, sceneStrings } from './scene-leak.mjs'

const scene = {
  host: '어떤 부트캠프 과정 이름',
  paragraphs: ['숨겨야 하는 장면의 설명 문단입니다.'],
  brags: [
    {
      id: 'a',
      tag: '구조',
      title: '숨겨야 하는 카드의 제목입니다',
      body: '숨겨야 하는 카드의 본문입니다.',
      evidence: { kind: 'bars', rows: [{ label: '숨겨야 하는 막대의 이름', value: 10, display: '270ms' }] },
    },
  ],
}
const project = (over) => ({ slug: 'x', draft: false, showOnLanding: true, scene, ...over })
const file = (body, path = 'out/index.html') => ({ path, body })
// 구성이 있는 slug. 기본 픽스처(x)와 보이는 프로젝트 픽스처(y)는 구성이 있다
const composed = new Set(['x', 'y'])
const find = (projects, files, docTexts) => findSceneLeaks(projects, files, composed, docTexts)

describe('sceneStrings', () => {
  it('화면에 나가는 글자만 모은다', () => {
    const all = sceneStrings(scene)
    expect(all).toContain('숨겨야 하는 카드의 제목입니다')
    expect(all).toContain('270ms')
    expect(all).not.toContain('a')
  })
  it('scene 이 없으면 빈 목록이다', () => {
    expect(sceneStrings(undefined)).toEqual([])
  })
})

describe('isHiddenScene', () => {
  it('draft 이거나 랜딩에서 뺀 프로젝트가 숨겨진 것이다', () => {
    expect(isHiddenScene(project({ draft: true }), composed)).toBe(true)
    expect(isHiddenScene(project({ showOnLanding: false }), composed)).toBe(true)
    expect(isHiddenScene(project({}), composed)).toBe(false)
  })
  it('장면 구성이 없는 프로젝트도 숨겨진 것이다(C9K-447)', () => {
    expect(isHiddenScene(project({ slug: 'no-composition' }), composed)).toBe(true)
  })
})

describe('findSceneLeaks', () => {
  it('draft 프로젝트의 문구가 산출물에 있으면 잡는다', () => {
    const leaks = find([project({ draft: true })], [file('<p>숨겨야 하는 카드의 본문입니다.</p>')])
    expect(leaks).toHaveLength(1)
    expect(leaks[0]).toContain('scene:x')
  })
  it('showOnLanding 이 false 인 프로젝트의 문구도 잡는다', () => {
    expect(find([project({ showOnLanding: false })], [file('숨겨야 하는 카드의 제목입니다')])).toHaveLength(1)
  })
  it('RSC 페이로드(JSON 이스케이프)에 실려도 잡는다', () => {
    const body = `self.__next_f.push([1,"${JSON.stringify('숨겨야 하는 장면의 설명 문단입니다.').slice(1, -1)}"])`
    expect(find([project({ draft: true })], [file(body)])).toHaveLength(1)
  })
  it('보이는 프로젝트의 문구는 누출이 아니다', () => {
    expect(find([project({})], [file('숨겨야 하는 카드의 본문입니다.')])).toEqual([])
  })
  it('숨긴 프로젝트의 글자가 보이는 프로젝트에도 있으면 누출로 세지 않는다', () => {
    const shown = project({ slug: 'y' })
    expect(find([project({ draft: true }), shown], [file('숨겨야 하는 카드의 본문입니다.')])).toEqual([])
  })
  it('발행된 문서에 이미 있는 글자는 누출로 세지 않는다', () => {
    expect(
      find([project({ draft: true })], [file('숨겨야 하는 카드의 본문입니다.')], ['숨겨야 하는 카드의 본문입니다.']),
    ).toEqual([])
  })
  it('구성이 없는 프로젝트의 문구가 산출물에 있으면 잡는다(C9K-447)', () => {
    const body = `self.__next_f.push([1,"${JSON.stringify('숨겨야 하는 장면의 설명 문단입니다.').slice(1, -1)}"])`
    const leaks = find([project({ slug: 'no-composition' })], [file(body, 'out/index.txt')])
    expect(leaks).toHaveLength(1)
    expect(leaks[0]).toContain('scene:no-composition')
    expect(leaks[0]).toContain('장면 구성(SCENES)이 없는')
  })
  it('구성이 없는 프로젝트의 글자는 보이는 글자로 치지 않는다', () => {
    const uncomposed = project({ slug: 'no-composition' })
    expect(find([project({ draft: true }), uncomposed], [file('숨겨야 하는 카드의 본문입니다.')])).not.toEqual([])
  })
  it('산출물에 없으면 통과한다', () => {
    expect(find([project({ draft: true })], [file('아무 상관 없는 글')])).toEqual([])
  })
})

describe('composedSlugsFromLanding', () => {
  const section = (attrs) => `<section ${attrs} class="landing-scene">`
  it('표식이 붙은 장면의 slug 만 읽는다', () => {
    const html = [
      section('id="scene-giftify" data-scene-id="giftify" data-scene-composed=""'),
      section('id="scene-washfit" data-scene-id="washfit"'),
      section('data-scene-composed="" id="scene-later" data-scene-id="later"'),
    ].join('')
    expect(composedSlugsFromLanding(html)).toEqual(['giftify', 'later'])
  })
  it('표식이 없으면 빈 목록이다. 모든 문구를 숨긴 것으로 보는 가장 엄격한 쪽이다', () => {
    expect(composedSlugsFromLanding(section('data-scene-id="giftify"'))).toEqual([])
    expect(composedSlugsFromLanding('')).toEqual([])
  })
  it('다른 태그나 다른 section 의 표식을 섞지 않는다', () => {
    const html = `<div data-scene-composed="" data-scene-id="div-only"></div>${section('data-scene-composed=""')}${section('data-scene-id="x"')}`
    expect(composedSlugsFromLanding(html)).toEqual([])
  })
  it('이름이 비슷한 다른 속성을 표식으로 보지 않는다', () => {
    expect(composedSlugsFromLanding(section('data-scene-id="x" data-scene-composed-later=""'))).toEqual([])
  })
  it('이스케이프된 글자(본문에 적힌 태그 모양)는 표식이 아니다', () => {
    expect(composedSlugsFromLanding('<p>&lt;section data-scene-id="x" data-scene-composed=""&gt;</p>')).toEqual([])
  })
})
