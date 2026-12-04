/**
 * 초대 채팅 부품의 렌더링. 렌더 도구(RTL) 없이 react-dom/server 로 마크업을 만들어 본다(node 환경).
 * 상호작용(체크, 클릭)은 lib/inviteChat.test.ts 가 흐름으로 검사하고, 여기서는 무엇이 그려지는지만 본다.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CONSENT_TEXT } from "@interview-domain/chat/Consent";
import { ANSWER } from "@/lib/__fixtures__/chat";
import type { ChatAnswer } from "@/lib/chatApi";
import { MODEL_ANSWER_LABEL } from "@/lib/faq";
import ChatAnswerView from "./ChatAnswerView";
import ConsentPanel, { CONSENT_HEADING, PRIVACY_PATH } from "./ConsentPanel";
import type { ChatMessage } from "./conversationStore";

const message = (over: Partial<ChatMessage>): ChatMessage => ({
  kind: "chat",
  key: "m1",
  question: "배포는 어떻게 하나요?",
  phase: "done",
  text: "",
  answer: ANSWER as ChatAnswer,
  error: "",
  ...over,
});

const render = (msg: ChatMessage, canSuggest?: (id: string) => boolean) =>
  renderToStaticMarkup(createElement(ChatAnswerView, { message: msg, onSuggest: () => undefined, canSuggest }));

describe("모델 답", () => {
  it("글 안의 번호 칩과 출처 묶음을 그린다. 칩의 이름에 글 제목과 섹션이 있다", () => {
    const html = render(message({}));
    expect(html).toContain(MODEL_ANSWER_LABEL);
    expect(html).toContain("배포는 로컬에서 명시적으로 합니다.");
    expect(html).toContain('class="chat-cite"');
    expect(html).toContain('aria-label="출처 1, 배포 전환기, 왜 바꿨나"');
    expect(html).toContain('aria-label="출처 묶음"');
    expect(html).toContain("배포 전환기");
  });

  it("프로젝트 카드는 사이트 안 주소일 때만 링크로, 알림 줄과 제안은 그대로 그린다", () => {
    const answer: ChatAnswer = {
      v: 1,
      answered: true,
      parts: [
        { kind: "text", blocks: [[{ t: "text", v: "답" }]] },
        { kind: "projectCard", slug: "giftify", title: "Giftify", summary: "선물 펀딩", url: "/projects/giftify" },
        { kind: "projectCard", slug: "evil", title: "밖", summary: "", url: "//evil.example" },
        { kind: "notice", code: "uncited", text: "이 답에는 출처가 없습니다." },
        { kind: "suggestions", items: [{ id: "tech", question: "기술 선택의 이유는?" }, { id: "gone", question: "사라진 질문" }] },
      ],
    };
    const html = render(message({ answer }), (id) => id === "tech");
    expect(html).toContain('href="/projects/giftify"');
    expect(html).not.toContain("evil.example");
    expect(html).toContain("이 답에는 출처가 없습니다.");
    expect(html).toContain("기술 선택의 이유는?");
    expect(html).not.toContain("사라진 질문");
  });

  it("모양이 틀린 부품이 섞여 와도 죽지 않고 그 부품만 그리지 않는다", () => {
    const broken = {
      v: 1,
      answered: true,
      parts: [
        { kind: "text", blocks: "글자" },
        { kind: "reportCard", items: null },
        { kind: "notice", text: "남는 알림" },
      ],
    } as unknown as ChatAnswer;
    let html = "";
    expect(() => (html = render(message({ answer: broken })))).not.toThrow();
    expect(html).toContain("남는 알림");
  });

  it("흘러오는 동안은 검증 전 글자를 칩 없이 보이고, 실패하면 실패 문구만 남긴다", () => {
    const streaming = render(message({ phase: "streaming", text: "첫 문단\n\n둘째 문단", answer: null }));
    expect(streaming).toContain('aria-busy="true"');
    expect(streaming).toContain("첫 문단");
    expect(streaming).not.toContain("chat-cite");
    expect(render(message({ phase: "streaming", text: "", answer: null }))).toContain("답을 만드는 중입니다");

    const failed = render(message({ phase: "failed", answer: null, error: "이번 달 채팅 예산을 다 썼습니다" }));
    expect(failed).toContain('role="alert"');
    expect(failed).toContain("이번 달 채팅 예산을 다 썼습니다");
    expect(failed).not.toContain(MODEL_ANSWER_LABEL);
  });
});

describe("동의 판", () => {
  const consent = (given = { transfer: false, records: false }) => ({
    open: true,
    question: "배포는 어떻게 하나요?",
    given,
    sending: false,
    error: "",
  });
  const renderPanel = (c = consent()) =>
    renderToStaticMarkup(createElement(ConsentPanel, { consent: c, onConfirm: () => undefined, onCancel: () => undefined }));

  it("두 항목을 따로 체크하게 하고, 체크 전에는 보내기가 꺼져 있다", () => {
    const html = renderPanel();
    expect(html).toContain(CONSENT_HEADING);
    expect(html).toContain(CONSENT_TEXT.transfer);
    expect(html).toContain(CONSENT_TEXT.records);
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html).toMatch(/<button type="submit" class="chat-consent-submit" disabled="">/);
    expect(html).toContain(`href="${PRIVACY_PATH}"`);
    expect(html).toContain("배포는 어떻게 하나요?");
  });

  it("이미 동의한 항목은 체크된 채 잠겨 있다", () => {
    const html = renderPanel(consent({ transfer: true, records: false }));
    expect(html).toContain("이미 동의함");
    const transfer = html.match(/<input[^>]*name="transfer"[^>]*>/)?.[0] ?? "";
    expect(transfer).toContain('checked=""');
    expect(transfer).toContain('disabled=""');
    const records = html.match(/<input[^>]*name="records"[^>]*>/)?.[0] ?? "";
    expect(records).not.toContain('checked=""');
  });
});
