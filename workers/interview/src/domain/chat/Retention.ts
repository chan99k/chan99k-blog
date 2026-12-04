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

const SEOUL_OFFSET_MS = 9 * 3_600_000;

/** 기록에 남기는 날짜. 일 단위이고 서울 시각 기준이다(승인 표현의 approvedAt 과 같은 기준) */
export function dayOf(now: Date): string {
  return new Date(now.getTime() + SEOUL_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * 그 ISO 주(서울)가 시작한 시각. 그 주 월요일 0시(서울)다. 답하지 못한 질문의 보관 기한은 이 시각부터 센다.
 * 저장 시각부터 세면 KV 의 기한(초 단위)이 같은 턴의 턴 기록과 같아져 둘이 다시 짝지어진다(PR #44 재리뷰 N1).
 * 주 끝이 아니라 주 시작부터 세는 이유는 최대 보관을 90일 안에 두려는 것이다(2026-12-04 소유자 결정).
 */
export function isoWeekStartOf(now: Date): Date {
  const local = new Date(now.getTime() + SEOUL_OFFSET_MS);
  const weekday = local.getUTCDay() || 7; // 월요일 1 ... 일요일 7
  const mondayLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1 - weekday);
  return new Date(mondayLocal - SEOUL_OFFSET_MS);
}

/**
 * 답하지 못한 질문의 보관 기한. 그 주가 시작한 때부터 90일에서 1초를 뺀 시각이다. 같은 주의 질문은 모두 같은 기한을
 * 갖고, 90일을 넘지 않는다.
 * 1초를 빼는 이유: 같은 턴의 턴 기록 기한(저장 시각을 초로 내린 값 + 90일)은 그 주 시작 + 90일 이상이라, 미응답 기한과
 * 초 단위로 같아지지 않는다. 같아지는 것은 앞 주 일요일 23:59:59 의 턴뿐인데, 그 턴은 주 라벨이 달라 짝지어지지 않는다
 */
export function unansweredRetainUntil(now: Date): Date {
  return new Date(retainUntil(isoWeekStartOf(now)).getTime() - 1000);
}

/**
 * ISO 주(서울 시각 기준). 예: 2026-W49. 답하지 못한 질문의 날짜를 이 단위로 낮춘다(2026-12-04 소유자 결정, 리뷰 L1).
 * 턴 기록은 초대 링크와 일 단위 날짜, answered 를 가지므로, 미응답 질문에 일 단위 날짜가 있으면 그날 answered:false 인
 * 턴이 하나뿐인 초대 링크와 짝이 지어져 "누가 물었는지"가 되살아난다. 주 단위면 같은 주의 미응답 턴들 가운데 하나로만 좁혀진다.
 * 그 주의 미응답 턴이 한 초대 링크에서만 나왔다면 여전히 짝이 지어진다(남은 위험, PR 본문)
 */
export function isoWeekOf(now: Date): string {
  const local = new Date(now.getTime() + SEOUL_OFFSET_MS);
  const d = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
  const weekday = d.getUTCDay() || 7; // 월요일 1 ... 일요일 7
  d.setUTCDate(d.getUTCDate() + 4 - weekday); // 그 주의 목요일이 속한 해가 ISO 주의 해다
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((d.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
