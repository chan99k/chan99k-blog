/** 순환 선택의 위치. OpenDrill만 전진시킨다 */
export interface DrillCursor {
  lastSlug: string | null;
}

/**
 * 오름차순 발행 목록에서 lastSlug 다음 글을 고른다. 끝이면 처음으로 돈다.
 * lastSlug가 없거나 목록에서 사라졌으면 처음부터. 빈 목록은 null -
 * 도메인은 던지지 않고, OpenDrill이 CORPUS_READ_ERROR로 바꾼다.
 */
export function nextSlug(published: string[], cursor: DrillCursor): string | null {
  if (published.length === 0) return null;
  const i = cursor.lastSlug === null ? -1 : published.indexOf(cursor.lastSlug);
  return published[(i + 1) % published.length];
}
