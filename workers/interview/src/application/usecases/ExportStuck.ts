import type { StuckRecord } from "../../domain/drill/StuckRecord";
import type { DrillStore } from "../ports";

export interface ExportStuckInput {
  /** "owner:{email}" 형태의 소유자 키. OpenDrillInput.keyId 와 같은 관례 */
  keyId: string;
  /** "YYYY-MM". 형식 검증(YYYYMM 정규식, 월 1..12)은 interfaces 가 이미 하고 넘긴다 */
  yearMonth: string;
}

export async function exportStuck(
  deps: { drills: DrillStore },
  input: ExportStuckInput,
): Promise<StuckRecord[]> {
  return deps.drills.listStuck(input.keyId, input.yearMonth);
}
