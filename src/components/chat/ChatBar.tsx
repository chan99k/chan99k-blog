"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { activate, buildSuggestions, hitRow, type Suggestion } from "@/lib/chatbar";
import { choosePresets, scopeForPath, type PresetScope } from "@/lib/faq";
import { getRouteInfo } from "@/lib/routeInfo";
import { ArrowUpIcon, SearchIcon } from "@/components/shell/icons";
import { useOwnerHint } from "@/components/shell/useOwnerHint";
import {
  isChatBarHidden,
  onChatBarFocusRequest,
  requestChatBarFocus,
  setChatBarHidden,
  useChatBarHidden,
} from "./chatBarStore";
import { chatSources } from "./ChatAnswerView";
import ConsentPanel from "./ConsentPanel";
import ConversationDialog from "./ConversationDialog";
import ParagraphFocus from "./ParagraphFocus";
import SelectionWatcher from "./SelectionWatcher";
import { clearAttachment, readSelection, useSelection } from "./selectionStore";
import { activeAttachment, selectionPayload } from "@/lib/selection";
import SourcePanel from "./SourcePanel";
import {
  askPreset,
  closeSource,
  readConversation,
  setExpanded,
  useConversation,
} from "./conversationStore";
import { useFaq } from "./useFaq";
import { inviteChat, useInviteChat } from "./useInviteChat";
import { useSearchIndex } from "./useSearchIndex";
import { installChatEscape } from "@/components/shell/escapeLayer";

const INPUT_ID = "chatbar-input";
const LIST_ID = "chatbar-suggestions";
const rowId = (suggestion: Suggestion) => `chatbar-row-${suggestion.id}`;

