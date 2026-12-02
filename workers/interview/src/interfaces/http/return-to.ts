/**
 * 로그인 뒤 돌아갈 주소(`/admin?next=`)를 같은 오리진의 경로로만 받아들인다.
 *
 * 이 값은 주소창에서 오므로 아무나 쓸 수 있다. 그대로 Location 에 실으면 owner 로그인
 * 링크가 남의 사이트로 보내는 통로가 된다(오픈 리다이렉트). 그래서 "/" 로 시작하는
 * 경로만 받고, 브라우저가 다른 호스트로 읽을 수 있는 모양(`//host`, `/\host`,
 * 제어 문자)은 버린다. 받아들이지 못하면 예전 동작대로 "/" 로 돌려보낸다.
 *
 * 검사는 두 번 한다. 원본만 보면 `/.//host` 나 `/a/..//host` 가 지나간다. URL 파서가
 * 점 경로를 풀고 나면 결과가 `//host` 가 되기 때문이다. 그래서 Location 에 실을
 * 문자열을 만든 뒤 그 문자열을 다시 같은 기준으로 본다.
 */
const FALLBACK = "/";
// 판정용 가짜 오리진. 상대 경로를 풀었을 때 오리진이 바뀌는지만 본다
const BASE = "https://return-to.invalid";

export function safeReturnPath(raw: string | undefined | null): string {
  if (typeof raw !== "string" || raw === "") return FALLBACK;
  if (!raw.startsWith("/") || raw.startsWith("//")) return FALLBACK;
  // 역슬래시는 브라우저가 슬래시로 읽는다. 제어 문자는 URL 파서가 조용히 지운다
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return FALLBACK;

  let url: URL;
  try {
    url = new URL(raw, BASE);
  } catch {
    return FALLBACK;
  }
  if (url.origin !== BASE) return FALLBACK;
  // /admin 으로 돌려보내면 로그인 경로가 자기 자신을 다시 부른다. Hono 는 경로를 디코딩한
  // 뒤 매칭하므로(`/%61dmin` 이 `/admin` 라우트에 닿는다) 디코딩한 경로로 비교한다.
  // 한 번만 푼다. 라우터도 한 번만 풀어서 `/%2561dmin` 은 `/admin` 이 아니다.
  // 풀 수 없는 값은 어디에 매칭될지 장담할 수 없으니 받지 않는다
  let decoded: string;
  try {
    decoded = decodeURIComponent(url.pathname);
  } catch {
    return FALLBACK;
  }
  if (decoded === "/admin" || decoded.startsWith("/admin/")) return FALLBACK;

  const result = url.pathname + url.search + url.hash;
  return staysOnOrigin(result) ? result : FALLBACK;
}

/** 브라우저가 이 문자열을 Location 으로 받았을 때 같은 오리진에 머무는가 */
function staysOnOrigin(location: string): boolean {
  if (!location.startsWith("/") || location.startsWith("//") || location.includes("\\")) return false;
  try {
    return new URL(location, BASE).origin === BASE;
  } catch {
    return false;
  }
}
