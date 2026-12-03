import { describe, expect, it } from 'vitest'
import { chatEscapeStep, dismissOnEscape } from './escapeLayer'

/** 필요한 만큼만 흉내 낸 keydown. preventDefault 가 defaultPrevented 를 세운다 */
function keydown(key: string) {
  const e = {
    key,
    defaultPrevented: false,
    preventDefault() {
      e.defaultPrevented = true
    },
  }
  return e
}

const idle = { source: null, expanded: false }

describe('dismissOnEscape (useDismiss 쪽)', () => {
  it('Esc 면 닫고 이벤트에 표시한다', () => {
    const e = keydown('Escape')
    let closed = 0
    expect(dismissOnEscape(e, () => closed++)).toBe(true)
    expect(closed).toBe(1)
    expect(e.defaultPrevented).toBe(true)
  })
  it('Esc 가 아니면 닫지도 표시하지도 않는다', () => {
    const e = keydown('a')
    let closed = 0
    expect(dismissOnEscape(e, () => closed++)).toBe(false)
    expect(closed).toBe(0)
    expect(e.defaultPrevented).toBe(false)
  })
  it('이미 다른 겹이 쓴 Esc 는 닫지 않는다 (겹친 useDismiss 가 한 겹씩 닫힌다)', () => {
    const e = keydown('Escape')
    let first = 0
    let second = 0
    dismissOnEscape(e, () => first++)
    dismissOnEscape(e, () => second++)
    expect([first, second]).toEqual([1, 0])
  })
})

describe('chatEscapeStep (ChatBar 쪽)', () => {
  it('다른 겹이 쓴 Esc 는 건너뛴다 — 입력 칸에 포커스가 있어도 blur 하지 않는다', () => {
    expect(chatEscapeStep(true, idle, true)).toBe('skip')
    expect(chatEscapeStep(true, { source: {}, expanded: true }, true)).toBe('skip')
  })
  it('쓰이지 않은 Esc 는 출처 패널, 대화창, blur 순으로 한 겹씩 처리한다', () => {
    expect(chatEscapeStep(false, { source: {}, expanded: true }, true)).toBe('closeSource')
    expect(chatEscapeStep(false, { source: null, expanded: true }, true)).toBe('collapse')
    expect(chatEscapeStep(false, idle, true)).toBe('blur')
    expect(chatEscapeStep(false, idle, false)).toBe('none')
  })
})

describe('레일 펴짐 + 입력 칸 Esc (document -> window 전파 순서)', () => {
  /** input 의 keydown 이 document 리스너들을 거쳐 window 리스너로 올라가는 순서를 그대로 밟는다 */
  function press(opts: { railOpen: boolean; inputFocused: boolean }) {
    const e = keydown('Escape')
    const log: string[] = []
    // document 단계: useDismiss(레일). 레일이 펴져 있을 때만 걸려 있다
    if (opts.railOpen) dismissOnEscape(e, () => log.push('rail 접힘'))
    // window 단계: ChatBar
    const step = chatEscapeStep(e.defaultPrevented, idle, opts.inputFocused)
    if (step === 'blur') log.push('입력 칸 blur')
    return log
  }
  it('레일이 펴져 있으면 레일만 접히고 입력 칸은 blur 되지 않는다', () => {
    expect(press({ railOpen: true, inputFocused: true })).toEqual(['rail 접힘'])
  })
  it('그다음 Esc 는 기존대로 입력 칸을 blur 한다', () => {
    expect(press({ railOpen: false, inputFocused: true })).toEqual(['입력 칸 blur'])
  })
})
