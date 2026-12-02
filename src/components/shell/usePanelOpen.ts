"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * 메뉴 패널의 펴짐과 접힘(C9K-407 결정 2).
 *
 * 화면마다 기본값이 있고(글 상세와 프로젝트 소개는 펴짐), 방문자가 한 번 직접 바꾸면
 * 그 뒤로는 그 선택을 브라우저에 기억해 모든 화면에서 따른다. 탭 선택은 기억하지 않는다.
 *
 * 정적 HTML 은 기억을 모르고 화면의 기본값으로 나간다. 그대로 두면 기억과 기본값이 다른
 * 방문자는 화면을 열 때마다 패널이 나타났다 사라지며 본문이 튄다. 그래서 layout.tsx 의 인라인
 * 스크립트가 첫 페인트 전에 `<html data-panel>` 에 기억을 심고, globals.css 가 그 값으로
 * 하이드레이션 전의 모습을 맞춘다. 하이드레이션 뒤에는 React 가 같은 결과를 그린다.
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

/** CSS 가 읽는 `<html data-panel>` 을 지금의 기억과 맞춘다. 기억이 없으면 속성도 없앤다 */
function syncAttribute(stored: Stored): void {
  const root = document.documentElement;
  if (stored === null) root.removeAttribute("data-panel");
  else root.setAttribute("data-panel", stored);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // 다른 탭에서 여닫으면 이 탭도 따라간다. storage 이벤트는 바꾼 탭이 아닌 탭에만 온다
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && e.key !== KEY) return;
    memory = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function usePanelOpen(defaultOpen: boolean): [boolean, (open: boolean) => void] {
  // 정적 HTML 은 기억을 모른다. 화면의 기본값으로 그려지고 하이드레이션 뒤에 기억을 따른다
  const stored = useSyncExternalStore(subscribe, read, () => null);
  // 속성은 로드할 때 인라인 스크립트가 한 번 심는다. 그 뒤로 기억이 바뀌면(이 탭에서 여닫음,
  // 다른 탭에서 여닫음) 속성이 낡아, 하이드레이션 전용 CSS 규칙이 React 의 상태와 다른 것을
  // 그린다. 읽은 값이 바뀔 때마다 속성을 그 값으로 맞춘다
  // stored 가 아니라 지금의 기억(read)으로 맞춘다. 하이드레이션 렌더의 stored 는 서버 스냅숏(null)
  // 이라, 그 값으로 맞추면 인라인 스크립트가 심은 속성을 한 번 지웠다가 다시 심게 된다
  useEffect(() => syncAttribute(read()), [stored]);
  return [stored === null ? defaultOpen : stored === "1", write];
}
