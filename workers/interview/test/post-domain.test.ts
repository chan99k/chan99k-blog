import { describe, it, expect } from "vitest";
import {
  decide,
  PostReplayError,
  resolveState,
  stateMismatchNotice,
  frontmatterStatus,
  nextState,
  POST_STATES,
  replay,
  type PostEvent,
  type PostState,
} from "../src/domain/post/PostLifecycle";

const at = (s: string) => `2026-10-${s}T00:00:00.000Z`;
const ev = (type: PostEvent["type"], day: string, extra: Record<string, unknown> = {}): PostEvent =>
  ({ type, at: at(day), actor: "owner", ...extra }) as PostEvent;

describe("nextState - 허용된 전이", () => {
  it.each<[PostState, PostEvent["type"], PostState]>([
    ["draft", "edited", "draft"],
    ["draft", "submitted", "review"],
    ["draft", "archived", "archived"],
    ["review", "edited", "review"],
    ["review", "returned", "draft"],
    ["review", "published", "published"],
    ["review", "archived", "archived"],
    ["published", "edited", "published"],
    ["published", "unpublished", "draft"],
    ["published", "archived", "archived"],
    ["archived", "restored", "draft"],
  ])("%s + %s -> %s", (state, event, expected) => {
    expect(nextState(state, event)).toBe(expected);
  });
});

describe("nextState - 금지된 전이 (표의 빈 칸 일부)", () => {
  it.each<[PostState, PostEvent["type"]]>([
    ["draft", "returned"],
    ["draft", "published"],
    ["draft", "unpublished"],
    ["draft", "restored"],
    ["review", "submitted"],
    ["review", "unpublished"],
    ["review", "restored"],
    ["published", "submitted"],
    ["published", "returned"],
    ["published", "restored"],
    ["archived", "edited"],
    ["archived", "submitted"],
    ["archived", "archived"],
  ])("%s + %s -> null", (state, event) => {
    expect(nextState(state, event)).toBeNull();
  });
});

describe("replay", () => {
  it("created 하나만 있으면 draft다", () => {
    const snap = replay([ev("created", "01")]);
    expect(snap).toEqual({
      state: "draft",
      version: 1,
      createdAt: at("01"),
      updatedAt: at("01"),
      publishedAt: undefined,
    });
  });

  it("created -> edited -> submitted -> published 전체 경로를 접는다", () => {
    const events = [
      ev("created", "01"),
      ev("edited", "02", { fields: ["title"] }),
      ev("submitted", "03"),
      ev("published", "04"),
    ];
    const snap = replay(events);
    expect(snap.state).toBe("published");
    expect(snap.version).toBe(4);
    expect(snap.createdAt).toBe(at("01"));
    expect(snap.updatedAt).toBe(at("04"));
    expect(snap.publishedAt).toBe(at("04"));
  });

  it("published 이후 unpublish하면 publishedAt은 유지되고 state만 draft로 돌아간다", () => {
    const snap = replay([
      ev("created", "01"),
      ev("submitted", "02"),
      ev("published", "03"),
      ev("unpublished", "04"),
    ]);
    expect(snap.state).toBe("draft");
    expect(snap.publishedAt).toBe(at("03"));
  });

  it("빈 배열은 던진다", () => {
    expect(() => replay([])).toThrow(/이벤트가 없는/);
  });

  it("첫 이벤트가 created가 아니면 던진다", () => {
    expect(() => replay([ev("edited", "01", { fields: [] })])).toThrow(/첫 이벤트는 created/);
  });

  it("created가 중간에 다시 나오면 던진다", () => {
    expect(() => replay([ev("created", "01"), ev("created", "02")])).toThrow(/한 번만 허용/);
  });

  it("draft에서 published로 바로 뛰면(표에 없는 전이) 던진다", () => {
    expect(() => replay([ev("created", "01"), ev("published", "02")])).toThrow(/허용되지 않습니다/);
  });
});

