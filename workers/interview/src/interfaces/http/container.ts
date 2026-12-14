import type {
  AccessVerifier,
  BudgetLedger,
  CandidateStore,
  ChatGate,
  ChatLedger,
  ChatModel,
  InviteStateStore,
  ChatRecordAdmin,
  ChatRecordStore,
  ChatSpendReader,
  PublicCorpus,
  CorpusReader,
  DrillSelector,
  DrillStore,
  ExpressionStore,
  FaqDraftStore,
  InterviewerModel,
  InviteTokenReader,
  KeyStore,
  Notifier,
  PostEventLog,
  PostStore,
  SessionRecordStore,
  SessionStore,
} from "../../application/ports";
import { inviteLinks, type InviteLinks } from "../../application/usecases/InviteLinks";
import { cloudflareAccessVerifier } from "../../infrastructure/access/CloudflareAccessVerifier";
import {
  durableChatGate,
  durableInviteState,
  durableChatLedger,
  durableChatSpend,
} from "../../infrastructure/chat/ChatDurableObjects";
import { claudeChatModel } from "../../infrastructure/claude/ClaudeChatModel";
import { claudeInterviewerModel } from "../../infrastructure/claude/ClaudeInterviewerModel";
import { cyclicDrillSelector } from "../../infrastructure/drill/CyclicDrillSelector";
import { hmacInviteTokenReader } from "../../infrastructure/crypto/InviteToken";
import { relayFetch } from "../../infrastructure/egress/EgressRelay";
import { kvBudgetLedger } from "../../infrastructure/kv/KvBudgetLedger";
import { kvChatRecordAdmin, kvChatRecordStore } from "../../infrastructure/kv/KvChatRecordStore";
import { kvPublicCorpus } from "../../infrastructure/kv/KvPublicCorpus";
import { kvCandidateStore } from "../../infrastructure/kv/KvCandidateStore";
import { kvCorpusReader } from "../../infrastructure/kv/KvCorpusReader";
import { kvDrillStore } from "../../infrastructure/kv/KvDrillStore";
import { kvInviteDirectory, kvKeyStore } from "../../infrastructure/kv/KvKeyStore";
import { kvSessionRecordStore } from "../../infrastructure/kv/KvSessionRecordStore";
import { kvSessionStore } from "../../infrastructure/kv/KvSessionStore";
import { slackNotifier } from "../../infrastructure/slack/SlackNotifier";
import type { Env } from "../../types";

/**
 * 합성 루트(composition root) — 바인딩을 어댑터로 바꾸는 유일한 지점.
 * 유스케이스는 Env를 모르고, 라우트는 KV를 모른다. 둘을 여기서만 잇는다.
 */
export interface Container {
  keys: KeyStore;
  sessions: SessionStore;
  budget: BudgetLedger;
  corpus: CorpusReader;
  model: InterviewerModel;
  access: AccessVerifier;
  invites: InviteTokenReader;
  drills: DrillStore;
  /** 끝난 면접의 세션 기록, 대화 원문, 종료 리포트 (ADR-045 결정 10) */
  records: SessionRecordStore;
  /** 끝난 면접에서 뽑은 표현 후보 (조각 7b) */
  candidates: CandidateStore;
  selector: DrillSelector;
  notifier: Notifier;
  /**
   * 저작 어드민(로컬 전용, ADR-039와 같은 성격)이 쓰는 두 포트. **일부러 optional이다** -
   * 워커 컨테이너(containerFor)는 이 둘을 채우지 않는다. routes/posts.ts가 undefined를
   * 보면 404로 끝내므로, 프로덕션에 어드민 쓰기 경로가 아예 없다는 사실이 라우팅이 아니라
   * 타입으로 드러난다(이 필드를 채우지 않는 한 그 경로는 열리지 않는다).
   */
  posts?: PostStore;
  postEvents?: PostEventLog;
  /**
   * 승인한 표현 파일(C9K-467). posts 와 같은 이유로 optional 이고 로컬 서버만 채운다. 정본이 git 의 파일이라
   * 워커에는 쓸 곳이 없다. 비어 있으면 routes/review.ts 의 표현 경로가 404 다.
   */
  expressions?: ExpressionStore;
  /** 표현을 FAQ 로 올릴 때 새 FAQ 파일을 만든다(C9K-436). expressions 와 같이 로컬 서버만 채운다 */
  faqDrafts?: FaqDraftStore;
  /**
   * 초대 채팅(ADR-045, 조각 5). 면접과 다른 도메인 묶음이다. 비어 있으면 채팅이 꺼진 것이다: 기능 플래그
   * CHAT_ENABLED 가 "true" 가 아니거나, 줄과 장부의 Durable Object 바인딩이 없다. 그때 routes/chat.ts 는
   * 자유 질문과 동의를 404 로 끝내고 모델을 부르지 않는다. 로컬 연습 런타임(local/server.ts)도 채우지 않는다.
   */
  chat?: ChatPorts;
  /**
   * 초대 링크 module(ADR-049, C9K-501). 초대 확인, 채팅 상태와 동의, 초대 턴, 운영 화면이 초대 링크의 방문, 동의, 회수, 지우기,
   * 쓴 턴 수를 모두 이것으로 다룬다. 워커는 채팅 플래그와 상관없이 늘 채운다. 상태 DO 바인딩(INVITE_STATE)이 없으면 상태가
   * 늘 닿지 않는 module 이 된다: 초대 확인은 방문 시각 없이 성공하고 채팅과 운영 화면의 지우기는 503 이다
   */
  inviteLinks: InviteLinks;
  /**
   * 운영 화면(조각 8, C9K-434). 채팅 기록을 읽는다(초대 링크마다의 회수와 지우기는 inviteLinks). 채팅 플래그와 상관없이 워커가 채운다:
   * 채팅을 끈 뒤에도 남은 기록을 보고 지울 수 있어야 한다(처리방침의 삭제 요청). 로컬 연습 런타임은 채우지 않아
   * routes/ops.ts 가 404 로 끝난다. 소유자 검사는 라우트가 한다
   */
  ops?: OpsPorts;
}

