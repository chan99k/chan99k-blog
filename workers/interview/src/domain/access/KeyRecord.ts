import type { ChatConsent } from "../chat/Consent";

/**
 * 면접 접근 주체. owner와 reviewer는 "얼마나 쓸 수 있는가"의 구조 자체가 다르다 —
 * owner는 한도 필드가 아예 없고, reviewer는 시간 윈도우가 아니라 총량·만료로 산다.
 * 합타입으로 두면 owner 레코드에 실수로 한도를 다는 것 자체가 타입 오류가 된다.
 */

export interface OwnerKeyRecord {
  role: "owner";
  key: string;
  tier: "sonnet";
}

export interface ReviewerKeyRecord {
  role: "reviewer";
  key: string;
  tier: "sonnet";
  /** 발급 대상 회사 태그 — 어느 회사가 열어봤는지 추적하는 근거 */
  company: string;
  /** 총 턴 상한. 일·월이 아니라 생애 총량이다 */
  totalLimit: number;
  /** ISO8601. 총량과 만료 중 먼저 걸리는 쪽이 이긴다 */
  expiresAt: string;
  issuedAt: string;
  /** 최초·최근 방문 시각 (추적용, 검증 성공 시 기록) */
  firstSeenAt?: string;
  lastSeenAt?: string;
  /** 유출 시 즉시 회수. 서명된 토큰은 회수할 수 없으므로 상태는 레코드가 소유한다 */
  revoked?: boolean;
  /** 채팅의 두 동의(ADR-045 결정 5). 회수처럼 레코드를 읽어 그 위에 얹어 쓴다 */
  consent?: ChatConsent;
}

export type KeyRecord = OwnerKeyRecord | ReviewerKeyRecord;

export function isOwner(record: KeyRecord): record is OwnerKeyRecord {
  return record.role === "owner";
}
