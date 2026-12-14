"use client";

import Link from "next/link";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import LoadNotice from "@/components/interview/history/LoadNotice";
import { useLoad } from "@/components/interview/history/useLoad";
import { seoulDay, topicLabel, type SessionSummary } from "@/lib/historyApi";
import { ApiError, messageFor, needsOwnerLogin } from "@/lib/interviewApi";
import { loginHref } from "@/lib/interviewTarget";
import {
  approvalOf,
  candidateKey,
  classifySession,
  decideInList,
  decideCandidate,
  emptyReason,
  EXPORT_HINT,
  truncatedNote,
  listReview,
  listExpressions,
  MAX_APPROVED_CHARS,
  promotedHint,
  promoteExpressionToFaq,
  UNAPPROVE_HINT,
  UNAPPROVE_LOCAL_ONLY,
  unapproveExpression,
  type CandidateView,
  type Expression,
  type ClassifyResult,
  type ReviewGroup,
  type ReviewList,
} from "@/lib/reviewApi";

const LABEL = { fontFamily: "var(--font-label)" } as const;
const BODY = { fontFamily: "var(--font-body)", wordBreak: "keep-all", overflowWrap: "anywhere" } as const;
const PATH = "/interview/review";

interface Problem {
  message: string;
  login: boolean;
}

const problemOf = (e: unknown): Problem => ({ message: messageFor(e), login: needsOwnerLogin(e) });

/**
 * 승인 화면 (`/interview/review`, 조각 7b). 면접 답변에서 뽑은 표현 후보를 승인하거나(고쳐서 승인 포함)
 * 버린다. 아직 후보를 뽑지 않은 면접은 아래에서 뽑을 수 있다.
 *
 * 모델이 쓴 글(후보 문단)과 답변 조각은 글자로만 그린다. 서식을 해석하지 않는다.
 * 승인해도 바로 공개되지 않는다. 맥의 스크립트가 파일로 옮기고, 소유자가 그 파일을 published 로 바꿔
 * 배포해야 공개 채팅의 근거가 된다. 화면 위쪽 안내가 이 순서를 말한다.
 */
export default function ReviewScreen() {
  const login = loginHref(PATH);
  const [state, setList] = useLoad(listReview);

  return (
    <section className="flex flex-1 flex-col px-[var(--spacing-page-mobile)] py-8 md:px-[var(--spacing-page)]">
      <div className="mx-auto flex w-full max-w-[720px] flex-1 flex-col">
        <header className="mb-8">
          <h1 className="text-post font-bold text-[var(--text-primary)]" style={{ fontFamily: "var(--font-heading)" }}>
            승인
          </h1>
          <p className="mt-1 text-meta text-[var(--text-muted)]" style={LABEL}>
            <Link href="/interview/history" className="underline underline-offset-4">
              면접 기록으로 가기
            </Link>
          </p>
          <p className="mt-4 text-body leading-relaxed text-[var(--text-secondary)]" style={BODY}>
            면접 답변에서 뽑은 문단을 승인하면 공개 자료 후보가 됩니다. 승인한 문단은 맥에서 스크립트로
            파일로 옮기고, 그 파일을 published 로 바꿔 배포한 뒤에야 공개 채팅에 쓰입니다.
          </p>
        </header>

        {state.phase === "ready" ? (
          <>
            <ReviewBody list={state.data} onChange={setList} loginHref={login} />
            <ApprovedExpressions loginHref={login} />
          </>
        ) : (
          <LoadNotice state={state} loginHref={login} subject="승인 화면" />
        )}
      </div>
    </section>
  );
}

