import type { UsageWindow } from "../../domain/access/UsagePolicy";

/**
 * KV 카운터의 키 형식과 TTL. 도메인은 "일/월 윈도우"만 알고,
 * 그것이 어떤 문자열로 저장되는지는 여기서만 안다.
 */
export const WINDOW_TTL_SEC: Record<UsageWindow, number> = {
  day: 86400,
  month: 31 * 86400,
};

export function counterName(window: UsageWindow, key: string, now: Date): string {
  const stamp = window === "day"
    ? now.toISOString().slice(0, 10)  // YYYY-MM-DD
    : now.toISOString().slice(0, 7);  // YYYY-MM
  return `${window}:${key}:${stamp}`;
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
