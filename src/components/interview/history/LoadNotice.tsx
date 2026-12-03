import type { Loaded } from "./useLoad";

interface Props {
  state: Loaded<unknown>;
  loginHref: string;
  /** 로그인 안내에 넣는 화면 이름. 승인 화면이 같은 안내를 쓴다 */
  subject?: string;
}

/** 불러오는 중, 로그인 필요, 실패의 안내. 준비됐으면 아무것도 그리지 않는다 */
export default function LoadNotice({ state, loginHref, subject = "면접 기록" }: Props) {
  if (state.phase === "loading") {
    return <p className="text-body text-[var(--text-muted)]">불러오는 중입니다…</p>;
  }
  if (state.phase === "login") {
    return (
      <p role="status" className="text-body leading-relaxed text-[var(--text-secondary)]">
        {subject}은 소유자만 볼 수 있습니다.{" "}
        {/* Link 가 아니라 a 다. /admin 은 정적 페이지가 아니라 워커 경로다 */}
        <a href={loginHref} className="underline underline-offset-4">
          로그인하러 가기
        </a>
      </p>
    );
  }
  if (state.phase === "failed") {
    return (
      <p role="alert" className="text-body leading-relaxed text-[var(--text-muted)]">
        {state.message}
      </p>
    );
  }
  return null;
}
