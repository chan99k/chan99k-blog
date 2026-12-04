import { isOwner } from "../../domain/access/KeyRecord";
import {
  CHAT_BUDGET_KRW,
  NO_USAGE,
  addUsage,
  costOfUsage,
  crossedAlerts,
  isChatBudgetExhausted,
  type TokenUsage,
} from "../../domain/budget/BudgetPolicy";
import { assembleAnswer, type ChatAnswer } from "../../domain/chat/ChatAnswer";
import {
  MAX_ANSWER_TOKENS,
  MAX_SECTIONS_PER_ROUND,
  MAX_TOOL_ROUNDS,
  checkQuestion,
  isTooSoon,
  trimHistory,
  type HistoryTurn,
} from "../../domain/chat/ChatLimits";
import {
  CHAT_INSTRUCTIONS,
  LIST_SECTIONS_TOOL,
  READ_SECTION_TOOL,
  renderBundle,
  renderSection,
  renderSections,
  renderUserTurn,
} from "../../domain/chat/ChatPrompt";
import { toTurnRecord } from "../../domain/chat/ChatRecord";
import { bundleAliases, createMarkStripper, issueSectionAliases, type CiteTarget } from "../../domain/chat/Citation";
import { canAsk } from "../../domain/chat/Consent";
import { TURN_RESERVE_KRW } from "../../domain/chat/Estimates";
import { parseDocName, type PublicBundle } from "../../domain/chat/PublicCorpus";
import { dayOf, retainUntil } from "../../domain/chat/Retention";
import { toUnansweredRecord } from "../../domain/chat/Unanswered";
import { AppError } from "../../errors";
import type {
  BudgetLedger,
  ChatContentBlock,
  ChatLedger,
  ChatModel,
  ChatModelEvent,
  ChatModelMessage,
  ChatModelRequest,
  ChatRecordStore,
  KeyStore,
  Notifier,
  PublicCorpus,
  UsageCounter,
} from "../ports";
import { consumeTurnAllowance } from "./ConsumeTurnAllowance";

export interface AnswerChatDeps {
  keys: KeyStore;
  usage: UsageCounter;
  /** 면접 몫. 합계 상한을 보려고 읽기만 한다 */
  budget: BudgetLedger;
  chatLedger: ChatLedger;
  publicCorpus: PublicCorpus;
  chatModel: ChatModel;
  chatRecords: ChatRecordStore;
  notifier: Notifier;
}

export interface AnswerChatInput {
  key: string;
  question: string;
  history: HistoryTurn[];
  now: Date;
  /** 기록과 알림이 실패했을 때. 답은 그대로 나간다. 무엇이 실패했는지만 받는다 */
  onSideEffectFailure?: (what: "record" | "unanswered" | "alert" | "settle") => void;
}

export type ChatStreamEvent =
  | { type: "text"; text: string }
  | { type: "answer"; answer: ChatAnswer; turnsRemaining: number | null };

export interface AnswerChatResult {
  /** 이번 턴을 쓴 뒤 남은 질문 수. owner 는 null */
  turnsRemaining: number | null;
  /**
   * 화면으로 가는 사건. `text` 는 검증 전 글자다(인용 표시만 걷었다). 화면은 끝의 `answer` 가 오면 흘린 글자를
   * 반드시 그것으로 바꾼다. `answer` 없이 끝나면(오류) 흘린 글자는 버린다
   */
  events: AsyncIterable<ChatStreamEvent>;
  /**
   * 턴을 버린다. 방문자가 연결을 끊었을 때 전송 계층이 부른다. 아직 정산하지 않았으면 턴을 환불하고, 잡아 둔 예산은
   * 그때까지 알려진 사용량으로 정산한다(사용량을 모르면 되돌린다). 상류 요청도 끊는다. 여러 번 불러도 한 번만 한다.
   * events 를 끝까지 읽었거나 events 가 던진 뒤에는 아무 일도 하지 않는다
   */
  abandon(): Promise<void>;
}

