"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import LoadNotice from "@/components/interview/history/LoadNotice";
import { useLoad } from "@/components/interview/history/useLoad";
import { loginHref } from "@/lib/interviewTarget";
import { messageFor } from "@/lib/interviewApi";
import {
  STATUS_LABEL,
  accessLevelLabel,
  eraseInviteRecords,
  formatKrw,
  readOpsSummary,
  removeInvite,
  revokeInvite,
  spendPercent,
  stamp,
  describeErase,
  eraseConfirmMatches,
  eraseConfirmPhrase,
  type CitedDoc,
  type InviteSummary,
  type OpsSummary,
} from "@/lib/opsApi";

const PATH = "/write/ops";
const label = { fontFamily: "var(--font-label)" } as const;
const heading = { fontFamily: "var(--font-heading)" } as const;

/**
 * 운영 화면 (조각 8, C9K-434). 보기와 링크의 회수, 기록 지우기만 한다. 초대 발급은 지금처럼 로컬 스크립트로 한다.
 * 회수 풀기는 없다(ADR-049 결정 4). 잘못 회수했으면 새 링크를 발급한다.
 *
 * 이 페이지는 정적 자산이라 누구에게나 내려가지만, 숫자는 `/api/admin/ops/*` 가 owner 쿠키 없이는 내주지 않는다.
 * 정적 HTML 에는 운영 데이터가 한 글자도 없다. 초대받은 사람의 질문 본문은 서버에 없어서 화면에도 없다
 * (답하지 못한 질문의 문장만 예외이며 500자까지다).
 */
export default function OpsScreen() {
  const [state, setLoaded] = useLoad(readOpsSummary);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = async (message: string) => {
    setNotice(message);
    try {
      setLoaded(await readOpsSummary());
    } catch (e) {
      setNotice(`${message} 목록을 다시 불러오지 못했습니다: ${messageFor(e)}`);
    }
  };

  return (
    <section className="flex flex-1 flex-col px-[var(--spacing-page-mobile)] py-8 md:px-[var(--spacing-page)]">
      <div className="mx-auto flex w-full max-w-[var(--width-wide)] flex-1 flex-col gap-10">
        <header>
          <p className="code-label mb-2">{"// ops"}</p>
          <h1 className="text-post font-bold text-[var(--text-primary)]" style={heading}>
            운영
          </h1>
          <p className="mt-1 text-meta text-[var(--text-muted)]" style={label}>
            초대 채팅의 사용액과 기록. 초대 발급은 로컬 스크립트로 합니다.{" "}
            <Link href="/write" className="underline underline-offset-4">
              글쓰기
            </Link>
          </p>
        </header>

        <LoadNotice state={state} loginHref={loginHref(PATH)} subject="운영 화면" />
        {notice && (
          <p role="status" className="text-body text-[var(--text-secondary)]">
            {notice}
          </p>
        )}
        {state.phase === "ready" && <Summary data={state.data} onChanged={refresh} />}
      </div>
    </section>
  );
}

function Summary({ data, onChanged }: { data: OpsSummary; onChanged: (message: string) => Promise<void> }) {
  return (
    <>
      <Spend data={data} />
      <Invites invites={data.invites} onChanged={onChanged} />
      <section aria-labelledby="ops-cited">
        <h2 id="ops-cited" className="mb-3 text-section font-bold text-[var(--text-primary)]" style={heading}>
          많이 인용된 글
        </h2>
        <CitedList docs={data.topCited} empty="남아 있는 턴 기록에 인용이 없습니다." />
      </section>
      <Unanswered questions={data.unanswered} />
    </>
  );
}

