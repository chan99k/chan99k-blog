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

/**
 * 첫 질문(seed)은 assistant 메시지로 이력에 깔린다 — 화면에서 면접관이 먼저
 * 물은 것으로 보이고, 모델도 자기가 무엇을 물었는지 알게 된다. seed 없이
 * 사용자 답변만 보내면 면접관은 무엇에 대한 답인지 알 수 없다.
 */
export function newSession(
  sessionId: string,
  key: string,
  startedAt: string,
  seedQuestion?: string,
): Session {
  return {
    sessionId,
    key,
    phase: 1,
    turnCount: 0,
    messages: seedQuestion ? [{ role: "assistant", content: seedQuestion }] : [],
    startedAt,
  };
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
