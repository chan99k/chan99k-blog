import type {
  AccessVerifier,
  BudgetLedger,
  CandidateStore,
  CorpusReader,
  DrillSelector,
  DrillStore,
  InterviewerModel,
  InviteTokenReader,
  KeyStore,
  Notifier,
  PostEventLog,
  PostStore,
  SessionRecordStore,
  SessionStore,
  UsageCounter,
} from "../../application/ports";
import { cloudflareAccessVerifier } from "../../infrastructure/access/CloudflareAccessVerifier";
import { claudeInterviewerModel } from "../../infrastructure/claude/ClaudeInterviewerModel";
import { cyclicDrillSelector } from "../../infrastructure/drill/CyclicDrillSelector";
import { hmacInviteTokenReader } from "../../infrastructure/crypto/InviteToken";
import { relayFetch } from "../../infrastructure/egress/EgressRelay";
import { kvBudgetLedger } from "../../infrastructure/kv/KvBudgetLedger";
import { kvCandidateStore } from "../../infrastructure/kv/KvCandidateStore";
import { kvCorpusReader } from "../../infrastructure/kv/KvCorpusReader";
import { kvDrillStore } from "../../infrastructure/kv/KvDrillStore";
import { kvKeyStore } from "../../infrastructure/kv/KvKeyStore";
import { kvSessionRecordStore } from "../../infrastructure/kv/KvSessionRecordStore";
import { kvSessionStore } from "../../infrastructure/kv/KvSessionStore";
import { kvUsageCounter } from "../../infrastructure/kv/KvUsageCounter";
import { slackNotifier } from "../../infrastructure/slack/SlackNotifier";
import type { Env } from "../../types";

/**
 * 합성 루트(composition root) — 바인딩을 어댑터로 바꾸는 유일한 지점.
 * 유스케이스는 Env를 모르고, 라우트는 KV를 모른다. 둘을 여기서만 잇는다.
 */
export interface Container {
  keys: KeyStore;
  sessions: SessionStore;
  usage: UsageCounter;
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
}

export function containerFor(env: Env): Container {
  return {
    keys: kvKeyStore(env.KEYS),
    sessions: kvSessionStore(env.SESSIONS),
    usage: kvUsageCounter(env.COUNTERS),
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
  };
}

const unconfiguredNotifier: Notifier = {
  notify: async () => {
    throw new Error("slack webhook not configured");
  },
};
