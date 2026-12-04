"use client";

import { useSyncExternalStore } from "react";
import { answerPlainText, type ChatAnswer, type HistoryTurn } from "@/lib/chatApi";
import { focusAfterSourceClose } from "@/lib/citeCard";

/**
 * 대화창의 상태를 채팅바와 출처 패널이 함께 쓴다(chatBarStore.ts 와 같은 방식).
 *
 * - 대화는 탭을 닫을 때까지 브라우저에만 둔다. sessionStorage 에는 물은 FAQ 의 id 만 넣고 답은 넣지 않는다.
 *   답은 `/faq.json` 에서 다시 꺼낸다. 새로 배포돼 사라진 FAQ 의 id 는 저장소에 남지만 화면은 `/faq.json` 에
 *   있는 것만 그리고 세므로(ChatBar), 사라진 것만 남은 대화는 "대화 이어 보기"도 뜨지 않는다(C9K-407 결정 7)
 * - 같은 질문은 한 번만 쌓는다. 다시 고르면 그 턴을 맨 아래로 옮긴다. 턴 수에는 상한(MAX_MESSAGES)이 있고
 *   읽을 때도 적용한다(저장소를 직접 고쳐 길게 만들어도 화면은 상한만큼만 그린다)
 * - 미리 쓴 답의 턴은 서버에 아무것도 보내지 않는다
 * - 초대 채팅의 턴(kind: "chat", 조각 5)은 이 탭의 메모리에만 둔다. 저장소에 넣지 않아서 새로 고치면 사라진다.
 *   방문자가 쓴 글자와 모델의 답을 브라우저 저장소에도 남기지 않으려는 선택이다(ADR-045 결정 4 의 취지)
 * - 펴짐과 접힘은 저장하지 않는다. 새로 고치면 접힌 채로 "대화 이어 보기"가 뜬다
 * - 저장소 접근은 모두 try 로 감싼다. 막힌 브라우저에서도 이 탭 안에서는 대화가 이어진다
 */
export interface FaqMessage {
  kind: "faq";
  key: string;
  faqId: string;
}

/** 초대 채팅의 턴. streaming 동안의 text 는 검증 전 글자라 answer 가 오면 버린다 */
export interface ChatMessage {
  kind: "chat";
  key: string;
  question: string;
  /** 질문에 첨부한 글의 부분(미리보기). 이 탭의 메모리에만 있다 */
  quote?: string;
  phase: "streaming" | "done" | "failed";
  text: string;
  answer: ChatAnswer | null;
  error: string;
}

export type ConversationMessage = FaqMessage | ChatMessage;

export interface OpenSource {
  messageKey: string;
  n: number;
}

interface ConversationState {
  messages: ConversationMessage[];
  expanded: boolean;
  source: OpenSource | null;
}

const STORAGE_KEY = "chat-conversation";
/** 한 탭의 대화가 쌓을 수 있는 턴 수. FAQ 는 많아야 수십 개라 넘을 일이 없고, 넘으면 오래된 것부터 버린다 */
export const MAX_MESSAGES = 20;
const EMPTY: ConversationState = { messages: [], expanded: false, source: null };

let state: ConversationState = EMPTY;
let loaded = false;
let counter = 0;
// 번호 칩을 눌렀던 요소. 패널을 Esc 로 닫으면 포커스가 여기로 돌아온다
let trigger: HTMLElement | null = null;
// 그 칩을 키보드로 눌렀는가. 마우스로 열었으면 돌아온 칩에 호버 카드를 띄우지 않는다(C9K-440)
let triggerByKeyboard = true;
// 포커스를 조용히 돌려주는 동안만 true. 칩의 onFocus 가 카드를 띄울지 이걸로 가른다
let quietFocus = false;
/** 지금 들어오는 포커스가 패널을 닫고 돌아오는 것이고 카드를 띄우지 말아야 하는가 */
export function isQuietFocus(): boolean {
  return quietFocus;
}
const listeners = new Set<() => void>();

function persist(): void {
  try {
    const ids = state.messages.flatMap((m) => (m.kind === "faq" ? [m.faqId] : []));
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // 저장하지 못해도 이 탭에서는 계속 쓴다
  }
}

