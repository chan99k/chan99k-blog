export interface Env {
  KEYS: KVNamespace;
  SESSIONS: KVNamespace;
  COUNTERS: KVNamespace;
  CORPUS: KVNamespace;
  TOKEN_SIGNING_SECRET: string;
  TRIAL_KEY_SEED: string;
  ANTHROPIC_API_KEY: string;
}

export class AppError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export interface SessionState {
  sessionId: string;
  key: string;
  phase: number;
  turnCount: number;
  messages: { role: "user" | "assistant"; content: string }[];
  startedAt: string;
}
