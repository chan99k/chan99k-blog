import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";

export default defineWorkersConfig({
  test: {
    poolOptions: {
      workers: {
        // 실 설정이 아닌 테스트 전용 설정 — 이유는 wrangler.test.toml 상단 주석 참조
        wrangler: { configPath: "./wrangler.test.toml" },
        miniflare: {
          // 전부 더미값이다. 실 시크릿은 wrangler secret으로만 주입한다.
          bindings: {
            TOKEN_SIGNING_SECRET: "test-signing-secret",
            ANTHROPIC_API_KEY: "test-anthropic-key",
            ACCESS_TEAM_DOMAIN: "test-team.cloudflareaccess.com",
            ACCESS_AUD: "test-aud-tag",
            OWNER_EMAIL: "me@example.com",
          },
        },
      },
    },
  },
});
