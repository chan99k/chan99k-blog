import type { Metadata } from "next";
import { createMetadata } from "@/lib/metadata";
import InterviewEntry from "@/components/interview/InterviewEntry";

export const metadata: Metadata = createMetadata({
  title: "chan99k's",
  description:
    "백엔드 개발자 chan99k에게 직접 물어보세요 — 블로그와 프로젝트를 학습한 AI 면접 연습",
  path: "/",
});

export default function HomePage() {
  return <InterviewEntry />;
}