const LIST_SECTIONS_SPEC = {
  name: LIST_SECTIONS_TOOL,
  description: "글이나 프로젝트 소개 한 편의 목차(섹션 id 와 제목)를 가져온다. doc 은 목록의 문서 이름(post:<slug> 또는 project:<slug>)이다.",
  inputSchema: { type: "object", properties: { doc: { type: "string" } }, required: ["doc"] },
};

const READ_SECTION_SPEC = {
  name: READ_SECTION_TOOL,
  description:
    "글이나 프로젝트 소개의 섹션 하나를 가져온다. 문단마다 인용할 때 쓰는 별칭이 붙어 온다. doc 은 목록의 문서 이름(post:<slug> 또는 project:<slug>), section 은 list_sections 가 준 섹션 id 다.",
  inputSchema: {
    type: "object",
    properties: { doc: { type: "string" }, section: { type: "string" } },
    required: ["doc", "section"],
  },
};

/**
 * 채팅 한 턴(ADR-045, C9K-432). 초대 토큰(쿠키)을 가진 요청만 여기에 온다(라우트의 authMiddleware).
 *
 * 순서가 비용 방어선이다. 모델을 부르기 전에 끝나는 검사를 모두 앞에 둔다:
 * 질문 규칙 -> 키 레코드와 동의 -> 5초 간격 -> 예산 몫 -> 자료 -> 턴 소비 -> 예산 잡기 -> 모델.
 * 턴은 검사를 다 통과한 뒤에 소비한다. 그래서 거절된 요청이 턴을 깎지 않는다(면접 경로의 I3 과 다르다).
 *
 * 실패한 턴은 환불한다(ADR-041). 첫 호출이 스트림을 돌려주기 전에 실패하면 턴과 잡아 둔 예산을 모두 되돌린다.
 * 스트림 도중에 실패하면 턴은 되돌리고, 예산은 그때까지 알려진 사용량으로 정산한다(사용량을 모르면 되돌린다).
 */
