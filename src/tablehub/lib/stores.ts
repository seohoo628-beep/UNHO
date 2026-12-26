import type { Role, StoreDef, StoreId, StoreSettings } from "./types";

export const STORES: StoreDef[] = [
  { id: "daewoon", name: "대운목장&구도로통닭", en: "DAEWOON & GUDORO", concept: "고기 · 치킨", mark: "D" },
  { id: "black", name: "더블랙", en: "THE BLACK", concept: "다이닝 · 바", mark: "B" },
  { id: "saebyeok", name: "새벽국밥", en: "SAEBYEOK", concept: "한식 · 국밥", mark: "S" },
  { id: "matignon", name: "마티뇽서울", en: "MATIGNON SEOUL", concept: "다이닝", mark: "M" },
];
export const STORE_IDS = STORES.map((s) => s.id) as StoreId[];
export const CUSTOM_STORE_PREFIX = "store-";
/** 사업자등록증으로 새로 만든 매장 id인지. id 형식은 store- + 영문 소문자·숫자 4~24자다. */
export const isCustomStoreId = (id: string): boolean => /^store-[a-z0-9]{4,24}$/.test(String(id || ""));
export const storeName = (id: string) => STORES.find((s) => s.id === id)?.name ?? id;

/** 저장된 사업자 정보를 매장 카드·선택 바에 쓸 이름·한 줄 소개로 바꾼다. */
export function storeDefFromSettings(s: Pick<StoreSettings, "storeId"> & Partial<StoreSettings>): StoreDef {
  const name = (s.storeName || s.placeName || "새 매장").trim() || "새 매장";
  const concept = (s.categoryPresetLabel || [s.bizType, s.bizItem].filter(Boolean).join(" · ") || "새 매장").trim();
  return { id: s.storeId, name, en: "MY STORE", concept, mark: Array.from(name)[0] ?? "S", custom: true };
}

/** 새 매장을 화면의 매장 목록(STORES)에 더한다. 같은 id가 이미 있으면 이름·소개를 최신으로 바꾼다. */
export function registerStoreDef(def: StoreDef): void {
  if (!isCustomStoreId(def.id)) return;
  const at = STORES.findIndex((s) => s.id === def.id);
  if (at >= 0) STORES[at] = { ...STORES[at], ...def, custom: true };
  else STORES.push({ ...def, custom: true });
}

/** 불러온 설정 기록 가운데 새 매장(customStore)을 매장 목록에 등록한다. */
export function registerStoresFromSettings(settings: readonly Partial<StoreSettings>[]): void {
  for (const s of settings) {
    if (s && s.customStore && s.storeId && isCustomStoreId(s.storeId)) registerStoreDef(storeDefFromSettings(s as StoreSettings));
  }
}

// 매장별 초대 링크(/tablehub/join?store=...)의 매장 값. 실제 id를 쓰고, 보내는 사람이 헷갈리기 쉬운 표기도 함께 받는다.
const STORE_PARAM_ALIASES: Record<string, StoreId> = {
  black: "black", theblack: "black", "the-black": "black", the_black: "black",
  daewoon: "daewoon", daeun: "daewoon", daewoonmokjang: "daewoon", "daewoon-mokjang": "daewoon",
  saebyeok: "saebyeok",
  matignon: "matignon",
};
/** 주소의 store 값(예: daewoon · black · saebyeok · matignon)을 매장 id로 바꾼다. 모르는 값이면 null. */
export function resolveStoreParam(value: string | null | undefined): StoreId | null {
  const key = String(value ?? "").trim().toLowerCase().replace(/[\s_]+/g, "");
  if (!key) return null;
  return STORE_PARAM_ALIASES[key] ?? STORE_PARAM_ALIASES[key.replace(/-/g, "")] ?? null;
}
/** 그 매장 전용 가입 주소(경로). */
export function invitePath(storeId: StoreId): string {
  return `/tablehub/join?store=${storeId}`;
}
export const INVITE_STORE_KEY = "th-invite-store";

/** 계정에 배정할 수 있는 매장 목록(기본 4매장 + 사업자등록증으로 만든 store-xxxx). 모르는 값·중복은 버린다. */
export function validStoreIds(list: readonly unknown[] | null | undefined): StoreId[] {
  const out: StoreId[] = [];
  for (const raw of list ?? []) {
    const s = String(raw ?? "");
    if ((STORE_IDS.includes(s as StoreId) || isCustomStoreId(s)) && !out.includes(s as StoreId)) out.push(s as StoreId);
  }
  return out;
}

