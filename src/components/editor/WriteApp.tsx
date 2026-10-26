"use client";

import { useSearchParams } from "next/navigation";
import PostListView from "./PostListView";
import PostEditorView from "./PostEditorView";

/**
 * 저작 어드민 진입점. 정적 export는 런타임에 동적 라우트가 없으므로
 * `/write?slug=...` 쿼리 파라미터로 목록/편집을 가른다 - dynamic segment가 아니다.
 *
 * - 파라미터 없음: 목록
 * - `?new=1`: 새 글 편집기(빈 상태)
 * - `?slug=foo`: 기존 글 편집기
 *
 * key를 slug/new에 걸어 둬서 다른 글로 옮길 때마다 PostEditorView가 통째로
 * 새로 마운트된다 - 내부 상태(dirty, 저장 타이머 등)를 수동으로 리셋할 필요가 없다.
 */
export default function WriteApp() {
  const params = useSearchParams();
  const slug = params.get("slug");
  const isNew = params.get("new") === "1";

  if (!slug && !isNew) return <PostListView />;

  return <PostEditorView key={slug ?? "new"} slug={slug} isNew={isNew} />;
}
