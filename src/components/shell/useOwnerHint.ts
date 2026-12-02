"use client";

import { useSyncExternalStore } from "react";
import { hasOwnerHint } from "@/lib/ownerHint";

const subscribeNothing = () => () => {};
const getSnapshot = () => hasOwnerHint(document.cookie);
// 정적 HTML 은 누구에게나 같은 것이 나간다. 소유자 메뉴는 하이드레이션 뒤에만 나타난다
const getServerSnapshot = () => false;

/** 이 브라우저에 소유자 표시가 남아 있는가(src/lib/ownerHint.ts). API 를 부르지 않는다 */
export function useOwnerHint(): boolean {
  return useSyncExternalStore(subscribeNothing, getSnapshot, getServerSnapshot);
}
