"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import TodayQuestion from "@/components/today/TodayQuestion";
import { resolveInterviewTarget } from "@/lib/interviewTarget";
import InterviewEntry from "./InterviewEntry";

/**
 * `/interview` 의 화면을 주소의 `?q=` 로 고른다(ADR-045 결정 1).
 *
 * - q 없음: 질문 선택
 * - q 가 면접 질문의 id: 그 질문이 고정된 면접
 * - q 가 날짜 또는 today: 그 날의 오늘의 질문(알림 링크가 여기로 온다)
 *
 * 정적 HTML 에는 주소가 없으니 질문 선택 화면으로 그려지고, 하이드레이션 뒤에 q 가 읽힌다.
 * key 를 주는 이유: 같은 페이지 안에서 q 만 바뀌어도(다른 질문 고르기, 오늘의 질문으로
 * 가기) 앞 화면의 대화 상태를 들고 가지 않게 한다.
 */
export default function InterviewScreen() {
  const q = useSearchParams().get("q");
  const target = useMemo(() => resolveInterviewTarget(q, new Date()), [q]);

  if (target.kind === "today") {
    return <TodayQuestion key={target.date} date={target.date} isToday={target.isToday} />;
  }
  if (target.kind === "question") {
    return <InterviewEntry key={target.question.id} pinned={target.question} />;
  }
  return <InterviewEntry key="select" unknownQuery={target.kind === "unknown"} />;
}
