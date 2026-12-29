import { test } from "node:test";
import assert from "node:assert/strict";
import { findHeaderRow, headersOf, guessMapping, normalizeRows, markDuplicates, parseDateTime, parseAmount, parseTime, normalizeChannel, signatureOf, estimateFee, type Grid } from "../src/tablehub/lib/importer";
import { summarize, targetStatus, detectAlerts, periodRange, pnlRows } from "../src/tablehub/lib/finance";
import { menuCost, theoreticalUsage, applyPurchase, orderSuggestions, lossRate } from "../src/tablehub/lib/inventory";
import { calcPay, workedHours, judge, docAlerts, shiftHours } from "../src/tablehub/lib/payroll";
import { makeQrToken, verifyQrToken, distanceM } from "../src/tablehub/lib/geo";
import { parseReservationText, parseTxText, maskPhone } from "../src/tablehub/lib/textparse";
import { parseReviewText, reviewStats, noShowStats, customerHistory } from "../src/tablehub/lib/reviews";
import { itemsToGenerate, canComplete } from "../src/tablehub/lib/checklist";
import { defaultSettings } from "../src/tablehub/lib/stores";
import type { Tx, Ingredient, Recipe, Staff, Attendance, Reservation } from "../src/tablehub/lib/types";

const pos: Grid = [
  ["○○포스 매출 내역"], [],
  ["결제일시", "주문번호", "메뉴명", "수량", "결제금액", "결제수단"],
  ["2026-12-07 12:31", "A001", "한우 채끝", 2, "128,000", "신한카드"],
  ["2026-12-07 19:02", "A002", "하우스 와인", 1, 45000, "현금"],
  ["합계", "", "", 3, 173000, ""],
];

test("가져오기: 머리글 찾기·매핑·정규화·합계 행 제외", () => {
  const h = findHeaderRow(pos);
  assert.equal(h, 2);
  const map = guessMapping(headersOf(pos, h), "tx-sales");
  assert.equal(map.date, "결제일시"); assert.equal(map.amount, "결제금액"); assert.equal(map.orderNo, "주문번호"); assert.equal(map.menu, "메뉴명");
  const rows = normalizeRows(pos, h, { target: "tx-sales", storeId: "black", mapping: map });
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[0].date, rows[0].time, rows[0].amount, rows[0].qty], ["2026-12-07", "12:31", 128000, 2]);
  assert.ok(rows.every((r) => r.ok));
});

test("가져오기: 같은 파일을 두 번 올리면 전부 중복", () => {
  const h = findHeaderRow(pos);
  const o = { target: "tx-sales" as const, storeId: "black" as const, mapping: guessMapping(headersOf(pos, h), "tx-sales") };
  const first = normalizeRows(pos, h, o);
  const second = markDuplicates(normalizeRows(pos, h, o), new Set(first.map((r) => r.dedupKey)));
  assert.ok(second.every((r) => r.duplicate));
  // 번호 없는 같은 금액 결제 두 건은 서로 다른 행으로 남는다
  const g: Grid = [["일자", "금액"], ["2026-12-07", 9000], ["2026-12-07", 9000]];
  const r = normalizeRows(g, 0, { target: "tx-sales", storeId: "black", mapping: { date: "일자", amount: "금액" } });
  assert.notEqual(r[0].dedupKey, r[1].dedupKey);
});

test("가져오기: 배달앱 정산 파일", () => {
  const g: Grid = [["주문일시", "주문번호", "주문금액", "수수료", "정산예정금액", "정산예정일"], ["2026.12.07 18:20", "B1", "32,000", "-4,160", "27,840", "2026.12.10"]];
  const rows = normalizeRows(g, 0, { target: "tx-sales", storeId: "daewoon", mapping: guessMapping(headersOf(g, 0), "tx-sales"), defaultChannel: "배민" });
  assert.deepEqual([rows[0].channel, rows[0].amount, rows[0].fee, rows[0].settle, rows[0].settleDate], ["배민", 32000, 4160, 27840, "2026-12-10"]);
  assert.equal(estimateFee(32000, 13), 4160);
});

test("날짜·금액·시간·채널 읽기", () => {
  assert.deepEqual(parseDateTime("2026년 12월 7일 오후 7:05"), { date: "2026-12-07", time: "19:05" });
  assert.deepEqual(parseDateTime("20261207"), { date: "2026-12-07", time: "" });
  assert.equal(parseDateTime("12/7", 2026)?.date, "2026-12-07");
  assert.equal(parseDateTime(46363)?.date, "2026-12-07");
  assert.equal(parseDateTime("메모"), null);
  assert.equal(parseAmount("(1,200)"), -1200); assert.equal(parseAmount("₩15,000원"), 15000);
  assert.equal(parseTime("오전 12:10"), "00:10");
  assert.equal(normalizeChannel("배달의민족"), "배민"); assert.equal(normalizeChannel("", "포장"), "포장");
  assert.equal(signatureOf(["일 자", "금액"]), signatureOf(["일자", "금액 "]));
});

