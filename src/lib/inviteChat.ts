/**
 * 초대 채팅의 흐름(조각 5 C9K-432). React 를 모르는 작은 상태 기계라 테스트가 fetch 와 대화 저장소를 가짜로 넣어 돌린다.
 * 화면(useInviteChat)은 이것을 구독만 한다.
 *
 * 질문 하나의 길:
 * 1. 화면에서 질문 문장을 검사한다(빈 문장, 500자)
 * 2. 상태를 모르면 `/api/chat/status` 를 한 번 읽는다. 익명이면 401 이고 여기서 멈춘다(모델 호출 0, ADR-036)
 * 3. 동의하지 않았으면 동의 판을 연다. 질문은 판에 붙잡아 두고 서버에 보내지 않는다
 * 4. 회수, 만료, 질문 소진, 예산 소진, 꺼짐이면 안내만 한다. 한 번 알게 된 막힘은 기억해서 다음 질문에 서버를 부르지 않는다.
 *    익명(401)만은 기억하지 않는다. 초대 쿠키는 새로 고침 없이 fetch 로 붙는다(InviteNotice 의 `/api/invite/verify`).
 *    확인이 끝나기 전에 보낸 질문의 401 을 기억하면 쿠키가 생긴 뒤에도 탭을 새로 고칠 때까지 막힌다(C9K-469 L-a).
 *    다시 읽는 것은 status 하나라 모델은 부르지 않는다
 * 5. 물어도 되면 `/api/chat/ask` 로 보내고 흘러오는 글자를 대화에 그린다. 끝의 answer 로 바꾸고, 실패하면 흘린 글자를 지운다
 */
import {
  askChat,
  decideBeforeAsk,
  fetchChatStatus,
  isTerminal,
  problemMessage,
  questionProblem,
  sendChatConsent,
  type ChatAnswer,
  type ChatProblem,
  type ConsentItem,
  type FetchLike,
  type HistoryTurn,
  type SelectionPayload,
  type StatusResult,
  attachAllowed,
} from "./chatApi";

/** 질문에 붙이는 선택 첨부. 서버에는 payload 만 가고 preview 는 대화창의 질문 위에만 보인다 */
export interface QuestionAttachment {
  payload: SelectionPayload;
  preview: string;
}

export interface ConversationPort {
  /** 질문 턴을 만들고 그 키를 돌려준다. 답은 아직 없다(흘러오는 중). quote 는 첨부한 부분의 미리보기다 */
  start(question: string, quote?: string): string;
  append(key: string, chunk: string): void;
  finish(key: string, answer: ChatAnswer): void;
  /** 흘린 글자를 버리고 실패 문구를 남긴다 */
  fail(key: string, message: string): void;
  /** 이 턴 앞의 끝난 대화. 워커가 6턴으로 자른다 */
  history(exceptKey: string): HistoryTurn[];
}

export interface ConsentState {
  open: boolean;
  /** 동의 뒤에 보낼 질문. 첨부는 여기 붙잡지 않는다. 판이 열린 동안 지울 수 있어서 확인할 때의 것을 받는다 */
  question: string;
  /** 이미 동의한 항목(다시 묻지 않고 체크된 채로 보인다) */
  given: { transfer: boolean; records: boolean };
  sending: boolean;
  error: string;
}

export interface InviteChatState {
  /** 질문 하나가 오가는 중이다(상태 읽기, 동의 보내기, 답 받기). 그동안 새 질문은 받지 않는다 */
  busy: boolean;
  /** 채팅바 아래의 안내 한 줄 */
  notice: string;
  consent: ConsentState;
  /** 남은 질문 수. 모르거나 owner 면 null */
  turnsRemaining: number | null;
  /**
   * 선택 첨부(조각 6)를 켜도 되는가. 상태를 읽어 채팅이 켜져 있고 쓸 수 있는 초대(또는 owner)로 확인됐을 때만 true 다.
   * 모르는 동안, 익명, 꺼짐, 회수, 만료, 질문 소진이면 false 다(2026-12-04 소유자 결정, attachAllowed)
   */
  canAttach: boolean;
}

const CLOSED_CONSENT: ConsentState = {
  open: false,
  question: "",
  given: { transfer: false, records: false },
  sending: false,
  error: "",
};

export const INITIAL_STATE: InviteChatState = {
  busy: false,
  notice: "",
  consent: CLOSED_CONSENT,
  turnsRemaining: null,
  canAttach: false,
};

/**
 * submit 의 결과. retry 는 보냈지만 줄(처리 중, 5초 간격)에 막혀 답을 받지 못한 것이다. 화면은 쓴 질문을 입력 칸에
 * 되돌려 다시 보낼 수 있게 한다(PR #53 리뷰 L2)
 */
export type SubmitResult = "asked" | "consent" | "blocked" | "busy" | "retry" | "failed";

