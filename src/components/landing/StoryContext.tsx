"use client";

import { createContext, useContext } from "react";
import type { StoryMetrics } from "./metrics";

type StoryValue = {
  /** 아직 재지 못했으면 null. 이때 모든 것은 펼친 모습(진행도 1)으로 그린다 */
  metrics: StoryMetrics | null;
  /** 움직임을 줄이는 설정(폰 포함). 서버와 첫 렌더에서는 true 로 그려 정적 HTML 이 펼친 모습이 된다 */
  reduced: boolean;
  /** 장면 id 순서와 색. 타임라인과 배경 빛이 쓴다 */
  scenes: ReadonlyArray<{ id: string; name: string; colors: readonly [string, string] }>;
};

export const StoryContext = createContext<StoryValue>({ metrics: null, reduced: true, scenes: [] });

export const useStory = () => useContext(StoryContext);
