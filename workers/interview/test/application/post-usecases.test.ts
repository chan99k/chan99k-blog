import { describe, it, expect } from "vitest";
import type { PostEventLog, PostRecord, PostStore } from "../../src/application/ports";
import { listPosts } from "../../src/application/usecases/ListPosts";
import { readPost } from "../../src/application/usecases/ReadPost";
import { savePostDraft } from "../../src/application/usecases/SavePostDraft";
import { transitionPost } from "../../src/application/usecases/TransitionPost";
import type { PostEvent } from "../../src/domain/post/PostLifecycle";
import { AppError } from "../../src/errors";

/** 순수 메모리 구현 - KV도 파일도 아니다. ADR-035가 이걸 가능하게 만든 이유다 */
function memoryPostStore(): PostStore & { all: () => PostRecord[] } {
  const byslug = new Map<string, PostRecord>();
  return {
    all: () => [...byslug.values()],
    list: async () => [...byslug.values()],
    find: async (slug) => byslug.get(slug) ?? null,
    save: async (record) => void byslug.set(record.slug, record),
  };
}

function memoryPostEventLog(): PostEventLog & { all: (slug: string) => PostEvent[] } {
  const bySlug = new Map<string, PostEvent[]>();
  return {
    all: (slug) => bySlug.get(slug) ?? [],
    append: async (slug, event) => {
      const list = bySlug.get(slug) ?? [];
      list.push(event);
      bySlug.set(slug, list);
    },
    read: async (slug) => bySlug.get(slug) ?? [],
  };
}

const NOW = new Date("2026-10-27T03:00:00.000Z");

function depsFor(posts: PostStore, postEvents: PostEventLog) {
  return { posts, postEvents };
}

describe("savePostDraft", () => {
  it("이벤트가 없는 slug는 created를 남기고 draft로 저장한다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();

    const record = await savePostDraft(depsFor(posts, postEvents), {
      slug: "new-post",
      category: "infra",
      title: "새 글",
      summary: "요약",
      tags: ["kubernetes"],
      body: "본문",
      now: NOW,
    });

    expect(record.frontmatter.status).toBe("draft");
    expect(postEvents.all("new-post")).toEqual([
      { type: "created", at: NOW.toISOString(), actor: "owner" },
    ]);
  });

  it("두 번째 저장은 바뀐 필드 이름만 담아 edited를 남긴다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    const input = {
      slug: "p",
      category: "infra",
      title: "제목",
      summary: "요약",
      tags: ["a"],
      body: "본문",
      now: NOW,
    };
    await savePostDraft(depsFor(posts, postEvents), input);

    const later = new Date(NOW.getTime() + 1000);
    await savePostDraft(depsFor(posts, postEvents), { ...input, title: "바뀐 제목", now: later });

    const events = postEvents.all("p");
    expect(events).toHaveLength(2);
    expect(events[1]).toEqual({
      type: "edited",
      at: later.toISOString(),
      actor: "owner",
      fields: ["title"],
    });
  });

  it("아무것도 안 바뀌었으면 edited를 남기지 않는다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    const input = {
      slug: "p",
      category: "infra",
      title: "제목",
      summary: "요약",
      tags: ["a"],
      body: "본문",
      now: NOW,
    };
    await savePostDraft(depsFor(posts, postEvents), input);
    await savePostDraft(depsFor(posts, postEvents), { ...input, now: new Date(NOW.getTime() + 1000) });

    expect(postEvents.all("p")).toHaveLength(1);
  });

  it("title이 101자면 VALIDATION_ERROR", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    const err = await savePostDraft(depsFor(posts, postEvents), {
      slug: "p",
      category: "infra",
      title: "a".repeat(101),
      summary: "요약",
      tags: ["a"],
      body: "본문",
      now: NOW,
    }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("category가 enum 밖이면 VALIDATION_ERROR", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    const err = await savePostDraft(depsFor(posts, postEvents), {
      slug: "p",
      category: "not-a-category",
      title: "제목",
      summary: "요약",
      tags: ["a"],
      body: "본문",
      now: NOW,
    }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
  });

  it("tags가 0개면 VALIDATION_ERROR", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    const err = await savePostDraft(depsFor(posts, postEvents), {
      slug: "p",
      category: "infra",
      title: "제목",
      summary: "요약",
      tags: [],
      body: "본문",
      now: NOW,
    }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
  });

  it("slug에 대문자가 섞이면 VALIDATION_ERROR", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    const err = await savePostDraft(depsFor(posts, postEvents), {
      slug: "Not-Ok",
      category: "infra",
      title: "제목",
      summary: "요약",
      tags: ["a"],
      body: "본문",
      now: NOW,
    }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
  });
});

