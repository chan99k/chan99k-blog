import type { SceneRegistry } from "@/lib/landing/spec";
import { giftify } from "./giftify";
import { interviewWorker, novelTracker, startup, washfit } from "./others";

/**
 * 프로젝트 slug 로 찾는 장면 목록. 장면의 순서와 노출은 여기서 정하지 않는다(프로젝트 파일의
 * landingOrder 와 landing 이 정한다). 새 장면은 한 줄을 더하고, 프로젝트 파일이 있어야 나타난다.
 */
export const SCENES: SceneRegistry = {
  [giftify.slug]: giftify,
  [washfit.slug]: washfit,
  [startup.slug]: startup,
  [interviewWorker.slug]: interviewWorker,
  [novelTracker.slug]: novelTracker,
};
