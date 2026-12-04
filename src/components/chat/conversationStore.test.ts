import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ConversationMessage } from "./conversationStore";

const faqIdOf = (m: ConversationMessage) => (m.kind === "faq" ? m.faqId : `chat:${m.question}`);

/** 모듈 상태(loaded)가 처음 읽을 때 한 번만 채워지므로 테스트마다 모듈을 새로 읽는다 */
async function load(stored?: unknown) {
  const data = new Map<string, string>();
  if (stored !== undefined) data.set("chat-conversation", JSON.stringify(stored));
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  });
  vi.resetModules();
  const store = await import("./conversationStore");
  return { store, data };
}

describe("conversationStore", () => {
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => vi.unstubAllGlobals());

  it("물은 FAQ id 만 sessionStorage 에 저장한다", async () => {
    const { store, data } = await load();
    store.askPreset("a");
    store.askPreset("b");
    expect(JSON.parse(data.get("chat-conversation")!)).toEqual(["a", "b"]);
  });

  it("같은 질문을 다시 고르면 새 턴을 더하지 않고 그 턴을 맨 아래로 옮긴다", async () => {
    const { store, data } = await load();
    store.askPreset("a");
    store.askPreset("b");
    store.askPreset("a");
    expect(store.readConversation().messages.map(faqIdOf)).toEqual(["b", "a"]);
    expect(JSON.parse(data.get("chat-conversation")!)).toEqual(["b", "a"]);
    expect(store.readConversation().expanded).toBe(true);
  });

  it("대화 길이에 상한을 둔다. 넘으면 오래된 것부터 버린다", async () => {
    const { store } = await load();
    for (let i = 0; i < store.MAX_MESSAGES + 5; i += 1) store.askPreset(`q${i}`);
    const ids = store.readConversation().messages.map(faqIdOf);
    expect(ids).toHaveLength(store.MAX_MESSAGES);
    expect(ids[0]).toBe("q5");
  });

  it("읽을 때도 상한과 중복 제거를 적용하고, 문자열이 아닌 값은 버린다", async () => {
    const stored = [...Array.from({ length: 40 }, (_, i) => `q${i}`), "q39", 7, null];
    const { store } = await load(stored);
    const ids = store.readConversation().messages.map(faqIdOf);
    expect(ids).toHaveLength(store.MAX_MESSAGES);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[ids.length - 1]).toBe("q39");
  });

  it("깨진 저장값은 빈 대화로 본다", async () => {
    const { store } = await load();
    expect(store.readConversation().messages).toEqual([]);
    vi.stubGlobal("sessionStorage", { getItem: () => "{not json", setItem: () => {} });
    vi.resetModules();
    const again = await import("./conversationStore");
    expect(again.readConversation().messages).toEqual([]);
  });

  it("저장소가 막혀 있어도 이 탭에서는 대화가 이어진다", async () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    vi.resetModules();
    const store = await import("./conversationStore");
    store.askPreset("a");
    expect(store.readConversation().messages.map(faqIdOf)).toEqual(["a"]);
  });

  it("채팅 턴은 흘린 글자를 쌓다가 answer 로 바꾸고, 저장소에는 넣지 않는다", async () => {
    const { store, data } = await load();
    store.askPreset("a");
    const key = store.startChat("배포는 어떻게 하나요?");
    store.appendChat(key, "검증 전 ");
    store.appendChat(key, "글자");
    const streaming = store.readConversation().messages.find((m) => m.key === key);
    expect(streaming).toMatchObject({ kind: "chat", phase: "streaming", text: "검증 전 글자" });
    expect(store.readConversation().expanded).toBe(true);

    store.finishChat(key, { v: 1, answered: true, parts: [{ kind: "text", blocks: [[{ t: "text", v: "검증한 답" }, { t: "cite", n: 1 }]] }] });
    expect(store.readConversation().messages.find((m) => m.key === key)).toMatchObject({ phase: "done", text: "" });
    expect(JSON.parse(data.get("chat-conversation")!)).toEqual(["a"]);
    expect(store.chatHistory("other")).toEqual([{ question: "배포는 어떻게 하나요?", answer: "검증한 답" }]);
  });

  it("실패한 채팅 턴은 흘린 글자를 버리고 지난 대화로 보내지 않는다", async () => {
    const { store } = await load();
    const key = store.startChat("질문");
    store.appendChat(key, "반쯤 온 글자");
    store.failChat(key, "답을 만들지 못했습니다");
    expect(store.readConversation().messages.find((m) => m.key === key)).toMatchObject({
      phase: "failed",
      text: "",
      error: "답을 만들지 못했습니다",
    });
    expect(store.chatHistory("x")).toEqual([]);
  });
});
