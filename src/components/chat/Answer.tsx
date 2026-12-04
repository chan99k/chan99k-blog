"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isClipped, placeCiteCard, samePlacement, type CardPlacement } from "@/lib/citeCard";
import type { AnswerInline, FaqEntry, FaqSource } from "@/lib/faq";
import { HANDWRITTEN_LABEL, sourceKindLabel } from "@/lib/faq";
import { isQuietFocus, openSource } from "./conversationStore";

/**
 * 번호 칩과 출처 패널이 다루는 출처. 프리셋의 FaqSource 와 모델 답의 ChatSource 가 모두 이 모양이다
 * (모델 답은 kind 가 넓다)
 */
export type AnswerSource = Omit<FaqSource, "kind"> & { kind: string };

/** 호버 카드에 보이는 문단 글자. 앞 세 줄만 보이도록 CSS 가 자른다 */
function citedText(source: AnswerSource): string {
  return source.paragraphs.find((p) => p.id === source.pid)?.text ?? "";
}

/** 스크린리더가 읽는 이름: "출처 2, 글 제목, 섹션 제목" (C9K-406 결정 10) */
export function sourceLabel(source: AnswerSource): string {
  return [`출처 ${source.n}`, source.title, source.sectionTitle].filter(Boolean).join(", ");
}

/**
 * 문장 끝의 번호 칩. Tab 으로 닿는 버튼이고, 호버하거나 포커스가 가면 카드가 뜨며 Enter 로 패널이 열린다.
 * 카드는 눈으로 보는 보조라서 스크린리더에서는 숨긴다(이름에 같은 정보가 있다).
 */
function CitationChip({ source, messageKey }: { source: AnswerSource; messageKey: string }) {
  // 카드는 position:fixed 로 띄운다. 스크롤하는 대화창 안에 absolute 로 두면 카드 높이만큼 스크롤 영역이
  // 커져, 스크롤바가 생기는 환경에서 글이 다시 줄바꿈되며 누르려던 칩이 밀린다(click 이 사라진다)
  const wrapRef = useRef<HTMLSpanElement>(null);
  // 호버와 포커스는 각자 켜고 끈다. 하나를 같이 쓰면 마우스가 벗어날 때 키보드 포커스가 남은 카드까지 닫힌다
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [at, setAt] = useState<CardPlacement | null>(null);
  const shown = hovered || focused;

  // 칩의 지금 자리에서 카드 자리를 정한다. 칩이 대화창 밖으로 밀려났으면 null(카드를 접는다)
  const place = () => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const box = el.closest(".chat-dialog-scroll")?.getBoundingClientRect() ?? null;
    const next = isClipped(rect, box) ? null : placeCiteCard(rect, { width: window.innerWidth, height: window.innerHeight });
    // 스크롤 이벤트는 프레임보다 자주 온다. 자리가 그대로면 같은 상태를 돌려줘 다시 그리지 않는다
    setAt((prev) => (samePlacement(prev, next) ? prev : next));
  };

  // 카드가 떠 있는 동안 스크롤(대화창 안의 스크롤 포함, 캡처로 받는다)과 창 크기 변화를 따라간다.
  // 처음 자리는 이벤트 핸들러가 정한다
  const placeRef = useRef(place);
  useEffect(() => {
    placeRef.current = place;
  });
  useEffect(() => {
    if (!shown) return;
    const follow = () => placeRef.current();
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, [shown]);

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
        // 마우스로 연 패널을 Esc 로 닫고 돌아온 포커스는 카드를 부르지 않는다(C9K-440)
        if (isQuietFocus()) return;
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
        onClick={(e) => openSource({ messageKey, n: source.n }, e.currentTarget, e.detail === 0)}
      >
        {source.n}
      </button>
      {shown && at &&
        // body 로 띄운다. 대화창에 backdrop-filter 가 있어 그 안의 fixed 는 화면이 아니라 대화창을 기준으로 놓인다
        createPortal(
          <span className="chat-cite-card" aria-hidden="true" style={at}>
            <span className="chat-cite-card-head">
              <span className="chat-badge">{sourceKindLabel(source.kind)}</span>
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

/** 답의 문단들. 글자 조각과 번호 칩을 React 요소로 그린다. 마크업 문자열을 HTML 로 넣지 않는다 */
export function AnswerBlocks({
  blocks,
  sources,
  messageKey,
}: {
  blocks: readonly AnswerInline[][];
  sources: readonly AnswerSource[];
  messageKey: string;
}) {
  const sourceOf = (n: number) => sources.find((s) => s.n === n);
  return (
    <>
      {blocks.map((block, i) => (
        <p key={i} className="chat-answer-text">
          {block.map((part, j) => {
            if (part.t === "text") return <span key={j}>{part.v}</span>;
            const source = sourceOf(part.n);
            return source ? <CitationChip key={j} source={source} messageKey={messageKey} /> : null;
          })}
        </p>
      ))}
    </>
  );
}

/** 답 아래의 출처 묶음. 줄을 누르면 오른쪽 출처 패널이 열린다 */
export function SourceList({ sources, messageKey }: { sources: readonly AnswerSource[]; messageKey: string }) {
  if (sources.length === 0) return null;
  return (
    <ol className="chat-sources" aria-label="출처 묶음">
      {sources.map((source) => (
        <li key={source.n}>
          <button
            type="button"
            className="chat-source-row"
            aria-label={sourceLabel(source)}
            // 제목이 말줄임으로 잘려도 시각 사용자가 호버로 전체를 볼 수 있게 한다(C9K-448)
            title={sourceLabel(source)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => openSource({ messageKey, n: source.n }, e.currentTarget, e.detail === 0)}
          >
            <span className="chat-source-n" aria-hidden="true">
              {source.n}
            </span>
            <span className="chat-source-title" aria-hidden="true">
              {source.title}
            </span>
            <span className="chat-badge" aria-hidden="true">
              {sourceKindLabel(source.kind)}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/**
 * 미리 쓴 답 하나. 모델이 만든 답과 모양은 같고 "직접 쓴 답변" 표시만 다르다(C9K-409 결정 6).
 */
export default function Answer({ entry, messageKey }: { entry: FaqEntry; messageKey: string }) {
  return (
    <div className="chat-answer">
      <p className="chat-answer-label">{HANDWRITTEN_LABEL}</p>
      <AnswerBlocks blocks={entry.blocks} sources={entry.sources} messageKey={messageKey} />
      <SourceList sources={entry.sources} messageKey={messageKey} />
    </div>
  );
}
