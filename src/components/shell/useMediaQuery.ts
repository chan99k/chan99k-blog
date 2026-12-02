"use client";

import { useCallback, useSyncExternalStore } from "react";

/** CSS 미디어 쿼리가 지금 맞는가. 정적 HTML 에서는 serverValue 로 그린다 */
export function useMediaQuery(query: string, serverValue: boolean): boolean {
  const subscribe = useCallback(
    (listener: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}
