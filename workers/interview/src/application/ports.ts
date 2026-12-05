import type { KeyRecord, ReviewerKeyRecord } from "../domain/access/KeyRecord";
import type { UsageSnapshot } from "../domain/access/UsagePolicy";
import type { Drill } from "../domain/drill/Drill";
import type { DrillCursor } from "../domain/drill/DrillCursor";
import type { StuckRecord } from "../domain/drill/StuckRecord";
import type { Message, Session } from "../domain/interview/Session";
import type {
  SessionRecord,
  SessionSummary,
  SessionTranscript,
  StoredReport,
} from "../domain/interview/SessionRecord";
import type { CandidateCounts, CandidateSet } from "../domain/interview/Candidate";
import type { Expression, ExpressionStatus } from "../domain/interview/Expression";
import type { PostEvent } from "../domain/post/PostLifecycle";
import type { TokenUsage } from "../domain/budget/BudgetPolicy";
import type { DocRef, PublicBundle, PublicDoc } from "../domain/chat/PublicCorpus";
import type { ChatTurnRecord } from "../domain/chat/ChatRecord";
import type { UnansweredQuestion } from "../domain/chat/Unanswered";
import type { GateRefusal } from "../domain/chat/ChatGate";
import type { ChatConsent, ConsentItem } from "../domain/chat/Consent";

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

/** 누구의 어느 세션인가. 원문과 리포트의 자리는 이 둘로 정해진다 */
export interface ArchiveRef {
  keyId: string;
  sessionId: string;
}

/**
 * 저장소에서 값 하나를 읽은 결과. 셋 가운데 하나다.
 * - missing: 그 자리에 값이 없다
 * - value: 값이 있고 JSON 으로 풀렸다. 판과 모양은 호출부가 도메인의 함수로 확인한다
 * - corrupt: 값이 있는데 JSON 이 아니다. 다시 읽어도 같은 결과인, 값 자체의 손상이다
 *
 * 저장소가 실패한 경우(네트워크, 한도)는 이 셋에 넣지 않고 던진다. 둘을 가르는 이유:
 * 손상은 기다려도 낫지 않으니 치우는 쪽으로 가야 하고, 저장소의 실패는 잠시 뒤에 다시
 * 하면 된다. 같은 예외로 받으면 일시적인 오류에 되돌릴 수 없는 삭제를 하게 된다.
 */
export type Stored =
  | { kind: "missing" }
  | { kind: "value"; value: unknown }
  | { kind: "corrupt" };

/** 목록에서 빠진 기록 하나. 세션 id 와 이유만 든다. 주체와 내용은 싣지 않는다 */
export interface SkippedRecord {
  sessionId: string;
  /**
   * version: 판이 없거나 읽을 줄 모르는 판. unreadable: 손상됐다(JSON 이 아니거나, 객체가
   * 아니거나, 읽을 줄 아는 판인데 모양이 틀리다). 지우기로 치울 수 있는 것은 이것뿐이다.
   * foreign: 멀쩡한 기록인데 본문의 주인이 자리와 다르다. error: 읽다가 저장소가 실패했다
   */
  reason: "version" | "unreadable" | "foreign" | "error";
}

export interface RecordListing {
  summaries: SessionSummary[];
  skipped: SkippedRecord[];
}

/**
 * 끝난 면접의 보관소 (ADR-045 결정 10). 세션 기록과, 그 세션의 대화 원문과 종료 리포트를
 * 담는다. 만료를 걸지 않는다. 지우는 것은 소유자가 누른 "지우기"뿐이다.
 *
 * 원문과 리포트는 키가 아니라 "누구의 어느 세션인가"(ArchiveRef)로 읽고 지운다. 자리는
 * 어댑터가 그 둘로 계산한다. 호출부가 키를 들고 다니지 않으니 남의 키를 넘길 길이 없다.
 * ArchiveRef 의 주체는 항상 인증된 요청에서 온 값이어야 한다.
 */
