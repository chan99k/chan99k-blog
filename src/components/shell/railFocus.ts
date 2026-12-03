/**
 * 첫 화면 레일을 펴고 접을 때 포커스를 어디로 줄지의 판정(C9K-440).
 * DOM 을 만지지 않는 순수 함수라 컴포넌트 밖에서 테스트한다. 실제로 focus() 를 부르는 일은 LandingRail 이 한다.
 */

/** 이 동작을 일으킨 입력. 키보드로 누른 click 은 detail 이 0 이다 */
export type RailVia = "keyboard" | "pointer";

/** 접는 순간 포커스가 있던 곳. 레일 안, body(아무 데도 아님), 그 밖(입력 칸 같은 본문 요소) */
export type FocusSpot = "rail" | "body" | "elsewhere";

export type RailFocusTarget = "handle" | "rail" | null;

export function viaOfClick(detail: number): RailVia {
  return detail === 0 ? "keyboard" : "pointer";
}

export function spotOf(active: Element | null, body: Element | null, rail: Element | null): FocusSpot {
  if (!active || active === body) return "body";
  return rail?.contains(active) ? "rail" : "elsewhere";
}

/**
 * 접은 뒤 포커스 자리. 누르던 요소가 display:none 이 되면 포커스가 body 로 떨어져 Tab 이 본문 첫 링크로 가므로
 * 손잡이로 돌려준다. 다만 키보드로 접을 때, 그리고 포커스가 레일 안이나 body 에 있었을 때만이다.
 * 채팅 입력 칸처럼 레일 밖에 포커스가 있으면 건드리지 않는다(사용자가 있던 곳을 떠나게 하지 않는다).
 */
export function focusAfterCollapse(via: RailVia, spot: FocusSpot): RailFocusTarget {
  return via === "keyboard" && spot !== "elsewhere" ? "handle" : null;
}

/** 편 뒤 포커스 자리. 키보드로 폈을 때만 레일의 첫 버튼으로 간다 */
export function focusAfterExpand(via: RailVia): RailFocusTarget {
  return via === "keyboard" ? "rail" : null;
}
