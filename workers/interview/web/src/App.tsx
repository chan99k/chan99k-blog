import { useState, useEffect } from "react";
import { KeyGate } from "./screens/KeyGate";
import { Chat } from "./screens/Chat";
import { loadKey, clearKey } from "./lib/keyStore";
import { verify, createSession } from "./api/client";

type Phase = "checking" | "gate" | "chat";

// View Transitions API 헬퍼 — 지원 브라우저에서 매끄러운 grow, 미지원 브라우저는 즉시 전환
function transitionTo(update: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => void };
  if (doc.startViewTransition) {
    doc.startViewTransition(update);
  } else {
    update();
  }
}

export default function App() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [sessionId, setSessionId] = useState<string | null>(null);

  // 저장된 키가 있으면 자동 진입 시도(owner 무마찰). 무효 키는 정리 후 게이트로.
  useEffect(() => {
    const stored = loadKey();
    if (!stored) {
      setPhase("gate");
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        await verify(stored);
        const { sessionId } = await createSession();
        if (cancelled) return;
        setSessionId(sessionId);
        transitionTo(() => setPhase("chat"));
      } catch {
        clearKey();
        if (!cancelled) setPhase("gate");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 진입 프레임 — 블로그 CTA와 pixel-match, Chat 컴포저와 동일 view-transition-name
  if (phase === "checking") {
    return (
      <div className="entry-frame">
        <p className="code-label">{"// start_interview()"}</p>
        <div style={{ fontSize: "1rem", lineHeight: 1.75, color: "var(--text-primary)" }}>
          AI 모의면접 시작하기
        </div>
      </div>
    );
  }

  if (phase === "chat" && sessionId) return <Chat sessionId={sessionId} />;

  return (
    <KeyGate
      onEnter={(id) => {
        setSessionId(id);
        transitionTo(() => setPhase("chat"));
      }}
    />
  );
}