export interface SessionRecordStore {
  /**
   * 저장된 값을 Stored 로 돌려준다. 판(schemaVersion)이나 주인을 확인하는 일은 호출부가
   * 도메인의 isKnownRecord, belongsTo 로 한다. 저장소가 실패했을 때만 던진다
   */
  findRecord(keyId: string, sessionId: string): Promise<Stored>;
  /**
   * 기록 자리를 통째로 지운다. 이미 없어도 조용히 성공한다. 손상된 기록을 치울 때만 쓴다.
   * 멀쩡한 기록의 지우기는 기록을 남기고 지운 시각만 적는다(markDeleted)
   */
  removeRecord(keyId: string, sessionId: string): Promise<void>;
  /** 기록을 쓰고, 목록이 기록을 하나씩 다시 읽지 않도록 목록용 요약도 함께 맞춘다 */
  saveRecord(record: SessionRecord): Promise<void>;
  /**
   * 그 주체의 기록 전부의 요약. 순서는 보장하지 않는다. 요약의 question 은 잘려 있을 수 있다.
   * 읽을 줄 모르는 판의 기록, 읽을 수 없는 기록, 읽다가 실패한 기록은 빼고 skipped 로 알린다.
   * 말없이 빼면 목록과 통계의 건수가 줄어든 이유를 알 길이 없다
   */
  listSummaries(keyId: string): Promise<RecordListing>;
  saveTranscript(keyId: string, transcript: SessionTranscript): Promise<void>;
  saveReport(keyId: string, report: StoredReport): Promise<void>;
  /**
   * 저장된 값을 Stored 로 돌려준다. 판과 모양을 확인하는 일은 호출부가 도메인의
   * isKnownTranscript, isKnownReport 로 한다. 저장소가 실패했을 때만 던진다
   */
  readTranscript(of: ArchiveRef): Promise<Stored>;
  readReport(of: ArchiveRef): Promise<Stored>;
  /** 그 세션의 원문을 지운다. 이미 없어도 조용히 성공한다 */
  removeTranscript(of: ArchiveRef): Promise<void>;
  /** 그 세션의 리포트를 지운다. 이미 없어도 조용히 성공한다 */
  removeReport(of: ArchiveRef): Promise<void>;
}

/** 후보 목록의 한 줄. 세션 id 와 상태별 건수만 든다. 문단과 근거는 싣지 않는다 */
export interface CandidateSummary {
  sessionId: string;
  classifiedAt: string;
  counts: CandidateCounts;
}

export interface CandidateListing {
  summaries: CandidateSummary[];
  /** 읽을 줄 모르는 판이거나 읽을 수 없어 뺀 문서. 이유는 세션 기록 목록과 같다 */
  skipped: SkippedRecord[];
}

/**
 * 표현 후보의 보관소 (조각 7b). 세션 하나의 후보를 문서 하나로 담는다. 만료를 걸지 않는다.
 * 자리는 ArchiveRef(인증된 주체와 검증된 세션 id)로 어댑터가 계산한다. 호출부가 키를 들고
 * 다니지 않으니 남의 주체의 후보에 닿을 길이 없다.
 */
