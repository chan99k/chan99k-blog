import { describe, expect, it } from "vitest";
import { getRouteInfo } from "./routeInfo";
import { buildSuggestions } from "./chatbar";
import {
  MAX_SELECTION_PARAGRAPHS,
  activeAttachment,
  buildAttachment,
  docForRoute,
  selectionPayload,
  squash,
  squashedLength,
} from "./selection";

const para = (id: string, full: string, beforeStart: string, beforeEnd: string) => ({ id, full, beforeStart, beforeEnd });

describe("선택 첨부의 위치 계산 (조각 6, C9K-433)", () => {
  it("빌드와 같은 접기로 위치를 잰다(앞 공백은 빼고, 공백 묶음은 한 칸)", () => {
    expect(squash("  재시도가\n  중복  결제를 ")).toBe("재시도가 중복 결제를");
    expect(squashedLength("  재시도가\n  ")).toBe(5);
    expect(squashedLength("")).toBe(0);
  });

  it("한 문단 안의 선택은 그 문단의 시작과 끝 위치가 된다", () => {
    const full = "\n  재시도가 중복 결제를 3건 만들었다.\n";
    const result = buildAttachment("post:retry", [para("p-why-1", full, "\n  재시도가 ", "\n  재시도가 중복 결제를")]);
    expect(result).toEqual({
      ok: true,
      attachment: { doc: "post:retry", paragraphs: [{ id: "p-why-1", start: 5, end: 11 }], preview: "중복 결제를" },
    });
  });

  it("여러 문단에 걸친 선택은 첫 문단의 시작부터 마지막 문단의 끝까지다. 빈 문단은 뺀다", () => {
    const result = buildAttachment("post:retry", [
      para("p-a-1", "첫 문단이다.", "첫 ", "첫 문단이다."),
      para("p-a-2", "둘째 문단.", "", "둘째 문단."),
      para("p-a-3", "셋째", "", ""),
    ]);
    expect(result.ok && result.attachment.paragraphs).toEqual([
      { id: "p-a-1", start: 2, end: 7 },
      { id: "p-a-2", start: 0, end: 6 },
    ]);
  });

  it("위치는 문단 길이 안으로 자른다", () => {
    const result = buildAttachment("post:retry", [para("p-1", "짧다", "", "짧다 그리고 더")]);
    expect(result.ok && result.attachment.paragraphs).toEqual([{ id: "p-1", start: 0, end: 2 }]);
  });

  it(`${MAX_SELECTION_PARAGRAPHS}문단을 넘으면 첨부하지 않는다`, () => {
    const four = [1, 2, 3, 4].map((n) => para(`p-${n}`, "글자", "", "글자"));
    expect(buildAttachment("post:x", four)).toEqual({ ok: false, reason: "too_many" });
    expect(buildAttachment("post:x", four.slice(0, 3)).ok).toBe(true);
  });

  it("빈 선택은 첨부하지 않는다", () => {
    expect(buildAttachment("post:x", [para("p-1", "글자", "글", "글")])).toEqual({ ok: false, reason: "empty" });
  });

  it("서버에 보내는 모양에는 고른 글자가 없다", () => {
    const result = buildAttachment("post:retry", [para("p-why-1", "비밀 같은 글자", "", "비밀 같은 글자")]);
    if (!result.ok) throw new Error("첨부 실패");
    const payload = selectionPayload(result.attachment);
    expect(payload).toEqual({ doc: "post:retry", paragraphs: [{ id: "p-why-1", start: 0, end: 8 }] });
    expect(JSON.stringify(payload)).not.toContain("비밀");
  });

  it("글과 프로젝트 소개 화면에서만 문서 이름이 정해진다", () => {
    expect(docForRoute(getRouteInfo("/blog/retry"))).toBe("post:retry");
    expect(docForRoute(getRouteInfo("/projects/giftify"))).toBe("project:giftify");
    expect(docForRoute(getRouteInfo("/blog"))).toBeNull();
    expect(docForRoute(getRouteInfo("/"))).toBeNull();
  });
});

describe("채팅을 쓸 수 없으면 첨부는 없는 것과 같다 (2026-12-04 소유자 결정)", () => {
  const result = buildAttachment("post:retry", [para("p-1", "글자 하나", "", "글자 하나")]);
  if (!result.ok) throw new Error("첨부 실패");
  const attachment = result.attachment;

  it("canAttach 가 false 면 붙어 있는 첨부도 null 이다", () => {
    expect(activeAttachment(false, attachment)).toBeNull();
    expect(activeAttachment(true, attachment)).toBe(attachment);
    expect(activeAttachment(true, null)).toBeNull();
  });

  it("꺼짐과 익명(canAttach false)이면 제안 순서가 그대로다", () => {
    const base = buildSuggestions({ query: "projects", index: [], owner: false });
    const off = buildSuggestions({
      query: "projects",
      index: [],
      owner: false,
      preferQuestion: activeAttachment(false, attachment) !== null,
    });
    expect(off).toEqual(base);
    expect(base[0].kind).not.toBe("question");
    const on = buildSuggestions({ query: "projects", index: [], owner: false, preferQuestion: activeAttachment(true, attachment) !== null });
    expect(on[0].kind).toBe("question");
  });
});
