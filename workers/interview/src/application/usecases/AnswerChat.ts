import { isOwner } from "../../domain/access/KeyRecord";
import {
  CHAT_BUDGET_KRW,
  NO_USAGE,
  addUsage,
  costOfUsage,
  chatCeiling,
  crossedAlerts,
  type TokenUsage,
} from "../../domain/budget/BudgetPolicy";
import { assembleAnswer, type ChatAnswer } from "../../domain/chat/ChatAnswer";
import {
  MAX_ANSWER_TOKENS,
  MAX_SECTIONS_PER_ROUND,
  MAX_TOOL_ROUNDS,
  checkQuestion,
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
  renderSelection,
  renderUserTurn,
} from "../../domain/chat/ChatPrompt";
import { toTurnRecord } from "../../domain/chat/ChatRecord";
import {
  bundleAliases,
  createMarkStripper,
  issueParagraphAliases,
  issueSectionAliases,
  type CiteTarget,
} from "../../domain/chat/Citation";
import { canAsk } from "../../domain/chat/Consent";
import { TURN_RESERVE_KRW } from "../../domain/chat/Estimates";
import { parseDocName, type PublicBundle, type PublicDoc } from "../../domain/chat/PublicCorpus";
import {
  checkSelectionShape,
  isPublished,
  resolveSelection,
  selectionMessage,
  type ResolvedSelection,
  type SelectionRequest,
} from "../../domain/chat/Selection";
import { dayOf, isoWeekOf, retainUntil, unansweredRetainUntil } from "../../domain/chat/Retention";
import { TURN_DEADLINE_MS } from "../../domain/chat/ChatGate";
import { toUnansweredRecord } from "../../domain/chat/Unanswered";
import { AppError } from "../../errors";
import type {
  BudgetLedger,
  ChatContentBlock,
  ChatGate,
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
  chatGate: ChatGate;
  publicCorpus: PublicCorpus;
  chatModel: ChatModel;
  chatRecords: ChatRecordStore;
  notifier: Notifier;
}

export interface AnswerChatInput {
  key: string;
  question: string;
  history: HistoryTurn[];
  /**
   * 방문자가 글에서 고른 부분(조각 6). 문단 id 와 위치만 있다. 글자는 서버 자료에서 꺼낸다.
   * 고른 위치는 어디에도 저장하지 않는다(턴 기록에도 싣지 않는다)
   */
  selection?: SelectionRequest;
  now: Date;
  /** 기록과 알림이 실패했을 때. 답은 그대로 나간다. 무엇이 실패했는지만 받는다 */
  onSideEffectFailure?: (what: "record" | "unanswered" | "alert" | "settle") => void;
  /** 턴 전체 마감(ms). 없으면 TURN_DEADLINE_MS. 테스트가 짧게 줄 때만 쓴다 */
  deadlineMs?: number;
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
 * 질문 규칙(선택 첨부의 문단 수 포함) -> 키 레코드와 동의 -> 초대 링크의 줄(처리 중 1건, 5초 간격)
 * -> 자료(선택 첨부의 문단과 위치 검사 포함) -> 예산 선점(상한 확인과 함께)
 * -> 턴 소비(줄이 센 값을 바닥으로) -> 모델.
 * 턴은 검사를 다 통과한 뒤에 소비한다. 그래서 거절된 요청이 턴을 깎지 않는다(면접 경로의 I3 과 다르다).
 * 줄(ChatGate)에 선 뒤로는 어떤 길로 끝나든 줄을 비운다. 같은 초대 링크의 다음 질문은 그때까지 CHAT_BUSY 다.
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
  // 문서를 읽지 않고 볼 수 있는 선택 규칙(문단 수, 중복)은 줄에 서기 전에 본다
  const shapeProblem = input.selection ? checkSelectionShape(input.selection) : null;
  if (shapeProblem) throw new AppError("VALIDATION_ERROR", 400, selectionMessage(shapeProblem));

  const record = await deps.keys.find(input.key);
  if (!record) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");
  const reviewer = !isOwner(record);
  if (reviewer && !canAsk(record.consent)) {
    throw new AppError("CONSENT_REQUIRED", 403, "자유 질문 전에 두 항목의 동의가 필요합니다");
  }

