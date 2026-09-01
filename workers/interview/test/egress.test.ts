import { env } from "cloudflare:test";
import { describe, it, expect } from "vitest";
import { relayFetch } from "../src/infrastructure/egress/EgressRelay";

/**
 * 릴레이가 실제로 도쿄에서 나가는지는 여기서 못 잰다 — 배포된 환경에서만 관측된다
 * (2026-09-01 실측은 ADR-042에 있다). 여기서 막는 것은 폴백이 조용히 상시화되는 쪽이다.
 * 바인딩이 있는데도 전역 fetch로 떨어지면 지역 차단이 되살아나는데, 그 실패는
 * colo 운에 따라 간헐적이라 원인을 되짚기가 어렵다.
 */
describe("relayFetch", () => {
  it("바인딩이 없으면 전역 fetch로 떨어진다 (테스트·로컬 경로)", () => {
    expect(relayFetch(undefined)).toBe(fetch);
  });

  it("바인딩이 있으면 전역 fetch를 쓰지 않는다", () => {
    expect(env.EGRESS).toBeDefined();
    expect(relayFetch(env.EGRESS)).not.toBe(fetch);
  });
});
