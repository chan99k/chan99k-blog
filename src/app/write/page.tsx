import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import WriteApp from "@/components/editor/WriteApp";

export const metadata: Metadata = {
  title: "글쓰기",
  robots: { index: false, follow: false },
};

/**
 * 저작 어드민. `next dev`에서만 실제 에디터를 보여준다 - `next build`(production)에서는
 * 이 Server Component가 알림 문구만 렌더하고 `WriteApp`(클라이언트, fetch로 포스트
 * 데이터를 받는다)은 아예 렌더 트리에 들어가지 않는다. draft 포스트 데이터뿐 아니라
 * 에디터 코드 자체도 프로덕션 산출물에 실리지 않는다는 뜻이다 - src/lib/content.ts의
 * isVisible(NODE_ENV 분기)과 같은 패턴.
 *
 * 실제 데이터 접근은 이 UI가 아니라 로컬 서버(workers/interview/local/server.ts,
 * http://127.0.0.1:8788)의 owner 전용 라우트가 막는다 - 여기 분기는 production
 * 산출물에 아무것도 싣지 않기 위한 것이고, 로컬 dev 서버(:3000)에 쿠키 없이 들어와도
 * 이어지는 adminApi 호출이 401/404로 걸린다(ErrorNotice).
 */
export default function WritePage() {
  if (process.env.NODE_ENV !== "development") {
    return (
      <div className="mx-auto flex w-full max-w-[var(--width-content)] flex-1 flex-col items-center justify-center px-[var(--spacing-page-mobile)] py-24 text-center md:px-[var(--spacing-page)]">
        <p className="code-label mb-4">{"// write"}</p>
        <h1
          className="mb-3 text-section font-bold text-[var(--text-primary)]"
          style={{ fontFamily: "var(--font-heading)" }}
        >
          로컬에서만 쓸 수 있는 화면입니다
        </h1>
        <p className="text-body text-[var(--text-secondary)]">
          저작 어드민은 `npm run demo`로 띄운 로컬 서버(127.0.0.1:8788)에서만 동작합니다.
        </p>
        <p className="mt-2 text-body text-[var(--text-secondary)]">
          초대 채팅의 사용액과 기록은{" "}
          <Link href="/write/ops" className="underline underline-offset-4">
            운영 화면
          </Link>
          에서 봅니다.
        </p>
      </div>
    );
  }

  return (
    // useSearchParams를 쓰므로 정적 export에서 Suspense 경계가 필요하다 (frontend.md, /interview 와 같은 패턴)
    <Suspense fallback={null}>
      <WriteApp />
    </Suspense>
  );
}
