import type { CandidateCounts, CandidateStatus, CandidateView } from "@interview-domain/interview/Candidate";
import type { Expression } from "@interview-domain/interview/Expression";
import type { SessionSummary } from "@interview-domain/interview/SessionRecord";
import { throwFromResponse } from "./interviewApi";

/**
 * 승인 화면 API 클라이언트 (조각 7b, `/interview/review`). 서버 쪽 라우트는
 * workers/interview/src/interfaces/http/routes/review.ts 다. 모두 owner 전용이고, 초대 링크의 쿠키로는 403 이다.
 *
 * 워커 도메인에서는 타입만 가져온다. Candidate.ts 의 값(분류기 프롬프트 포함)을 import 하면 화면 번들에 실린다.
 */
const REVIEW_API = "/api/admin/interview/review";

export type { CandidateCounts, CandidateStatus, CandidateView, Expression };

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

/** 화면 안에서 후보 카드를 가리키는 값. 후보 id 는 세션 안에서만 유일해 세션 id 를 붙인다 */
export function candidateKey(sessionId: string, candidateId: string): string {
  return `${sessionId}/${candidateId}`;
}

/**
 * 후보 하나를 정했을 때의 다음 목록과, 그 뒤 포커스를 둘 카드(C9K-451). 정한 카드는 목록에서 빠지고,
 * 화면 순서에서 다음 카드, 마지막이었으면 앞 카드, 남은 카드가 없으면 null(구획 제목)이다.
 *
 * 반드시 **가장 최근의 목록**을 받아야 한다. 다시 그리기 전에 두 번 연달아 정하면 두 번째가
 * 렌더 시점의 낡은 목록을 받아, 첫 번째로 사라진 카드를 다음 대상으로 고르고 첫 번째의 제거도 되돌린다.
 */
export function decideInList(
  list: ReviewList,
  sessionId: string,
  candidateId: string,
): { list: ReviewList; focusKey: string | null } {
  const order = list.pending.flatMap((g) => g.candidates.map((c) => candidateKey(g.sessionId, c.id)));
  const at = order.indexOf(candidateKey(sessionId, candidateId));
  const focusKey = at === -1 ? null : (order[at + 1] ?? order[at - 1] ?? null);
  const pending = list.pending
    .map((g) => (g.sessionId === sessionId ? { ...g, candidates: g.candidates.filter((c) => c.id !== candidateId) } : g))
    .filter((g) => g.candidates.length > 0);
  return { list: { ...list, pending }, focusKey };
}

/**
 * 승인한 표현 파일 목록 (C9K-467). 표현 파일은 git 에 있어 로컬 서버(127.0.0.1:8788)만 이 경로를 연다.
 * 워커는 소유자에게도 404 를 준다. 그때는 null 을 돌려주고 화면이 "로컬에서만" 안내를 그린다.
 * 401, 403 같은 다른 실패는 던진다
 */
export async function listExpressions(): Promise<Expression[] | null> {
  const res = await fetch(`${REVIEW_API}/expressions`, { credentials: "include" });
  if (res.status === 404) return null;
  if (!res.ok) return throwFromResponse(res);
  return ((await res.json()) as { expressions: Expression[] }).expressions;
}

/** "{세션 id}:{후보 id}" 를 나눈다. 모양이 틀리면 null 이다 */
export function refParts(ref: string): { sessionId: string; candidateId: string } | null {
  const m = /^([0-9a-f-]{36}):(c[1-9][0-9]?)$/.exec(ref);
  return m ? { sessionId: m[1], candidateId: m[2] } : null;
}

/** 승인 취소. 표현 파일을 지우지 않고 status 를 draft 로 내린다. 바뀐 표현을 돌려준다 */
export async function unapproveExpression(ref: string): Promise<Expression> {
  const parts = refParts(ref);
  if (!parts) throw new Error(`표현 ref 의 모양이 틀립니다: ${ref}`);
  const res = await fetch(
    `${REVIEW_API}/expressions/${encodeURIComponent(parts.sessionId)}/${encodeURIComponent(parts.candidateId)}/unapprove`,
    { method: "POST", credentials: "include" },
  );
  if (!res.ok) return throwFromResponse(res);
  return ((await res.json()) as { expression: Expression }).expression;
}

/**
 * 승인한 표현을 FAQ 로 올린다 (C9K-436). 로컬 서버가 `content/faq/<slug>.md` 를 draft 로 새로 만들고 slug 를 돌려준다.
 * 같은 slug 가 있으면 409 FAQ_EXISTS 로 던진다
 */
export async function promoteExpressionToFaq(ref: string, input: { slug: string; question: string }): Promise<{ slug: string }> {
  const parts = refParts(ref);
  if (!parts) throw new Error(`표현 ref 의 모양이 틀립니다: ${ref}`);
  const res = await fetch(
    `${REVIEW_API}/expressions/${encodeURIComponent(parts.sessionId)}/${encodeURIComponent(parts.candidateId)}/faq`,
    {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    },
  );
  if (!res.ok) return throwFromResponse(res);
  return (await res.json()) as { slug: string };
}

/** FAQ 로 올린 뒤의 안내. 새 파일은 draft 이고, 출처 링크가 없으면 "직접 쓴 답변"으로 보인다 */
export function promotedHint(slug: string): string {
  return `content/faq/${slug}.md 를 draft 로 만들었습니다. 근거가 되는 글이나 프로젝트의 문단 링크를 붙이고 published 로 바꿔 커밋하면 공개됩니다. 링크가 없으면 "직접 쓴 답변"으로만 보입니다.`;
}

/** 승인 취소 뒤의 안내. 파일만 바뀌었고 라이브는 그대로다 */
export const UNAPPROVE_HINT = "표현 파일을 draft 로 내렸습니다. 커밋하고 npm run deploy 해야 라이브와 공개 채팅 자료에서 빠집니다.";

/** 승인 취소를 할 수 없는 곳(워커)에서의 안내 */
export const UNAPPROVE_LOCAL_ONLY = "승인 취소는 표현 파일을 고치는 일이라 맥의 로컬 서버(npm run demo)에서만 할 수 있습니다.";
