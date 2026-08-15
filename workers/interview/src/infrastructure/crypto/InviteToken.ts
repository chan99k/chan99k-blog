import type { InviteTokenReader } from "../../application/ports";
import { verify } from "./token";

/**
 * 초대 토큰은 owner 쿠키와 같은 HMAC 서명 체계를 재사용한다. 새 토큰 형식을 만들지 않는 이유는
 * 검증 경로가 둘이 되면 한쪽만 고쳐지는 사고가 나기 때문이다.
 */
export function hmacInviteTokenReader(secret: string): InviteTokenReader {
  return {
    read: (token) => verify(token, secret),
  };
}
