import { describe, expect, it } from 'vitest'
import { isClipped, placeCiteCard } from './citeCard'

const vp = { width: 1280, height: 800 }

describe('placeCiteCard', () => {
  it('위쪽에 자리가 있으면 칩 위에 띄운다', () => {
    expect(placeCiteCard({ left: 100, top: 400, bottom: 420 }, vp)).toEqual({ left: 100, bottom: 800 - 400 + 6 })
  })

  it('위쪽에 자리가 없으면 칩 아래에 띄운다', () => {
    expect(placeCiteCard({ left: 100, top: 100, bottom: 120 }, vp)).toEqual({ left: 100, top: 126 })
  })

  it('오른쪽 끝의 칩은 카드가 화면 안에 들도록 왼쪽으로 당긴다', () => {
    expect(placeCiteCard({ left: 1270, top: 400, bottom: 420 }, vp).left).toBe(1280 - 300 - 8)
  })

  it('좁은 창에서도 왼쪽 가장자리를 넘지 않는다', () => {
    expect(placeCiteCard({ left: 2, top: 400, bottom: 420 }, { width: 280, height: 700 }).left).toBe(8)
  })

  it('창이 줄면 같은 칩이어도 다른 자리를 준다(다시 계산해야 하는 까닭)', () => {
    const chip = { left: 934, top: 400, bottom: 420 }
    expect(placeCiteCard(chip, vp).left).toBe(934)
    expect(placeCiteCard(chip, { width: 400, height: 700 }).left).toBe(92)
  })
})

describe('isClipped', () => {
  const box = { top: 100, bottom: 500 }
  it('영역 안의 칩은 가려지지 않았다', () => {
    expect(isClipped({ top: 200, bottom: 220 }, box)).toBe(false)
  })
  it('영역 위로 완전히 밀려난 칩은 가려졌다', () => {
    expect(isClipped({ top: 60, bottom: 80 }, box)).toBe(true)
  })
  it('영역 아래로 완전히 밀려난 칩은 가려졌다', () => {
    expect(isClipped({ top: 520, bottom: 540 }, box)).toBe(true)
  })
  it('일부만 걸친 칩은 가려지지 않았다', () => {
    expect(isClipped({ top: 90, bottom: 110 }, box)).toBe(false)
  })
  it('영역이 없으면 가려지지 않았다', () => {
    expect(isClipped({ top: 0, bottom: 10 }, null)).toBe(false)
  })
})
