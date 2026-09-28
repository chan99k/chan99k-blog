import { Hono } from "hono";
import { answerDrillTurn } from "../../../application/usecases/AnswerDrillTurn";
import { enterDrill } from "../../../application/usecases/EnterDrill";
import { openDrill } from "../../../application/usecases/OpenDrill";
import { AppError } from "../../../errors";
import type { AppEnv } from "../app";
import { authMiddleware } from "../auth";
import { ownerOnly } from "../owner";
import { rateLimitMiddleware } from "../rate-limit";
import { streamResponse, withoutVerdictTail } from "../sse";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^(\d{4})(\d{2})$/;

/**
 * 오늘의 질문(owner 전용). reviewer가 닿는 경로에서는 DRILLS를 읽지 않는다.
 * 순서가 방어선이다: 인증 -> owner 확인 -> (턴만) 한도 -> 유스케이스.
 */
const drill = new Hono<AppEnv>();

drill.use("/api/admin/drill/*", authMiddleware, ownerOnly);

drill.post("/api/admin/drill/open", async (c) => {
  const result = await openDrill(c.get("container"), { keyId: c.get("key"), now: new Date() });
  logOpen("open", result);
  return c.json({ drill: result.drill, created: result.created });
});

// /:date보다 먼저 등록한다. 아니면 "export"가 날짜 자리에 잡힌다
drill.get("/api/admin/drill/export", async (c) => {
  const m = MONTH.exec(c.req.query("month") ?? "");
  if (!m) throw new AppError("VALIDATION_ERROR", 400, "month는 YYYYMM 형식이어야 합니다");
  const records = await c.get("container").drills.listStuck(c.get("key"), `${m[1]}-${m[2]}`);
  c.header("content-disposition", `attachment; filename="drill-${m[1]}${m[2]}.json"`);
  return c.json(records);
});

drill.get("/api/admin/drill/:date", async (c) => {
  const date = validDate(c.req.param("date"));
  const result = await enterDrill(c.get("container"), {
    keyId: c.get("key"),
    date,
    now: new Date(),
    newSessionId: crypto.randomUUID(),
  });
  return c.json(result);
});

drill.post("/api/admin/drill/:date/turn", rateLimitMiddleware, async (c) => {
  const date = validDate(c.req.param("date"));
  const body = await c.req.json<{ content?: string }>().catch(() => ({}) as { content?: string });

  const { stream, onComplete } = await answerDrillTurn(c.get("container"), {
    keyId: c.get("key"),
    date,
    content: body.content,
    now: new Date(),
  });

  const visible = withoutVerdictTail(stream);
  return streamResponse(visible.stream, async (raw) => ({ ...(await onComplete(raw)) }), visible.raw);
});

function validDate(date: string): string {
  if (!DATE.test(date)) throw new AppError("VALIDATION_ERROR", 400, "날짜는 YYYY-MM-DD 형식이어야 합니다");
  return date;
}

/** 웹훅 URL은 싣지 않는다. 결과에 없으니 새어 나갈 길도 없다 */
export function logOpen(
  via: "open" | "cron",
  result: { drill: { date: string; postSlug: string }; created: boolean; notified: boolean },
): void {
  console.log(
    `[drill] ${via} date=${result.drill.date} post=${result.drill.postSlug}` +
      ` created=${result.created} notified=${result.notified}`,
  );
}

export default drill;
