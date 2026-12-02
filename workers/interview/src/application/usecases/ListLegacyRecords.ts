import { groupLegacy, type LegacyRecord } from "../../domain/interview/LegacyRecord";
import type { DrillStore } from "../ports";

/**
 * 이전 기록. 세션 기록이 생기기 전부터 남아 있던 답변 기록을 날짜별로 묶어 돌려준다.
 * 읽기만 한다. 새 형식으로 옮기지 않는다(C9K-418 결정 3).
 */
export async function listLegacyRecords(
  deps: { drills: DrillStore },
  input: { keyId: string },
): Promise<LegacyRecord[]> {
  return groupLegacy(await deps.drills.listAllStuck(input.keyId));
}
