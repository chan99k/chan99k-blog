/**
 * 자동 저장 스케줄. 편집기(PostEditorView)의 effect 가 이 함수 하나로 타이머를 건다 -
 * "어떤 상태에서 요청이 나가는가"를 컴포넌트 밖 순수 로직으로 두어 렌더 도구 없이 검증한다(C9K-366 후속).
 */
export interface AutoSaveState {
  /** 마지막으로 불러오거나 저장한 값과 지금 값이 다르다 */
  dirty: boolean;
  loading: boolean;
  /** 보관된 글 */
  readOnly: boolean;
  /**
   * 기록 어긋남, 기록 깨짐 안내. 있으면 서버가 저장을 409 로 막는 글이라 요청을 보내지 않는다.
   * 멈추지 않으면 입력이 멈출 때마다 같은 409 를 다시 받는다
   */
  notice: string | null;
}

export function autoSaveBlocked(state: AutoSaveState): boolean {
  return !state.dirty || state.loading || state.readOnly || state.notice !== null;
}

/** 요청을 보낼 수 있는 상태일 때만 delayMs 뒤에 save 를 부르도록 건다. 반환값은 타이머를 거두는 함수(effect cleanup) */
export function scheduleAutoSave(
  state: AutoSaveState,
  save: () => void,
  delayMs: number,
  timers: Pick<typeof globalThis, "setTimeout" | "clearTimeout"> = globalThis,
): () => void {
  if (autoSaveBlocked(state)) return () => {};
  const id = timers.setTimeout(save, delayMs);
  return () => timers.clearTimeout(id);
}
