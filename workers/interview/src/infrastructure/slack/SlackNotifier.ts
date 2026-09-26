import type { Notifier } from "../../application/ports";

/**
 * Slack incoming webhook. URL 자체가 시크릿이라 오류 메시지와 로그에 넣지 않는다.
 * 재시도하지 않는다. 실패하면 오늘의 질문은 pending으로 남고 owner가 직접 열 수 있다(E2).
 */
export function slackNotifier(webhookUrl: string, fetchImpl: typeof fetch = fetch): Notifier {
  return {
    notify: async (message) => {
      const res = await fetchImpl(webhookUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: message.text }),
      });
      if (!res.ok) throw new Error(`slack notify failed: ${res.status}`);
    },
  };
}
