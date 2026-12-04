"use client";

import { useSyncExternalStore } from "react";
import type { Attachment } from "@/lib/selection";

/**
 * 채팅바에 붙은 선택 첨부(조각 6, C9K-433). 본문에서 글을 긁는 쪽(SelectionWatcher)과 채팅바가 함께 쓴다.
 * 한 번에 하나만 붙는다. 새로 긁으면 바뀐다. 이 탭의 메모리에만 있고 어디에도 저장하지 않는다.
 */
interface SelectionState {
  attachment: Attachment | null;
  /** 첨부하지 못한 까닭(세 문단 초과). 채팅바 아래 한 줄로 알린다 */
  notice: string;
}

const EMPTY: SelectionState = { attachment: null, notice: "" };
let state: SelectionState = EMPTY;
const listeners = new Set<() => void>();

function emit(next: SelectionState) {
  state = next;
  listeners.forEach((l) => l());
}

export function setAttachment(attachment: Attachment): void {
  emit({ attachment, notice: "" });
}

export function setSelectionNotice(notice: string): void {
  if (state.notice !== notice) emit({ ...state, notice });
}

export function clearAttachment(): void {
  if (state.attachment || state.notice) emit(EMPTY);
}

export function readSelection(): SelectionState {
  return state;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function useSelection(): SelectionState {
  return useSyncExternalStore(subscribe, readSelection, () => EMPTY);
}
