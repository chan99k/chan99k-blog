import type { ReactNode } from "react";
import type { ClosingReport } from "@interview-domain/interview/ClosingReport";
import AssistantText from "./AssistantText";

interface Props {
  report: ClosingReport | null;
  /** 카드 맨 아래에 붙일 것. 면접 직후 화면이 "지난 기록 보기" 링크를 단다 */
  footer?: ReactNode;
}

const SECTIONS: { label: string; key: keyof ClosingReport }[] = [
  { label: "총평", key: "summary" },
  { label: "강점", key: "strengths" },
  { label: "약점", key: "weaknesses" },
  { label: "다음 연습", key: "next" },
];

export default function ResultCard({ report, footer }: Props) {
  return (
    <section
      className="rounded-md p-6"
      style={{ border: "1px solid var(--border)", background: "var(--bg-surface)" }}
    >
      <p className="code-label mb-4">{"// interview_report"}</p>
      {report ? (
        <div className="flex flex-col gap-5">
          {SECTIONS.map(({ label, key }) => (
            <div key={key}>
              <p className="font-bold">{label}</p>
              <div
                className="text-[var(--text-primary)]"
                style={{ fontFamily: "var(--font-body)", wordBreak: "keep-all", overflowWrap: "anywhere" }}
              >
                <AssistantText text={report[key]} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[var(--text-secondary)]">
          리포트를 만들지 못했습니다. 위 마지막 피드백을 참고해 주세요.
        </p>
      )}
      {footer ? <div className="mt-5 text-meta text-[var(--text-muted)]">{footer}</div> : null}
    </section>
  );
}
