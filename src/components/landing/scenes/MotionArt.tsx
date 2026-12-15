import type { SceneMotion } from "@/lib/landing/motion";
import type { SceneArt } from "@/lib/landing/spec";
import MotionPlayer from "./MotionPlayer";

/**
 * 외부에서 만든 애니메이션(Lottie)을 장면 그림 자리에 끼우는 부품(C9K-459). 규격(SceneArt)은 그대로라
 * 무대는 이 부품이 손그림인지 파일인지 모른다.
 *
 * - motion 이 없거나, 움직임을 줄인 설정(폰 포함)이거나, 아직 불러오지 못했거나, 실패하면 fallback 을 그린다.
 *   서버 렌더와 JS 없는 화면도 fallback 이다. 그래서 fallback 은 진행도 1 에서 완성된 정지 그림이어야 한다
 * - 재생기(lottie_light, 약 47KB gzip)와 파일은 장면이 화면 가까이 왔을 때 처음 한 번만 받는다. 첫 화면 로딩을 막지 않는다
 * - 재생은 시간이 아니라 스크롤 진행도로 프레임을 고른다(frameAt). 자동 재생, 반복 재생은 하지 않는다
 */
export function motionArt(motion: SceneMotion | undefined, Fallback: SceneArt): SceneArt {
  if (!motion) return Fallback;
  const Art: SceneArt = ({ progress }) => <MotionPlayer motion={motion} Fallback={Fallback} progress={progress} />;
  return Art;
}