describe("transitionPost", () => {
  async function createdPost(posts: PostStore, postEvents: PostEventLog, slug = "p") {
    await savePostDraft(depsFor(posts, postEvents), {
      slug,
      category: "infra",
      title: "제목",
      summary: "요약",
      tags: ["a"],
      body: "본문",
      now: NOW,
    });
  }

  it("submit -> publish 경로를 따라가며 frontmatter.status를 맞춘다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await createdPost(posts, postEvents);

    const submitted = await transitionPost(depsFor(posts, postEvents), {
      slug: "p",
      event: "submit",
      now: NOW,
    });
    expect(submitted.state).toBe("review");
    expect((await posts.find("p"))?.frontmatter.status).toBe("draft"); // review는 velite엔 draft로 적힌다

    const published = await transitionPost(depsFor(posts, postEvents), {
      slug: "p",
      event: "publish",
      now: new Date(NOW.getTime() + 1000),
    });
    expect(published.state).toBe("published");
    expect((await posts.find("p"))?.frontmatter.status).toBe("published");
  });

  it("draft에서 publish를 바로 호출하면 POST_TRANSITION_INVALID, 이벤트도 쓰지 않는다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await createdPost(posts, postEvents);

    const err = await transitionPost(depsFor(posts, postEvents), {
      slug: "p",
      event: "publish",
      now: NOW,
    }).catch((e) => e);

    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: "POST_TRANSITION_INVALID", status: 409 });
    expect(postEvents.all("p")).toHaveLength(1); // created만, publish는 안 붙었다
  });

  it("존재하지 않는 slug는 POST_NOT_FOUND", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    const err = await transitionPost(depsFor(posts, postEvents), {
      slug: "nope",
      event: "submit",
      now: NOW,
    }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: "POST_NOT_FOUND" });
  });

  it("archive -> restore는 draft로 되돌린다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await createdPost(posts, postEvents);
    await transitionPost(depsFor(posts, postEvents), { slug: "p", event: "archive", now: NOW });
    const restored = await transitionPost(depsFor(posts, postEvents), {
      slug: "p",
      event: "restore",
      now: new Date(NOW.getTime() + 1000),
    });
    expect(restored.state).toBe("draft");
  });
});

describe("readPost", () => {
  it("record, 실제 state, 이벤트 이력을 함께 돌려준다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await savePostDraft(depsFor(posts, postEvents), {
      slug: "p",
      category: "infra",
      title: "제목",
      summary: "요약",
      tags: ["a"],
      body: "본문",
      now: NOW,
    });
    await transitionPost(depsFor(posts, postEvents), { slug: "p", event: "submit", now: NOW });

    const result = await readPost(depsFor(posts, postEvents), { slug: "p" });
    expect(result.state).toBe("review");
    expect(result.events).toHaveLength(2);
    expect(result.record.frontmatter.title).toBe("제목");
  });

  it("없는 slug는 POST_NOT_FOUND", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    const err = await readPost(depsFor(posts, postEvents), { slug: "nope" }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: "POST_NOT_FOUND" });
  });

  it("slug 형식이 아니면 저장소를 열기 전에 VALIDATION_ERROR (경로 이탈 차단)", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    for (const slug of ["../ADR", "a/b", "A", ""]) {
      const read = await readPost(depsFor(posts, postEvents), { slug }).catch((e) => e);
      expect(read, slug).toMatchObject({ code: "VALIDATION_ERROR" });
      const moved = await transitionPost(depsFor(posts, postEvents), { slug, event: "submit", now: NOW }).catch(
        (e) => e,
      );
      expect(moved, slug).toMatchObject({ code: "VALIDATION_ERROR" });
    }
  });
});