const tx = (p: Partial<Tx>): Tx => ({ id: Math.random().toString(36), kind: "tx", storeId: "black", date: "2026-12-07", type: "매출", category: "매장 매출", amount: 0, ...p });

test("손익: 채널·수수료·원가율·고정비 일할", () => {
  const txs = [tx({ amount: 700000, channel: "홀" }), tx({ amount: 300000, channel: "배민", fee: 39000 }), tx({ type: "매입", category: "식자재", amount: 350000 }), tx({ type: "지출", category: "소모품", amount: 20000 })];
  const s = summarize({ txs, fixed: [{ id: "f", kind: "fixed", storeId: "black", name: "임대료", monthly: 3100000, category: "임대료" }], from: "2026-12-07", to: "2026-12-07", storeIds: ["black"] });
  assert.equal(s.sales, 1000000); assert.equal(s.fee, 39000); assert.equal(s.food, 350000); assert.equal(s.fixed, 100000);
  assert.equal(s.costRate, 35); assert.equal(s.feeRate, 13);
  assert.equal(s.profit, 1000000 - 39000 - 350000 - 100000 - 20000);
  assert.equal(pnlRows(s).at(-1)!.amount, s.profit);
  assert.deepEqual(periodRange("주", "2026-12-08"), { from: "2026-12-07", to: "2026-12-13" });
});

test("목표 달성률·이상 징후", () => {
  const txs = [tx({ amount: 800000 }), tx({ date: "2026-12-06", amount: 1200000 })];
  const t = targetStatus(txs, "black", "2026-12-07", 1000000);
  assert.equal(t.rate, 80); assert.equal(t.monthActual, 2000000); assert.equal(t.monthTarget, 31000000);
  const hist = [7, 14, 21].map((n) => tx({ date: `2026-11-${30 - n + 7 > 30 ? "30" : String(30 - n + 7).padStart(2, "0")}`, amount: 1000000 }));
  const st = defaultSettings("black");
  const a = detectAlerts([...hist, tx({ date: "2026-11-30", amount: 1000000 }), tx({ date: "2026-11-23", amount: 1000000 }), tx({ amount: 500000 })], [st], "2026-12-07", { black: "더블랙" });
  assert.ok(a.some((x) => x.text.includes("낮음")));
  const none = detectAlerts([tx({ date: "2026-12-01", amount: 1 })], [st], "2026-12-07", { black: "더블랙" });
  assert.ok(none.some((x) => x.text.includes("입력되지 않았습니다")));
});

const ing = (p: Partial<Ingredient>): Ingredient => ({ id: "i1", kind: "ingredient", storeId: "black", name: "한우 채끝", category: "육류", unit: "kg", stock: 5, safety: 5, unitPrice: 80000, ...p });
const rec: Recipe = { id: "r1", kind: "recipe", storeId: "black", menu: "한우 채끝", price: 64000, lines: [{ ingredientId: "i1", qty: 0.2 }] };

test("원가: 메뉴 원가율·이론 사용량·입고·단가 인상·발주 제안", () => {
  assert.deepEqual(menuCost(rec, [ing({})]), { menu: "한우 채끝", price: 64000, cost: 16000, rate: 25, missing: 0 });
  const use = theoreticalUsage([{ id: "m", kind: "menusale", storeId: "black", date: "2026-12-07", menu: "한우 채끝", qty: 10, amount: 640000 }], [rec]);
  assert.equal(use.get("i1"), 2);
  const { next, changes } = applyPurchase([ing({})], { storeId: "black", vendor: "○○축산", items: [{ name: "한우채끝", qty: 3, unitPrice: 92000, amount: 276000 }] });
  assert.equal(next[0].stock, 8); assert.equal(next[0].unitPrice, 92000); assert.equal(changes[0].pct, 15);
  assert.equal(menuCost(rec, next).rate, 28.8);
  const sug = orderSuggestions([ing({ stock: 3, vendor: "○○축산" })], new Map([["i1", 14]]));
  assert.equal(sug["○○축산"][0].suggest, 11); // max(10, 14) − 3
  assert.equal(lossRate({ theoretical: 10, counted: 9 }), 10);
});

