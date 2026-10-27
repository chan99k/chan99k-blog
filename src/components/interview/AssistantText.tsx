import type { ReactNode } from "react";
import { parseAssistantText, type Inline } from "@/lib/assistantText";

interface Props {
  text: string;
  /** 마지막 블록 끝에 붙일 요소(스트리밍 커서). 블록 밖에 두면 커서가 새 줄로 떨어진다 */
  trailing?: ReactNode;
}

function renderInlines(inlines: Inline[]): ReactNode[] {
  return inlines.map((inline, i) => {
    if (inline.kind === "strong") {
      return (
        <strong key={i} className="font-bold">
          {renderInlines(inline.children)}
        </strong>
      );
    }
    if (inline.kind === "code") {
      return (
        <code
          key={i}
          className="rounded-sm bg-[var(--bg-subtle)] px-1 py-0.5 text-[0.9em]"
          style={{ fontFamily: "var(--font-code)" }}
        >
          {inline.text}
        </code>
      );
    }
    return inline.text;
  });
}

/** 면접관 답변을 문단, 목록, 굵게, 인라인 코드로 그린다. 해석 규칙은 lib/assistantText 가 갖는다 */
export default function AssistantText({ text, trailing }: Props) {
  const blocks = parseAssistantText(text);
  if (blocks.length === 0) return <>{trailing}</>;

  return (
    <div className="flex flex-col gap-3">
      {blocks.map((block, b) => {
        const tail = b === blocks.length - 1 ? trailing : null;

        if (block.kind === "heading") {
          return (
            <p key={b} className="font-bold">
              {renderInlines(block.inlines)}
              {tail}
            </p>
          );
        }

        if (block.kind === "list") {
          const items = block.items.map((item, i) => (
            <li key={i}>
              {renderInlines(item)}
              {i === block.items.length - 1 ? tail : null}
            </li>
          ));
          return block.ordered ? (
            <ol key={b} start={block.start} className="list-decimal space-y-1 pl-5">
              {items}
            </ol>
          ) : (
            <ul key={b} className="list-disc space-y-1 pl-5">
              {items}
            </ul>
          );
        }

        return (
          <p key={b}>
            {block.lines.map((line, l) => (
              <span key={l}>
                {l > 0 ? <br /> : null}
                {renderInlines(line)}
              </span>
            ))}
            {tail}
          </p>
        );
      })}
    </div>
  );
}
