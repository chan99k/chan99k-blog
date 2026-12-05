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
    // 최상위만 적으면 web/node_modules/ 같은 중첩 경로가 수집돼 남의 테스트가 돈다.
    // scripts/ 의 테스트(발급 스크립트를 자식 프로세스로 돌린다)도 같은 이유로 루트 vitest 가 맡는다
    exclude: ["local/**", "scripts/**", "**/node_modules/**"],
    poolOptions: {
      workers: {
        // 테스트 파일마다 workerd 를 따로 띄우지 않고 런타임 하나에서 파일을 차례로 돌린다(C9K-473).
        // 기본값(파일마다 런타임)이면 이 풀(0.5)은 파일 수만큼(50여 개) workerd 를 상한 없이 한꺼번에
        // 띄운다. 그 부하로 Node 쪽 이벤트 루프가 밀리면 Node 와 workerd 사이 keep-alive 연결의 유휴 종료
        // 경쟁에 걸린다. workerd 는 서버로도 클라이언트로도 유휴 연결을 5초에 닫고, miniflare 3 의
        // loopback 서버(Node http)도 5초, undici 는 4초를 1초 단위 타이머로 재서 실제로는 4~6초에 닫는다.
        // 5초 언저리에 연결을 다시 쓰는 요청이 "Network connection lost"(workerd -> Node) 나
        // "other side closed"(Node -> workerd, 실행 끝의 저장소 초기화) 로 끊겼다. 런타임이 하나면
        // 부하가 없어지고 실행 끝 초기화가 마지막 파일 직후라 유휴 간격도 생기지 않는다.
        // 저장소 격리(isolatedStorage)와 fetchMock 초기화는 파일, 테스트 단위로 그대로다.
        // miniflare 4 는 loopback 서버의 keepAliveTimeout 을 0 으로 둔다. 그 판을 쓰는 풀로 올리면 다시 본다.
        singleWorker: true,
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
