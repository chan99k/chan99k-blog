"use client";

import { useSyncExternalStore } from "react";

/**
 * 메뉴 패널의 펴짐과 접힘(C9K-407 결정 2).
 *
 * 화면마다 기본값이 있고(글 상세와 프로젝트 소개는 펴짐), 방문자가 한 번 직접 바꾸면
 * 그 뒤로는 그 선택을 브라우저에 기억해 모든 화면에서 따른다. 탭 선택은 기억하지 않는다.
 */
const KEY = "shell-panel-open";
type Stored = "1" | "0" | null;

const listeners = new Set<() => void>();
// 저장소가 막힌 환경(일부 프라이빗 모드)에서도 이 탭 안에서는 선택이 유지되게 한다
let memory: Stored = null;

function read(): Stored {
  if (memory !== null) return memory;
  try {
    const value = localStorage.getItem(KEY);
    return value === "1" || value === "0" ? value : null;
  } catch {
    return null;
  }
}

function write(open: boolean): void {
  memory = open ? "1" : "0";
  try {
    localStorage.setItem(KEY, memory);
  } catch {
    // 저장에 실패해도 memory 가 이번 방문의 선택을 들고 있다
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePanelOpen(defaultOpen: boolean): [boolean, (open: boolean) => void] {
  // 정적 HTML 은 기억을 모른다. 화면의 기본값으로 그려지고 하이드레이션 뒤에 기억을 따른다
  const stored = useSyncExternalStore(subscribe, read, () => null);
  return [stored === null ? defaultOpen : stored === "1", write];
}
