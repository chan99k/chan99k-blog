import type { InterviewQuestion } from "@interview-domain/interview/Question";

interface Props {
  question: InterviewQuestion | null;
  /** 없으면 "다른 질문" 단추를 그리지 않는다. 주소가 질문을 정한 경우다 */
  onRefresh?: () => void;
}

/**
 * 카드 위에 질문 하나를 띄운다. 참조 디자인에서 캐릭터/아이콘이 있던 자리다.
 *
 * question이 null인 첫 프레임에도 같은 높이를 차지해야 한다 — 질문은 마운트 후
 * 클라이언트에서 뽑히므로(빌드타임에 고르면 새로고침해도 안 바뀐다), 높이를
 * 예약해 두지 않으면 하이드레이션 직후 카드가 아래로 밀린다.
 */
export default function QuestionSpotlight({ question, onRefresh }: Props) {
  return (
    <div className="mb-10 flex min-h-[7.5rem] w-full flex-col items-center justify-end text-center">
      <p className="code-label mb-4">{"// interview_question"}</p>

      <p
        className="max-w-[38rem] text-balance leading-relaxed text-[var(--text-primary)] transition-opacity duration-300"
        style={{
          fontFamily: "var(--font-body)",
          fontSize: "clamp(1.0625rem, 2.2vw, 1.375rem)",
          wordBreak: "keep-all",
          overflowWrap: "anywhere",
          opacity: question ? 1 : 0,
        }}
      >
        {question?.text ?? " "}
      </p>

      {onRefresh ? (
      <button
        type="button"
        onClick={onRefresh}
        aria-label="다른 질문 뽑기"
        title="다른 질문 뽑기"
        className="mt-4 flex items-center gap-1.5 rounded-sm border border-[var(--border)] px-2.5 py-1 text-meta text-[var(--text-muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
        style={{ fontFamily: "var(--font-label)" }}
      >
        <svg
          width="11"
          height="11"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          <polyline points="21 3 21 9 15 9" />
        </svg>
        다른 질문
      </button>
      ) : null}
    </div>
  );
}
