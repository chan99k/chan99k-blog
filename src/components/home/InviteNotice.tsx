"use client";

import { useEffect, useState } from "react";
import { fetchChatStatus } from "@/lib/chatApi";
import { messageFor, verifyInvite } from "@/lib/interviewApi";
import { inviteChat } from "@/components/chat/useInviteChat";

type State =
  | { kind: "none" }
  | { kind: "checking" }
  | { kind: "accepted"; chatOpen: boolean }
  | { kind: "rejected"; message: string };

/**
 * 초대 링크(`/?invite=<토큰>`)로 들어온 사람에게 보여 주는 안내.
 *
 * 초대 링크는 면접을 열지 않는다(ADR-045 결정 1). 여는 것은 질문 채팅이다. 링크를 확인하고(방문 기록과 쿠키는
 * 예전처럼 남는다) 채팅이 켜져 있는지 물어 안내를 고른다. 채팅은 기능 플래그(CHAT_ENABLED)로 열리므로, 꺼져 있으면
 * 준비 중이라고 안내한다. 주소 형태를 유지하는 이유: 이미 나간 링크가 채팅이 열린 날 그대로 쓰여야 한다.
 */
export default function InviteNotice() {
  const [state, setState] = useState<State>({ kind: "none" });

  useEffect(() => {
    const invite = new URLSearchParams(window.location.search).get("invite");
    if (!invite) return;
    // 토큰을 읽었으면 주소에서 바로 지운다. 남겨 두면 스크린샷·공유로 새어 나간다
    window.history.replaceState({}, "", window.location.pathname);
    // cleanup 으로 결과를 버리지 않는다. 개발 모드(StrictMode)는 effect 를 두 번 돌리는데,
    // 첫 실행이 토큰을 지우므로 둘째 실행은 할 일이 없다. 첫 실행의 결과를 버리면 화면이
    // "확인하는 중"에 멈춘다. 이 컴포넌트는 첫 화면에 한 번 뜨고, 사라진 뒤의 setState 는 무해하다
    void (async () => {
      setState({ kind: "checking" });
      try {
        await verifyInvite(invite);
        // 채팅바가 기억한 익명 판정(선택 첨부의 probe)을 지운다. 새 쿠키로 다시 읽게 한다
        inviteChat().inviteVerified();
        // 방금 받은 쿠키로 묻는다. 꺼져 있거나 읽지 못하면 준비 중 안내로 둔다
        const status = await fetchChatStatus((input, init) => fetch(input, init));
        setState({ kind: "accepted", chatOpen: status.ok });
      } catch (e) {
        setState({ kind: "rejected", message: messageFor(e) });
      }
    })();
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
          {state.chatOpen ? (
            <p className="mt-2">
              화면 아래의 입력창에 궁금한 점을 문장으로 적어 보내 주세요. 공개된 글과 프로젝트 소개로
              답하고, 답마다 근거가 된 글과 문단을 함께 보여 드립니다. 첫 질문 전에 해외 전송과 이용
              기록에 관한 동의를 받습니다.
            </p>
          ) : (
            <p className="mt-2">
              이 링크로 쓰실 질문 채팅을 준비하고 있습니다. 채팅이 열리면 같은 링크로 들어와
              궁금한 점을 물어보실 수 있습니다. 그동안은 아래의 프로젝트와 글을 둘러보시고,
              화면 아래의 입력창에서 낱말로 찾아보실 수 있습니다.
            </p>
          )}
        </>
      ) : null}
      {state.kind === "rejected" ? <p>{state.message}</p> : null}
    </div>
  );
}
