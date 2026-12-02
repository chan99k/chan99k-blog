/**
 * 첫 화면에 무엇을 올릴지 고르는 순수 함수. 화면(page.tsx)은 고른 결과만 그린다.
 *
 * 프로젝트마다 사람이 정하는 순서 값과 "랜딩에 보일지" 값을 두기로 했지만(C9K-419 결정 3),
 * 그 값은 스키마를 바꾸는 일이라 랜딩의 틀을 만드는 조각에서 넣는다. 그때까지는 이미 있는
 * `featured` 로 고른다.
 */

/** 첫 화면의 글 하이라이트 개수 상한 */
export const HIGHLIGHT_POST_LIMIT = 6;

type Featurable = { featured?: boolean };

/** featured 가 앞에 오고, 그 안에서는 받은 순서(최신순)를 지킨다 */
export function featuredFirst<T extends Featurable>(items: readonly T[]): T[] {
  return [...items.filter((item) => item.featured), ...items.filter((item) => !item.featured)];
}

/**
 * 글 하이라이트. featured 글이 있으면 그것만, 없으면 최신 글로 채운다.
 * 발행된 글이 없으면 빈 배열이고, 화면은 구획을 그리지 않는다.
 */
export function highlightPosts<T extends Featurable>(posts: readonly T[], limit = HIGHLIGHT_POST_LIMIT): T[] {
  const featured = posts.filter((post) => post.featured);
  return (featured.length > 0 ? featured : [...posts]).slice(0, limit);
}
