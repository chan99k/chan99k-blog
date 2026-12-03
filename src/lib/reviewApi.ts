import type { CandidateCounts, CandidateStatus, CandidateView } from "@interview-domain/interview/Candidate";
import type { SessionSummary } from "@interview-domain/interview/SessionRecord";
import { throwFromResponse } from "./interviewApi";

/**
 * 승인 화면 API 클라이언트 (조각 7b, `/interview/review`). 서버 쪽 라우트는
 * workers/interview/src/interfaces/http/routes/review.ts 다. 모두 owner 전용이고, 초대 링크의 쿠키로는 403 이다.
 *
 * 워커 도메인에서는 타입만 가져온다. Candidate.ts 의 값(분류기 프롬프트 포함)을 import 하면 화면 번들에 실린다.
 */
const REVIEW_API = "/api/admin/interview/review";

export type { CandidateCounts, CandidateStatus, CandidateView };

/** 승인하거나 고쳐서 승인한 문단의 최대 글자 수. 워커의 MAX_CANDIDATE_CHARS 와 같고, 같은지는 테스트가 본다 */
export const MAX_APPROVED_CHARS = 600;

export interface ReviewGroup {
  sessionId: string;
  /** 목록이 아직 기록을 못 봤으면 null */
  session: SessionSummary | null;
  candidates: CandidateView[];
  /** 예전 워커의 응답에는 없다 */
  truncated?: boolean;
  consideredTurns?: number | null;
}

export interface ReviewList {
  pending: ReviewGroup[];
  unclassified: SessionSummary[];
}

export async function listReview(): Promise<ReviewList> {
  const res = await fetch(REVIEW_API, { credentials: "include" });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

/** 그 면접에서 후보를 뽑는다. 모델을 한 번 부르고 면접 예산에서 나간다 */
export interface ClassifyResult {
  candidates: CandidateView[];
  truncated: boolean;
  /** 형식이 틀렸거나 근거가 답에 없어 버린 항목의 수. 예전 워커의 응답에는 없다 */
  dropped?: number;
  /** 분류기에 넣은 답의 수. truncated 일 때 원문의 답보다 적다. 예전 워커의 응답에는 없다 */
  consideredTurns?: number;
}

export async function classifySession(sessionId: string): Promise<ClassifyResult> {
  const res = await fetch(`${REVIEW_API}/sessions/${encodeURIComponent(sessionId)}/classify`, {
    method: "POST",
    credentials: "include",
  });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

export type DecisionInput = { decision: "approve"; text?: string } | { decision: "discard" };

export async function decideCandidate(
  sessionId: string,
  candidateId: string,
  input: DecisionInput,
): Promise<CandidateView> {
  const res = await fetch(
    `${REVIEW_API}/sessions/${encodeURIComponent(sessionId)}/candidates/${encodeURIComponent(candidateId)}`,
    {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) return throwFromResponse(res);
  return ((await res.json()) as { candidate: CandidateView }).candidate;
}

/**
 * 승인할 때 보낼 결정. 초안을 고치지 않았으면 글을 싣지 않는다. 서버가 초안을 그대로 승인한 문단으로 쓴다.
 * 앞뒤 공백만 다른 것은 고치지 않은 것으로 본다.
 */
export function approvalOf(draft: string, edited: string): DecisionInput {
  return edited.trim() === draft.trim() ? { decision: "approve" } : { decision: "approve", text: edited };
}

const STATUS_LABELS: Record<CandidateStatus, string> = {
  pending: "대기 중",
  approved: "승인됨",
  discarded: "버림",
};

/** 워커가 이 화면보다 새 판이면 모르는 상태가 올 수 있다. 그때는 받은 글자를 그대로 보여 준다 */
export function statusLabel(status: string): string {
  return Object.hasOwn(STATUS_LABELS, status) ? STATUS_LABELS[status as CandidateStatus] : status;
}

/** 통계의 승인 비율 한 줄. 후보가 없으면 null 이다. 비율은 승인 / 전체 후보 */
export function approvalSummary(counts: CandidateCounts | null | undefined): string | null {
  if (!counts || counts.total === 0) return null;
  const percent = Math.round((counts.approved / counts.total) * 100);
  return `표현 후보 ${counts.total}개 가운데 ${counts.approved}개 승인 (${percent}%), 대기 ${counts.pending}개, 버림 ${counts.discarded}개`;
}

/** 승인한 문단이 공개되려면 남은 일. 스크립트가 KV 에 쓰지 않아 화면은 옮겼는지 알 수 없으므로 고정 안내다 */
export const EXPORT_HINT = "승인한 문단은 아직 파일이 아닙니다. 맥에서 node scripts/export-expressions.mjs 를 돌려 옮깁니다.";

/** 후보가 0개인 결과의 설명. 버린 항목이 있으면 그 수를 말한다 */
export function emptyReason(dropped: number | undefined): string {
  return dropped && dropped > 0
    ? `고를 문단이 없었습니다. 모델이 낸 ${dropped}개는 근거가 답변에 그대로 있지 않거나 형식이 틀려 버렸습니다.`
    : "고를 문단이 없었습니다.";
}

/** 입력 상한 때문에 뒤의 답을 빼고 뽑았을 때의 안내. 잘리지 않았으면 null 이다 */
export function truncatedNote(truncated: boolean | undefined, consideredTurns: number | null | undefined): string | null {
  if (!truncated) return null;
  return typeof consideredTurns === "number"
    ? `답변이 길어 앞의 ${consideredTurns}턴만 보고 뽑았습니다. 뒤의 답은 보지 않았습니다.`
    : "답변이 길어 앞의 몇 턴만 보고 뽑았습니다. 뒤의 답은 보지 않았습니다.";
}
