import type { ModelVerdict, SelfReport, StuckRecord } from "../drill/StuckRecord";

/**
 * 이전 기록 = 세션 기록과 따로 남아 있는 답변 기록 (C9K-418 결정 3).
 *
 * 세션 기록 말고 기간 제한 없이 남는 면접 기록은 오늘의 질문의 막힘 기록(StuckRecord)
 * 뿐이다. 세션 기록이 생기기 전의 일반 면접 세션은 한 시간 뒤에 사라졌다. 오늘의 질문은
 * 지금도 막힘 기록을 쓰므로 이 묶음은 계속 늘어난다. 새 형식으로 옮기지 않고, 읽을 때
 * 날짜별로 묶어 보여 주기만 한다. 저장된 값은 건드리지 않는다.
 */
export interface LegacyTurn {
  turn: number;
  question: string;
  answer: string;
  selfReport: SelfReport | null;
  modelVerdict: ModelVerdict | null;
  modelReason: string | null;
}

export interface LegacyRecord {
  /** YYYY-MM-DD, Asia/Seoul. 오늘의 질문을 연 날 */
  date: string;
  postSlug: string;
  turns: LegacyTurn[];
}

/** 막힘 기록을 날짜별로 묶는다. 최근 날짜가 앞이고, 한 날짜 안에서는 턴 순서다 */
export function groupLegacy(stuck: readonly StuckRecord[]): LegacyRecord[] {
  const byDate = new Map<string, LegacyRecord>();
  for (const s of stuck) {
    const record = byDate.get(s.date) ?? { date: s.date, postSlug: s.postSlug, turns: [] };
    record.turns.push({
      turn: s.turn,
      question: s.question,
      answer: s.answer,
      selfReport: s.selfReport,
      modelVerdict: s.modelVerdict,
      modelReason: s.modelReason,
    });
    byDate.set(s.date, record);
  }
  return [...byDate.values()]
    .map((r) => ({ ...r, turns: [...r.turns].sort((a, b) => a.turn - b.turn) }))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}
