/**
 * 하루 한 번 열리는 드릴 (설계 D6, D7).
 *
 * pending(알림 보냄) -> open(화면을 열어 세션 시작) -> closed(<done/> 또는 5턴).
 * missed/abandoned는 다음 날 OpenDrill이 기록한다. 만료 감시자를 따로 두지 않는다.
 */
export type DrillStatus = "pending" | "open" | "closed" | "missed" | "abandoned";

export interface Drill {
  schemaVersion: 1;
  /** UUIDv7. 값 필드일 뿐이고 KV 키는 자연키(keyId, date)다 (D4) */
  id: string;
  /** "owner:{email}". 주체 접두사 (D3) */
  keyId: string;
  /** YYYY-MM-DD, Asia/Seoul. drillDate로만 계산한다 */
  date: string;
  postSlug: string;
  status: DrillStatus;
  sessionId: string | null;
  openedAt: string | null;
  closedAt: string | null;
}

const SEOUL_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * 드릴 날짜를 계산하는 유일한 곳. cron(UTC)과 수동 open이 같은 날짜를 보도록
 * 한곳에 둔다. en-CA 로캘이 YYYY-MM-DD 형식을 준다.
 */
export function drillDate(now: Date): string {
  return SEOUL_DATE.format(now);
}
