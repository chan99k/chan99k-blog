import type { ChatConsent } from "../chat/Consent";
import { accessLevelOf, type AccessLevel } from "./AccessLevel";
import type { ReviewerKeyRecord } from "./KeyRecord";

/**
 * 초대 링크 하나를 판정에 쓰는 모양으로 모은 값(ADR-049). 저장소를 모르는 순수 값이다.
 *
 * 발급값(회사, 만료, 턴 한도, 열람 등급)은 KV 초대 레코드에서, 바뀌는 상태(방문 시각, 동의, 회수, 쓴 턴 수)는 초대 링크 상태
 * (InviteState)에서 온다. 둘을 합치는 규칙은 inviteLinkOf 하나뿐이다.
 */

/** 초대 링크 상태(InviteState)를 한 번에 읽은 값. 시각은 ISO 다 */
export interface InviteStateView {
  /** 쓴 턴 수. 정본이다(ADR-049 결정 3) */
  used: number;
  firstSeenAt?: string;
  lastSeenAt?: string;
  consent?: ChatConsent;
  /** 회수한 시각. 없으면 상태에는 회수가 없다 */
  revokedAt?: string;
}

export interface InviteLink {
  /** 발급 때 정한 값. 판정은 company, totalLimit, expiresAt 만 쓴다. 이 안의 방문 시각, 동의, revoked 는 읽지 않는다(아래 필드를 쓴다) */
  record: ReviewerKeyRecord;
  key: string;
  /** 열람 등급. 레코드에 없거나 모르는 값이면 포트폴리오다(accessLevelOf). 글과 근거 자료를 거르는 데 쓰지 않는다(C9K-498 결정, 근거 자료는 공개 자료만) */
  accessLevel: AccessLevel;
  /** 쓴 턴 수. 상태의 카운트 그대로다 */
  used: number;
  /** 상태의 회수 또는 레코드의 revoked(비상 손 회수) */
  revoked: boolean;
  firstSeenAt?: string;
  lastSeenAt?: string;
  consent?: ChatConsent;
}

/**
 * 레코드와 상태를 합친다(ADR-049 결정 4, 6).
 * - 회수는 둘 가운데 하나라도 있으면 회수다. 손 회수(KV 레코드의 revoked)는 상태가 있어도 이긴다. 회수 풀기는 없다
 * - 방문 시각과 동의는 상태에 값이 없을 때만 레코드의 값(C9K-501 이전에 레코드에 쓴 값)을 대신 읽는다
 * - 열람 등급은 레코드만 본다. 없으면 포트폴리오다(기존 레코드 호환)
 * - 쓴 턴 수는 상태의 카운트만 본다. 예전 영수증(COUNTERS turn:)은 읽지 않는다
 * state 가 null 이면(상태를 읽지 못했다) 레코드만으로 합친다. 쓴 턴 수는 0 이다. 이 값으로 턴을 허락하지 않는다(부르는 쪽 책임)
 */
export function inviteLinkOf(record: ReviewerKeyRecord, state: InviteStateView | null): InviteLink {
  const firstSeenAt = state?.firstSeenAt ?? record.firstSeenAt;
  const lastSeenAt = state?.lastSeenAt ?? record.lastSeenAt;
  const consent = state?.consent ?? record.consent;
  return {
    record,
    key: record.key,
    accessLevel: accessLevelOf(record.accessLevel),
    used: state?.used ?? 0,
    revoked: state?.revokedAt !== undefined || record.revoked === true,
    ...(firstSeenAt !== undefined ? { firstSeenAt } : {}),
    ...(lastSeenAt !== undefined ? { lastSeenAt } : {}),
    ...(consent !== undefined ? { consent } : {}),
  };
}