export interface OpsPorts {
  /** 턴 기록과 답하지 못한 질문을 읽는다. 초대 링크마다의 지우기는 inviteLinks 가 한다 */
  chatRecords: Pick<ChatRecordAdmin, "listTurns" | "listUnanswered">;
  /** 장부 DO 바인딩이 없으면 비어 있다 */
  chatSpend?: ChatSpendReader;
}

export interface ChatPorts {
  publicCorpus: PublicCorpus;
  chatLedger: ChatLedger;
  chatGate: ChatGate;
  chatModel: ChatModel;
  chatRecords: ChatRecordStore;
}

export function containerFor(env: Env): Container {
  const keys = kvKeyStore(env.KEYS);
  const chatRecordAdmin = kvChatRecordAdmin(env.DRILLS);
  return {
    keys,
    sessions: kvSessionStore(env.SESSIONS),
    budget: kvBudgetLedger(env.COUNTERS),
    corpus: kvCorpusReader(env.CORPUS),
    // 모델 호출만 EgressRelay를 거친다. 상류가 지역으로 거부하는 유일한 호출이고,
    // 나머지(KV·Access JWKS)는 경유지를 바꿀 이유가 없다.
    model: claudeInterviewerModel(
      env.ANTHROPIC_API_KEY,
      env.ANTHROPIC_BASE_URL,
      relayFetch(env.EGRESS),
    ),
    access: cloudflareAccessVerifier(env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD),
    invites: hmacInviteTokenReader(env.TOKEN_SIGNING_SECRET),
    drills: kvDrillStore(env.DRILLS),
    // 오늘의 질문과 같은 네임스페이스다. 둘 다 소유자만 읽는 만료 없는 기록이고,
    // 키 접두사(session:, transcript:, report:)가 drill:, stuck:, cursor: 와 겹치지 않는다
    records: kvSessionRecordStore(env.DRILLS),
    // 세션 기록과 같은 네임스페이스다. 접두사 candidate: 가 다른 키와 겹치지 않는다
    candidates: kvCandidateStore(env.DRILLS),
    selector: cyclicDrillSelector(),
    // 웹훅이 없어도 워커는 뜬다. 알림만 실패해 OpenDrill의 notified:false 경로(E2)로 간다
    notifier: env.SLACK_DRILL_WEBHOOK_URL
      ? slackNotifier(env.SLACK_DRILL_WEBHOOK_URL)
      : unconfiguredNotifier,
    chat: chatPortsFor(env),
    inviteLinks: inviteLinks({
      keys,
      directory: kvInviteDirectory(env.KEYS),
      state: env.INVITE_STATE ? durableInviteState(env.INVITE_STATE) : unreachableInviteState,
      chatRecords: chatRecordAdmin,
    }),
    ops: {
      chatRecords: chatRecordAdmin,
      ...(env.CHAT_BUDGET ? { chatSpend: durableChatSpend(env.CHAT_BUDGET) } : {}),
    },
  };
}

/** 상태 DO 바인딩이 없는 환경의 상태. 모든 호출이 실패한다(초대 링크 module 이 그 실패를 장애로 다룬다) */
const unreachableInviteState: InviteStateStore = {
  read: () => Promise.reject(new Error("INVITE_STATE binding missing")),
  recordVisit: () => Promise.reject(new Error("INVITE_STATE binding missing")),
  recordConsent: () => Promise.reject(new Error("INVITE_STATE binding missing")),
  revoke: () => Promise.reject(new Error("INVITE_STATE binding missing")),
  countTurn: () => Promise.reject(new Error("INVITE_STATE binding missing")),
  refundTurn: () => Promise.reject(new Error("INVITE_STATE binding missing")),
  reset: () => Promise.reject(new Error("INVITE_STATE binding missing")),
  erase: () => Promise.reject(new Error("INVITE_STATE binding missing")),
};

/** 채팅이 켜져 있을 때만 포트를 만든다. 플래그와 바인딩이 모두 있어야 한다 */
function chatPortsFor(env: Env): ChatPorts | undefined {
  if (env.CHAT_ENABLED !== "true" || !env.INVITE_STATE || !env.CHAT_BUDGET) return undefined;
  return {
    // 공개 자료는 public: 접두사만 읽는다. 면접의 posts:, persona: 와 같은 네임스페이스다
    publicCorpus: kvPublicCorpus(env.CORPUS),
    chatLedger: durableChatLedger(env.CHAT_BUDGET),
    chatGate: durableChatGate(env.INVITE_STATE),
    // 면접과 같은 경로(Gateway, EgressRelay)로 나간다
    chatModel: claudeChatModel(env.ANTHROPIC_API_KEY, env.ANTHROPIC_BASE_URL, relayFetch(env.EGRESS)),
    chatRecords: kvChatRecordStore(env.DRILLS),
  };
}

const unconfiguredNotifier: Notifier = {
  notify: async () => {
    throw new Error("slack webhook not configured");
  },
};
