export interface Message {
  role: "user" | "assistant";
  content: string;
}

export interface Session {
  sessionId: string;
  key: string;
  phase: number;
  turnCount: number;
  messages: Message[];
  startedAt: string;
}

export function newSession(sessionId: string, key: string, startedAt: string): Session {
  return { sessionId, key, phase: 1, turnCount: 0, messages: [], startedAt };
}

/** 다른 키로 만든 세션에 올라타지 못하게 한다. */
export function isOwnedBy(session: Session, key: string): boolean {
  return session.key === key;
}

export function withUserMessage(session: Session, content: string): Session {
  return { ...session, messages: [...session.messages, { role: "user", content }] };
}

/** 답변 한 턴이 끝난 상태. 턴 수는 면접관 응답이 완성된 시점에만 오른다. */
export function withAssistantMessage(session: Session, content: string): Session {
  return {
    ...session,
    messages: [...session.messages, { role: "assistant", content }],
    turnCount: session.turnCount + 1,
  };
}
