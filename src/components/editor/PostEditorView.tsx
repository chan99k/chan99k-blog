"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ApiError,
  isEventsBroken,
  isStateMismatch,
  readPost,
  saveDraft,
  transitionPost,
  type PostEvent,
  type PostState,
  type TransitionCommand,
} from "@/lib/adminApi";
import { useShellIndex } from "@/components/shell/useShellIndex";
import { CATEGORIES, CATEGORY_LABELS, type Category } from "./categories";
import { isValidSlug, slugify } from "./slug";
import TagInput from "./TagInput";
import MarkdownToolbar, { handleTabIndent } from "./MarkdownToolbar";
import { StateActionsBar, EventHistorySection } from "./StatePanel";
import ErrorNotice from "./ErrorNotice";
import { recordNoticeFor } from "./mismatch";
import { scheduleAutoSave } from "./autosave";

const AUTOSAVE_DELAY_MS = 1500;
/** velite dev가 파일 변화를 집어 재빌드하고 Next dev가 핫리로드하기까지 여유를 둔다 */
const PREVIEW_RELOAD_DELAY_MS = 1400;

type Layout = "editor" | "split" | "preview";
type SaveStatus = "idle" | "saving" | "saved" | "error";

function validate(input: { slug: string; title: string; summary: string; tags: string[] }): string[] {
  const errors: string[] = [];
  if (!isValidSlug(input.slug)) errors.push("slug는 소문자, 숫자, 하이픈만 허용합니다");
  if (input.title.length < 1 || input.title.length > 100) errors.push("제목은 1~100자여야 합니다");
  if (input.summary.length < 1 || input.summary.length > 300) errors.push("요약은 1~300자여야 합니다");
  if (input.tags.length < 1 || input.tags.length > 10) errors.push("태그는 1개 이상 10개 이하여야 합니다");
  return errors;
}

