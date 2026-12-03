"use client";

import Link from "next/link";
import {
  barPercents,
  listHistory,
  listDrillDays,
  seoulDay,
  topicLabel,
  type HistoryStats,
  type DrillDayRecord,
  type SessionSummary,
} from "@/lib/historyApi";
import { approvalSummary } from "@/lib/reviewApi";
import LoadNotice from "./LoadNotice";
import { useLoad } from "./useLoad";

const LABEL = { fontFamily: "var(--font-label)" } as const;
const BODY = { fontFamily: "var(--font-body)", wordBreak: "keep-all", overflowWrap: "anywhere" } as const;

interface Props {
  loginHref: string;
}

export default function HistoryList({ loginHref }: Props) {
  const [history] = useLoad(listHistory);
  // 오늘의 질문 기록은 따로 부른다. 한쪽이 실패해도 다른 쪽은 보인다
  const [drillDays] = useLoad(listDrillDays);

  if (history.phase !== "ready") return <LoadNotice state={history} loginHref={loginHref} />;
  const { sessions, stats } = history.data;

  return (
    <div className="flex flex-col gap-12">
      <Stats stats={stats} />

      <section aria-labelledby="history-sessions">
        <h2 id="history-sessions" className="code-label mb-4">
          {"// sessions"}
        </h2>
        {sessions.length === 0 ? (
          <p className="text-body leading-relaxed text-[var(--text-secondary)]" style={BODY}>
            아직 끝낸 면접이 없습니다. 면접을 마무리까지 진행하면 여기에 기록됩니다.
          </p>
        ) : (
          <ul className="flex flex-col">
            {sessions.map((session) => (
              <SessionRow key={session.sessionId} session={session} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="history-drills">
        <h2 id="history-drills" className="code-label mb-2">
          {"// 오늘의 질문 기록"}
        </h2>
        <p className="mb-4 text-meta text-[var(--text-muted)]" style={LABEL}>
          오늘의 질문에 답한 턴을 날짜별로 묶었습니다. 세션 기록과 따로 저장되고, 여기서는 읽기만 할 수 있습니다.
        </p>
        {drillDays.phase === "ready" ? (
          <DrillDays records={drillDays.data} />
        ) : (
          <LoadNotice state={drillDays} loginHref={loginHref} />
        )}
      </section>
    </div>
  );
}

function SessionRow({ session }: { session: SessionSummary }) {
  const deleted = session.deletedAt !== null;
  const meta = [
    seoulDay(session.startedAt),
    topicLabel(session.topic),
    `${session.turnCount}턴`,
    deleted ? "지움" : session.hasReport ? "리포트 있음" : "리포트 없음",
  ].join(" / ");

  return (
    <li className="border-b border-[var(--border-subtle)] py-4 first:border-t">
      <Link
        href={`/interview/history?s=${encodeURIComponent(session.sessionId)}`}
        className="block hover:text-[var(--accent)]"
      >
        <p className="text-meta text-[var(--text-muted)]" style={LABEL}>
          {meta}
        </p>
        <p
          className={
            deleted
              ? "mt-1 text-body leading-relaxed text-[var(--text-muted)]"
              : "mt-1 text-body leading-relaxed text-[var(--text-primary)]"
          }
          style={BODY}
        >
          {session.question ?? "질문 없이 시작한 면접입니다"}
        </p>
      </Link>
    </li>
  );
}

function Stats({ stats }: { stats: HistoryStats }) {
  const percents = barPercents(stats.weekly.map((w) => w.count));
  return (
    <section aria-labelledby="history-stats">
      <h2 id="history-stats" className="code-label mb-4">
        {"// stats"}
      </h2>
      <p className="text-body text-[var(--text-secondary)]" style={BODY}>
        끝낸 면접 {stats.total}회
      </p>
      {/* 승인 비율(C9K-418 결정 6). 후보가 없거나 읽지 못했으면 줄을 그리지 않는다 */}
      <p className="mb-6 mt-1 text-meta text-[var(--text-muted)]" style={LABEL}>
        {approvalSummary(stats.candidates) ?? "아직 표현 후보가 없습니다"}
      </p>

      <div className="grid gap-8 md:grid-cols-2">
        <table className="w-full text-meta" style={LABEL}>
          <caption className="mb-2 text-left text-[var(--text-muted)]">주별 면접 수 (최근 12주)</caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">주의 시작일</th>
              <th scope="col">면접 수</th>
            </tr>
          </thead>
          <tbody>
            {stats.weekly.map((week, i) => (
              <tr key={week.weekStart}>
                <th scope="row" className="w-[5.5rem] py-0.5 text-left font-normal text-[var(--text-muted)]">
                  {week.weekStart.slice(5)}
                </th>
                <td className="py-0.5">
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden
                      className="inline-block h-2 rounded-sm bg-[var(--accent)]"
                      style={{ width: `${percents[i] * 0.7}%`, minWidth: week.count > 0 ? "2px" : 0 }}
                    />
                    <span className="text-[var(--text-secondary)]">{week.count}</span>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <table className="w-full self-start text-meta" style={LABEL}>
          <caption className="mb-2 text-left text-[var(--text-muted)]">질문 주제별 분포</caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">주제</th>
              <th scope="col">면접 수</th>
            </tr>
          </thead>
          <tbody>
            {stats.topics.length === 0 ? (
              <tr>
                <td className="py-0.5 text-[var(--text-muted)]">아직 없습니다</td>
              </tr>
            ) : (
              stats.topics.map((t) => (
                <tr key={t.topic}>
                  <th scope="row" className="w-[5.5rem] py-0.5 text-left font-normal text-[var(--text-muted)]">
                    {topicLabel(t.topic)}
                  </th>
                  <td className="py-0.5 text-[var(--text-secondary)]">{t.count}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const VERDICT: Record<string, string> = {
  sufficient: "충분",
  insufficient: "부족",
  wrong: "틀림",
};

function DrillDays({ records }: { records: DrillDayRecord[] }) {
  if (records.length === 0) {
    return <p className="text-body text-[var(--text-secondary)]">오늘의 질문에 답한 기록이 아직 없습니다.</p>;
  }
  return (
    <ul className="flex flex-col">
      {records.map((record) => (
        <li key={record.date} className="border-b border-[var(--border-subtle)] py-3 first:border-t">
          <details>
            <summary className="cursor-pointer text-meta text-[var(--text-secondary)]" style={LABEL}>
              {record.date} / {record.postSlug} / 답변 {record.turns.length}건
            </summary>
            <ol className="mt-4 flex flex-col gap-5">
              {record.turns.map((turn) => (
                <li key={turn.turn} style={BODY}>
                  <p className="text-meta text-[var(--text-muted)]" style={LABEL}>
                    {turn.turn}턴
                    {turn.modelVerdict ? ` / 판정: ${VERDICT[turn.modelVerdict] ?? turn.modelVerdict}` : ""}
                    {turn.selfReport === "stuck" ? " / 모르겠다고 답함" : ""}
                  </p>
                  {/* 저장된 글자를 그대로 보여 준다. 서식을 해석하지 않는다 */}
                  <p className="mt-1 whitespace-pre-wrap leading-relaxed text-[var(--text-secondary)]">
                    {turn.question}
                  </p>
                  <p className="mt-2 whitespace-pre-wrap rounded-2xl bg-[var(--bg-subtle)] px-4 py-3 leading-relaxed text-[var(--text-primary)]">
                    {turn.answer}
                  </p>
                  {turn.modelReason ? (
                    <p className="mt-2 text-meta leading-relaxed text-[var(--text-muted)]">{turn.modelReason}</p>
                  ) : null}
                </li>
              ))}
            </ol>
          </details>
        </li>
      ))}
    </ul>
  );
}
