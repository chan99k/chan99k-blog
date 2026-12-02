import type { SceneRegistry } from "@/lib/landing/spec";
import { giftify } from "./giftify";

/**
 * 프로젝트 slug 로 찾는 장면 규격 목록. 순서와 노출은 여기서 정하지 않는다(프로젝트 파일의
 * landingOrder 와 showOnLanding 이 정한다). 규격이 없는 프로젝트는 defaultScene 으로 나온다.
 * 여기에 줄을 더하려면 content/projects/<slug>.mdx 가 먼저 있어야 한다(scenes.test.ts 가 검사한다).
 * 아직 프로젝트 파일이 없는 프로젝트의 문구를 미리 넣지 않는다. 클라이언트 번들로 공개되기 때문이다.
 */
export const SCENES: SceneRegistry = {
  [giftify.slug]: giftify,
};
