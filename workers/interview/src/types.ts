/**
 * 플랫폼 바인딩. Cloudflare 타입을 끌고 오므로 infrastructure·interfaces 계층에서만
 * 참조한다 — domain·application은 이 파일을 import하지 않는다(ESLint로 강제).
 */
export interface Env {
  KEYS: KVNamespace;
  SESSIONS: KVNamespace;
  COUNTERS: KVNamespace;
  CORPUS: KVNamespace;
  TOKEN_SIGNING_SECRET: string;
  TRIAL_KEY_SEED: string;
  ANTHROPIC_API_KEY: string;
  ASSETS: Fetcher; // 블로그 정적 산출물 서빙
}