function Spend({ data }: { data: OpsSummary }) {
  const { chat, interview, totalBudgetKrw } = data.spend;
  const rows: { name: string; spent: number | null; budget: number }[] = [
    { name: "채팅 몫", spent: chat.spentKrw, budget: chat.budgetKrw },
    { name: "면접 몫", spent: interview.spentKrw, budget: interview.budgetKrw },
  ];
  return (
    <section aria-labelledby="ops-spend">
      <h2 id="ops-spend" className="mb-3 text-section font-bold text-[var(--text-primary)]" style={heading}>
        이번 달 사용액 <span className="text-meta font-normal text-[var(--text-muted)]">({data.month}, 한국 시간 기준)</span>
      </h2>
      <dl className="grid gap-4 md:grid-cols-2">
        {rows.map((row) => (
          <div key={row.name} className="rounded border border-[var(--border)] p-4">
            <dt className="text-meta text-[var(--text-muted)]" style={label}>
              {row.name}
            </dt>
            <dd className="mt-1 text-body text-[var(--text-primary)]">
              {row.spent === null ? (
                "장부에 닿을 수 없습니다"
              ) : (
                <>
                  {formatKrw(row.spent)} / {formatKrw(row.budget)} ({spendPercent(row.spent, row.budget)}%)
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-meta text-[var(--text-muted)]" style={label}>
        전체 월 상한 {formatKrw(totalBudgetKrw)}
      </p>
    </section>
  );
}

function Invites({ invites, onChanged }: { invites: InviteSummary[]; onChanged: (message: string) => Promise<void> }) {
  return (
    <section aria-labelledby="ops-invites">
      <h2 id="ops-invites" className="mb-3 text-section font-bold text-[var(--text-primary)]" style={heading}>
        초대 링크
      </h2>
      {invites.length === 0 ? (
        <p className="text-body text-[var(--text-muted)]">초대 레코드가 없습니다.</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {invites.map((invite) => (
            <InviteRow key={invite.keyId} invite={invite} onChanged={onChanged} />
          ))}
        </ul>
      )}
    </section>
  );
}

type Pending = null | "revoke" | "records" | "invite";

function InviteRow({ invite, onChanged }: { invite: InviteSummary; onChanged: (message: string) => Promise<void> }) {
  const [confirming, setConfirming] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 그만두기 뒤 포커스를 확인 판을 연 단추로 돌려준다(키보드 사용자가 자리를 잃지 않게)
  const revokeButton = useRef<HTMLButtonElement>(null);
  const recordsButton = useRef<HTMLButtonElement>(null);
  const inviteButton = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<Pending>(null);
  useEffect(() => {
    if (confirming !== null || returnTo.current === null) return;
    const buttons = { revoke: revokeButton, records: recordsButton, invite: inviteButton };
    // 회수만 단추는 회수된 링크에서 사라진다. 없으면 기록 지우기 단추로 돌아간다
    (buttons[returnTo.current].current ?? recordsButton.current)?.focus();
    returnTo.current = null;
  }, [confirming]);

  const run = async (kind: Exclude<Pending, null>) => {
    setBusy(true);
    setError(null);
    try {
      let message: string;
      if (kind === "revoke") {
        await revokeInvite(invite.keyId);
        message = "링크를 회수했습니다. 되돌릴 수 없습니다.";
      } else {
        message = describeErase(kind === "records" ? await eraseInviteRecords(invite.keyId) : await removeInvite(invite.keyId));
      }
      setConfirming(null);
      await onChanged(`${invite.company}: ${message}`);
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="rounded border border-[var(--border)] p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-body font-bold text-[var(--text-primary)]">{invite.company}</h3>
        <span className="text-meta text-[var(--text-muted)]" style={label}>
          {STATUS_LABEL[invite.status]}
        </span>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-meta text-[var(--text-secondary)] md:grid-cols-4" style={label}>
        <dt>열람 등급</dt>
        <dd>{accessLevelLabel(invite.accessLevel)}</dd>
        <dt>남은 질문</dt>
        <dd>
          {invite.remaining} / {invite.totalLimit}
        </dd>
        <dt>턴 기록</dt>
        <dd>
          {invite.chatTurns}건, {formatKrw(invite.chatCostKrw)}
        </dd>
        <dt>발급</dt>
        <dd>{stamp(invite.issuedAt)}</dd>
        <dt>만료</dt>
        <dd>{stamp(invite.expiresAt)}</dd>
        <dt>처음 방문</dt>
        <dd>{stamp(invite.firstSeenAt)}</dd>
        <dt>마지막 방문</dt>
        <dd>{stamp(invite.lastSeenAt)}</dd>
      </dl>
      <div className="mt-3">
        <p className="mb-1 text-meta text-[var(--text-muted)]" style={label}>
          인용된 글
        </p>
        <CitedList docs={invite.topCited} empty="인용 없음" />
      </div>

      {confirming === null ? (
        <div className="mt-4 flex flex-col gap-4 border-t border-[var(--border)] pt-3 md:flex-row md:items-start md:justify-between">
          {invite.status !== "revoked" && (
            <div className="flex flex-col gap-1">
              <button
                type="button"
                className="self-start rounded border border-[var(--border)] px-3 py-1 text-meta"
                ref={revokeButton}
                onClick={() => setConfirming("revoke")}
              >
                회수만 하기
              </button>
              <p className="text-meta text-[var(--text-muted)]" style={label}>
                링크만 막습니다. 기록은 남고 되돌릴 수 없습니다.
              </p>
            </div>
          )}
          <div className="flex flex-col gap-1">
            <button
              type="button"
              className="self-start rounded border border-[var(--border)] px-3 py-1 text-meta"
              ref={recordsButton}
              onClick={() => setConfirming("records")}
            >
              기록 지우기
            </button>
            <p className="text-meta text-[var(--text-muted)]" style={label}>
              링크를 회수하고 턴 기록과 쓴 질문 수를 지웁니다. 회사 이름과 방문, 동의 시각은 남습니다.
            </p>
          </div>
          <div className="flex flex-col gap-1 md:items-end">
            <button
              type="button"
              className="self-start rounded border-2 border-[var(--text-primary)] px-3 py-1 text-meta font-bold text-[var(--text-primary)] md:self-end"
              ref={inviteButton}
              onClick={() => setConfirming("invite")}
            >
              초대 레코드까지 지우기
            </button>
            <p className="text-meta text-[var(--text-muted)] md:text-right" style={label}>
              삭제 요청 처리용(처리방침 6번). 초대 기록이 남지 않습니다.
            </p>
          </div>
        </div>
      ) : (
        <ConfirmErase
          kind={confirming}
          company={invite.company}
          busy={busy}
          onConfirm={() => run(confirming)}
          onCancel={() => {
            returnTo.current = confirming;
            setConfirming(null);
          }}
        />
      )}
      {error && (
        <p role="alert" className="mt-2 text-meta text-[var(--text-muted)]">
          {error}
        </p>
      )}
    </li>
  );
}

const CONFIRM: Record<Exclude<Pending, null>, { title: string; body: string; action: string; busy: string }> = {
  revoke: {
    title: "회수만 하기",
    body: "이 링크로는 더 질문할 수 없게 막습니다. 턴 기록과 쓴 질문 수, 방문과 동의 시각은 그대로 남습니다. 회수는 풀 수 없습니다. 다시 열어 주려면 새 링크를 발급합니다.",
    action: "회수합니다",
    busy: "회수하는 중…",
  },
  records: {
    title: "기록 지우기",
    body: "이 링크를 회수하고, 턴 기록과 쓴 질문 수와 줄 상태를 지웁니다. 회사 이름과 방문 시각, 동의 시각은 남습니다. 되돌릴 수 없습니다.",
    action: "기록을 지웁니다",
    busy: "지우는 중…",
  },
  invite: {
    title: "초대 레코드까지 지우기 (삭제 요청 처리)",
    body: "처리방침 6번의 삭제 요청을 처리할 때만 씁니다. 기록 지우기에 더해 초대 레코드(회사 이름, 발급과 만료)와 초대 링크 상태(방문, 동의 시각, 회수)까지 지워서, 이 링크가 있었다는 흔적이 운영 화면에서도 사라집니다. 되돌릴 수 없습니다.",
    action: "초대 레코드까지 지웁니다",
    busy: "지우는 중…",
  },
};

/**
 * 회수와 지우기 확인(C9K-471, C9K-501). 세 동작을 제목과 단추 이름으로 구분한다. 초대 레코드까지 지우는 쪽은 회사 이름을 그대로 쳐야
 * 단추가 열린다(회사 이름이 비면 고정 문구, opsApi.eraseConfirmPhrase). 판이 열리면 입력 칸(없으면 확인 단추)에 포커스가 간다. 색 토큰에 위험 색이 없어(팔레트는 globals.css 가 정한다) 굵은 테두리와 문구로 표시한다.
 */
function ConfirmErase({
  kind,
  company,
  busy,
  onConfirm,
  onCancel,
}: {
  kind: Exclude<Pending, null>;
  company: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [typed, setTyped] = useState("");
  const text = CONFIRM[kind];
  const strong = kind === "invite";
  const phrase = eraseConfirmPhrase(company);
  const ready = !strong || eraseConfirmMatches(typed, company);
  return (
    <div
      role="group"
      aria-label={`${text.title} 확인`}
      className={`mt-4 flex flex-col gap-2 rounded p-3 ${
        strong ? "border-2 border-[var(--text-primary)]" : "border border-[var(--border)]"
      }`}
    >
      <p className="text-meta font-bold text-[var(--text-primary)]">{text.title}</p>
      <p className="text-meta text-[var(--text-secondary)]">{text.body}</p>
      {strong && (
        <label className="flex flex-col gap-1 text-meta text-[var(--text-secondary)]">
          {company.trim()
            ? `확인하려면 회사 이름을 그대로 입력하세요: ${phrase}`
            : `회사 이름이 비어 있습니다. 확인하려면 다음 문구를 입력하세요: ${phrase}`}
          <input
            type="text"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            disabled={busy}
            autoComplete="off"
            autoFocus
            className="rounded border border-[var(--border)] bg-transparent px-2 py-1 text-[var(--text-primary)]"
          />
        </label>
      )}
      <div className="flex gap-3">
        <button
          type="button"
          disabled={busy || !ready}
          autoFocus={!strong}
          className="rounded border border-[var(--border)] px-3 py-1 text-meta font-bold disabled:opacity-50"
          onClick={onConfirm}
        >
          {busy ? text.busy : text.action}
        </button>
        <button type="button" disabled={busy} className="rounded px-3 py-1 text-meta" onClick={onCancel}>
          그만두기
        </button>
      </div>
    </div>
  );
}

function CitedList({ docs, empty }: { docs: CitedDoc[]; empty: string }) {
  if (docs.length === 0) return <p className="text-meta text-[var(--text-muted)]">{empty}</p>;
  return (
    <ol className="flex flex-col gap-1 text-meta text-[var(--text-secondary)]" style={label}>
      {docs.map((doc) => (
        <li key={`${doc.kind}:${doc.slug}`}>
          <Link
            href={doc.kind === "post" ? `/blog/${doc.slug}` : `/projects/${doc.slug}`}
            className="underline underline-offset-4"
          >
            {doc.kind}:{doc.slug}
          </Link>{" "}
          <span className="text-[var(--text-muted)]">{doc.turns}턴</span>
        </li>
      ))}
    </ol>
  );
}

function Unanswered({ questions }: { questions: OpsSummary["unanswered"] }) {
  return (
    <section aria-labelledby="ops-unanswered">
      <h2 id="ops-unanswered" className="mb-1 text-section font-bold text-[var(--text-primary)]" style={heading}>
        답하지 못한 질문
      </h2>
      <p className="mb-3 text-meta text-[var(--text-muted)]" style={label}>
        누가 물었는지 없이 주 단위로만 남습니다. 그 주가 시작한 날부터 90일 안에 저절로 지워집니다.
      </p>
      {questions.length === 0 ? (
        <p className="text-body text-[var(--text-muted)]">없습니다.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {questions.map((q, i) => (
            <li key={`${q.week}-${i}`} className="text-body text-[var(--text-secondary)]" style={{ wordBreak: "keep-all" }}>
              <span className="mr-2 text-meta text-[var(--text-muted)]" style={label}>
                {q.week}
              </span>
              {q.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