describe("listPosts", () => {
  it("이벤트 로그가 있는 글은 실제 state를, 없는 글(이관 글 등)은 draft를 보여준다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await savePostDraft(depsFor(posts, postEvents), {
      slug: "p1",
      category: "infra",
      title: "제목1",
      summary: "요약",
      tags: ["a"],
      body: "본문",
      now: NOW,
    });
    await transitionPost(depsFor(posts, postEvents), { slug: "p1", event: "submit", now: NOW });
    // 이관 글: frontmatter만 있고 이벤트 로그가 없다
    await posts.save({
      slug: "legacy",
      category: "infra",
      frontmatter: {
        title: "이관 글",
        summary: "요약",
        publishedAt: "2026-01-01",
        category: "infra",
        tags: ["a"],
        status: "draft",
      },
      body: "본문",
    });

    const items = await listPosts(depsFor(posts, postEvents));
    const bySlug = Object.fromEntries(items.map((i) => [i.slug, i]));
    expect(bySlug.p1.state).toBe("review");
    expect(bySlug.legacy.state).toBe("draft");
  });

  it("이벤트 로그가 깨진 글 하나 때문에 목록 전체가 실패하지 않는다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await savePostDraft(depsFor(posts, postEvents), {
      slug: "ok",
      category: "infra",
      title: "정상",
      summary: "요약",
      tags: ["a"],
      body: "본문",
      now: NOW,
    });
    await posts.save({
      slug: "broken",
      category: "infra",
      frontmatter: { title: "깨짐", summary: "요약", publishedAt: "2026-01-01", category: "infra", tags: ["a"], status: "draft" },
      body: "본문",
    });
    // created 없이 published 부터 시작하는 로그는 replay 가 거부한다
    await postEvents.append("broken", { type: "published", at: NOW.toISOString(), actor: "owner" });

    const items = await listPosts(depsFor(posts, postEvents));
    const bySlug = Object.fromEntries(items.map((i) => [i.slug, i]));
    expect(bySlug.ok.state).toBe("draft");
    expect(bySlug.ok.eventsBroken).toBeUndefined();
    expect(bySlug.broken.eventsBroken).toBe(true);
    expect(bySlug.broken.state).toBe("draft");
  });
});

describe("savePostDraft edited 이벤트 잡음", () => {
  it("featured 키가 없던 글을 그대로 다시 저장해도 edited 를 쌓지 않는다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    const input = { slug: "f", category: "infra", title: "제목", summary: "요약", tags: ["a"], body: "본문", now: NOW };
    await savePostDraft(depsFor(posts, postEvents), input);
    // 이관 글처럼 featured 키가 없는 frontmatter 로 되돌린다
    const record = (await posts.find("f"))!;
    const { featured: _drop, ...rest } = record.frontmatter;
    void _drop;
    await posts.save({ ...record, frontmatter: rest as typeof record.frontmatter });

    await savePostDraft(depsFor(posts, postEvents), input);
    expect(postEvents.all("f").map((e) => e.type)).toEqual(["created"]);
  });
});

/** frontmatter 만 있고 이벤트 로그가 없는 이관 글 */
async function seedLegacy(posts: PostStore, slug: string, status: "draft" | "published") {
  await posts.save({
    slug,
    category: "infra",
    frontmatter: {
      title: `이관 ${slug}`,
      summary: "요약",
      publishedAt: "2026-01-01",
      category: "infra",
      tags: ["a"],
      status,
      updatedAt: "2026-01-02",
    },
    body: "본문",
  });
}

