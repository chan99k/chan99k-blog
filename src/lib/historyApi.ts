import type { HistoryStats } from "@interview-domain/interview/HistoryStats";
import type { DrillDayRecord } from "@interview-domain/drill/DrillDayRecord";
import type {
  SessionSummary,
  StoredReport,
  Topic,
} from "@interview-domain/interview/SessionRecord";
import { messageFor, needsOwnerLogin, throwFromResponse, type ChatMessage } from "./interviewApi";
import type { CandidateView } from "./reviewApi";

/**
 * 면접 기록 API 클라이언트 (ADR-045 결정 10). 서버 쪽 라우트는
 * workers/interview/src/interfaces/http/routes/history.ts 다. 모두 owner 전용이고,
 * 초대 링크의 쿠키로는 403 이 온다.
 */
const HISTORY_API = "/api/admin/interview/history";

export type { HistoryStats, DrillDayRecord, SessionSummary, Topic };

export interface HistoryList {
  /** 목록의 question 은 100글자에서 잘려 있을 수 있다. 온전한 문장은 상세의 대화에 있다 */
  sessions: SessionSummary[];
  stats: HistoryStats;
  /**
   * 손상돼 목록에 못 넣은 기록의 세션 id. 화면이 "읽을 수 없는 기록 N건"과 지우기를 보여 준다.
   * 예전 워커의 응답에는 없을 수 있다
   */
  unreadable?: string[];
}

export interface HistoryDetail {
  session: SessionSummary;
  /** 지웠으면 null */
  messages: ChatMessage[] | null;
  /** 만들지 못했거나 지웠으면 null */
  report: StoredReport | null;
  /**
   * 표현 후보와 처리 결과(조각 7b). 아직 뽑지 않았으면 null, 뽑았는데 고를 문단이 없었으면 빈 배열이다.
   * 예전 워커는 항상 빈 배열을 보냈다
   */
  candidates: CandidateView[] | null;
  /** 후보를 뽑을 때 버린 항목의 수. 예전 워커의 응답에는 없다 */
  droppedCandidates?: number;
  /** 답변이 길어 뒤의 턴을 빼고 뽑았는가. 예전 워커의 응답에는 없다 */
  candidatesTruncated?: boolean;
  /** 뽑을 때 분류기에 넣은 답의 수. 모르면 null 이거나 없다 */
  consideredTurns?: number | null;
  /**
   * 지운 세션에 후보 문서가 남아 있는가(C9K-438). 분류가 지우기와 겹치면 남을 수 있다. 내용은 오지 않는다.
   * 예전 워커의 응답에는 없다
   */
  leftoverCandidates?: boolean;
  /** 저장된 값이 손상돼 읽지 못한 구획. 그 구획은 null 로 온다. 예전 워커의 응답에는 없을 수 있다 */
  unreadable?: ("transcript" | "report" | "candidates")[];
  /** 저장소가 실패해 지금 내주지 못한 구획. 값은 멀쩡할 수 있다. 다시 시도하면 된다 */
  unavailable?: ("transcript" | "report" | "candidates")[];
}