export interface CandidateStore {
  /** 저장된 값을 Stored 로 돌려준다. 판과 주인의 확인은 호출부가 도메인 함수로 한다 */
  find(of: ArchiveRef): Promise<Stored>;
  /** 문서를 쓰고 목록용 요약(상태별 건수)도 함께 맞춘다 */
  save(set: CandidateSet): Promise<void>;
  /** 그 주체의 후보 문서 전부의 요약. 순서는 보장하지 않는다 */
  list(keyId: string): Promise<CandidateListing>;
  /** 그 세션의 후보 문서를 지운다. 이미 없어도 조용히 성공한다 */
  remove(of: ArchiveRef): Promise<void>;
  /**
   * 그 세션을 "분류 중"으로 표시한다. 이미 표시가 있으면 false 다. 연달아 누른 요청이 모델을 두 번
   * 부르지 않게 하려는 짧은 표시이고 잠금이 아니다(KV 에 조건부 쓰기가 없어 읽기와 쓰기 사이에 틈이
   * 남는다). 표시는 어댑터가 정한 시간이 지나면 저절로 사라진다. 분류가 도중에 죽어도 영영 막히지 않는다
   */
  claim(of: ArchiveRef): Promise<boolean>;
  /** "분류 중" 표시를 지운다. 이미 없어도 조용히 성공한다 */
  release(of: ArchiveRef): Promise<void>;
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
  /** 그 주체의 막힘 기록 전부. (date, turn) 순이다. 기록 화면의 "오늘의 질문 기록"이 쓴다 */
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
  /** 출력 토큰 상한. 없으면 어댑터의 기본값(면접 턴의 값)이다. 분류기가 더 크게 잡는다 */
  maxTokens?: number;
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
 * 승인한 표현 파일(C9K-467). 저작 어드민의 PostStore 와 같이 **로컬 전용**이다: 정본이 git 의 파일이라
 * 워커 컨테이너(containerFor)는 채우지 않고, 로컬 서버(local/server.ts)만 파일 어댑터를 꽂는다.
 * 본문은 바꾸지 않는다. 바꾸는 것은 status 하나뿐이라 save 가 아니라 setStatus 다
 */
export interface ExpressionStore {
  list(): Promise<Expression[]>;
  /** 같은 ref 가 여럿이면 published 를 먼저 돌려준다. 승인 취소가 이 값으로 "이미 draft"를 판정한다(C9K-469 L-c) */
  find(ref: string): Promise<Expression | null>;
  setStatus(ref: string, status: ExpressionStatus): Promise<void>;
}

/**
 * 포스트 생애주기 이벤트 로그. append-only - 이 인터페이스에 삭제나 수정을 위한
 * 메서드를 추가하지 않는다. 그것이 애초에 이 로그를 두는 이유다(사용자 결정).
 */
export interface PostEventLog {
  append(slug: string, event: PostEvent): Promise<void>;
  read(slug: string): Promise<PostEvent[]>;
}

// ─────────────────────────────────────────────────────────────
// 채팅 (ADR-045, 조각 5 C9K-432). 면접과 다른 도메인 묶음이다. 예산(BudgetLedger)과 접근(KeyStore, UsageCounter)은 공유한다
// ─────────────────────────────────────────────────────────────

/** CORPUS KV 의 `public:` 자료. 읽을 수 없거나 판이 다르면 null 이다 */
export interface PublicCorpus {
  bundle(): Promise<PublicBundle | null>;
  doc(ref: DocRef): Promise<PublicDoc | null>;
}

/**
 * 채팅 몫의 월 예산 장부. 실제 토큰으로 계산한 금액을 쌓는다(ADR-045 결정 6).
 * 턴을 시작할 때 추정 금액을 잡아 두고(tryReserve), 끝나면 실제 금액으로 바꾸고(settle), 실패하면 지운다(release).
 * 선점은 "상한 안인가 확인하고 잡기"를 한 번에 한다(어댑터는 전역 Durable Object 하나). 따로 하면 동시에 들어온 턴들이
 * 모두 "아직 여유 있음"을 보고 몫을 넘긴다(PR #44 리뷰 H1).
 */
export interface ChatLedger {
  /** 잡아 둔 금액을 포함한 지출에 costKrw 를 더해 ceilingKrw 를 넘지 않으면 잡고 영수증을 준다. 넘으면 null */
  tryReserve(costKrw: number, now: Date, ceilingKrw: number): Promise<TurnReceipt | null>;
  /**
   * 잡아 둔 금액을 실제 금액으로 바꾼다. 이미 지워진 영수증이어도 실제 금액은 쌓는다.
   * 돌려주는 값은 이 턴을 빼고 본 지출(before)과 정산 뒤 지출(after)이다. 알림 비율 계산에 쓴다
   */
  settle(receipt: TurnReceipt, costKrw: number): Promise<{ beforeKrw: number; afterKrw: number }>;
  /** 잡아 둔 금액을 지운다(환불). 이미 없어도 조용히 성공한다 */
  release(receipt: TurnReceipt): Promise<void>;
}

export type GateAcquired = { ok: true; lease: string; used: number };
export type GateRefused = { ok: false; reason: GateRefusal };

/**
 * 초대 링크(keyId)마다 채팅 턴을 한 줄로 세운다(PR #44 리뷰 H1). 처리 중인 턴은 하나뿐이고, 5초 간격과
 * 사용 턴 수를 함께 지킨다. 어댑터는 초대 링크마다 하나인 Durable Object 다. owner 도 같은 줄을 선다.
 */
export interface ChatGate {
  /** 처리 중이 있거나(busy) 5초가 안 됐으면(too_soon) 거절한다. 받아들이면 잠금과 이 줄이 센 사용 턴 수를 준다 */
  acquire(keyId: string, now: Date): Promise<GateAcquired | GateRefused>;
  /**
   * 잠금을 푼다. consumed 면 사용 턴 수를 하나 올린다. 다른 잠금이거나 이미 풀렸으면 아무 일도 없다.
   * 잠금은 일정 시간(GATE_LEASE_MS)이 지나면 저절로 풀린다(워커가 도중에 죽었을 때).
   * 돌려주는 값은 이 잠금을 아직 쥐고 있었는가다. 운영자가 그사이 줄을 지웠으면(기록 지우기, C9K-434) false 다.
   * 초대 턴은 false 면 턴 기록을 쓰지 않는다(지운 뒤에 기록이 다시 생기지 않게, C9K-471)
   */
  release(keyId: string, lease: string, consumed: boolean): Promise<boolean>;
}

/** 채팅의 기록. 본문은 담지 않는다. 기한(retainUntil)이 지나면 저장소가 지운다 */
export interface ChatRecordStore {
  saveTurn(record: ChatTurnRecord, retainUntil: Date): Promise<void>;
  saveUnanswered(question: UnansweredQuestion, retainUntil: Date): Promise<void>;
}

// ─────────────────────────────────────────────────────────────
// 운영 화면 (조각 8, C9K-434). 소유자만 부른다(routes/ops.ts 의 authMiddleware + ownerOnly).
// 채팅 기록을 읽고 초대 링크마다 지운다. 새 저장 위치는 없다: 조각 5 가 쓴 키를 읽고 지우기만 한다
// ─────────────────────────────────────────────────────────────

export type InviteClosureKind = "revoked" | "removed";

/**
 * 운영자가 초대를 닫았다는 표시(C9K-471, KV 되살아남 M2). KV 에는 조건부 쓰기가 없어서, 회수나 삭제와 거의 같은 순간에
 * 레코드를 읽어 얹어 쓰는 요청(초대 확인의 방문 기록, 채팅 동의)이 회수 전 레코드로 덮거나 지운 레코드를 되살릴 수 있다.
 * 이 표시는 강한 일관성을 가진 저장소(초대 링크마다의 InviteState DO)에 둔다. 운영자는 회수나 삭제 전에 표시를 남기고,
 * 레코드를 쓰는 쪽은 쓴 뒤에 표시를 읽어 회수를 다시 얹거나 레코드를 다시 지운다(InviteClosure.ts).
 * 표시는 남긴 때부터 90일 뒤에 지워진다
 */
export interface InviteClosure {
  /** 남은 표시. 없으면 null */
  read(keyId: string): Promise<InviteClosureKind | null>;
  /** 표시를 남긴다. removed 는 revoked 를 덮는다 */
  mark(keyId: string, kind: InviteClosureKind): Promise<void>;
}

/** KEYS 의 초대 레코드 목록과 삭제. 쓰기(회수)는 KeyStore.save 로 한다(만료 기한을 거는 곳이 거기다) */
export interface InviteDirectory {
  /** `invite:` 접두사의 reviewer 레코드 전부. 읽을 수 없거나 reviewer 가 아닌 값은 건너뛴다 */
  list(): Promise<ReviewerKeyRecord[]>;
  /** 레코드를 지운다. 없어도 성공이다. owner 레코드는 지우지 않는다(호출부가 막고 어댑터도 접두사로 막는다) */
  remove(keyId: string): Promise<void>;
}

/** 조각 5 가 DRILLS 에 남긴 채팅 기록(chat-turn:, unanswered:)을 읽고 지운다 */
export interface ChatRecordAdmin {
  /** 모든 초대 링크의 턴 기록 */
  listTurns(): Promise<ChatTurnRecord[]>;
  /** 이 초대 링크의 턴 기록만 지운다. 지운 개수를 준다. 다른 링크의 키는 건드리지 않는다 */
  removeTurns(keyId: string): Promise<number>;
  listUnanswered(): Promise<UnansweredQuestion[]>;
}

/** COUNTERS 의 초대 링크마다 집계(turn:<keyId>:<uuid>). 전역 월 예산(budget:)은 건드리지 않는다 */
export interface UsageAdmin {
  /** 이 초대 링크의 집계 키를 모두 지운다. 지운 개수를 준다 */
  clear(keyId: string): Promise<number>;
}

/** 초대 링크마다의 줄(InviteState DO 의 줄 필드) 상태 */
/**
 * 줄이 센 사용 턴 수만 읽는다. 남은 턴의 하한이다(UsagePolicy.usedTurns). 초대 확인과 채팅 상태가 쓴다.
 * 채팅 플래그와 상관없이 줄 DO 바인딩만 있으면 있다. 채팅을 끈 뒤에도 앞서 센 값이 남아 있어서다
 */
export interface ChatGateTally {
  /** 줄이 센 사용 턴 수. 상태가 없으면 0 */
  used(keyId: string): Promise<number>;
}

export interface ChatGateAdmin extends ChatGateTally {
  /** 줄(사용 턴 수, 잠금, 마지막 질문 시각)을 지운다. 방문 시각, 동의, 회수는 남긴다(C9K-492). 남은 상태가 없으면 지우기 알람도 지운다 */
  reset(keyId: string): Promise<void>;
}

/** 초대 링크의 바뀌는 상태를 한 번에 읽은 값(C9K-492). 시각은 ISO 다 */
export interface InviteStateView {
  /** 쓴 턴 수. 정본이다(포기한 턴은 refundTurn 으로 되돌린다) */
  used: number;
  firstSeenAt?: string;
  lastSeenAt?: string;
  consent?: ChatConsent;
  /** 회수한 시각. 없으면 회수되지 않았다 */
  revokedAt?: string;
}

/**
 * 초대 링크마다의 바뀌는 상태(C9K-492, 2026-12-05 소유자 결정). KV 초대 레코드는 발급 뒤 다시 쓰지 않고, 방문 시각, 동의,
 * 회수, 쓴 턴 수는 여기에 필드로 따로 쓴다. 한 필드의 쓰기가 다른 필드를 덮지 않는다(C9K-490 의 덮어쓰기 유실).
 * 어댑터는 줄(ChatGate)과 같은 초대 링크마다의 Durable Object(InviteState)다. 상태는 초대 만료 + 90일에 지워진다.
 * expiresAt 은 KV 초대 레코드의 만료(ISO)를 그대로 넘긴다. 지우기 기한을 거는 데 쓴다.
 * 유스케이스(초대 확인, 채팅 동의, 운영 화면의 지우기, 초대 턴)는 C9K-501 에서 이 포트로 옮긴다
 */
export interface InviteStateStore {
  /** 상태를 읽는다. 읽기만 하고 상태를 만들지 않는다. 없으면 used 0 */
  read(keyId: string): Promise<InviteStateView>;
  /** 방문을 적는다. 처음 시각은 한 번만, 최근 시각은 매번 */
  recordVisit(keyId: string, now: Date, expiresAt: string): Promise<void>;
  /** 동의를 적고 반영된 동의를 돌려준다. 이미 동의한 항목의 시각은 바꾸지 않는다 */
  recordConsent(keyId: string, items: readonly ConsentItem[], now: Date, expiresAt: string): Promise<ChatConsent>;
  /** 회수한다. 처음 회수한 시각을 남기고 되돌리지 않는다 */
  revoke(keyId: string, now: Date, expiresAt: string): Promise<void>;
  /**
   * 포기한 턴을 되돌린다. 턴마다 한 번이다: lease 가 마지막으로 사용 턴 수를 올린 잠금(release 의 consumed)일 때만 하나 내린다.
   * 같은 턴을 두 번 되돌리거나 세지 않은 턴을 되돌려도 다른 턴 몫은 깎이지 않는다. 줄이 지워진 뒤면 아무것도 하지 않는다.
   * 되돌렸는가를 돌려준다
   */
  refundTurn(keyId: string, lease: string): Promise<boolean>;
  /** 운영 화면의 "기록 지우기". 줄과 쓴 턴 수만 비우고 방문 시각, 동의, 회수는 남긴다 */
  reset(keyId: string): Promise<void>;
  /** "초대 레코드까지 지우기". 상태를 모두 지운다 */
  erase(keyId: string): Promise<void>;
}

/** 채팅 몫의 이번 달 지출(정산 + 잡아 둔 금액, 원). 읽기만 한다 */
export interface ChatSpendReader {
  spent(now: Date): Promise<number>;
}

export type ChatContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: "tool_result"; tool_use_id: string; content: string };

