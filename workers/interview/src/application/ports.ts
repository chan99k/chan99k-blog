import type { KeyRecord } from "../domain/access/KeyRecord";
import type { UsageSnapshot } from "../domain/access/UsagePolicy";
import type { Drill } from "../domain/drill/Drill";
import type { DrillCursor } from "../domain/drill/DrillCursor";
import type { StuckRecord } from "../domain/drill/StuckRecord";
import type { Message, Session } from "../domain/interview/Session";
import type {
  SessionRecord,
  SessionTranscript,
  StoredReport,
} from "../domain/interview/SessionRecord";
import type { PostEvent } from "../domain/post/PostLifecycle";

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
  /**
   * 진행 중이던 세션의 사본을 지운다. 세션 기록을 지울 때, 만료를 기다리는 원문 사본이
   * 남지 않게 하려고 쓴다. 이미 없는 세션에도 조용히 성공한다.
   */
  remove(sessionId: string): Promise<void>;
}

/**
 * 저장한 자리를 가리키는 키. 지울 때 "이 세션의 것 아무거나"가 아니라 "바로 그것"을
 * 지목하려고 기록에 적어 둔다(TurnReceipt 와 같은 취지). 형식은 어댑터가 정한다.
 */
export type ArchiveKey = string;

/**
 * 끝난 면접의 보관소 (ADR-045 결정 10). 세션 기록과, 기록이 가리키는 대화 원문과 종료
 * 리포트를 담는다. 만료를 걸지 않는다. 지우는 것은 소유자가 누른 "지우기"뿐이다.
 *
 * 원문과 리포트를 읽고 지우는 메서드는 "누구의 어느 세션인가"(ArchiveRef)와 키를 함께
 * 받는다. 키는 항상 세션 기록에서 꺼낸 것이어야 하고, 요청에 실려 온 문자열을 넘기지
 * 않는다. 어댑터는 그 키가 그 주체와 세션의 것인지 대조하고 아니면 거부한다. 기록이
 * 잘못 쓰였거나 손상돼도 남의 원문을 읽거나 지우는 데까지 가지 않게 하려는 것이다.
 */
export interface ArchiveRef {
  keyId: string;
  sessionId: string;
}

export interface SessionRecordStore {
  findRecord(keyId: string, sessionId: string): Promise<SessionRecord | null>;
  saveRecord(record: SessionRecord): Promise<void>;
  /** 그 주체의 기록 전부. 순서는 보장하지 않는다 */
  listRecords(keyId: string): Promise<SessionRecord[]>;
  saveTranscript(keyId: string, transcript: SessionTranscript): Promise<ArchiveKey>;
  saveReport(keyId: string, report: StoredReport): Promise<ArchiveKey>;
  /** 키가 그 세션의 원문 키가 아니면 던진다 */
  readTranscript(of: ArchiveRef, key: ArchiveKey): Promise<SessionTranscript | null>;
  /** 키가 그 세션의 리포트 키가 아니면 던진다 */
  readReport(of: ArchiveRef, key: ArchiveKey): Promise<StoredReport | null>;
  /**
   * 그 세션의 원문이나 리포트 하나를 지운다. 이미 없는 키에도 조용히 성공한다.
   * 그 세션의 원문 키도 리포트 키도 아닌 것(세션 기록, 다른 세션이나 다른 주체의 것,
   * 다른 종류의 기록)은 던진다.
   */
  remove(of: ArchiveRef, key: ArchiveKey): Promise<void>;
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
  /** 그 주체의 막힘 기록 전부. (date, turn) 순이다. 기록 화면의 "이전 기록"이 쓴다 */
  listAllStuck(keyId: string): Promise<StuckRecord[]>;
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

/**
 * 저작 어드민(로컬 전용)이 다루는 포스트 frontmatter.
 * 필드는 velite.config.ts posts 컬렉션과 1:1이다(스키마 SSOT는 그쪽). `status`는
 * published|draft 둘뿐이고, 실제 진행 단계(review 포함)는 PostEventLog가 안다 -
 * 이 frontmatter는 velite가 읽는 공개 표면일 뿐 SSOT가 아니다.
 * 알려지지 않은 키(예: 이관 스크립트가 미래에 추가하는 필드)는 인덱스 시그니처로 보존한다.
 */
export interface PostFrontmatter {
  title: string;
  summary: string;
  publishedAt: string;
  category: string;
  tags: string[];
  status: "draft" | "published";
  updatedAt?: string;
  featured?: boolean;
  coverImage?: string;
  project?: string;
  source?: string;
  [unknownKey: string]: unknown;
}

export interface PostRecord {
  slug: string;
  /** content/posts/{category}/{slug}.md(x) 경로의 category. frontmatter.category와 같은 값이지만
   * 파일 위치 자체도 의미가 있어 어댑터가 따로 들고 있도록 둔다 */
  category: string;
  frontmatter: PostFrontmatter;
  /** frontmatter 구분선(`---`) 다음 본문. 바이트 그대로 - SavePostDraft가 아니면 건드리지 않는다 */
  body: string;
}

/**
 * 포스트 소스 파일 저장소. 읽고 쓰는 대상은 `content/posts/**` 파일이고,
 * 쓰기는 frontmatter만 다시 쓴다(본문 바이트 보존은 어댑터 책임).
 */
export interface PostStore {
  list(): Promise<PostRecord[]>;
  find(slug: string): Promise<PostRecord | null>;
  save(record: PostRecord): Promise<void>;
}

/**
 * 포스트 생애주기 이벤트 로그. append-only - 이 인터페이스에 삭제나 수정을 위한
 * 메서드를 추가하지 않는다. 그것이 애초에 이 로그를 두는 이유다(사용자 결정).
 */
export interface PostEventLog {
  append(slug: string, event: PostEvent): Promise<void>;
  read(slug: string): Promise<PostEvent[]>;
}
