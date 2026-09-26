import type { KeyRecord } from "../domain/access/KeyRecord";
import type { UsageSnapshot } from "../domain/access/UsagePolicy";
import type { Drill } from "../domain/drill/Drill";
import type { DrillCursor } from "../domain/drill/DrillCursor";
import type { StuckRecord } from "../domain/drill/StuckRecord";
import type { Message, Session } from "../domain/interview/Session";

/**
 * 유스케이스가 바깥 세계에 요구하는 것들. 구현은 infrastructure/에 있고,
 * 테스트는 in-memory 구현을 꽂아 KV·네트워크 없이 돈다.
 */

export interface KeyStore {
  find(key: string): Promise<KeyRecord | null>;
  save(record: KeyRecord): Promise<void>;
}

export interface SessionStore {
  find(sessionId: string): Promise<Session | null>;
  save(session: Session): Promise<void>;
}

/**
 * 소비 한 건을 가리키는 영수증. 환불할 때 "아무거나 하나"가 아니라 "방금 그것"을
 * 지목하기 위해 존재한다. 접두사 조회로 되찾으려 하면 KV list의 지연 때문에 방금 쓴
 * 것이 안 보여 환불이 조용히 실패한다. 어댑터마다 형식이 다르므로 내용은 불투명하다.
 */
export type TurnReceipt = string;

export interface UsageCounter {
  read(key: string): Promise<UsageSnapshot>;
  /**
   * 한 턴을 소비한다. retainUntil은 "이 집계가 언제까지 의미 있는가"라는 도메인 사실이고,
   * 그것을 저장소 TTL로 옮기는 건 어댑터의 일이다.
   */
  consume(key: string, retainUntil: Date): Promise<TurnReceipt>;
  /**
   * 소비를 되돌린다. 모델을 부르지 못한 턴은 청구할 근거가 없다.
   * 이미 지워졌거나 TTL로 사라진 영수증에 대해서도 조용히 성공해야 한다.
   */
  release(receipt: TurnReceipt): Promise<void>;
}

export interface BudgetLedger {
  spent(now: Date): Promise<number>;
  accrue(now: Date): Promise<void>;
}

export interface CorpusReader {
  persona(): Promise<string>;
  publishedPosts(): Promise<string[]>;
  /** 발행글 슬러그, 오름차순. 오늘의 질문이 글 하나를 고를 때 쓴다 */
  publishedSlugs(): Promise<string[]>;
  /** 슬러그 하나의 본문. 없으면 null */
  post(slug: string): Promise<string | null>;
}

/**
 * 오늘의 질문 기록 저장소. 기록은 영구다(P2). 어댑터는 만료를 걸지 않는다.
 * 키에 주체(keyId)가 들어가 멀티유저로 넓혀도 다시 쓰지 않는다(D3).
 */
export interface DrillStore {
  findDrill(keyId: string, date: string): Promise<Drill | null>;
  saveDrill(drill: Drill): Promise<void>;
  saveStuck(record: StuckRecord): Promise<void>;
  /** yearMonth는 "YYYY-MM". (date, turn) 순으로 돌려준다 */
  listStuck(keyId: string, yearMonth: string): Promise<StuckRecord[]>;
  findCursor(keyId: string): Promise<DrillCursor | null>;
  saveCursor(keyId: string, cursor: DrillCursor): Promise<void>;
}

/**
 * 오늘의 글을 고른다. 지금은 순환뿐이지만 하위 프로젝트 2에서 약점 우선 선택으로
 * 바뀌는 자리라 포트로 둔다. 빈 목록일 때만 null.
 */
export interface DrillSelector {
  pick(published: string[], cursor: DrillCursor): Promise<string | null>;
}

/** 알림 한 건을 보낸다. 실패(2xx 아님)는 던진다. 재시도는 하지 않는다 */
export interface Notifier {
  notify(message: { text: string }): Promise<void>;
}

export interface ModelRequest {
  system: string;
  messages: Message[];
}

export interface InterviewerModel {
  stream(request: ModelRequest): Promise<AsyncIterable<string>>;
}

/** Cloudflare Access가 발급한 신원 증명을 검증한다. 실패는 null. */
export interface AccessVerifier {
  verify(jwt: string): Promise<{ email: string } | null>;
}

/** 초대 토큰의 서명·만료를 검증해 키 문자열을 돌려준다. 실패는 null. */
export interface InviteTokenReader {
  read(token: string): Promise<string | null>;
}
