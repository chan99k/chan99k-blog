import type { DrillSelector } from "../../application/ports";
import { nextSlug } from "../../domain/drill/DrillCursor";

/** 발행글을 차례로 도는 선택. 약점 우선 선택(하위 프로젝트 2)이 이 자리를 대신한다 */
export function cyclicDrillSelector(): DrillSelector {
  return { pick: async (published, cursor) => nextSlug(published, cursor) };
}