export interface ChatModelMessage {
  role: "user" | "assistant";
  content: ChatContentBlock[];
}

export interface ChatModelRequest {
  /** 시스템 프롬프트 덩어리. cache 가 true 인 덩어리 끝에 프롬프트 캐시 표시를 단다 */
  system: { text: string; cache: boolean }[];
  messages: ChatModelMessage[];
  tools: { name: string; description: string; inputSchema: Record<string, unknown> }[];
  /** none 이면 도구를 부르지 못한다. 마지막 호출이 답만 내게 할 때 쓴다 */
  toolChoice: "auto" | "none";
  maxTokens: number;
  /**
   * 턴을 버릴 때(방문자가 연결을 끊었을 때) 상류 요청을 끊는다. 끊긴 뒤에도 상류가 토큰을 계속 만들면
   * 비용이 새고, 응답 본문을 붙잡고 있으면 워커가 일을 마치지 못한다
   */
  signal?: AbortSignal;
}

export type ChatModelEvent =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: "usage"; usage: TokenUsage };

/**
 * 채팅 모델 한 번의 호출. 상류가 거절하면 스트림을 돌려주기 전에 던진다(그때는 비용이 없어 환불한다).
 * 스트림은 글자, 도구 호출, 사용량을 낸다. 사용량은 호출마다 한 번 이상 올 수 있고 더해서 쓴다.
 * 스트림 도중의 상류 오류(overloaded 등)와 끝 표시 없이 끊긴 스트림은 스트림이 던진다(유스케이스가 환불한다).
 */
export interface ChatModel {
  call(request: ChatModelRequest): Promise<AsyncIterable<ChatModelEvent>>;
}