const staff: Staff = { id: "s1", kind: "staff", storeId: "black", name: "김직원", role: "홀", wageType: "시급", wage: 11000, active: true };
const att = (date: string, inH: number, outH: number): Attendance => ({ id: date, kind: "attendance", storeId: "black", staffId: "s1", staffName: "김직원", date, inAt: new Date(`${date}T${String(inH).padStart(2, "0")}:00:00+09:00`).toISOString(), outAt: new Date(`${date}T${String(outH).padStart(2, "0")}:00:00+09:00`).toISOString(), verify: "검증됨" });

test("급여 참고 계산: 휴게 차감·주휴수당·최저임금 경고", () => {
  assert.equal(workedHours(att("2026-12-07", 10, 19)), 8);
  const recs = ["2026-12-07", "2026-12-08", "2026-12-09"].map((d) => att(d, 10, 16)); // 5.5h × 3 = 16.5h
  const p = calcPay(staff, recs, "2026-12", { minWage: 10320, fivePlus: false });
  assert.equal(p.hours, 16.5); assert.equal(p.base, 181500);
  assert.equal(p.weeklyHoliday, Math.round((16.5 / 40) * 8 * 11000));
  assert.equal(p.overtime, 0); assert.equal(p.belowMinWage, false);
  assert.equal(calcPay({ ...staff, wage: 9000 }, recs, "2026-12", { minWage: 10320, fivePlus: false }).belowMinWage, true);
  assert.equal(calcPay(staff, [att("2026-12-07", 10, 14)], "2026-12", { minWage: 10320, fivePlus: false }).weeklyHoliday, 0);
  assert.equal(shiftHours({ start: "18:00", end: "02:00" }), 8);
  const sh = { id: "x", kind: "shift" as const, storeId: "black" as const, staffId: "s1", date: "2026-12-07", start: "09:00", end: "19:00" };
  assert.equal(judge(sh, att("2026-12-07", 10, 19), true), "지각");
  assert.equal(judge(sh, undefined, true), "결근");
  assert.equal(docAlerts([{ ...staff, healthCertExpiry: "2026-12-20" }], "2026-12-08")[0].daysLeft, 12);
});

test("출근 QR: 30초 창·다른 매장·만료 거부", () => {
  const now = 1_800_000_000_000;
  const t = makeQrToken("secret", "black", now);
  assert.equal(verifyQrToken("secret", "black", t, now + 20_000), true);
  assert.equal(verifyQrToken("secret", "black", t, now + 61_000), false);
  assert.equal(verifyQrToken("secret", "matignon", t, now), false);
  assert.equal(verifyQrToken("other", "black", t, now), false);
  assert.equal(verifyQrToken("secret", "black", "black.1.zz", now), false);
  const d = distanceM(37.5665, 126.978, 37.5675, 126.978);
  assert.ok(d > 100 && d < 120);
});

test("붙여넣기: 예약 알림 3건·카드 승인 문자", () => {
  const txt = `[캐치테이블] 예약 확정\n예약자: 김민수\n연락처: 010-1234-5678\n예약일시: 2026-12-10 18:30\n인원: 4명\n요청사항: 창가 자리\n\n[네이버 예약]\n예약자명 이영희님\n방문일시 2026년 12월 11일 오후 7시\n인원 2명\n\n[캐치테이블] 예약 확정\n예약자: 박준\n예약일시: 12월 12일 12:00\n인원: 6명`;
  const r = parseReservationText(txt, 2026);
  assert.equal(r.length, 3);
  assert.deepEqual([r[0].name, r[0].phone, r[0].date, r[0].time, r[0].party, r[0].channel, r[0].request], ["김민수", "01012345678", "2026-12-10", "18:30", 4, "캐치테이블", "창가 자리"]);
  assert.deepEqual([r[1].name, r[1].date, r[1].time, r[1].channel], ["이영희", "2026-12-11", "19:00", "네이버"]);
  assert.deepEqual([r[2].date, r[2].time, r[2].party], ["2026-12-12", "12:00", 6]);
  const t = parseTxText("[Web발신] 신한카드 승인 홍*동 15,000원 일시불 12/08 12:31 농협하나로마트", 2026);
  assert.deepEqual([t[0].amount, t[0].date, t[0].time, t[0].type, t[0].vendor], [15000, "2026-12-08", "12:31", "지출", "농협하나로마트"]);
  assert.equal(maskPhone("01012345678"), "010-****-5678");
});

