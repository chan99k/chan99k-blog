/**
 * pathname 하나로 셸(레일/사이드바/탭/바텀바)이 공통으로 판단해야 하는
 * "이 페이지가 무슨 종류인가"를 한 곳에서 계산한다.
 *
 * 각 셸 조각(Sidebar, RightSidebar, BottomBar, TabsRow)이 이 로직을 각자
 * 다시 구현하면 경로 패턴이 흩어진다 — 여기 하나만 고치면 전부 맞는다.
 */

export type RouteInfo =
  | { kind: "home" }
  | { kind: "interview" }
  | { kind: "blogList" }
  | { kind: "blogCategory"; category: string }
  | { kind: "blogTag"; tag: string }
  | { kind: "blogPost"; slug: string }
  | { kind: "projectsList" }
  | { kind: "projectDetail"; slug: string }
  | { kind: "other" };

export function getRouteInfo(pathname: string): RouteInfo {
  if (pathname === "/") return { kind: "home" };
  if (pathname === "/interview" || pathname === "/interview/") return { kind: "interview" };

  if (pathname === "/blog" || pathname === "/blog/") return { kind: "blogList" };

  const categoryMatch = pathname.match(/^\/blog\/category\/([^/]+)\/?$/);
  if (categoryMatch) return { kind: "blogCategory", category: decodeURIComponent(categoryMatch[1]) };

  const tagMatch = pathname.match(/^\/blog\/tag\/([^/]+)\/?$/);
  if (tagMatch) return { kind: "blogTag", tag: decodeURIComponent(tagMatch[1]) };

  const postMatch = pathname.match(/^\/blog\/([^/]+)\/?$/);
  if (postMatch) return { kind: "blogPost", slug: decodeURIComponent(postMatch[1]) };

  if (pathname === "/projects" || pathname === "/projects/") return { kind: "projectsList" };

  const projectMatch = pathname.match(/^\/projects\/([^/]+)\/?$/);
  if (projectMatch) return { kind: "projectDetail", slug: decodeURIComponent(projectMatch[1]) };

  return { kind: "other" };
}

/** 좌측 컨텍스트 사이드바를 보여줄 경로인가 (/ , /interview 는 숨긴다) */
export function showsLeftSidebar(info: RouteInfo): boolean {
  return (
    info.kind === "blogList" ||
    info.kind === "blogCategory" ||
    info.kind === "blogTag" ||
    info.kind === "blogPost" ||
    info.kind === "projectsList" ||
    info.kind === "projectDetail"
  );
}

/** 우측 사이드바를 보여줄 경로인가 (글 상세, 블로그 목록류) */
export function showsRightSidebar(info: RouteInfo): boolean {
  return (
    info.kind === "blogPost" ||
    info.kind === "blogList" ||
    info.kind === "blogCategory" ||
    info.kind === "blogTag"
  );
}

/**
 * 좁은 화면 상단바(MobileTopBar)가 어느 폭부터 사라지는가.
 * 상단바는 사이드바가 자리를 잡기 전까지만 필요하다 — 글 상세는 우측 사이드바(xl,
 * 목차)가, 좌측 사이드바가 있는 페이지는 lg 가, 그 외에는 레일(md)이 대신한다.
 * 상단바와 레일의 위치 계산(AppShell)이 같은 값을 써야 해서 한 곳에 둔다.
 */
export type Breakpoint = "md" | "lg" | "xl";

export function topBarHiddenFrom(info: RouteInfo): Breakpoint {
  if (info.kind === "blogPost") return "xl";
  return showsLeftSidebar(info) ? "lg" : "md";
}

/** 탭 행을 보여줄 경로인가 (블로그 목록 전용) */
export function showsTabs(info: RouteInfo): boolean {
  return info.kind === "blogList";
}
