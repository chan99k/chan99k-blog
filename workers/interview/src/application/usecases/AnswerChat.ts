import { NO_USAGE, addUsage, costOfUsage, type TokenUsage } from "../../domain/budget/BudgetPolicy";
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
import { parseDocName, type PublicBundle, type PublicDoc } from "../../domain/chat/PublicCorpus";
import {
  checkSelectionShape,
  isPublished,
  resolveSelection,
  selectionChars,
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
} from "../ports";
import type { InviteLinks } from "./InviteLinks";
import { enterInviteTurn } from "./InviteTurn";

export interface AnswerChatDeps {
  keys: KeyStore;
  inviteLinks: Pick<InviteLinks, "find" | "countTurn" | "refundTurn">;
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
   * 고른 위치도 문단 id 도 어디에도 저장하지 않는다. 고른 문단을 모델이 인용해도 턴 기록의 cites 에서 뺀다(C9K-472)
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
 * 이 파일은 프롬프트, 도구, 스트리밍만 한다. 정책, 남은 턴, 세 자원(줄, 예산, 턴)은 초대 턴(InviteTurn)이 갖는다.
 *
 * 순서가 비용 방어선이다. 모델을 부르기 전에 끝나는 검사를 모두 앞에 둔다:
 * 질문 규칙 -> 초대 턴에 들어가기(키 레코드와 동의, 선택 첨부의 문단 수와 중복, 초대 링크의 줄)
 * -> 자료(선택 첨부의 문단과 위치 검사 포함) -> secure(예산 선점과 턴 소비) -> 모델.
 * 줄에 선 뒤로는 어떤 길로 끝나든 turn.complete 나 turn.abandon 이 줄을 비운다.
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
  const side = input.onSideEffectFailure ?? (() => undefined);
  // 문서를 읽지 않고 볼 수 있는 선택 규칙(문단 수, 중복)은 동의를 확인한 뒤, 줄에 서기 전에 본다(C9K-472).
  // 문단 수, 중복, 문서와 문단의 존재, 위치 판정은 모두 동의 확인 뒤다. 형식 검사(routes/chat.ts 의 parseSelection: 배열인가,
  // 항목 수 상한, 위치가 정수인가)는 요청 모양만 보므로 동의 전에도 400 을 낸다. 자료나 초대에 대한 정보는 드러나지 않는다
  const selection = input.selection;
  const validate = selection
    ? () => {
        const shapeProblem = checkSelectionShape(selection);
        if (shapeProblem) throw new AppError("VALIDATION_ERROR", 400, selectionMessage(shapeProblem));
      }
    : undefined;
  const turn = await enterInviteTurn(deps, { key: input.key, now: input.now, onSideEffectFailure: side, validate });

  let bundle: PublicBundle;
  let selected: { selection: ResolvedSelection; doc: PublicDoc } | null = null;
  let turnsRemaining: number | null;
  try {
    const loaded = await deps.publicCorpus.bundle();
    if (!loaded) throw new AppError("CHAT_UNAVAILABLE", 503, "답에 쓸 공개 자료가 아직 없습니다");
    bundle = loaded;
    if (input.selection) selected = await loadSelection(deps.publicCorpus, bundle, input.selection);
    // 예약액은 첨부 길이를 반영한다(C9K-472). 첨부는 문단마다 상한에서 잘린 뒤의 길이다
    turnsRemaining = await turn.secure({ attachedChars: selected ? selectionChars(selected.selection) : 0 });
  } catch (error) {
    // 줄에 선 뒤 모델 호출 전에 던지면 줄을 비우고 던진다(턴과 예약은 아직 없거나 secure 가 되돌렸다)
    await turn.abandon();
    throw error;
  }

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
    // 사용량을 모르니 턴을 환불하고 예약을 되돌린다
    await turn.abandon();
    throw error;
  }

  let usage: TokenUsage = NO_USAGE;

  /**
   * 정산 전에 턴이 끝났을 때의 정리. 오류, 방문자의 끊김(스트림 취소), 읽지도 않고 버린 응답이 모두 여기로 온다.
   * 예전에는 오류만 정리해서, 끊긴 턴은 250원 선점과 턴이 그대로 남았다(PR #44 리뷰 M1).
   * 상류를 끊는 것만 여기서 하고, 환불과 정산과 줄 비우기는 초대 턴이 한 번만 한다
   */
  const abandon = async () => {
    if (turn.finished) return;
    upstream.abort();
    await turn.abandon(costOfUsage(usage));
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
      // 정산하고 줄을 비운다(기록을 쓰기 전에 비워 다음 질문을 오래 막지 않는다). abandon 이 먼저 돌았으면(끊김)
      // 이미 환불하고 정산했으니 false 다. 그때는 답을 내보내지 않는다(PR #44 재리뷰 N3).
      // 여기서부터는 정산된 턴이다. 아래 기록이나 마지막 yield 에서 끊겨도 환불하지 않는다(모델은 답을 다 냈다)
      if (!(await turn.complete(cost))) return;
      // 운영자가 그사이 이 링크의 기록을 지웠으면(줄이 비워졌다) 턴 기록은 쓰지 않는다(C9K-471). 미응답 질문은 초대 링크와
      // 이어지지 않는 기록이고 지우기도 남기는 것이라(EraseInviteRecords) 그대로 쓴다
      if (turn.reviewer) {
        await recordTurn(deps, input, usage, cost, assembled.cited, selected?.selection ?? null, assembled.unanswered, question, side, {
          turnRecord: turn.recordable,
        });
      }

      yield { type: "answer", answer: assembled.answer, turnsRemaining };
    } finally {
      // 오류로 던졌거나 소비자가 중간에 멈췄으면(return) 정리한다. 정상으로 끝났으면 이미 끝난 턴이라 아무 일도 없다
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

async function recordTurn(
  deps: AnswerChatDeps,
  input: AnswerChatInput,
  usage: TokenUsage,
  cost: number,
  cited: CiteTarget[],
  selection: ResolvedSelection | null,
  unanswered: boolean,
  question: string,
  side: NonNullable<AnswerChatInput["onSideEffectFailure"]>,
  /** turnRecord 가 false 면 턴 기록(chat-turn)은 건너뛰고 미응답 질문만 쓴다 */
  options: { turnRecord: boolean },
) {
  const date = dayOf(input.now);
  // 고른 문단의 id 는 기록에 남기지 않는다(C9K-472). 인용됐어도 cites 에서 뺀다
  const selected = selection ? selection.quotes.map((q) => ({ kind: selection.doc.kind, slug: selection.doc.slug, pid: q.pid })) : [];
  const record = toTurnRecord({ keyId: input.key, date, usage, costKrw: cost, answered: !unanswered, cited, selected });
  if (options.turnRecord) await deps.chatRecords.saveTurn(record, retainUntil(input.now)).catch(() => side("record"));
  if (!unanswered) return;
  // 미응답 질문에는 일 단위 날짜와 초대 링크를 싣지 않는다. 날짜도 기한도 주 단위다(Retention.ts).
  // 기한을 턴 기록과 같은 값으로 쓰면 KV expiration 이 초까지 같아져 둘이 다시 짝지어진다
  const kept = toUnansweredRecord(question, isoWeekOf(input.now));
  if (kept) await deps.chatRecords.saveUnanswered(kept, unansweredRetainUntil(input.now)).catch(() => side("unanswered"));
}
