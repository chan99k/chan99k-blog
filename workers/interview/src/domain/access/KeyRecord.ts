import type { ChatConsent } from "../chat/Consent";
import type { AccessLevel } from "./AccessLevel";

/**
 * 면접 접근 주체. owner와 reviewer는 "얼마나 쓸 수 있는가"의 구조 자체가 다르다 —
 * owner는 한도 필드가 아예 없고, reviewer는 시간 윈도우가 아니라 총량·만료로 산다.
 * 합타입으로 두면 owner 레코드에 실수로 한도를 다는 것 자체가 타입 오류가 된다.
 *
 * 예전 레코드에 남은 tier: "sonnet" 은 어디서도 읽지 않는다(C9K-503 에서 타입과 발급에서 지웠다). KV 에서 읽은 JSON 에 남아 있어도 무시된다.
 */

export interface OwnerKeyRecord {
  role: "owner";
  key: string;
}

export interface ReviewerKeyRecord {
  role: "reviewer";
  key: string;
  /** 발급 대상 회사 태그 — 어느 회사가 열어봤는지 추적하는 근거 */
  company: string;
  /** 총 턴 상한. 일·월이 아니라 생애 총량이다 */
  totalLimit: number;
  /** ISO8601. 총량과 만료 중 먼저 걸리는 쪽이 이긴다 */
  expiresAt: string;
  issuedAt: string;
  /**
   * 열람 등급(ADR-049 결정 8). C9K-503 이전에 발급한 레코드에는 없고, 없으면 포트폴리오로 본다.
   * 직접 읽지 않고 InviteLink.accessLevel(accessLevelOf 로 읽은 값)을 쓴다
   */
  accessLevel?: AccessLevel;
  /**
   * 아래 넷은 C9K-501 이전에 워커가 레코드에 얹어 쓰던 값이다. 지금은 발급 뒤 운영 경로(워커, 운영 화면)가 레코드를 다시 쓰지
   * 않고(ADR-049) 바뀌는 상태는 초대 링크 상태(InviteState)에 쓴다. 남은 레코드의 값은 상태에 값이 없을 때만 대신 읽는다
   * (InviteLink.inviteLinkOf). revoked 는 예외로 비상 손 회수(ops.md)가 지금도 쓰고, 판정은 상태의 회수와 함께 이것도 읽는다
   */
  firstSeenAt?: string;
  lastSeenAt?: string;
  revoked?: boolean;
  consent?: ChatConsent;
}

export type KeyRecord = OwnerKeyRecord | ReviewerKeyRecord;

export function isOwner(record: KeyRecord): record is OwnerKeyRecord {
  return record.role === "owner";
}
