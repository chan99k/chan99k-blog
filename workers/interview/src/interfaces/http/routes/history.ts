import type { Hono } from "hono";
import { deleteSessionHistory } from "../../../application/usecases/DeleteSessionHistory";
import { listHistory } from "../../../application/usecases/ListHistory";
import { listDrillDayRecords } from "../../../application/usecases/ListDrillDayRecords";
import { readSessionHistory } from "../../../application/usecases/ReadSessionHistory";
import { AppError, CorruptRecordError, IncompleteDeleteError } from "../../../errors";
import type { AppEnv } from "../app";
import {
  logCandidatesRetryFailed,
  logIncompleteDelete,
  logListSkipped,
  logUnreadableRecord,
  logUnavailableSections,
  logUnreadableSections,
} from "../record-log";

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
    const { sessions, stats, skipped, unreadable } = await listHistory(c.get("container"), {
      keyId: c.get("key"),
      now: new Date(),
    });
    // 빠진 기록은 로그로 남긴다. 손상된 기록을 소유자가 실제로 지나는 길은 목록이라, 여기에
    // 흔적이 없으면 건수가 줄어든 이유를 볼 방법이 없다.
    logListSkipped(skipped);
    // 화면에는 손상된 기록의 세션 id 만 보낸다. 소유자가 그 존재를 알고 지우기로 치울 수 있게
    // 하려는 것이다. 지우기 라우트가 받는 모양(UUID)이 아닌 키는 눌러도 지울 수 없어 뺀다
    return c.json({ sessions, stats, unreadable: unreadable.filter((id) => SESSION_ID.test(id)) });
  });

  // /:sessionId 보다 먼저 등록한다. 아니면 "drills"가 세션 id 자리에 잡힌다
  interview.get("/api/admin/interview/history/drills", async (c) => {
    const records = await listDrillDayRecords(c.get("container"), { keyId: c.get("key") });
    return c.json({ records });
  });

  interview.get("/api/admin/interview/history/:sessionId", async (c) => {
    const sessionId = validSessionId(c.req.param("sessionId"));
    const result = await readSessionHistory(c.get("container"), { keyId: c.get("key"), sessionId }).catch(
      (e: unknown) => {
        // 기록 본문이 손상됐다. 목록은 요약(metadata)만 읽어 이 기록을 보통 기록으로 보여 주므로,
        // 상세가 저장소의 일시적인 실패(INTERNAL_ERROR)와 갈라 알려야 화면이 지우기를 권할 수 있다.
        // 지우기는 같은 DELETE 다(손상된 기록은 기록 키까지 치운다). 로그에는 세션 id 를 싣지 않는다
        if (e instanceof CorruptRecordError) {
          logUnreadableRecord();
          throw new AppError("RECORD_UNREADABLE", 500, "저장된 면접 기록을 읽지 못했습니다");
        }
        throw e;
      },
    );
    logUnreadableSections(sessionId, result.unreadable);
    logUnavailableSections(sessionId, result.unavailable);
    return c.json(result);
  });

  // 손상된 기록을 치웠으면 요약이 없어 session 이 null 이다
  interview.delete("/api/admin/interview/history/:sessionId", async (c) => {
    const sessionId = validSessionId(c.req.param("sessionId"));
    try {
      const { session, candidatesRetryError } = await deleteSessionHistory(c.get("container"), {
        keyId: c.get("key"),
        sessionId,
        now: new Date(),
      });
      if (candidatesRetryError !== null) logCandidatesRetryFailed(candidatesRetryError);
      return c.json({ session });
    } catch (e) {
      // 무엇이 남았는지는 응답에 싣지 않고 로그로 남긴다. 응답은 onError 가 만든다
      if (e instanceof IncompleteDeleteError) logIncompleteDelete(sessionId, e.remaining);
      throw e;
    }
  });
}
