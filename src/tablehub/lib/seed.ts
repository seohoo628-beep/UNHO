// 체험 모드 예시 데이터. 실제 매장 실적이 아니며 저장되지 않는다.
import type { AnyRecord, Channel, ComplianceDocType, StoreId } from "./types";
import { STORES, defaultSettings } from "./stores";
import { addDays } from "./finance";
import { complianceRecordId } from "./compliance";
import { SAMPLE_DELIVERY_SETTLEMENTS } from "./deliverySettlement";

// 날짜·매장별로 항상 같은 값이 나오는 의사 난수
function rnd(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}

const BASE: Record<StoreId, number> = { black: 2800000, daewoon: 2200000, saebyeok: 1500000, matignon: 1900000 };
const DELIVERY: Record<StoreId, [Channel, number][]> = { black: [], daewoon: [["배민", 0.18], ["쿠팡이츠", 0.1]], saebyeok: [["배민", 0.14], ["요기요", 0.05]], matignon: [] };
const MENUS: Record<StoreId, [string, number][]> = {
  black: [["한우 채끝 스테이크", 64000], ["트러플 파스타", 32000], ["하우스 와인", 15000]],
  daewoon: [["한우 등심", 52000], ["구도로 통닭", 23000], ["생맥주", 5000]],
  saebyeok: [["돼지국밥", 10000], ["수육 한 접시", 28000], ["순대국밥", 10000]],
  matignon: [["디너 코스", 98000], ["런치 코스", 55000], ["글라스 와인", 18000]],
};

