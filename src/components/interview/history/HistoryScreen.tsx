"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { loginHref } from "@/lib/interviewTarget";
import HistoryDetailView from "./HistoryDetail";
import HistoryList from "./HistoryList";

const PATH = "/interview/history";

/**
 * `/interview/history` 의 화면을 주소의 `?s=` 로 고른다(ADR-045 결정 10).
 *
 * - s 없음: 지난 면접의 목록, 통계, 오늘의 질문 기록
 * - s 가 세션 id: 그 면접의 대화, 종료 리포트, 표현 후보
 *
 * 세션마다 정적 페이지를 둘 수 없어서(output: 'export', 세션 id 는 빌드 때 모른다) 주소의
 * 쿼리로 고른다. `/interview?q=` 와 같은 방식이다.
 */
export default function HistoryScreen() {
  const sessionId = useSearchParams().get("s");
  // 로그인 뒤 보던 기록으로 돌아온다. 받는 쪽(워커 return-to.ts)이 같은 오리진의 경로만 받는다
  const login = loginHref(sessionId ? `${PATH}?s=${encodeURIComponent(sessionId)}` : PATH);

  return (
    <section className="flex flex-1 flex-col px-[var(--spacing-page-mobile)] py-8 md:px-[var(--spacing-page)]">
      <div className="mx-auto flex w-full max-w-[720px] flex-1 flex-col">
        <header className="mb-8">
          <h1
            className="text-post font-bold text-[var(--text-primary)]"
            style={{ fontFamily: "var(--font-heading)" }}
          >
            면접 기록
          </h1>
          <p className="mt-1 text-meta text-[var(--text-muted)]" style={{ fontFamily: "var(--font-label)" }}>
            {sessionId ? (
              // Link 가 아니라 a 다. 같은 경로에서 쿼리만 떼는 Link 는 눌러도 주소가 바뀌지
              // 않았다(wrangler dev 에서 실측, `/interview?q=` 의 "다른 질문 고르기"도 같다).
              // 문서를 새로 받으면 확실히 목록으로 간다
              <a href={PATH} className="underline underline-offset-4">
                목록으로
              </a>
            ) : (
              <Link href="/interview" className="underline underline-offset-4">
                면접 연습으로 가기
              </Link>
            )}
          </p>
        </header>

        {/* key 로 세션이 바뀔 때 상세의 상태(불러온 대화, 지우기 확인)를 새로 시작한다 */}
        {sessionId ? (
          <HistoryDetailView key={sessionId} sessionId={sessionId} loginHref={login} />
        ) : (
          <HistoryList loginHref={login} />
        )}
      </div>
    </section>
  );
}
