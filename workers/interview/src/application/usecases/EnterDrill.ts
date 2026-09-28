import type { Drill } from "../../domain/drill/Drill";
import { parseVerdictTail } from "../../domain/drill/VerdictTail";
import { newSession, type Message } from "../../domain/interview/Session";
import { AppError } from "../../errors";
import type { DrillStore, SessionStore } from "../ports";

export interface EnterDrillInput {
  keyId: string;
  date: string;
  now: Date;
  /** 새 세션 id. 만드는 방법은 호출부가 정한다(워커는 crypto.randomUUID) */
  newSessionId: string;
}

export interface EnterDrillResult {
  drill: Drill;
  /** 화면에 깔 이력. 면접관 메시지는 꼬리를 벗겨 준다 */
  messages: Message[];
}

/**
 * 오늘의 질문 화면에 들어온다. pending이면 여기서 세션을 열고 open으로 바꾼다.
 * 그 뒤로는 몇 번을 들어와도 같은 세션을 보여준다.
 *
 * 세션에는 모델 답이 꼬리째 저장돼 있다. 모델이 다음 턴에 자기 형식을 보게 하려는 것이라
 * 저장은 그대로 두고, 화면으로 나가는 이 경로에서만 벗긴다.
 * 동시에 두 번 들어오면 세션이 둘 열릴 수 있고 나중 저장이 이긴다. owner 한 명이라 받아들인다.
 */
export async function enterDrill(
  deps: { drills: DrillStore; sessions: SessionStore },
  input: EnterDrillInput,
): Promise<EnterDrillResult> {
  const found = await deps.drills.findDrill(input.keyId, input.date);
  if (!found) throw new AppError("DRILL_NOT_FOUND", 404, "오늘의 질문을 찾을 수 없습니다");

  if (found.status === "pending") {
    // 첫 질문 없이 연다. 첫 질문은 화면이 보내는 "시작"에 모델이 답하며 나온다.
    // StartSession을 쓰지 않는 이유: questionId가 없으면 기본 면접 질문을 깔아서,
    // 오늘의 글과 무관한 질문이 이력 첫머리에 들어간다
    const session = newSession(input.newSessionId, input.keyId, input.now.toISOString());
    await deps.sessions.save(session);
    const opened: Drill = {
      ...found,
      status: "open",
      sessionId: session.sessionId,
      openedAt: input.now.toISOString(),
    };
    await deps.drills.saveDrill(opened);
    return { drill: opened, messages: [] };
  }

  if (found.status !== "open" || !found.sessionId) return { drill: found, messages: [] };
  const session = await deps.sessions.find(found.sessionId);
  if (!session) return { drill: found, messages: [] };
  return {
    drill: found,
    messages: session.messages.map((m) =>
      m.role === "assistant" ? { ...m, content: parseVerdictTail(m.content).visible } : m,
    ),
  };
}