  const gate = await deps.chatGate.acquire(input.key, input.now);
  if (!gate.ok) {
    if (gate.reason === "busy") {
      throw new AppError("CHAT_BUSY", 429, "앞의 질문에 답하는 중입니다. 답이 끝난 뒤에 보내 주세요");
    }
    throw new AppError("TOO_SOON", 429, "질문은 5초에 한 번 보낼 수 있습니다");
  }
  const lease = gate.lease;
  // 줄에 선 뒤 모델 호출 전에 던지면 줄을 비우고 던진다(턴은 아직 쓰지 않았다)
  const leaveGate = (consumed: boolean) => deps.chatGate.release(input.key, lease, consumed).catch(() => undefined);

  let bundle: PublicBundle;
  let selected: { selection: ResolvedSelection; doc: PublicDoc } | null = null;
  let reservation: string;
  let allowance: Awaited<ReturnType<typeof consumeTurnAllowance>>;
  try {
    const loaded = await deps.publicCorpus.bundle();
    if (!loaded) throw new AppError("CHAT_UNAVAILABLE", 503, "답에 쓸 공개 자료가 아직 없습니다");
    bundle = loaded;
    if (input.selection) selected = await loadSelection(deps.publicCorpus, bundle, input.selection);

    const ceiling = chatCeiling(await deps.budget.spent(input.now));
    const reserved = await deps.chatLedger.tryReserve(TURN_RESERVE_KRW, input.now, ceiling);
    if (!reserved) {
      throw new AppError("BUDGET_EXCEEDED", 503, "이번 달 채팅 예산을 다 썼습니다. 검색과 미리 쓴 답은 쓸 수 있습니다");
    }
    reservation = reserved;

    try {
      // 여기서부터 턴이 걸린다. 줄이 센 사용 턴 수를 바닥으로 판정한다(KV 집계가 늦게 보여도 넘지 않게)
      allowance = await consumeTurnAllowance(deps, input.key, input.now, gate.used);
    } catch (error) {
      await deps.chatLedger.release(reservation).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    await leaveGate(false);
    throw error;
  }

  const turnsRemaining = allowance ? allowance.turnsRemaining : null;
  const refundTurn = async () => {
    if (allowance) await deps.usage.release(allowance.receipt).catch(() => undefined);
  };

  const table = bundleAliases(bundle);
  const selectionText = selected ? renderSelectionWithAliases(table, selected) : undefined;
  const base: Omit<ChatModelRequest, "messages" | "toolChoice"> = {
    system: [
      { text: CHAT_INSTRUCTIONS, cache: false },
      { text: renderBundle(bundle, table), cache: true },
    ],
    tools: [LIST_SECTIONS_SPEC, READ_SECTION_SPEC],
    maxTokens: MAX_ANSWER_TOKENS,
  };
  const messages: ChatModelMessage[] = [
    { role: "user", content: [{ type: "text", text: renderUserTurn(question, history, selectionText) }] },
  ];

  // 상류를 끊는 신호. 턴을 버릴 때(abandon)와 턴 전체 마감(TURN_DEADLINE_MS)이 지났을 때 끊긴다.
  // 마감은 첫 호출부터 마지막 호출까지 하나를 공유한다(호출마다 따로 걸면 세 번 합쳐 잠금 수명을 넘을 수 있다)
  const upstream = new AbortController();
  const upstreamSignal = AbortSignal.any([upstream.signal, AbortSignal.timeout(input.deadlineMs ?? TURN_DEADLINE_MS)]);
  let first: AsyncIterable<ChatModelEvent>;
  try {
    first = await deps.chatModel.call({ ...base, messages, toolChoice: "auto", signal: upstreamSignal });
  } catch (error) {
    await refundTurn();
    await deps.chatLedger.release(reservation).catch(() => undefined);
    await leaveGate(false);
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
    if (cost > 0) await deps.chatLedger.settle(reservation, cost).catch(() => side("settle"));
    else await deps.chatLedger.release(reservation).catch(() => undefined);
    await leaveGate(false);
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
          signal: upstreamSignal,
        });
      }
      const rest = stripper.flush();
      if (rest) yield { type: "text", text: rest };

      const assembled = assembleAnswer({ raw, table, bundle, question });
      const cost = costOfUsage(usage);
      // abandon 이 먼저 돌았으면(끊김) 이미 환불하고 정산했다. 여기서 또 정산하면 두 번 센다(PR #44 재리뷰 N3)
      if (settled) return;
      // 여기서부터는 정산된 턴이다. 아래 기록이나 마지막 yield 에서 끊겨도 환불하지 않는다(모델은 답을 다 냈다)
      settled = true;
      await settleAndAlert(deps, reservation, cost, side);
      // 줄을 비운다. 기록을 쓰기 전에 비워 다음 질문을 오래 막지 않는다. 턴을 썼으면 줄의 사용 턴 수를 올린다
      await leaveGate(allowance !== null);
      if (reviewer) await recordTurn(deps, input, usage, cost, assembled.cited, assembled.unanswered, question, side);

      yield { type: "answer", answer: assembled.answer, turnsRemaining };
    } finally {
      // 오류로 던졌거나 소비자가 중간에 멈췄으면(return) 정리한다. 정상으로 끝났으면 settled 라 아무 일도 없다
      await abandon();
    }
  }

  return { turnsRemaining, events: run(), abandon };
}