export interface InviteChat {
  getState(): InviteChatState;
  subscribe(listener: () => void): () => void;
  submit(question: string, attachment?: QuestionAttachment): Promise<SubmitResult>;
  /** attachment 는 확인하는 순간 채팅바에 붙어 있는 첨부다(판이 열린 동안 지웠으면 없다) */
  confirmConsent(items: readonly ConsentItem[], attachment?: QuestionAttachment): Promise<SubmitResult>;
  /**
   * 첨부를 켜도 되는지 알려고 상태를 한 번 읽는다(모델은 부르지 않는다). 본문에서 처음 글을 긁었을 때만 부른다
   * (2026-12-04 소유자 결정: 읽기만 하는 방문자의 요청은 0건). 상태를 알거나, 다시 물어도 소용없는 막힘을 알거나,
   * 앞선 probe 가 익명(401)이었으면 읽지 않는다. 겹쳐 불러도 요청은 하나다. busy 를 세우지 않아 질문을 막지 않는다
   */
  probe(): Promise<void>;
  /** 초대 확인(`/api/invite/verify`)이 쿠키를 새로 줬다. 기억한 익명 판정을 지운다 */
  inviteVerified(): void;
  cancelConsent(): void;
  clearNotice(): void;
  /** 오가는 요청을 끊는다(화면이 사라질 때) */
  dispose(): void;
}

