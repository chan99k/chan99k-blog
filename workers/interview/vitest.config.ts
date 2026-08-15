import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";

export default defineWorkersConfig({
  test: {
    poolOptions: {
      workers: {
        // 실 설정이 아닌 테스트 전용 설정 — 이유는 wrangler.test.toml 상단 주석 참조
        wrangler: { configPath: "./wrangler.test.toml" },
        miniflare: {
          bindings: {
            TOKEN_SIGNING_SECRET: "test-signing-secret",
            TRIAL_KEY_SEED: "test-key-seed",
            ANTHROPIC_API_KEY: "test-anthropic-key",
          },
        },
      },
    },
  },
});
