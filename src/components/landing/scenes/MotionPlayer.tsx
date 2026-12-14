"use client";

import { useEffect, useRef, useState } from "react";
import type { AnimationItem } from "lottie-web";
import { frameAt, isLottieDoc, type LottieDoc, type SceneMotion } from "@/lib/landing/motion";
import type { SceneArt } from "@/lib/landing/spec";
import { useStory } from "../StoryContext";

/** motionArt 가 그리는 재생기. 설명은 MotionArt.tsx 에 있다 */
export default function MotionPlayer({ motion, Fallback, progress }: { motion: SceneMotion; Fallback: SceneArt; progress: number }) {
  const { reduced } = useStory();
  const hostRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const animRef = useRef<{ item: AnimationItem; doc: LottieDoc } | null>(null);
  const progressRef = useRef(progress);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    const box = boxRef.current;
    if (reduced || !host || !box) return;
    let cancelled = false;
    let started = false;

    const load = async () => {
      started = true;
      try {
        const [{ default: lottie }, response] = await Promise.all([
          import("lottie-web/build/player/lottie_light"),
          fetch(motion.src),
        ]);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const doc: unknown = await response.json();
        if (!isLottieDoc(doc)) throw new Error("Lottie 문서가 아니거나 표현식이 들어 있다");
        if (cancelled) return;
        const item = lottie.loadAnimation({
          container: box,
          renderer: "svg",
          loop: false,
          autoplay: false,
          animationData: doc,
          rendererSettings: { preserveAspectRatio: "xMidYMid meet" },
        });
        animRef.current = { item, doc };
        item.goToAndStop(frameAt(progressRef.current, doc), true);
        setReady(true);
      } catch (error) {
        // 실패하면 정지 그림이 남는다. 방문자에게는 차이가 없고 원인만 남긴다
        console.warn(`[landing] 장면 애니메이션을 불러오지 못했다(${motion.src}):`, error);
      }
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (!started && entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          void load();
        }
      },
      { rootMargin: "50% 0px" },
    );
    observer.observe(host);

    return () => {
      cancelled = true;
      observer.disconnect();
      animRef.current?.item.destroy();
      animRef.current = null;
      setReady(false);
    };
  }, [motion.src, reduced]);

  // 진행도가 바뀔 때마다 그 프레임에 멈춘다. 불러오는 중이면 마지막 값만 기억해 두었다가 준비되면 쓴다
  useEffect(() => {
    progressRef.current = progress;
    const anim = animRef.current;
    if (anim) anim.item.goToAndStop(frameAt(progress, anim.doc), true);
  }, [progress]);

  const showMotion = ready && !reduced;
  return (
    <div ref={hostRef} className="landing-motion" data-ready={showMotion ? "" : undefined}>
      <div ref={boxRef} className="landing-motion-player" aria-hidden="true" />
      {!showMotion && <Fallback progress={progress} />}
    </div>
  );
}
