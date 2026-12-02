"use client";

import { useEffect, useState } from "react";
import { messageFor, verifyInvite } from "@/lib/interviewApi";

type State =
  | { kind: "none" }
  | { kind: "checking" }
  | { kind: "accepted" }
  | { kind: "rejected"; message: string };

/**
 * 초대 링크(`/?invite=<토큰>`)로 들어온 사람에게 보여 주는 안내.
 *
 * 초대 링크는 면접을 열지 않는다(ADR-045 결정 1). 여는 것은 질문 채팅이고 그 채팅은 아직
 * 없다. 그래서 지금은 링크를 확인하고(방문 기록과 쿠키는 예전처럼 남는다) 안내만 한다.
 * 주소 형태를 유지하는 이유: 이미 나간 링크가 채팅이 열린 날 그대로 쓰여야 한다.
 */
export default function InviteNotice() {
  const [state, setState] = useState<State>({ kind: "none" });

  useEffect(() => {
    const invite = new URLSearchParams(window.location.search).get("invite");
    if (!invite) return;
    let live = true;
    // 토큰을 읽었으면 주소에서 바로 지운다. 남겨 두면 스크린샷·공유로 새어 나간다
    window.history.replaceState({}, "", window.location.pathname);
    void (async () => {
      setState({ kind: "checking" });
      try {
        await verifyInvite(invite);
        if (live) setState({ kind: "accepted" });
      } catch (e) {
        if (live) setState({ kind: "rejected", message: messageFor(e) });
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  if (state.kind === "none") return null;

  return (
    <div
      role="status"
      className="mb-10 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-6 text-body leading-relaxed text-[var(--text-secondary)]"
      style={{ fontFamily: "var(--font-body)", wordBreak: "keep-all" }}
    >
      {state.kind === "checking" ? <p>초대 링크를 확인하는 중입니다…</p> : null}
      {state.kind === "accepted" ? (
        <>
          <p className="font-bold text-[var(--text-primary)]">초대 링크를 확인했습니다.</p>
          <p className="mt-2">
            이 링크로 쓰실 질문 채팅을 준비하고 있습니다. 채팅이 열리면 같은 링크로 들어와
            궁금한 점을 물어보실 수 있습니다. 그동안은 아래의 글과 프로젝트를 둘러봐 주세요.
          </p>
        </>
      ) : null}
      {state.kind === "rejected" ? <p>{state.message}</p> : null}
    </div>
  );
}
