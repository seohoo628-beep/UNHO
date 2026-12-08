import type { StoreDef, StoreId, StoreSettings } from "./types";

export const STORES: StoreDef[] = [
  { id: "black", name: "더블랙", en: "THE BLACK", concept: "다이닝 · 바", mark: "B" },
  { id: "daewoon", name: "대운목장&구도로통닭", en: "DAEWOON & GUDORO", concept: "고기 · 치킨", mark: "D" },
  { id: "saebyeok", name: "새벽국밥", en: "SAEBYEOK", concept: "한식 · 국밥", mark: "S" },
  { id: "matignon", name: "마티뇽서울", en: "MATIGNON SEOUL", concept: "다이닝", mark: "M" },
];
export const STORE_IDS = STORES.map((s) => s.id) as StoreId[];
export const storeName = (id: string) => STORES.find((s) => s.id === id)?.name ?? id;

// 최저임금 기본값은 2026년 고시 시급. 연도가 바뀌면 설정에서 고친다.
export const DEFAULT_MIN_WAGE = 10320;

export function defaultSettings(storeId: StoreId): StoreSettings {
  return {
    id: `settings-${storeId}`, kind: "settings", storeId,
    dailyTarget: 0, feeRates: {}, radiusM: 100, qrRequired: false,
    minWage: DEFAULT_MIN_WAGE, fivePlus: false, costCap: 38, dropAlert: 20,
  };
}

export const RESV_TEMPLATE = "[{매장}] {이름}님, {날짜} {시간} {인원}명 예약이 접수되었습니다. 변경·취소는 매장으로 연락 부탁드립니다.";
