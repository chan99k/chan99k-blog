"use client";

import { useSyncExternalStore } from "react";
import { createInviteChat, INITIAL_STATE, type InviteChat, type InviteChatState } from "@/lib/inviteChat";
import { appendChat, chatHistory, failChat, finishChat, startChat } from "./conversationStore";

/**
 * 초대 채팅의 흐름(lib/inviteChat.ts)을 채팅바에 잇는다. 한 탭에 하나다(대화 저장소처럼 모듈에 둔다).
 * 서버 호출은 lib/chatApi.ts 만 한다. 이 파일과 채팅바 컴포넌트는 주소를 들고 있지 않다(chatbar.test.ts 가 검사한다).
 */
let chat: InviteChat | null = null;

export function inviteChat(): InviteChat {
  if (!chat) {
    chat = createInviteChat({
      fetchFn: (input, init) => fetch(input, init),
      conversation: { start: startChat, append: appendChat, finish: finishChat, fail: failChat, history: chatHistory },
    });
  }
  return chat;
}

const subscribe = (listener: () => void) => inviteChat().subscribe(listener);
const getSnapshot = () => inviteChat().getState();
const getServerSnapshot = () => INITIAL_STATE;

export function useInviteChat(): InviteChatState {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
