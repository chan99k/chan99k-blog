"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { useState, useEffect } from "react";
import Logo from "./Logo";
import { useTheme } from "./ThemeProvider";

export default function Nav() {
  const pathname = usePathname();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const { theme, setTheme } = useTheme();

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : theme === "dark" ? "system" : "light";
    setTheme(next);
  };

  const ThemeIcon = () => {
    if (theme === "dark") {
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      );
    }
    if (theme === "system") {
      return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
          <line x1="8" y1="21" x2="16" y2="21" />
          <line x1="12" y1="17" x2="12" y2="21" />
        </svg>
      );
    }
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="5" />
        <line x1="12" y1="1" x2="12" y2="3" />
        <line x1="12" y1="21" x2="12" y2="23" />
        <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
        <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
        <line x1="1" y1="12" x2="3" y2="12" />
        <line x1="21" y1="12" x2="23" y2="12" />
        <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
        <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
      </svg>
    );
  };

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
    { href: "/about", label: "about" },
  ];

  const isActive = (href: string) => {
    if (href === "/blog") {
      return pathname === "/" || pathname === "/blog" || pathname.startsWith("/blog/");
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
          <button
            onClick={toggleTheme}
            aria-label={`Theme: ${theme}`}
            style={{
              background: "transparent",
              border: "none",
              cursor: "pointer",
              padding: "6px",
              color: "var(--text-secondary)",
              transition: "color 150ms ease",
              display: "flex",
              alignItems: "center",
            }}
            onMouseEnter={(e) => { e.currentTarget.style.color = "var(--text-primary)"; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = "var(--text-secondary)"; }}
          >
            <ThemeIcon />
          </button>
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

          <button
            onClick={toggleTheme}
            style={{
              fontFamily: "var(--font-heading)",
              fontSize: "16px",
              fontWeight: 400,
              color: "var(--text-secondary)",
              padding: "16px 24px",
              borderRadius: "8px",
              background: "transparent",
              border: "none",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: "12px",
              transition: "background 100ms ease, color 150ms ease",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = "var(--bg-subtle)";
              e.currentTarget.style.color = "var(--text-primary)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = "transparent";
              e.currentTarget.style.color = "var(--text-secondary)";
            }}
          >
            <ThemeIcon />
            {theme === "light" ? "Light" : theme === "dark" ? "Dark" : "System"}
          </button>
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
