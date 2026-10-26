"use client";

import { ApiError, isNotLocalServer, isUnauthorized } from "@/lib/adminApi";

/** 401/403/NOT_LOCAL_SERVER를 화면 전체 안내로 바꾼다. 나머지는 그대로 메시지만 보여준다 */
export default function ErrorNotice({ error }: { error: unknown }) {
  if (isNotLocalServer(error)) {
    return (
      <Notice title="로컬 서버가 아닙니다">
        <p>npm run demo 로 띄운 127.0.0.1:8788 에서 열어 주세요.</p>
      </Notice>
    );
  }

  if (isUnauthorized(error)) {
    return (
      <Notice title="접근 권한이 없습니다">
        <p>
          먼저{" "}
          <a href="/admin" style={{ color: "var(--accent)", textDecoration: "underline" }}>
            /admin
          </a>
          에 들어가 owner 쿠키를 받아 주세요.
        </p>
      </Notice>
    );
  }

  const message = error instanceof ApiError ? error.message : "알 수 없는 오류가 발생했습니다.";
  return (
    <Notice title="문제가 발생했습니다">
      <p>{message}</p>
    </Notice>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-[var(--width-narrow)] flex-col gap-3 py-24 text-center">
      <p className="code-label">{"// write"}</p>
      <h1
        className="text-post font-bold"
        style={{ fontFamily: "var(--font-heading)", color: "var(--text-primary)" }}
      >
        {title}
      </h1>
      <div className="text-body" style={{ color: "var(--text-secondary)" }}>
        {children}
      </div>
    </div>
  );
}
