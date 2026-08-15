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

/** 만료 시각까지 남은 초. 상한을 넘기지 않도록 잘라낸다. */
export function secondsUntil(deadline: Date, now: Date, capSec: number): number {
  const remaining = Math.floor((deadline.getTime() - now.getTime()) / 1000);
  return Math.max(60, Math.min(capSec, remaining));
}
