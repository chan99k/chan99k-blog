"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { HistoryIcon, InterviewIcon, ProfileIcon, ReviewIcon, WriteIcon } from "./icons";
import { useDismiss } from "./useDismiss";
import { useOwnerHint } from "./useOwnerHint";

/**
 * 소유자 메뉴. 레일 맨 아래 사용자 아이콘에 묶는다(C9K-398 결정 7).
 *
 * 로그인한 소유자의 브라우저에만 나타난다(useOwnerHint). 익명 방문자의 화면에는 아이콘도 없다.
 * 관리 기능이라 아이콘과 이름을 함께 적는다. 지금 있는 화면만 넣는다. 글쓰기(`/write`)는
 * 배포된 워커에서 동작하지 않아 개발 환경에서만 보인다.
 */
export default function OwnerMenu() {
  const owner = useOwnerHint();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), [rootRef], { aboveChat: true });

  if (!owner) return null;

  const isDev = process.env.NODE_ENV === "development";
  const items = [
    { href: "/interview", label: "모의 면접", icon: <InterviewIcon /> },
    // 승인(조각 7b). 면접 답변에서 뽑은 표현 후보를 승인한다. 순서는 C9K-418 결정 8 을 따른다
    { href: "/interview/review", label: "승인", icon: <ReviewIcon /> },
    // 면접 기록(C9K-418 결정 8). 지난 면접의 대화와 리포트를 다시 읽는 화면이다
    { href: "/interview/history", label: "면접 기록", icon: <HistoryIcon /> },
    ...(isDev ? [{ href: "/write", label: "글쓰기", icon: <WriteIcon /> }] : []),
  ];

  return (
    <div ref={rootRef} style={{ position: "relative" }}>
      <button
        type="button"
        className="shell-rail-icon"
        aria-label="소유자 메뉴"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <ProfileIcon />
        {!open && (
          <span className="shell-tooltip" role="tooltip">
            소유자 메뉴
          </span>
        )}
      </button>

      {open && (
        <div role="menu" aria-label="소유자 메뉴" className="shell-owner-menu">
          <span className="shell-section-label">{"// 소유자"}</span>
          {items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              role="menuitem"
              className="shell-owner-item"
              onClick={() => setOpen(false)}
            >
              {item.icon}
              <span>{item.label}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
