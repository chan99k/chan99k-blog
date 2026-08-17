import type {
  AccessVerifier,
  BudgetLedger,
  CorpusReader,
  InterviewerModel,
  InviteTokenReader,
  KeyStore,
  SessionStore,
  UsageCounter,
} from "../../application/ports";
import { cloudflareAccessVerifier } from "../../infrastructure/access/CloudflareAccessVerifier";
import { claudeInterviewerModel } from "../../infrastructure/claude/ClaudeInterviewerModel";
import { hmacInviteTokenReader } from "../../infrastructure/crypto/InviteToken";
import { kvBudgetLedger } from "../../infrastructure/kv/KvBudgetLedger";
import { kvCorpusReader } from "../../infrastructure/kv/KvCorpusReader";
import { kvKeyStore } from "../../infrastructure/kv/KvKeyStore";
import { kvSessionStore } from "../../infrastructure/kv/KvSessionStore";
import { kvUsageCounter } from "../../infrastructure/kv/KvUsageCounter";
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
}

export function containerFor(env: Env): Container {
  return {
    keys: kvKeyStore(env.KEYS),
    sessions: kvSessionStore(env.SESSIONS),
    usage: kvUsageCounter(env.COUNTERS),
    budget: kvBudgetLedger(env.COUNTERS),
    corpus: kvCorpusReader(env.CORPUS),
    model: claudeInterviewerModel(env.ANTHROPIC_API_KEY, env.ANTHROPIC_BASE_URL),
    access: cloudflareAccessVerifier(env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD),
    invites: hmacInviteTokenReader(env.TOKEN_SIGNING_SECRET),
  };
}
