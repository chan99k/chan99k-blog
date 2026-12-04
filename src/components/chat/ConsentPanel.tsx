"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CONSENT_TEXT, type ConsentItem } from "@interview-domain/chat/Consent";
import type { ConsentState } from "@/lib/inviteChat";
import { dismissOnEscape, registerAboveChat } from "@/components/shell/escapeLayer";

export const PRIVACY_PATH = "/privacy";

/** 동의 판의 머리말. 항목 문구는 워커 도메인의 CONSENT_TEXT 하나에서 가져온다(워커와 화면이 같은 문장을 쓴다) */
export const CONSENT_HEADING = "질문하기 전에 두 가지를 확인해 주세요";
export const CONSENT_INTRO =
  "자유 질문은 공개된 글과 프로젝트 소개로만 답합니다. 두 항목에 모두 동의해야 질문을 보낼 수 있고, " +
  "동의하지 않아도 검색과 미리 쓴 답은 그대로 쓸 수 있습니다.";

const ITEMS: { item: ConsentItem; title: string }[] = [
  { item: "transfer", title: "해외 전송" },
  { item: "records", title: "이용 기록" },
];

/**
 * 첫 질문 전의 동의 판(ADR-045 결정 5). 두 항목을 따로 체크한다. 둘 다 체크해야 보내기가 켜진다.
 * 이미 동의한 항목은 체크된 채 잠겨 보인다(처음 동의한 시각이 서버의 증거라 다시 받지 않는다).
 *
 * 화면을 가두지 않는 판이다. 열리면 포커스가 제목으로 가고, Esc 나 "닫기"로 닫으면 입력 칸으로 돌아간다.
 * 바깥을 눌러도 닫지 않는다(입력 칸을 누르는 것만으로 붙잡아 둔 질문이 사라지지 않게).
 * 붙잡아 둔 질문은 동의를 보낸 뒤에야 서버로 간다.
 */
export default function ConsentPanel({
  consent,
  onConfirm,
  onCancel,
}: {
  consent: ConsentState;
  onConfirm: (items: ConsentItem[]) => void;
  onCancel: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  // 판이 열릴 때마다 새로 그려지므로(ChatBar 가 open 일 때만 그린다) 처음 값은 이미 동의한 항목이다
  const [checked, setChecked] = useState<Record<ConsentItem, boolean>>({ ...consent.given });

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  // 판은 대화창 위에 뜬 겹이다. 열려 있는 동안 ChatBar 의 capture 처리가 양보하고(registerAboveChat), Esc 는 이 판부터
  // 닫는다(C9K-454 의 순서, shell/escapeLayer.ts). 포커스가 판 밖(입력 칸)에 있어도 같다
  const cancelRef = useRef(onCancel);
  useEffect(() => {
    cancelRef.current = onCancel;
  });
  useEffect(() => {
    const unregister = registerAboveChat();
    const onKeyDown = (e: KeyboardEvent) => {
      dismissOnEscape(e, () => cancelRef.current());
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      unregister();
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const all = checked.transfer && checked.records;

  return (
    <section
      className="chat-consent"
      role="region"
      aria-labelledby="chat-consent-title"
    >
      <h2 id="chat-consent-title" ref={headingRef} tabIndex={-1} className="chat-consent-title">
        {CONSENT_HEADING}
      </h2>
      <p className="chat-consent-intro">{CONSENT_INTRO}</p>
      {consent.question && (
        <p className="chat-consent-question">
          <span className="sr-only">보낼 질문: </span>
          {consent.question}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!all || consent.sending) return;
          onConfirm(ITEMS.map(({ item }) => item));
        }}
      >
        <ul className="chat-consent-items">
          {ITEMS.map(({ item, title }) => (
            <li key={item}>
              <label className="chat-consent-item">
                <input
                  type="checkbox"
                  name={item}
                  checked={checked[item]}
                  disabled={consent.given[item] || consent.sending}
                  onChange={(e) => setChecked((prev) => ({ ...prev, [item]: e.target.checked }))}
                />
                <span>
                  <strong>
                    {title} 동의 (필수){consent.given[item] ? ", 이미 동의함" : ""}
                  </strong>
                  <span className="chat-consent-text">{CONSENT_TEXT[item]}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <p className="chat-consent-policy">
          자세한 내용과 삭제 요청 방법은{" "}
          <Link href={PRIVACY_PATH} target="_blank" rel="noopener">
            개인정보 처리방침
          </Link>
          에 있습니다.
        </p>
        {consent.error && (
          <p className="chat-consent-error" role="alert">
            {consent.error}
          </p>
        )}
        <div className="chat-consent-actions">
          <button type="button" className="chat-consent-cancel" onClick={onCancel}>
            닫기
          </button>
          <button type="submit" className="chat-consent-submit" disabled={!all || consent.sending}>
            {consent.sending ? "보내는 중…" : "동의하고 질문 보내기"}
          </button>
        </div>
      </form>
    </section>
  );
}
