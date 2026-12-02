"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { activate, buildSuggestions, hitRow, type Suggestion } from "@/lib/chatbar";
import { ArrowUpIcon, SearchIcon } from "@/components/shell/icons";
import { useOwnerHint } from "@/components/shell/useOwnerHint";
import {
  isChatBarHidden,
  onChatBarFocusRequest,
  requestChatBarFocus,
  setChatBarHidden,
  useChatBarHidden,
} from "./chatBarStore";
import { useSearchIndex } from "./useSearchIndex";

const INPUT_ID = "chatbar-input";
const LIST_ID = "chatbar-suggestions";
const rowId = (suggestion: Suggestion) => `chatbar-row-${suggestion.id}`;

/** 글자를 치는 중인 자리인가. 그 안에서는 `/` 가 그냥 글자다 */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/** [start, end) 구간을 강조해 그린다 */
function Highlighted({ text, ranges }: { text: string; ranges: ReadonlyArray<[number, number]> }) {
  if (ranges.length === 0) return <>{text}</>;
  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  ranges.forEach(([start, end], i) => {
    if (start > cursor) nodes.push(text.slice(cursor, start));
    nodes.push(<mark key={`${start}-${i}`}>{text.slice(start, end)}</mark>);
    cursor = end;
  });
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return <>{nodes}</>;
}

function Row({ suggestion }: { suggestion: Suggestion }) {
  if (suggestion.kind === "nav") {
    return (
      <>
        <span className="chatbar-row-label">이동</span>
        <span className="chatbar-row-text">{suggestion.label}</span>
        <span className="chatbar-row-tag">{suggestion.url}</span>
      </>
    );
  }
  if (suggestion.kind === "question") {
    return (
      <>
        <span className="chatbar-row-label">질문</span>
        <span className="chatbar-row-text">{suggestion.text}</span>
      </>
    );
  }
  const row = hitRow(suggestion.hit);
  return (
    <>
      <span className="chatbar-row-label">검색</span>
      <span className="chatbar-row-text">
        <Highlighted text={row.text} ranges={row.ranges} />
      </span>
      {suggestion.hit.doc.isDraft && <span className="chatbar-row-label">초안</span>}
      <span className="chatbar-row-tag">{row.tag}</span>
    </>
  );
}

/**
 * 화면 아래에 떠 있는 채팅바. 검색과 화면 이동을 입력 하나로 한다(C9K-398 결정 1, C9K-407 결정 4).
 *
 * - 입력하면 제안 줄이 위로 뜬다. 화살표로 고르고 Enter 로 간다
 * - `⌘K`(Ctrl+K)는 채팅바를 숨기고 보인다. 숨기면 그 자리에 `⌘K` 알약이 남는다
 * - `/` 는 입력 칸으로 포커스를 옮긴다(숨겨져 있으면 꺼낸다). Esc 는 포커스를 푼다
 * - 질문 줄을 고르면 초대 링크가 필요하다는 안내만 한다. 이 조각의 채팅바는 모델을 부르지 않는다
 *
 * 입력 칸은 숨길 때도 지우지 않는다(hidden 속성). 한글을 조합하는 도중에 입력 칸이 다시
 * 만들어지면 자모가 풀리기 때문에, 입력 칸은 한 번만 만들고 주변만 다시 그린다.
 */