function ReviewBody({
  list,
  onChange,
  loginHref,
}: {
  list: ReviewList;
  onChange: (next: ReviewList) => void;
  loginHref: string;
}) {
  // 뽑았는데 고를 문단이 없던 면접. 목록에서 빠지므로 한 줄로 알린다
  const [empty, setEmpty] = useState<{ sessionId: string; reason: string }[]>([]);
  // 방금 뽑은 면접 가운데 답변이 길어 앞의 턴만 본 것. 한 번만 뽑을 수 있어 그 사실을 보여 준다
  const [notes, setNotes] = useState<Record<string, string>>({});
  // 이번에 승인한 수. 승인한 후보는 목록에서 빠지므로, 파일로 옮기는 일이 남았다는 것을 따로 알린다
  const [approved, setApproved] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  // 다시 그리기 전에 바뀐 목록까지 담은 가장 최근의 목록. 커밋마다 props 로 맞추고, 정하거나 뽑을 때 먼저 갱신한다
  const latest = useRef(list);
  // 커밋과 passive effect 사이에 다른 응답이 끼면 ref 가 낡은 목록으로 돌아갈 수 있어 layout effect 로 맞춘다
  useLayoutEffect(() => {
    latest.current = list;
  }, [list]);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // 정한 카드 다음에 포커스를 둘 카드. null 이면 구획 제목이다. n 은 같은 대상을 다시 고를 때도
  // 효과가 돌게 하는 차례 번호다
  const [focusTarget, setFocusTarget] = useState<{ key: string | null; n: number } | null>(null);

  // 포커스는 React 가 정한 카드를 지운 뒤(커밋 뒤)에 옮긴다. 예전에는 requestAnimationFrame 으로 구획의
  // 첫 textarea 를 찾았는데, 다음 카드가 아니라 맨 앞 카드로 갔고(C9K-439), 커밋보다 먼저 돌면 사라질
  // 카드의 비활성 textarea 를 고를 수 있었다. 효과는 커밋 뒤에 돌아 그 순서에 기대지 않는다
  useEffect(() => {
    if (focusTarget === null) return;
    const card =
      focusTarget.key === null
        ? null
        : sectionRef.current?.querySelector<HTMLElement>(`[data-candidate="${CSS.escape(focusTarget.key)}"] textarea`);
    (card ?? headingRef.current)?.focus();
  }, [focusTarget]);

  function decided(sessionId: string, candidate: CandidateView) {
    if (candidate.status === "approved") setApproved((n) => n + 1);
    // 정한 카드가 사라지면 포커스가 본문으로 떨어진다. 화면 순서에서 다음 카드의 문단 칸으로, 마지막
    // 카드였으면 앞 카드로, 남은 카드가 없으면 구획 제목으로 옮긴다.
    // 다시 그리기 전에 두 번 연달아 정할 수 있어서 렌더 시점의 list 가 아니라 가장 최근의 목록으로 고른다(C9K-451)
    const next = decideInList(latest.current, sessionId, candidate.id);
    latest.current = next.list;
    setFocusTarget((prev) => ({ key: next.focusKey, n: (prev?.n ?? 0) + 1 }));
    onChange(next.list);
  }

  function classified(session: SessionSummary, result: ClassifyResult) {
    const { candidates } = result;
    const note = truncatedNote(result.truncated, result.consideredTurns);
    const unclassified = latest.current.unclassified.filter((s) => s.sessionId !== session.sessionId);
    const pending =
      candidates.length > 0
        ? [
            {
              sessionId: session.sessionId,
              session,
              candidates,
              truncated: result.truncated,
              consideredTurns: result.consideredTurns,
            },
            ...latest.current.pending,
          ]
        : latest.current.pending;
    if (note) setNotes((all) => ({ ...all, [session.sessionId]: note }));
    if (candidates.length === 0) {
      const reason = [emptyReason(result.dropped), note].filter(Boolean).join(" ");
      setEmpty((items) => [...items, { sessionId: session.sessionId, reason }]);
    }
    latest.current = { pending, unclassified };
    onChange(latest.current);
  }

  return (
    <div className="flex flex-col gap-12">
      <section aria-labelledby="review-expressions" ref={sectionRef}>
        <h2 id="review-expressions" ref={headingRef} tabIndex={-1} className="code-label mb-4">
          {"// 면접 표현 후보"}
        </h2>
        {list.pending.length === 0 ? (
          <p className="text-body leading-relaxed text-[var(--text-secondary)]" style={BODY}>
            승인을 기다리는 후보가 없습니다.
          </p>
        ) : (
          <ul className="flex flex-col gap-10">
            {list.pending.map((group) => (
              <Group
                key={group.sessionId}
                group={group}
                note={notes[group.sessionId] ?? truncatedNote(group.truncated, group.consideredTurns)}
                onDecided={decided}
                loginHref={loginHref}
              />
            ))}
          </ul>
        )}
        {approved > 0 ? (
          <p role="status" className="mt-4 text-meta leading-relaxed text-[var(--text-muted)]" style={LABEL}>
            {approved}개를 승인했습니다. {EXPORT_HINT}
          </p>
        ) : null}
        {empty.map((item) => (
          <p key={item.sessionId} role="status" className="mt-4 text-meta leading-relaxed text-[var(--text-muted)]" style={LABEL}>
            방금 뽑은 면접: {item.reason}
          </p>
        ))}
      </section>

      <section aria-labelledby="review-unclassified">
        <h2 id="review-unclassified" className="code-label mb-2">
          {"// 아직 후보를 뽑지 않은 면접"}
        </h2>
        <p className="mb-4 text-meta text-[var(--text-muted)]" style={LABEL}>
          뽑기는 모델을 한 번 부르고 면접 예산에서 나갑니다. 면접 하나에 한 번만 뽑을 수 있습니다.
        </p>
        {list.unclassified.length === 0 ? (
          <p className="text-body leading-relaxed text-[var(--text-secondary)]" style={BODY}>
            뽑을 면접이 없습니다.
          </p>
        ) : (
          <ul className="flex flex-col">
            {list.unclassified.map((session) => (
              <Unclassified key={session.sessionId} session={session} onDone={classified} loginHref={loginHref} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function SessionLine({ session, sessionId }: { session: SessionSummary | null; sessionId: string }) {
  const href = `/interview/history?s=${encodeURIComponent(sessionId)}`;
  if (!session) {
    return (
      <Link href={href} className="text-meta text-[var(--text-muted)] underline underline-offset-4" style={LABEL}>
        면접 기록 보기
      </Link>
    );
  }
  return (
    <Link href={href} className="block hover:text-[var(--accent)]">
      <p className="text-meta text-[var(--text-muted)]" style={LABEL}>
        {seoulDay(session.startedAt)} / {topicLabel(session.topic)} / {session.turnCount}턴
      </p>
      <p className="mt-1 text-body leading-relaxed text-[var(--text-primary)]" style={BODY}>
        {session.question ?? "질문 없이 시작한 면접입니다"}
      </p>
    </Link>
  );
}

function Group({
  group,
  note,
  onDecided,
  loginHref,
}: {
  group: ReviewGroup;
  /** 답변이 길어 앞의 턴만 보고 뽑았다는 안내. 이번에 뽑은 면접에만 있다 */
  note: string | null;
  onDecided: (sessionId: string, candidate: CandidateView) => void;
  loginHref: string;
}) {
  return (
    <li className="border-t border-[var(--border-subtle)] pt-4">
      <SessionLine session={group.session} sessionId={group.sessionId} />
      {note ? (
        <p className="mt-2 text-meta leading-relaxed text-[var(--text-muted)]" style={LABEL}>
          {note}
        </p>
      ) : null}
      <ul className="mt-6 flex flex-col gap-8">
        {group.candidates.map((candidate) => (
          <CandidateCard
            key={candidate.id}
            sessionId={group.sessionId}
            candidate={candidate}
            onDecided={(next) => onDecided(group.sessionId, next)}
            loginHref={loginHref}
          />
        ))}
      </ul>
    </li>
  );
}

function CandidateCard({
  sessionId,
  candidate,
  onDecided,
  loginHref,
}: {
  sessionId: string;
  candidate: CandidateView;
  onDecided: (candidate: CandidateView) => void;
  loginHref: string;
}) {
  const id = useId();
  const [text, setText] = useState(candidate.text);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const edited = text.trim() !== candidate.text.trim();
  const blank = text.trim() === "";

  async function send(kind: "approve" | "discard") {
    setBusy(true);
    setProblem(null);
    try {
      const input = kind === "approve" ? approvalOf(candidate.text, text) : ({ decision: "discard" } as const);
      onDecided(await decideCandidate(sessionId, candidate.id, input));
    } catch (e) {
      setProblem(problemOf(e));
      setBusy(false);
    }
  }

  return (
    <li className="grid gap-4 md:grid-cols-2" data-candidate={candidateKey(sessionId, candidate.id)}>
      <div>
        <p className="mb-2 text-meta text-[var(--text-muted)]" style={LABEL} id={`${id}-quote`}>
          근거가 된 답변 ({candidate.evidence.turn}번째 답)
        </p>
        {/* 소유자가 면접에서 쓴 글자 그대로다. 서식을 해석하지 않는다 */}
        <blockquote
          aria-labelledby={`${id}-quote`}
          className="whitespace-pre-wrap rounded-2xl bg-[var(--bg-subtle)] px-4 py-3 leading-relaxed text-[var(--text-primary)]"
          style={BODY}
        >
          {candidate.evidence.quote}
        </blockquote>
      </div>
      <div className="flex flex-col gap-3">
        <label htmlFor={`${id}-text`} className="text-meta text-[var(--text-muted)]" style={LABEL}>
          후보 문단 (고쳐서 승인할 수 있습니다)
        </label>
        <textarea
          id={`${id}-text`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_APPROVED_CHARS}
          rows={6}
          disabled={busy}
          className="w-full resize-y rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-transparent px-3 py-2 leading-relaxed text-[var(--text-primary)]"
          style={BODY}
        />
        <p className="text-meta text-[var(--text-muted)]" style={LABEL}>
          {[...text].length} / {MAX_APPROVED_CHARS}자{edited ? " / 고친 글" : ""}
        </p>
        <div className="flex flex-wrap gap-4 text-meta" style={LABEL}>
          <button
            type="button"
            onClick={() => void send("approve")}
            disabled={busy || blank}
            className="min-h-11 underline underline-offset-4 disabled:opacity-50"
          >
            {edited ? "고쳐서 승인" : "승인"}
          </button>
          <button
            type="button"
            onClick={() => void send("discard")}
            disabled={busy}
            className="min-h-11 text-[var(--text-muted)] underline underline-offset-4 disabled:opacity-50"
          >
            버리기
          </button>
          {edited ? (
            <button
              type="button"
              onClick={() => setText(candidate.text)}
              disabled={busy}
              className="min-h-11 text-[var(--text-muted)] underline underline-offset-4 disabled:opacity-50"
            >
              초안으로 되돌리기
            </button>
          ) : null}
        </div>
        <ProblemLine problem={problem} loginHref={loginHref} />
      </div>
    </li>
  );
}

function Unclassified({
  session,
  onDone,
  loginHref,
}: {
  session: SessionSummary;
  onDone: (session: SessionSummary, result: ClassifyResult) => void;
  loginHref: string;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  async function run() {
    setBusy(true);
    setProblem(null);
    try {
      onDone(session, await classifySession(session.sessionId));
    } catch (e) {
      setProblem(problemOf(e));
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-3 border-b border-[var(--border-subtle)] py-4 first:border-t">
      <SessionLine session={session} sessionId={session.sessionId} />
      <div className="text-meta" style={LABEL}>
        <button
          type="button"
          onClick={() => void run()}
          disabled={busy}
          aria-busy={busy}
          className="min-h-11 underline underline-offset-4 disabled:opacity-50"
        >
          {busy ? "뽑는 중… (30초쯤 걸립니다)" : "이 면접에서 후보 뽑기"}
        </button>
      </div>
      <ProblemLine problem={problem} loginHref={loginHref} />
    </li>
  );
}

/**
 * 승인한 표현 (C9K-467). 표현 파일(content/expressions/)을 보여 주고, published 인 것은 승인을 취소할 수 있다.
 * 취소는 파일을 지우지 않고 status 를 draft 로 내린다. 표현 파일은 git 에 있어 로컬 서버만 이 목록을 준다.
 * 워커(라이브)에서는 목록이 null 이고 안내 한 줄만 그린다
 */
function ApprovedExpressions({ loginHref }: { loginHref: string }) {
  const [items, setItems] = useState<Expression[] | null | undefined>(undefined);
  const [problem, setProblem] = useState<Problem | null>(null);

  useEffect(() => {
    let live = true;
    listExpressions().then(
      (list) => live && setItems(list),
      (e: unknown) => {
        if (!live) return;
        setItems(null);
        setProblem(problemOf(e));
      },
    );
    return () => {
      live = false;
    };
  }, []);

  function changed(next: Expression) {
    setItems((all) => all?.map((e) => (e.ref === next.ref ? next : e)) ?? all);
  }

  return (
    <section aria-labelledby="review-approved" className="mt-12">
      <h2 id="review-approved" className="code-label mb-2">
        {"// 승인한 표현"}
      </h2>
      <p className="mb-4 text-meta leading-relaxed text-[var(--text-muted)]" style={LABEL}>
        승인을 취소하면 파일은 남기고 draft 로 내립니다. 다시 published 로 바꾸면 되돌릴 수 있습니다.
      </p>
      {items === undefined ? (
        <p className="text-meta text-[var(--text-muted)]" style={LABEL}>
          불러오는 중…
        </p>
      ) : problem ? (
        <ProblemLine problem={problem} loginHref={loginHref} />
      ) : items === null ? (
        <p className="text-body leading-relaxed text-[var(--text-secondary)]" style={BODY}>
          {UNAPPROVE_LOCAL_ONLY}
        </p>
      ) : items.length === 0 ? (
        <p className="text-body leading-relaxed text-[var(--text-secondary)]" style={BODY}>
          표현 파일이 없습니다.
        </p>
      ) : (
        <ul className="flex flex-col">
          {items.map((expression) => (
            <ApprovedItem key={expression.ref} expression={expression} onChanged={changed} loginHref={loginHref} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ApprovedItem({
  expression,
  onChanged,
  loginHref,
}: {
  expression: Expression;
  onChanged: (next: Expression) => void;
  loginHref: string;
}) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  async function cancel() {
    setBusy(true);
    setProblem(null);
    try {
      onChanged(await unapproveExpression(expression.ref));
      setDone(true);
    } catch (e) {
      setProblem(problemOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-2 border-b border-[var(--border-subtle)] py-4 first:border-t">
      <p className="text-meta text-[var(--text-muted)]" style={LABEL}>
        {expression.approvedAt} 승인 / {expression.status}
      </p>
      {/* 승인한 문단 그대로다. 서식을 해석하지 않는다 */}
      <p className="whitespace-pre-wrap leading-relaxed text-[var(--text-primary)]" style={BODY}>
        {expression.text}
      </p>
      {expression.status === "published" ? (
        <div className="text-meta" style={LABEL}>
          <button
            type="button"
            onClick={() => void cancel()}
            disabled={busy}
            className="min-h-11 underline underline-offset-4 disabled:opacity-50"
          >
            승인 취소
          </button>
        </div>
      ) : null}
      {done ? (
        <p role="status" className="text-meta leading-relaxed text-[var(--text-muted)]" style={LABEL}>
          {UNAPPROVE_HINT}
        </p>
      ) : null}
      <ProblemLine problem={problem} loginHref={loginHref} />
      {/* 승인을 취소한(draft) 표현은 소유자가 거둔 문단이라 FAQ 로 올리는 단추를 보이지 않는다 */}
      {expression.status === "published" ? <PromoteToFaq expression={expression} loginHref={loginHref} /> : null}
    </li>
  );
}

/**
 * 승인한 표현을 FAQ 로 올리기 (C9K-436). 질문 문구와 slug 를 받아 새 FAQ 파일을 draft 로 만든다. 표현 파일은 그대로다.
 * 표현 문단에는 출처 링크가 없어서, 안내문이 링크를 붙이고 published 로 바꾸라고 알린다
 */
function PromoteToFaq({ expression, loginHref }: { expression: Expression; loginHref: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [slug, setSlug] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  async function submit() {
    setBusy(true);
    setProblem(null);
    try {
      const result = await promoteExpressionToFaq(expression.ref, { slug, question });
      setCreated(result.slug);
      setOpen(false);
    } catch (e) {
      // 입력 오류는 서버가 이유(slug 모양, 질문 길이)를 문구로 준다. 일반 안내 대신 그 문구를 보인다
      setProblem(e instanceof ApiError && e.code === "VALIDATION_ERROR" ? { message: e.message, login: false } : problemOf(e));
    } finally {
      setBusy(false);
    }
  }

  if (created) {
    return (
      <p role="status" className="text-meta leading-relaxed text-[var(--text-muted)]" style={LABEL}>
        {promotedHint(created)}
      </p>
    );
  }
  if (!open) {
    return (
      <div className="text-meta" style={LABEL}>
        <button type="button" onClick={() => setOpen(true)} className="min-h-11 underline underline-offset-4">
          FAQ 로 올리기
        </button>
      </div>
    );
  }
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label htmlFor={`${id}-question`} className="text-meta text-[var(--text-muted)]" style={LABEL}>
        질문 (채용자가 물을 문장으로 고쳐 씁니다)
      </label>
      <input
        id={`${id}-question`}
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        maxLength={200}
        disabled={busy}
        className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-[var(--text-primary)]"
        style={BODY}
      />
      <label htmlFor={`${id}-slug`} className="text-meta text-[var(--text-muted)]" style={LABEL}>
        파일 이름(slug, 소문자와 숫자와 하이픈)
      </label>
      <input
        id={`${id}-slug`}
        value={slug}
        onChange={(e) => setSlug(e.target.value)}
        maxLength={80}
        disabled={busy}
        className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-[var(--text-primary)]"
        style={LABEL}
      />
      <div className="flex flex-wrap gap-4 text-meta" style={LABEL}>
        <button
          type="submit"
          disabled={busy || question.trim() === "" || slug.trim() === ""}
          className="min-h-11 underline underline-offset-4 disabled:opacity-50"
        >
          draft 로 만들기
        </button>
        <button type="button" onClick={() => setOpen(false)} disabled={busy} className="min-h-11 underline underline-offset-4">
          닫기
        </button>
      </div>
      <ProblemLine problem={problem} loginHref={loginHref} />
    </form>
  );
}

function ProblemLine({ problem, loginHref }: { problem: Problem | null; loginHref: string }) {
  if (!problem) return null;
  return (
    <p role="alert" className="text-body leading-relaxed text-[var(--text-muted)]">
      {problem.message}
      {problem.login ? (
        <>
          {" "}
          <a href={loginHref} className="underline underline-offset-4">
            로그인하러 가기
          </a>
        </>
      ) : null}
    </p>
  );
}
