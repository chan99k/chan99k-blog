"use client";

import Link from "next/link";
import { useState } from "react";
import LoadNotice from "@/components/interview/history/LoadNotice";
import { useLoad } from "@/components/interview/history/useLoad";
import { loginHref } from "@/lib/interviewTarget";
import { messageFor } from "@/lib/interviewApi";
import {
  STATUS_LABEL,
  eraseInviteRecords,
  formatKrw,
  readOpsSummary,
  removeInvite,
  spendPercent,
  stamp,
  type CitedDoc,
  type EraseResult,
  type InviteSummary,
  type OpsSummary,
} from "@/lib/opsApi";

const PATH = "/write/ops";
const label = { fontFamily: "var(--font-label)" } as const;
const heading = { fontFamily: "var(--font-heading)" } as const;

/**
 * 운영 화면 (조각 8, C9K-434). 보기와 링크 기록 지우기만 한다. 초대 발급은 지금처럼 로컬 스크립트로 한다.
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
        이번 달 사용액 <span className="text-meta font-normal text-[var(--text-muted)]">({data.month}, UTC 기준)</span>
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

type Pending = null | "records" | "invite";

function describe(result: EraseResult): string {
  const parts = [
    `턴 기록 ${result.removed.chatTurns}건`,
    `집계 ${result.removed.tallies}건`,
    result.removed.gate === "reset" ? "줄 상태" : "줄 상태(바인딩 없음)",
  ];
  let text = `${parts.join(", ")}을 지웠습니다.`;
  if (result.recordRemoved === true) text += " 초대 레코드도 지웠습니다.";
  if (result.recordRemoved === false) text += " 초대 레코드가 다시 보입니다. 한 번 더 지워 주세요.";
  if (!result.revoked && result.recordRemoved !== true) text += " 회수가 남지 않았습니다. 한 번 더 지워 주세요.";
  return text;
}

function InviteRow({ invite, onChanged }: { invite: InviteSummary; onChanged: (message: string) => Promise<void> }) {
  const [confirming, setConfirming] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (kind: Exclude<Pending, null>) => {
    setBusy(true);
    setError(null);
    try {
      const result = kind === "records" ? await eraseInviteRecords(invite.keyId) : await removeInvite(invite.keyId);
      setConfirming(null);
      await onChanged(`${invite.company}: ${describe(result)}`);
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

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {confirming === null ? (
          <>
            <button
              type="button"
              className="rounded border border-[var(--border)] px-3 py-1 text-meta"
              onClick={() => setConfirming("records")}
            >
              기록 지우기
            </button>
            <button
              type="button"
              className="rounded border border-[var(--border)] px-3 py-1 text-meta"
              onClick={() => setConfirming("invite")}
            >
              초대 레코드까지 지우기
            </button>
          </>
        ) : (
          <div role="group" aria-label="지우기 확인" className="flex flex-col gap-2">
            <p className="text-meta text-[var(--text-secondary)]">
              {confirming === "records"
                ? "이 링크를 회수하고, 턴 기록과 질문 집계와 줄 상태를 지웁니다. 회사 이름과 방문 시각, 동의 시각은 남습니다. 되돌릴 수 없습니다."
                : "삭제 요청 처리입니다(처리방침 6번). 위의 기록에 더해 초대 레코드(회사 이름, 발급과 만료, 방문, 동의 시각)까지 지웁니다. 되돌릴 수 없습니다."}
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                disabled={busy}
                className="rounded border border-[var(--border)] px-3 py-1 text-meta font-bold"
                onClick={() => run(confirming)}
              >
                {busy ? "지우는 중…" : "지웁니다"}
              </button>
              <button
                type="button"
                disabled={busy}
                className="rounded px-3 py-1 text-meta"
                onClick={() => setConfirming(null)}
              >
                그만두기
              </button>
            </div>
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-meta text-[var(--text-muted)]">
          {error}
        </p>
      )}
    </li>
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
