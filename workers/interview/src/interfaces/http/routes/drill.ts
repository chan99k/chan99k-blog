import { Hono } from "hono";
import { answerDrillTurn } from "../../../application/usecases/AnswerDrillTurn";
import { enterDrill } from "../../../application/usecases/EnterDrill";
import { exportStuck } from "../../../application/usecases/ExportStuck";
import { openDrill } from "../../../application/usecases/OpenDrill";
import { AppError } from "../../../errors";
import type { AppEnv } from "../app";
import { authMiddleware } from "../auth";
import { ownerOnly } from "../owner";
import { rateLimitMiddleware } from "../rate-limit";
import { streamResponse, withoutVerdictTail } from "../sse";
import { parseJsonBody, requireContent } from "../body";
import { failureFields } from "../error-log";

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
  if (!monthInRange(Number(m[2]))) throw new AppError("VALIDATION_ERROR", 400, "month의 월이 올바르지 않습니다");
  const records = await exportStuck(c.get("container"), {
    keyId: c.get("key"),
    yearMonth: `${m[1]}-${m[2]}`,
  });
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
  const body = await parseJsonBody<{ content?: unknown }>(c.req);
  const content = requireContent(body.content);

  const { stream, onComplete } = await answerDrillTurn(c.get("container"), {
    keyId: c.get("key"),
    date,
    content,
    now: new Date(),
  });

  const visible = withoutVerdictTail(stream);
  return streamResponse(visible.stream, async (raw) => ({ ...(await onComplete(raw)) }), visible.raw);
});

function monthInRange(month: number): boolean {
  return month >= 1 && month <= 12;
}

function isRealDate(year: number, month: number, day: number): boolean {
  if (!monthInRange(month)) return false;
  const d = new Date(0);
  d.setUTCFullYear(year, month - 1, day);
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

function validDate(date: string): string {
  if (!DATE.test(date)) throw new AppError("VALIDATION_ERROR", 400, "날짜는 YYYY-MM-DD 형식이어야 합니다");
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  if (!isRealDate(year, month, day)) throw new AppError("VALIDATION_ERROR", 400, "존재하지 않는 날짜입니다");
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

/**
 * cron 이 오늘의 질문을 열지 못했을 때의 로그 한 줄. 오류의 문구는 싣지 않고 종류와 AppError 의 code 만 남긴다.
 * KV 오류의 문구에 키(drill:owner:{이메일}:...)가 들어 있으면 주체의 주소가 로그에 남기
 * 때문이다. 이유와 모양은 error-log.ts 의 safeWord 에 적었다.
 */
export function cronFailedLine(err: unknown): string {
  return `[drill] cron failed ${failureFields(err)}`;
}

export function logCronFailed(err: unknown): void {
  console.error(cronFailedLine(err));
}

/**
 * cron 의 결과를 로그로 남기다 실패했다. 오늘의 질문을 열었는지는 저장소가 안다. 로그가 던진 것을
 * 처리되지 않은 거부로 흘리지 않고 같은 모양의 한 줄로 남긴다
 */
export function logCronLogFailed(err: unknown): void {
  console.error(`[drill] cron log failed ${failureFields(err)}`);
}

export default drill;