describe("이벤트 로그가 없는 기존 글 (C9K-366)", () => {
  it("published 이관 글을 발행 취소하면 draft 로 내려가고 frontmatter 에 반영된다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await seedLegacy(posts, "legacy", "published");

    const result = await transitionPost(depsFor(posts, postEvents), { slug: "legacy", event: "unpublish", now: NOW });

    expect(result.state).toBe("draft");
    expect(postEvents.all("legacy")).toEqual([
      { type: "created", at: NOW.toISOString(), actor: "owner", adoptedFrom: "published" },
      { type: "unpublished", at: NOW.toISOString(), actor: "owner" },
    ]);
    const saved = (await posts.find("legacy"))!;
    expect(saved.frontmatter.status).toBe("draft");
    expect(saved.frontmatter.updatedAt).toBe(NOW.toISOString());
  });

  it("draft 이관 글은 검토 요청 -> 발행으로 published 가 된다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await seedLegacy(posts, "legacy", "draft");

    await transitionPost(depsFor(posts, postEvents), { slug: "legacy", event: "submit", now: NOW });
    const later = new Date(NOW.getTime() + 1000);
    const result = await transitionPost(depsFor(posts, postEvents), { slug: "legacy", event: "publish", now: later });

    expect(result.state).toBe("published");
    expect(postEvents.all("legacy").map((e) => e.type)).toEqual(["created", "submitted", "published"]);
    expect(postEvents.all("legacy")[0]).toMatchObject({ adoptedFrom: "draft" });
    expect((await posts.find("legacy"))!.frontmatter.status).toBe("published");
  });

  it("허용되지 않는 전이는 409 이고 로그에 created 도 남기지 않는다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await seedLegacy(posts, "legacy", "draft");

    await expect(
      transitionPost(depsFor(posts, postEvents), { slug: "legacy", event: "publish", now: NOW }),
    ).rejects.toMatchObject({ code: "POST_TRANSITION_INVALID", status: 409 });
    expect(postEvents.all("legacy")).toEqual([]);
    expect((await posts.find("legacy"))!.frontmatter.status).toBe("draft");
  });

  it("published 이관 글을 저장만 하면 published 를 유지하고, 바뀐 필드만 edited 로 남긴다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await seedLegacy(posts, "legacy", "published");

    const record = await savePostDraft(depsFor(posts, postEvents), {
      slug: "legacy",
      category: "infra",
      title: "고친 제목",
      summary: "요약",
      tags: ["a"],
      body: "본문",
      now: NOW,
    });

    expect(record.frontmatter.status).toBe("published");
    expect(record.frontmatter.publishedAt).toBe("2026-01-01");
    expect(postEvents.all("legacy")).toEqual([
      { type: "created", at: NOW.toISOString(), actor: "owner", adoptedFrom: "published" },
      { type: "edited", at: NOW.toISOString(), actor: "owner", fields: ["title"] },
    ]);
  });

  it("파일 없이 로그만 남은 slug 로 저장하면 409 이고 created 를 또 쓰지 않는다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await postEvents.append("orphan", { type: "created", at: NOW.toISOString(), actor: "owner" });

    await expect(
      savePostDraft(depsFor(posts, postEvents), {
        slug: "orphan",
        category: "infra",
        title: "제목",
        summary: "요약",
        tags: ["a"],
        body: "본문",
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: "POST_TRANSITION_INVALID", status: 409 });
    expect(postEvents.all("orphan")).toHaveLength(1);
  });

  it("목록과 상세가 같은 상태를 보여 준다 (로그 없는 published, 로그 없는 draft, 로그 있는 글, 전이 직후)", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await seedLegacy(posts, "legacy-pub", "published");
    await seedLegacy(posts, "legacy-draft", "draft");
    await seedLegacy(posts, "moved", "published");
    await savePostDraft(depsFor(posts, postEvents), {
      slug: "logged",
      category: "infra",
      title: "제목",
      summary: "요약",
      tags: ["a"],
      body: "본문",
      now: NOW,
    });
    await transitionPost(depsFor(posts, postEvents), { slug: "logged", event: "submit", now: NOW });
    await transitionPost(depsFor(posts, postEvents), { slug: "moved", event: "unpublish", now: NOW });

    const expected: Record<string, string> = {
      "legacy-pub": "published",
      "legacy-draft": "draft",
      logged: "review",
      moved: "draft",
    };
    const items = await listPosts(depsFor(posts, postEvents));
    expect(items).toHaveLength(4);
    for (const item of items) {
      const detail = await readPost(depsFor(posts, postEvents), { slug: item.slug });
      expect(item.state).toBe(expected[item.slug]);
      expect(detail.state).toBe(item.state);
    }
  });
});

