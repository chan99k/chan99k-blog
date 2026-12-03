/**
 * 출처 번호 칩의 호버 카드 위치(C9K-428). 카드는 position:fixed 로 뜨므로 칩의 화면 좌표에서 정한다.
 * 칩이 움직이거나(대화창 스크롤) 창 크기가 바뀌면 다시 불러야 한다.
 */

export const CITE_CARD_WIDTH = 300
/** 화면 가장자리에서 띄우는 간격 */
const EDGE = 8
/** 카드가 위로 뜨려면 칩 위에 필요한 높이 */
const ROOM_ABOVE = 190
const GAP = 6

export interface ChipRect {
  left: number
  top: number
  bottom: number
}

export interface CardPlacement {
  left: number
  top?: number
  bottom?: number
}

/** 위쪽에 자리가 있으면 칩 위에, 없으면 아래에 띄운다. 좌우는 화면 안으로 끌어 넣는다 */
export function placeCiteCard(chip: ChipRect, viewport: { width: number; height: number }): CardPlacement {
  const left = Math.max(EDGE, Math.min(chip.left, viewport.width - CITE_CARD_WIDTH - EDGE))
  return chip.top > ROOM_ABOVE
    ? { left, bottom: viewport.height - chip.top + GAP }
    : { left, top: chip.bottom + GAP }
}

/**
 * 칩이 자기를 가둔 스크롤 영역 밖으로 나갔는가. 나갔으면 카드만 허공에 남지 않게 접는다.
 * 영역이 없으면(대화창 밖에서 쓰면) 가려지지 않은 것으로 본다.
 * 대화창은 세로로만 스크롤하지만(긴 글자는 줄바꿈된다) 가로도 함께 본다. 가로 스크롤이 생기는 날 카드가 허공에 남지 않게 한다.
 */
export function isClipped(
  chip: { top: number; bottom: number; left: number; right: number },
  box: { top: number; bottom: number; left: number; right: number } | null,
): boolean {
  if (!box) return false
  return chip.bottom <= box.top || chip.top >= box.bottom || chip.right <= box.left || chip.left >= box.right
}

/** 같은 자리인가. 스크롤 이벤트마다 같은 자리를 새 객체로 넣어 다시 그리지 않게 한다 */
export function samePlacement(a: CardPlacement | null, b: CardPlacement | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.left === b.left && a.top === b.top && a.bottom === b.bottom
}

/**
 * 출처 패널을 Esc 로 닫은 뒤 포커스. 키보드로 열었으면 칩으로 돌려주고 카드도 뜬다(칩의 포커스 동작 그대로).
 * 마우스로 열었으면 칩으로 돌려주되 카드는 띄우지 않는다. 마우스는 칩을 누르기만 했고 카드를 부른 적이 없다.
 * 칩이 사라졌으면 돌려줄 곳이 없다.
 */
export function focusAfterSourceClose(openedByKeyboard: boolean, triggerConnected: boolean): 'chip' | 'chip-quiet' | null {
  if (!triggerConnected) return null
  return openedByKeyboard ? 'chip' : 'chip-quiet'
}
