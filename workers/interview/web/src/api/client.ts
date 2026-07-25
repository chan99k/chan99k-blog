const BASE: string = import.meta.env.VITE_API_BASE ?? "";

export class ApiError extends Error {
  constructor(public code: string, public status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

async function throwFromResponse(res: Response): Promise<never> {
  let code = "UNKNOWN";
  let message = `요청 실패 (${res.status})`;
  try {
    const body = (await res.json()) as { error?: string; message?: string };
    if (body.error) code = body.error;
    if (body.message) message = body.message;
  } catch {
    // JSON 아님 — 기본 메시지 유지
  }
  throw new ApiError(code, res.status, message);
}

export async function verify(
  key: string,
): Promise<{ tier: string; dailyRemaining: number; monthlyRemaining: number }> {
  const res = await fetch(`${BASE}/api/trial/verify`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key }),
  });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

export async function createSession(): Promise<{ sessionId: string }> {
  const res = await fetch(`${BASE}/api/interview/sessions`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  if (!res.ok) return throwFromResponse(res);
  return res.json();
}

export async function sendMessage(sessionId: string, content: string): Promise<Response> {
  const res = await fetch(`${BASE}/api/interview/sessions/${sessionId}/messages`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content }),
  });
  if (!res.ok) return throwFromResponse(res);
  return res;
}