describe("이벤트 로그와 frontmatter 가 어긋난 글 (frontmatter 정본, 어긋나면 409)", () => {
  /** 로그는 published 까지 갔는데 파일 status 를 손으로 draft 로 내린 글 */
  async function seedHandDemoted(posts: PostStore, postEvents: PostEventLog & { all: (s: string) => PostEvent[] }) {
    await seedLegacy(posts, "demoted", "draft");
    await transitionPost(depsFor(posts, postEvents), { slug: "demoted", event: "submit", now: NOW });
    await transitionPost(depsFor(posts, postEvents), { slug: "demoted", event: "publish", now: NOW });
    const record = (await posts.find("demoted"))!;
    await posts.save({ ...record, frontmatter: { ...record.frontmatter, status: "draft" } });
    return { logBefore: [...postEvents.all("demoted")], fileBefore: structuredClone((await posts.find("demoted"))!) };
  }

  it("읽기는 409 를 내지 않고 frontmatter(draft)와 stateMismatch 를 목록과 상세에 똑같이 싣는다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await seedHandDemoted(posts, postEvents);

    const [item] = await listPosts(depsFor(posts, postEvents));
    const detail = await readPost(depsFor(posts, postEvents), { slug: "demoted" });
    expect(item.state).toBe("draft");
    expect(item.stateMismatch).toBe(true);
    expect(detail.state).toBe("draft");
    expect(detail.stateMismatch).toBe(true);
  });

  it("맞는 글에는 stateMismatch 키 자체가 없다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await seedLegacy(posts, "ok", "published");
    await transitionPost(depsFor(posts, postEvents), { slug: "ok", event: "unpublish", now: NOW });

    const [item] = await listPosts(depsFor(posts, postEvents));
    const detail = await readPost(depsFor(posts, postEvents), { slug: "ok" });
    expect("stateMismatch" in item).toBe(false);
    expect("stateMismatch" in detail).toBe(false);
  });

  it("저장은 409 POST_STATE_MISMATCH 이고 파일과 로그를 그대로 둔다 (status 가 published 로 되살아나지 않는다)", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    const { logBefore, fileBefore } = await seedHandDemoted(posts, postEvents);

    const later = new Date(NOW.getTime() + 60_000);
    const err = await savePostDraft(depsFor(posts, postEvents), {
      slug: "demoted",
      category: "infra",
      title: "고친 제목",
      summary: "요약",
      tags: ["a"],
      body: "고친 본문",
      now: later,
    }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: "POST_STATE_MISMATCH", status: 409 });
    expect((err as AppError).message).toContain("content/.events/demoted.jsonl");
    // 이력을 잃지 않는 복구 길도 함께 안내한다
    expect((err as AppError).message).toContain("frontmatter 의 status 를 published 로 기록에 맞추거나");
    expect(await posts.find("demoted")).toEqual(fileBefore);
    expect(postEvents.all("demoted")).toEqual(logBefore);
  });

  it("전이도 409 POST_STATE_MISMATCH 이고 로그와 파일을 그대로 둔다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    const { logBefore, fileBefore } = await seedHandDemoted(posts, postEvents);

    // 로그 기준(published)으로도, 파일 기준(draft)으로도 허용되는 전이가 각각 있지만 둘 다 막힌다
    for (const event of ["unpublish", "submit"] as const) {
      await expect(
        transitionPost(depsFor(posts, postEvents), { slug: "demoted", event, now: NOW }),
      ).rejects.toMatchObject({ code: "POST_STATE_MISMATCH", status: 409 });
    }
    expect(postEvents.all("demoted")).toEqual(logBefore);
    expect(await posts.find("demoted")).toEqual(fileBefore);
  });

  it("이벤트는 썼는데 파일 저장이 실패하면, 다음 쓰기에서 조용히 승격되지 않고 409 로 드러난다", async () => {
    const inner = memoryPostStore();
    let failNextSave = false;
    const posts: PostStore = {
      list: inner.list,
      find: inner.find,
      save: async (record) => {
        if (failNextSave) {
          failNextSave = false;
          throw new Error("디스크 쓰기 실패");
        }
        await inner.save(record);
      },
    };
    const postEvents = memoryPostEventLog();
    await seedLegacy(inner, "half", "draft");
    await transitionPost(depsFor(posts, postEvents), { slug: "half", event: "submit", now: NOW });

    failNextSave = true;
    await expect(
      transitionPost(depsFor(posts, postEvents), { slug: "half", event: "publish", now: NOW }),
    ).rejects.toThrow("디스크 쓰기 실패");
    // 로그에는 published 가 남았지만 파일은 draft 다
    expect(postEvents.all("half").map((e) => e.type)).toEqual(["created", "submitted", "published"]);
    expect((await inner.find("half"))!.frontmatter.status).toBe("draft");

    // 읽기는 파일(draft)을 보여 주며 어긋남을 알리고, 저장은 published 로 다시 쓰지 않는다
    expect(await readPost(depsFor(posts, postEvents), { slug: "half" })).toMatchObject({ state: "draft", stateMismatch: true });
    await expect(
      savePostDraft(depsFor(posts, postEvents), {
        slug: "half",
        category: "infra",
        title: "이관 half",
        summary: "요약",
        tags: ["a"],
        body: "본문",
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: "POST_STATE_MISMATCH", status: 409 });
    expect((await inner.find("half"))!.frontmatter.status).toBe("draft");
  });

  it("로그 파일을 지우면(빈 로그) 현재 frontmatter 상태로 다시 기록을 시작한다", async () => {
    const posts = memoryPostStore();
    const fresh = memoryPostEventLog();
    await seedHandDemoted(posts, memoryPostEventLog());

    const result = await transitionPost(depsFor(posts, fresh), { slug: "demoted", event: "submit", now: NOW });
    expect(result.state).toBe("review");
    expect(fresh.all("demoted")[0]).toMatchObject({ type: "created", adoptedFrom: "draft" });
  });
});

