"use client";

import { useEffect, useMemo, useRef } from "react";
import { blendPalettes, hexToRgb, rgbToCss, type Palette } from "@/lib/landing/color";
import { scenePosition } from "@/lib/landing/progress";
import { getScrollY, subscribeScroll } from "./scrollStore";
import { useStory } from "./StoryContext";

/**
 * 배경 빛. 장면마다 따로 두지 않고 화면에 붙은 한 장이 스크롤 위치에 따라 이웃 장면의 색을 섞어
 * 넘어간다. 그래서 장면 경계에 선이 생기지 않는다. 색은 CSS 변수 두 개를 imperative 로 쓴다.
 * 움직임을 줄인 설정에서는 색을 바꾸지 않는다.
 */
export default function Aurora() {
  const { metrics, reduced, scenes } = useStory();
  const ref = useRef<HTMLDivElement>(null);
  const palettes = useMemo<Palette[]>(() => scenes.map((s) => [hexToRgb(s.colors[0]), hexToRgb(s.colors[1])]), [scenes]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !metrics || reduced || palettes.length === 0) return;
    const boxes = metrics.ids.map((id) => metrics.scenes[id]);
    const apply = () => {
      const [c1, c2] = blendPalettes(palettes, scenePosition(boxes, getScrollY() + metrics.viewportHeight / 2));
      el.style.setProperty("--aurora-1", rgbToCss(c1));
      el.style.setProperty("--aurora-2", rgbToCss(c2));
    };
    apply();
    return subscribeScroll(apply);
  }, [metrics, reduced, palettes]);

  return <div ref={ref} className="landing-aurora" aria-hidden="true" />;
}
