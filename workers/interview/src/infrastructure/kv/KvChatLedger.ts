import type { ChatLedger } from "../../application/ports";

const LEDGER_TTL_SEC = 32 * 86400;

/**
 * 채팅 몫의 월 접두사. 면접 몫(budget:YYYY-MM:)과 접두사가 겹치지 않는다.
 * `budget:` 로 시작하지 않게 한 이유: 면접 장부의 list 가 채팅 키까지 세면 면접 몫이 부풀어 보인다.
 */
export function chatBudgetPrefix(now: Date): string {
  return `chat-budget:${now.toISOString().slice(0, 7)}:`;
}

/**
 * 금액을 키 이름에 싣는다: `<접두사><uuid>:<금액의 100배 정수>`. 면접 장부(counters.ts)와 같은 이유로 값을 고쳐 쓰지
 * 않고 키를 쌓는다(KV 에 원자적 증가가 없다). 합계는 list 한 번으로 키 이름만 읽어 더한다. 값을 get 하지 않는다.
 */
const nameFor = (prefix: string, costKrw: number) =>
  `${prefix}${crypto.randomUUID()}:${Math.max(0, Math.ceil(costKrw * 100))}`;

function amountOf(name: string): number {
  const cents = Number(name.slice(name.lastIndexOf(":") + 1));
  return Number.isFinite(cents) && cents > 0 ? cents / 100 : 0;
}

export function kvChatLedger(counters: KVNamespace): ChatLedger {
  return {
    spent: async (now) => {
      let total = 0;
      let cursor: string | undefined;
      for (;;) {
        const page = await counters.list({ prefix: chatBudgetPrefix(now), cursor });
        for (const k of page.keys) total += amountOf(k.name);
        if (page.list_complete) return Math.round(total * 100) / 100;
        cursor = page.cursor;
      }
    },
    reserve: async (costKrw, now) => {
      const name = nameFor(chatBudgetPrefix(now), costKrw);
      await counters.put(name, "1", { expirationTtl: LEDGER_TTL_SEC });
      return name;
    },
    // 실제 금액을 먼저 쓰고 잡아 둔 것을 지운다. 순서가 반대면 그 사이에 지출이 작게 보인다
    settle: async (receipt, costKrw, now) => {
      const prefix = receipt.slice(0, receipt.indexOf(":", "chat-budget:".length) + 1) || chatBudgetPrefix(now);
      await counters.put(nameFor(prefix, costKrw), "1", { expirationTtl: LEDGER_TTL_SEC });
      await counters.delete(receipt);
    },
    release: (receipt) => counters.delete(receipt),
  };
}
