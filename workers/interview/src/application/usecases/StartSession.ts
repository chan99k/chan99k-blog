import { resolveSeedQuestion } from "../../domain/interview/Question";
import { newSession, type Session } from "../../domain/interview/Session";
import type { SessionStore } from "../ports";

export interface StartSessionInput {
  key: string;
  now: Date;
  sessionId: string;
  /** 진입 화면이 띄우고 있던 질문의 id. 텍스트가 아니라 id다 — 서버가 확정한다. */
  questionId?: string;
}

/**
 * 세션을 열고 첫 질문을 이력에 심는다.
 *
 * 질문 텍스트를 클라이언트에서 받지 않는 이유는 Question.ts 주석에 적었다.
 * 요약하면, assistant 메시지는 Prompt.ts의 <answer> 델리미터 밖에 놓이므로
 * 클라이언트가 그 자리를 채우게 두면 인젝션 방어를 우회하는 통로가 된다.
 */
export async function startSession(
  deps: { sessions: SessionStore },
  input: StartSessionInput,
): Promise<Session> {
  const question = resolveSeedQuestion(input.questionId);
  const session = newSession(
    input.sessionId,
    input.key,
    input.now.toISOString(),
    question?.text,
  );
  await deps.sessions.save(session);
  return session;
}
