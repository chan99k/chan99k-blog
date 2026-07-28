const STORAGE_KEY = "interview_key";

// localStorage 부재/접근 실패(프라이빗 모드 등)에도 앱이 죽지 않도록 방어.
function storage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadKey(): string | null {
  return storage()?.getItem(STORAGE_KEY) ?? null;
}

export function saveKey(key: string): void {
  try {
    storage()?.setItem(STORAGE_KEY, key);
  } catch {
    // 저장 실패는 무시 — 다음 방문에 재입력될 뿐
  }
}

export function clearKey(): void {
  try {
    storage()?.removeItem(STORAGE_KEY);
  } catch {
    // no-op
  }
}
