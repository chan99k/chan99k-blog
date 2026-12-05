import { CHAT_BUDGET_KRW, INTERVIEW_BUDGET_KRW, MONTHLY_BUDGET_KRW, budgetMonthOf } from "../../domain/budget/BudgetPolicy";
import type { ChatTurnRecord } from "../../domain/chat/ChatRecord";
import type { AccessLevel } from "../../domain/access/AccessLevel";
import { remainingTurns } from "../../domain/access/UsagePolicy";
import {
  inviteStatus,
  topCited,
  unansweredForDisplay,
  type CitedDoc,
  type InviteStatus,
} from "../../domain/chat/OpsReport";
import type { UnansweredQuestion } from "../../domain/chat/Unanswered";
import type { BudgetLedger, ChatRecordAdmin, ChatSpendReader } from "../ports";
import type { InviteLinks } from "./InviteLinks";

export interface ReadOpsSummaryDeps {
  budget: BudgetLedger;
  inviteLinks: Pick<InviteLinks, "list">;
  chatRecords: Pick<ChatRecordAdmin, "listTurns" | "listUnanswered">;
  /** 장부 DO 바인딩이 없으면 비어 있다. 그때 채팅 몫 지출은 null 이다 */
  chatSpend?: ChatSpendReader;
}

export interface InviteSummary {
  keyId: string;
  company: string;
  /** 열람 등급(C9K-503). 등급이 없는 기존 레코드는 포트폴리오다(InviteLink.accessLevel) */
  accessLevel: AccessLevel;
  issuedAt: string;
  expiresAt: string;
  firstSeenAt?: string;
  lastSeenAt?: string;
  status: InviteStatus;
  totalLimit: number;
  /** 쓴 질문 수. 초대 링크 상태(InviteState)의 카운트다(초대 확인, 채팅 턴과 같은 값) */
  used: number;
  remaining: number;
  /** 남아 있는 채팅 턴 기록의 수와 비용 합(원). 기록은 90일 뒤에 저절로 지워진다 */
  chatTurns: number;
  chatCostKrw: number;
  topCited: CitedDoc[];
}

export interface OpsSummary {
  /** 장부의 달(한국 시간, YYYY-MM). 두 장부 모두 이 기준으로 달을 나눈다(BudgetPolicy.budgetMonthOf) */
  month: string;
  spend: {
    chat: { spentKrw: number | null; budgetKrw: number };
    interview: { spentKrw: number; budgetKrw: number };
    totalBudgetKrw: number;
  };
  invites: InviteSummary[];
  topCited: CitedDoc[];
  unanswered: UnansweredQuestion[];
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/**
 * 운영 화면의 숫자(C9K-434). 읽기만 한다.
 *
 * 내보내는 것: 이번 달 두 몫의 지출, 초대 링크마다의 열람 등급, 남은 질문 수와 인용된 글, 답하지 못한 질문(500자까지).
 * 내보내지 않는 것: 초대받은 사람의 질문과 답의 본문. 턴 기록에는 본문이 처음부터 없다(ChatRecord.ts).
 *
 * KV list 비용(C9K-471): 요청마다 초대 목록, 턴 기록, 미응답 질문, 면접 몫 장부를 한 번씩 list 한다. 초대마다의 쓴 턴 수와
 * 방문 시각은 초대 링크 상태(DO)에서 읽는다(C9K-501 이전의 초대마다 KV list 는 없어졌다). 캐시는 두지 않는다. 소유자만 여는 화면이라 호출이 적고, 지우기 직후 다시 읽은 숫자가 낡아 보이면 지우기가 실패한 것으로 오해한다.
 */
export async function readOpsSummary(deps: ReadOpsSummaryDeps, now: Date): Promise<OpsSummary> {
  const [invites, turns, unanswered, interviewSpent, chatSpent] = await Promise.all([
    deps.inviteLinks.list(),
    deps.chatRecords.listTurns(),
    deps.chatRecords.listUnanswered(),
    deps.budget.spent(now),
    deps.chatSpend ? deps.chatSpend.spent(now) : Promise.resolve(null),
  ]);

  const turnsByKey = new Map<string, ChatTurnRecord[]>();
  for (const turn of turns) {
    const list = turnsByKey.get(turn.keyId) ?? [];
    list.push(turn);
    turnsByKey.set(turn.keyId, list);
  }

  const summaries = invites.map((link): InviteSummary => {
    const { record } = link;
    const mine = turnsByKey.get(link.key) ?? [];
    return {
      keyId: link.key,
      company: record.company,
      accessLevel: link.accessLevel,
      issuedAt: record.issuedAt,
      expiresAt: record.expiresAt,
      ...(link.firstSeenAt ? { firstSeenAt: link.firstSeenAt } : {}),
      ...(link.lastSeenAt ? { lastSeenAt: link.lastSeenAt } : {}),
      status: inviteStatus(link, now),
      totalLimit: record.totalLimit,
      used: link.used,
      remaining: remainingTurns(link),
      chatTurns: mine.length,
      chatCostKrw: round2(mine.reduce((sum, t) => sum + (Number.isFinite(t.costKrw) ? t.costKrw : 0), 0)),
      topCited: topCited(mine, 5),
    };
  });
  summaries.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));

  return {
    month: budgetMonthOf(now),
    spend: {
      chat: { spentKrw: chatSpent, budgetKrw: CHAT_BUDGET_KRW },
      interview: { spentKrw: interviewSpent, budgetKrw: INTERVIEW_BUDGET_KRW },
      totalBudgetKrw: MONTHLY_BUDGET_KRW,
    },
    invites: summaries,
    topCited: topCited(turns),
    unanswered: unansweredForDisplay(unanswered),
  };
}
