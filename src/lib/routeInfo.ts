/**
 * pathname 하나로 셸(레일, 메뉴 패널, 채팅바)이 공통으로 판단해야 하는
 * "이 페이지가 무슨 종류인가"를 한 곳에서 계산한다.
 *
 * 셸 조각이 이 로직을 각자 다시 구현하면 경로 패턴이 흩어진다. 여기 하나만 고치면 전부 맞는다.
 */

export type RouteInfo =
  | { kind: "home" }
  | { kind: "interview" }
  | { kind: "write" }
  | { kind: "blogList" }
  | { kind: "blogCategory"; category: string }
  | { kind: "blogTag"; tag: string }
  | { kind: "blogPost"; slug: string }
  | { kind: "projectsList" }
  | { kind: "projectDetail"; slug: string }
  | { kind: "other" };

export function getRouteInfo(pathname: string): RouteInfo {
  if (pathname === "/") return { kind: "home" };
  // 면접 아래의 화면(기록, 승인 등)도 같은 종류다. 모두 소유자 화면이고 자기 입력창이나 목록을 갖는다
  if (pathname === "/interview" || pathname.startsWith("/interview/")) return { kind: "interview" };
  if (pathname === "/write" || pathname === "/write/") return { kind: "write" };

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

/**
 * 메뉴 패널의 내용은 화면마다 다르다(C9K-398 결정 6).
 * 내용이 정해지지 않은 화면(첫 화면, 면접, 글쓰기, 404)에는 패널이 없다.
 */
export type PanelView =
  | { kind: "blog" }
  | { kind: "post"; slug: string }
  | { kind: "projects" }
  | { kind: "project"; slug: string };

export function panelView(info: RouteInfo): PanelView | null {
  switch (info.kind) {
    case "blogList":
    case "blogCategory":
    case "blogTag":
      return { kind: "blog" };
    case "blogPost":
      return { kind: "post", slug: info.slug };
    case "projectsList":
      return { kind: "projects" };
    case "projectDetail":
      return { kind: "project", slug: info.slug };
    default:
      return null;
  }
}

/**
 * 방문자가 직접 바꾸기 전에 패널이 펴져 있는 화면인가(C9K-407 결정 2).
 * 글 상세와 프로젝트 소개는 목차를 보며 읽는 화면이라 펴진 채 시작한다.
 */
export function panelOpenByDefault(view: PanelView | null): boolean {
  return view?.kind === "post" || view?.kind === "project";
}

/** 첫 화면에서는 레일을 숨기고 손잡이로 편다(C9K-419 결정 7) */
export function hidesRail(info: RouteInfo): boolean {
  return info.kind === "home";
}

/**
 * 채팅바를 띄울 화면인가. 면접과 글쓰기는 화면 아래에 자기 입력창이 있어 겹친다.
 * 면접 화면에 채팅바를 합치는 일은 그 화면을 다시 만드는 조각의 몫이다.
 */
export function showsChatBar(info: RouteInfo): boolean {
  return info.kind !== "interview" && info.kind !== "write";
}
