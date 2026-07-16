export async function* stubStreamer(content: string): AsyncIterable<string> {
  const words = content.split(" ");
  for (let i = 0; i < words.length; i++) {
    yield i < words.length - 1 ? words[i] + " " : words[i];
  }
}

export function streamResponse(
  source: AsyncIterable<string>,
  onFinish?: (full: string) => Promise<void>,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let full = "";
      for await (const chunk of source) {
        full += chunk;
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ type: "text", text: chunk })}\n\n`),
        );
      }
      controller.enqueue(
        encoder.encode(`data: ${JSON.stringify({ type: "finish", finishReason: "stop" })}\n\n`),
      );
      controller.close();
      if (onFinish) await onFinish(full);
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      "x-accel-buffering": "no",
    },
  });
}
