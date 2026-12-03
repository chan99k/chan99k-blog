import type { SceneRegistry } from "@/lib/landing/spec";
import { giftify } from "./giftify";

/**
 * 프로젝트 slug 로 찾는 장면 구성 목록(그림과 색). 순서와 노출은 여기서 정하지 않는다(프로젝트 파일의
 * landingOrder 와 showOnLanding 이 정한다). 규격이 없는 프로젝트는 defaultScene 으로 나온다.
 * 글자는 프로젝트 파일의 scene 이 갖는다. 여기에 줄을 더하려면 content/projects/<slug>.mdx 가 먼저 있어야 한다(scenes.test.ts 가 검사한다).
 * draft 이거나 랜딩에서 숨긴 프로젝트의 장면은 구성만 있어도 글자가 나가지 않는다(서버가 문구를 넘기지 않는다).
 */
export const SCENES: SceneRegistry = {
  giftify,
};
