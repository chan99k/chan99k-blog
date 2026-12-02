import type { Session } from "../../domain/interview/Session";
import type { SessionStore } from "../../application/ports";

const SESSION_TTL_SEC = 3600;

export function kvSessionStore(sessions: KVNamespace): SessionStore {
  return {
    find: (sessionId) => sessions.get<Session>(`sess:${sessionId}`, "json"),
    save: async (session) => {
      await sessions.put(`sess:${session.sessionId}`, JSON.stringify(session), {
        expirationTtl: SESSION_TTL_SEC,
      });
    },
    remove: (sessionId) => sessions.delete(`sess:${sessionId}`),
  };
}
