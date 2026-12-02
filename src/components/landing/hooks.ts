"use client";

import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";
import { activeSceneIndex, sceneProgress } from "@/lib/landing/progress";
import { useStory } from "./StoryContext";
import { getScrollY, subscribeScroll } from "./scrollStore";

/** 진행도를 이 간격으로 반올림한다. 눈에 안 보이는 변화로 다시 그리지 않으려는 것이다 */
const STEP = 1 / 240;
const quantize = (p: number) => Math.round(p / STEP) * STEP;

/**
 * 장면 하나의 스크롤 진행도(0 에서 1). 서버와 첫 렌더, 움직임을 줄인 설정, 아직 못 잰 동안은
 * 늘 1(펼친 모습)이다. 정적 HTML 에 내용이 다 있어야 해서다.
 * 화면 밖의 장면은 값이 0 이나 1 에 붙어 있어 다시 그려지지 않는다.
 */
export function useSceneProgress(id: string): number {
  const { metrics, reduced } = useStory();
  const box = metrics?.scenes[id];
  return useSyncExternalStore(
    subscribeScroll,
    () => (reduced || !metrics || !box ? 1 : quantize(sceneProgress(box, getScrollY(), metrics.viewportHeight))),
    () => 1,
  );
}

/** 지금 화면 가운데에 걸린 장면의 id. 없으면 null. 서버에서는 null 이다 */
export function useActiveScene(): string | null {
  const { metrics, reduced } = useStory();
  return useSyncExternalStore(
    subscribeScroll,
    () => {
      if (!metrics || reduced) return null;
      const boxes = metrics.ids.map((id) => metrics.scenes[id]);
      const index = activeSceneIndex(boxes, getScrollY() + metrics.viewportHeight / 2);
      return index < 0 ? null : metrics.ids[index];
    },
    () => null,
  );
}

/**
 * 요소가 화면에 한 번이라도 들어왔는가. 서버와 처음에는 true(보임)이고, 마운트한 뒤 화면 밖에
 * 있는 것으로 확인되면 false 로 내렸다가 들어오면 true 로 올린다. 한 번 올라가면 내리지 않는다.
 * 움직임을 줄인 설정에서는 늘 true 다.
 */
export function useInView(ref: RefObject<Element | null>, reduced: boolean): boolean {
  const [state, setState] = useState<"unknown" | "out" | "in">("unknown");
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setState("in");
          else setState((prev) => (prev === "in" ? "in" : "out"));
        }
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, reduced]);
  return reduced || state !== "out";
}
