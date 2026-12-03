import { describe, expect, it } from 'vitest'
import { findSceneLeaks, isHiddenScene, sceneStrings } from './scene-leak.mjs'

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
    expect(isHiddenScene(project({ draft: true }))).toBe(true)
    expect(isHiddenScene(project({ showOnLanding: false }))).toBe(true)
    expect(isHiddenScene(project({}))).toBe(false)
  })
})

describe('findSceneLeaks', () => {
  it('draft 프로젝트의 문구가 산출물에 있으면 잡는다', () => {
    const leaks = findSceneLeaks([project({ draft: true })], [file('<p>숨겨야 하는 카드의 본문입니다.</p>')])
    expect(leaks).toHaveLength(1)
    expect(leaks[0]).toContain('scene:x')
  })
  it('showOnLanding 이 false 인 프로젝트의 문구도 잡는다', () => {
    expect(findSceneLeaks([project({ showOnLanding: false })], [file('숨겨야 하는 카드의 제목입니다')])).toHaveLength(1)
  })
  it('RSC 페이로드(JSON 이스케이프)에 실려도 잡는다', () => {
    const body = `self.__next_f.push([1,"${JSON.stringify('숨겨야 하는 장면의 설명 문단입니다.').slice(1, -1)}"])`
    expect(findSceneLeaks([project({ draft: true })], [file(body)])).toHaveLength(1)
  })
  it('보이는 프로젝트의 문구는 누출이 아니다', () => {
    expect(findSceneLeaks([project({})], [file('숨겨야 하는 카드의 본문입니다.')])).toEqual([])
  })
  it('숨긴 프로젝트의 글자가 보이는 프로젝트에도 있으면 누출로 세지 않는다', () => {
    const shown = project({ slug: 'y' })
    expect(findSceneLeaks([project({ draft: true }), shown], [file('숨겨야 하는 카드의 본문입니다.')])).toEqual([])
  })
  it('발행된 문서에 이미 있는 글자는 누출로 세지 않는다', () => {
    expect(
      findSceneLeaks([project({ draft: true })], [file('숨겨야 하는 카드의 본문입니다.')], ['숨겨야 하는 카드의 본문입니다.']),
    ).toEqual([])
  })
  it('산출물에 없으면 통과한다', () => {
    expect(findSceneLeaks([project({ draft: true })], [file('아무 상관 없는 글')])).toEqual([])
  })
})
