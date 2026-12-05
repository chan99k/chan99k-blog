/**
 * KV 집계의 키 형식. 전역 월 예산(KvBudgetLedger)이 쓴다. 도메인은 "총 몇 턴 썼는가"만 알고,
 * 그것이 어떤 문자열로 저장되는지는 여기서만 안다.
 *
 * 왜 값을 1씩 올리지 않고 키를 하나씩 쌓는가 —
 * KV에는 원자적 증가가 없고 읽기가 최대 60초까지 낡는다. `read → +1 → put`으로 세면
 * 동시 요청이 같은 낡은 값을 읽고 같은 값을 덮어써 증가분이 사라진다(lost update).
 * 2026-08-31 실측: 병렬 20턴이 카운터 1로 기록됐다.
 *
 * 턴마다 고유 키를 쓰면 겹칠 대상이 없어 덮어쓰기가 원천적으로 불가능하다. 세는 값이
 * 아니라 키의 개수이므로 경쟁이 성립하지 않는다. 대가는 읽기가 get 하나에서 list로
 * 바뀌는 것이다.
 *
 * 초대 링크마다의 쓴 턴 수(예전 turn:<keyId>:<uuid> 영수증)는 여기를 떠나 초대 링크 상태(InviteState DO)의 카운트로 옮겼다
 * (ADR-049 결정 3, C9K-501). 남은 turn: 키는 쓴 때 건 기한(초대 만료 + 1일)에 KV 가 지운다.
 */

/**
 * 접두사 아래 키 개수를 센다. 페이지를 끝까지 따라간다 —
 * 첫 페이지만 세면 상한을 넘긴 사용량이 상한 이하로 보인다.
 */
export async function countTally(counters: KVNamespace, prefix: string): Promise<number> {
  let total = 0;
  let cursor: string | undefined;
  for (;;) {
    const page = await counters.list({ prefix, cursor });
    total += page.keys.length;
    if (page.list_complete) return total;
    cursor = page.cursor;
  }
}

/**
 * 하나를 기록하고 그 키를 돌려준다. 값이 아니라 키의 존재가 곧 집계이므로 본문은
 * 자리표시자다. 키가 매번 다르기 때문에 동시 호출이 서로를 덮어쓰지 않는다.
 */
export async function addTally(
  counters: KVNamespace,
  prefix: string,
  ttlSec: number,
): Promise<string> {
  const name = `${prefix}${crypto.randomUUID()}`;
  await counters.put(name, "1", { expirationTtl: ttlSec });
  return name;
}

/** 접두사 아래 키 이름을 모두 모은다. 페이지를 끝까지 따라간다(운영 화면의 읽기와 지우기, C9K-434) */
export async function listKeyNames(ns: KVNamespace, prefix: string): Promise<string[]> {
  const names: string[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await ns.list({ prefix, cursor });
    for (const k of page.keys) names.push(k.name);
    if (page.list_complete) return names;
    cursor = page.cursor;
  }
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export const UUID_PATTERN = UUID;
