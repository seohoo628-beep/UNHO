// 배달앱(배민·쿠팡이츠·요기요) 실정산·수수료 분리 분석 (2026-12-26):
//  · 실수수료율 = 차감 합계 ÷ 주문매출 · 정산 예정 = 주문매출 − 사장님 부담 할인 − 차감 합계
//  · 괴리율 = (주문매출 − 실입금) ÷ 주문매출 · 입금 차이(확인 필요) · 입금 확인 전
//  · 월별 비교(전월 대비 p) · CSV·엑셀 붙여넣기 파서 · 예시(샘플)와 실데이터 구분 · 권한(매니저 이상)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DELIVERY_PLATFORMS, SAMPLE_DELIVERY_SETTLEMENTS, calcDeliverySettlement, deliveryMonths, deliveryMonthlyComparison, deliveryRecordFromRow,
  deliveryRecordId, monthLabel, normalizeMonth, normalizePlatform, parseDeliveryPaste, summarizeDeliverySettlements,
} from "../src/tablehub/lib/deliverySettlement";
import { NAV } from "../src/tablehub/lib/nav";
import { buildSeed } from "../src/tablehub/lib/seed";
import type { DeliverySettlement } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const DS = SAMPLE_DELIVERY_SETTLEMENTS;
const dec = (platform: DeliverySettlement["platform"]) => DS.find((r) => r.month === "2026-12" && r.platform === platform)!;

test("플랫폼 3종(배민·쿠팡이츠·요기요)과 표기·월 정리", () => {
  assert.deepEqual([...DELIVERY_PLATFORMS], ["배민", "쿠팡이츠", "요기요", "땡겨요", "기타"]);
  assert.equal(normalizePlatform("배달의민족"), "배민");
  assert.equal(normalizePlatform("쿠팡"), "쿠팡이츠");
  assert.equal(normalizePlatform("요기요 "), "요기요");
  assert.equal(normalizePlatform("땡겨요"), "땡겨요");
  assert.equal(normalizePlatform("모름"), "기타");
  assert.equal(normalizeMonth("2026-12"), "2026-12");
  assert.equal(normalizeMonth("2026.1"), "2026-01");
  assert.equal(normalizeMonth("202612"), "2026-12");
  assert.equal(normalizeMonth("2026년 12월"), "2026-12");
  assert.equal(normalizeMonth("abc"), "");
  assert.equal(monthLabel("2026-12"), "2026년 12월");
  assert.equal(deliveryRecordId("daewoon", "배민", "2026-12"), "dlv-daewoon-baemin-2026-12");
  assert.equal(deliveryRecordId("daewoon", "쿠팡이츠", "2026-12"), "dlv-daewoon-coupang-2026-12");
});

test("정산 1건 계산: 차감 합계·실수수료율·정산 예정·괴리율·입금 상태", () => {
  // 배민 12월: 주문매출 18,600,000 · 할인 640,000 · 수수료 2,245,000 · 배달비 384,000 · 광고 312,000 · 결제수수료 46,000
  const b = calcDeliverySettlement(dec("배민"));
  assert.equal(b.netSales, 17_960_000);
  assert.equal(b.totalDeduction, 2_245_000 + 384_000 + 312_000 + 46_000);
  assert.equal(b.totalDeduction, 2_987_000);
  assert.equal(b.effectiveFeeRate, 16.1); // 2,987,000 ÷ 18,600,000
  assert.equal(b.commissionRate, 12.1);
  assert.equal(b.adShare, 10.4); // 312,000 ÷ 2,987,000
  assert.equal(b.expectedDeposit, 14_973_000);
  assert.equal(b.actualDeposit, 14_973_000);
  assert.equal(b.depositDiff, 0);
  assert.equal(b.depositGapRate, 19.5); // (18,600,000 − 14,973,000) ÷ 18,600,000
  assert.equal(b.depositRate, 80.5);
  assert.equal(b.status, "일치");

  // 쿠팡이츠 12월: 정산 예정 7,315,000 인데 실입금 7,303,000 → 12,000원 차이 = 확인 필요
  const c = calcDeliverySettlement(dec("쿠팡이츠"));
  assert.equal(c.effectiveFeeRate, 19.0);
  assert.equal(c.expectedDeposit, 7_315_000);
  assert.equal(c.depositDiff, -12_000);
  assert.equal(c.status, "확인 필요");
  assert.equal(c.depositGapRate, 22.3);

  // 요기요 12월: 아직 입금 전(실입금 없음) → 확인 전, 괴리율은 계산하지 않는다
  const y = calcDeliverySettlement(dec("요기요"));
  assert.equal(y.effectiveFeeRate, 16.9);
  assert.equal(y.expectedDeposit, 3_288_000);
  assert.equal(y.actualDeposit, null);
  assert.equal(y.depositGapRate, null);
  assert.equal(y.status, "입금 확인 전");

  // 1원 이내 차이는 일치로 본다
  assert.equal(calcDeliverySettlement({ ...dec("배민"), actualDeposit: 14_973_001 }).status, "일치");
  assert.equal(calcDeliverySettlement({ ...dec("배민"), actualDeposit: 14_972_000 }).status, "확인 필요");

  // 매출 0이어도 NaN 없이 0으로 나눈다
  const zero = calcDeliverySettlement({ orderRevenue: 0, storeDiscount: 0, commission: 0, deliveryFee: 0, adPromo: 0, paymentFee: 0, actualDeposit: null });
  assert.equal(zero.effectiveFeeRate, 0);
  assert.equal(zero.expectedDeposit, 0);
  assert.equal(zero.status, "입금 확인 전");
});

