import { CHAT_BUDGET_KRW, INTERVIEW_BUDGET_KRW, MONTHLY_BUDGET_KRW, budgetMonthOf } from "../../domain/budget/BudgetPolicy";
import type { ChatTurnRecord } from "../../domain/chat/ChatRecord";
import { remainingTurns, usedTurns } from "../../domain/access/UsagePolicy";
import {
  inviteStatus,
  topCited,
  unansweredForDisplay,
  type CitedDoc,
  type InviteStatus,
} from "../../domain/chat/OpsReport";
import type { UnansweredQuestion } from "../../domain/chat/Unanswered";
import type {
  BudgetLedger,
  ChatGateAdmin,
  ChatRecordAdmin,
  ChatSpendReader,
  InviteDirectory,
  UsageCounter,
} from "../ports";

export interface ReadOpsSummaryDeps {
  budget: BudgetLedger;
  usage: UsageCounter;
  invites: InviteDirectory;
  chatRecords: ChatRecordAdmin;
  /** 줄 DO 바인딩이 없으면 비어 있다. 그때 사용 턴 수는 KV 집계만 본다 */
  gate?: ChatGateAdmin;
  /** 장부 DO 바인딩이 없으면 비어 있다. 그때 채팅 몫 지출은 null 이다 */
  chatSpend?: ChatSpendReader;
}

export interface InviteSummary {
  keyId: string;
  company: string;
  issuedAt: string;
  expiresAt: string;
  firstSeenAt?: string;
  lastSeenAt?: string;
  status: InviteStatus;
  totalLimit: number;
  /** 쓴 질문 수. KV 집계와 줄(ChatKeyGate)이 센 값 가운데 큰 쪽이다(InviteTurn 과 같은 기준, UsagePolicy.usedTurns) */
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
 * 내보내는 것: 이번 달 두 몫의 지출, 초대 링크마다의 남은 질문 수와 인용된 글, 답하지 못한 질문(500자까지).
 * 내보내지 않는 것: 초대받은 사람의 질문과 답의 본문. 턴 기록에는 본문이 처음부터 없다(ChatRecord.ts).
 */
export async function readOpsSummary(deps: ReadOpsSummaryDeps, now: Date): Promise<OpsSummary> {
  const [invites, turns, unanswered, interviewSpent, chatSpent] = await Promise.all([
    deps.invites.list(),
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

  const summaries = await Promise.all(
    invites.map(async (record): Promise<InviteSummary> => {
      const [counted, gated] = await Promise.all([
        deps.usage.read(record.key),
        deps.gate ? deps.gate.used(record.key) : Promise.resolve(0),
      ]);
      const used = usedTurns(counted.total, gated);
      const mine = turnsByKey.get(record.key) ?? [];
      return {
        keyId: record.key,
        company: record.company,
        issuedAt: record.issuedAt,
        expiresAt: record.expiresAt,
        ...(record.firstSeenAt ? { firstSeenAt: record.firstSeenAt } : {}),
        ...(record.lastSeenAt ? { lastSeenAt: record.lastSeenAt } : {}),
        status: inviteStatus(record, used, now),
        totalLimit: record.totalLimit,
        used,
        remaining: remainingTurns(record, used),
        chatTurns: mine.length,
        chatCostKrw: round2(mine.reduce((sum, t) => sum + (Number.isFinite(t.costKrw) ? t.costKrw : 0), 0)),
        topCited: topCited(mine, 5),
      };
    }),
  );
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