describe("decide", () => {
  it("현재 상태가 null일 때 create만 허용한다", () => {
    const result = decide(null, { type: "create", at: at("01") });
    expect(result).toEqual({
      ok: true,
      events: [{ type: "created", at: at("01"), actor: "owner" }],
    });
  });

  it("이미 생성된 포스트에 create를 다시 보내면 에러를 돌려준다(던지지 않는다)", () => {
    const result = decide("draft", { type: "create", at: at("01") });
    expect(result.ok).toBe(false);
  });

  it("생성 전 포스트에 edit을 보내면 에러를 돌려준다", () => {
    const result = decide(null, { type: "edit", at: at("01"), fields: ["title"] });
    expect(result.ok).toBe(false);
  });

  it("edit은 변경된 필드 이름만 싣고 본문은 싣지 않는다", () => {
    const result = decide("draft", { type: "edit", at: at("01"), fields: ["title", "tags"] });
    expect(result).toEqual({
      ok: true,
      events: [{ type: "edited", at: at("01"), actor: "owner", fields: ["title", "tags"] }],
    });
  });

  it("허용되지 않는 전이는 이벤트를 만들지 않고 에러만 돌려준다", () => {
    const result = decide("archived", { type: "submit", at: at("01") });
    expect(result).toEqual({ ok: false, error: "archived 상태에서 submit는 허용되지 않습니다" });
  });

  it("publish는 review에서만 허용된다", () => {
    expect(decide("review", { type: "publish", at: at("01") }).ok).toBe(true);
    expect(decide("draft", { type: "publish", at: at("01") }).ok).toBe(false);
  });
});

describe("frontmatterStatus", () => {
  it("published만 published, 나머지 세 상태는 전부 draft로 적힌다", () => {
    for (const state of POST_STATES) {
      expect(frontmatterStatus(state)).toBe(state === "published" ? "published" : "draft");
    }
  });
});

describe("이관 글 기점(adoptedFrom, C9K-366)", () => {
  it("adoptedFrom 이 published 인 created 는 published 에서 접기 시작한다", () => {
    const snap = replay([ev("created", "01", { adoptedFrom: "published" }), ev("unpublished", "02")]);
    expect(snap.state).toBe("draft");
    expect(replay([ev("created", "01", { adoptedFrom: "published" })]).state).toBe("published");
  });

  it("adoptedFrom 이 없으면 예전처럼 draft 에서 시작한다", () => {
    expect(replay([ev("created", "01")]).state).toBe("draft");
  });

  it("decide(create) 는 adoptedFrom 을 이벤트에 싣고, 없으면 키를 만들지 않는다", () => {
    expect(decide(null, { type: "create", at: at("01"), adoptedFrom: "published" })).toEqual({
      ok: true,
      events: [{ type: "created", at: at("01"), actor: "owner", adoptedFrom: "published" }],
    });
    expect(decide(null, { type: "create", at: at("01") })).toEqual({
      ok: true,
      events: [{ type: "created", at: at("01"), actor: "owner" }],
    });
  });

  it("resolveState: 로그가 없으면 frontmatter 가 단계다 (status 키가 없으면 velite 기본값 draft)", () => {
    expect(resolveState([], "published")).toEqual({ state: "published", mismatch: false });
    expect(resolveState([], "draft")).toEqual({ state: "draft", mismatch: false });
    expect(resolveState([], undefined)).toEqual({ state: "draft", mismatch: false });
  });

  it("resolveState: 로그와 frontmatter 가 맞으면 로그의 세부 단계를 쓴다 (파일 draft + 로그 review 는 어긋남이 아니다)", () => {
    expect(resolveState([ev("created", "01"), ev("submitted", "02")], "draft")).toEqual({ state: "review", mismatch: false });
    expect(resolveState([ev("created", "01"), ev("archived", "02")], undefined)).toEqual({ state: "archived", mismatch: false });
  });

  it("resolveState: 어긋나면 frontmatter 를 따르고 mismatch 를 세운다", () => {
    const published = [ev("created", "01"), ev("submitted", "02"), ev("published", "03")];
    expect(resolveState(published, "draft")).toEqual({ state: "draft", mismatch: true });
    expect(resolveState([ev("created", "01"), ev("submitted", "02")], "published")).toEqual({ state: "published", mismatch: true });
  });

  it("stateMismatchNotice: 기록상 status(파일의 반대쪽)와 두 복구 길을 담는다", () => {
    const notice = stateMismatchNotice("p", "published");
    expect(notice).toContain("이벤트 기록(draft)과 frontmatter 의 status(published)");
    expect(notice).toContain("status 를 draft 로 기록에 맞추거나");
    expect(notice).toContain("content/.events/p.jsonl");
    expect(stateMismatchNotice("p", undefined)).toContain("status 를 published 로 기록에 맞추거나");
  });

  it("replay: adoptedFrom 이 draft|published 밖이면 PostReplayError", () => {
    expect(() => replay([ev("created", "01", { adoptedFrom: "review" })])).toThrow(PostReplayError);
    expect(() => replay([ev("created", "01", { adoptedFrom: 1 })])).toThrow(PostReplayError);
  });
});
