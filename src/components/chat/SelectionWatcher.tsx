"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { getRouteInfo } from "@/lib/routeInfo";
import {
  TOO_MANY_NOTICE,
  buildAttachment,
  docForRoute,
  handleSelection,
  type AttachResult,
  type SelectionRangeInput,
} from "@/lib/selection";
import { clearAttachment, setAttachment, setSelectionNotice } from "./selectionStore";
import { inviteChat } from "./useInviteChat";

/**
 * 빌드가 문단 id 를 붙인 본문 문단(p 와 li 만, src/lib/paragraphs.ts). 제목 id 가 `p-` 로 시작해도 잡지 않는다.
 * 채팅바 안(대화창, 출처 패널)의 글은 고르지 않는다
 */
const PARAGRAPH_SELECTOR = 'article p[id^="p-"], article li[id^="p-"]';

/** selectionchange 가 멈춘 뒤 읽기까지 기다리는 시간(ms). 핸들을 끄는 동안 매번 읽지 않게 모은다 */
const SETTLE_MS = 300;

/** 목록 항목 문단의 글자에서 빼는 중첩 목록. 빌드(src/lib/paragraphs.ts)가 같은 것을 뺀다 */
function skipped(node: Node, paragraph: Element): boolean {
  for (let el = node.parentElement; el && el !== paragraph; el = el.parentElement) {
    if (paragraph.tagName === "LI" && (el.tagName === "UL" || el.tagName === "OL")) return true;
  }
  return false;
}

/** 문단 처음부터 경계(node, offset)까지의 화면 글자. 경계가 없으면 문단 전체 */
function textUntil(paragraph: Element, boundary?: { node: Node; offset: number }): string {
  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
  const point = boundary ? document.createRange() : null;
  if (point && boundary) point.setStart(boundary.node, boundary.offset);
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (boundary && node === boundary.node) {
      if (!skipped(node, paragraph)) text += (node.nodeValue ?? "").slice(0, boundary.offset);
      break;
    }
    // 경계 뒤의 글자는 세지 않는다
    if (point && point.comparePoint(node, 0) > 0) break;
    if (!skipped(node, paragraph)) text += node.nodeValue ?? "";
  }
  return text;
}

function rangesOf(range: Range): SelectionRangeInput[] {
  const paragraphs = Array.from(document.querySelectorAll(PARAGRAPH_SELECTOR)).filter(
    (el) => !el.closest(".chatbar-wrap") && range.intersectsNode(el),
  );
  return paragraphs.map((el) => {
    const full = textUntil(el);
    const startInside = el.contains(range.startContainer);
    const endInside = el.contains(range.endContainer);
    return {
      id: el.id,
      full,
      beforeStart: startInside ? textUntil(el, { node: range.startContainer, offset: range.startOffset }) : "",
      beforeEnd: endInside ? textUntil(el, { node: range.endContainer, offset: range.endOffset }) : full,
    };
  });
}

/**
 * 본문에서 글을 긁으면 채팅바에 그 부분을 첨부한다(조각 6, C9K-433). 글과 프로젝트 소개 화면에서만 돈다.
 * 채팅을 쓸 수 있는 방문자(inviteChat 의 canAttach)에게만 첨부한다. 페이지를 열 때는 아무것도 묻지 않고, 본문 문단을
 * 처음 긁은 순간에만 상태를 한 번 읽는다(handleSelection, 모델 호출 없음). 알기 전에는 꺼진 쪽이다(2026-12-04 소유자 결정).
 * enabled 가 꺼지면(막힘을 알게 됨) 붙어 있던 첨부를 내린다.
 *
 * 마우스를 떼거나 키(Shift+화살표, Ctrl/Cmd+A)를 뗀 뒤 선택을 읽는다. 그 밖의 선택 변화(모바일의 선택 핸들 조정, 키를
 * 떼는 신호가 오지 않는 macOS 의 Cmd+A)는 selectionchange 를 잠시 모아 읽는다. 마우스나 손가락을 누르고 있는 동안은
 * 끌기 중이라 읽지 않고 뗄 때 읽는다(C9K-472). 선택이 풀리는 것(입력 칸을 누르는 것)으로는 첨부를 지우지 않는다.
 * 첨부는 채팅바의 지우기 단추, 빈 입력 칸의 Backspace, 질문 보내기, 다른 화면으로 가기로만 사라진다.
 * 그림과 코드 블록은 문단 id 가 없어 고를 수 없다(범위 밖). 폰은 깨지지 않는 정도만 본다.
 */
export default function SelectionWatcher({ enabled }: { enabled: boolean }) {
  const pathname = usePathname() ?? "/";
  const doc = docForRoute(getRouteInfo(pathname));

  // 쓸 수 없게 되면 붙어 있던 첨부를 내린다
  useEffect(() => {
    if (!enabled) clearAttachment();
  }, [enabled]);

  useEffect(() => {
    clearAttachment();
    if (!doc) return;
    const current = (): AttachResult | null => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
      const ranges = rangesOf(selection.getRangeAt(0));
      return ranges.length === 0 ? null : buildAttachment(doc, ranges);
    };
    // 이 화면의 효과가 살아 있는가. 상태를 읽는 동안 화면이 바뀌면 옛 doc 으로 첨부하지 않는다(C9K-472)
    let alive = true;
    const read = () =>
      void handleSelection({
        alive: () => alive,
        read: current,
        canAttach: () => inviteChat().getState().canAttach,
        probe: () => inviteChat().probe(),
        attach: setAttachment,
        tooMany: () => setSelectionNotice(TOO_MANY_NOTICE),
      });
    // 선택이 바뀐 뒤에 읽도록 한 틀 미룬다. 화면이 바뀌거나 꺼지면 남은 예약을 지운다
    const timers = new Set<number>();
    const later = () => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        read();
      }, 0);
      timers.add(id);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const selectAll = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a";
      if (e.shiftKey || e.key === "Shift" || selectAll) later();
    };
    // 누르고 있는 동안(끌어서 고르는 중)의 selectionchange 는 읽지 않는다. 뗄 때 mouseup, touchend 가 읽는다
    let pressed = false;
    let settle: number | undefined;
    const cancelSettle = () => {
      if (settle !== undefined) window.clearTimeout(settle);
      settle = undefined;
    };
    const press = () => {
      pressed = true;
      cancelSettle();
    };
    const release = () => {
      pressed = false;
      later();
    };
    const onSelectionChange = () => {
      if (pressed) return;
      cancelSettle();
      settle = window.setTimeout(() => {
        settle = undefined;
        read();
      }, SETTLE_MS);
    };
    document.addEventListener("mousedown", press);
    document.addEventListener("touchstart", press);
    document.addEventListener("mouseup", release);
    document.addEventListener("touchend", release);
    document.addEventListener("touchcancel", release);
    document.addEventListener("keyup", onKeyUp);
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      alive = false;
      document.removeEventListener("mousedown", press);
      document.removeEventListener("touchstart", press);
      document.removeEventListener("mouseup", release);
      document.removeEventListener("touchend", release);
      document.removeEventListener("touchcancel", release);
      document.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("selectionchange", onSelectionChange);
      timers.forEach((id) => window.clearTimeout(id));
      cancelSettle();
    };
  }, [doc]);

  return null;
}
