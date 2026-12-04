"use client";

import { useEffect, useRef } from "react";
import type { FaqEntry } from "@/lib/faq";
import Answer from "./Answer";
import ChatAnswerView from "./ChatAnswerView";
import type { ConversationMessage } from "./conversationStore";

/**
 * 대화창. 닫지 않고 접는다(C9K-407 결정 5). 접으면 hidden 으로만 감추고 지우지 않아서,
 * "대화 이어 보기"로 펴면 읽던 위치 그대로다.
 * 미리 쓴 답의 턴과 초대 채팅의 턴(조각 5)이 한 줄로 섞여 쌓인다.
 */
export default function ConversationDialog({
  messages,
  faqs,
  visible,
  onCollapse,
  onSuggest,
}: {
  messages: ConversationMessage[];
  faqs: ReadonlyMap<string, FaqEntry>;
  visible: boolean;
  onCollapse: () => void;
  /** 모델 답의 제안 목록에서 미리 쓴 답을 골랐다 */
  onSuggest: (faqId: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const shown = messages.flatMap<{ message: ConversationMessage; entry: FaqEntry | undefined }>((message) => {
    if (message.kind === "chat") return [{ message, entry: undefined }];
    const entry = faqs.get(message.faqId);
    return entry ? [{ message, entry }] : [];
  });

  // 새 답이 붙거나 이미 한 질문이 다시 맨 아래로 오면 맨 아래로. 펼 때마다 내리지는 않는다(읽던 위치를 지킨다).
  // 모델 답이 흘러오는 동안과 다 온 뒤에도 따라 내린다
  const last = shown[shown.length - 1]?.message;
  const follow = last?.kind === "chat" ? `${last.key}:${last.phase}:${last.text.length}` : last?.key;
  useEffect(() => {
    const box = scrollRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [follow]);

  return (
    <>
      <div className="chat-backdrop" hidden={!visible} onClick={onCollapse} aria-hidden="true" />
      <section
        className="chat-dialog"
        hidden={!visible}
        role="region"
        aria-label="대화"
        aria-live="polite"
        aria-relevant="additions"
      >
        <div ref={scrollRef} className="chat-dialog-scroll">
          {shown.map(({ message, entry }) => (
            <div key={message.key} className="chat-turn">
              {message.kind === "chat" && message.quote && (
                <p className="chat-quote">
                  <span className="sr-only">첨부한 부분: </span>
                  {message.quote}
                </p>
              )}
              <p className="chat-question">
                <span className="sr-only">질문: </span>
                {message.kind === "chat" ? message.question : entry?.question}
              </p>
              {message.kind === "chat" ? (
                <ChatAnswerView
                  message={message}
                  onSuggest={onSuggest}
                  canSuggest={(id) => faqs.has(id)}
                />
              ) : (
                entry && <Answer entry={entry} messageKey={message.key} />
              )}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
