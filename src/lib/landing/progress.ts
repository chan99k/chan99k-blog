/**
 * 스크롤 위치에서 장면의 진행도를 구하는 순수 계산. DOM 을 읽지 않는다.
 * 좌표는 모두 문서 맨 위 기준이고, 측정은 호출하는 쪽이 한다.
 */

export type Box = { top: number; height: number };

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/**
 * 장면 하나의 스크롤 진행도(0 에서 1).
 * 장면은 화면 높이의 몇 배 되는 영역이고 그 안의 무대가 화면에 붙어 있다. 영역의 맨 위가
 * 화면 맨 위에 닿는 순간이 0 이고, 영역의 맨 아래가 화면 맨 아래에 닿는 순간이 1 이다.
 * 영역이 화면보다 짧으면(움직임을 줄인 펼친 모습) 늘 1 이다. 모든 내용이 보여야 하기 때문이다.
 */
export function sceneProgress(box: Box, scrollY: number, viewportHeight: number): number {
  const span = box.height - viewportHeight;
  if (span <= 0) return 1;
  return clamp01((scrollY - box.top) / span);
}

/** 진행도 p 를 start 에서 start+length 사이의 0 에서 1 로 바꾼다. 장면 안의 단계(끈, 뚜껑, 선물, 편지)를 나눌 때 쓴다 */
export function phase(progress: number, start: number, length: number): number {
  if (length <= 0) return progress >= start ? 1 : 0;
  return clamp01((progress - start) / length);
}

/** 화면 가운데(문서 좌표 y)에 걸린 장면의 번호. 어느 장면에도 걸리지 않으면 -1 */
export function activeSceneIndex(boxes: readonly Box[], y: number): number {
  return boxes.findIndex((box) => y >= box.top && y < box.top + box.height);
}

/**
 * 배경 빛이 쓰는 "장면 사이의 위치". 정수 i 는 i 번째 장면의 가운데이고, 장면과 장면 사이에서는
 * 소수로 이어진다. 화면 가운데가 장면 안을 지나는 비율 t 로 `i + t - 0.5` 를 쓴다.
 */
export function scenePosition(boxes: readonly Box[], y: number): number {
  if (boxes.length === 0) return 0;
  let i = boxes.findIndex((box) => y < box.top + box.height);
  if (i < 0) i = boxes.length - 1;
  const t = clamp01((y - boxes[i].top) / Math.max(1, boxes[i].height));
  return Math.max(0, Math.min(boxes.length - 1, i + t - 0.5));
}