describe("이벤트 로그가 깨진 글 (읽기는 frontmatter 로 열고, 저장과 전이는 409 POST_EVENTS_BROKEN)", () => {
  /** created 없이 published 부터 시작하는 로그(규칙 밖 순서). 파일은 draft */
  async function seedBroken(posts: PostStore, postEvents: PostEventLog & { all: (s: string) => PostEvent[] }) {
    await seedLegacy(posts, "broken", "draft");
    await postEvents.append("broken", { type: "published", at: NOW.toISOString(), actor: "owner" });
    return { logBefore: [...postEvents.all("broken")], fileBefore: structuredClone((await posts.find("broken"))!) };
  }

  const input = {
    slug: "broken",
    category: "infra",
    title: "고친 제목",
    summary: "요약",
    tags: ["a"],
    body: "고친 본문",
    now: NOW,
  };

  it("읽기는 500 이 아니라 frontmatter 상태와 eventsBroken 을 돌려준다 (목록과 같은 표시)", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await seedBroken(posts, postEvents);

    const detail = await readPost(depsFor(posts, postEvents), { slug: "broken" });
    expect(detail.state).toBe("draft");
    expect(detail.eventsBroken).toBe(true);
    expect("stateMismatch" in detail).toBe(false);
    expect(detail.record.body).toContain("본문");
    const [item] = await listPosts(depsFor(posts, postEvents));
    expect(item.eventsBroken).toBe(true);
    expect(item.state).toBe(detail.state);
  });

  it("published 파일은 published 로 돌려준다 (로그가 아니라 frontmatter 가 정본)", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await seedLegacy(posts, "pub", "published");
    await postEvents.append("pub", { type: "edited", at: NOW.toISOString(), actor: "owner", fields: [] });
    expect(await readPost(depsFor(posts, postEvents), { slug: "pub" })).toMatchObject({ state: "published", eventsBroken: true });
  });

  it("adoptedFrom 이 draft, published 밖인 로그도 깨진 로그로 읽힌다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await seedLegacy(posts, "odd", "draft");
    await postEvents.append("odd", { type: "created", at: NOW.toISOString(), actor: "owner", adoptedFrom: "review" as never });
    expect(await readPost(depsFor(posts, postEvents), { slug: "odd" })).toMatchObject({ state: "draft", eventsBroken: true });
  });

  it("멀쩡한 글에는 eventsBroken 키 자체가 없다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    await seedLegacy(posts, "ok", "published");
    await transitionPost(depsFor(posts, postEvents), { slug: "ok", event: "unpublish", now: NOW });
    expect("eventsBroken" in (await readPost(depsFor(posts, postEvents), { slug: "ok" }))).toBe(false);
  });

  it("저장은 409 POST_EVENTS_BROKEN 이고 파일과 로그를 그대로 둔다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    const { logBefore, fileBefore } = await seedBroken(posts, postEvents);

    const err = await savePostDraft(depsFor(posts, postEvents), input).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: "POST_EVENTS_BROKEN", status: 409 });
    expect((err as AppError).message).toContain("content/.events/broken.jsonl");
    expect(await posts.find("broken")).toEqual(fileBefore);
    expect(postEvents.all("broken")).toEqual(logBefore);
  });

  it("전이도 409 POST_EVENTS_BROKEN 이고 어떤 전이든 파일과 로그를 그대로 둔다", async () => {
    const posts = memoryPostStore();
    const postEvents = memoryPostEventLog();
    const { logBefore, fileBefore } = await seedBroken(posts, postEvents);

    for (const event of ["submit", "publish", "archive"] as const) {
      await expect(
        transitionPost(depsFor(posts, postEvents), { slug: "broken", event, now: NOW }),
      ).rejects.toMatchObject({ code: "POST_EVENTS_BROKEN", status: 409 });
    }
    expect(postEvents.all("broken")).toEqual(logBefore);
    expect(await posts.find("broken")).toEqual(fileBefore);
  });

  it("읽다가 잘린 줄을 만나는 어댑터(JSON 파싱 실패)도 읽기는 열고 쓰기는 409 다", async () => {
    const posts = memoryPostStore();
    await seedLegacy(posts, "cut", "draft");
    const postEvents: PostEventLog = {
      append: async () => {
        throw new Error("쓰면 안 된다");
      },
      read: async () => JSON.parse('{"type":"created","at":'),
    };

    expect(await readPost(depsFor(posts, postEvents), { slug: "cut" })).toMatchObject({
      state: "draft",
      events: [],
      eventsBroken: true,
    });
    await expect(savePostDraft(depsFor(posts, postEvents), { ...input, slug: "cut" })).rejects.toMatchObject({
      code: "POST_EVENTS_BROKEN",
      status: 409,
    });
    await expect(
      transitionPost(depsFor(posts, postEvents), { slug: "cut", event: "submit", now: NOW }),
    ).rejects.toMatchObject({ code: "POST_EVENTS_BROKEN", status: 409 });
  });

  it("디스크 오류 같은 깨짐이 아닌 읽기 실패는 가리지 않고 그대로 올린다", async () => {
    const posts = memoryPostStore();
    await seedLegacy(posts, "io", "draft");
    const postEvents: PostEventLog = {
      append: async () => {},
      read: async () => {
        throw new Error("EACCES");
      },
    };
    await expect(readPost(depsFor(posts, postEvents), { slug: "io" })).rejects.toThrow("EACCES");
    await expect(savePostDraft(depsFor(posts, postEvents), { ...input, slug: "io" })).rejects.toThrow("EACCES");
  });

  it("로그 파일을 지우면(빈 로그) 현재 frontmatter 상태로 다시 기록을 시작하고 저장이 된다", async () => {
    const posts = memoryPostStore();
    await seedBroken(posts, memoryPostEventLog());
    const fresh = memoryPostEventLog();
    const record = await savePostDraft(depsFor(posts, fresh), input);
    expect(record.frontmatter.title).toBe("고친 제목");
    expect(fresh.all("broken")[0]).toMatchObject({ type: "created", adoptedFrom: "draft" });
  });
});
