import type { Env } from "../src/types";

declare module "cloudflare:test" {
  // interface로 둬야 한다. 라이브러리의 ProvidedEnv가 interface라 선언 병합은
  // interface끼리만 된다. `type ProvidedEnv = Env` 별칭은 병합되지 않아 env가
  // 빈 타입이 되고 tsc가 테스트 전체에서 65건을 낸다(b44cb9f에서 그렇게 깨졌다).
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface ProvidedEnv extends Env {}
}
