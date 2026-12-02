import type { Hono } from "hono";
import { deleteSessionHistory } from "../../../application/usecases/DeleteSessionHistory";
import { listHistory } from "../../../application/usecases/ListHistory";
import { listDrillDayRecords } from "../../../application/usecases/ListDrillDayRecords";
import { readSessionHistory } from "../../../application/usecases/ReadSessionHistory";
import { AppError } from "../../../errors";
import type { AppEnv } from "../app";
import { logListSkipped, logUnavailableSections, logUnreadableSections } from "../record-log";

// 세션 id 는 서버가 crypto.randomUUID() 로 만든다. 그 모양이 아니면 저장소를 읽지 않는다
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function validSessionId(raw: string): string {
  if (!SESSION_ID.test(raw)) throw new AppError("VALIDATION_ERROR", 400, "세션 id가 올바르지 않습니다");
  return raw;
}

/**
 * 면접 기록 (owner 전용, ADR-045 결정 10). 지난 면접의 목록과 통계, 한 세션의 대화와
 * 리포트, 세션별 지우기, 오늘의 질문 기록.
 *
 * 이 함수는 미들웨어를 걸지 않는다. routes/interview.ts 가 `/api/admin/interview/*` 에
 * authMiddleware 와 ownerOnly 를 건 **같은 인스턴스**를 받아 그 아래에 경로만 더한다.
 * 따로 Hono 인스턴스를 만들어 app 에 붙이면 인증을 다시 걸어야 하고, 빠뜨리면 열린다.
 * 그래서 여기 경로는 반드시 `/api/admin/interview/` 로 시작한다.
 *
 * 읽고 지울 대상은 요청의 세션 id 와 쿠키의 주체로 찾은 세션 기록이 정한다. 저장소의
 * 키를 요청에서 받지 않는다.
 */
export function registerHistoryRoutes(interview: Hono<AppEnv>): void {
  interview.get("/api/admin/interview/history", async (c) => {
    const { sessions, stats, skipped } = await listHistory(c.get("container"), {
      keyId: c.get("key"),
      now: new Date(),
    });
    // 빠진 기록은 화면으로 보내지 않고 로그로 남긴다. 손상된 기록을 소유자가 실제로
    // 지나는 길은 목록이라, 여기에 흔적이 없으면 건수가 줄어든 이유를 볼 방법이 없다
    logListSkipped(skipped);
    return c.json({ sessions, stats });
  });

  // /:sessionId 보다 먼저 등록한다. 아니면 "drills"가 세션 id 자리에 잡힌다
  interview.get("/api/admin/interview/history/drills", async (c) => {
    const records = await listDrillDayRecords(c.get("container"), { keyId: c.get("key") });
    return c.json({ records });
  });

  interview.get("/api/admin/interview/history/:sessionId", async (c) => {
    const sessionId = validSessionId(c.req.param("sessionId"));
    const result = await readSessionHistory(c.get("container"), { keyId: c.get("key"), sessionId });
    logUnreadableSections(sessionId, result.unreadable);
    logUnavailableSections(sessionId, result.unavailable);
    return c.json(result);
  });

  interview.delete("/api/admin/interview/history/:sessionId", async (c) => {
    const session = await deleteSessionHistory(c.get("container"), {
      keyId: c.get("key"),
      sessionId: validSessionId(c.req.param("sessionId")),
      now: new Date(),
    });
    return c.json({ session });
  });
}