test("월 요약: 플랫폼별 합계·전체 실수수료율·괴리율·입금 확인 전 건수", () => {
  const s = summarizeDeliverySettlements(DS, { month: "2026-12", storeIds: ["daewoon"] });
  assert.equal(s.count, 3);
  assert.equal(s.orderRevenue, 32_100_000);
  assert.equal(s.storeDiscount, 1_060_000);
  assert.equal(s.totalDeduction, 5_464_000);
  assert.equal(s.effectiveFeeRate, 17.0);
  assert.equal(s.expectedDeposit, 25_576_000);
  assert.equal(s.actualDeposit, 22_276_000);
  assert.equal(s.pendingCount, 1);
  assert.equal(s.depositDiff, -12_000); // 확인된 건만: 배민 0 + 쿠팡 −12,000
  assert.equal(s.depositGapRate, 20.4); // 확인된 건 주문매출 28,000,000 기준
  assert.equal(s.status, "확인 필요");
  assert.deepEqual(s.byPlatform.map((p) => p.platform), ["배민", "쿠팡이츠", "요기요"]);
  const by = Object.fromEntries(s.byPlatform.map((p) => [p.platform, p]));
  assert.equal(by["배민"].status, "일치");
  assert.equal(by["배민"].totalDeduction, 2_987_000);
  assert.equal(by["쿠팡이츠"].status, "확인 필요");
  assert.equal(by["쿠팡이츠"].depositDiff, -12_000);
  assert.equal(by["요기요"].status, "입금 확인 전");
  assert.equal(by["요기요"].pendingCount, 1);
  assert.equal(by["요기요"].depositGapRate, null);

  const nov = summarizeDeliverySettlements(DS, { month: "2026-11" });
  assert.equal(nov.count, 3);
  assert.equal(nov.orderRevenue, 29_800_000);
  assert.equal(nov.totalDeduction, 5_294_000);
  assert.equal(nov.effectiveFeeRate, 17.8);
  assert.equal(nov.expectedDeposit, 23_636_000);
  assert.equal(nov.actualDeposit, 23_636_000);
  assert.equal(nov.status, "일치");
  assert.equal(nov.pendingCount, 0);

  // 다른 매장으로 거르면 비어 있다 (샘플은 대운목장)
  assert.equal(summarizeDeliverySettlements(DS, { month: "2026-12", storeIds: ["black"] }).count, 0);
});

test("월 목록·월별 비교: 최신 달 먼저, 비교는 오래된 달 → 최신 달 + 전월 대비 p", () => {
  assert.deepEqual(deliveryMonths(DS), ["2026-12", "2026-11"]);
  assert.deepEqual(deliveryMonths(DS, ["black"]), []);
  const cmp = deliveryMonthlyComparison(DS, { storeIds: ["daewoon"] });
  assert.deepEqual(cmp.map((c) => c.month), ["2026-11", "2026-12"]);
  assert.equal(cmp[0].feeRateDelta, null);
  assert.equal(cmp[1].effectiveFeeRate, 17.0);
  assert.equal(cmp[1].feeRateDelta, -0.8); // 17.0 − 17.8
  assert.equal(cmp[1].revenueDelta, 7.7); // (32.1M − 29.8M) ÷ 29.8M
  assert.equal(cmp[1].depositGapRate, 20.4);
  assert.equal(deliveryMonthlyComparison(DS, { limit: 1 }).length, 1);
});

