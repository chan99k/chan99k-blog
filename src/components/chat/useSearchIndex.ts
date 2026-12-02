"use client";

import { useEffect, useState } from "react";
import type { SearchDoc } from "@/lib/search";

// 모듈 스코프 캐시. 채팅바는 모든 화면에 떠 있으므로 화면을 옮길 때마다 다시 받지 않는다
let cache: SearchDoc[] | null = null;
let inflight: Promise<SearchDoc[]> | null = null;

function load(): Promise<SearchDoc[]> {
  if (cache) return Promise.resolve(cache);
  if (!inflight) {
    inflight = fetch("/search-index.json")
      .then((res) => {
        if (!res.ok) throw new Error(`search-index fetch failed: ${res.status}`);
        return res.json();
      })
      .then((data: SearchDoc[]) => {
        cache = data;
        return data;
      })
      .catch((error) => {
        // 실패한 약속을 붙들고 있으면 다시 시도할 수 없다
        inflight = null;
        throw error;
      });
  }
  return inflight;
}

/**
 * 검색 인덱스. 빌드 때 발행된 것만 걸러 만든 정적 JSON 이다(search-index.json/route.ts).
 * 방문자가 입력 칸에 처음 들어올 때(enabled) 받는다. 읽기만 하는 방문자는 받지 않는다.
 */
export function useSearchIndex(enabled: boolean): { index: SearchDoc[] | null; failed: boolean } {
  const [index, setIndex] = useState<SearchDoc[] | null>(cache);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled || index) return;
    let cancelled = false;
    load().then(
      (data) => {
        if (!cancelled) setIndex(data);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, index]);

  return { index, failed };
}