test("리뷰·노쇼·고객 이력·체크리스트", () => {
  const rv = parseReviewText("★★★★★\n고기가 맛있고 직원분이 친절해요\n\n별점 2\n음식이 늦게 나오고 식었어요");
  assert.deepEqual(rv.map((x) => x.rating), [5, 2]);
  const stats = reviewStats(rv.map((x, i) => ({ id: String(i), kind: "review" as const, storeId: "black" as const, date: "2026-12-07", channel: "네이버", ...x })));
  assert.equal(stats.avg, 3.5); assert.equal(stats.low.length, 1); assert.ok(stats.neg.some(([w]) => w === "식었"));
  const rs = (status: Reservation["status"], phone = "01011112222"): Reservation => ({ id: Math.random().toString(36), kind: "reservation", storeId: "black", date: "2026-12-01", time: "18:00", name: "김", phone, party: 2, channel: "캐치테이블", status });
  const list = [rs("방문 완료"), rs("노쇼"), rs("방문 완료", "01099998888"), rs("확정")];
  assert.equal(noShowStats(list).rate, 33.3);
  assert.equal(customerHistory(list).get("01011112222")!.noshows, 1);
  const tpl = { id: "t1", kind: "checkTemplate" as const, storeId: "black" as const, title: "냉장고 온도 기록", days: [1], photoRequired: true, priority: true, phase: "오픈" as const };
  const gen = itemsToGenerate([tpl], [], "2026-12-07"); // 월요일
  assert.equal(gen.length, 1);
  assert.equal(itemsToGenerate([tpl], gen, "2026-12-07").length, 0);
  assert.equal(itemsToGenerate([tpl], [], "2026-12-08").length, 0);
  assert.equal(canComplete(gen[0]), false); assert.equal(canComplete({ ...gen[0], photo: "x.jpg" }), true);
});

// ── 계정·권한·위치 ─────────────────────────────────────────
import { canOf } from "../src/tablehub/lib/types";
import { coordsFromMapUrl, distanceM as distM } from "../src/tablehub/lib/distance";
import { checkPassword, hashPassword, makeSession, memberIdOf, readSession } from "../src/tablehub/server/authCore";

test("권한: 직원은 직원관리·설정 불가, 매니저는 직원관리까지, 대표는 설정·장부까지, 승인은 마스터만", () => {
  assert.deepEqual(canOf("staff"), { staff: false, settings: false, members: false, ledger: false });
  assert.deepEqual(canOf("manager"), { staff: true, settings: false, members: false, ledger: false });
  assert.deepEqual(canOf("owner"), { staff: true, settings: true, members: false, ledger: true });
  assert.deepEqual(canOf("master"), { staff: true, settings: true, members: true, ledger: true });
  assert.deepEqual(canOf("guest"), { staff: false, settings: false, members: false, ledger: false });
});

test("비밀번호: 해시는 원문을 담지 않고 맞는 비밀번호만 통과", () => {
  const h = hashPassword("correct-horse-1");
  assert.ok(!h.hash.includes("correct-horse-1"));
  assert.equal(checkPassword("correct-horse-1", h.salt, h.hash), true);
  assert.equal(checkPassword("correct-horse-2", h.salt, h.hash), false);
  assert.notEqual(hashPassword("correct-horse-1").hash, h.hash); // 솔트가 매번 다르다
});

test("세션: 서명이 맞고 만료 전일 때만 계정 id를 돌려준다", () => {
  const id = memberIdOf(" Staff@Example.com ");
  assert.equal(id, memberIdOf("staff@example.com"));
  const now = 1_800_000_000_000;
  const t = makeSession(id, now, "k1");
  assert.equal(readSession(t, now + 1000, "k1"), id);
  assert.equal(readSession(t, now + 31 * 86400000, "k1"), null); // 만료
  assert.equal(readSession(t, now, "k2"), null); // 다른 키
  const [, exp, sig] = t.split(".");
  assert.equal(readSession(`member-other.${exp}.${sig}`, now, "k1"), null); // 계정 바꿔치기
  assert.equal(readSession(undefined, now, "k1"), null);
});

test("구글맵 주소에서 좌표: 핀 좌표를 화면 중심보다 먼저 읽는다", () => {
  assert.deepEqual(coordsFromMapUrl("https://www.google.com/maps/place/x/@37.5000,127.0000,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d37.501234!4d127.039876"), { lat: 37.501234, lng: 127.039876 });
  assert.deepEqual(coordsFromMapUrl("https://www.google.com/maps/@37.4979,127.0276,17z"), { lat: 37.4979, lng: 127.0276 });
  assert.deepEqual(coordsFromMapUrl("https://maps.google.com/?q=37.5665,126.978"), { lat: 37.5665, lng: 126.978 });
  assert.equal(coordsFromMapUrl("https://maps.app.goo.gl/abc"), null);
  assert.ok(Math.abs(distM(37.5665, 126.978, 37.5665, 126.9791) - 97) < 5);
});

