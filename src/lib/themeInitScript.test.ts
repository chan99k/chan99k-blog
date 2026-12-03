import { afterEach, describe, expect, it, vi } from "vitest";
import { THEME_INIT_SCRIPT } from "./themeInitScript";

/**
 * 첫 페인트의 테마(인라인 스크립트)와 하이드레이션 뒤의 테마(useTheme)가 같아야 한다.
 * 어긋나면 한 번 깜빡인다. localStorage 에 'sepia' 같은 낡은 값이 있고 쿠키가 유효할 때
 * 스크립트만 쿠키를 보지 않아 어긋났다(PR #19 리뷰에서 미룬 항목).
 */

const THROW = Symbol("throw");
type Stored = string | null | typeof THROW;

function stubDom(opts: { local: Stored; cookie: Stored; osDark: boolean }) {
  const attrs = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => {
      if (opts.local === THROW) throw new Error("SecurityError");
      return k === "theme" ? opts.local : null;
    },
    setItem: () => {},
  });
  const doc = {
    documentElement: {
      setAttribute: (k: string, v: string) => void attrs.set(k, v),
      getAttribute: (k: string) => attrs.get(k) ?? null,
      style: { setProperty: () => {} },
    },
  };
  Object.defineProperty(doc, "cookie", {
    get: () => {
      if (opts.cookie === THROW) throw new Error("SecurityError");
      return opts.cookie ?? "";
    },
    set: () => {},
  });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", {
    matchMedia: () => ({ matches: opts.osDark, addEventListener: () => {} }),
  });
  return () => attrs.get("data-theme");
}

function firstPaint(opts: { local: Stored; cookie: Stored; osDark: boolean }) {
  const dataTheme = stubDom(opts);
  new Function(THEME_INIT_SCRIPT)();
  return dataTheme();
}

async function afterHydration(opts: { local: Stored; cookie: Stored; osDark: boolean }) {
  const dataTheme = stubDom(opts);
  vi.resetModules();
  const { themeStore } = await import("@/components/shell/useTheme");
  themeStore.subscribe(() => {});
  return dataTheme();
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("THEME_INIT_SCRIPT 의 테마 폴백 순서", () => {
  it("localStorage 값이 테마가 아니고 쿠키가 유효하면 쿠키를 따른다", () => {
    vi.useFakeTimers();
    expect(firstPaint({ local: "sepia", cookie: "theme=dark", osDark: false })).toBe("dark");
  });

  it("localStorage 의 system 은 유효한 값이라 쿠키보다 앞선다", () => {
    vi.useFakeTimers();
    expect(firstPaint({ local: "system", cookie: "theme=dark", osDark: false })).toBe("light");
  });

  it("둘 다 테마가 아니면 OS 설정을 따른다", () => {
    vi.useFakeTimers();
    expect(firstPaint({ local: "sepia", cookie: "theme=sepia", osDark: true })).toBe("dark");
  });

  const locals: Stored[] = [null, "light", "dark", "system", "sepia", THROW];
  const cookies: Stored[] = ["", "theme=light", "theme=dark", "theme=system", "theme=sepia", "a=1; theme=dark", THROW];
  const cases = locals.flatMap((local) =>
    cookies.flatMap((cookie) => [false, true].map((osDark) => ({ local, cookie, osDark }))),
  );

  it.each(cases)("useTheme 과 같은 테마를 낸다: %o", async (opts) => {
    vi.useFakeTimers();
    const painted = firstPaint(opts);
    expect(await afterHydration(opts)).toBe(painted);
  });
});
