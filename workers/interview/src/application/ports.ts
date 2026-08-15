import type { KeyRecord } from "../domain/access/KeyRecord";
import type { UsageSnapshot, UsageWindow } from "../domain/access/UsagePolicy";
import type { Message, Session } from "../domain/interview/Session";

/**
 * 유스케이스가 바깥 세계에 요구하는 것들. 구현은 infrastructure/에 있고,
 * 테스트는 in-memory 구현을 꽂아 KV·네트워크 없이 돈다.
 */

export interface KeyStore {
  find(key: string): Promise<KeyRecord | null>;
}

export interface SessionStore {
  find(sessionId: string): Promise<Session | null>;
  save(session: Session): Promise<void>;
}

export interface UsageCounter {
  read(key: string, now: Date): Promise<UsageSnapshot>;
  consume(key: string, windows: UsageWindow[], now: Date): Promise<void>;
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
