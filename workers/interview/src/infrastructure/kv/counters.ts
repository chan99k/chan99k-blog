/**
 * KV 카운터의 키 형식과 TTL. 도메인은 "총 몇 턴 썼는가"만 알고,
 * 그것이 어떤 문자열로 저장되고 언제 사라지는지는 여기서만 안다.
 */

const MIN_TTL_SEC = 60; // KV expirationTtl 하한
const TTL_MARGIN_SEC = 86400; // 만료 직후 집계가 먼저 사라져 잔여가 되살아나는 걸 방지

export function counterName(key: string): string {
  return `total:${key}`;
}

/**
 * "언제까지 의미 있는가"를 저장소 TTL로 옮긴다. 초대 만료보다 하루 더 붙잡아 두는 이유는,
 * 집계가 레코드보다 먼저 증발하면 만료 직전 사용자가 총량을 리셋받기 때문이다.
 */
export function ttlUntil(retainUntil: Date, now: Date): number {
  const seconds = Math.ceil((retainUntil.getTime() - now.getTime()) / 1000) + TTL_MARGIN_SEC;
  return Math.max(MIN_TTL_SEC, seconds);
}

export async function readCounter(counters: KVNamespace, name: string): Promise<number> {
  const raw = await counters.get(name);
  return raw ? Number(raw) : 0;
}

export async function incrementCounter(
  counters: KVNamespace,
  name: string,
  ttlSec: number,
): Promise<number> {
  const next = (await readCounter(counters, name)) + 1;
  await counters.put(name, String(next), { expirationTtl: ttlSec });
  return next;
}