function hydrate(): void {
  loaded = true;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const ids: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(ids)) {
      // 같은 id 는 마지막 하나만 남기고, 상한을 넘으면 앞(오래된 쪽)을 버린다
      const unique = ids
        .filter((id): id is string => typeof id === "string")
        .filter((id, i, all) => all.lastIndexOf(id) === i)
        .slice(-MAX_MESSAGES);
      const messages = unique.map<ConversationMessage>((faqId) => ({ kind: "faq", key: `m${(counter += 1)}`, faqId }));
      if (messages.length > 0) state = { ...state, messages };
    }
  } catch {
    // 깨진 값은 없는 것으로 본다
  }
}

function emit(next: ConversationState): void {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): ConversationState {
  if (!loaded) hydrate();
  return state;
}

/** 정적 HTML 에는 대화가 없는 채로 실린다. 하이드레이션 뒤에 저장된 대화가 붙는다 */
export function useConversation(): ConversationState {
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);
}

export function readConversation(): ConversationState {
  return getSnapshot();
}

/**
 * 미리 쓴 답을 대화에 더하고 대화창을 편다. 턴을 쓰지 않는다.
 * 이미 물은 질문이면 새 턴을 더하지 않고 그 턴을 맨 아래로 옮긴다(같은 답이 쌓이지 않는다).
 */
export function askPreset(faqId: string): void {
  getSnapshot();
  const isThis = (m: ConversationMessage) => m.kind === "faq" && m.faqId === faqId;
  const existing = state.messages.find(isThis);
  const message: ConversationMessage = existing ?? { kind: "faq", key: `m${(counter += 1)}`, faqId };
  const messages = [...state.messages.filter((m) => !isThis(m)), message].slice(-MAX_MESSAGES);
  emit({ ...state, messages, expanded: true });
  persist();
}

/** 초대 채팅의 질문 턴을 더하고 대화창을 편다. 답은 흘러오는 대로 appendChat 이 붙인다 */
export function startChat(question: string, quote?: string): string {
  getSnapshot();
  const key = `m${(counter += 1)}`;
  const message: ChatMessage = {
    kind: "chat",
    key,
    question,
    ...(quote ? { quote } : {}),
    phase: "streaming",
    text: "",
    answer: null,
    error: "",
  };
  emit({ ...state, messages: [...state.messages, message].slice(-MAX_MESSAGES), expanded: true });
  return key;
}

function updateChat(key: string, change: (m: ChatMessage) => ChatMessage): void {
  getSnapshot();
  let changed = false;
  const messages = state.messages.map((m) => {
    if (m.kind !== "chat" || m.key !== key) return m;
    changed = true;
    return change(m);
  });
  if (changed) emit({ ...state, messages });
}

export function appendChat(key: string, chunk: string): void {
  updateChat(key, (m) => (m.phase === "streaming" ? { ...m, text: m.text + chunk } : m));
}

export function finishChat(key: string, answer: ChatAnswer): void {
  updateChat(key, (m) => ({ ...m, phase: "done", text: "", answer }));
}

/** 흘린 글자는 버린다(검증 전 글자다). 실패 문구만 남긴다 */
export function failChat(key: string, error: string): void {
  updateChat(key, (m) => ({ ...m, phase: "failed", text: "", answer: null, error }));
}

/** 이 턴 앞의 끝난 채팅 턴. 지난 대화로 워커에 보낸다(워커가 6턴, 1200자로 자른다) */
export function chatHistory(exceptKey: string): HistoryTurn[] {
  return getSnapshot().messages.flatMap((m) =>
    m.kind === "chat" && m.key !== exceptKey && m.phase === "done" && m.answer
      ? [{ question: m.question, answer: answerPlainText(m.answer) }]
      : [],
  );
}

export function setExpanded(expanded: boolean): void {
  if (getSnapshot().expanded === expanded) return;
  emit({ ...state, expanded });
}

export function openSource(source: OpenSource, from: HTMLElement | null, byKeyboard = true): void {
  getSnapshot();
  trigger = from;
  triggerByKeyboard = byKeyboard;
  emit({ ...state, source });
}

/** 패널을 닫는다. restoreFocus 면 눌렀던 칩으로 포커스를 돌려준다 */
export function closeSource(restoreFocus = false): void {
  if (getSnapshot().source === null) return;
  const back = trigger;
  trigger = null;
  emit({ ...state, source: null });
  if (!restoreFocus || !back) return;
  const target = focusAfterSourceClose(triggerByKeyboard, back.isConnected);
  if (!target) return;
  quietFocus = target === "chip-quiet";
  try {
    back.focus();
  } finally {
    quietFocus = false;
  }
}
