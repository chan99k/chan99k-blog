/** 채팅 테스트의 공용 픽스처. 테스트에서만 import 한다 */

/** 워커의 chatStreamResponse 와 같은 프레임. chunkSplit 이면 프레임을 반으로 갈라 두 덩어리로 보낸다 */
export function sseResponse(frames: unknown[], opts: { headers?: Record<string, string>; chunkSplit?: boolean } = {}) {
  const text = frames.map((f) => `data: ${JSON.stringify(f)}\n\n`).join("");
  const encoder = new TextEncoder();
  const pieces = opts.chunkSplit ? [text.slice(0, Math.floor(text.length / 2)), text.slice(Math.floor(text.length / 2))] : [text];
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const p of pieces) controller.enqueue(encoder.encode(p));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream", ...(opts.headers ?? {}) } });
}

export const ANSWER = {
  v: 1,
  answered: true,
  parts: [
    { kind: "text", blocks: [[{ t: "text", v: "배포는 로컬에서 명시적으로 합니다." }, { t: "cite", n: 1 }]] },
    {
      kind: "sources",
      sources: [
        {
          n: 1,
          kind: "post",
          title: "배포 전환기",
          url: "/blog/deploy#p-why-1",
          pid: "p-why-1",
          sectionId: "why",
          sectionTitle: "왜 바꿨나",
          paragraphs: [{ id: "p-why-1", text: "push 는 배포가 아니다." }],
        },
      ],
    },
  ],
};
