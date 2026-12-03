import { describe, expect, it } from 'vitest'
import { focusAfterCollapse, focusAfterExpand, spotOf, viaOfClick } from './railFocus'

describe('viaOfClick', () => {
  it('detail 0 은 키보드, 그 밖은 포인터', () => {
    expect(viaOfClick(0)).toBe('keyboard')
    expect(viaOfClick(1)).toBe('pointer')
    expect(viaOfClick(2)).toBe('pointer')
  })
})

describe('spotOf', () => {
  const body = { contains: () => true } as unknown as Element
  const inRail = {} as Element
  const outside = {} as Element
  const rail = { contains: (n: Element) => n === inRail } as unknown as Element

  it('포커스 요소가 없거나 body 면 body', () => {
    expect(spotOf(null, body, rail)).toBe('body')
    expect(spotOf(body, body, rail)).toBe('body')
  })
  it('레일 안이면 rail, 밖이면 elsewhere', () => {
    expect(spotOf(inRail, body, rail)).toBe('rail')
    expect(spotOf(outside, body, rail)).toBe('elsewhere')
  })
})

describe('focusAfterCollapse', () => {
  it('키보드로 접고 포커스가 레일 안이나 body 에 있으면 손잡이로 돌려준다', () => {
    expect(focusAfterCollapse('keyboard', 'rail')).toBe('handle')
    expect(focusAfterCollapse('keyboard', 'body')).toBe('handle')
  })
  it('레일 밖(채팅 입력 칸 등)에 포커스가 있으면 손잡이로 옮기지 않고 그 자리에 둔다', () => {
    expect(focusAfterCollapse('keyboard', 'elsewhere')).toBeNull()
  })
  it('마우스로 접으면 옮기지 않는다', () => {
    expect(focusAfterCollapse('pointer', 'rail')).toBeNull()
    expect(focusAfterCollapse('pointer', 'body')).toBeNull()
  })
})

describe('focusAfterExpand', () => {
  it('키보드로 폈을 때만 레일로 보낸다', () => {
    expect(focusAfterExpand('keyboard')).toBe('rail')
    expect(focusAfterExpand('pointer')).toBeNull()
  })
})
