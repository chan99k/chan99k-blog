import { clamp01 } from "./progress";

/**
 * 외부에서 만든 장면 애니메이션(Lottie JSON) 한 편. 규격은 docs/design/landing-scene-motion-spec.md 에 있다(C9K-459).
 * 파일은 public/ 아래에 두고 src 는 사이트 루트에서 시작하는 주소다(예: /landing/scenes/giftify.json).
 */
export type SceneMotion = { readonly src: string };

/** 재생기가 읽는 Lottie 문서의 최소 모양. 나머지 필드는 재생기가 본다 */
export type LottieDoc = { v: string; ip: number; op: number; w: number; h: number; layers: unknown[] };

/**
 * 받은 JSON 이 Lottie 문서처럼 생겼는지. 아니면 재생하지 않고 대신 그림(정지)을 둔다.
 * 표현식(expression)은 가벼운 재생기(lottie_light)가 돌리지 못하므로 들어 있으면 거절한다.
 */
export function isLottieDoc(value: unknown): value is LottieDoc {
  if (!value || typeof value !== "object") return false;
  const doc = value as Record<string, unknown>;
  const numbers = ["ip", "op", "w", "h"].every((key) => typeof doc[key] === "number" && Number.isFinite(doc[key]));
  if (!numbers || typeof doc.v !== "string" || !Array.isArray(doc.layers)) return false;
  if ((doc.op as number) <= (doc.ip as number)) return false;
  return !JSON.stringify(doc.layers).includes('"x":"');
}

/**
 * 스크롤 진행도(0 에서 1)에 맞는 프레임. 처음은 ip, 끝은 마지막 프레임(op - 1)이다.
 * 진행도 1 이 마지막 프레임이라 펼친 모습과 애니메이션의 끝이 같다.
 */
export function frameAt(progress: number, doc: Pick<LottieDoc, "ip" | "op">): number {
  const last = Math.max(doc.ip, doc.op - 1);
  return doc.ip + clamp01(progress) * (last - doc.ip);
}