export async function answerChat(deps: AnswerChatDeps, input: AnswerChatInput): Promise<AnswerChatResult> {
  const problem = checkQuestion(input.question);
  if (problem === "empty") throw new AppError("VALIDATION_ERROR", 400, "질문이 필요합니다");
  if (problem === "too_long") throw new AppError("VALIDATION_ERROR", 400, "질문은 500자 이하여야 합니다");
  const question = input.question.trim();
  const history = trimHistory(input.history);

  const record = await deps.keys.find(input.key);
  if (!record) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");
  const reviewer = !isOwner(record);
  if (reviewer && !canAsk(record.consent)) {
    throw new AppError("CONSENT_REQUIRED", 403, "자유 질문 전에 두 항목의 동의가 필요합니다");
  }

  if (isTooSoon(await deps.chatRecords.lastAskedAt(input.key), input.now)) {
    throw new AppError("TOO_SOON", 429, "질문은 5초에 한 번 보낼 수 있습니다");
  }

  const [chatSpent, interviewSpent] = await Promise.all([
    deps.chatLedger.spent(input.now),
    deps.budget.spent(input.now),
  ]);
  if (isChatBudgetExhausted(chatSpent, interviewSpent, TURN_RESERVE_KRW)) {
    throw new AppError("BUDGET_EXCEEDED", 503, "이번 달 채팅 예산을 다 썼습니다. 검색과 미리 쓴 답은 쓸 수 있습니다");
  }

  const loaded = await deps.publicCorpus.bundle();
  if (!loaded) throw new AppError("CHAT_UNAVAILABLE", 503, "답에 쓸 공개 자료가 아직 없습니다");

  const bundle: PublicBundle = loaded;

  // 여기서부터 비용이 걸린다. 위에서 던진 요청은 턴도 예산도 건드리지 않았다
  const allowance = await consumeTurnAllowance(deps, input.key, input.now);
  const turnsRemaining = allowance ? allowance.turnsRemaining : null;
  const refundTurn = async () => {
    if (allowance) await deps.usage.release(allowance.receipt).catch(() => undefined);
  };

  await deps.chatRecords.markAsked(input.key, input.now).catch(() => undefined);

  let reservation: string;
  try {
    reservation = await deps.chatLedger.reserve(TURN_RESERVE_KRW, input.now);
  } catch (error) {
    await refundTurn();
    throw error;
  }

  const table = bundleAliases(bundle);
  const base: Omit<ChatModelRequest, "messages" | "toolChoice"> = {
    system: [
      { text: CHAT_INSTRUCTIONS, cache: false },
      { text: renderBundle(bundle, table), cache: true },
    ],
    tools: [LIST_SECTIONS_SPEC, READ_SECTION_SPEC],
    maxTokens: MAX_ANSWER_TOKENS,
  };
  const messages: ChatModelMessage[] = [
    { role: "user", content: [{ type: "text", text: renderUserTurn(question, history) }] },
  ];

  const upstream = new AbortController();
  let first: AsyncIterable<ChatModelEvent>;
  try {
    first = await deps.chatModel.call({ ...base, messages, toolChoice: "auto", signal: upstream.signal });
  } catch (error) {
    await refundTurn();
    await deps.chatLedger.release(reservation).catch(() => undefined);
    throw error;
  }

  const side = input.onSideEffectFailure ?? (() => undefined);
  let usage: TokenUsage = NO_USAGE;
  let settled = false;

  /**
   * 정산 전에 턴이 끝났을 때의 정리. 오류, 방문자의 끊김(스트림 취소), 읽지도 않고 버린 응답이 모두 여기로 온다.
   * 예전에는 오류만 정리해서, 끊긴 턴은 250원 선점과 턴이 그대로 남았다(PR #44 리뷰 M1)
   */
  const abandon = async () => {
    if (settled) return;
    settled = true;
    upstream.abort();
    await refundTurn();
    const cost = costOfUsage(usage);
    if (cost > 0) await deps.chatLedger.settle(reservation, cost, input.now).catch(() => side("settle"));
    else await deps.chatLedger.release(reservation).catch(() => undefined);
  };

  async function* run(): AsyncIterable<ChatStreamEvent> {
    let raw = "";
    const stripper = createMarkStripper();
    try {
      let stream = first;
      for (let round = 0; ; round++) {
        const assistantBlocks: ChatContentBlock[] = [];
        let roundText = "";
        for await (const event of stream) {
          if (event.type === "text") {
            roundText += event.text;
            const visible = stripper.push(event.text);
            if (visible) yield { type: "text", text: visible };
          } else if (event.type === "tool_use") {
            assistantBlocks.push({ type: "tool_use", id: event.id, name: event.name, input: event.input });
          } else {
            usage = addUsage(usage, event.usage);
          }
        }
        raw += roundText;
        const toolUses = assistantBlocks.filter((b) => b.type === "tool_use");
        if (toolUses.length === 0 || round >= MAX_TOOL_ROUNDS) break;

        if (roundText) assistantBlocks.unshift({ type: "text", text: roundText });
        // 도구를 부르기 전의 글자("찾아보겠습니다")와 답 사이에 빈 줄을 둔다
        if (roundText) raw += "\n\n";
        messages.push({ role: "assistant", content: assistantBlocks });
        messages.push({
          role: "user",
          content: await Promise.all(
            toolUses.map(async (use, i) => ({
              type: "tool_result" as const,
              tool_use_id: use.type === "tool_use" ? use.id : "",
              content:
                i < MAX_SECTIONS_PER_ROUND
                  ? await runTool(deps.publicCorpus, bundle, table, use)
                  : "한 번에 가져올 수 있는 섹션 수를 넘었다. 가져온 섹션으로 답한다.",
            })),
          ),
        });
        stream = await deps.chatModel.call({
          ...base,
          messages,
          toolChoice: round + 1 >= MAX_TOOL_ROUNDS ? "none" : "auto",
          signal: upstream.signal,
        });
      }
      const rest = stripper.flush();
      if (rest) yield { type: "text", text: rest };

      const assembled = assembleAnswer({ raw, table, bundle, question });
      const cost = costOfUsage(usage);
      // 여기서부터는 정산된 턴이다. 아래 기록이나 마지막 yield 에서 끊겨도 환불하지 않는다(모델은 답을 다 냈다)
      settled = true;
      await settleAndAlert(deps, reservation, chatSpent, cost, input.now, side);
      if (reviewer) await recordTurn(deps, input, usage, cost, assembled.cited, assembled.unanswered, question, side);

      yield { type: "answer", answer: assembled.answer, turnsRemaining };
    } finally {
      // 오류로 던졌거나 소비자가 중간에 멈췄으면(return) 정리한다. 정상으로 끝났으면 settled 라 아무 일도 없다
      await abandon();
    }
  }

  return { turnsRemaining, events: run(), abandon };
}

