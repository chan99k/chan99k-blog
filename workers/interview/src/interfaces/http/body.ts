import type { HonoRequest } from "hono";
import { AppError } from "../../errors";

/** JSON 파싱 실패(본문 없음/깨진 JSON)를 빈 객체로 받는다. 필수 필드 검사는 호출부가 한다. */
export async function parseJsonBody<T>(req: HonoRequest): Promise<T> {
  return req.json<T>().catch(() => ({}) as T);
}

/** content 필드의 타입만 본다 — 길이 상한·공백 금지는 application(AnswerTurn)이 본다. */
export function requireContent(content: unknown): string {
  if (typeof content !== "string") {
    throw new AppError("VALIDATION_ERROR", 400, "content는 문자열이어야 합니다");
  }
  return content;
}
