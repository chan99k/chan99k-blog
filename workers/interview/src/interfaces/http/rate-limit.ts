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
 *
 * 잔여 턴 헤더는 반드시 next() 뒤에, 환불하지 않은 응답에만 단다. 앞에서 달면 Hono 가 준비
 * 헤더에만 넣어 두는데, 핸들러가 직접 만든 Response(SSE 스트림)는 그 헤더를 받지 못한다.
 * 또 onError 가 만드는 오류 응답에는 실려, 환불된 턴을 빠진 것처럼 보이게 한다.
 *
 * 검사의 빈 곳: 핸들러가 직접 만든 Response(SSE 스트림)에 이 헤더가 실리는지는 지금
 * 검사되지 않는다. 그 검사는 reviewer 쿠키로 면접 답변 경로를 지나는 테스트였는데, 면접이
 * owner 전용이 되면서(C9K-426) reviewer 가 SSE 경로에 닿지 못해 함께 사라졌다. 남은
 * 테스트(test/http/rate-limit.test.ts)는 c.json 응답만 본다. 초대 채팅(조각 5)은 이 미들웨어를
 * 쓰지 않는다. 턴을 유스케이스(AnswerChat)가 검사를 다 통과한 뒤에 소비하고 환불하며, 잔여 헤더는
 * chatStreamResponse 가 직접 단다(test/http/chat.test.ts 가 SSE 응답의 헤더를 본다).
 */
export const rateLimitMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("stage", "limit");
  const { keys, usage } = c.get("container");
  const allowance = await consumeTurnAllowance({ keys, usage }, c.get("key"), new Date());

  // 핸들러(AnswerTurn)가 마지막 턴인지 알아야 한다. 헤더와 달리 next() 전에 넣는다 -
  // 핸들러가 읽는 값이라 아래 x-turns-remaining 헤더 규칙과 무관하다. owner 는 계량하지 않아 null
  c.set("turnsRemaining", allowance ? allowance.turnsRemaining : null);

  c.set("stage", "handler");
  await next();
  c.set("stage", "limit");

  if (!allowance) return;

  // 환불이 실패해도 원래 응답을 바꾸지 않는다. 과금이 한 턴 더 되는 쪽이,
  // 리뷰어에게 엉뚱한 오류를 보여주는 쪽보다 낫다.
  if (c.error) {
    await usage.release(allowance.receipt).catch(() => undefined);
    // TODO(SessionLifecycle): 여기서 세션에 "failed" 이벤트를 남기지 않는다.
    // 이 미들웨어는 세션을 읽거나 쓰지 않는다 - sessionId도 모르고 SessionStore도
    // 주입받지 않는다. 지금 AnswerTurn.ts는 성공한 턴만 session.save()를 부른다
    // (onComplete 안에서 한 번). 실패 시 세션을 불러와 failed를 append하고 다시
    // save하려면 이 미들웨어에 SessionStore 의존성을 새로 넣어야 하는데, 그건
    // "턴 환불"이라는 작은 책임에 세션 IO를 얹는 구조 변경이고, 최근 저장 경합
    // 수정(7c0d671)이 있던 자리라 작게 끝나지 않는다. 그래서 지금은 손대지 않는다.
    return;
  }
  c.header("x-turns-remaining", String(allowance.turnsRemaining));
};
