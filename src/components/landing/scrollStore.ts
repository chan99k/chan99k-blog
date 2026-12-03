/**
 * 랜딩이 쓰는 스크롤 위치의 외부 저장소(useSyncExternalStore 용).
 *
 * 스크롤 이벤트는 passive 로 받고 requestAnimationFrame 으로 한 프레임에 한 번만 알린다. 여기서 읽는
 * 것은 window.scrollY 하나라서 레이아웃을 다시 계산시키지 않는다. 요소의 위치와 크기는 여기서
 * 읽지 않고, 크기가 바뀔 때(LandingStory 의 측정) 한 번만 읽어 둔다. 프레임마다 읽기와 쓰기가
 * 번갈아 나오지 않게 하려는 구조다.
 */

let scrollY = 0;
let frame = 0;
const listeners = new Set<() => void>();

function flush() {
  frame = 0;
  const y = Math.round(window.scrollY);
  if (y === scrollY) return;
  scrollY = y;
  listeners.forEach((listener) => listener());
}

function schedule() {
  if (frame === 0) frame = requestAnimationFrame(flush);
}

export function subscribeScroll(listener: () => void): () => void {
  if (listeners.size === 0) {
    scrollY = Math.round(window.scrollY);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      if (frame !== 0) cancelAnimationFrame(frame);
      frame = 0;
    }
  };
}

export const getScrollY = () => scrollY;
