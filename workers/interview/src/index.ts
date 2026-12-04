import { openDrill } from "./application/usecases/OpenDrill";
import { createApp, guardThrownValues } from "./interfaces/http/app";
import { containerFor } from "./interfaces/http/container";
import { logCronFailed, logCronLogFailed, logOpen } from "./interfaces/http/routes/drill";
import type { Env } from "./types";

// Durable Object 클래스는 엔트리에서 내보내야 런타임이 찾는다.
// 어댑터를 고르는 곳이 엔트리뿐이라는 규칙(ADR-035)과도 어긋나지 않는다.
export { EgressRelay } from "./infrastructure/egress/EgressRelay";
export { ChatBudget, ChatKeyGate } from "./infrastructure/chat/ChatDurableObjects";

/**
 * Workers 엔트리. 어댑터를 KV·Claude HTTP로 고정하고, 미매칭 경로를 정적 자산에 넘긴다.
 * 자산 우선이 기본이라 fallback에 도달하는 건 이미 자산에 매칭되지 않은 경로뿐이고,
 * ASSETS.fetch가 not_found_handling에 따라 out/404.html을 404로 돌려준다.
 */
const app = createApp({
  resolve: containerFor,
  fallback: (c) => c.env.ASSETS.fetch(c.req.raw),
});

export default {
  // Error 가 아닌 값이 던져져도 같은 형식의 로그와 500 으로 끝낸다(app.ts)
  fetch: guardThrownValues(app.fetch),
  /**
   * 매일 아침 오늘의 질문을 연다. 같은 날 owner가 먼저 열었어도 OpenDrill이 읽기만 하고 끝난다.
   * 실패는 로그로만 남긴다. 재시도하지 않는다. owner가 /interview 에서 직접 열 수 있다.
   * 로그에는 오류의 종류만 남긴다. 문구에 KV 키(주체의 주소가 들어 있다)가 섞일 수 있다.
   */
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    const keyId = "owner:" + env.OWNER_EMAIL.toLowerCase();
    ctx.waitUntil(
      openDrill(containerFor(env), { keyId, now: new Date(controller.scheduledTime) })
        .then((result) => logOpen("cron", result), logCronFailed)
        // then 의 두 갈래 가운데 하나가 던지면 위에서는 잡히지 않는다. 열기는 끝났으니 따로 남긴다
        .catch(logCronLogFailed),
    );
  },
} satisfies ExportedHandler<Env>;
