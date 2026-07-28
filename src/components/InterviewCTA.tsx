// 홈 Hero 아래 면접 진입 CTA. 크리덴셜을 전달하지 않는 순수 네비게이션 앵커.
// 코드블록 모티프를 이어받아 interview 진입 프레임과 pixel-match의 기준점이 된다.
export default function InterviewCTA() {
  return (
    <section className="animate-fade-in animate-delay-1 mb-16">
      <a
        href="https://interview.chan99k.dev"
        className="group block rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-8 shadow-sm transition-all duration-200 hover:border-[var(--accent)] hover:shadow-md"
        style={{ fontFamily: "var(--font-code)" }}
      >
        <p className="code-label mb-4">{"// start_interview()"}</p>
        <div className="flex items-center justify-between text-body">
          <span className="text-[var(--text-primary)]">AI 모의면접 시작하기</span>
          <span className="text-[var(--accent)] transition-transform group-hover:translate-x-1">
            →
          </span>
        </div>
      </a>
    </section>
  );
}