export function createInviteChat(deps: { fetchFn: FetchLike; conversation: ConversationPort }): InviteChat {
  let state: InviteChatState = INITIAL_STATE;
  let status: StatusResult | null = null;
  // 다시 물어도 소용없는 막힘. 알게 된 뒤로는 서버를 부르지 않는다
  let terminal: ChatProblem | null = null;
  let controller: AbortController | null = null;
  // probe 가 익명을 받았는가. 이 탭이 살아 있는 동안 기억해 화면을 옮겨도 다시 묻지 않는다(초대 확인이 지운다)
  let probedAnonymous = false;
  let probing: Promise<void> | null = null;
  // 쿠키의 세대. 초대 확인(inviteVerified)이 올린다. 옛 쿠키로 나간 probe 가 늦게 돌아오면 그 결과(익명 401 등)를 버린다(C9K-472)
  let generation = 0;
  const listeners = new Set<() => void>();

  const set = (patch: Partial<InviteChatState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };
  /** 기억한 상태로 첨부 허용을 다시 정한다. 막힘을 알면 꺼진다 */
  const refreshAttach = () => {
    const canAttach = !terminal && status !== null && attachAllowed(status);
    if (canAttach !== state.canAttach) set({ canAttach });
  };

  const turnsOf = (result: StatusResult) => (result.ok ? result.status.turnsRemaining : null);

  /** 기억해서 다음 질문에 서버를 부르지 않을 막힘. 익명은 쿠키가 곧 붙을 수 있어 뺀다(위 4번) */
  const remembered = (problem: ChatProblem) => isTerminal(problem) && problem.kind !== "anonymous";

  const block = (problem: ChatProblem): SubmitResult => {
    if (remembered(problem)) terminal = problem;
    // 대화 중 쿠키를 잃었다(ask 가 401). 기억한 status 를 비워 다음 질문은 status 부터 다시 읽게 한다.
    // 남겨 두면 질문마다 ask 를 보내 실패한 턴이 쌓인다(PR #61 리뷰 중간 2)
    if (problem.kind === "anonymous") status = null;
    if (problem.kind === "exhausted") set({ turnsRemaining: 0 });
    // 회수되거나 만료된 초대에는 남은 질문 수가 뜻이 없다. 안내 아래에 수를 남기지 않는다(C9K-469 L-b)
    if (problem.kind === "revoked" || problem.kind === "expired") set({ turnsRemaining: null });
    set({ notice: problemMessage(problem) });
    refreshAttach();
    return "blocked";
  };

  const ask = async (question: string, attachment?: QuestionAttachment): Promise<SubmitResult> => {
    const key = deps.conversation.start(question, attachment?.preview);
    controller = new AbortController();
    set({ busy: true, notice: "" });
    const outcome = await askChat({
      fetchFn: deps.fetchFn,
      question,
      history: deps.conversation.history(key),
      ...(attachment ? { selection: attachment.payload } : {}),
      onText: (chunk) => deps.conversation.append(key, chunk),
      signal: controller.signal,
    });
    controller = null;
    if (outcome.ok) {
      deps.conversation.finish(key, outcome.answer);
      const turnsRemaining = outcome.turnsRemaining ?? state.turnsRemaining;
      // 기억한 상태에도 남은 수를 반영한다. 0 이 되면 다음 질문은 보내기 전에 막혀 429 로 실패한 턴이 남지 않는다(리뷰 L1)
      if (status?.ok && turnsRemaining !== null) status = { ok: true, status: { ...status.status, turnsRemaining } };
      set({ busy: false, turnsRemaining });
      refreshAttach();
      return "asked";
    }
    const problem = outcome.problem;
    deps.conversation.fail(key, problemMessage(problem));
    set({ busy: false });
    if (problem.kind === "consent") {
      // 서버가 동의를 모른다(다른 탭에서 지웠거나 레코드가 바뀌었다). 판을 다시 연다.
      // canAttach 는 그대로 둔다. 판이 열린 동안 첨부 줄이 사라지면 확인 뒤 질문이 첨부 없이 간다(PR #65 재리뷰)
      status = null;
      openConsent(question, { transfer: false, records: false });
      return "consent";
    }
    if (isTerminal(problem)) block(problem);
    if (problem.kind === "busy" || problem.kind === "too_soon") return "retry";
    return "failed";
  };

  const openConsent = (question: string, given: ConsentState["given"]) => {
    set({ consent: { open: true, question, given, sending: false, error: "" }, notice: "" });
  };

  /** 읽은 상태를 기억한다. 일시적인 실패(연결)는 기억하지 않는다. 받아들였으면 익명 판정은 지운다 */
  const remember = (loaded: StatusResult) => {
    if (loaded.ok || remembered(loaded.problem)) status = loaded;
    if (!loaded.ok && remembered(loaded.problem)) terminal = loaded.problem;
    if (loaded.ok) probedAnonymous = false;
    set({ turnsRemaining: turnsOf(loaded) });
    refreshAttach();
  };

  const loadStatus = async (): Promise<StatusResult> => {
    set({ busy: true, notice: "" });
    const loaded = await fetchChatStatus(deps.fetchFn);
    set({ busy: false });
    remember(loaded);
    return loaded;
  };


  const proceed = async (question: string, result: StatusResult, attachment?: QuestionAttachment): Promise<SubmitResult> => {
    const decision = decideBeforeAsk(result);
    if (decision.type === "blocked") return block(decision.problem);
    if (decision.type === "consent") {
      openConsent(question, result.ok ? result.status.consent : { transfer: false, records: false });
      return "consent";
    }
    return ask(question, attachment);
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async submit(raw, attachment) {
      if (state.busy || state.consent.sending) return "busy";
      const question = raw.trim();
      const invalid = questionProblem(question);
      if (invalid) return block(invalid);
      if (terminal) return block(terminal);
      let current = status;
      // 일시적인 실패(연결)는 기억하지 않는다. 다음 질문에서 다시 읽는다
      if (!current || !current.ok) current = await loadStatus();
      return proceed(question, current, attachment);
    },

    async confirmConsent(items, attachment) {
      const consent = state.consent;
      if (!consent.open || consent.sending) return "busy";
      set({ consent: { ...consent, sending: true, error: "" } });
      const result = await sendChatConsent(deps.fetchFn, items);
      if (!result.ok) {
        if (isTerminal(result.problem)) {
          set({ consent: CLOSED_CONSENT });
          return block(result.problem);
        }
        set({ consent: { ...consent, sending: false, error: problemMessage(result.problem) } });
        return "failed";
      }
      status = result;
      set({ turnsRemaining: result.status.turnsRemaining });
      refreshAttach();
      const decision = decideBeforeAsk(result);
      if (decision.type === "consent") {
        // 한 항목만 동의했다. 판을 연 채로 둔다(질문은 보내지 않는다)
        set({ consent: { ...consent, given: result.status.consent, sending: false, error: "" } });
        return "consent";
      }
      set({ consent: CLOSED_CONSENT });
      return proceed(consent.question, result, attachment);
    },

    probe() {
      if (terminal || status || probedAnonymous) return Promise.resolve();
      if (!probing) {
        const started = generation;
        const current: Promise<void> = (async () => {
          const loaded = await fetchChatStatus(deps.fetchFn);
          // 그사이 초대 확인이 새 쿠키를 받았다. 옛 쿠키의 판정은 버린다
          if (started !== generation) return;
          // 그사이 질문 쪽이 상태를 읽었으면 그것을 둔다
          if (!status && !terminal) remember(loaded);
          if (!loaded.ok && loaded.problem.kind === "anonymous") probedAnonymous = true;
        })().finally(() => {
          if (probing === current) probing = null;
        });
        probing = current;
      }
      return probing;
    },

    inviteVerified() {
      // 새 쿠키다. 예전 쿠키로 알게 된 것(익명, 막힘, 상태)은 모두 버리고 다음에 다시 읽는다
      generation += 1;
      // 옛 쿠키로 나간 probe 를 기다리지 않는다. 다음 probe 는 새 쿠키로 다시 읽는다
      probing = null;
      probedAnonymous = false;
      status = null;
      terminal = null;
      refreshAttach();
    },

    cancelConsent() {
      set({ consent: CLOSED_CONSENT });
    },

    clearNotice() {
      if (state.notice) set({ notice: "" });
    },

    dispose() {
      controller?.abort();
      controller = null;
    },
  };
}
