"use client";

import Link from "next/link";
import { isRenderablePart, type ChatAnswer, type ChatPart } from "@/lib/chatApi";
import { isInternalPath } from "@/lib/chatbar";
import { MODEL_ANSWER_LABEL } from "@/lib/faq";
import { AnswerBlocks, SourceList, type AnswerSource } from "./Answer";
import type { ChatMessage } from "./conversationStore";

/** 답의 출처 묶음. 번호 칩과 출처 패널이 이것을 본다 */
export function chatSources(answer: ChatAnswer | null): AnswerSource[] {
  return answer?.parts.flatMap((part) => (part.kind === "sources" ? part.sources : [])) ?? [];
}

const nonEmpty = (s: unknown): s is string => typeof s === "string" && s.trim() !== "";

/**
 * 부품 하나. 서버가 검사한 부품이지만 링크는 여기서 한 번 더 거른다(채팅바 이동과 같은 isInternalPath).
 * 모르는 부품과 필드가 빈 부품은 그리지 않는다.
 */
function Part({
  part,
  sources,
  messageKey,
  onSuggest,
  canSuggest,
}: {
  part: ChatPart;
  sources: AnswerSource[];
  messageKey: string;
  onSuggest: (id: string) => void;
  canSuggest: (id: string) => boolean;
}) {
  // 받을 때(parseChatAnswer) 이미 걸렀지만, 모양이 틀린 부품 하나가 채팅바 전체를 죽이지 않게 그릴 때도 본다
  if (!isRenderablePart(part)) return null;
  switch (part.kind) {
    case "text":
      return <AnswerBlocks blocks={part.blocks} sources={sources} messageKey={messageKey} />;
    case "sources":
      return <SourceList sources={part.sources} messageKey={messageKey} />;
    case "projectCard":
      if (!nonEmpty(part.title) || !isInternalPath(part.url)) return null;
      return (
        <Link href={part.url} className="chat-project-card">
          <span className="chat-badge">프로젝트</span>
          <span className="chat-project-card-title">{part.title}</span>
          {nonEmpty(part.summary) && <span className="chat-project-card-summary">{part.summary}</span>}
        </Link>
      );
    case "reportCard":
      return (
        <dl className="chat-report-card">
          {part.items.map((item, i) => (
            <div key={i}>
              <dt>{item.label}</dt>
              <dd>{item.text}</dd>
            </div>
          ))}
        </dl>
      );
    case "notice":
      return nonEmpty(part.text) ? <p className="chat-notice-line">{part.text}</p> : null;
    case "suggestions": {
      // 지금 `/faq.json` 에 있는 미리 쓴 답만 보인다. 누르면 턴을 쓰지 않고 그 답이 뜬다
      const items = part.items.filter((item) => nonEmpty(item.question) && canSuggest(item.id));
      if (items.length === 0) return null;
      return (
        <div className="chat-presets chat-suggestions" role="group" aria-label="바로 답할 수 있는 질문">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className="chat-preset"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onSuggest(item.id)}
            >
              {item.question}
            </button>
          ))}
        </div>
      );
    }
    default:
      return null;
  }
}

/**
 * 초대 채팅의 답 하나(조각 5). 프리셋 답(Answer)과 같은 부품으로 그리고 표시만 다르다.
 *
 * - 흘러오는 동안: 검증 전 글자를 문단으로 나눠 그대로 보인다. 칩과 출처는 없다(answer 에만 있다)
 * - 끝나면: 서버가 조립한 부품(글, 출처 묶음, 프로젝트 카드, 리포트 카드, 알림 줄, 제안 목록)을 차례로 그린다
 * - 실패하면: 흘린 글자를 버리고 실패 문구만 보인다
 */
export default function ChatAnswerView({
  message,
  onSuggest,
  canSuggest = () => true,
}: {
  message: ChatMessage;
  /** 제안 목록의 질문을 골랐다. id 는 미리 쓴 답의 id 다 */
  onSuggest: (id: string) => void;
  /** 그 id 의 미리 쓴 답을 보여 줄 수 있는가 */
  canSuggest?: (id: string) => boolean;
}) {
  if (message.phase === "failed") {
    return (
      <div className="chat-answer">
        <p className="chat-answer-error" role="alert">
          {message.error}
        </p>
      </div>
    );
  }

  if (message.phase === "streaming" || !message.answer) {
    const paragraphs = message.text
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => p !== "");
    return (
      <div className="chat-answer" aria-busy="true">
        <p className="chat-answer-label">{MODEL_ANSWER_LABEL}</p>
        {paragraphs.length === 0 ? (
          <p className="chat-answer-pending">답을 만드는 중입니다…</p>
        ) : (
          paragraphs.map((p, i) => (
            <p key={i} className="chat-answer-text">
              {p}
            </p>
          ))
        )}
      </div>
    );
  }

  const sources = chatSources(message.answer);
  return (
    <div className="chat-answer">
      <p className="chat-answer-label">{MODEL_ANSWER_LABEL}</p>
      {message.answer.parts.map((part, i) => (
        <Part key={i} part={part} sources={sources} messageKey={message.key} onSuggest={onSuggest} canSuggest={canSuggest} />
      ))}
    </div>
  );
}