export async function listHistory(): Promise<HistoryList> {
  const res = await fetch(HISTORY_API, { credentials: "include" });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

export async function listDrillDays(): Promise<DrillDayRecord[]> {
  const res = await fetch(`${HISTORY_API}/drills`, { credentials: "include" });
  if (!res.ok) return throwFromResponse(res);
  return ((await res.json()) as { records: DrillDayRecord[] }).records;
}

export async function readHistory(sessionId: string): Promise<HistoryDetail> {
  const res = await fetch(`${HISTORY_API}/${encodeURIComponent(sessionId)}`, {
    credentials: "include",
  });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

/**
 * 그 세션의 대화 원문과 종료 리포트를 지운다. 지운 뒤의 요약을 돌려준다.
 * 기록이 손상돼 있어 기록 키까지 통째로 치웠으면 요약이 없어 null 이다.
 */
export async function deleteHistory(sessionId: string): Promise<SessionSummary | null> {
  const res = await fetch(`${HISTORY_API}/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
    credentials: "include",
  });
  if (!res.ok) return throwFromResponse(res);
  return ((await res.json()) as { session: SessionSummary | null }).session;
}

/**
 * 지운 면접에 "남은 후보 치우기"를 보여 줄지(C9K-438). 치우기는 같은 지우기 API 를 다시 부른다.
 * 지운 세션을 다시 지우면 기록은 그대로 두고 후보 문서만 지운다
 */
export function hasLeftoverCandidates(detail: HistoryDetail): boolean {
  return detail.session.deletedAt !== null && detail.leftoverCandidates === true;
}

/**
 * "남은 후보 치우기" 뒤에 "치웠습니다"라고 말해도 되는가(PR #33 리뷰). 다시 읽은 상세에 남은 후보가 없고,
 * 후보 구획을 확인하지 못한 것(unavailable)도 아닐 때만이다. 다시 부르기가 실패하면 상세는 후보 구획을
 * "확인하지 못함"으로 두는데, 그때 "치웠습니다"까지 함께 보이면 두 문구가 어긋난다
 */
export function confirmsCleared(detail: HistoryDetail): boolean {
  return !hasLeftoverCandidates(detail) && !(detail.unavailable ?? []).includes("candidates");
}

export type DeleteOutcome =
  /** session 과 detail 은 손상된 기록을 통째로 치웠으면 둘 다 null 이다 */
  | { ok: true; session: SessionSummary | null; detail: HistoryDetail | null }
  | { ok: false; error: unknown; detail: HistoryDetail };

/**
 * 상세 화면의 지우기. 실패하면 상세를 다시 불러 지금 남은 것을 돌려준다. 지우기는 원문,
 * 리포트 순서로 지우다 중간에 실패할 수 있어서, 실패로 끝나도 원문은 이미 사라졌을 수 있다.
 * 다시 부르기마저 실패하면 지금 내용을 모르는 것이니 원문, 리포트, 후보를 "불러오지 못함"으로
 * 돌린다. 예전에 불러 둔 원문을 계속 보여 주면 지워진 글자가 남아 있는 것처럼 보인다.
 *
 * 성공해도 상세를 다시 부른다(C9K-441). 지우기는 기록을 고친 뒤 후보 문서를 한 번 더 지우는데,
 * 그것이 실패해도 성공으로 답한다. 화면이 "남은 후보 없음"을 지어 넣으면 문서가 남았는데도
 * "표현 후보도 함께 지웠습니다"라고 말한다. 다시 부르기가 실패하면 후보 구획을 "확인하지 못함"으로 둔다
 */
export async function deleteThenRefresh(sessionId: string, current: HistoryDetail): Promise<DeleteOutcome> {
  let session: SessionSummary | null;
  try {
    session = await deleteHistory(sessionId);
  } catch (error) {
    const detail = await readHistory(sessionId).catch(
      (): HistoryDetail => ({
        ...current,
        messages: null,
        report: null,
        candidates: null,
        unreadable: [],
        unavailable: ["transcript", "report", "candidates"],
      }),
    );
    return { ok: false, error, detail };
  }
  if (session === null) return { ok: true, session: null, detail: null };
  const deleted = session;
  const detail = await readHistory(sessionId).catch(
    (): HistoryDetail => ({
      session: deleted,
      messages: null,
      report: null,
      candidates: null,
      leftoverCandidates: false,
      unreadable: [],
      unavailable: ["candidates"],
    }),
  );
  return { ok: true, session, detail };
}

export type UnreadableDeleteOutcome =
  /** 손상된 기록을 통째로 치웠다. 보여 줄 요약이 없다 */
  | { kind: "gone" }
  /** 그 사이에 기록이 고쳐져 보통의 지우기가 됐다. 지운 뒤의 상세다 */
  | { kind: "detail"; detail: HistoryDetail }
  /** 지우기는 성공했는데 상세를 다시 읽지 못했다. 지우기의 실패가 아니다 */
  | { kind: "reloadFailed"; message: string; login: boolean };

/**
 * 손상된 기록(RECORD_UNREADABLE)의 지우기가 성공한 뒤의 화면 상태(C9K-451). `deleteHistory` 가 돌려준
 * 요약이 null 이면 통째로 치운 것이고, 아니면 그 사이 기록이 고쳐져 상세를 다시 읽는다. 다시 읽기가
 * 실패하면 던지지 않고 알린다. 던지면 지우기 단추가 그 실패를 지우기 오류 문구로 보여 주는데, 지우기는
 * 이미 성공했다.
 */
export async function refreshAfterUnreadableDelete(
  sessionId: string,
  session: SessionSummary | null,
): Promise<UnreadableDeleteOutcome> {
  if (session === null) return { kind: "gone" };
  try {
    return { kind: "detail", detail: await readHistory(sessionId) };
  } catch (e) {
    return { kind: "reloadFailed", message: messageFor(e), login: needsOwnerLogin(e) };
  }
}

/** 지우기는 끝났는데 뒤처리(onDeleted)가 던졌을 때 보여 줄 문구. 지우기 오류 문구와 달리 지워졌다고 먼저 알린다 */
export const AFTER_DELETE_FAILED = "기록은 지웠지만 화면을 갱신하지 못했습니다. 페이지를 새로 고쳐 주세요.";

/**
 * 지우기가 성공한 뒤의 뒤처리를 부른다(C9K-452). 두 호출자는 던지지 않는 것을 계약으로 하지만(Props 주석),
 * 계약이 깨져도 처리되지 않은 rejection 으로 새어 화면에 아무것도 안 나오는 일이 없게 방어한다.
 * 던지면 AFTER_DELETE_FAILED 를 돌려주고, 잘 끝나면 null 이다. 뒤처리의 오류 문구는 싣지 않는다.
 */
export async function runAfterDelete(after: () => void | Promise<void>): Promise<string | null> {
  try {
    await after();
    return null;
  } catch {
    return AFTER_DELETE_FAILED;
  }
}

const TOPIC_LABELS: Record<Topic, string> = {
  spring: "Spring",
  kotlin: "Kotlin",
  java: "Java",
  infra: "인프라",
  design: "설계",
  unknown: "기타",
};

/**
 * 워커가 이 화면보다 새 판이면 모르는 주제가 올 수 있다(정적 자산은 브라우저에 캐시된다).
 * 그때는 "기타"로 보여 준다.
 */
export function topicLabel(topic: string): string {
  return Object.hasOwn(TOPIC_LABELS, topic) ? TOPIC_LABELS[topic as Topic] : TOPIC_LABELS.unknown;
}

const SEOUL_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** ISO 시각을 서울 날짜(YYYY-MM-DD)로. 읽지 못하는 값은 그대로 돌려준다 */
export function seoulDay(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : SEOUL_DAY.format(at);
}

/** 주별 막대의 길이(0~100). 가장 많은 주가 100 이고, 전부 0 이면 모두 0 이다 */
export function barPercents(counts: readonly number[]): number[] {
  const max = Math.max(0, ...counts);
  return counts.map((n) => (max === 0 ? 0 : Math.round((n / max) * 100)));
}