import { monthlySales, salesSplit } from "../src/tablehub/lib/finance";
import { buildCloseTxs, closeAmountsOf, closeId, closeKey, closeTotals } from "../src/tablehub/lib/close";

test("일 매출 마감: 칸별 금액이 합계와 장부 기록으로 바뀌고, 다시 저장하면 같은 id 로 덮어쓴다", () => {
  const a = { [closeKey("홀", "카드")]: 500000, [closeKey("홀", "현금")]: 120000, [closeKey("포장", "기타")]: 30000, [closeKey("배민", "배달앱정산")]: 200000 };
  assert.deepEqual(closeTotals(a), { hall: 650000, delivery: 200000, card: 500000, cash: 120000, etc: 30000, total: 850000 });
  const { save, removeIds } = buildCloseTxs("black", "2026-12-09", a, { 배민: 10 });
  assert.equal(save.length, 4);
  assert.equal(save.reduce((x, t) => x + t.amount, 0), 850000);
  const baemin = save.find((t) => t.channel === "배민")!;
  assert.deepEqual([baemin.fee, baemin.settle, baemin.feeEstimated, baemin.category, baemin.pay], [20000, 180000, true, "배달 매출", "배달앱정산"]);
  assert.equal(save.find((t) => t.pay === "현금")!.id, closeId("black", "2026-12-09", "홀", "현금"));
  assert.equal(removeIds.length, 6);
  assert.ok(removeIds.includes(closeId("black", "2026-12-09", "포장", "카드")));
  assert.deepEqual(closeAmountsOf(save, "black", "2026-12-09"), a);
  assert.deepEqual(closeAmountsOf(save, "daewoon", "2026-12-09"), {});
});

test("월별 매출 추이와 홀·배달·결제수단 구분", () => {
  const mk = (id: string, date: string, amount: number, channel: string, pay?: string, type = "매출") => ({ id, kind: "tx", storeId: "black", date, type, channel, pay, category: "매장 매출", amount }) as unknown as Tx;
  const txs = [mk("1", "2026-10-03", 100, "홀", "카드"), mk("2", "2026-11-10", 150, "홀", "현금"), mk("3", "2026-12-01", 120, "배민"), mk("4", "2026-12-02", 30, "포장", "신용카드"), mk("5", "2026-12-02", 40, "홀", "계좌"), mk("6", "2026-12-03", 70, "홀", "기타", "지출")];
  const m = monthlySales(txs, ["black"], "2026-12", 4);
  assert.deepEqual(m.map((x) => [x.month, x.sales, x.expense, x.diff]), [["2026-09", 0, 0, null], ["2026-10", 100, 0, null], ["2026-11", 150, 0, 50], ["2026-12", 190, 70, 26.7]]);
  assert.equal(monthlySales(txs, ["black"], "2027-01", 2)[0].month, "2026-12");
  const s = salesSplit(txs, ["black"], "2026-12-01", "2026-12-31");
  assert.deepEqual(s, { total: 190, hall: 70, delivery: 120, pay: { 카드: 30, 현금: 0, 배달앱: 120, 기타: 40 } });
  assert.equal(salesSplit(txs, ["daewoon"], "2026-12-01", "2026-12-31").total, 0);
});

import { normalizePosSales, posSalesOf, posTxId } from "../src/tablehub/lib/pos";

test("포스 수신: 판매를 매출 기록과 메뉴 줄로 바꾸고, 같은 영수증은 같은 id 가 된다", () => {
  const sales = posSalesOf({ sales: [
    { receiptNo: "R-1", date: "2026-12-09", time: "18:32", amount: "86,000", channel: "매장", pay: "카드", items: [{ menu: "스테이크", qty: 1, amount: 62000 }, { name: "와인", qty: 2, amount: 24000 }, { menu: "", qty: 1 }] },
    { receiptNo: "R-2", canceled: true },
    { receiptNo: "", date: "2026-12-09", amount: 1000 },
    { receiptNo: "R-4", date: "12/09", amount: 1000 },
    { receiptNo: "R-5", date: "2026-12-09", amount: 0 },
  ] });
  const n = normalizePosSales("black", sales);
  assert.equal(n.txs.length, 1);
  const t = n.txs[0];
  assert.equal(t.id, posTxId("black", "R-1"));
  assert.deepEqual([t.type, t.channel, t.amount, t.date, t.time, t.orderNo, t.pay], ["매출", "홀", 86000, "2026-12-09", "18:32", "R-1", "카드"]);
  assert.equal(n.menus.length, 2);
  assert.deepEqual(n.menus.map((m) => [m.menu, m.qty, m.amount]), [["스테이크", 1, 62000], ["와인", 2, 24000]]);
  assert.deepEqual(n.cancelIds, [posTxId("black", "R-2")]);
  assert.equal(n.errors.length, 3);
  assert.notEqual(posTxId("black", "R-1"), posTxId("daewoon", "R-1"));
  assert.equal(posSalesOf({ receiptNo: "A", date: "2026-12-09", amount: 1 }).length, 1);
  assert.equal(posSalesOf("x").length, 0);
});

