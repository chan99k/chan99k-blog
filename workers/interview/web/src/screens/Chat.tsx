import { useState } from "react";
import { useInterview } from "../hooks/useInterview";

export function Chat({ sessionId }: { sessionId: string }) {
  const { messages, streaming, error, send } = useInterview(sessionId);
  const [draft, setDraft] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const content = draft.trim();
    if (!content || streaming) return;
    setDraft("");
    await send(content);
  }

  return (
    <div style={{ maxWidth: 720, margin: "0 auto", padding: 16, display: "flex", flexDirection: "column", height: "100vh" }}>
      <div style={{ flex: 1, overflowY: "auto" }}>
        {messages.map((m, i) => (
          <div
            key={i}
            style={{
              margin: "8px 0",
              padding: "10px 14px",
              borderRadius: 10,
              background: m.role === "user" ? "var(--user-bubble)" : "transparent",
              whiteSpace: "pre-wrap",
            }}
          >
            {m.content || (m.role === "assistant" && streaming ? "…" : "")}
          </div>
        ))}
        {error && <p style={{ color: "var(--error)" }}>{error}</p>}
      </div>
      <form onSubmit={submit} style={{ display: "flex", gap: 8, paddingTop: 8, borderTop: "1px solid var(--border)" }}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={streaming}
          placeholder={streaming ? "응답 생성 중…" : "답변을 입력하세요"}
          style={{ flex: 1, padding: 10, border: "1px solid var(--border)", borderRadius: 8 }}
        />
        <button type="submit" disabled={streaming} style={{ padding: "10px 16px", background: "var(--accent)", color: "#fff", border: 0, borderRadius: 8 }}>
          전송
        </button>
      </form>
    </div>
  );
}
