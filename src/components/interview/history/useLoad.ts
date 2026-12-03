"use client";

import { useEffect, useState } from "react";
import { ApiError, messageFor, needsOwnerLogin } from "@/lib/interviewApi";

export type Loaded<T> =
  | { phase: "loading" }
  | { phase: "login" }
  /** code 는 서버가 보낸 오류 코드다. 화면이 실패의 종류에 따라 다른 길을 낼 때 쓴다 */
  | { phase: "failed"; message: string; code: string | null }
  | { phase: "ready"; data: T };

/**
 * 화면이 열릴 때 한 번 불러온다. 401 과 403 은 실패가 아니라 로그인 안내로 가른다
 * (`/interview` 와 같은 구분).
 *
 * `load` 는 마운트 때의 것만 쓴다. 다른 대상을 불러오려면 부모가 key 를 바꿔 다시 마운트한다.
 */
export function useLoad<T>(load: () => Promise<T>): [Loaded<T>, (data: T) => void] {
  const [state, setState] = useState<Loaded<T>>({ phase: "loading" });

  useEffect(() => {
    let alive = true;
    load().then(
      (data) => {
        if (alive) setState({ phase: "ready", data });
      },
      (e: unknown) => {
        if (!alive) return;
        setState(
          needsOwnerLogin(e)
            ? { phase: "login" }
            : { phase: "failed", message: messageFor(e), code: e instanceof ApiError ? e.code : null },
        );
      },
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 마운트 때 한 번만 부른다(위 주석)
  }, []);

  return [state, (data) => setState({ phase: "ready", data })];
}
