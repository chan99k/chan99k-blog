import { phase } from "./progress";

/**
 * 장면의 단계. 모든 장면이 같은 문법으로 움직이도록 진행도를 네 단계로 나눈다.
 * Giftify 에서는 끈이 풀리고(a), 뚜껑이 열리고(b), 선물이 튀어나오고(c), 편지지가 나온다(d).
 * 다른 장면의 그림도 같은 네 단계에 맞춘다. 구간은 앞 단계가 끝나는 곳에서 다음이 시작한다.
 */
export const STAGE_PHASES = {
  a: { start: 0.04, length: 0.2 },
  b: { start: 0.24, length: 0.18 },
  c: { start: 0.42, length: 0.18 },
  d: { start: 0.58, length: 0.26 },
} as const;

export type StagePhases = { a: number; b: number; c: number; d: number };

export function stagePhases(progress: number): StagePhases {
  const f = (key: keyof typeof STAGE_PHASES) => phase(progress, STAGE_PHASES[key].start, STAGE_PHASES[key].length);
  return { a: f("a"), b: f("b"), c: f("c"), d: f("d") };
}
