import type { SceneComposition } from "@/lib/landing/spec";
import GiftifyArt from "./GiftifyArt";

/**
 * Giftify 장면의 구성. 그림과 색만 여기 있고 글자(기관, 설명, 카드 제목과 본문, 숫자)는
 * content/projects/giftify.mdx 의 scene 이 갖는다(C9K-435). 문구를 고칠 때 이 파일을 열지 않는다.
 * 근거의 출처와 기록으로 확인한 범위는 그 파일의 scene 과 C9K-419 2026-12-01 댓글에 있다.
 */
export const giftify: SceneComposition = {
  colors: ["#FF7A59", "#FFC24B"],
  Art: GiftifyArt,
};
