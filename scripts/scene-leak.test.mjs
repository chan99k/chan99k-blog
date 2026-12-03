import { describe, expect, it } from 'vitest'
import { composedSceneSlugs, findSceneLeaks, isHiddenScene, sceneStrings } from './scene-leak.mjs'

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

describe('composedSceneSlugs', () => {
  it('줄임 표기와 따옴표 키를 읽는다', () => {
    const source = `import { giftify } from "./giftify";
/** 설명 { 중괄호 } */
export const SCENES: SceneRegistry = {
  giftify,
  // washfit,
  "some-slug": someSlug,
  'other': other,
  /* skipped: x, */
};`
    expect(composedSceneSlugs(source)).toEqual(['giftify', 'some-slug', 'other'])
  })
  it('빈 목록도 읽는다', () => {
    expect(composedSceneSlugs('export const SCENES: SceneRegistry = {};')).toEqual([])
  })
  it('SCENES 가 없으면 던진다', () => {
    expect(() => composedSceneSlugs('export const OTHER = {}')).toThrow(/SCENES/)
  })
  it('주석 안의 중괄호에서 끊기지 않는다', () => {
    expect(composedSceneSlugs('export const SCENES = {\n // 예: { washfit }\n giftify,\n washfit,\n}')).toEqual([
      'giftify',
      'washfit',
    ])
    expect(composedSceneSlugs('export const SCENES = {\n /* { later } */ giftify,\n}')).toEqual(['giftify'])
  })
  it('값에 객체 리터럴을 쓰면 던진다. 안쪽 키를 slug 로 읽지 않는다', () => {
    expect(() => composedSceneSlugs('export const SCENES = { giftify, washfit: { colors: c, Art }, later }')).toThrow(
      /읽지 못했다/,
    )
    expect(() => composedSceneSlugs('export const SCENES = { washfit: { Art, colors }, giftify }')).toThrow(/읽지 못했다/)
  })
  it('읽을 수 없는 항목(펼침, 계산된 키)이면 던진다. 조용히 빼지 않는다', () => {
    expect(() => composedSceneSlugs('export const SCENES = { ...more, giftify }')).toThrow(/읽지 못했다/)
    expect(() => composedSceneSlugs('export const SCENES = { [key]: x }')).toThrow(/읽지 못했다/)
  })
})
