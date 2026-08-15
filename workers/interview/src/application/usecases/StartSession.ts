import { newSession, type Session } from "../../domain/interview/Session";
import type { SessionStore } from "../ports";

export async function startSession(
  deps: { sessions: SessionStore },
  key: string,
  now: Date,
  sessionId: string,
): Promise<Session> {
  const session = newSession(sessionId, key, now.toISOString());
  await deps.sessions.save(session);
  return session;
}
