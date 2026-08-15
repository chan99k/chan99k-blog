import type { Env } from "../src/types";

declare module "cloudflare:test" {
  // 멤버 없는 interface 확장이 아니라 별칭이면 같은 효과를 얻으면서
  // no-empty-object-type에 걸리지 않는다.
  type ProvidedEnv = Env;
}
