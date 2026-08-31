import type { MiddlewareHandler } from "hono";
import { consumeTurnAllowance } from "../../application/usecases/ConsumeTurnAllowance";
import type { AppEnv } from "./app";

/**
 * 한도 판정 자체는 domain(UsagePolicy)이, 카운터 저장은 infrastructure가 한다.
 * 여기 남는 건 "언제 부르는가"뿐 — 모델 호출 라우트 앞이다.
 *
 * 소비와 환불이 같은 자리에 있는 이유: 소비를 여기서 하고 환불을 onError에서 하면
 * 두 규칙이 갈라져, 한쪽만 고쳤을 때 턴이 새거나 이중으로 빠진다.
 *
 * **try/catch로 감싸지 말 것.** Hono는 핸들러가 던진 오류를 미들웨어로 되던지지 않고
 * 내부에서 붙잡아 onError로 보낸다. `await next()`는 정상 반환하므로 catch 블록은
 * 영원히 실행되지 않는다 — 2026-08-31에 이렇게 짰다가 테스트로 잡았다. 대신 오류는
 * `c.error`에 실려 온다.
 *
 * 왜 상태코드가 아니라 c.error를 보는가: 스트리밍이 시작된 뒤의 실패는 200 응답 안의
 * SSE 오류 이벤트로 나간다. 그건 모델이 이미 토큰을 만든 뒤라 환불 대상이 아니다.
 * c.error가 있다는 건 스트림을 반환하기도 전에 던졌다는 뜻이고, 그때만 청구할 근거가 없다.
 *
 * 2026-08-31: 상류(Anthropic)가 지원하지 않는 지역으로 나간 요청이 403으로 잘리는
 * 일이 잦아 이 환불이 필요해졌다. 그전에는 실패해도 턴만 사라졌다.
 */
export const rateLimitMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const { keys, usage } = c.get("container");
  const receipt = await consumeTurnAllowance({ keys, usage }, c.get("key"), new Date());

  await next();

  // 환불이 실패해도 원래 응답을 바꾸지 않는다. 과금이 한 턴 더 되는 쪽이,
  // 리뷰어에게 엉뚱한 오류를 보여주는 쪽보다 낫다.
  if (receipt && c.error) await usage.release(receipt).catch(() => undefined);
};
