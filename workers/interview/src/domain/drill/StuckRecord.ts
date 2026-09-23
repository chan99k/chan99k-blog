/**
 * 막힘 기록 한 건 = 드릴의 한 턴 (P2: TTL 없이 영구).
 * 하위 프로젝트 2의 Kotlin 백엔드가 월 export로 가져간다. 모양을 바꾸면 schemaVersion을 올린다.
 */
export type SelfReport = "stuck" | "answered";
export type ModelVerdict = "sufficient" | "insufficient" | "wrong";

export interface StuckRecord {
  schemaVersion: 1;
  /** UUIDv7 */
  id: string;
  keyId: string;
  date: string;
  postSlug: string;
  /** 1부터. 서버가 session.turnCount + 1로 계산한다. 꼬리의 turn 속성은 쓰지 않는다 */
  turn: number;
  /** 직전 턴의 모델 질문(꼬리 제거) */
  question: string;
  /** 이번 턴의 내 답 */
  answer: string;
  selfReport: SelfReport | null;
  modelVerdict: ModelVerdict | null;
  modelReason: string | null;
  createdAt: string;
}
