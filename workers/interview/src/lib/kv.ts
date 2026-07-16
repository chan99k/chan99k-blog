import type { Env, SessionState } from "../types";

export interface KeyRecord {
  key: string;
  tier: "sonnet";
  dailyLimit: number;
  monthlyLimit: number;
}

export async function getKey(env: Env, key: string): Promise<KeyRecord | null> {
  return env.KEYS.get<KeyRecord>(key, "json");
}

export async function getSession(env: Env, id: string): Promise<SessionState | null> {
  return env.SESSIONS.get<SessionState>(`sess:${id}`, "json");
}

export async function putSession(env: Env, s: SessionState, ttlSec = 3600): Promise<void> {
  await env.SESSIONS.put(`sess:${s.sessionId}`, JSON.stringify(s), { expirationTtl: ttlSec });
}

export async function getCounter(env: Env, name: string): Promise<number> {
  const v = await env.COUNTERS.get(name);
  return v ? Number(v) : 0;
}

export async function incrCounter(env: Env, name: string, ttlSec: number): Promise<number> {
  const next = (await getCounter(env, name)) + 1;
  await env.COUNTERS.put(name, String(next), { expirationTtl: ttlSec });
  return next;
}
