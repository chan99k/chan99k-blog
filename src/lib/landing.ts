/**
 * 첫 화면에 무엇을 올릴지 고르는 순수 함수. 화면(page.tsx)은 고른 결과만 그린다.
 *
 * 프로젝트의 순서는 사람이 정하는 `landingOrder` 가, 노출은 `showOnLanding` 이 정한다
 * (C9K-419 결정 3, velite.config.ts 가 SSOT).
 */

/** 첫 화면의 글 하이라이트 개수 상한 */
export const HIGHLIGHT_POST_LIMIT = 6;

type Featurable = { featured?: boolean };

/** 순서 값을 적지 않은 프로젝트의 값. 적은 프로젝트보다 항상 뒤에 온다 */
export const DEFAULT_LANDING_ORDER = 1000;

type LandingItem = { showOnLanding?: boolean; landingOrder?: number; startDate: string };

/**
 * 랜딩에 올릴 프로젝트. `showOnLanding` 이 false 인 것은 뺀다. 순서는 `landingOrder` 오름차순이고,
 * 같거나 없으면 시작일이 최근인 것이 앞에 온다. 받은 배열은 바꾸지 않는다.
 */
export function landingProjects<T extends LandingItem>(items: readonly T[]): T[] {
  return items
    .filter((item) => item.showOnLanding !== false)
    .sort(
      (a, b) =>
        (a.landingOrder ?? DEFAULT_LANDING_ORDER) - (b.landingOrder ?? DEFAULT_LANDING_ORDER) ||
        b.startDate.localeCompare(a.startDate),
    );
}

/**
 * 글 하이라이트. featured 글이 있으면 그것만, 없으면 최신 글로 채운다.
 * 발행된 글이 없으면 빈 배열이고, 화면은 구획을 그리지 않는다.
 */
export function highlightPosts<T extends Featurable>(posts: readonly T[], limit = HIGHLIGHT_POST_LIMIT): T[] {
  const featured = posts.filter((post) => post.featured);
  return (featured.length > 0 ? featured : [...posts]).slice(0, limit);
}
