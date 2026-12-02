import type { Box } from "@/lib/landing/progress";
import type { Rect, YarnSection } from "@/lib/landing/yarn";

/** 측정한 문서 좌표. 크기가 바뀔 때만 다시 잰다 */
export type StoryMetrics = {
  /** 이야기 루트의 폭과 높이 */
  width: number;
  height: number;
  /** 루트 맨 위의 문서 좌표 */
  top: number;
  viewportHeight: number;
  /** 장면 id(프로젝트 slug) 순서대로 */
  ids: string[];
  scenes: Record<string, Box>;
  /** 실이 지나갈 구획. 장면과 카드 구획이 번갈아 온다 */
  sections: YarnSection[];
};

const rectOf = (el: Element, rootTop: number, rootLeft: number, scrollY: number): Rect => {
  const r = el.getBoundingClientRect();
  return { left: r.left - rootLeft, top: r.top + scrollY - rootTop, width: r.width, height: r.height };
};

/**
 * 루트 안의 장면과 카드 구획을 읽는다. 좌표는 루트 맨 위 기준이다(실의 SVG 가 루트에 붙어 있어서).
 * 읽기만 하고 아무것도 쓰지 않는다. 레이아웃은 한 번 계산되고 끝난다.
 */
export function measureStory(root: HTMLElement): StoryMetrics {
  const scrollY = window.scrollY;
  const rootRect = root.getBoundingClientRect();
  const rootTop = rootRect.top + scrollY;
  const scenes: Record<string, Box> = {};
  const ids: string[] = [];
  const sections: YarnSection[] = [];

  root.querySelectorAll<HTMLElement>("[data-scene-id], [data-brags-id]").forEach((el) => {
    const box = rectOf(el, rootTop, rootRect.left, scrollY);
    if (el.dataset.sceneId) {
      ids.push(el.dataset.sceneId);
      // 장면 상자의 top 은 루트 기준이다. 스크롤 위치(문서 좌표)와 비교하려고 문서 좌표로 둔다
      scenes[el.dataset.sceneId] = { top: box.top + rootTop, height: box.height };
      sections.push({ kind: "scene", top: box.top, height: box.height });
    } else {
      const cards = [...el.querySelectorAll<HTMLElement>("[data-brag-card]")].map((card) =>
        rectOf(card, rootTop, rootRect.left, scrollY),
      );
      sections.push({ kind: "cards", top: box.top, height: box.height, cards });
    }
  });

  return {
    width: rootRect.width,
    height: rootRect.height,
    top: rootTop,
    viewportHeight: window.innerHeight,
    ids,
    scenes,
    sections,
  };
}