export function buildSeed(today: string): AnyRecord[] {
  const out: AnyRecord[] = [];
  for (const s of STORES) {
    const id = s.id;
    out.push({ ...defaultSettings(id), dailyTarget: Math.round(BASE[id] * 1.05 / 10000) * 10000, monthlyTarget: undefined, feeRates: { 배민: 13, 쿠팡이츠: 14, 요기요: 12.5 }, ...(id === "black" ? { ceo: "최운호", bizNo: "000-00-00000", address: "서울 강남구 신사동 예시로 1" } : {}) });
    out.push({ id: `fx-${id}-1`, kind: "fixed", storeId: id, name: "임대료", category: "임대료", monthly: Math.round(BASE[id] * 2.6) });
    out.push({ id: `fx-${id}-2`, kind: "fixed", storeId: id, name: "관리비·공과금", category: "관리비", monthly: Math.round(BASE[id] * 0.7) });
    for (let n = 34; n >= 0; n--) {
      const date = addDays(today, -n);
      const dow = new Date(date + "T00:00:00Z").getUTCDay();
      const wk = dow === 5 || dow === 6 ? 1.3 : dow === 1 ? 0.8 : 1;
      // 예시로 대운목장의 오늘 매출을 낮게 잡아 경고가 어떻게 보이는지 보여 준다
      const dip = id === "daewoon" && n === 0 ? 0.6 : 1;
      const total = Math.round((BASE[id] * wk * dip * (0.85 + rnd(id + date) * 0.3)) / 1000) * 1000;
      let hall = total;
      for (const [ch, share] of DELIVERY[id]) {
        const amt = Math.round((total * share) / 1000) * 1000;
        hall -= amt;
        const rate = ch === "배민" ? 13 : ch === "쿠팡이츠" ? 14 : 12.5;
        const fee = Math.round((amt * rate) / 100);
        out.push({ id: `tx-${id}-${date}-${ch}`, kind: "tx", storeId: id, date, type: "매출", channel: ch, pay: "배달앱정산", category: "배달 매출", amount: amt, fee, settle: amt - fee, settleDate: addDays(date, 3), memo: "체험용 예시 매출" });
      }
      out.push({ id: `tx-${id}-${date}-hall`, kind: "tx", storeId: id, date, type: "매출", channel: "홀", pay: "카드", category: "매장 매출", amount: hall, memo: "체험용 예시 매출" });
      out.push({ id: `tx-${id}-${date}-food`, kind: "tx", storeId: id, date, type: "매입", category: "식자재", amount: Math.round((total * (0.32 + rnd("f" + id + date) * 0.08)) / 1000) * 1000, vendor: "예시 거래처", pay: "계좌", memo: "체험용 예시 매입" });
      if (dow === 3) out.push({ id: `tx-${id}-${date}-etc`, kind: "tx", storeId: id, date, type: "지출", category: "소모품", amount: 80000 + Math.round(rnd("e" + id + date) * 60) * 1000, pay: "카드", memo: "체험용 예시 지출" });
      MENUS[id].forEach(([menu, price], k) => {
        const qty = Math.max(1, Math.round((total * [0.45, 0.35, 0.2][k]) / price));
        out.push({ id: `ms-${id}-${date}-${k}`, kind: "menusale", storeId: id, date, menu, qty, amount: qty * price });
      });
    }
  }
  const ing = (id: string, storeId: StoreId, name: string, category: string, unit: string, stock: number, safety: number, unitPrice: number, vendor: string, extra: object = {}) =>
    out.push({ id, kind: "ingredient", storeId, name, category, unit, stock, safety, unitPrice, vendor, ...extra } as AnyRecord);
  ing("ing-b1", "black", "한우 채끝", "육류", "kg", 3, 5, 92000, "예시 축산", { prevPrice: 80000, expiry: addDays(today, 1) });
  ing("ing-b2", "black", "생면 파스타", "면류", "kg", 6, 3, 9000, "예시 식자재");
  ing("ing-d1", "daewoon", "한우 등심", "육류", "kg", 12, 8, 78000, "예시 축산");
  ing("ing-d2", "daewoon", "생닭", "육류", "마리", 24, 15, 4800, "예시 계육");
  ing("ing-s1", "saebyeok", "쌀", "곡물", "포", 2, 4, 58000, "예시 양곡");
  ing("ing-s2", "saebyeok", "돼지 사골", "육류", "kg", 30, 20, 3200, "예시 축산");
  ing("ing-m1", "matignon", "무염 버터", "유제품", "개", 8, 4, 7500, "예시 식자재");
  const rec = (id: string, storeId: StoreId, menu: string, price: number, lines: [string, number][]) =>
    out.push({ id, kind: "recipe", storeId, menu, price, lines: lines.map(([ingredientId, qty]) => ({ ingredientId, qty })) });
  rec("rc-b1", "black", "한우 채끝 스테이크", 64000, [["ing-b1", 0.2]]);
  rec("rc-b2", "black", "트러플 파스타", 32000, [["ing-b2", 0.15]]);
  rec("rc-d1", "daewoon", "한우 등심", 52000, [["ing-d1", 0.18]]);
  rec("rc-d2", "daewoon", "구도로 통닭", 23000, [["ing-d2", 1]]);
  rec("rc-s1", "saebyeok", "돼지국밥", 10000, [["ing-s2", 0.25], ["ing-s1", 0.01]]);

  const resv: [StoreId, string, string, number, string, string][] = [
    ["saebyeok", "12:00", "최예시", 4, "전화", "01000001111"], ["black", "18:00", "김예시", 4, "캐치테이블", "01000002222"],
    ["matignon", "18:30", "이예시", 2, "전화", "01000003333"], ["daewoon", "19:00", "박예시", 6, "네이버", "01000004444"],
    ["black", "19:30", "정예시", 3, "캐치테이블", "01000005555"], ["matignon", "20:00", "윤예시", 2, "캐치테이블", "01000006666"],
  ];
  resv.forEach(([storeId, time, name, party, channel, phone], k) => {
    out.push({ id: `rs-${k}`, kind: "reservation", storeId, date: today, time, name, phone, party, channel, status: "확정", request: "체험 예약 · 실제 예약 아님" });
    out.push({ id: `rs-p${k}`, kind: "reservation", storeId, date: addDays(today, -7 - k), time, name, phone, party, channel, status: k === 4 ? "노쇼" : "방문 완료" });
  });
  [["black", "T1", 4], ["black", "T2", 4], ["black", "바", 6], ["matignon", "A1", 2], ["matignon", "A2", 4]].forEach(([storeId, name, seats], k) =>
    out.push({ id: `tb-${k}`, kind: "table", storeId: storeId as StoreId, name: String(name), seats: Number(seats) }));

  const tpl: [StoreId, string, "오픈" | "마감", boolean, boolean][] = [
    ["black", "홀·테이블 세팅 점검", "오픈", false, false], ["daewoon", "입고 식자재 검수", "오픈", false, true],
    ["saebyeok", "주방 냉장고 온도 기록", "오픈", true, true], ["matignon", "예약 테이블 배치 확인", "오픈", false, false],
    ["black", "마감 정산 및 시재 확인", "마감", false, false],
  ];
  tpl.forEach(([storeId, title, phase, photoRequired, priority], k) => {
    out.push({ id: `ct-${k}`, kind: "checkTemplate", storeId, title, phase, photoRequired, priority, days: [0, 1, 2, 3, 4, 5, 6] });
    out.push({ id: `ci-ct-${k}-${today}`, kind: "checkItem", storeId, date: today, title: `[${phase}] ${title}`, done: k === 0, photoRequired, priority, templateId: `ct-${k}` });
  });

  out.push({ id: "st-1", kind: "staff", storeId: "black", name: "예시 직원 A", role: "홀", wageType: "시급", wage: 11000, active: true, healthCertExpiry: addDays(today, 12), hireDate: addDays(today, -200), employmentType: "알바", workDays: ["월", "화", "수", "목", "금", "토"], workStart: "17:00", workEnd: "23:00", breakMin: 30, payDay: 10, bankAccount: "예시은행 110-000-000000", memo: "체험용 예시" });
  out.push({ id: "st-2", kind: "staff", storeId: "black", name: "예시 매니저 B", role: "매니저", wageType: "월급", wage: 3200000, active: true, hireDate: addDays(today, -500), employmentType: "정규직", workDays: ["월", "화", "수", "목", "금"], workStart: "10:00", workEnd: "19:00", breakMin: 60, payDay: 10, mealAllowance: 200000, bankAccount: "예시은행 110-000-000001", memo: "체험용 예시" });

  // 위생·보건 서류(체험용 예시) — 보건증은 직원 명부 healthCertExpiry 로 만든다(st-1 = D-30).
  const cmp = (storeId: StoreId, docType: ComplianceDocType, expiryDate?: string, issuedDate?: string) =>
    out.push({ id: complianceRecordId(storeId, docType), kind: "compliance", storeId, docType, ...(expiryDate ? { expiryDate } : {}), ...(issuedDate ? { issuedDate } : {}), memo: "체험용 예시 서류" } as AnyRecord);
  cmp("black", "위생교육", addDays(today, 25), addDays(today, -340));
  cmp("black", "영업신고증", undefined, addDays(today, -600));
  cmp("daewoon", "위생교육", addDays(today, 5), addDays(today, -360));
  cmp("daewoon", "영업신고증", undefined, addDays(today, -800));
  cmp("saebyeok", "위생교육", addDays(today, -2), addDays(today, -367));
  cmp("saebyeok", "영업신고증", addDays(today, 150), addDays(today, -215));
  cmp("matignon", "위생교육", addDays(today, 120), addDays(today, -245));
  cmp("matignon", "영업신고증", undefined, addDays(today, -400));

  // 메뉴별 원가(체험용 예시) — 구도로 통닭·하우스 와인·글라스 와인은 원가율 45% 이상(많이 팔리는데 남는 게 없는 메뉴 예시).
  const mc = (storeId: StoreId, menu: string, price: number, foodCost: number, packagingCost: number) =>
    out.push({ id: `mc-${storeId}-${menu}`, kind: "menucost", storeId, menu, price, foodCost, packagingCost, memo: "체험용 예시 원가" } as AnyRecord);
  mc("black", "한우 채끝 스테이크", 64000, 21000, 1000);
  mc("black", "트러플 파스타", 32000, 9000, 700);
  mc("black", "하우스 와인", 15000, 6900, 0);
  mc("daewoon", "한우 등심", 52000, 14040, 1500);
  mc("daewoon", "구도로 통닭", 23000, 9500, 1400);
  mc("daewoon", "생맥주", 5000, 1200, 300);
  mc("saebyeok", "돼지국밥", 10000, 2800, 400);
  mc("saebyeok", "수육 한 접시", 28000, 9800, 600);
  mc("saebyeok", "순대국밥", 10000, 3200, 400);
  mc("matignon", "디너 코스", 98000, 31000, 1500);
  mc("matignon", "런치 코스", 55000, 16500, 1000);
  mc("matignon", "글라스 와인", 18000, 8600, 0);

  // 배달앱 실정산(체험용 예시 — 실제 정산표 아님): 대운목장 2026-11·12 배민·쿠팡이츠·요기요
  for (const r of SAMPLE_DELIVERY_SETTLEMENTS) out.push({ ...r, sample: true } as AnyRecord);
  for (let n = 1; n <= 12; n++) {
    const date = addDays(today, -n);
    if (new Date(date + "T00:00:00Z").getUTCDay() === 1) continue;
    out.push({ id: `sh-${n}`, kind: "shift", storeId: "black", staffId: "st-1", date, start: "17:00", end: "23:00" });
    out.push({ id: `at-${n}`, kind: "attendance", storeId: "black", staffId: "st-1", staffName: "예시 직원 A", date, inAt: `${date}T${n === 3 ? "08:12" : "07:58"}:00.000Z`, outAt: `${date}T14:02:00.000Z`, verify: n === 5 ? "부분 검증" : "검증됨", gpsOk: true, qrOk: n !== 5 });
  }
  const reviews: [StoreId, number, string, string][] = [
    ["black", 5, "스테이크가 부드럽고 직원분들이 친절해요. 분위기도 좋아서 재방문 의사 있습니다.", "네이버"],
    ["daewoon", 2, "통닭이 식었고 배달이 늦었어요.", "배민"],
    ["saebyeok", 5, "국물이 진하고 푸짐합니다. 가성비 최고.", "네이버"],
    ["matignon", 4, "코스 구성이 깔끔하고 만족스러웠습니다. 대기가 조금 있었어요.", "캐치테이블"],
  ];
  reviews.forEach(([storeId, rating, body, channel], k) => out.push({ id: `rv-${k}`, kind: "review", storeId, date: addDays(today, -k - 1), channel, rating, body: `${body} (체험용 예시 리뷰)` }));
  out.push({ id: "ct-1x", kind: "content", storeId: "black", channel: "Instagram", title: "12월의 테이블, 겨울 코스 소개", body: "겨울을 담은 새로운 메뉴를 소개합니다. (체험용 초안)", planDate: today, status: "초안" });
  return out;
}