export default function PostEditorView({ slug: initialSlug, isNew }: { slug: string | null; isNew: boolean }) {
  const router = useRouter();
  const shellIndex = useShellIndex();

  const [loading, setLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState<unknown>(null);

  const [slug, setSlug] = useState(initialSlug ?? "");
  const [slugLocked, setSlugLocked] = useState(!isNew);
  const [slugTouched, setSlugTouched] = useState(!isNew);
  const [category, setCategory] = useState<Category>("backend");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [project, setProject] = useState("");
  const [body, setBody] = useState("");

  const [saved, setSaved] = useState(!isNew);
  const [state, setState] = useState<PostState>("draft");
  const [events, setEvents] = useState<PostEvent[]>([]);
  // 이벤트 기록과 frontmatter status 가 어긋났거나 기록이 깨진 글. 서버가 저장과 전이를 409 로 막으므로
  // 자동 저장을 멈추고 안내를 띄운다 - 멈추지 않으면 입력이 멈출 때마다 같은 409 를 다시 받는다(C9K-366)
  const [mismatchMessage, setMismatchMessage] = useState<string | null>(null);

  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [pendingCommand, setPendingCommand] = useState<TransitionCommand | null>(null);

  const [layout, setLayout] = useState<Layout>("split");
  const [previewNonce, setPreviewNonce] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // 변경 여부는 "마지막으로 불러오거나 저장한 값"과 지금 값을 비교해 계산한다.
  // 예전에는 로드 직후 타이머로 감시를 켰는데, 렌더보다 타이머가 먼저 돌면 불러온 값이
  // 편집으로 잡혀 글을 열기만 해도 자동 저장이 frontmatter 를 다시 썼다.
  const snapshot = JSON.stringify({ slug, category, title, summary, project, body, tags });
  const [baseline, setBaseline] = useState<string | null>(() =>
    isNew
      ? JSON.stringify({ slug: initialSlug ?? "", category: "spring", title: "", summary: "", project: "", body: "", tags: [] })
      : null,
  );
  const dirty = baseline !== null && snapshot !== baseline;
  const readOnly = state === "archived";

  // 저장은 한 번에 하나만 보낸다. 자동 저장과 Cmd+S 가 겹치면 두 PUT 의 디스크 쓰기 순서가
  // 뒤바뀌어 최신 편집이 지워질 수 있다. 진행 중에 들어온 요청은 끝난 뒤 최신 값으로 한 번 더 보낸다
  const savingRef = useRef(false);
  const queuedRef = useRef(false);
  const [saveTick, setSaveTick] = useState(0);

  useEffect(() => {
    if (isNew || !initialSlug) return;
    let cancelled = false;
    readPost(initialSlug)
      .then((result) => {
        if (cancelled) return;
        const loaded = {
          slug: result.record.slug,
          category: (result.record.frontmatter.category as Category) ?? "spring",
          title: result.record.frontmatter.title,
          summary: result.record.frontmatter.summary,
          project: result.record.frontmatter.project ?? "",
          body: result.record.body,
          tags: result.record.frontmatter.tags,
        };
        setSlug(loaded.slug);
        setCategory(loaded.category);
        setTitle(loaded.title);
        setSummary(loaded.summary);
        setTags(loaded.tags);
        setProject(loaded.project);
        setBody(loaded.body);
        setBaseline(JSON.stringify(loaded));
        setState(result.state);
        setEvents(result.events);
        setMismatchMessage(recordNoticeFor(result));
        setSaved(true);
        // 저장 라벨의 초기값 — frontmatter.updatedAt이 있으면 그걸, 없으면 이벤트
        // 이력의 마지막 시각을 쓴다. 새 글을 처음 저장한 직후에는 router.replace로
        // slug가 생기면서 이 컴포넌트가 key가 바뀌어 통째로 재마운트되는데(WriteApp의
        // key={slug ?? "new"}), 이전 lastSavedAt state는 그 재마운트에서 사라진다 —
        // 그래서 "방금 저장했다"는 사실을 record/events에서 다시 읽어 복원해야 한다.
        {
          const updatedAt = result.record.frontmatter.updatedAt;
          const lastEventAt = result.events.length > 0 ? result.events[result.events.length - 1].at : null;
          const savedAtSource = updatedAt ?? lastEventAt;
          if (savedAtSource) setLastSavedAt(new Date(savedAtSource));
        }
        setLoading(false);
      })
      .catch((e) => {
        if (!cancelled) {
          setLoadError(e);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialSlug, isNew]);

  // 제목 입력 — 새 글이고 사용자가 slug를 직접 만지기 전까지는 제목에서 slug 초안을 만든다.
  // effect로 title을 watch하는 대신 핸들러에서 바로 계산한다(setState-in-effect 금지).
  function handleTitleChange(next: string) {
    setTitle(next);
    if (isNew && !slugTouched) setSlug(slugify(next));
  }

  const doSave = useCallback(async () => {
    if (readOnly) return;
    if (savingRef.current) {
      queuedRef.current = true;
      return;
    }
    const errors = validate({ slug, title, summary, tags });
    if (errors.length > 0) {
      setSaveStatus("error");
      setSaveMessage(errors.join(" / "));
      return;
    }

    savingRef.current = true;
    setSaveStatus("saving");
    // 저장 요청을 보낸 시점의 값이 새 기준선이다. 저장 중에 더 친 글자는 다시 dirty 로 남는다
    const sentSnapshot = snapshot;
    try {
      await saveDraft(slug, {
        category,
        title,
        summary,
        tags,
        body,
        project: project || undefined,
      });
      setSaveStatus("saved");
      setSaveMessage(null);
      setLastSavedAt(new Date());
      setBaseline(sentSnapshot);

      const fresh = await readPost(slug);
      setState(fresh.state);
      setEvents(fresh.events);
      // 저장이 성공했다면 어긋남이 풀렸을 수 있다(로그를 지우고 Cmd+S 등). 다시 읽은 결과로 안내를 맞춘다
      setMismatchMessage(recordNoticeFor(fresh));

      if (!saved) {
        setSaved(true);
        setSlugLocked(true);
        router.replace(`/write?slug=${encodeURIComponent(slug)}`);
      }

      window.setTimeout(() => setPreviewNonce((n) => n + 1), PREVIEW_RELOAD_DELAY_MS);
    } catch (e) {
      setSaveStatus("error");
      if (isStateMismatch(e) || isEventsBroken(e)) {
        const broken = isEventsBroken(e);
        setMismatchMessage(
          e instanceof ApiError ? e.message : broken ? "이벤트 기록을 읽을 수 없습니다." : "이벤트 기록과 frontmatter 상태가 다릅니다.",
        );
        setSaveMessage(broken ? "이벤트 기록을 읽을 수 없습니다" : "이벤트 기록과 frontmatter 상태가 다릅니다");
      } else {
        setSaveMessage(e instanceof ApiError ? e.message : "저장 중 오류가 발생했습니다.");
      }
    } finally {
      savingRef.current = false;
      if (queuedRef.current) {
        queuedRef.current = false;
        setSaveTick((n) => n + 1);
      }
    }
  }, [slug, category, title, summary, tags, body, project, saved, router, snapshot, readOnly]);

  // 자동 저장 — 입력이 멈춘 뒤 한 번만. 저장 직후 반영되는 state 변화(saved, dirty)는
  // 이 effect를 다시 돌리지 않도록 의존성에서 뺀다(그러면 저장 완료가 또 저장을 부른다)
  useEffect(() => {
    return scheduleAutoSave({ dirty, loading, readOnly, notice: mismatchMessage }, doSave, AUTOSAVE_DELAY_MS, window);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, loading, snapshot, readOnly, saveTick, mismatchMessage]);

  // Cmd+S / Ctrl+S — 디바운스를 기다리지 않고 바로 저장
  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        doSave();
      }
    }
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [doSave]);

  // 저장하지 않은 변경사항이 있는 채로 탭을 닫거나 새로고침하는 것을 막는다
  useEffect(() => {
    function handler(e: BeforeUnloadEvent) {
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  async function handleTransition(command: TransitionCommand) {
    setPendingCommand(command);
    try {
      const result = await transitionPost(slug, command);
      setState(result.state);
      const fresh = await readPost(slug);
      setEvents(fresh.events);
      setMismatchMessage(recordNoticeFor(fresh));
      window.setTimeout(() => setPreviewNonce((n) => n + 1), PREVIEW_RELOAD_DELAY_MS);
    } catch (e) {
      if ((isStateMismatch(e) || isEventsBroken(e)) && e instanceof ApiError) {
        setMismatchMessage(e.message);
        return;
      }
      window.alert(e instanceof ApiError ? e.message : "전이 중 오류가 발생했습니다.");
    } finally {
      setPendingCommand(null);
    }
  }

  function goToList() {
    if (dirty && !window.confirm("저장하지 않은 변경사항이 있습니다. 목록으로 돌아갈까요?")) return;
    router.push("/write");
  }

  if (loadError) return <ErrorNotice error={loadError} />;
  if (loading) {
    return <p className="px-[var(--spacing-page)] py-10" style={{ color: "var(--text-secondary)" }}>불러오는 중…</p>;
  }

  const previewSrc = saved && isValidSlug(slug) ? `/blog/${slug}?preview=${previewNonce}` : null;

  return (
    <div className="flex w-full flex-1 flex-col gap-4 px-[var(--spacing-page-mobile)] py-6 md:px-[var(--spacing-page)]">
      {/* 상태 조작(검토 요청/되돌리기/발행/보관/복구)을 맨 위로 — 예전에는 에디터·
          미리보기·고정 하단바 아래에 있어 스크롤해야 보였다(2회차 리뷰 지적) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={goToList}
          className="text-code"
          style={{ color: "var(--text-secondary)", fontFamily: "var(--font-code)" }}
        >
          ← 목록
        </button>
        <SaveStatusLabel status={saveStatus} message={saveMessage} lastSavedAt={lastSavedAt} />
      </div>

      <StateActionsBar
        state={state}
        saved={saved}
        pendingCommand={pendingCommand}
        onTransition={handleTransition}
        blockedReason={mismatchMessage ? "기록이 어긋났거나 깨져 상태를 바꿀 수 없습니다" : null}
      />

      {mismatchMessage && (
        <p
          role="alert"
          className="rounded-[var(--radius-md)] border p-3 text-meta"
          style={{ borderColor: "var(--accent)", color: "var(--text-primary)" }}
        >
          {mismatchMessage} 자동 저장을 멈췄습니다. 정리한 뒤 새로고침해 주세요.
        </p>
      )}

      {/* 보관된 글은 복구하기 전까지 고칠 수 없다(전이표에 archived 의 edited 칸이 없다) */}
      <fieldset disabled={readOnly} className="contents">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label className="code-label">{"// 제목"}</label>
          <input
            value={title}
            onChange={(e) => handleTitleChange(e.target.value)}
            maxLength={100}
            className="rounded-[var(--radius-sm)] border px-3 py-2 text-body"
            style={{ borderColor: "var(--border)", background: "var(--bg-surface)", color: "var(--text-primary)" }}
          />
          <span className="self-end text-meta" style={{ color: "var(--text-muted)" }}>
            {title.length}/100
          </span>
        </div>

        <div className="flex flex-col gap-1">
          <label className="code-label">{"// slug"}</label>
          <input
            value={slug}
            disabled={slugLocked}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value);
            }}
            className="rounded-[var(--radius-sm)] border px-3 py-2 text-code disabled:opacity-60"
            style={{ borderColor: "var(--border)", background: "var(--bg-surface)", color: "var(--text-primary)", fontFamily: "var(--font-code)" }}
          />
          <span className="text-meta" style={{ color: "var(--text-muted)" }}>
            {slugLocked
              ? "이미 저장된 글은 slug를 바꿀 수 없습니다."
              : slug && !isValidSlug(slug)
                ? "소문자, 숫자, 하이픈만 허용합니다."
                : "소문자/숫자/하이픈만"}
          </span>
        </div>

        <div className="flex flex-col gap-1">
          <label className="code-label">{"// 요약"}</label>
          <textarea
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            maxLength={300}
            rows={2}
            className="rounded-[var(--radius-sm)] border px-3 py-2 text-body"
            style={{ borderColor: "var(--border)", background: "var(--bg-surface)", color: "var(--text-primary)" }}
          />
          <span className="self-end text-meta" style={{ color: "var(--text-muted)" }}>
            {summary.length}/300
          </span>
        </div>

        <div className="flex flex-col gap-1">
          <label className="code-label">{"// 분야"}</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as Category)}
            className="rounded-[var(--radius-sm)] border px-3 py-2 text-body"
            style={{ borderColor: "var(--border)", background: "var(--bg-surface)", color: "var(--text-primary)" }}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1 md:col-span-2">
          <label className="code-label">{"// 태그"}</label>
          <TagInput value={tags} onChange={setTags} />
        </div>

        <div className="flex flex-col gap-1">
          <label className="code-label">{"// 프로젝트 (선택)"}</label>
          <select
            value={project}
            onChange={(e) => setProject(e.target.value)}
            className="rounded-[var(--radius-sm)] border px-3 py-2 text-body"
            style={{ borderColor: "var(--border)", background: "var(--bg-surface)", color: "var(--text-primary)" }}
          >
            <option value="">(없음)</option>
            {(shellIndex?.projects ?? []).map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
      </div>
      </fieldset>

      <div className="flex items-center justify-end gap-1.5">
        {(["editor", "split", "preview"] as Layout[]).map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => setLayout(l)}
            className="rounded-[var(--radius-sm)] px-2.5 py-1 text-meta"
            style={
              layout === l
                ? { background: "var(--accent)", color: "var(--bg-surface)" }
                : { background: "var(--bg-subtle)", color: "var(--text-secondary)" }
            }
          >
            {l === "editor" ? "편집만" : l === "split" ? "분할" : "미리보기만"}
          </button>
        ))}
      </div>

      <fieldset disabled={readOnly} className="contents">
      <div
        className="flex flex-1 flex-col gap-4"
        style={layout === "split" ? { display: "grid", gridTemplateColumns: "1fr 1fr" } : undefined}
      >
        {layout !== "preview" && (
          <div
            className="flex min-h-[420px] flex-1 flex-col overflow-hidden rounded-[var(--radius-md)] border"
            style={{ borderColor: "var(--border)" }}
          >
            <MarkdownToolbar textareaRef={textareaRef} onChange={setBody} />
            <textarea
              ref={textareaRef}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => handleTabIndent(e, setBody)}
              spellCheck={false}
              className="flex-1 resize-none p-4 text-code outline-none"
              style={{ fontFamily: "var(--font-code)", background: "var(--bg-surface)", color: "var(--text-primary)" }}
              placeholder="마크다운으로 작성하세요"
            />
          </div>
        )}

        {layout !== "editor" && (
          <div
            className="flex min-h-[420px] flex-1 flex-col overflow-hidden rounded-[var(--radius-md)] border"
            style={{ borderColor: "var(--border)" }}
          >
            {previewSrc ? (
              <iframe key={previewNonce} src={previewSrc} title="미리보기" className="h-full w-full flex-1" />
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-center text-body" style={{ color: "var(--text-muted)" }}>
                저장 후 이 자리에 미리보기가 나타납니다. (velite dev가 반영하는 데 잠깐 걸립니다)
              </div>
            )}
          </div>
        )}
      </div>
      </fieldset>

      <EventHistorySection events={events} />
    </div>
  );
}

function SaveStatusLabel({
  status,
  message,
  lastSavedAt,
}: {
  status: SaveStatus;
  message: string | null;
  lastSavedAt: Date | null;
}) {
  if (status === "saving") {
    return <span className="text-meta" style={{ color: "var(--text-secondary)" }}>저장 중…</span>;
  }
  if (status === "error") {
    return <span className="text-meta" style={{ color: "var(--accent)" }}>저장 실패 — {message}</span>;
  }
  if (lastSavedAt) {
    return (
      <span className="text-meta" style={{ color: "var(--text-muted)" }}>
        저장됨 {lastSavedAt.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" })}
      </span>
    );
  }
  return <span className="text-meta" style={{ color: "var(--text-muted)" }}>아직 저장되지 않음</span>;
}
