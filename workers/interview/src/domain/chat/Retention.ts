/**
 * 보관 기간(ADR-045 결정 4). 턴 기록과 초대 레코드는 90일 뒤에 지운다.
 * 답하지 못한 질문도 같은 기간을 쓴다(ADR 은 기간을 정하지 않았다. PR 의 소유자 결정 항목).
 */
export const RETENTION_DAYS = 90;

const DAY_MS = 86_400_000;

/** from 으로부터 보관 기간이 끝나는 시각 */
export function retainUntil(from: Date): Date {
  return new Date(from.getTime() + RETENTION_DAYS * DAY_MS);
}

/**
 * 초대 레코드를 지울 시각. 초대가 만료된 날부터 90일이다. 만료 시각을 읽을 수 없으면 now 부터 센다.
 * 만료 전에 지워지면 살아 있는 링크가 "유효하지 않은 링크"가 되므로 만료보다 앞설 수 없다.
 */
export function inviteRecordRetainUntil(expiresAt: string, now: Date): Date {
  const expiry = Date.parse(expiresAt);
  return retainUntil(Number.isFinite(expiry) ? new Date(expiry) : now);
}

/** 기록에 남기는 날짜. 일 단위이고 서울 시각 기준이다(승인 표현의 approvedAt 과 같은 기준) */
export function dayOf(now: Date): string {
  return new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}
