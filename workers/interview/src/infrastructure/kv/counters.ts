/**
 * KV 집계의 키 형식과 TTL. 도메인은 "총 몇 턴 썼는가"만 알고,
 * 그것이 어떤 문자열로 저장되고 언제 사라지는지는 여기서만 안다.
 *
 * 왜 값을 1씩 올리지 않고 키를 하나씩 쌓는가 —
 * KV에는 원자적 증가가 없고 읽기가 최대 60초까지 낡는다. `read → +1 → put`으로 세면
 * 동시 요청이 같은 낡은 값을 읽고 같은 값을 덮어써 증가분이 사라진다(lost update).
 * 2026-08-31 실측: 병렬 20턴이 카운터 1로 기록됐다. 초대 총량(계층2)과 전역 월
 * 예산(계층4)이 같은 구현을 공유해 비용 방어선 두 겹이 한꺼번에 뚫렸다.
 *
 * 턴마다 고유 키를 쓰면 겹칠 대상이 없어 덮어쓰기가 원천적으로 불가능하다. 세는 값이
 * 아니라 키의 개수이므로 경쟁이 성립하지 않는다. 대가는 읽기가 get 하나에서 list로
 * 바뀌는 것인데, 상한이 초대당 수십·월 수백 단위라 감당 가능하다.
 *
 * 남는 취약 구간: list도 완전 강일관은 아니라, 방금 쓴 키가 곧바로 안 보여 아주 짧은
 * 순간의 초과는 남을 수 있다. 완전한 원자성이 필요해지면 Durable Objects로 옮긴다 —
 * 벤더 종속이 깊어지므로(ADR-028) 그때는 ADR을 먼저 쓴다.
 */

import { TALLY_RETAIN_AFTER_EXPIRY_MS } from "../../domain/access/UsagePolicy";

const MIN_TTL_SEC = 60; // KV expirationTtl 하한
// 만료 직후 집계가 먼저 사라져 잔여가 되살아나는 걸 방지. 운영 요약이 같은 값으로 "셀 것이 없는 초대"를 가린다
const TTL_MARGIN_SEC = TALLY_RETAIN_AFTER_EXPIRY_MS / 1000;

/** 한 키가 쓴 턴들이 모이는 접두사. 접두사 아래 키 하나가 곧 한 턴이다 */
export function tallyPrefix(key: string): string {
  return `turn:${key}:`;
}

/**
 * "언제까지 의미 있는가"를 저장소 TTL로 옮긴다. 초대 만료보다 하루 더 붙잡아 두는 이유는,
 * 집계가 레코드보다 먼저 증발하면 만료 직전 사용자가 총량을 리셋받기 때문이다.
 */
export function ttlUntil(retainUntil: Date, now: Date): number {
  const seconds = Math.ceil((retainUntil.getTime() - now.getTime()) / 1000) + TTL_MARGIN_SEC;
  return Math.max(MIN_TTL_SEC, seconds);
}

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
 * 턴 하나를 기록하고 그 키를 돌려준다. 값이 아니라 키의 존재가 곧 집계이므로 본문은
 * 자리표시자다. 키가 매번 다르기 때문에 동시 호출이 서로를 덮어쓰지 않는다.
 *
 * 키를 반환하는 이유는 환불 때문이다. 되돌릴 때 접두사에서 하나를 골라 지우면
 * list가 아직 새 키를 못 봐서 남의 턴을 지우거나 아무것도 못 지운다.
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

/**
 * 기록한 턴 하나를 지운다. 없는 키를 지우는 것도 성공으로 친다 —
 * TTL로 이미 사라졌거나 중복 환불이 와도 집계는 어차피 올바른 상태다.
 */
export async function removeTally(counters: KVNamespace, name: string): Promise<void> {
  await counters.delete(name);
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

/**
 * 접두사가 `turn:<keyId>:` 라도 다른 초대 링크(`<keyId>:x`)의 키가 걸릴 수 있다. 접두사 뒤가 정확히 uuid 하나인
 * 키만 이 링크의 집계다(addTally 가 만드는 모양)
 */
export function isTallyOf(name: string, key: string): boolean {
  const prefix = tallyPrefix(key);
  return name.startsWith(prefix) && new RegExp(`^${UUID}$`).test(name.slice(prefix.length));
}

export const UUID_PATTERN = UUID;