async function runTool(
  corpus: PublicCorpus,
  bundle: PublicBundle,
  table: Map<string, CiteTarget>,
  use: ChatContentBlock,
): Promise<string> {
  if (use.type !== "tool_use" || (use.name !== READ_SECTION_TOOL && use.name !== LIST_SECTIONS_TOOL)) {
    return "알 수 없는 도구다.";
  }
  const input = use.input as { doc?: unknown; section?: unknown } | null;
  const ref = parseDocName(input?.doc);
  // 목록에 있는 문서만 연다. 목록은 발행된 것만 담는다(업로드가 정한다)
  const listed = ref && bundle.docs.some((d) => d.kind === ref.kind && d.slug === ref.slug);
  const doc = ref && listed ? await corpus.doc(ref) : null;
  if (use.name === LIST_SECTIONS_TOOL) return renderSections(doc);
  if (!doc || typeof input?.section !== "string") return renderSection([]);
  return renderSection(issueSectionAliases(table, doc, input.section));
}

/**
 * 정산하고 알림 비율을 넘었는지 본다. 넘기 전 금액은 턴을 시작할 때 읽은 지출(선점 전)을 쓴다. 정산 직전에 다시 읽으면
 * KV 목록에 내 선점이 보이는지 아닌지 알 수 없어서 값이 250원만큼 흔들린다(PR #44 리뷰 L4). 그사이 다른 턴이 정산한
 * 금액은 빠지므로 알림이 한 번 늦거나 겹칠 수 있다. 알림은 관측용이다
 */
async function settleAndAlert(
  deps: AnswerChatDeps,
  reservation: string,
  before: number,
  cost: number,
  now: Date,
  side: NonNullable<AnswerChatInput["onSideEffectFailure"]>,
) {
  try {
    await deps.chatLedger.settle(reservation, cost, now);
  } catch {
    side("settle");
    return;
  }
  for (const ratio of crossedAlerts(CHAT_BUDGET_KRW, before, before + cost)) {
    const text = `[chat] 이번 달 채팅 예산의 ${Math.round(ratio * 100)}%를 썼습니다 (${Math.round(before + cost)}원 / ${CHAT_BUDGET_KRW}원)`;
    await deps.notifier.notify({ text }).catch(() => side("alert"));
  }
}

async function recordTurn(
  deps: AnswerChatDeps,
  input: AnswerChatInput,
  usage: TokenUsage,
  cost: number,
  cited: CiteTarget[],
  unanswered: boolean,
  question: string,
  side: NonNullable<AnswerChatInput["onSideEffectFailure"]>,
) {
  const date = dayOf(input.now);
  const until = retainUntil(input.now);
  const record = toTurnRecord({ keyId: input.key, date, usage, costKrw: cost, answered: !unanswered, cited });
  await deps.chatRecords.saveTurn(record, until).catch(() => side("record"));
  if (!unanswered) return;
  const kept = toUnansweredRecord(question, date);
  if (kept) await deps.chatRecords.saveUnanswered(kept, until).catch(() => side("unanswered"));
}
