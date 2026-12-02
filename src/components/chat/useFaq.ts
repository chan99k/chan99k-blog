"use client";

import { useEffect, useState } from "react";
import { parseFaqPayload, type FaqPayload } from "@/lib/faq";

// 모듈 스코프 캐시. 채팅바는 모든 화면에 떠 있으므로 화면을 옮길 때마다 다시 받지 않는다
let cache: FaqPayload | null = null;
let inflight: Promise<FaqPayload> | null = null;

function load(): Promise<FaqPayload> {
  if (cache) return Promise.resolve(cache);
  if (!inflight) {
    inflight = fetch("/faq.json")
      .then((res) => {
        if (!res.ok) throw new Error(`faq fetch failed: ${res.status}`);
        return res.json();
      })
      .then((data: unknown) => {
        // 판이나 모양이 맞지 않으면 칩 없음으로 둔다(가로챈 응답, 배포 사이의 모양 변경)
        const parsed = parseFaqPayload(data);
        if (!parsed) throw new Error("faq payload has an unknown shape");
        cache = parsed;
        return parsed;
      })
      .catch((error) => {
        inflight = null;
        throw error;
      });
  }
  return inflight;
}

/**
 * 미리 쓴 답과 칩. 빌드 때 발행된 FAQ 만 담아 만든 정적 JSON 이다(app/faq.json/route.ts).
 * 입력 칸에 처음 들어올 때(enabled) 받는다. 읽기만 하는 방문자는 받지 않는다.
 * 모델도 `/api/*` 도 거치지 않는다.
 */
export function useFaq(enabled: boolean): FaqPayload | null {
  const [payload, setPayload] = useState<FaqPayload | null>(cache);

  useEffect(() => {
    if (!enabled || payload) return;
    let cancelled = false;
    load().then(
      (data) => {
        if (!cancelled) setPayload(data);
      },
      () => {
        // 받지 못하면 칩이 없는 채로 둔다. 검색과 이동은 그대로 쓸 수 있다
      },
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, payload]);

  return payload;
}
