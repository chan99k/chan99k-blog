"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";

/**
 * 본문의 ```mermaid 블록을 브라우저에서 그린다(소유자 결정 2026-12-07: 빌드 때 렌더 대신 브라우저 렌더).
 *
 * mermaid 패키지는 이 컴포넌트가 화면에 올 때만 동적 import 로 받는다. mermaid 블록이 없는 글은 받지 않는다.
 * 그리기 전과 실패했을 때는 원문을 코드 블록으로 보여 준다. JS 가 없을 때도 같다.
 * 테마는 셸이 `<html data-theme>` 에 쓰는 값을 따라가고, 바뀌면 다시 그린다(Giscus 와 같은 방식).
 */

type MermaidTheme = "dark" | "default";

function currentTheme(): MermaidTheme {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "default";
}

function subscribeTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

/** 서버 렌더에서는 테마를 모른다. null 이면 그리지 않고 원문을 둔다 */
const serverTheme = (): MermaidTheme | null => null;

export default function Mermaid({ chart }: { chart: string }) {
  const id = `mermaid-${useId().replace(/[^a-zA-Z0-9-]/g, "")}`;
  const [svg, setSvg] = useState<string | null>(null);
  const theme = useSyncExternalStore<MermaidTheme | null>(subscribeTheme, currentTheme, serverTheme);
  const failed = useRef(false);

  useEffect(() => {
    if (theme === null || failed.current) return;
    let cancelled = false;
    (async () => {
      try {
        const { default: mermaid } = await import("mermaid");
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme });
        const result = await mermaid.render(id, chart);
        if (!cancelled) setSvg(result.svg);
      } catch {
        // 문법 오류 등. 원문 코드 블록을 그대로 둔다
        failed.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chart, id, theme]);

  if (svg === null) {
    return (
      <pre className="mermaid-source">
        <code>{chart}</code>
      </pre>
    );
  }
  return (
    <figure
      className="mermaid-diagram my-6 flex justify-center overflow-x-auto"
      role="img"
      aria-label="다이어그램"
      // mermaid 가 securityLevel strict 에서 DOMPurify 로 정리한 SVG 다
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
