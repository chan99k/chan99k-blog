import type { Metadata } from "next";

/**
 * 저작 어드민 자리. 레일의 "글쓰기" 링크(dev 전용 렌더)가 가리키는 대상이
 * 아직 없어 404로 떨어지면 안 되므로 자리만 잡아 둔다 — 실제 에디터는
 * 범위 밖(이번 작업은 앱 셸·목록 UI).
 */
export const metadata: Metadata = {
  title: "글쓰기",
  robots: { index: false, follow: false },
};

export default function WritePage() {
  return (
    <div className="mx-auto flex w-full max-w-[var(--width-content)] flex-1 flex-col items-center justify-center px-[var(--spacing-page-mobile)] py-24 text-center md:px-[var(--spacing-page)]">
      <p className="code-label mb-4">{"// write"}</p>
      <h1
        className="mb-3 text-section font-bold text-[var(--text-primary)]"
        style={{ fontFamily: "var(--font-heading)" }}
      >
        저작 어드민은 아직 없습니다
      </h1>
      <p className="text-body text-[var(--text-secondary)]">
        지금은 콘텐츠를 `content/posts`에 직접 작성합니다. 이 화면은 자리만 잡아 둔 것입니다.
      </p>
    </div>
  );
}
