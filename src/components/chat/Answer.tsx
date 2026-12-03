"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { FaqEntry, FaqSource } from "@/lib/faq";
import { HANDWRITTEN_LABEL, SOURCE_KIND_LABEL } from "@/lib/faq";
import { placeCiteCard, type CardPlacement } from "./citeCard";
import { openSource } from "./conversationStore";

/** 호버 카드에 보이는 문단 글자. 앞 세 줄만 보이도록 CSS 가 자른다 */
function citedText(source: FaqSource): string {
  return source.paragraphs.find((p) => p.id === source.pid)?.text ?? "";
}

/** 스크린리더가 읽는 이름: "출처 2, 글 제목, 섹션 제목" (C9K-406 결정 10) */
export function sourceLabel(source: FaqSource): string {
  return [`출처 ${source.n}`, source.title, source.sectionTitle].filter(Boolean).join(", ");
}

/**
 * 문장 끝의 번호 칩. Tab 으로 닿는 버튼이고, 호버하거나 포커스가 가면 카드가 뜨며 Enter 로 패널이 열린다.
 * 카드는 눈으로 보는 보조라서 스크린리더에서는 숨긴다(이름에 같은 정보가 있다).
 */
function CitationChip({ source, messageKey }: { source: FaqSource; messageKey: string }) {
  // 카드는 position:fixed 로 띄운다. 스크롤하는 대화창 안에 absolute 로 두면 카드 높이만큼 스크롤 영역이
  // 커져, 스크롤바가 생기는 환경에서 글이 다시 줄바꿈되며 누르려던 칩이 밀린다(click 이 사라진다)
  const wrapRef = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<CardPlacement | null>(null);
  // 호버와 포커스를 따로 든다. 하나로 쓰면 마우스가 떠날 때 키보드 포커스가 남아 있어도 카드가 닫힌다
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const open = hovered || focused;

  const place = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const clip = el.closest(".chat-dialog-scroll")?.getBoundingClientRect();
    setAt(placeCiteCard(el.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight }, clip));
  }, []);

  // 떠 있는 동안 대화창을 스크롤하거나 창 크기가 바뀌면 칩을 따라 다시 놓는다.
  // scroll 은 거품이 일지 않으므로 window 의 캡처 단계에서 대화창의 스크롤까지 받는다
  useEffect(() => {
    if (!open) return;
    window.addEventListener("scroll", place, { capture: true, passive: true });
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, { capture: true });
      window.removeEventListener("resize", place);
    };
  }, [open, place]);

  return (
    <span
      ref={wrapRef}
      className="chat-cite-wrap"
      onMouseEnter={() => {
        setHovered(true);
        place();
      }}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => {
        setFocused(true);
        place();
      }}
      onBlur={() => setFocused(false)}
    >
      <button
        type="button"
        className="chat-cite"
        aria-label={sourceLabel(source)}
        // 눌러도 입력 칸의 포커스를 가져가지 않는다. 가져가면 칩 줄이 접히며 대화창이 밀려
        // mouseup 이 다른 요소에 닿아 click 이 사라진다(chatbar-row 와 같은 이유)
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => openSource({ messageKey, n: source.n }, e.currentTarget)}
      >
        {source.n}
      </button>
      {open &&
        at &&
        // body 로 띄운다. 대화창에 backdrop-filter 가 있어 그 안의 fixed 는 화면이 아니라 대화창을 기준으로 놓인다
        createPortal(
          <span className="chat-cite-card" aria-hidden="true" style={at}>
            <span className="chat-cite-card-head">
              <span className="chat-badge">{SOURCE_KIND_LABEL[source.kind]}</span>
              <span className="chat-cite-card-title">{source.title}</span>
            </span>
            {source.sectionTitle && <span className="chat-cite-card-section">{source.sectionTitle}</span>}
            <span className="chat-cite-card-text">{citedText(source)}</span>
          </span>,
          document.body,
        )}
    </span>
  );
}

/**
 * 미리 쓴 답 하나. 모델이 만든 답과 모양은 같고 "직접 쓴 답변" 표시만 다르다(C9K-409 결정 6).
 * 본문은 빌드가 만든 글자 조각과 번호 칩을 React 요소로 그린다. 마크업 문자열을 HTML 로 넣지 않는다.
 */
export default function Answer({ entry, messageKey }: { entry: FaqEntry; messageKey: string }) {
  const sourceOf = (n: number) => entry.sources.find((s) => s.n === n);
  return (
    <div className="chat-answer">
      <p className="chat-answer-label">{HANDWRITTEN_LABEL}</p>
      {entry.blocks.map((block, i) => (
        <p key={i} className="chat-answer-text">
          {block.map((part, j) => {
            if (part.t === "text") return <span key={j}>{part.v}</span>;
            const source = sourceOf(part.n);
            return source ? <CitationChip key={j} source={source} messageKey={messageKey} /> : null;
          })}
        </p>
      ))}
      {entry.sources.length > 0 && (
        <ol className="chat-sources" aria-label="출처 묶음">
          {entry.sources.map((source) => (
            <li key={source.n}>
              <button
                type="button"
                className="chat-source-row"
                aria-label={sourceLabel(source)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => openSource({ messageKey, n: source.n }, e.currentTarget)}
              >
                <span className="chat-source-n" aria-hidden="true">
                  {source.n}
                </span>
                <span className="chat-source-title" aria-hidden="true">
                  {source.title}
                </span>
                <span className="chat-badge" aria-hidden="true">
                  {SOURCE_KIND_LABEL[source.kind]}
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
