"use client";

import { useEffect, useRef } from "react";
import type { ChatMessage } from "@/lib/interviewApi";
import AssistantText from "./AssistantText";

interface Props {
  messages: ChatMessage[];
  streaming: boolean;
}

export default function Chat({ messages, streaming }: Props) {
  const endRef = useRef<HTMLDivElement>(null);

  // 스트리밍으로 답변이 길어지면 아래가 잘린다. 새 내용이 붙을 때마다 따라간다.
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  return (
    <div className="flex w-full flex-col gap-6">
      {messages.map((message, index) => (
        <div
          key={index}
          className={message.role === "user" ? "flex justify-end" : "flex justify-start"}
        >
          <div
            className={
              message.role === "user"
                ? "max-w-[85%] rounded-2xl bg-[var(--bg-subtle)] px-4 py-3 leading-relaxed text-[var(--text-primary)]"
                : "max-w-[92%] leading-relaxed text-[var(--text-primary)]"
            }
            style={{ fontFamily: "var(--font-body)", wordBreak: "keep-all", overflowWrap: "anywhere" }}
          >
            {/* 면접관 답변만 서식을 그린다. 지원자 답변은 친 그대로 보여준다 */}
            {message.role === "assistant" ? (
              <AssistantText
                text={message.content}
                trailing={
                  // 스트리밍 중인 마지막 답변에만 커서를 붙인다
                  streaming && index === messages.length - 1 ? (
                    <span className="ml-0.5 inline-block h-4 w-[2px] animate-pulse bg-[var(--accent)] align-middle" />
                  ) : null
                }
              />
            ) : (
              message.content
            )}
          </div>
        </div>
      ))}
      <div ref={endRef} />
    </div>
  );
}
