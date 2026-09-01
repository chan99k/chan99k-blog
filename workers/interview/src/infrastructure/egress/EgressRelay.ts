import { DurableObject } from "cloudflare:workers";

/**
 * 상류로 나가는 요청의 **출발 위치를 고정**하기 위한 릴레이.
 *
 * 왜 필요한가: Anthropic은 홍콩을 지원 지역으로 두지 않는데(ADR-041), Worker가 어느
 * colo에서 나갈지는 우리가 못 고른다. `placement`도 답이 아니다 — 옮기는 것은 워커
 * 실행 위치이고, 대상이 anycast라 배치 프로브가 판단하지 못한다(실측 8/10 HKG).
 *
 * Durable Object는 다르다. **DO 안에서 나가는 subrequest는 DO가 놓인 colo에서 나가고,
 * DO의 위치는 우리가 지정한다.** 2026-09-01 실측(가짜 키로 api.anthropic.com 호출,
 * 3회 반복 동일):
 *
 * ```
 * 워커 자신 (대조군)   HKG   403 차단
 * DO apac-ne           NRT   401 통과   ← 채택
 * DO apac-se           HKG   403 차단   ← 동남아 힌트는 홍콩으로 간다
 * DO enam / weur       EWR / AMS  통과
 * DO jurisdiction us   LAX   통과
 * ```
 *
 * 하는 일은 전달뿐이다. 여기에 로직을 넣지 않는다 — 무엇을 보낼지는 어댑터가 정하고,
 * 이 클래스는 그것이 어디서 나가는지만 바꾼다.
 */
export class EgressRelay extends DurableObject {
  override async fetch(request: Request): Promise<Response> {
    return fetch(request);
  }
}

/**
 * 도쿄권. 한국에서 왕복 30-40ms라 체감 지연이 거의 없고, 이 권역(일본·한국)은 전부
 * Anthropic 지원 지역이다.
 *
 * 힌트는 보장이 아니다(`jurisdiction`과 달리 best effort). 권역 안 어디에 놓이든
 * 지원 지역이라 실무상 안전하고, 만에 하나 차단되면 턴 환불 + 브라우저 재시도가
 * 그대로 안전망으로 남는다(ADR-041). 확실성이 더 필요해지면
 * `EGRESS.jurisdiction("us")`로 내려간다 — 강제되지만 왕복이 120ms 이상 붙는다.
 */
const LOCATION_HINT = "apac-ne";

/**
 * 릴레이를 하나만 쓴다. 샤딩하지 않는 이유: DO는 대기 중인 I/O를 직렬화하지 않으므로
 * 전달만 하는 이 릴레이는 동시 요청에 막히지 않는다. 리뷰어 면접 규모에서 쪼갤 이유가
 * 없고, 인스턴스가 늘면 위치가 제각각 잡힐 여지만 생긴다.
 */
const RELAY_NAME = "claude";

/**
 * 전역 `fetch`와 같은 모양이되 DO를 거쳐 나가는 함수를 만든다.
 *
 * 바인딩이 없으면 전역 `fetch`로 떨어진다 — 단위 테스트(EGRESS 미바인딩)와 로컬
 * 연습 런타임이 이 경로를 탄다. 침묵 폴백이지만, 프로덕션에서 바인딩이 빠지면
 * 지역 차단이 즉시 되살아나 눈에 띈다.
 */
export function relayFetch(namespace: DurableObjectNamespace | undefined): typeof fetch {
  if (!namespace) return fetch;
  return (input: RequestInfo | URL, init?: RequestInit) => {
    const stub = namespace.get(namespace.idFromName(RELAY_NAME), {
      locationHint: LOCATION_HINT as DurableObjectLocationHint,
    });
    return stub.fetch(input as RequestInfo, init);
  };
}
