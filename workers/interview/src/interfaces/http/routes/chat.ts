import { Hono } from "hono";
import { answerChat } from "../../../application/usecases/AnswerChat";
import { readChatStatus, recordChatConsent } from "../../../application/usecases/ChatConsent";
import type { ConsentItem } from "../../../domain/chat/Consent";
import type { HistoryTurn } from "../../../domain/chat/ChatLimits";
import { parseDocName } from "../../../domain/chat/PublicCorpus";
import type { SelectionRequest } from "../../../domain/chat/Selection";
import { AppError } from "../../../errors";
import type { AppEnv } from "../app";
import { authMiddleware } from "../auth";
import { parseJsonBody } from "../body";
import { chatStreamResponse } from "../sse";

/**
 * 초대 채팅(ADR-045, 조각 5 C9K-432). 초대 링크로 받은 쿠키(또는 owner 쿠키)가 있어야 한다.
 * 익명 요청은 authMiddleware 에서 401 로 끝나 모델에 닿지 않는다(ADR-036).
 * 검색과 프리셋은 이 경로를 쓰지 않는다(정적 자료). 그래서 여기가 막혀도 둘은 동작한다.
 *
 * 형식 검사만 여기서 한다(문자열인가, 배열인가). 길이 상한 같은 업무 규칙은 유스케이스가 본다(backend.md).
 */
const chat = new Hono<AppEnv>();

/** 지난 대화의 형식 상한. 업무 한도(6턴)는 유스케이스가 자르고, 여기서는 터무니없이 큰 본문만 막는다 */
const MAX_HISTORY_ITEMS = 50;
/** 선택 첨부의 형식 상한. 업무 한도(세 문단)는 도메인(Selection.ts)이 본다. 여기서는 터무니없이 큰 본문만 막는다 */
const MAX_SELECTION_ITEMS = 20;

chat.use("/api/chat/*", authMiddleware);

/**
 * 채팅이 꺼져 있으면(기능 플래그 CHAT_ENABLED, container.ts 의 chatPortsFor) 자유 질문과 동의를 404 로 끝낸다.
 * 인증 뒤에 둔다. 익명에게는 꺼짐 여부도 알리지 않고 401 이다
 */
chat.use("/api/chat/ask", async (c, next) => {
  if (!c.get("container").chat) return c.notFound();
  await next();
});
chat.use("/api/chat/consent", async (c, next) => {
  if (!c.get("container").chat) return c.notFound();
  await next();
});

/** 꺼져 있으면 enabled:false 만 알린다. 화면은 이것을 보고 질문 줄을 안내만 하는 상태로 둔다 */
chat.get("/api/chat/status", async (c) => {
  const container = c.get("container");
  if (!container.chat) return c.json({ enabled: false });
  return c.json({ enabled: true, ...(await readChatStatus(container, c.get("key"), new Date())) });
});

chat.post("/api/chat/consent", async (c) => {
  const body = await parseJsonBody<{ transfer?: unknown; records?: unknown }>(c.req);
  const items: ConsentItem[] = [];
  if (body.transfer === true) items.push("transfer");
  if (body.records === true) items.push("records");
  return c.json(await recordChatConsent(c.get("container"), { key: c.get("key"), items, now: new Date() }));
});

chat.post("/api/chat/ask", async (c) => {
  const body = await parseJsonBody<{ question?: unknown; history?: unknown; selection?: unknown }>(c.req);
  if (typeof body.question !== "string") {
    throw new AppError("VALIDATION_ERROR", 400, "question은 문자열이어야 합니다");
  }
  const history = parseHistory(body.history);
  const selection = parseSelection(body.selection);

  const container = c.get("container");
  const ports = container.chat!;
  const { turnsRemaining, events, abandon } = await answerChat(
    { ...container, ...ports },
    {
      key: c.get("key"),
      question: body.question,
      history,
      ...(selection ? { selection } : {}),
      now: new Date(),
      onSideEffectFailure: (what) => console.error(`[chat] side effect failed: ${what}`),
    },
  );
  // 끊김 뒤의 정리(환불, 정산, 줄 비우기)가 응답이 닫힌 뒤에도 끝까지 돌도록 런타임에 맡긴다.
  // executionCtx 가 없는 실행(app.request 로 부르는 테스트)에서는 그냥 기다린다
  const onCancel = () => {
    const done = abandon();
    try {
      c.executionCtx.waitUntil(done);
    } catch {
      // executionCtx 없음
    }
    return done;
  };
  return chatStreamResponse(events, turnsRemaining, onCancel);
});

function parseHistory(raw: unknown): HistoryTurn[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_HISTORY_ITEMS) {
    throw new AppError("VALIDATION_ERROR", 400, "history 형식이 올바르지 않습니다");
  }
  return raw.map((item) => {
    const t = item as { question?: unknown; answer?: unknown };
    if (typeof t?.question !== "string" || typeof t?.answer !== "string") {
      throw new AppError("VALIDATION_ERROR", 400, "history 형식이 올바르지 않습니다");
    }
    return { question: t.question, answer: t.answer };
  });
}

/**
 * 선택 첨부(조각 6)의 형식. `{ doc: "post:<slug>", paragraphs: [{ id, start, end }] }` 이다.
 * 고른 글자는 받지 않는다. 같은 자리에 글자(text 등)가 와도 여기서 버린다. 글자는 유스케이스가 서버 자료에서 꺼낸다
 */
function parseSelection(raw: unknown): SelectionRequest | undefined {
  if (raw === undefined || raw === null) return undefined;
  const invalid = () => new AppError("VALIDATION_ERROR", 400, "selection 형식이 올바르지 않습니다");
  const s = raw as { doc?: unknown; paragraphs?: unknown };
  const doc = parseDocName(s?.doc);
  if (!doc || !Array.isArray(s.paragraphs) || s.paragraphs.length > MAX_SELECTION_ITEMS) throw invalid();
  const paragraphs = s.paragraphs.map((item) => {
    const p = item as { id?: unknown; start?: unknown; end?: unknown };
    if (typeof p?.id !== "string" || !Number.isInteger(p.start) || !Number.isInteger(p.end)) throw invalid();
    return { id: p.id, start: p.start as number, end: p.end as number };
  });
  return { doc, paragraphs };
}

export default chat;
