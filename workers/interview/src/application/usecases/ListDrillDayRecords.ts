import { groupByDrillDay, type DrillDayRecord } from "../../domain/drill/DrillDayRecord";
import type { DrillStore } from "../ports";

/**
 * 오늘의 질문 기록. 세션 기록과 따로 남아 있는 답변 기록(막힘 기록)을 날짜별로 묶어 돌려준다.
 * 읽기만 한다. 새 형식으로 옮기지 않는다(C9K-418 결정 3).
 */
export async function listDrillDayRecords(
  deps: { drills: DrillStore },
  input: { keyId: string },
): Promise<DrillDayRecord[]> {
  return groupByDrillDay(await deps.drills.listAllStuck(input.keyId));
}
