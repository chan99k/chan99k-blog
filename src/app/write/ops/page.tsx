import type { Metadata } from "next";
import OpsScreen from "@/components/ops/OpsScreen";

/**
 * 운영 화면 (조각 8, C9K-434). 저작 어드민(`/write`) 옆에 둔다(2026-12-04 소유자 결정).
 *
 * `/write` 와 달리 프로덕션에서도 화면을 그린다. 운영 숫자는 프로덕션 워커의 KV 와 Durable Object 에만 있기 때문이다.
 * 인증은 새로 만들지 않고 기존 소유자 쿠키(`/admin` 에서 Cloudflare Access 를 거쳐 받는 것)를 그대로 쓴다.
 * 이 페이지는 정적 자산이라 누구에게나 내려가고, 데이터는 `/api/admin/ops/*` 가 owner 쿠키 없이는 내주지 않는다
 * (워커 routes/ops.ts 의 authMiddleware + ownerOnly). 정적 HTML 에는 운영 데이터가 한 글자도 없다.
 */
export const metadata: Metadata = {
  title: "운영",
  robots: { index: false, follow: false },
};

export default function OpsPage() {
  return <OpsScreen />;
}
