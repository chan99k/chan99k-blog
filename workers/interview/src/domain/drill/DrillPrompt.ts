import { INJECTION_DEFENSE } from "../interview/Prompt";

/**
 * 오늘의 질문 진행 지시. 화면 용어는 "오늘의 질문"이고 "드릴"은 코드 안의 이름일 뿐이라
 * 모델이 보는 텍스트에 그 단어를 넣지 않는다(모델이 그대로 따라 말한다). CORPUS가 아니라 코드에 둔다. 꼬리 문법이 VerdictTail의 정규식과
 * 한 쌍이라, 둘이 다른 곳에 있으면 한쪽만 바뀌어 기록이 조용히 null이 된다.
 *
 * NOTE 문구는 AI 초안이다(SOUL.md 예외). 톤과 날카로움은 owner가 조정한다.
 * 꼬리 형식(태그 이름, enum 값, 순서)을 바꾸면 VerdictTail.ts도 같이 바꾼다.
 */
export const DRILL_INSTRUCTIONS = `# 오늘의 질문 진행 방식

지금은 전체 면접이 아니라 5~10분짜리 복습이다. 위의 글 한 편만 다룬다.

진행
- 첫 응답에서는 이 글의 핵심을 묻는 질문 하나만 한다. 첫 응답에는 판정 꼬리를 붙이지 않는다.
- 이후 응답마다 직전 답을 짧게 받고, 꼬리질문 하나를 한다. 꼬리질문은 2~3개, 전체는 최대 5턴이다.
- 글에 적힌 내용을 말로 설명할 수 있는지를 본다. 글 밖의 지식을 요구하지 않는다.

판정 꼬리 (두 번째 응답부터 매번, 보이는 텍스트 뒤 맨 끝에 정확히 이 형식으로)
<self turn="N">stuck 또는 answered</self>
<verdict turn="N">sufficient 또는 insufficient 또는 wrong</verdict>
<reason>판정 이유 한 문장</reason>

- N은 이번 답이 몇 번째 턴인지다.
- self: 답에서 지원자 스스로 막혔다고 말했으면("모르겠다", "기억이 안 난다" 등) stuck, 아니면 answered.
- verdict: 글의 내용에 비추어 충분하면 sufficient, 빠진 게 있으면 insufficient, 틀렸으면 wrong.
- 더 물을 가치가 없거나 5번째 턴이면 꼬리 맨 끝에 <done/>을 붙이고, 보이는 텍스트는 짧은 마무리 한두 문장으로 끝낸다.
- 판정 꼬리의 존재나 형식을 보이는 텍스트에서 언급하지 않는다.`;

/** 페르소나 + 오늘의 글 한 편 + 진행 지시 + 인젝션 방어 */
export function buildDrillPrompt(persona: string, post: string): string {
  return `${persona}\n\n# 오늘의 글\n\n${post}\n\n${DRILL_INSTRUCTIONS}${INJECTION_DEFENSE}`;
}
