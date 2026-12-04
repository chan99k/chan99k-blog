import { describe, expect, it } from 'vitest'
import {
  chatBlurStep,
  chatLayerStep,
  dismissOnEscape,
  installChatEscape,
  isAboveChatOpen,
  registerAboveChat,
} from './escapeLayer'

/** 필요한 만큼만 흉내 낸 keydown. preventDefault 가 defaultPrevented 를 세운다 */
function keydown(key: string, repeat = false) {
  const e = {
    key,
    repeat,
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
  it('다른 겹이 쓴 Esc 는 건너뛴다. 입력 칸에 포커스가 있어도 blur 하지 않는다', () => {
    expect(chatBlurStep(true, true)).toBe('skip')
  })
  it('쓰이지 않은 Esc 는 입력 칸 포커스를 푼다', () => {
    expect(chatBlurStep(false, true)).toBe('blur')
    expect(chatBlurStep(false, false)).toBe('none')
  })
})

describe('Esc 한 번에 한 겹, 전파 순서 (capture -> document -> bubble)', () => {
  /** window capture(ChatBar 겹) -> document(레일) -> window bubble(blur) 순서를 그대로 밟는다 */
  function press(opts: {
    railOpen: boolean
    source?: boolean
    expanded?: boolean
    inputFocused?: boolean
    menu?: boolean
  }) {
    const e = keydown('Escape')
    const log: string[] = []
    const step = chatLayerStep({ source: opts.source ? {} : null, expanded: !!opts.expanded }, !!opts.menu)
    if (step === 'closeSource') {
      e.preventDefault()
      log.push('출처 패널 닫힘')
    } else if (step === 'collapse') {
      e.preventDefault()
      log.push('대화창 닫힘')
    }
    // document 단계: 위 겹(소유자 메뉴)이 먼저, 레일은 그다음
    if (opts.menu) dismissOnEscape(e, () => log.push('소유자 메뉴 닫힘'))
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

describe('대화창 위에 뜬 겹 (소유자 메뉴, 겹친 패널)', () => {
  function press(opts: { menu: boolean; expanded: boolean; source?: boolean; railOpen?: boolean }) {
    const e = keydown('Escape')
    const log: string[] = []
    const step = chatLayerStep({ source: opts.source ? {} : null, expanded: opts.expanded }, opts.menu)
    if (step !== 'none') {
      e.preventDefault()
      log.push(step)
    }
    if (opts.menu) dismissOnEscape(e, () => log.push('메뉴 닫힘'))
    if (opts.railOpen) dismissOnEscape(e, () => log.push('레일 접힘'))
    return log
  }
  it('메뉴가 열려 있으면 대화창이 아니라 메뉴가 먼저 닫힌다', () => {
    expect(press({ menu: true, expanded: true })).toEqual(['메뉴 닫힘'])
  })
  it('출처 패널과 대화창이 있어도 메뉴가 먼저다. 메뉴가 닫히면 패널, 대화창, 레일 순이다', () => {
    expect(press({ menu: true, expanded: true, source: true, railOpen: true })).toEqual(['메뉴 닫힘'])
    expect(press({ menu: false, expanded: true, source: true, railOpen: true })).toEqual(['closeSource'])
    expect(press({ menu: false, expanded: true, railOpen: true })).toEqual(['collapse'])
    expect(press({ menu: false, expanded: false, railOpen: true })).toEqual(['레일 접힘'])
  })
  it('등록부는 열린 겹을 센다. 같은 해제 함수를 두 번 불러도 한 번만 센다', () => {
    expect(isAboveChatOpen()).toBe(false)
    const a = registerAboveChat()
    const b = registerAboveChat()
    expect(isAboveChatOpen()).toBe(true)
    a()
    a()
    expect(isAboveChatOpen()).toBe(true)
    b()
    expect(isAboveChatOpen()).toBe(false)
  })
})

describe('키 반복', () => {
  it('반복되는 Esc 는 useDismiss 가 닫지 않는다', () => {
    const e = keydown('Escape', true)
    let closed = 0
    expect(dismissOnEscape(e, () => closed++)).toBe(false)
    expect(closed).toBe(0)
    expect(e.defaultPrevented).toBe(false)
  })
  it('반복되는 Esc 는 입력 칸 blur 도 하지 않는다', () => {
    expect(chatBlurStep(false, true, true)).toBe('skip')
  })
})

describe('installChatEscape (리스너 등록 단계)', () => {
  type Listener = (e: ReturnType<typeof keydown>) => void
  /** addEventListener 에 넘긴 단계를 기록하는 가짜 window */
  function fakeWindow() {
    const added: { fn: Listener; capture: boolean }[] = []
    const removed: { fn: Listener; capture: boolean }[] = []
    const win = {
      addEventListener: (_t: 'keydown', fn: Listener, capture?: boolean) => added.push({ fn, capture: capture === true }),
      removeEventListener: (_t: 'keydown', fn: Listener, capture?: boolean) =>
        removed.push({ fn, capture: capture === true }),
    }
    return { win: win as unknown as Parameters<typeof installChatEscape>[0], added, removed }
  }
  function setup(conv: { source: unknown; expanded: boolean }, inputFocused = true) {
    const log: string[] = []
    const w = fakeWindow()
    const off = installChatEscape(w.win, {
      conversation: () => conv,
      closeSource: () => log.push('패널'),
      collapse: () => log.push('대화창'),
      inputFocused: () => inputFocused,
      blur: () => log.push('blur'),
    })
    /** window capture -> (document: 주어진 함수) -> window bubble 순으로 보낸다 */
    const press = (e: ReturnType<typeof keydown>, document?: () => void) => {
      const capture = w.added.find((l) => l.capture)!.fn
      const bubble = w.added.find((l) => !l.capture)!.fn
      capture(e)
      document?.()
      bubble(e)
    }
    return { log, w, off, press }
  }

  it('하나는 capture, 하나는 bubble 로 건다 (bubble 로 되돌리면 실패한다)', () => {
    const { w } = setup(idle)
    expect(w.added.map((l) => l.capture).sort()).toEqual([false, true])
  })
  it('capture 리스너는 레일(document)보다 먼저 닫고, 그 뒤 레일은 건너뛴다', () => {
    const { log, press } = setup({ source: null, expanded: true })
    const e = keydown('Escape')
    press(e, () => dismissOnEscape(e, () => log.push('레일')))
    expect(log).toEqual(['대화창'])
  })
  it('닫을 겹이 없으면 레일이 닫고 blur 는 건너뛴다', () => {
    const { log, press } = setup(idle)
    const e = keydown('Escape')
    press(e, () => dismissOnEscape(e, () => log.push('레일')))
    expect(log).toEqual(['레일'])
  })
  it('위 겹(메뉴)이 열려 있으면 capture 가 양보한다', () => {
    const { log, press } = setup({ source: null, expanded: true })
    const off = registerAboveChat()
    const e = keydown('Escape')
    press(e, () => dismissOnEscape(e, () => log.push('메뉴')))
    off()
    expect(log).toEqual(['메뉴'])
  })
  it('반복 Esc 는 아무 겹도 닫지 않는다', () => {
    const { log, press } = setup({ source: {}, expanded: true })
    press(keydown('Escape', true))
    expect(log).toEqual([])
  })
  it('해제하면 두 리스너를 같은 단계로 뗀다', () => {
    const { w, off } = setup(idle)
    off()
    expect(w.removed.map((l) => l.capture).sort()).toEqual([false, true])
  })
})
