/** 번호 칩의 호버 카드를 어디에 띄울지 정한다(Answer.tsx). DOM 없이 사각형만 받는다 */

export type Box = { left: number; top: number; right: number; bottom: number };
export type CardPlacement = { left: number; top?: number; bottom?: number };

/** globals.css 의 `.chat-cite-card` 폭(300px)과 화면 가장자리 여백(8px) */
const CARD_WIDTH = 300;
const EDGE = 8;
const GAP = 6;
/** 칩 위에 이만큼 자리가 있으면 위에, 없으면 아래에 띄운다 */
const ROOM_ABOVE = 190;

/**
 * 칩의 사각형으로 카드 자리를 구한다. 스크롤과 창 크기 변경 때마다 다시 부른다.
 * 칩이 대화창(clip) 밖으로 스크롤돼 안 보이거나 화면 밖이면 null 이다. 그때는 카드를 띄우지 않는다.
 */
export function placeCiteCard(
  chip: Box,
  viewport: { width: number; height: number },
  clip?: Box,
): CardPlacement | null {
  if (clip && (chip.bottom <= clip.top || chip.top >= clip.bottom)) return null;
  if (chip.bottom <= 0 || chip.top >= viewport.height) return null;
  const left = Math.max(EDGE, Math.min(chip.left, viewport.width - CARD_WIDTH - EDGE));
  return chip.top > ROOM_ABOVE
    ? { left, bottom: viewport.height - chip.top + GAP }
    : { left, top: chip.bottom + GAP };
}
