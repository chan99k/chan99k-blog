import type { ClosingReport } from "@interview-domain/interview/ClosingReport";
import AssistantText from "./AssistantText";

interface Props {
  report: ClosingReport | null;
}

const SECTIONS: { label: string; key: keyof ClosingReport }[] = [
  { label: "총평", key: "summary" },
  { label: "강점", key: "strengths" },
  { label: "약점", key: "weaknesses" },
  { label: "다음 연습", key: "next" },
];

export default function ResultCard({ report }: Props) {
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
    </section>
  );
}
