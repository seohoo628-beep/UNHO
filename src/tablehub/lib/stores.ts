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

// 대표가 정한 매장별 일 매출 목표(설정 화면에서 바꾸면 그 값이 우선).
const DEFAULT_TARGETS: Partial<Record<StoreId, { hall: number; delivery: number }>> = { daewoon: { hall: 2500000, delivery: 2500000 } };

/** 저장된 설정을 기본값 위에 얹는다. 목표를 한 번도 적지 않은 매장만 기본 목표를 쓴다. */
export function mergeSettings(storeId: StoreId, rec?: StoreSettings | null): StoreSettings {
  const def = defaultSettings(storeId);
  if (!rec) return def;
  const untouched = !rec.dailyTarget && rec.targetHall == null && rec.targetDelivery == null;
  return { ...def, ...rec, ...(untouched ? { dailyTarget: def.dailyTarget, targetHall: def.targetHall, targetDelivery: def.targetDelivery } : {}) };
}

export function defaultSettings(storeId: StoreId): StoreSettings {
  const t = DEFAULT_TARGETS[storeId];
  return {
    id: `settings-${storeId}`, kind: "settings", storeId,
    ...(t ? { targetHall: t.hall, targetDelivery: t.delivery } : {}),
    dailyTarget: t ? t.hall + t.delivery : 0, feeRates: {}, radiusM: 100, qrRequired: false,
    minWage: DEFAULT_MIN_WAGE, fivePlus: false, costCap: 38, dropAlert: 20,
  };
}

export const RESV_TEMPLATE = "[{매장}] {이름}님, {날짜} {시간} {인원}명 예약이 접수되었습니다. 변경·취소는 매장으로 연락 부탁드립니다.";
