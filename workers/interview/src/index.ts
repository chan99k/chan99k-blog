import { createApp } from "./interfaces/http/app";
import { containerFor } from "./interfaces/http/container";

// Durable Object 클래스는 엔트리에서 내보내야 런타임이 찾는다.
// 어댑터를 고르는 곳이 엔트리뿐이라는 규칙(ADR-035)과도 어긋나지 않는다.
export { EgressRelay } from "./infrastructure/egress/EgressRelay";

/**
 * Workers 엔트리. 어댑터를 KV·Claude HTTP로 고정하고, 미매칭 경로를 정적 자산에 넘긴다.
 * 자산 우선이 기본이라 fallback에 도달하는 건 이미 자산에 매칭되지 않은 경로뿐이고,
 * ASSETS.fetch가 not_found_handling에 따라 out/404.html을 404로 돌려준다.
 */
export default createApp({
  resolve: containerFor,
  fallback: (c) => c.env.ASSETS.fetch(c.req.raw),
});
