/**
 * 소유자 메뉴를 보일지 정하는 표시를 읽는다.
 *
 * 워커의 `/admin` 이 로그인한 소유자에게 `owner_hint` 쿠키를 남긴다(workers/interview 의
 * cookie.ts). 화면은 그 쿠키가 있는지만 본다. 방문자마다 API 를 불러 소유자인지 묻지 않으려는
 * 선택이다. 표시는 권한이 아니다. 손으로 만들어 넣으면 메뉴는 보이지만, 메뉴가 가리키는 화면의
 * API 는 HttpOnly 세션 쿠키로 다시 검사한다.
 */
export const OWNER_HINT_COOKIE = "owner_hint";

export function hasOwnerHint(cookieHeader: string): boolean {
  return cookieHeader
    .split(";")
    .map((part) => part.trim())
    .some((part) => part === `${OWNER_HINT_COOKIE}=1`);
}
