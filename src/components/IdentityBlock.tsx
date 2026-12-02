/**
 * 코드 블록 형태의 identity 카드.
 *
 * 원래 랜딩 히어로였다. 루트가 면접 진입 화면이던 동안 about-me로 옮겨 왔고,
 * 거기서는 기존 헤더의 역할·모토 두 줄을 대신한다 — 같은 사실을 한 페이지에서
 * 두 번 말하지 않기 위해서다. 면접이 /interview 로 옮겨 간 뒤로는 임시 첫 화면(/)도 쓴다.
 */
export default function IdentityBlock() {
  return (
    <div
      className="rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-8 shadow-sm"
      style={{ fontFamily: "var(--font-code)" }}
    >
      <div className="space-y-3 text-body leading-relaxed">
        <div>
          <span className="text-[var(--text-muted)]">{"// "}</span>
          <span className="text-[var(--text-secondary)]">developer</span>
        </div>
        <div>
          <span className="text-[var(--accent)]">const</span>
          <span className="text-[var(--text-primary)]"> chan99k </span>
          <span className="text-[var(--text-muted)]">= {"{"}</span>
        </div>
        <div className="pl-6">
          <span className="text-[var(--text-secondary)]">role</span>
          <span className="text-[var(--text-muted)]">: </span>
          <span className="text-[var(--accent)]">&quot;백엔드 개발자&quot;</span>
          <span className="text-[var(--text-muted)]">,</span>
        </div>
        <div className="pl-6">
          <span className="text-[var(--text-secondary)]">stack</span>
          <span className="text-[var(--text-muted)]">: [</span>
          <span className="text-[var(--accent)]">&quot;Spring&quot;</span>
          <span className="text-[var(--text-muted)]">, </span>
          <span className="text-[var(--accent)]">&quot;Kotlin&quot;</span>
          <span className="text-[var(--text-muted)]">, </span>
          <span className="text-[var(--accent)]">&quot;Java&quot;</span>
          <span className="text-[var(--text-muted)]">],</span>
        </div>
        <div className="pl-6">
          <span className="text-[var(--text-secondary)]">motto</span>
          <span className="text-[var(--text-muted)]">: </span>
          <span className="text-[var(--accent)]">
            &quot;망상을 상상으로, 상상을 다시 현상으로&quot;
          </span>
        </div>
        <div>
          <span className="text-[var(--text-muted)]">{"}"}</span>
          <span className="text-[var(--text-muted)]">;</span>
        </div>
      </div>
    </div>
  );
}
