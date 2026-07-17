import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";

export default defineWorkersConfig({
  test: {
    poolOptions: {
      workers: {
        wrangler: { configPath: "./wrangler.toml" },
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
