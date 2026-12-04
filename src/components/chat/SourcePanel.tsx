"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { isInternalPath } from "@/lib/chatbar";
import { sourceKindLabel } from "@/lib/faq";
import type { AnswerSource } from "./Answer";
import { closeSource, setExpanded, type OpenSource } from "./conversationStore";
import { requestParagraphFocus } from "./ParagraphFocus";

/**
 * 오른쪽 출처 패널. 인용이 있을 때만 열린다(C9K-407, C9K-406 결정 6, 10).
 * 인용한 문단이 속한 섹션을 보여 주고 그 문단을 강조한다. 화면을 가두지 않는 비모달 패널이라 뒤 화면과
 * 레일을 계속 쓸 수 있다. 열리면 포커스는 패널 제목으로 가고, Esc 로 닫으면 눌렀던 칩으로 돌아온다
 * (Esc 처리는 ChatBar 의 한 곳에서 한다).
 */
export default function SourcePanel({
  sources,
  open,
}: {
  sources: readonly AnswerSource[] | undefined;
  open: OpenSource | null;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const hitRef = useRef<HTMLParagraphElement>(null);
  const source = sources && open ? sources.find((s) => s.n === open.n) : undefined;
  const key = open ? `${open.messageKey}:${open.n}` : "";

  useEffect(() => {
    if (!source) return;
    headingRef.current?.focus();
    hitRef.current?.scrollIntoView({ block: "center" });
  }, [key, source]);

  if (!source) return null;

  // 원문 페이지로 가는 길도 채팅바 이동과 같은 검사를 거친다. 글과 프로젝트만 문단이 있는 원문 페이지가 있다
  // (모델 답이 인용한 미리 쓴 답, 승인 표현, 소개는 `/#…` 를 가리키고 그 자리에 문단이 없다)
  const internal = (source.kind === "post" || source.kind === "project") && isInternalPath(source.url);

  return (
    <aside className="chat-source-panel" aria-label="출처">
      <header className="chat-source-head">
        <span className="chat-badge">{sourceKindLabel(source.kind)}</span>
        <button type="button" className="chat-source-close" onClick={() => closeSource(true)}>
          닫기
        </button>
      </header>
      <h2 ref={headingRef} tabIndex={-1} className="chat-source-title-h">
        {`출처 ${source.n}, ${source.title}`}
        {source.sectionTitle && <span className="chat-source-section">{source.sectionTitle}</span>}
      </h2>
      <div className="chat-source-body">
        {source.paragraphs.map((paragraph) =>
          paragraph.id === source.pid ? (
            <p key={paragraph.id} ref={hitRef} className="chat-source-hit" aria-current="true">
              <span className="sr-only">인용된 문단: </span>
              {paragraph.text}
            </p>
          ) : (
            <p key={paragraph.id}>{paragraph.text}</p>
          ),
        )}
      </div>
      {internal && (
        <Link
          href={source.url}
          className="chat-source-go"
          onClick={() => {
            // 대화창은 접고(닫지 않는다) 패널은 닫는다. 포커스는 이동한 문단이 받는다(ParagraphFocus)
            closeSource(false);
            setExpanded(false);
            requestParagraphFocus(source.pid);
          }}
        >
          글에서 보기 →
        </Link>
      )}
    </aside>
  );
}
