"use client";

import { useEffect, useState } from "react";

export type ShellPost = {
  slug: string;
  title: string;
  category: string;
  tags: string[];
  project?: string;
  permalink: string;
  publishedAt: string;
  readingTime: number;
  status: string;
  toc: ShellToc;
};

export type ShellToc = { title: string; url: string; items?: { title: string; url: string }[] }[];

export type ShellProject = {
  slug: string;
  title: string;
  permalink: string;
  toc: ShellToc;
};

export type ShellIndex = {
  posts: ShellPost[];
  projects: ShellProject[];
};

const EMPTY: ShellIndex = { posts: [], projects: [] };

// 모듈 스코프 캐시 — 셸은 모든 페이지에서 렌더되므로 네비게이션마다 다시
// fetch하지 않는다(채팅바의 useSearchIndex 캐시와 같은 패턴).
let cache: ShellIndex | null = null;
let inflight: Promise<ShellIndex> | null = null;

function load(): Promise<ShellIndex> {
  if (cache) return Promise.resolve(cache);
  if (!inflight) {
    inflight = fetch("/shell-index.json")
      .then((res) => {
        if (!res.ok) throw new Error(`shell-index fetch failed: ${res.status}`);
        return res.json();
      })
      .then((data: ShellIndex) => {
        cache = data;
        return data;
      })
      .catch(() => EMPTY);
  }
  return inflight;
}

/**
 * 셸이 쓰는 분류/프로젝트/글 메타 데이터.
 *
 * `@/lib/content`(= draft 포함 원본 .velite 배열)를 클라이언트 컴포넌트에서
 * 직접 import하지 않는다 — isVisible로 필터링해도 번들에 원본이 박힌다
 * (shell-index.json/route.ts 주석 참고). 대신 이미 서버에서 걸러진 이
 * JSON을 fetch해서 쓴다. 로딩 전에는 null.
 */
export function useShellIndex(): ShellIndex | null {
  const [data, setData] = useState<ShellIndex | null>(cache);

  useEffect(() => {
    if (data) return;
    let cancelled = false;
    load().then((result) => {
      if (!cancelled) setData(result);
    });
    return () => {
      cancelled = true;
    };
  }, [data]);

  return data;
}
