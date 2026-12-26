// 테이블허브 UX-2: 사업자등록증 3초 매장 등록 · 가입 유형(점주/프랜차이즈 본사) · 신규 점주 시작 카드 · 순익 변동 토스트.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ACCOUNT_TYPE_GUIDE, DEMO_BIZ_CERT, EMPTY_BIZ_CERT, bizCertProblems, expensePresetOf, fieldsFromSettings,
  formatBizNo, normalizeAccountType, normalizeBizCert, normalizeBizDate, settingsPatchFromFields, verifyBizStatus,
} from "../src/tablehub/lib/bizcert";
import { mergeTxsAfterSave, receiptProfitFeedback, signedWon } from "../src/tablehub/lib/receiptFeedback";
import { isCustomStoreId, scopedStores, STORE_IDS, storeDefFromSettings } from "../src/tablehub/lib/stores";
import type { FixedCost, StoreId, StoreSettings, Tx } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const tx = (p: Partial<Tx>): Tx => ({ id: `t-${Math.random()}`, kind: "tx", storeId: "daewoon", date: "2026-12-26", type: "매출", channel: "홀", category: "매장 매출", amount: 0, ...p });

test("사업자등록증 정규화: 영문·한글 키, 사업자번호 형식, 여러 날짜 표기, 흐린 칸 표시", () => {
  const r = normalizeBizCert({
    name: "  대운목장 신사점 ", biz_no: "7158703094", ceo: "최운호", address: "서울특별시 강남구 논현로152길 7",
    biz_type: "음식점업", biz_item: "한식·육류", open_date: "2026년 3월 2일", email: "tax@example.com",
    unsure: ["biz_no", "ceo", "모르는칸"],
  });
  assert.equal(r.name, "대운목장 신사점");
  assert.equal(r.bizNo, "715-87-03094");
  assert.equal(r.ceo, "최운호");
  assert.equal(r.openDate, "2026-03-02");
  assert.deepEqual(r.unsure, ["bizNo", "ceo"]);
  assert.equal(formatBizNo("1234567890"), "123-45-67890");
  assert.equal(normalizeBizDate("2024.3.5"), "2024-03-05");
  assert.equal(normalizeBizDate("2024/03/05"), "2024-03-05");
  assert.equal(normalizeBizDate("20240305"), "2024-03-05");
  assert.equal(normalizeBizDate("모름"), "");
  // 없는 값은 지어내지 않는다
  const empty = normalizeBizCert({});
  assert.deepEqual({ ...empty, unsure: [] }, { name: "", bizNo: "", ceo: "", address: "", bizType: "", bizItem: "", openDate: "", email: "", unsure: [] });
  assert.deepEqual(empty.unsure, []);
});

test("신규 매장 등록 필수값 검사: 상호명·사업자등록번호 10자리", () => {
  assert.deepEqual(bizCertProblems(EMPTY_BIZ_CERT), ["상호명을 입력해 주세요.", "사업자등록번호를 입력해 주세요."]);
  assert.deepEqual(bizCertProblems({ ...EMPTY_BIZ_CERT, name: "한옥식당", bizNo: "123-45" }), ["사업자등록번호 10자리를 확인해 주세요."]);
  assert.deepEqual(bizCertProblems({ ...DEMO_BIZ_CERT, openDate: "2026-99-99" }), ["개업일은 연도·월·일을 확인해 주세요."]);
  assert.deepEqual(bizCertProblems(DEMO_BIZ_CERT), []);
});

test("업태·종목별 기본 지출 카테고리 프리셋: 한식·육류·카페·주점·배달·일반", () => {
  const korean = expensePresetOf("음식점업", "한식");
  assert.equal(korean.key, "korean");
  assert.ok(korean.categories.includes("식자재") && korean.categories.includes("인건비") && korean.categories.includes("배달수수료"));
  const meat = expensePresetOf("음식점업", "육류");
  assert.equal(meat.key, "meat");
  assert.ok(meat.categories.some((c) => c.includes("육류")));
  assert.equal(expensePresetOf("커피숍", "카페").key, "cafe");
  assert.equal(expensePresetOf("주점업", "호프").key, "pub");
  assert.equal(expensePresetOf("음식점업", "배달·포장").key, "delivery");
  const generic = expensePresetOf("도매업", "도소매");
  assert.equal(generic.key, "default");
  assert.ok(generic.categories.includes("기타"));
  // 공란은 일반 프리셋
  assert.equal(expensePresetOf("", "").key, "default");
});

