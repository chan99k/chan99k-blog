import type { SceneMotion } from "@/lib/landing/motion";
import type { SceneComposition } from "@/lib/landing/spec";
import GiftifyArt from "./GiftifyArt";
import { motionArt } from "./MotionArt";

/**
 * Giftify 장면의 구성. 그림과 색만 여기 있고 글자(기관, 설명, 카드 제목과 본문, 숫자)는
 * content/projects/giftify.mdx 의 scene 이 갖는다(C9K-435). 문구를 고칠 때 이 파일을 열지 않는다.
 * 근거의 출처와 기록으로 확인한 범위는 그 파일의 scene 과 C9K-419 2026-12-01 댓글에 있다.
 *
 * 그림은 외부에서 만든 애니메이션(Lottie)을 받기로 했다(C9K-459). 파일이 오면 public/landing/scenes/giftify.json 에 두고
 * 아래 motion 을 { src: "/landing/scenes/giftify.json" } 로 바꾼다. 그 전과 움직임을 줄인 설정에서는 손그림(GiftifyArt)이 나온다.
 * 받을 파일의 규격은 docs/design/landing-scene-motion-spec.md 에 있다.
 */
const motion: SceneMotion | undefined = undefined;

export const giftify: SceneComposition = {
  colors: ["#FF7A59", "#FFC24B"],
  Art: motionArt(motion, GiftifyArt),
};