export default function ChatBar() {
  const router = useRouter();
  const hidden = useChatBarHidden();
  const owner = useOwnerHint();

  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  // 입력 칸에 한 번이라도 들어왔는가. 그때 검색 인덱스를 받는다
  const [engaged, setEngaged] = useState(false);
  // 고른 줄과 안내는 그것이 생긴 입력과 묶어 둔다. 입력이 바뀌면 저절로 첫 줄, 안내 없음으로 돌아간다
  const [selection, setSelection] = useState({ query: "", index: 0 });
  const [notice, setNotice] = useState<{ query: string; message: string } | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const focusWhenShown = useRef(false);

  const { index, failed } = useSearchIndex(engaged);
  const suggestions = useMemo(
    () => buildSuggestions({ query, index: index ?? [], owner }),
    [query, index, owner],
  );
  const active =
    selection.query === query ? Math.min(selection.index, Math.max(suggestions.length - 1, 0)) : 0;
  const open = focused && suggestions.length > 0;
  const activeSuggestion = open ? suggestions[active] : undefined;
  const noticeText = notice && notice.query === query ? notice.message : "";

  // 숨겨진 동안에는 입력 칸이 display:none 이라 포커스를 받지 못한다. 보이게 된 다음에 준다
  useEffect(() => {
    if (!hidden && focusWhenShown.current) {
      focusWhenShown.current = false;
      inputRef.current?.focus();
    }
  }, [hidden]);

  useEffect(() => {
    return onChatBarFocusRequest(() => {
      focusWhenShown.current = true;
      inputRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (isChatBarHidden()) requestChatBarFocus();
        else setChatBarHidden(true);
        return;
      }
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !isTypingTarget(e.target)) {
        e.preventDefault();
        requestChatBarFocus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const run = useCallback(
    (suggestion: Suggestion | undefined) => {
      if (!suggestion) return;
      const result = activate(suggestion);
      if (result.type === "notice") {
        setNotice({ query, message: result.message });
        return;
      }
      setQuery("");
      inputRef.current?.blur();
      router.push(result.url);
    },
    [query, router],
  );

  const onInputKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.currentTarget.blur();
      return;
    }
    if (suggestions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelection({ query, index: (active + 1) % suggestions.length });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelection({ query, index: (active - 1 + suggestions.length) % suggestions.length });
    } else if (e.key === "Enter") {
      // 한글 조합을 확정하는 Enter 는 줄을 실행하는 Enter 가 아니다. 화살표는 거르지 않는다.
      // 한글은 마지막 글자가 늘 조합 중이라, 조합 중의 키를 모두 버리면 줄을 고를 수 없다
      if (e.nativeEvent.isComposing) return;
      e.preventDefault();
      run(suggestions[active]);
    }
  };

  return (
    <div className="chatbar-wrap">
      {hidden && (
        <button
          type="button"
          className="chatbar-pill"
          onClick={requestChatBarFocus}
          aria-label="채팅바 보이기 (⌘K)"
        >
          <kbd>⌘K</kbd>
        </button>
      )}

      <div
        className="chatbar"
        hidden={hidden}
        role="search"
        aria-label="검색과 이동"
        onFocus={() => {
          setFocused(true);
          setEngaged(true);
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
        }}
      >
        {open && (
          <ul id={LIST_ID} role="listbox" aria-label="제안" className="chatbar-list">
            {suggestions.map((suggestion, i) => (
              <li
                key={suggestion.id}
                id={rowId(suggestion)}
                role="option"
                aria-selected={i === active}
                className="chatbar-row"
                // 눌러도 입력 칸의 포커스를 가져가지 않는다. 가져가면 목록이 먼저 닫혀 click 이 닿지 않는다
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setSelection({ query, index: i })}
                onClick={() => run(suggestion)}
              >
                <Row suggestion={suggestion} />
              </li>
            ))}
          </ul>
        )}

        {failed && focused && query.trim().length > 0 && (
          <p className="chatbar-notice">검색 인덱스를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
        )}

        <div className="chatbar-input-row">
          <SearchIcon aria-hidden="true" className="chatbar-icon" />
          <label htmlFor={INPUT_ID} className="sr-only">
            글과 프로젝트 검색, 화면 이동
          </label>
          <input
            ref={inputRef}
            id={INPUT_ID}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={LIST_ID}
            aria-autocomplete="list"
            aria-activedescendant={activeSuggestion ? rowId(activeSuggestion) : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder="글과 프로젝트를 찾거나 이동할 곳을 입력하세요"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onInputKeyDown}
          />
          <kbd className="chatbar-kbd" aria-hidden="true">
            ⌘K
          </kbd>
          <button
            type="button"
            className="chatbar-send"
            aria-label="고른 줄로 가기"
            disabled={suggestions.length === 0}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => run(suggestions[active])}
          >
            <ArrowUpIcon />
          </button>
        </div>

        {/* 비어 있어도 자리를 지킨다. 나중에 채워질 때 스크린리더가 읽으려면 미리 있어야 한다 */}
        <p role="status" aria-live="polite" className="chatbar-notice">
          {noticeText}
        </p>
      </div>
    </div>
  );
}
