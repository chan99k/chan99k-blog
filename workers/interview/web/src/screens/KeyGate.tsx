import { useState } from "react";
import { verify, createSession, ApiError } from "../api/client";
import { mapError } from "../hooks/useInterview";

export function KeyGate({ onEnter }: { onEnter: (sessionId: string) => void }) {
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!key.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await verify(key.trim());
      const { sessionId } = await createSession();
      onEnter(sessionId);
    } catch (err) {
      setError(err instanceof ApiError ? mapError(err) : "검증에 실패했습니다.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} style={{ maxWidth: 420, margin: "15vh auto", padding: 24 }}>
      <h1 style={{ fontSize: 22 }}>AI 모의면접</h1>
      <p style={{ color: "var(--muted)" }}>체험 키를 입력하면 면접이 시작됩니다.</p>
      <input
        value={key}
        onChange={(e) => setKey(e.target.value)}
        placeholder="체험 키"
        style={{ width: "100%", padding: 10, border: "1px solid var(--border)", borderRadius: 8 }}
      />
      <button
        type="submit"
        disabled={busy}
        style={{ marginTop: 12, padding: "10px 16px", background: "var(--accent)", color: "#fff", border: 0, borderRadius: 8 }}
      >
        {busy ? "확인 중…" : "면접 시작"}
      </button>
      {error && <p style={{ color: "var(--error)", marginTop: 12 }}>{error}</p>}
    </form>
  );
}
