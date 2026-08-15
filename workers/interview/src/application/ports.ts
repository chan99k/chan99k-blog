import type { KeyRecord } from "../domain/access/KeyRecord";
import type { UsageSnapshot } from "../domain/access/UsagePolicy";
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

export interface UsageCounter {
  read(key: string): Promise<UsageSnapshot>;
  /**
   * 한 턴을 소비한다. retainUntil은 "이 집계가 언제까지 의미 있는가"라는 도메인 사실이고,
   * 그것을 저장소 TTL로 옮기는 건 어댑터의 일이다.
   */
  consume(key: string, retainUntil: Date): Promise<void>;
}

export interface BudgetLedger {
  spent(now: Date): Promise<number>;
  accrue(now: Date): Promise<void>;
}

export interface CorpusReader {
  persona(): Promise<string>;
  publishedPosts(): Promise<string[]>;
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
