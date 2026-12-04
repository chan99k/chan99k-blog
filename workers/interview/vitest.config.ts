import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";

export default defineWorkersConfig({
  // vite 는 postcss 설정을 config.root 에서 위로 찾아 올라가 루트 postcss.config.mjs 를 읽고,
  // 그 설정이 루트 의존성 @tailwindcss/postcss 를 요구한다(C9K-464). 워커는 CSS 가 없으니
  // 인라인 객체를 주어 탐색 자체를 끈다(vite 5: 객체면 postcssrc 를 부르지 않는다)
  css: { postcss: {} },
  test: {
    // local/은 Node 전용 연습 런타임이다 — workers 풀(workerd)에는 node:child_process가
    // 없어 여기서 돌 수 없다. 루트 vitest(node 환경)가 그쪽을 맡는다.
    // exclude를 명시하면 vitest 기본값(**/node_modules/**)이 덮어써진다 —
    // 최상위만 적으면 web/node_modules/ 같은 중첩 경로가 수집돼 남의 테스트가 돈다
    exclude: ["local/**", "**/node_modules/**"],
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
            // 채팅 경로 테스트가 켠 상태를 쓴다. 꺼진 상태는 test/http/chat.test.ts 가 env 를 바꿔 따로 본다
            CHAT_ENABLED: "true",
          },
        },
      },
    },
  },
});