/** 계정에 보여 줄 매장. 마스터(플랫폼 대표)만 전체 매장이고, 매장 대표·매니저·직원은 승인 때 배정된 매장만 본다. */
export function scopedStores(role: Role | string, stores?: readonly string[] | null): StoreId[] {
  if (role === "master") {
    const out = [...STORE_IDS];
    for (const s of stores ?? []) if (isCustomStoreId(s) && !out.includes(s as StoreId)) out.push(s as StoreId);
    return out;
  }
  return validStoreIds(stores);
}
/** 이 계정이 그 매장을 볼 수 있는지. 서버 액션의 매장 검사와 같은 기준. */
export function canSeeStore(role: Role | string, stores: readonly string[] | null | undefined, storeId: string): boolean {
  return scopedStores(role, stores).includes(storeId as StoreId);
}
/** 상단 매장 선택 바에 보여 줄 것. 매장이 하나면 전환 없이 그 매장 이름만 보여 준다. */
export interface StoreTabs { canSwitch: boolean; allLabel: string | null; stores: StoreId[] }
export function storeTabs(role: Role | string, stores?: readonly string[] | null): StoreTabs {
  const mine = scopedStores(role, stores);
  return {
    canSwitch: mine.length > 1,
    allLabel: mine.length > 1 ? (role === "master" ? "전체 매장" : "내 매장 전체") : null,
    stores: mine,
  };
}

// 최저임금 기본값은 2026년 고시 시급. 연도가 바뀌면 설정에서 고친다.
export const DEFAULT_MIN_WAGE = 10320;

// 대표가 정한 매장별 목표(설정 화면에서 바꾸면 그 값이 우선).
// 대운목장은 월 목표 1억 원(2026-12-25 대표 확정) — 일 목표는 그 달 일수로 나눠 쓴다.
const DEFAULT_TARGETS: Partial<Record<StoreId, { hall?: number; delivery?: number; monthly?: number }>> = { daewoon: { monthly: 100_000_000 } };
// 예전 기본값(대운목장 일 500만원 = 홀 250만 + 배달 250만). 설정을 저장하며 이 값이 그대로 남은 매장은 새 기본값(월 1억)으로 본다.
const LEGACY_DEFAULT_TARGETS: Partial<Record<StoreId, { hall: number; delivery: number }>> = { daewoon: { hall: 2_500_000, delivery: 2_500_000 } };

/** 저장된 설정을 기본값 위에 얹는다. 목표를 한 번도 적지 않은 매장만 기본 목표를 쓴다. */
export function mergeSettings(storeId: StoreId, rec?: StoreSettings | null): StoreSettings {
  const def = defaultSettings(storeId);
  if (!rec) return def;
  const legacy = LEGACY_DEFAULT_TARGETS[storeId];
  const hasMonthly = !!(rec.monthlyTarget && rec.monthlyTarget > 0);
  const untouched = (!rec.dailyTarget && rec.targetHall == null && rec.targetDelivery == null && !hasMonthly)
    || (!!legacy && !hasMonthly && rec.dailyTarget === legacy.hall + legacy.delivery && rec.targetHall === legacy.hall && rec.targetDelivery === legacy.delivery);
  return { ...def, ...rec, ...(untouched ? { dailyTarget: def.dailyTarget, targetHall: def.targetHall, targetDelivery: def.targetDelivery, monthlyTarget: def.monthlyTarget } : {}) };
}

export function defaultSettings(storeId: StoreId): StoreSettings {
  const t = DEFAULT_TARGETS[storeId];
  const hall = t?.hall, delivery = t?.delivery;
  return {
    id: `settings-${storeId}`, kind: "settings", storeId,
    ...(hall != null ? { targetHall: hall } : {}),
    ...(delivery != null ? { targetDelivery: delivery } : {}),
    ...(t?.monthly ? { monthlyTarget: t.monthly } : {}),
    dailyTarget: (hall ?? 0) + (delivery ?? 0), feeRates: {}, radiusM: 100, qrRequired: false,
    minWage: DEFAULT_MIN_WAGE, fivePlus: false, costCap: 38, dropAlert: 20,
  };
}

export const RESV_TEMPLATE = "[{매장}] {이름}님, {날짜} {시간} {인원}명 예약이 접수되었습니다. 변경·취소는 매장으로 연락 부탁드립니다.";
