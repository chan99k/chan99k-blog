/** 면접 키 레코드. 누구이고 얼마나 쓸 수 있는지를 소유한다. */
export interface KeyRecord {
  key: string;
  tier: "sonnet";
  dailyLimit: number;
  monthlyLimit: number;
}
