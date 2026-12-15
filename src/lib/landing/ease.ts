import { clamp01 } from "./progress";

/**
 * 장면 그림이 쓰는 이징. 단계 값(0 에서 1)을 받아 움직임의 빠르기를 바꾼다. 스크롤에 묶인 값이라
 * 시간이 아니라 진행도로 계산하고, 같은 입력에는 늘 같은 값을 낸다(서버 렌더와 움직임 줄임에서 같은 그림).
 */

/** 처음에 빠르고 끝에서 천천히 멈춘다 */
export function easeOutCubic(t: number): number {
  return 1 - (1 - clamp01(t)) ** 3;
}

/** 천천히 시작해 가운데서 빠르고 끝에서 천천히 멈춘다 */
export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
}

/** 끝에서 살짝 넘쳤다가 돌아온다(스프링 느낌). overshoot 가 클수록 더 넘친다. 0 과 1 에서는 정확히 0 과 1 이다 */
export function easeOutBack(t: number, overshoot = 1.7): number {
  const x = clamp01(t) - 1;
  return 1 + (overshoot + 1) * x ** 3 + overshoot * x ** 2;
}
