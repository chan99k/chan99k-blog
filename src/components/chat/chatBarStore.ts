"use client";

import { useSyncExternalStore } from "react";

/**
 * 채팅바가 숨겨져 있는지와 "입력 칸으로 가라"는 요청을 셸 조각들이 함께 쓴다.
 *
 * 채팅바는 본문 아래에 있고 레일과 폰 상단바는 그 바깥에 있다. 레일의 검색 아이콘은 채팅바가
 * 숨겨졌을 때 점을 붙여야 하고(C9K-407 결정 3), 누르면 채팅바를 꺼내 입력 칸으로 가야 한다.
 * props 로 엮으면 셸 전체가 이 상태를 들고 다녀야 해서 모듈에 둔다(useTheme 과 같은 방식).
 * 숨김은 이 탭에서만 유지한다. 새로 열면 다시 보인다.
 */
let hidden = false;
const listeners = new Set<() => void>();
const focusHandlers = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isChatBarHidden(): boolean {
  return hidden;
}

export function setChatBarHidden(next: boolean): void {
  if (hidden === next) return;
  hidden = next;
  listeners.forEach((listener) => listener());
}

export function useChatBarHidden(): boolean {
  // 정적 HTML 에는 채팅바가 보이는 채로 실린다
  return useSyncExternalStore(subscribe, isChatBarHidden, () => false);
}

/** 채팅바를 꺼내고 입력 칸에 포커스를 준다. 레일의 검색 아이콘, 폰 상단바, `/` 키가 부른다 */
export function requestChatBarFocus(): void {
  setChatBarHidden(false);
  focusHandlers.forEach((handler) => handler());
}

export function onChatBarFocusRequest(handler: () => void): () => void {
  focusHandlers.add(handler);
  return () => {
    focusHandlers.delete(handler);
  };
}
