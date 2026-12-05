import { accessLevelOf, type AccessLevel } from "@interview-domain/access/AccessLevel";
import type { CitedDoc, InviteStatus } from "@interview-domain/chat/OpsReport";
import { throwFromResponse } from "./interviewApi";

/**
 * 운영 화면 API 클라이언트 (조각 8, C9K-434, `/write/ops`). 서버 쪽 라우트는
 * workers/interview/src/interfaces/http/routes/ops.ts 다. 모두 owner 전용이고, 초대 링크의 쿠키로는 403 이다.
 *
 * 워커 도메인에서는 타입만 가져온다. 응답의 모양은 워커 application 의 OpsSummary 와 같다(화면이 application 을
 * import 할 수 없어 여기 다시 적는다. 원본은 ReadOpsSummary.ts).
 */
const OPS_API = "/api/admin/ops";

export type { AccessLevel, CitedDoc, InviteStatus };

export interface InviteSummary {
  keyId: string;
  company: string;
  /** 열람 등급(C9K-503). 이 필드가 생기기 전 워커가 답하면 비어 있다(accessLevelLabel 이 포트폴리오로 읽는다) */
  accessLevel?: AccessLevel;
  issuedAt: string;
  expiresAt: string;
  firstSeenAt?: string;
  lastSeenAt?: string;
  status: InviteStatus;
  totalLimit: number;
  used: number;
  remaining: number;
  chatTurns: number;
  chatCostKrw: number;
  topCited: CitedDoc[];
}

export interface OpsSummary {
  month: string;
  spend: {
    chat: { spentKrw: number | null; budgetKrw: number };
    interview: { spentKrw: number; budgetKrw: number };
    totalBudgetKrw: number;
  };
  invites: InviteSummary[];
  topCited: CitedDoc[];
  unanswered: { week: string; text: string }[];
}

export interface EraseResult {
  keyId: string;
  /** 지운 턴 기록의 수. 쓴 질문 수와 줄 상태도 함께 지운다(초대 링크 상태, 워커 InviteLinks) */
  removed: { chatTurns: number };
  /** 초대 레코드까지 지웠을 때만 있다 */
  recordRemoved?: boolean;
}

export async function readOpsSummary(): Promise<OpsSummary> {
  const res = await fetch(`${OPS_API}/summary`, { credentials: "include", cache: "no-store" });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

/** 회수만 한다. 되돌리는 경로는 없다(ADR-049 결정 4). 기록은 남는다 */
export async function revokeInvite(keyId: string): Promise<void> {
  const res = await fetch(`${OPS_API}/invites/${encodeURIComponent(keyId)}/revoke`, {
    method: "POST",
    credentials: "include",
  });
  if (!res.ok) return throwFromResponse(res);
}

/** 이용 기록 지우기. 링크를 회수하고 방문 기록은 남긴다 */
export async function eraseInviteRecords(keyId: string): Promise<EraseResult> {
  const res = await fetch(`${OPS_API}/invites/${encodeURIComponent(keyId)}/records`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

/** 삭제 요청(처리방침 6번). 이용 기록과 초대 레코드를 모두 지운다 */
export async function removeInvite(keyId: string): Promise<EraseResult> {
  const res = await fetch(`${OPS_API}/invites/${encodeURIComponent(keyId)}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

export const STATUS_LABEL: Record<InviteStatus, string> = {
  active: "활성",
  revoked: "회수됨",
  expired: "만료됨",
  exhausted: "질문 소진",
};

export const ACCESS_LEVEL_LABEL: Record<AccessLevel, string> = {
  portfolio: "포트폴리오",
  sensitive: "민감 자료",
};

/** 열람 등급의 표시. 값이 없거나 모르는 값이면 워커와 같은 규칙(accessLevelOf)으로 포트폴리오다 */
export function accessLevelLabel(value: unknown): string {
  return ACCESS_LEVEL_LABEL[accessLevelOf(value)];
}

/** 원 단위 금액. 소수점 아래는 반올림한다 */
export function formatKrw(krw: number): string {
  return `${Math.round(krw).toLocaleString("ko-KR")}원`;
}

/** 지출 비율(0~100). 상한이 0 이하면 0 */
export function spendPercent(spent: number, budget: number): number {
  if (budget <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((spent / budget) * 100)));
}

/** ISO 시각을 분까지 줄인다. 없으면 대시 */
export function stamp(iso: string | undefined): string {
  return iso ? iso.slice(0, 16).replace("T", " ") : "-";
}

/**
 * 초대 레코드까지 지운 뒤의 안내. KV 는 지운 값이 곳곳에 보이기까지 시간이 걸려 목록에 잠시 남아 보일 수 있다(C9K-471).
 * 회수와 기록 지우기는 초대 링크 상태(Durable Object)에 바로 반영되어 이런 안내가 없다(C9K-501)
 */
export const KV_DELAY_REMOVED_NOTICE =
  "KV 반영에 1분쯤 걸려 목록에 잠시 더 보일 수 있습니다. 1분 뒤 새로고침해도 보이면 한 번 더 지워 주세요.";

/** 회사 이름이 비어 있을 때 초대 레코드까지 지우기 확인에 대신 쳐야 하는 문구 */
export const ERASE_CONFIRM_FALLBACK = "삭제 요청 처리";

const confirmForm = (text: string) => text.trim().normalize("NFC");

/** 초대 레코드까지 지우기 확인 판에서 쳐야 하는 문구. 회사 이름이 비면 고정 문구를 쓴다(빈 입력으로 열리지 않게) */
export function eraseConfirmPhrase(company: string): string {
  return confirmForm(company) || ERASE_CONFIRM_FALLBACK;
}

/** 친 문구가 확인 문구와 같은가. 앞뒤 공백과 유니코드 정규화(NFC) 차이는 무시한다 */
export function eraseConfirmMatches(typed: string, company: string): boolean {
  return confirmForm(typed) === eraseConfirmPhrase(company);
}

/** 지우기 결과를 화면 문장으로 바꾼다 */
export function describeErase(result: EraseResult): string {
  const text = `지운 것: 턴 기록 ${result.removed.chatTurns}건, 쓴 질문 수와 줄 상태.`;
  if (result.recordRemoved === true) return `${text} 초대 레코드와 초대 링크 상태도 지웠습니다. ${KV_DELAY_REMOVED_NOTICE}`;
  if (result.recordRemoved === false) return `${text} 링크는 회수했지만 초대 레코드가 다시 보입니다. 한 번 더 지워 주세요.`;
  return `${text} 링크는 회수했습니다.`;
}
