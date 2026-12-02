import type { ModelVerdict, SelfReport, StuckRecord } from "./StuckRecord";

/**
 * 오늘의 질문 기록 = 오늘의 질문에 답한 턴(막힘 기록, StuckRecord)을 날짜별로 묶은 것.
 * 면접 기록 화면이 세션 기록 아래에 따로 보여 준다(C9K-418 결정 3).
 *
 * 오늘의 질문은 세션 기록(SessionRecord)을 만들지 않고 지금 방식대로 막힘 기록을 쓴다
 * (2026-12-02 결정). 그래서 이 묶음은 계속 늘어난다. 새 형식으로 옮기지 않고, 읽을 때
 * 날짜별로 묶어 보여 주기만 한다. 저장된 값은 건드리지 않고 이 화면에서 지우지도 않는다.
 */
export interface DrillDayTurn {
  turn: number;
  question: string;
  answer: string;
  selfReport: SelfReport | null;
  modelVerdict: ModelVerdict | null;
  modelReason: string | null;
}

export interface DrillDayRecord {
  /** YYYY-MM-DD, Asia/Seoul. 오늘의 질문을 연 날 */
  date: string;
  postSlug: string;
  turns: DrillDayTurn[];
}

/** 막힘 기록을 날짜별로 묶는다. 최근 날짜가 앞이고, 한 날짜 안에서는 턴 순서다 */
export function groupByDrillDay(stuck: readonly StuckRecord[]): DrillDayRecord[] {
  const byDate = new Map<string, DrillDayRecord>();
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
