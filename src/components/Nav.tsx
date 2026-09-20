"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { useState, useEffect } from "react";
import Logo from "./Logo";
import ThemeToggle from "./ThemeToggle";

export default function Nav() {
  const pathname = usePathname();
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  useEffect(() => {
    if (isMenuOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [isMenuOpen]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isMenuOpen) {
        setIsMenuOpen(false);
      }
    };
    document.addEventListener("keydown", handleEsc);
    return () => document.removeEventListener("keydown", handleEsc);
  }, [isMenuOpen]);

  const navLinks = [
    { href: "/blog", label: "blog" },
    { href: "/projects", label: "projects" },
    { href: "/about-me", label: "about-me" },
  ];

  const isActive = (href: string) => {
    if (href === "/blog") {
      // 루트는 더 이상 글 목록이 아니라 면접 진입 화면이다 —
      // "/"를 blog의 활성 상태로 치면 면접 화면에서 blog가 켜져 보인다.
      return pathname === "/blog" || pathname.startsWith("/blog/");
    }
    return pathname.startsWith(href);
  };

  return (
    <nav
      role="navigation"
      aria-label="Primary navigation"
      style={{
        position: "sticky",
        top: 0,
        zIndex: 50,
        height: "56px",
        background: "var(--bg-surface)",
        backdropFilter: "blur(8px)",
        borderBottom: "1px solid var(--border-subtle)",
      }}
    >
      <div
        style={{
          height: "100%",
          maxWidth: "var(--width-wide)",
          margin: "0 auto",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 48px",
        }}
      >
        <Logo size="nav" />

        {/* 데스크탑 메뉴 (>=768px) */}
        <div
          style={{
            display: "none",
            gap: "32px",
            alignItems: "center",
          }}
          className="desktop-nav"
        >
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={isActive(link.href) ? "page" : undefined}
              style={{
                fontFamily: "var(--font-heading)",
                fontSize: "13px",
                fontWeight: 400,
                color: isActive(link.href)
                  ? "var(--accent)"
                  : "var(--text-secondary)",
                transition: "color 150ms ease",
              }}
              onMouseEnter={(e) => {
                if (!isActive(link.href)) {
                  e.currentTarget.style.color = "var(--text-primary)";
                }
              }}
              onMouseLeave={(e) => {
                if (!isActive(link.href)) {
                  e.currentTarget.style.color = "var(--text-secondary)";
                }
              }}
            >
              {link.label}
            </Link>
          ))}
          <ThemeToggle />
        </div>

        {/* 모바일 햄버거 버튼 (<768px) */}
        <button
          onClick={() => setIsMenuOpen(true)}
          aria-label="Open menu"
          aria-expanded={isMenuOpen}
          className="mobile-menu-trigger"
          style={{
            display: "none",
            background: "transparent",
            border: "none",
            cursor: "pointer",
            padding: "8px",
          }}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            style={{ color: "var(--text-primary)" }}
          >
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>
      </div>

      {/* 모바일 드로어 오버레이 */}
      {isMenuOpen && (
        <div
          onClick={() => setIsMenuOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.5)",
            zIndex: 60,
          }}
          aria-hidden="true"
        />
      )}

      {/* 모바일 드로어 */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Mobile menu"
        style={{
          position: "fixed",
          top: 0,
          right: 0,
          bottom: 0,
          width: "280px",
          background: "var(--bg-surface)",
          zIndex: 70,
          transform: isMenuOpen ? "translateX(0)" : "translateX(280px)",
          transition: "transform 250ms cubic-bezier(0.4, 0, 0.2, 1)",
          display: "flex",
          flexDirection: "column",
          padding: "24px",
        }}
      >
        {/* 닫기 버튼 */}
        <button
          onClick={() => setIsMenuOpen(false)}
          aria-label="Close menu"
          style={{
            alignSelf: "flex-end",
            background: "transparent",
            border: "none",
            cursor: "pointer",
            padding: "8px",
            marginBottom: "24px",
          }}
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            style={{ color: "var(--text-primary)" }}
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        {/* 모바일 링크 */}
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => setIsMenuOpen(false)}
              aria-current={isActive(link.href) ? "page" : undefined}
              style={{
                fontFamily: "var(--font-heading)",
                fontSize: "16px",
                fontWeight: 400,
                color: isActive(link.href)
                  ? "var(--accent)"
                  : "var(--text-secondary)",
                padding: "16px 24px",
                borderRadius: "8px",
                transition: "background 100ms ease, color 150ms ease",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = "var(--bg-subtle)";
                if (!isActive(link.href)) {
                  e.currentTarget.style.color = "var(--text-primary)";
                }
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = "transparent";
                if (!isActive(link.href)) {
                  e.currentTarget.style.color = "var(--text-secondary)";
                }
              }}
            >
              {link.label}
            </Link>
          ))}

          {/* 모바일 테마 토글 */}
          <div style={{ padding: "16px 24px" }}>
            <ThemeToggle />
          </div>
        </div>
      </div>

      <style jsx>{`
        @media (min-width: 768px) {
          .desktop-nav {
            display: flex !important;
          }
          .mobile-menu-trigger {
            display: none !important;
          }
        }
        @media (max-width: 767px) {
          .desktop-nav {
            display: none !important;
          }
          .mobile-menu-trigger {
            display: block !important;
          }
          nav > div {
            padding: 0 24px !important;
          }
        }

        :global(a:focus-visible),
        :global(button:focus-visible) {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
        }
      `}</style>
    </nav>
  );
}
