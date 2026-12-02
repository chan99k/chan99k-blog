/**
 * 세션 쿠키 발급. owner·reviewer 두 진입 경로가 같은 쿠키를 쓰므로 형식을 한곳에 둔다.
 *
 * SameSite=Strict를 유지한다 — 블로그와 API가 이제 같은 오리진이라 이 값으로도
 * 정상 동작하고, 외부 사이트에서 유발한 요청에는 쿠키가 실리지 않는다.
 */
export const SESSION_COOKIE = "trial_token";

export function sessionCookie(token: string, maxAgeSec: number): string {
  return `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAgeSec}`;
}

/**
 * owner 로 로그인한 브라우저에 남기는 표시. 화면이 읽어서 소유자 메뉴를 보여 준다.
 *
 * 페이지는 정적이라 방문자가 owner 인지 알려면 API 를 불러야 하는데, 모든 방문자가 그 호출을
 * 하게 둘 수는 없다. 그래서 세션 쿠키(HttpOnly 라 화면이 못 읽는다) 옆에 값이 없는 표시를
 * 하나 더 심는다. 이 쿠키는 아무 권한도 주지 않는다. 누가 손으로 만들어 넣어도 메뉴만 보이고,
 * 메뉴가 가리키는 화면의 API 는 세션 쿠키로 다시 검사한다. 수명은 세션 쿠키와 같다.
 */
export const OWNER_HINT_COOKIE = "owner_hint";

export function ownerHintCookie(maxAgeSec: number): string {
  return `${OWNER_HINT_COOKIE}=1; Secure; SameSite=Strict; Path=/; Max-Age=${maxAgeSec}`;
}

/** owner 표시를 지운다. 세션 쿠키가 owner 의 것이 아니게 될 때 함께 보낸다 */
export function clearOwnerHintCookie(): string {
  return `${OWNER_HINT_COOKIE}=; Secure; SameSite=Strict; Path=/; Max-Age=0`;
}

/** 만료 시각까지 남은 초. 상한을 넘기지 않도록 잘라낸다. */
export function secondsUntil(deadline: Date, now: Date, capSec: number): number {
  const remaining = Math.floor((deadline.getTime() - now.getTime()) / 1000);
  return Math.max(60, Math.min(capSec, remaining));
}
