import { describe, expect, it } from 'vitest'
import { chatBlurStep, chatLayerStep, dismissOnEscape } from './escapeLayer'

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

describe('chatLayerStep (ChatBar capture 단계)', () => {
  it('출처 패널이 열려 있으면 패널부터, 그다음 대화창을 닫는다', () => {
    expect(chatLayerStep({ source: {}, expanded: true })).toBe('closeSource')
    expect(chatLayerStep({ source: null, expanded: true })).toBe('collapse')
  })
  it('닫을 겹이 없으면 아무것도 하지 않는다 (Esc 는 레일로 내려간다)', () => {
    expect(chatLayerStep(idle)).toBe('none')
  })
})

describe('chatBlurStep (ChatBar bubble 단계)', () => {
  it('다른 겹이 쓴 Esc 는 건너뛴다 — 입력 칸에 포커스가 있어도 blur 하지 않는다', () => {
    expect(chatBlurStep(true, true)).toBe('skip')
  })
  it('쓰이지 않은 Esc 는 입력 칸 포커스를 푼다', () => {
    expect(chatBlurStep(false, true)).toBe('blur')
    expect(chatBlurStep(false, false)).toBe('none')
  })
})

describe('Esc 한 번에 한 겹 — 전파 순서 (capture -> document -> bubble)', () => {
  /** window capture(ChatBar 겹) -> document(레일) -> window bubble(blur) 순서를 그대로 밟는다 */
  function press(opts: {
    railOpen: boolean
    source?: boolean
    expanded?: boolean
    inputFocused?: boolean
  }) {
    const e = keydown('Escape')
    const log: string[] = []
    const step = chatLayerStep({ source: opts.source ? {} : null, expanded: !!opts.expanded })
    if (step === 'closeSource') {
      e.preventDefault()
      log.push('출처 패널 닫힘')
    } else if (step === 'collapse') {
      e.preventDefault()
      log.push('대화창 닫힘')
    }
    if (opts.railOpen) dismissOnEscape(e, () => log.push('레일 접힘'))
    if (chatBlurStep(e.defaultPrevented, !!opts.inputFocused) === 'blur') log.push('입력 칸 blur')
    return log
  }
  it('레일 + 대화창: 대화창이 먼저, 그다음 레일', () => {
    expect(press({ railOpen: true, expanded: true })).toEqual(['대화창 닫힘'])
    expect(press({ railOpen: true })).toEqual(['레일 접힘'])
  })
  it('레일 + 대화창 + 패널: 패널, 대화창, 레일 순으로 한 번에 하나씩', () => {
    expect(press({ railOpen: true, source: true, expanded: true })).toEqual(['출처 패널 닫힘'])
    expect(press({ railOpen: true, expanded: true })).toEqual(['대화창 닫힘'])
    expect(press({ railOpen: true })).toEqual(['레일 접힘'])
  })
  it('각 단독: 레일만, 대화창만, 패널(+대화창)만', () => {
    expect(press({ railOpen: true, inputFocused: true })).toEqual(['레일 접힘'])
    expect(press({ railOpen: false, expanded: true, inputFocused: true })).toEqual(['대화창 닫힘'])
    expect(press({ railOpen: false, source: true, expanded: true })).toEqual(['출처 패널 닫힘'])
  })
  it('닫을 겹이 모두 없으면 입력 칸 blur', () => {
    expect(press({ railOpen: false, inputFocused: true })).toEqual(['입력 칸 blur'])
  })
})