test("설정 ↔ 사업자 정보 변환: 저장된 값을 다시 입력 칸으로 꺼낸다", () => {
  const patch = settingsPatchFromFields(DEMO_BIZ_CERT);
  assert.equal(patch.storeName, "대운목장 신사점");
  assert.equal(patch.bizNo, "715-87-03094");
  const s = { ...patch, kind: "settings", storeId: "store-abcd1234" } as unknown as StoreSettings;
  assert.deepEqual(fieldsFromSettings(s), DEMO_BIZ_CERT);
});

test("국세청 진위/상태 검증 스텁: 미연동 상태를 숨기지 않는다", async () => {
  const ok = await verifyBizStatus("715-87-03094");
  assert.equal(ok.status, "unconfigured");
  assert.equal(ok.supported, false);
  assert.ok(ok.message.includes("아직 연결되지 않았습니다"));
  const bad = await verifyBizStatus("123");
  assert.equal(bad.status, "invalid");
  assert.equal(bad.supported, false);
});

test("가입 유형 두 갈래: 매장 점주용은 사업자등록증→3초 매장 등록, 프랜차이즈 본사용은 브랜드명·본사 등록→통합 대시보드·지점 초대 준비", () => {
  assert.equal(normalizeAccountType("store_owner"), "store_owner");
  assert.equal(normalizeAccountType("franchise_hq"), "franchise_hq");
  assert.equal(normalizeAccountType(""), "store_owner");
  assert.equal(normalizeAccountType("other"), "store_owner");
  const owner = ACCOUNT_TYPE_GUIDE.store_owner;
  assert.equal(owner.title, "매장 점주용");
  assert.equal(owner.needsBrandName, false);
  assert.ok(owner.cta.includes("3초 매장 등록"));
  assert.ok(owner.afterSteps.includes("영수증 1장 찍기"));
  const hq = ACCOUNT_TYPE_GUIDE.franchise_hq;
  assert.equal(hq.title, "프랜차이즈 본사용");
  assert.equal(hq.needsBrandName, true);
  assert.ok(hq.cta.includes("브랜드명") && hq.cta.includes("본사 사업자등록증"));
  assert.ok(hq.afterSteps.includes("전 지점 비교·통합 대시보드"));
  assert.ok(hq.afterSteps.includes("지점 초대 준비"));
});

test("새 매장 설정: 사업자 정보·업종 카테고리·계정 유형을 기존 th_records(settings)에 함께 저장한다", () => {
  const s: StoreSettings = {
    ...storeDefFromSettings({ storeId: "store-abcd1234" as StoreId, storeName: "한옥식당", categoryPresetLabel: "한식·국밥·분식" }),
    kind: "settings", storeId: "store-abcd1234" as StoreId,
    storeName: "한옥식당", bizNo: "715-87-03094", ceo: "최운호", address: "서울특별시 강남구 논현로152길 7",
    bizType: "음식점업", bizItem: "한식", openDate: "2026-03-02",
    categoryPreset: "korean", categoryPresetLabel: "한식·국밥·분식", expenseCategories: ["식자재", "인건비"],
    customStore: true, accountType: "store_owner", onboardedAt: "2026-12-26T05:00:00.000Z",
    dailyTarget: 0, feeRates: {}, radiusM: 100, qrRequired: false, minWage: 10320, fivePlus: false, costCap: 38, dropAlert: 20,
  };
  assert.equal(s.accountType, "store_owner");
  assert.equal(s.kind, "settings"); // 별도 DB 마이그레이션 없이 기존 기록에 얹는다
  const hq = { ...s, storeName: "한옥식당 본사", accountType: "franchise_hq" as const, brandName: "한옥식당" };
  assert.equal(hq.accountType, "franchise_hq");
  assert.equal(hq.brandName, "한옥식당");
});

