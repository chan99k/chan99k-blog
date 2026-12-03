import { describe, expect, it } from 'vitest'
import { focusAfterSourceClose, isClipped, placeCiteCard, samePlacement } from './citeCard'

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
  const box = { top: 100, bottom: 500, left: 50, right: 450 }
  const chip = (top: number, bottom: number, left = 100, right = 120) => ({ top, bottom, left, right })
  it('영역 안의 칩은 가려지지 않았다', () => {
    expect(isClipped(chip(200, 220), box)).toBe(false)
  })
  it('영역 위로 완전히 밀려난 칩은 가려졌다', () => {
    expect(isClipped(chip(60, 80), box)).toBe(true)
  })
  it('영역 아래로 완전히 밀려난 칩은 가려졌다', () => {
    expect(isClipped(chip(520, 540), box)).toBe(true)
  })
  it('영역 옆으로 완전히 밀려난 칩도 가려졌다', () => {
    expect(isClipped(chip(200, 220, 10, 30), box)).toBe(true)
    expect(isClipped(chip(200, 220, 460, 480), box)).toBe(true)
  })
  it('일부만 걸친 칩은 가려지지 않았다', () => {
    expect(isClipped(chip(90, 110), box)).toBe(false)
    expect(isClipped(chip(200, 220, 40, 60), box)).toBe(false)
  })
  it('영역이 없으면 가려지지 않았다', () => {
    expect(isClipped(chip(0, 10), null)).toBe(false)
  })
})

describe('samePlacement', () => {
  it('값이 같으면 다른 객체여도 같은 자리다', () => {
    expect(samePlacement({ left: 8, bottom: 100 }, { left: 8, bottom: 100 })).toBe(true)
    expect(samePlacement({ left: 8, top: 40 }, { left: 8, top: 40 })).toBe(true)
  })
  it('좌표가 하나라도 다르면 다른 자리다', () => {
    expect(samePlacement({ left: 8, bottom: 100 }, { left: 9, bottom: 100 })).toBe(false)
    expect(samePlacement({ left: 8, bottom: 100 }, { left: 8, bottom: 101 })).toBe(false)
  })
  it('위로 뜨는 자리와 아래로 뜨는 자리는 다르다', () => {
    expect(samePlacement({ left: 8, bottom: 100 }, { left: 8, top: 100 })).toBe(false)
  })
  it('접힘(null)끼리는 같고, 접힘과 자리는 다르다', () => {
    expect(samePlacement(null, null)).toBe(true)
    expect(samePlacement(null, { left: 8, top: 1 })).toBe(false)
    expect(samePlacement({ left: 8, top: 1 }, null)).toBe(false)
  })
})

describe('focusAfterSourceClose', () => {
  it('키보드로 연 패널은 칩으로 돌려주고 카드도 띄운다', () => {
    expect(focusAfterSourceClose(true, true)).toBe('chip')
  })
  it('마우스로 연 패널은 칩으로 돌려주되 카드는 띄우지 않는다', () => {
    expect(focusAfterSourceClose(false, true)).toBe('chip-quiet')
  })
  it('칩이 사라졌으면 돌려줄 곳이 없다', () => {
    expect(focusAfterSourceClose(true, false)).toBeNull()
    expect(focusAfterSourceClose(false, false)).toBeNull()
  })
})
