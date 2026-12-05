import { inviteLinkOf, type InviteLink, type InviteStateView } from "../../domain/access/InviteLink";
import type { ReviewerKeyRecord } from "../../domain/access/KeyRecord";
import { denialOf } from "../../domain/access/UsagePolicy";
import type { ConsentItem } from "../../domain/chat/Consent";
import { AppError } from "../../errors";
import type { ChatRecordAdmin, InviteDirectory, InviteStateStore, KeyStore, TurnCount } from "../ports";

/**
 * 초대 링크 module(ADR-049, C9K-501). 초대받은 사람의 링크 하나에 일어나는 일(방문, 동의, 회수, 지우기, 턴 세기)을 이 인터페이스
 * 하나로 모은다. 부르는 쪽(초대 확인, 채팅 상태와 동의, 초대 턴, 운영 화면)은 KV 레코드와 초대 링크 상태(InviteState)가
 * 어떻게 나뉘어 있는지 모른다.
 *
 * 숨기는 것:
 * - 저장 위치: 발급값(회사, 만료, 한도)은 KV 초대 레코드에서 읽기만 하고, 바뀌는 상태는 InviteState 에만 쓴다. 이 module 은
 *   KV 레코드를 다시 쓰지 않는다(예외는 이 module 밖의 비상 손 회수, ops.md). 그래서 회수와 겹친 쓰기가 회수를 지우는 일
 *   (C9K-490)이 구조적으로 없다
 * - 대신 읽기: 상태에 값이 없으면 C9K-501 이전에 레코드에 남은 방문 시각, 동의, revoked 를 읽는다(InviteLink.inviteLinkOf)
 * - 장애: 상태에 닿지 못하면 채팅(동의, 턴, 상태)은 503 INVITE_STATE_UNAVAILABLE 로 막고(닫힌 쪽), 초대 확인은 성공시키되
 *   방문 시각만 빠뜨린다(ADR-049 결정 7)
 * - 지우기의 순서: 회수 -> 줄 비우기 -> 채팅 기록 -> (초대 레코드까지면) KV 레코드 -> 상태 전부
 *
 * 경계(ADR-049 결정 1): 소유자 키는 다루지 않는다(인증 쪽이 KeyStore 로 읽는다). 채팅 기록(DRILLS chat-turn:)은 module 밖의
 * 저장물이고 여기서는 지우기만 조율한다. 회수 풀기는 없다.
 */
export interface InviteLinks {
  /** 초대 링크 하나. 레코드가 없거나 초대가 아니면 null. 상태를 읽지 못하면 503 이다 */
  find(keyId: string): Promise<InviteLink | null>;
  /**
   * 초대 확인의 방문. 레코드가 없으면 401 INVALID_INVITE, 회수나 만료면 403 이다(소진은 통과한다).
   * 상태에 닿지 못하면 레코드만으로 판정하고 방문 시각 없이 성공한다(firstVisit 은 false, stateKnown 은 false).
   * 그때 link.used 는 모르는 값이라 0 이다. 남은 턴으로 내보내지 않는다(VerifyInvite 가 null 로 낸다)
   */
  visit(keyId: string, now: Date): Promise<{ link: InviteLink; firstVisit: boolean; stateKnown: boolean }>;
  /** 동의를 적는다. 레코드가 없으면 401 INVALID_KEY, 회수나 만료면 403, 상태에 닿지 못하면 503 이다. items 가 비면 읽기만 한다 */
  consent(keyId: string, items: readonly ConsentItem[], now: Date): Promise<InviteLink>;
  /** 회수만 한다. 되돌리는 연산은 없다. 레코드가 없으면 404 INVITE_NOT_FOUND, 상태에 닿지 못하면 503 이다 */
  revoke(keyId: string, now: Date): Promise<void>;
  /**
   * 운영 화면의 "기록 지우기". 회수하고, 줄과 쓴 턴 수를 비우고, 채팅 턴 기록을 지운다. 방문 시각과 동의는 남긴다.
   * 회수하지 못하면(503) 아무것도 지우지 않는다. 회수 없이 쓴 턴 수를 0 으로 돌리면 살아 있는 링크가 한도를 새로 받는다
   */
  erase(keyId: string, now: Date): Promise<{ chatTurns: number }>;
  /**
   * "초대 레코드까지 지우기"(처리방침 6번의 삭제 요청). erase 에 더해 KV 레코드를 지우고, 지운 것이 확인되면 상태를 지운다
   * (회수만 5분 남겼다가 모두 지운다).
   * 레코드가 이미 없어도(앞선 시도에서 지웠다) 남은 채팅 기록과 상태를 지운다
   */
  remove(keyId: string, now: Date): Promise<{ chatTurns: number; recordRemoved: boolean }>;
  /** 운영 화면의 목록. 초대 레코드 전부를 상태와 합친다. 상태 하나라도 읽지 못하면 503 이다 */
  list(): Promise<InviteLink[]>;
  /** 초대 턴 하나를 센다(쓴 턴 수의 정본, ADR-049 결정 3). lease 는 줄(ChatGate)이 준 잠금이다. 상태에 닿지 못하면 503 이다 */
  countTurn(link: InviteLink, lease: string): Promise<TurnCount>;
  /** 포기한 턴을 되돌린다. 턴마다 한 번이다. 실패는 던진다(부르는 쪽이 삼킨다) */
  refundTurn(keyId: string, lease: string): Promise<boolean>;
}