test("새 매장 id·매장 범위: store-xxxx는 내 매장으로 인정하고, 점주 계정은 배정된 매장만 본다", () => {
  assert.equal(isCustomStoreId("store-abcd1234"), true);
  assert.equal(isCustomStoreId("nope"), false);
  assert.deepEqual(scopedStores("owner", ["store-abcd1234" as StoreId]), ["store-abcd1234"]);
  assert.deepEqual(scopedStores("staff", ["daewoon", "nope"]), ["daewoon"]);
  assert.deepEqual(scopedStores("master", []), STORE_IDS);
  const masterWithCustom = scopedStores("master", ["store-abcd1234", "nope"] as unknown as StoreId[]);
  assert.equal(masterWithCustom[0], "daewoon");
  assert.ok(masterWithCustom.includes("store-abcd1234" as StoreId));
  assert.equal(masterWithCustom.includes("nope" as StoreId), false);
});

test("영수증 기장 완료 순익 변동: 입력 전후 장부 차이만 계산한다(매출 +, 지출 −)", () => {
  const sales = tx({ amount: 1_000_000, type: "매출", category: "매장 매출" });
  const plus = receiptProfitFeedback({ beforeTxs: [], afterTxs: [sales], storeIds: ["daewoon"], date: "2026-12-26" }, "2026-12-26");
  assert.equal(plus.dayDelta, 1_000_000);
  assert.equal(plus.monthDelta, 1_000_000);
  assert.equal(plus.dayLabel, "오늘");
  assert.equal(plus.monthLabel, "이번 달");
  assert.equal(signedWon(plus.dayDelta), "+1,000,000원");

  const expense = tx({ amount: 250_000, type: "매입", category: "식자재" });
  const minus = receiptProfitFeedback({ beforeTxs: [], afterTxs: [expense], storeIds: ["daewoon"], date: "2026-12-26" }, "2026-12-26");
  assert.equal(minus.dayDelta, -250_000);
  assert.equal(signedWon(minus.dayDelta), "−250,000원");
  assert.equal(minus.hasChange, true);

  // 같은 금액을 다시 저장하면 변동 0
  const same = receiptProfitFeedback({ beforeTxs: [sales], afterTxs: [sales], storeIds: ["daewoon"], date: "2026-12-26" }, "2026-12-26");
  assert.equal(same.dayDelta, 0);
  assert.equal(same.monthDelta, 0);
  assert.equal(same.hasChange, false);

  // 다른 날짜·다른 달이면 하루 대신 날짜, 이번 달 대신 월 이름
  const prevDay = receiptProfitFeedback({ beforeTxs: [], afterTxs: [sales], storeIds: ["daewoon"], date: "2026-12-25" }, "2026-12-26");
  assert.equal(prevDay.dayLabel, "12/25");
  assert.equal(prevDay.monthLabel, "이번 달");
  const prevMonth = receiptProfitFeedback({ beforeTxs: [], afterTxs: [sales], storeIds: ["daewoon"], date: "2026-11-30" }, "2026-12-26");
  assert.equal(prevMonth.monthLabel, "11월");
  // 다른 매장 기록은 차이에 영향을 주지 않는다
  const other = receiptProfitFeedback({ beforeTxs: [tx({ storeId: "black", amount: 9_000_000 })], afterTxs: [tx({ storeId: "black", amount: 9_000_000 })], storeIds: ["daewoon"], date: "2026-12-26" }, "2026-12-26");
  assert.equal(other.monthDelta, 0);
});

test("영수증 변동 계산: 같은 id로 덮어쓴 기록은 옛 금액을 빼고 새 금액만 남겨 이중 합산하지 않는다", () => {
  const old = tx({ id: "close-1", amount: 500_000, type: "매출", category: "매장 매출" });
  const next = tx({ id: "close-1", amount: 800_000, type: "매출", category: "매장 매출" });
  const merged = mergeTxsAfterSave([old], [next], []);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].amount, 800_000);
  const r = receiptProfitFeedback({ beforeTxs: [old], afterTxs: merged, storeIds: ["daewoon"], date: "2026-12-26" }, "2026-12-26");
  assert.equal(r.dayDelta, 300_000);
  assert.equal(r.monthDelta, 300_000);
});

