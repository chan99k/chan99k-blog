import { describe, expect, it } from "vitest";
import { INTERVIEW_QUESTIONS } from "@interview-domain/interview/Question";
import { loginHref, resolveInterviewTarget } from "./interviewTarget";

// 서울 2026-12-02 09:00
const NOW = new Date("2026-12-02T00:00:00Z");

describe("resolveInterviewTarget", () => {
  it.each([null, ""])("q 가 없으면(%j) 질문 선택 화면이다", (q) => {
    expect(resolveInterviewTarget(q, NOW)).toEqual({ kind: "select" });
  });

  it("면접 질문의 id 면 그 질문이 고정된다", () => {
    const question = INTERVIEW_QUESTIONS[0];
    expect(resolveInterviewTarget(question.id, NOW)).toEqual({ kind: "question", question });
  });

  it("날짜면 그 날의 오늘의 질문이다", () => {
    expect(resolveInterviewTarget("2026-11-28", NOW)).toEqual({
      kind: "today",
      date: "2026-11-28",
      isToday: false,
    });
  });

  it("오늘 날짜와 today 는 서울 기준 오늘을 가리킨다", () => {
    const expected = { kind: "today", date: "2026-12-02", isToday: true };
    expect(resolveInterviewTarget("2026-12-02", NOW)).toEqual(expected);
    expect(resolveInterviewTarget("today", NOW)).toEqual(expected);
  });

  it("UTC 로는 전날이어도 서울 날짜를 쓴다", () => {
    const lateUtc = new Date("2026-12-01T15:30:00Z"); // 서울 12-02 00:30
    expect(resolveInterviewTarget("today", lateUtc)).toMatchObject({ date: "2026-12-02" });
  });

  it.each(["no-such-question", "2026-1-1", "<script>"])("모르는 값 %j 는 unknown 이다", (q) => {
    expect(resolveInterviewTarget(q, NOW)).toEqual({ kind: "unknown" });
  });
});

describe("loginHref", () => {
  it("지금 보던 주소를 next 에 실어 /admin 으로 보낸다", () => {
    expect(loginHref("/interview?q=2026-12-02")).toBe("/admin?next=%2Finterview%3Fq%3D2026-12-02");
  });

  it("next 를 풀면 원래 주소가 그대로 나온다", () => {
    const href = loginHref("/interview?q=java-gc-pause&x=1");
    expect(new URL(href, "https://example.com").searchParams.get("next")).toBe(
      "/interview?q=java-gc-pause&x=1",
    );
  });
});
