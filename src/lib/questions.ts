import type { InterviewQuestion } from "@/data/interview-questions";

/**
 * 풀에서 질문 하나를 고른다.
 *
 * `excludeId`가 주어지면 그 질문은 후보에서 뺀다 — 새로고침 버튼을 눌렀는데
 * 같은 질문이 다시 나오면 버튼이 고장 난 것처럼 보이기 때문이다. 후보가 전부
 * 걸러지는 경우(풀 크기 1)에는 원래 풀로 되돌아간다.
 *
 * `random`을 주입받는 이유는 테스트 때문이다. Math.random을 직접 부르면
 * "제외가 실제로 동작하는가"를 확률에 기대서 확인할 수밖에 없다.
 */
export function pickQuestion(
  pool: readonly InterviewQuestion[],
  excludeId?: string,
  random: () => number = Math.random,
): InterviewQuestion | null {
  if (pool.length === 0) return null;

  const filtered = pool.filter((q) => q.id !== excludeId);
  const candidates = filtered.length > 0 ? filtered : pool;

  // random()이 1.0을 반환해도 범위를 벗어나지 않게 클램프한다.
  const index = Math.min(Math.floor(random() * candidates.length), candidates.length - 1);
  return candidates[index];
}