export interface InviteLinksDeps {
  keys: KeyStore;
  directory: InviteDirectory;
  state: InviteStateStore;
  chatRecords: Pick<ChatRecordAdmin, "removeTurns">;
  /** 초대 확인이 상태를 기다리는 상한(ms). 테스트가 짧게 줄 때만 넘긴다 */
  visitTimeoutMs?: number;
}

/**
 * 초대 확인이 상태를 기다리는 상한. 넘으면 방문 시각 없이 성공한다. 초대 확인이 DO 지연에 묶이지 않게 한다.
 * DO 호출은 보통 수십 ms 안에 끝난다
 */
export const VISIT_STATE_TIMEOUT_MS = 1000;

const STATE_UNAVAILABLE = "초대 링크 상태를 읽지 못해 지금은 처리할 수 없습니다. 잠시 뒤 다시 시도해 주세요";

export function inviteLinks(deps: InviteLinksDeps): InviteLinks {
  const visitTimeoutMs = deps.visitTimeoutMs ?? VISIT_STATE_TIMEOUT_MS;

  const reviewerRecord = async (keyId: string): Promise<ReviewerKeyRecord | null> => {
    const record = await deps.keys.find(keyId);
    return record && record.role === "reviewer" ? record : null;
  };

  const requireInvite = async (keyId: string): Promise<ReviewerKeyRecord> => {
    const record = await reviewerRecord(keyId);
    if (!record) throw new AppError("INVITE_NOT_FOUND", 404, "그 초대 링크의 레코드가 없습니다");
    return record;
  };

  const linkOf = async (record: ReviewerKeyRecord) => inviteLinkOf(record, await stateCall(() => deps.state.read(record.key)));

  const erase = async (record: ReviewerKeyRecord, now: Date): Promise<{ chatTurns: number }> => {
    // 회수가 먼저다. 회수하지 못하면 여기서 던지고 아무것도 지우지 않는다
    await stateCall(() => deps.state.revoke(record.key, now, record.expiresAt));
    // 줄을 먼저 비운다. 처리 중이던 턴은 턴을 세지 못하고(lost) 끝날 때 잠금이 사라진 것을 보고 턴 기록을 쓰지 않는다
    // (InviteTurn.recordable, C9K-471). 기록을 먼저 지우고 줄을 나중에 비우면, 그사이 끝난 턴의 기록이 지운 뒤에 남는다
    await stateCall(() => deps.state.reset(record.key));
    let chatTurns = await deps.chatRecords.removeTurns(record.key);
    // 한 번 더 지운다. 줄을 비우기 직전에 잠금을 푼 턴은 기록을 쓰는 중일 수 있다(잠금 해제와 기록 쓰기 사이, 수 ms).
    // KV list 가 방금 쓴 키를 못 볼 수 있어 완전히 막지는 못한다(남은 위험)
    chatTurns += await deps.chatRecords.removeTurns(record.key);
    return { chatTurns };
  };

  return {
    async find(keyId) {
      const record = await reviewerRecord(keyId);
      return record ? linkOf(record) : null;
    },

    async visit(keyId, now) {
      const record = await reviewerRecord(keyId);
      if (!record) throw new AppError("INVALID_INVITE", 401, "유효하지 않은 초대 링크입니다");
      const state = await within(deps.state.read(keyId), visitTimeoutMs).catch(() => null);
      const link = inviteLinkOf(record, state);
      assertOpen(link, now);
      // 상태에 닿지 못했다. 초대 확인은 성공시키고 방문 시각만 빠뜨린다(ADR-049 결정 7). 채팅은 상태를 다시 읽어 막는다
      if (state === null) return { link, firstVisit: false, stateKnown: false };
      const firstVisit = link.firstSeenAt === undefined;
      try {
        // 상태에 처음 방문이 없고 레코드에 예전 값이 있으면 그 값을 처음 방문으로 옮긴다(대신 읽기를 끝내는 쓰기)
        await within(deps.state.recordVisit(keyId, now, record.expiresAt, link.firstSeenAt), visitTimeoutMs);
      } catch {
        return { link, firstVisit: false, stateKnown: true };
      }
      const stamp = now.toISOString();
      return { link: { ...link, firstSeenAt: link.firstSeenAt ?? stamp, lastSeenAt: stamp }, firstVisit, stateKnown: true };
    },

    async consent(keyId, items, now) {
      const record = await reviewerRecord(keyId);
      if (!record) throw new AppError("INVALID_KEY", 401, "키 레코드가 없습니다");
      const link = await linkOf(record);
      // 회수됐거나 만료된 초대에는 쓰지 않는다(PR #53 리뷰 M3). 회수는 다른 필드라 동의를 써도 지워지지 않지만, 닫힌 초대에
      // 새 동의를 남길 이유가 없다
      assertOpen(link, now);
      if (items.length === 0) return link;
      // 상태에 동의가 없으면 레코드의 예전 동의 위에 얹는다(한 항목만 동의했던 초대가 나머지를 동의해도 앞의 것을 잃지 않게)
      const consent = await stateCall(() => deps.state.recordConsent(keyId, items, now, record.expiresAt, link.consent));
      return { ...link, consent };
    },

    async revoke(keyId, now) {
      const record = await requireInvite(keyId);
      await stateCall(() => deps.state.revoke(keyId, now, record.expiresAt));
    },

    async erase(keyId, now) {
      return erase(await requireInvite(keyId), now);
    },

    async remove(keyId, now) {
      const record = await reviewerRecord(keyId);
      // 레코드가 이미 없으면(앞선 시도가 레코드를 지우고 상태를 지우지 못했다) 회수할 대상이 없다. 남은 기록만 지운다
      const { chatTurns } = record ? await erase(record, now) : { chatTurns: await deps.chatRecords.removeTurns(keyId) };
      let recordRemoved = false;
      for (let attempt = 0; attempt < 2 && !recordRemoved; attempt++) {
        await deps.directory.remove(keyId);
        recordRemoved = (await deps.keys.find(keyId)) === null;
      }
      // 레코드가 지워진 것을 본 뒤에만 상태를 지운다. 거꾸로 하면 레코드가 남았을 때 회수가 사라진 살아 있는 링크가 된다.
      // 상태는 회수만 남긴 채 5분 뒤에 모두 지워진다(InviteStateStore.erase). KV 는 지운 레코드가 다른 곳에서 최대 60초쯤 더 보일 수 있어,
      // 그사이 예전 쿠키로 온 확인, 동의, 질문이 회수 없는 빈 상태(쓴 턴 0)를 보면 링크가 다시 열린다. 회수가 남아 있으니 모두 막힌다
      if (recordRemoved) await stateCall(() => deps.state.erase(keyId, now));
      return { chatTurns, recordRemoved };
    },

    async list() {
      const records = await deps.directory.list();
      return Promise.all(records.map(linkOf));
    },

    async countTurn(link, lease) {
      return stateCall(() => deps.state.countTurn(link.key, lease, link.record.totalLimit));
    },

    refundTurn(keyId, lease) {
      return deps.state.refundTurn(keyId, lease);
    },
  };
}

/** 회수, 만료를 403 으로 막는다. 소진은 통과시킨다(초대 확인과 동의는 남은 턴 0 으로도 된다). 판정은 UsagePolicy.denialOf 다 */
function assertOpen(link: InviteLink, now: Date): void {
  const denial = denialOf(link, now);
  if (denial === "revoked") throw new AppError("INVITE_REVOKED", 403, "회수된 초대 링크입니다");
  if (denial === "expired") throw new AppError("INVITE_EXPIRED", 403, "초대 링크가 만료되었습니다");
}

/** 상태 저장소 호출의 실패를 503 으로 바꾼다. 이미 AppError 면 그대로 둔다 */
async function stateCall<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("INVITE_STATE_UNAVAILABLE", 503, STATE_UNAVAILABLE);
  }
}

/** ms 안에 끝나지 않으면 거절한다. 늦게 온 답은 버린다 */
async function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

export type { InviteLink, InviteStateView };
