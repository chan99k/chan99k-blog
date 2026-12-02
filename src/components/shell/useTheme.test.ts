import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 테마 상태가 컴포넌트 인스턴스가 아니라 모듈 하나에 있어야 한다.
 * 폰에서는 레일 토글(항상 마운트)과 메뉴 행 토글(시트가 열린 동안만 마운트)이 함께 쓰므로,
 * 한쪽에서 바꾼 값이 시스템 테마 리스너와 어긋나면 안 된다 (PR #6 리뷰에서 재현된 버그).
 */

type MediaListener = (e: { matches: boolean }) => void;

function setupDom(opts: { stored?: string; osDark: boolean }) {
  const store = new Map<string, string>(opts.stored ? [["theme", opts.stored]] : []);
  const attrs = new Map<string, string>();
  const listeners: MediaListener[] = [];
  const env = { osDark: opts.osDark };

  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
  vi.stubGlobal("document", {
    cookie: "",
    documentElement: {
      setAttribute: (k: string, v: string) => void attrs.set(k, v),
      getAttribute: (k: string) => attrs.get(k) ?? null,
    },
  });
  vi.stubGlobal("window", {
    matchMedia: () => ({
      get matches() {
        return env.osDark;
      },
      addEventListener: (_: string, l: MediaListener) => void listeners.push(l),
    }),
  });

  return {
    store,
    dataTheme: () => attrs.get("data-theme"),
    /** OS 테마를 바꾸고 change 이벤트를 쏜다 */
    changeOs(dark: boolean) {
      env.osDark = dark;
      listeners.forEach((l) => l({ matches: dark }));
    },
    listenerCount: () => listeners.length,
  };
}

async function loadStore() {
  vi.resetModules();
  return (await import("./useTheme")).themeStore;
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe("themeStore", () => {
  it("저장값이 없으면 system 으로 시작하고 OS 테마를 따른다", async () => {
    const dom = setupDom({ osDark: false });
    const store = await loadStore();
    store.subscribe(() => {});
    expect(store.getSnapshot()).toBe("system");
    expect(dom.dataTheme()).toBe("light");
    dom.changeOs(true);
    expect(dom.dataTheme()).toBe("dark");
  });

  it("시나리오 A: system 에서 light 를 고르면 이후 OS 가 dark 로 바뀌어도 light 를 유지한다", async () => {
    const dom = setupDom({ osDark: false });
    const store = await loadStore();
    store.subscribe(() => {});
    store.setTheme("light");
    dom.changeOs(true);
    expect(dom.dataTheme()).toBe("light");
    expect(dom.store.get("theme")).toBe("light");
  });

  it("시나리오 B: light 저장값에서 system 으로 바꾸면 시트(구독자)가 사라진 뒤에도 OS 전환을 따른다", async () => {
    const dom = setupDom({ stored: "light", osDark: false });
    const store = await loadStore();
    const unsubscribeRail = store.subscribe(() => {});
    const unsubscribeMenu = store.subscribe(() => {});
    store.cycleTheme(); // light -> dark
    store.cycleTheme(); // dark -> system
    expect(store.getSnapshot()).toBe("system");
    unsubscribeMenu(); // 메뉴 시트가 닫혀 행이 언마운트됨
    dom.changeOs(true);
    expect(dom.dataTheme()).toBe("dark");
    unsubscribeRail();
    dom.changeOs(false);
    expect(dom.dataTheme()).toBe("light"); // 구독자가 0명이어도 리스너는 살아 있다
  });

  it("한 인스턴스가 바꾸면 다른 구독자에게 알려 준다", async () => {
    setupDom({ osDark: false });
    const store = await loadStore();
    const rail = vi.fn();
    const menu = vi.fn();
    store.subscribe(rail);
    store.subscribe(menu);
    store.setTheme("dark");
    expect(rail).toHaveBeenCalledTimes(1);
    expect(menu).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBe("dark");
  });

  it("구독자가 여럿이어도 시스템 테마 리스너는 하나만 건다", async () => {
    const dom = setupDom({ osDark: false });
    const store = await loadStore();
    store.subscribe(() => {});
    store.subscribe(() => {});
    store.subscribe(() => {});
    expect(dom.listenerCount()).toBe(1);
  });

  it("순환 순서는 light, dark, system 이다", async () => {
    setupDom({ stored: "light", osDark: false });
    const store = await loadStore();
    store.subscribe(() => {});
    const seen = [store.getSnapshot()];
    for (let i = 0; i < 3; i++) {
      store.cycleTheme();
      seen.push(store.getSnapshot());
    }
    expect(seen).toEqual(["light", "dark", "system", "light"]);
  });

  it("저장값을 localStorage 와 cookie 로 함께 쓴다", async () => {
    const dom = setupDom({ osDark: false });
    const store = await loadStore();
    store.subscribe(() => {});
    store.setTheme("dark");
    expect(dom.store.get("theme")).toBe("dark");
    expect((document as unknown as { cookie: string }).cookie).toContain("theme=dark");
  });

  it("저장된 값이 테마가 아니면 system 으로 시작한다", async () => {
    setupDom({ stored: "sepia", osDark: true });
    const store = await loadStore();
    store.subscribe(() => {});
    expect(store.getSnapshot()).toBe("system");
  });
});

/**
 * 저장소가 막힌 브라우저(쿠키와 사이트 데이터 차단, 일부 비공개 모드, 임베드)에서는
 * `localStorage` 라는 이름에 손대는 것만으로 SecurityError 가 난다. 그 예외가 새면 셸을 쓰는
 * 모든 화면이 "This page couldn't load" 로 죽는다 (PR #16 리뷰에서 재현).
 */
describe("themeStore: 저장소가 막힌 환경", () => {
  function blockStorage(opts: { cookieToo?: boolean } = {}) {
    const deny = () => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    };
    // stubGlobal 이 원래 값을 기억해 두므로 beforeEach 의 unstubAllGlobals 가 되돌린다
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get: deny });
    if (opts.cookieToo) {
      Object.defineProperty(document, "cookie", { configurable: true, get: deny, set: deny });
    }
  }

  it("읽기가 던져도 구독이 죽지 않고 system 으로 시작해 OS 테마를 따른다", async () => {
    const dom = setupDom({ osDark: true });
    blockStorage();
    const store = await loadStore();
    expect(() => store.subscribe(() => {})).not.toThrow();
    expect(store.getSnapshot()).toBe("system");
    expect(dom.dataTheme()).toBe("dark");
    dom.changeOs(false);
    expect(dom.dataTheme()).toBe("light");
  });

  it("쓰기가 던져도 고른 테마를 이 탭의 메모리에 유지한다", async () => {
    const dom = setupDom({ osDark: false });
    blockStorage();
    const store = await loadStore();
    const listener = vi.fn();
    store.subscribe(listener);
    expect(() => store.setTheme("dark")).not.toThrow();
    expect(store.getSnapshot()).toBe("dark");
    expect(dom.dataTheme()).toBe("dark");
    expect(listener).toHaveBeenCalledTimes(1);
    dom.changeOs(false); // 직접 고른 값은 OS 전환에 덮이지 않는다
    expect(dom.dataTheme()).toBe("dark");
    store.cycleTheme(); // dark -> system
    expect(store.getSnapshot()).toBe("system");
    expect(dom.dataTheme()).toBe("light");
  });

  it("localStorage 만 막혔으면 cookie 의 값을 쓴다", async () => {
    const dom = setupDom({ osDark: false });
    (document as unknown as { cookie: string }).cookie = "theme=dark";
    blockStorage();
    const store = await loadStore();
    store.subscribe(() => {});
    expect(store.getSnapshot()).toBe("dark");
    expect(dom.dataTheme()).toBe("dark");
  });

  it("cookie 까지 막혀도 읽기와 쓰기가 던지지 않는다", async () => {
    const dom = setupDom({ osDark: true });
    blockStorage({ cookieToo: true });
    const store = await loadStore();
    expect(() => store.subscribe(() => {})).not.toThrow();
    expect(store.getSnapshot()).toBe("system");
    expect(() => store.setTheme("light")).not.toThrow();
    expect(dom.dataTheme()).toBe("light");
  });
});
