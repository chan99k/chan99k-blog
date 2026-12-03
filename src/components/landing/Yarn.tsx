"use client";

import { useEffect, useMemo, useRef } from "react";
import { drawnLength, flatten, makeYarnPoints, pathD, reachTable } from "@/lib/landing/yarn";
import { getScrollY, subscribeScroll } from "./scrollStore";
import { useStory } from "./StoryContext";

const STEP = 8;

/**
 * 실. 점을 만드는 쪽(makeYarnPoints)이 만든 점 목록을 받아 그리기만 한다. 화면 아래 끝이
 * 닿은 곳까지 그리고(drawnLength), 위로 올려도 그린 만큼은 남아 끊기지 않는다.
 * 선을 늘이고 줄이는 일은 dashoffset 하나를 imperative 로 쓴다. React 를 다시 그리지 않는다.
 * 움직임을 줄인 설정에서는 처음부터 끝까지 그려진 선으로 남는다.
 */
export default function Yarn() {
  const { metrics, reduced, scenes } = useStory();
  const pathRef = useRef<SVGPathElement>(null);

  const geometry = useMemo(() => {
    if (!metrics || metrics.sections.length === 0) return null;
    const points = makeYarnPoints({
      width: metrics.width,
      height: metrics.height,
      viewportHeight: metrics.viewportHeight,
      sections: metrics.sections,
    });
    const { samples, total } = flatten(points);
    return { d: pathD(points), total, table: reachTable(samples, total, STEP) };
  }, [metrics]);

  // 구획마다 그 장면의 색으로 물들인다. 장면과 카드 구획이 번갈아 오므로 장면을 만날 때마다 색을 넘긴다
  const stops = useMemo(() => {
    if (!metrics) return [];
    const out: Array<{ offset: number; color: string; opacity: number }> = [];
    let scene = -1;
    for (const section of metrics.sections) {
      if (section.kind === "scene") scene += 1;
      const color = scenes[Math.max(0, scene)]?.colors[0];
      if (!color) continue;
      out.push({ offset: (section.top + section.height * 0.1) / metrics.height, color, opacity: 1 });
      out.push({ offset: (section.top + section.height * 0.9) / metrics.height, color, opacity: 1 });
    }
    if (out.length > 0) {
      // 시작과 끝은 옅게 나타나고 사라진다
      out.unshift({ offset: 0, color: out[0].color, opacity: 0 });
      out[1] = { ...out[1], offset: Math.max(out[1].offset, 0.02) };
      out.push({ offset: 1, color: out[out.length - 1].color, opacity: 0 });
    }
    return out;
  }, [metrics, scenes]);

  useEffect(() => {
    const path = pathRef.current;
    if (!path || !geometry || !metrics) return;
    const { total, table } = geometry;
    const apply = () => {
      const drawn = reduced
        ? total
        : drawnLength(table, STEP, total, getScrollY() + metrics.viewportHeight * 1.05 - metrics.top);
      path.style.strokeDashoffset = String(total - drawn);
    };
    apply();
    return reduced ? undefined : subscribeScroll(apply);
  }, [geometry, metrics, reduced]);

  if (!metrics || !geometry) return null;
  return (
    <svg
      className="landing-yarn"
      viewBox={`0 0 ${metrics.width} ${metrics.height}`}
      width={metrics.width}
      height={metrics.height}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="landing-yarn-gradient" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={metrics.height}>
          {stops.map((stop, i) => (
            <stop key={i} offset={Math.min(1, Math.max(0, stop.offset))} stopColor={stop.color} stopOpacity={stop.opacity} />
          ))}
        </linearGradient>
      </defs>
      <path
        ref={pathRef}
        d={geometry.d}
        pathLength={geometry.total}
        stroke="url(#landing-yarn-gradient)"
        strokeDasharray={geometry.total}
        strokeDashoffset={reduced ? 0 : geometry.total}
      />
    </svg>
  );
}
