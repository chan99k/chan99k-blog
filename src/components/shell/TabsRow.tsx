"use client";

import { useSearchParams, useRouter, usePathname } from "next/navigation";

const TABS = [
  { key: "all", label: "전체" },
  { key: "project", label: "프로젝트별" },
  { key: "tag", label: "태그" },
] as const;

export type BlogListTab = (typeof TABS)[number]["key"];

/**
 * /blog 전용 탭 — 전체/프로젝트별/태그. 쿼리 파라미터(?view=)로 상태를 URL에
 * 반영한다(URL-driven) — 새 정적 라우트를 만들지 않고도(output: export 유지)
 * 뒤로가기·공유 링크가 탭 상태를 보존한다.
 */
export default function TabsRow() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const active = (searchParams.get("view") as BlogListTab) || "all";

  const setTab = (tab: BlogListTab) => {
    const params = new URLSearchParams(searchParams.toString());
    if (tab === "all") params.delete("view");
    else params.set("view", tab);
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  };

  return (
    <div
      role="tablist"
      aria-label="글 목록 보기"
      style={{
        display: "flex",
        gap: "4px",
        borderBottom: "1px solid var(--border-subtle)",
        marginBottom: "24px",
      }}
    >
      {TABS.map((tab) => {
        const isActive = active === tab.key;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => setTab(tab.key)}
            style={{
              fontFamily: "var(--font-heading)",
              fontSize: "13px",
              padding: "10px 14px",
              color: isActive ? "var(--accent)" : "var(--text-secondary)",
              borderBottom: isActive ? "2px solid var(--accent)" : "2px solid transparent",
              background: "transparent",
              cursor: "pointer",
              transition: "color 150ms ease",
            }}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
