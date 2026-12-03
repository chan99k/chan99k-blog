import { describe, expect, it } from 'vitest'
import { claimEscape, isEscapeClaimed } from './escapeLayer'

const esc = () => new Event('keydown', { cancelable: true })

describe('escapeLayer', () => {
  it('아무도 쓰지 않은 Esc 는 쓰이지 않은 것으로 읽힌다', () => {
    expect(isEscapeClaimed(esc())).toBe(false)
  })
  it('claimEscape 한 Esc 는 쓰인 것으로 읽힌다', () => {
    const e = esc()
    claimEscape(e)
    expect(isEscapeClaimed(e)).toBe(true)
  })
  it('같은 이벤트를 받는 쪽이면 등록 순서와 무관하게 읽는다', () => {
    for (const claimFirst of [true, false]) {
      const target = new EventTarget()
      const seen: boolean[] = []
      const claimer = (e: Event) => claimEscape(e)
      const reader = (e: Event) => seen.push(isEscapeClaimed(e))
      if (claimFirst) { target.addEventListener('keydown', claimer); target.addEventListener('keydown', reader) }
      else { target.addEventListener('keydown', reader); target.addEventListener('keydown', claimer) }
      target.dispatchEvent(esc())
      // 등록 순서가 반대면 읽는 쪽이 먼저 받는다 — 그래서 호출부는 전파 단계(document -> window)로 순서를 보장한다
      expect(seen).toEqual([claimFirst])
    }
  })
})
