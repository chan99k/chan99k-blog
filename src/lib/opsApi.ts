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

export type { CitedDoc, InviteStatus };

export interface InviteSummary {
  keyId: string;
  company: string;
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
  /** 지운 뒤 다시 읽었을 때 회수가 남아 있는가 */
  revoked: boolean;
  removed: { chatTurns: number; tallies: number; gate: "reset" | "unavailable" };
  /** 초대 레코드까지 지웠을 때만 있다 */
  recordRemoved?: boolean;
}

export async function readOpsSummary(): Promise<OpsSummary> {
  const res = await fetch(`${OPS_API}/summary`, { credentials: "include", cache: "no-store" });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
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