import { buildCashCount, cashOff, missingCloses } from "../src/tablehub/lib/close";
import { storeCompare } from "../src/tablehub/lib/finance";
import { morningReport } from "../src/tablehub/lib/report";
test("마감 누락: 매출을 적지 않은 날만 잡고, 정기 휴무 요일과 첫 기록 이전은 뺀다", () => {
  const sale = (date: string, storeId = "black"): Tx => ({ id: `s-${storeId}-${date}`, kind: "tx", storeId: storeId as Tx["storeId"], date, type: "매출", category: "홀", amount: 100000 });
  // 11/2(월)부터 12/7(월)까지 매일 매출, 단 일요일은 항상 쉼. 12/3(목)·12/5(토)는 빠뜨림.
  const txs: Tx[] = [];
  for (let d = new Date("2026-11-02T00:00:00Z"); d <= new Date("2026-12-07T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    if (d.getUTCDay() === 0 || iso === "2026-12-03" || iso === "2026-12-05") continue;
    txs.push(sale(iso));
  }
  const m = missingCloses(txs, ["black", "daewoon"], "2026-12-08", 7);
  assert.deepEqual(m, [{ storeId: "black", dates: ["2026-12-03", "2026-12-05"] }]); // 일요일(12/6)과 기록 없는 매장은 제외
  assert.deepEqual(missingCloses([sale("2026-12-06")], ["black"], "2026-12-08", 7), [{ storeId: "black", dates: ["2026-12-07"] }]); // 첫 기록 이전 날짜는 누락이 아니다
  const text = morningReport({ txs, settings: [], reservations: [], yesterday: "2026-12-07", today: "2026-12-08" });
  assert.match(text, /매출 미입력/);
  assert.match(text, /12\/05/);
});

test("현금 시재: 준비금 + 현금 매출과 센 금액의 차액, 1만원 이상이면 확인 대상", () => {
  const a = { [closeKey("홀", "현금")]: 230000, [closeKey("포장", "현금")]: 20000, [closeKey("홀", "카드")]: 900000 };
  const c = buildCashCount("black", "2026-12-07", a, 100000, 338000, " 거스름돈 착오 ");
  assert.equal(c.id, "cash-black-2026-12-07");
  assert.equal(c.expected, 350000);
  assert.equal(c.diff, -12000);
  assert.equal(c.memo, "거스름돈 착오");
  assert.equal(cashOff(c), true);
  assert.equal(cashOff(buildCashCount("black", "2026-12-07", a, 100000, 345000)), false);
  assert.equal(buildCashCount("black", "2026-12-07", a, 100000, 350000).diff, 0);
});

test("매장 비교: 항목마다 가장 나쁜·좋은 매장을 표시하고, 매출 없는 매장은 비교에서 뺀다", () => {
  const S = (sales: number, costRate: number, laborRate: number, profitRate: number) => ({ sales, costRate, laborRate, profitRate, feeRate: 0, profit: Math.round(sales * profitRate / 100) }) as unknown as Parameters<typeof storeCompare>[0][number]["sum"];
  const r = storeCompare([{ storeId: "black", sum: S(5000, 30, 20, 25) }, { storeId: "daewoon", sum: S(3000, 42, 18, 10) }, { storeId: "saebyeok", sum: S(0, 0, 0, 0) }]);
  assert.deepEqual(r[0].best.sort(), ["costRate", "profitRate", "sales"]);
  assert.deepEqual(r[0].worst, ["laborRate"]);
  assert.deepEqual(r[1].worst.sort(), ["costRate", "profitRate", "sales"]);
  assert.deepEqual([r[2].worst, r[2].best], [[], []]);
  assert.deepEqual(storeCompare([{ storeId: "black", sum: S(5000, 30, 20, 25) }])[0].worst, []); // 한 곳뿐이면 표시하지 않는다
});
test("매장 비교: 인건비 기록이 없는(0%) 매장과는 인건비율을 비교하지 않는다", () => {
  const S = (sales: number, laborRate: number) => ({ sales, costRate: 30, laborRate, profitRate: 20, feeRate: 0, profit: 1 }) as unknown as Parameters<typeof storeCompare>[0][number]["sum"];
  const r = storeCompare([{ storeId: "black", sum: S(5000, 4.3) }, { storeId: "daewoon", sum: S(3000, 0) }]);
  assert.equal(r[0].worst.includes("laborRate"), false);
});

import { cashSummary, hourlySales, monthlyReportText, targetPace, weekdaySales } from "../src/tablehub/lib/insight";
test("매출 분석: 요일 평균은 기록 있는 날만, 시간대는 시각이 있는 매출만", () => {
  const s = (date: string, amount: number, time?: string): Tx => ({ id: `${date}-${time ?? "x"}-${amount}`, kind: "tx", storeId: "black", date, time, type: "매출", category: "홀", amount });
  const txs = [s("2026-11-30", 100, "12:10"), s("2026-11-30", 300, "19:40"), s("2026-12-07", 200), s("2026-12-05", 900, "19:05")]; // 11/30·12/7 월, 12/5 토
  const d = weekdaySales(txs, ["black"], "2026-11-01", "2026-12-08");
  assert.deepEqual([d[0].dow, d[0].days, d[0].avg], ["월", 2, 300]);
  assert.deepEqual([d[5].dow, d[5].avg, d[6].days], ["토", 900, 0]);
  const h = hourlySales(txs, ["black"], "2026-11-01", "2026-12-08");
  assert.deepEqual(h.hours.map((x) => x.hour), [12, 13, 14, 15, 16, 17, 18, 19]);
  assert.equal(h.hours[7].total, 1200);
  assert.equal(h.coverage, 86.7); // 1300 / 1500
  assert.deepEqual(hourlySales([s("2026-12-07", 200)], ["black"], "2026-12-01", "2026-12-08").hours, []);
});

test("목표 진행: 어제까지 일평균으로 월말을 예상하고, 남은 날 하루 필요 매출을 낸다", () => {
  const txs: Tx[] = [];
  for (let d = 1; d <= 9; d++) txs.push({ id: `p${d}`, kind: "tx", storeId: "black", date: `2026-12-0${d}`, type: "매출", category: "홀", amount: 800000 });
  const p = targetPace(txs, "black", "2026-12-10", 1000000); // 12월 31일, 9일간 720만
  assert.equal(p.monthTarget, 31000000);
  assert.equal(p.forecast, 24800000);
  assert.equal(p.behind, true);
  assert.equal(p.left, 22);
  assert.equal(p.needPerDay, Math.ceil((31000000 - 7200000) / 22));
  assert.equal(targetPace(txs, "black", "2026-12-01", 1000000).forecast, null); // 1일에는 예상하지 않는다
  assert.equal(targetPace(txs, "black", "2026-12-10", 800000).behind, false);
});

test("현금 시재 집계와 월 마감 문자", () => {
  const a = { [closeKey("홀", "현금")]: 100000 };
  const cs = [buildCashCount("black", "2026-12-01", a, 0, 85000), buildCashCount("black", "2026-12-02", a, 0, 103000), buildCashCount("daewoon", "2026-12-01", a, 0, 100000)];
  const r = cashSummary(cs, (c) => c.storeId);
  assert.deepEqual(r[0], { key: "black", count: 2, off: 1, short: 15000, over: 3000, net: -12000 });
  const txs: Tx[] = [
    { id: "a", kind: "tx", storeId: "black", date: "2026-10-10", type: "매출", category: "홀", amount: 1000000 },
    { id: "b", kind: "tx", storeId: "black", date: "2026-11-10", type: "매출", category: "홀", amount: 1200000 },
    { id: "c", kind: "tx", storeId: "black", date: "2026-11-11", type: "매입", category: "식자재", amount: 360000 },
  ];
  const text = monthlyReportText({ txs, month: "2026-11", link: "https://x/report" });
  assert.match(text, /11월 마감/);
  assert.match(text, /총매출 120만원 \(전월 대비 \+20%\)/);
  assert.match(text, /더블랙 120만원 · 원가율 30%/);
  assert.match(text, /보고서 https:\/\/x\/report/);
});

import { copyWeek, dayStats, monthGrid, staffingSuggestion } from "../src/tablehub/lib/schedule";
import { daySplit, weeklyReportText } from "../src/tablehub/lib/insight";
import { mergeSettings } from "../src/tablehub/lib/stores";
import type { Shift } from "../src/tablehub/lib/types";
test("근무 스케줄: 월 달력, 하루 집계, 권장 인원, 지난주 복사", () => {
  const g = monthGrid("2026-12"); // 12/1 화요일
  assert.equal(g.length, 5);
  assert.deepEqual([g[0][0], g[0][1], g[4][6]], ["2026-11-30", "2026-12-01", "2027-01-03"]);
  const sh = (id: string, staffId: string, date: string, start = "10:00", end = "18:00"): Shift => ({ id, kind: "shift", storeId: "black", staffId, date, start, end });
  const shifts = [sh("a", "s1", "2026-11-30"), sh("b", "s2", "2026-11-30", "17:00", "23:00"), sh("c", "s1", "2026-12-01"), sh("d", "s1", "2026-12-07", "09:00", "15:00")];
  assert.deepEqual(dayStats(shifts, "2026-11-30"), { count: 2, hours: 14 });
  // 총 14명을 매출 비중대로: 일요일은 매출 0 → 0명, 나머지는 최소 1명.
  const sg = staffingSuggestion([100, 100, 100, 100, 200, 300, 0], [2, 2, 2, 2, 2, 2, 2])!;
  assert.equal(sg.reduce((a, b) => a + b, 0), 14);
  assert.equal(sg[6], 0);
  assert.deepEqual(sg, [2, 2, 2, 2, 3, 3, 0]);
  assert.equal(staffingSuggestion([0, 0, 0, 0, 0, 0, 0], [1, 1, 1, 1, 1, 1, 1]), null);
  assert.equal(staffingSuggestion([1, 1, 1, 1, 1, 1, 1], [0, 0, 0, 0, 0, 0, 0]), null);
  let n = 0;
  const cp = copyWeek(shifts, "2026-11-30", "2026-12-07", () => `n${++n}`);
  assert.deepEqual(cp.map((x) => [x.staffId, x.date]), [["s2", "2026-12-07"], ["s1", "2026-12-08"]]); // s1 의 12/7 은 이미 있어 건너뜀
});

test("홀·배달 목표: 대운목장 기본 목표(월 1억 원), 저장한 값이 있으면 그 값이 우선", () => {
  const d = mergeSettings("daewoon");
  // 2026-12-25 대표 확정: 대운목장 월 매출 목표 1억 원 — 일 목표는 월 목표 ÷ 그 달 일수로 환산한다.
  assert.equal(d.monthlyTarget, 100000000);
  assert.deepEqual([d.targetHall, d.targetDelivery, d.dailyTarget], [undefined, undefined, 0]);
  assert.equal(mergeSettings("daewoon", { ...d, dailyTarget: 0, targetHall: undefined, targetDelivery: undefined, costCap: 40 }).monthlyTarget, 100000000); // 목표를 적은 적 없는 저장본
  assert.equal(mergeSettings("daewoon", { ...d, targetHall: 3000000, targetDelivery: 1000000, dailyTarget: 4000000, monthlyTarget: undefined }).dailyTarget, 4000000);
  assert.equal(mergeSettings("daewoon", { ...d, monthlyTarget: 120000000 }).monthlyTarget, 120000000);
  assert.equal(mergeSettings("black").dailyTarget, 0);
  const txs: Tx[] = [
    { id: "h", kind: "tx", storeId: "daewoon", date: "2026-12-08", type: "매출", channel: "홀", category: "홀", amount: 1000000 },
    { id: "b", kind: "tx", storeId: "daewoon", date: "2026-12-08", type: "매출", channel: "배민", category: "배달", amount: 700000 },
  ];
  assert.deepEqual(daySplit(txs, "daewoon", "2026-12-08"), { hall: 1000000, delivery: 700000 });
});

test("주간 요약: 직전 월~일 매출과 전주 대비, 미입력일", () => {
  const s = (date: string, amount: number): Tx => ({ id: date, kind: "tx", storeId: "black", date, type: "매출", category: "홀", amount });
  const txs = [s("2026-11-24", 1000000), s("2026-11-30", 600000), s("2026-12-01", 600000), s("2026-12-03", 300000)];
  const text = weeklyReportText({ txs, counts: [], today: "2026-12-07" });
  assert.match(text, /주간 요약 11\/30~12\/6/);
  assert.match(text, /총매출 150만원 \(전주 대비 \+50%\)/);
  assert.match(text, /더블랙: 12\/2, 12\/4, 12\/5, 12\/6/);
});
