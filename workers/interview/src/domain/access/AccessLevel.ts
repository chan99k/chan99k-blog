/**
 * 열람 등급(ADR-049 결정 8). 초대 링크마다 발급 때 정하고 바꾸지 않는다. 바꾸려면 새 링크를 발급한다.
 *
 * 등급은 글과 채팅 근거 자료를 거르지 않는다(C9K-498, 2026-12-06). 채팅 근거 자료는 등급과 관계없이 공개 자료(public:)만 쓰고,
 * 초대는 비공개 글 열람을 주지 않는다. sensitive 는 "이 내용을 공개해도 되는지" 확인을 요청하는 초대를 구분하는 표시이며,
 * 확인 방식은 아직 정하지 않았다. 지금은 초대 링크 module 이 이 값을 돌려주는 데까지다.
 */
export const ACCESS_LEVELS = ["portfolio", "sensitive"] as const;

export type AccessLevel = (typeof ACCESS_LEVELS)[number];

/** 등급이 없는 기존 초대(C9K-503 이전 발급)가 받는 등급 */
export const DEFAULT_ACCESS_LEVEL: AccessLevel = "portfolio";

export function isAccessLevel(value: unknown): value is AccessLevel {
  return typeof value === "string" && (ACCESS_LEVELS as readonly string[]).includes(value);
}

/**
 * 레코드에 실린 값을 등급으로 읽는다. 값이 없거나 모르는 값이면 포트폴리오다.
 * 모르는 값을 민감 자료로 올리지 않는다: 손으로 고친 레코드의 오타가 더 넓은 열람이 되면 안 된다.
 */
export function accessLevelOf(value: unknown): AccessLevel {
  return isAccessLevel(value) ? value : DEFAULT_ACCESS_LEVEL;
}