test("CSV·엑셀 붙여넣기: 머리글 있는 탭/쉼표, 머리글 없는 고정 열, 금액 콤마·원, 빈 실입금, 오류 줄", () => {
  const tsv = [
    "플랫폼\t정산월\t주문매출\t사장님부담 할인\t중개수수료\t배달비\t광고/프로모션\t카드/결제수수료\t실입금액\t메모",
    "배달의민족\t2026-12\t18,600,000\t640,000\t2,245,000\t384,000\t312,000\t46,000\t14,973,000\t12월",
    "쿠팡\t2026.12\t9,400,000원\t300,000\t1,277,000\t268,000\t240,000\t0\t7,303,000\t",
    "요기요\t2026년 12월\t4,100,000\t120,000\t492,000\t140,000\t60,000\t0\t\t입금 전",
  ].join("\n");
  const r = parseDeliveryPaste(tsv);
  assert.deepEqual(r.errors, []);
  assert.equal(r.rows.length, 3);
  const [b, c, y] = r.rows;
  assert.equal(b.platform, "배민");
  assert.equal(b.month, "2026-12");
  assert.equal(b.orderRevenue, 18_600_000);
  assert.equal(b.storeDiscount, 640_000);
  assert.equal(b.commission, 2_245_000);
  assert.equal(b.deliveryFee, 384_000);
  assert.equal(b.adPromo, 312_000);
  assert.equal(b.paymentFee, 46_000);
  assert.equal(b.actualDeposit, 14_973_000);
  assert.equal(b.memo, "12월");
  assert.equal(c.platform, "쿠팡이츠");
  assert.equal(c.orderRevenue, 9_400_000);
  assert.equal(y.platform, "요기요");
  assert.equal(y.month, "2026-12");
  assert.equal(y.actualDeposit, null); // 빈 칸 → 입금 확인 전
  assert.equal(calcDeliverySettlement(y).effectiveFeeRate, 16.9);

  // 쉼표 구분 CSV · 머리글 없음: 플랫폼,월,주문매출,할인,수수료,배달비,광고,카드수수료,실입금
  const csv = "배민,2026-11,17200000,520000,2064000,352000,455000,43000,13766000\n\n잘못된줄,2026-11,abc,0,0,0,0,0,0\n배민,2026-11,0,0,0,0,0,0,0";
  const r2 = parseDeliveryPaste(csv);
  assert.equal(r2.rows.length, 1);
  assert.equal(r2.rows[0].orderRevenue, 17_200_000);
  assert.equal(r2.rows[0].actualDeposit, 13_766_000);
  assert.equal(r2.errors.length, 2); // 주문매출을 읽지 못한 줄 2개
  assert.ok(r2.errors[0].includes("2번째 줄") && r2.errors[0].includes("주문매출"));

  // 월 칸이 비어 있으면 기본 정산월로 채운다
  const r3 = parseDeliveryPaste("배민\t\t18600000\t640000\t2245000\t384000\t312000\t46000\t14973000", { defaultMonth: "2026-12" });
  assert.deepEqual(r3.errors, []);
  assert.equal(r3.rows.length, 1);
  assert.equal(r3.rows[0].month, "2026-12");
  assert.equal(r3.rows[0].platform, "배민");
  assert.equal(r3.rows[0].orderRevenue, 18_600_000);
  const rows4 = parseDeliveryPaste("배민\t2026-12\t1,000,000\t0\t130,000\t0\t0\t0\t870,000", {}).rows;
  assert.equal(rows4.length, 1);
  assert.equal(calcDeliverySettlement(rows4[0]).effectiveFeeRate, 13);
  assert.equal(calcDeliverySettlement(rows4[0]).expectedDeposit, 870_000);

  assert.deepEqual(parseDeliveryPaste(""), { rows: [], errors: [] });
});

test("붙여넣기 줄 → 기록: 같은 매장·플랫폼·정산월은 같은 id(덮어쓰기), 예시 flag 없음", () => {
  const parsed = parseDeliveryPaste("배민\t2026-12\t1000000\t0\t130000\t0\t0\t0\t870000").rows[0];
  const a = deliveryRecordFromRow(parsed, "daewoon");
  const b = deliveryRecordFromRow(parsed, "daewoon");
  assert.equal(a.id, "dlv-daewoon-baemin-2026-12");
  assert.equal(a.id, b.id);
  assert.equal(a.kind, "dlvsettle");
  assert.equal(a.date, "2026-12-01");
  assert.equal(a.source, "paste");
  assert.equal(a.sample, undefined); // 실제 입력은 샘플이 아니다
  assert.equal(deliveryRecordFromRow(parsed, "black").id, "dlv-black-baemin-2026-12");
});

