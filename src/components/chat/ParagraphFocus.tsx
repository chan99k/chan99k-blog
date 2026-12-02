"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

const FLASH_CLASS = "para-flash";
const FLASH_MS = 2400;

const REQUEST_EVENT = "paragraph-focus-request";

// "글에서 보기"가 정한 목적지. Next 의 같은 페이지 해시 이동은 pushState 라 hashchange 가 오지 않아서
// 링크를 누른 쪽이 직접 알려 준다. 문단을 찾아 포커스를 주면 비운다
let pendingId: string | null = null;
let pendingUntil = 0;
// 느린 화면 이동도 기다리되, 끝내 못 찾은 요청이 나중의 해시 방문을 가로채지 않게 기한을 둔다
const PENDING_MS = 5000;

/** 출처 패널의 "글에서 보기"가 부른다. 다른 화면으로 가는 중이어도 도착한 뒤에 찾는다 */
export function requestParagraphFocus(id: string): void {
  pendingId = id;
  pendingUntil = Date.now() + PENDING_MS;
  window.dispatchEvent(new Event(REQUEST_EVENT));
}

/** 문단 id 만 받는다. 제목 id 같은 다른 해시는 브라우저가 알아서 한다 */
function targetId(): string | null {
  if (pendingId && Date.now() < pendingUntil) return pendingId;
  let hash = window.location.hash.slice(1);
  try {
    hash = decodeURIComponent(hash);
  } catch {
    // 깨진 해시는 그대로 둔다
  }
  return hash.startsWith("p-") ? hash : null;
}

/**
 * 원문 페이지에서 `#p-...` 로 들어오면 그 문단으로 포커스를 옮기고 잠깐 강조한다(C9K-406 결정 6, 9).
 * 위치는 text fragment 가 아니라 빌드 때 HTML 에 넣은 문단 id 로 찾는다. 화면을 옮긴 직후에는
 * 본문이 아직 그려지지 않았을 수 있어 짧게 다시 찾는다. 채팅바가 있는 화면에서만 실린다.
 */
export default function ParagraphFocus() {
  const pathname = usePathname();

  useEffect(() => {
    let frame = 0;
    let timer = 0;
    let attempts = 0;
    let target: HTMLElement | null = null;

    const find = () => {
      const id = targetId();
      if (!id) return;
      const el = document.getElementById(id);
      if (!el) {
        attempts += 1;
        if (attempts < 300) frame = requestAnimationFrame(find);
        return;
      }
      target = el;
      pendingId = null;
      el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: "center" });
      el.classList.add(FLASH_CLASS);
      timer = window.setTimeout(() => el.classList.remove(FLASH_CLASS), FLASH_MS);
    };

    const start = () => {
      cancelAnimationFrame(frame);
      attempts = 0;
      find();
    };
    start();
    window.addEventListener("hashchange", start);
    window.addEventListener(REQUEST_EVENT, start);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.removeEventListener("hashchange", start);
      window.removeEventListener(REQUEST_EVENT, start);
      target?.classList.remove(FLASH_CLASS);
    };
  }, [pathname]);

  return null;
}
