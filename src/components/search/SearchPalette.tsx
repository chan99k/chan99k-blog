"use client";

/**
 * 커맨드 팔레트 검색 모달
 *
 * - 열기: Cmd+K / Ctrl+K, 또는 window CustomEvent "open-search" (SearchButton이 쏜다)
 * - /search-index.json은 처음 열 때만 lazy fetch (빈 타이핑 때마다 다시 받지 않음)
 * - 실제 매칭/점수 계산은 src/lib/search.ts의 순수 함수가 맡는다 — 여기서는 상태·접근성만
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useRouter } from "next/navigation";
import { search, type SearchDoc, type SearchHit } from "@/lib/search";

const OPEN_EVENT = "open-search";
const RECENT_KEY = "search-recent";
const RECENT_LIMIT = 5;
const DEBOUNCE_MS = 200;
const RESULT_LIMIT = 20;

/** localStorage는 private window·차단 상태에서 던질 수 있다 — 항상 try/catch로 감싼다 */
function readRecent(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function writeRecent(queries: string[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(queries.slice(0, RECENT_LIMIT)));
  } catch {
    // 저장 실패는 조용히 무시한다 — 최근 검색어는 편의 기능일 뿐이다
  }
}

/** [start, end) 구간들을 하이라이트 <mark>로 감싸 렌더링한다 */
function renderHighlighted(text: string, ranges: ReadonlyArray<[number, number]>) {
  if (ranges.length === 0 || text.length === 0) return text;

  const nodes: React.ReactNode[] = [];
  let cursor = 0;
  ranges.forEach(([start, end], i) => {
    if (start > cursor) nodes.push(text.slice(cursor, start));
    nodes.push(
      <mark
        key={`${start}-${end}-${i}`}
        className="rounded-sm bg-[var(--accent)]/20 text-[var(--accent)]"
        style={{ fontStyle: "normal" }}
      >
        {text.slice(start, end)}
      </mark>,
    );
    cursor = end;
  });
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

const KIND_LABEL: Record<SearchDoc["kind"], string> = {
  post: "글",
  project: "프로젝트",
};

export default function SearchPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [index, setIndex] = useState<SearchDoc[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setDebouncedQuery("");
    setActiveIndex(0);
    // 포커스 복귀 — 모달을 열기 전 포커스가 있던 요소로 되돌린다
    previousFocusRef.current?.focus();
  }, []);

  // ── 열기 트리거: Cmd+K / Ctrl+K, window CustomEvent ──
  useEffect(() => {
    const handleKeydown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((current) => !current);
      }
    };
    const handleOpenEvent = () => setOpen(true);

    window.addEventListener("keydown", handleKeydown);
    window.addEventListener(OPEN_EVENT, handleOpenEvent);
    return () => {
      window.removeEventListener("keydown", handleKeydown);
      window.removeEventListener(OPEN_EVENT, handleOpenEvent);
    };
  }, []);

  // ── 열릴 때: 포커스 저장/이동, 바디 스크롤 잠금, 최근 검색어 로드, 인덱스 lazy fetch ──
  useEffect(() => {
    if (!open) return;

    previousFocusRef.current = document.activeElement as HTMLElement | null;
    // 모달이 열릴 때 1회, localStorage에서 최근 검색어를 동기화하는 의도된 단발성 재렌더
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRecent(readRecent());
    document.body.style.overflow = "hidden";

    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 0);

    if (index === null && !loading) {
      setLoading(true);
      setLoadError(false);
      fetch("/search-index.json")
        .then((res) => {
          if (!res.ok) throw new Error(`search-index fetch failed: ${res.status}`);
          return res.json();
        })
        .then((data: SearchDoc[]) => setIndex(data))
        .catch(() => setLoadError(true))
        .finally(() => setLoading(false));
    }

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = "";
    };
    // index/loading은 이 effect 안에서 조건으로만 쓰이고, 열릴 때 1회만 실행하면 된다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // ── Esc로 닫기 (전역) ──
  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", handleEsc);
    return () => document.removeEventListener("keydown", handleEsc);
  }, [open, close]);

  // ── 디바운스 ──
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  const hits: SearchHit[] = useMemo(() => {
    if (!index || debouncedQuery.trim().length === 0) return [];
    return search(index, debouncedQuery, RESULT_LIMIT);
  }, [index, debouncedQuery]);

  const postHits = useMemo(() => hits.filter((h) => h.doc.kind === "post"), [hits]);
  const projectHits = useMemo(() => hits.filter((h) => h.doc.kind === "project"), [hits]);
  const orderedHits = useMemo(() => [...postHits, ...projectHits], [postHits, projectHits]);

  useEffect(() => {
    // 질의가 바뀌면 활성 항목을 첫 결과로 되돌리는 의도된 단발성 재렌더
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setActiveIndex(0);
  }, [debouncedQuery]);

  const commit = useCallback(
    (hit: SearchHit) => {
      const trimmed = query.trim();
      if (trimmed.length > 0) {
        const nextRecent = [trimmed, ...recent.filter((q) => q !== trimmed)].slice(0, RECENT_LIMIT);
        writeRecent(nextRecent);
      }
      close();
      router.push(hit.doc.url);
    },
    [query, recent, close, router],
  );

  const handleKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLInputElement>) => {
      if (orderedHits.length === 0) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % orderedHits.length);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) => (i - 1 + orderedHits.length) % orderedHits.length);
      } else if (e.key === "Enter") {
        e.preventDefault();
        const hit = orderedHits[activeIndex];
        if (hit) commit(hit);
      }
    },
    [orderedHits, activeIndex, commit],
  );

  // ── 포커스 트랩: Tab이 다이얼로그 밖으로 못 나가게 ──
  const handleTrapKeyDown = useCallback((e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab" || !dialogRef.current) return;
    const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
      'input, button, a[href], [tabindex]:not([tabindex="-1"])',
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }, []);

  if (!open) return null;

  const activeHit = orderedHits[activeIndex];
  const trimmedQuery = query.trim();

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center bg-black/50 sm:pt-[12vh]"
      onClick={close}
      aria-hidden={false}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="사이트 검색"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleTrapKeyDown}
        className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-surface)] shadow-lg sm:h-auto sm:max-h-[70vh] sm:w-full sm:max-w-[560px] sm:rounded-lg"
      >
        {/* 입력 영역 */}
        <div className="flex items-center gap-3 border-b border-[var(--border)] px-4 py-3">
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="var(--text-muted)"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <circle cx="11" cy="11" r="7" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <label htmlFor="search-palette-input" className="sr-only">
            글과 프로젝트 검색
          </label>
          <input
            ref={inputRef}
            id="search-palette-input"
            type="text"
            role="combobox"
            aria-expanded={orderedHits.length > 0}
            aria-controls="search-palette-listbox"
            aria-activedescendant={activeHit ? `search-hit-${activeHit.doc.kind}-${activeHit.doc.slug}` : undefined}
            autoComplete="off"
            placeholder="글과 프로젝트 검색… (⌘K)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            className="flex-1 bg-transparent text-body text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
            style={{ fontFamily: "var(--font-body)" }}
          />
          <button
            type="button"
            onClick={close}
            aria-label="검색 닫기"
            className="shrink-0 rounded-sm px-2 py-1 text-meta text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            style={{ fontFamily: "var(--font-code)" }}
          >
            Esc
          </button>
        </div>

        {/* 결과 영역 */}
        <div className="flex-1 overflow-y-auto p-2" id="search-palette-listbox" role="listbox" aria-label="검색 결과">
          {trimmedQuery.length === 0 && (
            <RecentSearches recent={recent} onPick={(q) => setQuery(q)} />
          )}

          {trimmedQuery.length > 0 && loading && (
            <p className="px-3 py-6 text-center text-body text-[var(--text-secondary)]">검색 인덱스를 불러오는 중…</p>
          )}

          {trimmedQuery.length > 0 && !loading && loadError && (
            <p className="px-3 py-6 text-center text-body text-[var(--text-secondary)]">
              검색 인덱스를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
            </p>
          )}

          {trimmedQuery.length > 0 && !loading && !loadError && orderedHits.length === 0 && (
            <p className="px-3 py-6 text-center text-body text-[var(--text-secondary)]">
              &ldquo;{trimmedQuery}&rdquo;에 대한 결과가 없습니다.
            </p>
          )}

          {postHits.length > 0 && (
            <ResultGroup
              label={KIND_LABEL.post}
              hits={postHits}
              orderedHits={orderedHits}
              activeIndex={activeIndex}
              onHover={setActiveIndex}
              onCommit={commit}
            />
          )}
          {projectHits.length > 0 && (
            <ResultGroup
              label={KIND_LABEL.project}
              hits={projectHits}
              orderedHits={orderedHits}
              activeIndex={activeIndex}
              onHover={setActiveIndex}
              onCommit={commit}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function RecentSearches({ recent, onPick }: { recent: string[]; onPick: (q: string) => void }) {
  if (recent.length === 0) {
    return (
      <p className="px-3 py-6 text-center text-body text-[var(--text-secondary)]">
        검색어를 입력하세요.
      </p>
    );
  }
  return (
    <div className="px-3 py-2">
      <p
        className="mb-2 text-meta uppercase tracking-[0.08em] text-[var(--text-muted)]"
        style={{ fontFamily: "var(--font-heading)" }}
      >
        최근 검색
      </p>
      <div className="flex flex-wrap gap-2">
        {recent.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => onPick(q)}
            className="rounded-sm border border-[var(--border)] px-2 py-1 text-meta text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
            style={{ fontFamily: "var(--font-code)" }}
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}

function ResultGroup({
  label,
  hits,
  orderedHits,
  activeIndex,
  onHover,
  onCommit,
}: {
  label: string;
  hits: SearchHit[];
  orderedHits: SearchHit[];
  activeIndex: number;
  onHover: (index: number) => void;
  onCommit: (hit: SearchHit) => void;
}) {
  return (
    <div className="mb-2">
      <p
        className="px-3 py-1 text-meta uppercase tracking-[0.08em] text-[var(--text-muted)]"
        style={{ fontFamily: "var(--font-heading)" }}
      >
        {label}
      </p>
      <ul>
        {hits.map((hit) => {
          const flatIndex = orderedHits.indexOf(hit);
          const isActive = flatIndex === activeIndex;
          return (
            <li key={`${hit.doc.kind}-${hit.doc.slug}`}>
              <button
                type="button"
                id={`search-hit-${hit.doc.kind}-${hit.doc.slug}`}
                role="option"
                aria-selected={isActive}
                onMouseEnter={() => onHover(flatIndex)}
                onClick={() => onCommit(hit)}
                className="block w-full rounded-md px-3 py-2 text-left transition-colors"
                style={{
                  background: isActive ? "var(--bg-subtle)" : "transparent",
                }}
              >
                <div className="flex items-center gap-2">
                  <span
                    className="text-body font-bold text-[var(--text-primary)]"
                    style={{ fontFamily: "var(--font-heading)" }}
                  >
                    {renderHighlighted(hit.doc.title, hit.titleRanges)}
                  </span>
                  {hit.doc.category && (
                    <span
                      className="rounded-sm border border-[var(--accent)] px-1.5 py-0.5 text-meta uppercase tracking-[0.08em] text-[var(--accent)]"
                      style={{ fontFamily: "var(--font-code)" }}
                    >
                      {hit.doc.category}
                    </span>
                  )}
                  {hit.doc.isDraft && (
                    <span
                      className="rounded-sm border border-[var(--text-muted)] px-1.5 py-0.5 text-meta uppercase tracking-[0.08em] text-[var(--text-muted)]"
                      style={{ fontFamily: "var(--font-code)" }}
                    >
                      초안
                    </span>
                  )}
                </div>
                {hit.snippet && (
                  <p className="mt-1 line-clamp-2 text-meta text-[var(--text-secondary)]">
                    {renderHighlighted(hit.snippet, hit.snippetRanges)}
                  </p>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * ⌘K 아이콘 버튼. window에 "open-search" CustomEvent를 쏘아 SearchPalette를 연다
 * (Nav 등에 직접 import해서 배치).
 */
export function SearchButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new CustomEvent(OPEN_EVENT))}
      aria-label="검색 열기 (⌘K)"
      title="검색 (⌘K)"
      className={
        className ??
        "flex items-center gap-2 rounded-sm border border-[var(--border)] px-3 py-1.5 text-meta text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
      }
      style={{ fontFamily: "var(--font-heading)" }}
    >
      <svg
        aria-hidden="true"
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      >
        <circle cx="11" cy="11" r="7" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" />
      </svg>
      <span>검색</span>
      <span className="text-[var(--text-muted)]">⌘K</span>
    </button>
  );
}
