/**
 * 답의 숫자 확인(C9K-432). 모델이 숫자를 지어내면 피해가 가장 크다(ADR-045 기각 항목의 수치 타일과 같은 이유).
 * 답에 나온 숫자가 인용한 문단이나 질문에 그대로 있는지 본다. 없으면 "확인 필요"로 표시한다.
 * 문장 단위가 아니라 답 전체 단위로 본다. 인용한 문단 어디에도 없는 숫자만 걸린다.
 */

const NUMBER = /\d[\d,]*(?:\.\d+)?/g;

/** 쉼표를 걷고 앞의 0 과 소수점 끝의 0 을 정리한다. "1,000" 과 "1000" 을 같게 본다 */
function normalize(raw: string): string {
  const plain = raw.replace(/,/g, "");
  const [int, frac] = plain.split(".");
  const i = int.replace(/^0+(?=\d)/, "");
  const f = frac?.replace(/0+$/, "");
  return f ? `${i}.${f}` : i;
}

export function numbersIn(text: string): string[] {
  return [...text.matchAll(NUMBER)].map((m) => normalize(m[0].replace(/,$/, "")));
}

/**
 * 근거에서 찾지 못한 숫자들(답에 나온 순서, 중복 없음). 한 자리 숫자는 세지 않는다.
 * "두 가지", "1. 첫째" 같은 순서 표시가 대부분이라 걸면 거의 모든 답이 표시된다.
 */
export function uncheckedNumbers(answer: string, evidence: readonly string[]): string[] {
  const known = new Set(evidence.flatMap(numbersIn));
  const out: string[] = [];
  for (const n of numbersIn(answer)) {
    if (n.replace(".", "").length < 2) continue;
    if (!known.has(n) && !out.includes(n)) out.push(n);
  }
  return out;
}