test("예시(샘플)는 실제 정산표가 아님을 표시하고, 운영 DB 저장 경로에 쓰이지 않는다", () => {
  assert.equal(DS.length, 6);
  assert.ok(DS.every((r) => r.sample === true && r.source === "sample" && r.memo?.includes("예시 정산표")));
  // 확인 필요 1건 · 입금 확인 전 1건이 들어 있어 상태 표시를 모두 보여 준다
  const st = DS.map((r) => calcDeliverySettlement(r).status);
  assert.ok(st.includes("확인 필요") && st.includes("입금 확인 전") && st.includes("일치"));

  const seed = buildSeed("2026-12-26");
  const seeded = seed.filter((r) => r.kind === "dlvsettle") as DeliverySettlement[];
  assert.equal(seeded.length, 6);
  assert.ok(seeded.every((r) => r.sample === true && r.storeId === "daewoon"));

  const page = src("../src/app/tablehub/delivery/page.tsx");
  // 샘플은 samplePreview 일 때만 화면 계산에 쓰고, 저장은 parsed.rows 로만 한다
  assert.ok(page.includes("const viewRecords = samplePreview ? SAMPLE_DELIVERY_SETTLEMENTS : records;"));
  assert.ok(page.includes("const recs = parsed.rows.map((row) => deliveryRecordFromRow(row, storeId, \"paste\"));"));
  assert.ok(!/save\(\s*SAMPLE_DELIVERY_SETTLEMENTS/.test(page));
  assert.ok(!/SAMPLE_DELIVERY_SETTLEMENTS\s*\.map\([^)]*deliveryRecordFromRow/.test(page));
});

test("화면·권한: 배달 정산 페이지(입력·붙여넣기·월별 비교·샘플 구분), 매니저 이상 전용, 장부와 이중 합산 금지", () => {
  const page = src("../src/app/tablehub/delivery/page.tsx");
  for (const k of ["배달 정산", "주문 매출", "차감 합계", "통장에 꽂히는 돈", "실수수료율", "괴리율", "CSV 붙여넣기", "정산 입력", "예시로 계산해 보기", "플랫폼별 정산", "월별 비교", "차감 구성", "샘플", "매니저·대표 권한 전용 메뉴입니다"]) assert.ok(page.includes(k), k);
  for (const k of ["deliveryRecordId", "summarizeDeliverySettlements", "deliveryMonthlyComparison", "parseDeliveryPaste", "th.save", "th.can.staff"]) assert.ok(page.includes(k), k);
  // 샘플 기록은 수정·삭제 버튼을 숨긴다
  assert.ok(page.includes("{!r.sample && <button"));

  const nav = NAV.find((n) => n.href === "/tablehub/delivery");
  assert.ok(nav && nav.need === "staff" && nav.group === "WORKSPACE");
  assert.equal(NAV.find((n) => n.href === "/tablehub/compliance")?.need, "staff");

  // dlvsettle 은 summarize(손익·매출) 입력(tx)에 들어가지 않는다 — 장부 합계와 분리
  const types = src("../src/tablehub/lib/types.ts");
  assert.ok(types.includes("export interface DeliverySettlement") && types.includes("kind: \"dlvsettle\""));
  const finance = src("../src/tablehub/lib/finance.ts");
  assert.ok(!finance.includes("dlvsettle"));

  const actions = src("../src/tablehub/server/actions.ts");
  assert.ok(actions.includes("(kind === \"dlvsettle\" || kind === \"menucost\" || kind === \"compliance\") && !can.staff"));
  const notice = src("../src/tablehub/server/notice.ts");
  assert.ok(notice.includes("dlvsettle: \"배달 정산\"") && notice.includes("dlvsettle: \"/tablehub/delivery\""));

  const css = src("../src/app/tablehub/tablehub.css");
  for (const k of [".th-dlv-signal", ".th-dlv-mixbar", ".th-dlv-prow", ".th-dlv-mrow", ".th-dlv-preview", ".th-dlv-paste"]) assert.ok(css.includes(k), k);
});
