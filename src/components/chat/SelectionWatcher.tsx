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
 * 마우스를 떼거나 키(Shift+화살표)를 뗀 뒤 선택을 읽는다. 선택이 풀리는 것(입력 칸을 누르는 것)으로는 첨부를 지우지 않는다.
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
    const read = () =>
      void handleSelection({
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
      if (e.shiftKey || e.key === "Shift") later();
    };
    document.addEventListener("mouseup", later);
    document.addEventListener("touchend", later);
    document.addEventListener("keyup", onKeyUp);
    return () => {
      document.removeEventListener("mouseup", later);
      document.removeEventListener("touchend", later);
      document.removeEventListener("keyup", onKeyUp);
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [doc]);

  return null;
}