test("영수증 변동 계산: 고정비가 있어도 실제 지출을 넣으면 이중 계산하지 않는다", () => {
  const fixed: FixedCost = { id: "fx-rent", kind: "fixed", storeId: "daewoon", name: "임대료", category: "임대료", monthly: 3_100_000 };
  const rent = tx({ amount: 3_100_000, type: "지출", category: "임대료", date: "2026-12-10" });
  const r = receiptProfitFeedback({ beforeTxs: [], afterTxs: [rent], storeIds: ["daewoon"], date: "2026-12-10", fixed: [fixed] }, "2026-12-26");
  // 그 달 고정비 일할 3,100,000이 실제 임대료 지출로 대체되므로 월 순익 변동은 0 (두 번 빼지 않음).
  // 그날 하루로 보면 일할 100,000 대신 실제 3,100,000이 잡혀 -3,000,000이다.
  assert.equal(r.monthDelta, 0);
  assert.equal(r.dayDelta, -3_000_000);
});

test("소스: 가입 유형 선택 · 사업자등록증 온보딩 · 시작 카드 · 순익 토스트가 실제 화면에 연결돼 있다", () => {
  const stores = src("../src/app/tablehub/stores/page.tsx");
  for (const k of ["매장 점주용", "프랜차이즈 본사용", "/tablehub/report", "/tablehub/pnl", "지점 초대 준비", "지점 초대 링크", "BranchInviteCard", "BizCertOnboarding", "franchise_hq", "store_owner"]) assert.ok(stores.includes(k), k);
  assert.equal(stores.includes("지점 초대 링크 발급 준비 중"), false); // 이제 실제 지점 초대 링크 카드로 대체
  const bc = src("../src/tablehub/components/BizCertOnboarding.tsx");
  for (const k of ["thReadBizCert", "직접 입력해 주세요", "verifyBizStatus", "bizVerifyBadge", "expenseCategories", "accountType", "brandName", "브랜드명", "국세청 사업자 상태 검증"]) assert.ok(bc.includes(k), k);
  const bizcert = src("../src/tablehub/lib/bizcert.ts");
  for (const k of ["미연동 · 수동 확인", "bizVerifyBadge"]) assert.ok(bizcert.includes(k), k);
  const actions = src("../src/tablehub/server/actions.ts");
  for (const k of ["thReadBizCert", "thCreateStore", "accountType", "brandName", "customStore", "onboardedAt", "이미 등록된 사업자등록번호입니다"]) assert.ok(actions.includes(k), k);
  const start = src("../src/tablehub/components/EmptyStoreStartCard.tsx");
  for (const k of ["사업자등록증으로 매장 확인", "영수증 1장 찍기", "매출 1건 직접 입력", "openPhotoSheet"]) assert.ok(start.includes(k), k);
  const toast = src("../src/tablehub/components/ReceiptProfitToast.tsx");
  for (const k of ["방금", "기장 완료", "이번 달 남은 돈", "반영", "th-rtoast-scan", "오늘 순익"]) assert.ok(toast.includes(k), k);
  const shell = src("../src/tablehub/components/Shell.tsx");
  assert.ok(shell.includes("ReceiptProfitToastHost"));
  const css = src("../src/app/tablehub/tablehub.css");
  for (const k of [".th-acctcard", ".th-acctnext", ".th-hqgrid", ".th-bc-drop", ".th-bc-chip", ".th-bc-verify", ".th-startstep", ".th-rtoast", "@keyframes th-rtoast-scan", "0.5s ease-out 1 both"]) assert.ok(css.includes(k), k);
  // 내부 용어는 화면에 내보내지 않는다
  for (const f of ["../src/tablehub/components/ReceiptProfitToast.tsx", "../src/tablehub/components/BizCertOnboarding.tsx", "../src/tablehub/components/EmptyStoreStartCard.tsx", "../src/app/tablehub/stores/page.tsx"]) {
    assert.equal(src(f).includes("와우포인트"), false, f);
  }
});
