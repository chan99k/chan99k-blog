"use client";

import { usePathname, useSelectedLayoutSegments } from "next/navigation";

/** 404 화면에서 셸이 쓰는 주소. getRouteInfo 가 "other" 로 읽는 값이어야 한다 */
export const NOT_FOUND_PATH = "/404";

/**
 * Next 가 not-found 화면의 라우트 트리에 붙이는 세그먼트 이름.
 * 공개 문서에 없는 내부 상수(next/dist/shared/lib/segment 의 NOT_FOUND_SEGMENT_KEY)다. Next 가 이름을
 * 바꾸면 이 훅이 조용히 실제 주소로 돌아가므로, 테스트가 두 값이 같은지 본다.
 */
export const NOT_FOUND_SEGMENT = "/_not-found";

/**
 * 셸이 화면의 종류를 판단할 때 쓰는 주소를 정한다.
 *
 * 404 화면은 빌드 때 한 번, 주소를 모른 채 그려진다(out/404.html). 워커는 없는 주소에 그 파일을
 * 원래 주소 그대로 내주므로(not_found_handling = "404-page"), 브라우저의 주소는 `/blog/없는글` 인데
 * 받은 HTML 은 어느 화면도 아닌 셸이다. 셸이 브라우저의 주소로 모양을 정하면 `/blog/`, `/projects/`,
 * `/interview/` 아래의 없는 주소에서 패널, 채팅바, 현재 위치 표시가 HTML 과 어긋나 하이드레이션이
 * 깨진다(React #418).
 *
 * 라우트 트리는 빌드 때와 브라우저에서 같으므로, 트리가 not-found 이면 주소와 무관하게 고정된
 * 주소를 돌려준다.
 */
export function shellPathnameOf(pathname: string | null, segments: readonly string[]): string {
  if (segments[0] === NOT_FOUND_SEGMENT) return NOT_FOUND_PATH;
  return pathname ?? "/";
}

/** 셸 조각은 usePathname 대신 이것을 쓴다. 404 화면에서 조각마다 다른 판단을 하지 않게 한다 */
export function useShellPathname(): string {
  return shellPathnameOf(usePathname(), useSelectedLayoutSegments());
}