/** 지금 보낼 첨부. 채팅을 쓸 수 없는 상태면 붙어 있어도 보내지 않는다 */
function currentAttachment() {
  return activeAttachment(inviteChat().getState().canAttach, readSelection().attachment);
}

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
  if (suggestion.kind === "preset") {
    return (
      <>
        <span className="chatbar-row-label">미리 쓴 답</span>
        <span className="chatbar-row-text">{suggestion.text}</span>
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
 * - 질문 줄을 고르면 초대 채팅으로 넘긴다(조각 5, lib/inviteChat.ts). 익명 방문자는 초대 링크가 필요하다는 안내만
 *   받는다. 초대받은 사람은 첫 질문 전에 동의 판을 보고, 동의한 뒤에 답이 대화창으로 흘러온다
 * - 남은 질문 수와 막힘(꺼짐, 회수, 만료, 질문 소진, 예산 소진)은 입력 칸 아래 한 줄로 알린다
 * - 포커스가 있으면 칩 줄이 보인다. 칩이나 글자가 겹치는 줄을 고르면 빌드가 만든 JSON 의 미리 쓴 답이
 *   대화창에 뜬다(턴을 쓰지 않는다, C9K-401). 대화창은 닫지 않고 접는다(C9K-407)
 * - Esc 는 출처 패널 닫기, 대화창 접기, 입력 칸 포커스 해제 순서로 한 단계씩 처리한다(C9K-407 결정 9)
 * - 글이나 프로젝트 소개에서 본문을 긁으면 그 부분이 입력 칸 위에 첨부된다(조각 6, SelectionWatcher). 다음 질문이 그 부분과
 *   함께 간다. 서버에는 문단 id 와 위치만 간다. 지우기 단추(Tab 으로 닿는다)나 빈 입력 칸의 Backspace 로 지운다.
 *   채팅을 실제로 쓸 수 있는 방문자(상태가 켜짐이고 초대가 유효)에게만 켠다. 그 밖에는 긁어도 아무 일도 없다(chat.canAttach)
 *
 * 입력 칸은 숨길 때도 지우지 않는다(hidden 속성). 한글을 조합하는 도중에 입력 칸이 다시
 * 만들어지면 자모가 풀리기 때문에, 입력 칸은 한 번만 만들고 주변만 다시 그린다.
 */
export default function ChatBar() {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const hidden = useChatBarHidden();
  const owner = useOwnerHint();
  const conversation = useConversation();
  const chat = useInviteChat();
  const picked = useSelection();
  // 첨부는 채팅을 쓸 수 있을 때만 있다. 모르는 동안과 막힘(익명, 꺼짐, 회수, 만료)에는 없는 것과 같다
  const attachment = activeAttachment(chat.canAttach, picked.attachment);

  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  // 입력 칸에 한 번이라도 들어왔는가. 그때 검색 인덱스를 받는다
  const [engaged, setEngaged] = useState(false);
  // 고른 줄과 안내는 그것이 생긴 입력과 묶어 둔다. 입력이 바뀌면 저절로 첫 줄, 안내 없음으로 돌아간다
  const [selection, setSelection] = useState({ query: "", index: 0 });
  const [notice, setNotice] = useState<{ query: string; message: string } | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  const focusWhenShown = useRef(false);
  // 포커스가 채팅바 안(입력 칸, 제안, 칩, 대화창)에 있을 때 숨기면 그 요소가 사라져 포커스가 body 로 떨어진다.
  // 그때만 숨긴 뒤 남는 알약으로 옮긴다. 본문을 읽다 누른 ⌘K 는 포커스를 건드리지 않는다
  const focusPillWhenHidden = useRef(false);

  const { index, failed } = useSearchIndex(engaged);
  // 이어 볼 대화가 있으면 포커스 전에도 미리 쓴 답이 필요하다(새로 고친 뒤 "대화 이어 보기")
  const faq = useFaq(engaged || conversation.messages.length > 0);
  const faqMap = useMemo(() => new Map((faq?.faqs ?? []).map((entry) => [entry.id, entry])), [faq]);
  // 화면은 지금 `/faq.json` 에 있는 FAQ 의 턴만 그리고 센다. 사라진 FAQ 만 남은 대화는 없는 것과 같다.
  // 초대 채팅의 턴은 이 탭의 메모리에만 있어 그대로 그린다
  const shownMessages = useMemo(
    () => conversation.messages.filter((m) => m.kind === "chat" || faqMap.has(m.faqId)),
    [conversation.messages, faqMap],
  );
  const asked = useMemo(
    () => new Set(shownMessages.flatMap((m) => (m.kind === "faq" ? [m.faqId] : []))),
    [shownMessages],
  );
  const lastFaq = [...shownMessages].reverse().find((m) => m.kind === "faq");

  // 칩의 범위: 대화창이 펴져 있으면 직전 답의 범위, 아니면 지금 보는 화면(C9K-401 결정 3, 12)
  const lastEntry = conversation.expanded && lastFaq?.kind === "faq" ? faqMap.get(lastFaq.faqId) : undefined;
  const scope: PresetScope = lastEntry
    ? lastEntry.scope === "project" && lastEntry.project
      ? { kind: "project", slug: lastEntry.project }
      : { kind: "all" }
    : scopeForPath(getRouteInfo(pathname), faq?.postProjects ?? {});
  const chips = choosePresets(faq?.faqs ?? [], scope, asked);

  const suggestions = useMemo(
    () =>
      buildSuggestions({ query, index: index ?? [], owner, presets: faq?.faqs, preferQuestion: attachment !== null }),
    [query, index, owner, faq, attachment],
  );
  const active =
    selection.query === query ? Math.min(selection.index, Math.max(suggestions.length - 1, 0)) : 0;
  const open = focused && suggestions.length > 0;
  const activeSuggestion = open ? suggestions[active] : undefined;
  const noticeText = (notice && notice.query === query ? notice.message : "") || chat.notice || (chat.canAttach ? picked.notice : "");
  const dialogVisible = conversation.expanded && !hidden && shownMessages.length > 0;
  const showChips = focused && query.trim().length === 0 && chips.length > 0;
  const openMessage = conversation.source
    ? conversation.messages.find((m) => m.key === conversation.source?.messageKey)
    : undefined;
  const openSources = !openMessage
    ? undefined
    : openMessage.kind === "chat"
      ? chatSources(openMessage.answer)
      : faqMap.get(openMessage.faqId)?.sources;
  const placeholder = attachment
    ? "고른 부분에 대해 물어보세요"
    : dialogVisible
    ? "이어서 물어보세요"
    : chips.length > 0
      ? "눌러서 질문을 골라 보세요"
      : "글과 프로젝트를 찾거나 이동할 곳을 입력하세요";

  // 숨겨진 동안에는 입력 칸이 display:none 이라 포커스를 받지 못한다. 보이게 된 다음에 준다
  useEffect(() => {
    if (!hidden && focusWhenShown.current) {
      focusWhenShown.current = false;
      inputRef.current?.focus();
    }
  }, [hidden]);

  useEffect(() => {
    if (hidden && focusPillWhenHidden.current) {
      focusPillWhenHidden.current = false;
      pillRef.current?.focus();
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
        else {
          // 숨기면 대화창과 패널도 함께 내린다. 보이지 않는 입력 칸 위에 대화창만 남지 않게 한다
          focusPillWhenHidden.current = wrapRef.current?.contains(document.activeElement) ?? false;
          setExpanded(false);
          closeSource(false);
          setChatBarHidden(true);
        }
        return;
      }
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !isTypingTarget(e.target)) {
        e.preventDefault();
        requestChatBarFocus();
      }
    };
    // Esc 는 위에 뜬 겹부터 한 겹씩 닫는다(C9K-454). 순서의 근거는 shell/escapeLayer.ts
    const removeEscape = installChatEscape(window, {
      conversation: readConversation,
      closeSource: () => closeSource(true),
      collapse: () => {
        setExpanded(false);
        inputRef.current?.focus();
      },
      inputFocused: () => !!inputRef.current && document.activeElement === inputRef.current,
      blur: () => inputRef.current?.blur(),
    });
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      removeEscape();
    };
  }, []);

  // 다른 화면으로 가면 대화창은 접고 패널은 닫는다. 대화는 그대로 남는다(C9K-407 결정 5)
  useEffect(() => {
    setExpanded(false);
    closeSource(false);
  }, [pathname]);

  // 대화창이 펴져 있는 동안 뒤 본문은 Tab 과 스크롤을 막는다. 레일, 왼쪽 패널, 출처 패널은 본문 밖이라 쓸 수 있다
  useEffect(() => {
    if (!dialogVisible) return;
    const blocked = Array.from(document.querySelector(".shell-main")?.children ?? []).filter(
      (el) => !el.classList.contains("chatbar-wrap"),
    );
    blocked.forEach((el) => el.setAttribute("inert", ""));
    const root = document.documentElement;
    // overflow:hidden 으로 스크롤바가 사라지면 그 너비만큼 본문이 밀린다. 지금 실제로 차지하는 너비만
    // padding-right 로 메운다(스크롤이 없는 짧은 화면은 0 이라 아무것도 하지 않는다)
    const scrollbar = window.innerWidth - root.clientWidth;
    const previousPadding = root.style.paddingRight;
    if (scrollbar > 0) root.style.paddingRight = `${scrollbar}px`;
    root.setAttribute("data-chat-open", "");
    return () => {
      blocked.forEach((el) => el.removeAttribute("inert"));
      root.removeAttribute("data-chat-open");
      root.style.paddingRight = previousPadding;
    };
  }, [dialogVisible]);

  const ask = useCallback((faqId: string) => {
    askPreset(faqId);
    setQuery("");
    inputRef.current?.focus();
  }, []);

  // 초대 채팅으로 넘긴다. 입력은 바로 비운다. 보내지 못했으면(익명, 막힘, 처리 중, 5초 간격) 그동안 새로 친 것이 없을 때만
  // 되돌려 놓는다
  const submitQuestion = useCallback((question: string) => {
    setQuery("");
    inputRef.current?.focus();
    // 첨부는 보내는 순간의 것을 쓴다. 서버에는 위치만 가고 미리보기는 대화창의 질문 위에만 보인다
    const attachment = currentAttachment();
    void inviteChat()
      .submit(question, attachment ? { payload: selectionPayload(attachment), preview: attachment.preview } : undefined)
      .then((result) => {
        // 답을 받았거나 서버가 거절했으면(위치가 어긋남 등) 첨부를 내린다. 막혀서 되돌린 질문은 첨부도 그대로 둔다
        if (attachment && (result === "asked" || result === "failed") && readSelection().attachment === attachment) {
          clearAttachment();
        }
        // 처리 중이나 5초 간격에 막힌 질문(retry)도 되돌린다. 실패한 턴은 대화창에 남고 쓴 문장은 사라지지 않는다
        if (result === "blocked" || result === "busy" || result === "retry") {
          setQuery((current) => (current === "" ? question : current));
        }
      });
  }, []);

  // 화면이 사라지면 오가는 답을 끊는다(워커가 턴을 환불한다)
  useEffect(() => () => inviteChat().dispose(), []);

  const run = useCallback(
    (suggestion: Suggestion | undefined) => {
      if (!suggestion) return;
      const result = activate(suggestion);
      if (result.type === "answer") {
        ask(result.faqId);
        return;
      }
      if (result.type === "ask") {
        submitQuestion(result.question);
        return;
      }
      if (result.type === "notice") {
        setNotice({ query, message: result.message });
        return;
      }
      setQuery("");
      inputRef.current?.blur();
      router.push(result.url);
    },
    [query, router, ask, submitQuestion],
  );

  const onInputKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    // 빈 입력 칸의 Backspace 는 첨부를 지운다(키보드로 지우는 두 번째 길. 첫째는 지우기 단추)
    if (e.key === "Backspace" && query === "" && attachment && !e.nativeEvent.isComposing) {
      e.preventDefault();
      clearAttachment();
      return;
    }
    // Esc 는 창 전체의 keydown 이 한 곳에서 단계별로 처리한다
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
    <div ref={wrapRef} className="chatbar-wrap">
      <ParagraphFocus />
      <SelectionWatcher enabled={chat.canAttach} />
      <ConversationDialog
        messages={shownMessages}
        faqs={faqMap}
        visible={dialogVisible}
        onCollapse={() => setExpanded(false)}
        onSuggest={ask}
      />
      <SourcePanel sources={openSources} open={conversation.source} />

      {chat.consent.open && !hidden && (
        <ConsentPanel
          consent={chat.consent}
          onConfirm={(items) => {
            inputRef.current?.focus();
            // 판이 열린 동안 첨부를 지웠을 수 있다. 판을 열 때가 아니라 확인하는 지금의 첨부를 보낸다
            const attachment = currentAttachment();
            void inviteChat()
              .confirmConsent(
                items,
                attachment ? { payload: selectionPayload(attachment), preview: attachment.preview } : undefined,
              )
              .then((result) => {
                if (attachment && (result === "asked" || result === "failed") && readSelection().attachment === attachment) {
                  clearAttachment();
                }
              });
          }}
          onCancel={() => {
            inviteChat().cancelConsent();
            inputRef.current?.focus();
          }}
        />
      )}

      {!hidden && !dialogVisible && shownMessages.length > 0 && (
        <button
          type="button"
          className="chat-resume"
          // 눌러도 입력 칸의 포커스를 가져가지 않는다. 제안 목록이 열려 있으면 포커스를 잃는 순간 목록이
          // 닫히며 버튼이 밀려 click 이 사라진다(chatbar-row 와 같은 이유)
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setExpanded(true);
            // 펴면 포커스는 입력 칸이다(C9K-407 결정 9). 누른 버튼은 사라지므로 두면 포커스가 body 로 떨어진다
            inputRef.current?.focus();
          }}
        >
          대화 이어 보기
        </button>
      )}

      {hidden && (
        <button
          ref={pillRef}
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

        {showChips && (
          <div className="chat-presets" role="group" aria-label="추천 질문">
            {chips.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className="chat-preset"
                // 눌러도 입력 칸의 포커스를 가져가지 않는다
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => ask(entry.id)}
              >
                {entry.question}
              </button>
            ))}
          </div>
        )}

        {attachment && (
          <div className="chat-attach" role="group" aria-label="첨부한 부분">
            <span className="chat-attach-label">고른 부분</span>
            <span className="chat-attach-text">{attachment.preview}</span>
            {attachment.paragraphs.length > 1 && (
              <span className="chat-attach-count">{attachment.paragraphs.length}문단</span>
            )}
            <button
              type="button"
              className="chat-attach-remove"
              aria-label="첨부 지우기"
              title="첨부 지우기"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                clearAttachment();
                inputRef.current?.focus();
              }}
            >
              ×
            </button>
          </div>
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
            placeholder={placeholder}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              inviteChat().clearNotice();
            }}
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
        {chat.turnsRemaining !== null && (
          <p className="chatbar-quota">
            {chat.busy ? "답을 기다리는 중입니다. " : ""}남은 질문 {chat.turnsRemaining}개
          </p>
        )}
      </div>
    </div>
  );
}