/**
 * 선택을 서버 자료로 바꾼다. 발행된 문서(묶음 목록)만 저장소에서 읽는다. 어긋나면 400 이다(줄은 부른 쪽이 비운다).
 * 브라우저가 보낸 것 가운데 쓰는 것은 문서 이름, 문단 id, 위치뿐이다
 */
async function loadSelection(
  corpus: PublicCorpus,
  bundle: PublicBundle,
  request: SelectionRequest,
): Promise<{ selection: ResolvedSelection; doc: PublicDoc }> {
  const doc = isPublished(bundle, request.doc) ? await corpus.doc(request.doc) : null;
  const result = resolveSelection(bundle, request, doc);
  if (!result.ok || !doc) {
    throw new AppError("VALIDATION_ERROR", 400, selectionMessage(result.ok ? "unpublished" : result.problem));
  }
  return { selection: result.selection, doc };
}

/** 고른 문단에 별칭을 주고 프롬프트 글자로 펼친다. 모델은 그 별칭으로 문단 전체를 인용할 수 있다 */
function renderSelectionWithAliases(
  table: Map<string, CiteTarget>,
  selected: { selection: ResolvedSelection; doc: PublicDoc },
): string {
  const issued = issueParagraphAliases(
    table,
    selected.doc,
    selected.selection.quotes.map((q) => q.pid),
  );
  return renderSelection(selected.selection, new Map(issued.map(([alias, t]) => [t.pid, alias])));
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
 * 정산하고 알림 비율을 넘었는지 본다. 넘기 전과 뒤의 금액은 장부(전역 Durable Object)가 정산과 함께 돌려준 값이라
 * 동시에 정산한 다른 턴과 겹쳐도 비율을 한 번만 넘는다(PR #44 리뷰 L4, H1).
 */
async function settleAndAlert(
  deps: AnswerChatDeps,
  reservation: string,
  cost: number,
  side: NonNullable<AnswerChatInput["onSideEffectFailure"]>,
) {
  let before: number;
  try {
    ({ beforeKrw: before } = await deps.chatLedger.settle(reservation, cost));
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
  const record = toTurnRecord({ keyId: input.key, date, usage, costKrw: cost, answered: !unanswered, cited });
  await deps.chatRecords.saveTurn(record, retainUntil(input.now)).catch(() => side("record"));
  if (!unanswered) return;
  // 미응답 질문에는 일 단위 날짜와 초대 링크를 싣지 않는다. 날짜도 기한도 주 단위다(Retention.ts).
  // 기한을 턴 기록과 같은 값으로 쓰면 KV expiration 이 초까지 같아져 둘이 다시 짝지어진다
  const kept = toUnansweredRecord(question, isoWeekOf(input.now));
  if (kept) await deps.chatRecords.saveUnanswered(kept, unansweredRetainUntil(input.now)).catch(() => side("unanswered"));
}
