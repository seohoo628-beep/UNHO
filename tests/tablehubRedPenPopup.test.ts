// 「빨간펜 진단서」 조건부 1회 자동 팝업 — 첫 진입·새 달·새 이상 징후 판단, 다시 보지 않기, 매장별 저장, SSR 안전성 (2026-12-26).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  browserRedpenStorage, buildRedpenForStore, countNewRedpenAlerts, markRedpenPopupSeen, muteRedpenPopupForMonth,
  parseRedpenPopupSignature, readRedpenPopupRecord, REDPEN_LEAK_BUCKET_WON, REDPEN_POPUP_KEY_PREFIX, redpenPopupReasonText,
  redpenPopupSignature, redpenPopupStorageKey, shouldShowRedpenPopup, writeRedpenPopupRecord,
  type RedpenPopupRecord, type RedpenStorageLike,
} from "../src/tablehub/lib/redpenPopup";
import { diagnoseRedpen, prevMonthOf, type RedpenItem, type RedpenKey } from "../src/tablehub/lib/redpen";
import type { Staff, Tx } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

class MemStorage implements RedpenStorageLike {
  map = new Map<string, string>();
  getItem(k: string) { return this.map.has(k) ? (this.map.get(k) as string) : null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
}

const ALL_KEYS: RedpenKey[] = ["labor", "food", "marketing", "rent", "profit"];
/** 화면의 진단서와 같은 모양의 항목으로 시그니처만 만든다(레벨·누수 금액 구간 확인용). */
function signatureOf(reds: RedpenKey[], totalLeak: number): string {
  const items = ALL_KEYS.map((k) => ({
    key: k, label: k, amount: 0, ratioPct: 0, benchmarkPct: 0, gapPct: 0,
    level: reds.includes(k) ? "red" : "ok", leak: reds.includes(k) ? 1 : 0, action: "", basis: "", sentence: "",
  }) as RedpenItem);
  return redpenPopupSignature({ items, totalLeak });
}

const NOW = "2026-12-26T10:00:00.000Z";

test("시그니처: 빨간펜 항목 ID(정렬) + 월 누수 추정 10만원 구간", () => {
  assert.equal(REDPEN_LEAK_BUCKET_WON, 100_000);
  assert.equal(signatureOf(["labor", "food"], 1_250_000), "red=food+labor;leak=12");
  assert.equal(signatureOf(["labor"], 99_999), "red=labor;leak=0");
  assert.equal(signatureOf(["labor"], 100_000), "red=labor;leak=1");
  assert.equal(signatureOf([], 0), "red=none;leak=0");
  assert.equal(signatureOf(["rent", "profit"], -5), "red=profit+rent;leak=0");
  assert.deepEqual(parseRedpenPopupSignature("red=food+labor;leak=12"), { reds: ["food", "labor"], leakBucket: 12 });
  assert.deepEqual(parseRedpenPopupSignature("red=none;leak=0"), { reds: [], leakBucket: 0 });
  assert.equal(parseRedpenPopupSignature("깨진 값"), null);
  assert.equal(parseRedpenPopupSignature(""), null);
});

test("첫 진입: 저장된 기록이 전혀 없으면 한 번 띄운다", () => {
  const sig = signatureOf(["labor"], 300_000);
  assert.deepEqual(shouldShowRedpenPopup({ record: null, month: "2026-11", signature: sig }), { show: true, reason: "first" });
  assert.equal(redpenPopupReasonText("first").includes("첫 진단서"), true);
});

test("같은 달 · 같은 시그니처: 닫은 뒤에는 다시 띄우지 않는다", () => {
  const storage = new MemStorage();
  const sig = signatureOf(["labor", "rent"], 500_000);
  const rec = markRedpenPopupSeen(null, { month: "2026-11", signature: sig, now: NOW });
  writeRedpenPopupRecord(storage, "daewoon", rec);
  const back = readRedpenPopupRecord(storage, "daewoon");
  assert.deepEqual(back, { lastMonth: "2026-11", lastSignature: sig, seenAt: NOW });
  assert.deepEqual(shouldShowRedpenPopup({ record: back, month: "2026-11", signature: sig }), { show: false, reason: null });
});

test("같은 달 · 누수 구간만 바뀌고 새 빨간펜 항목이 없으면 띄우지 않는다(신규 경보 0)", () => {
  const prev = signatureOf(["labor"], 500_000);
  const cur = signatureOf(["labor"], 900_000);
  assert.notEqual(prev, cur);
  assert.equal(countNewRedpenAlerts(prev, cur), 0);
  const record: RedpenPopupRecord = { lastMonth: "2026-11", lastSignature: prev };
  assert.deepEqual(shouldShowRedpenPopup({ record, month: "2026-11", signature: cur }), { show: false, reason: null });
});

test("새 달: 마지막으로 본 달과 지금 진단 대상 월이 다르면 한 번 띄운다", () => {
  const sig = signatureOf(["labor"], 500_000);
  const record: RedpenPopupRecord = { lastMonth: "2026-10", lastSignature: sig };
  assert.deepEqual(shouldShowRedpenPopup({ record, month: "2026-11", signature: sig }), { show: true, reason: "new-month" });
  // 월말(12월)에 보던 달이 1월이 되어 진단 대상 월이 12월로 넘어가는 경우
  assert.equal(prevMonthOf("2027-01-01"), "2026-12");
  assert.equal(shouldShowRedpenPopup({ record, month: "2026-12", signature: sig }).show, true);
});

test("새 이상 징후: 시그니처가 달라지고 새 빨간펜 항목이 1개 이상 생기면 띄운다", () => {
  const prev = signatureOf(["labor"], 500_000);
  const cur = signatureOf(["labor", "food"], 500_000);
  assert.equal(countNewRedpenAlerts(prev, cur), 1);
  const record: RedpenPopupRecord = { lastMonth: "2026-11", lastSignature: prev };
  assert.deepEqual(shouldShowRedpenPopup({ record, month: "2026-11", signature: cur }), { show: true, reason: "new-alert" });
  assert.equal(redpenPopupReasonText("new-alert", 1), "지난번 진단 이후 새 빨간펜 항목 1개가 생겼습니다.");
  // 적자(profit)가 새로 빨간펜이 되어도 새 경보로 본다
  assert.equal(countNewRedpenAlerts(prev, signatureOf(["labor", "profit"], 500_000)), 1);
  // 여러 개 새로 생기면 개수를 센다
  assert.equal(countNewRedpenAlerts(prev, signatureOf(["labor", "food", "marketing", "rent"], 500_000)), 3);
  // 이전 시그니처가 없거나 깨졌으면 현재 빨간펜 전부를 신규로 센다
  assert.equal(countNewRedpenAlerts(null, cur), 2);
  assert.equal(countNewRedpenAlerts("bad", cur), 2);
});

test("닫기(일반): 현재 달·시그니처를 저장하고, 같은 달 새 경보가 생기면 다시 띄운다", () => {
  const storage = new MemStorage();
  const first = signatureOf(["labor"], 500_000);
  writeRedpenPopupRecord(storage, "daewoon", markRedpenPopupSeen(null, { month: "2026-11", signature: first, now: NOW }));
  const saved = readRedpenPopupRecord(storage, "daewoon");
  assert.equal(saved?.lastMonth, "2026-11");
  assert.equal(saved?.mutedMonth, undefined);
  // 같은 조건 → 안 뜬다
  assert.equal(shouldShowRedpenPopup({ record: saved, month: "2026-11", signature: first }).show, false);
  // 새 빨간펜 항목이 생김 → 한 번 더 뜬다
  const next = signatureOf(["labor", "marketing"], 600_000);
  assert.deepEqual(shouldShowRedpenPopup({ record: saved, month: "2026-11", signature: next }), { show: true, reason: "new-alert" });
  // 그것도 닫으면 다시 안 뜬다
  const saved2 = markRedpenPopupSeen(saved, { month: "2026-11", signature: next, now: NOW });
  assert.equal(shouldShowRedpenPopup({ record: saved2, month: "2026-11", signature: next }).show, false);
});

test("이번 달 다시 보지 않기: 같은 달에는 새 이상 징후가 생겨도 다시 띄우지 않고, 다음 달에는 다시 띄운다", () => {
  const storage = new MemStorage();
  const sig = signatureOf(["labor"], 500_000);
  const muted = muteRedpenPopupForMonth(null, { month: "2026-11", signature: sig, now: NOW });
  writeRedpenPopupRecord(storage, "daewoon", muted);
  const rec = readRedpenPopupRecord(storage, "daewoon");
  assert.equal(rec?.mutedMonth, "2026-11");
  assert.equal(rec?.lastMonth, "2026-11");
  // 같은 달: 같은 시그니처든 새 경보든 안 뜬다
  assert.deepEqual(shouldShowRedpenPopup({ record: rec, month: "2026-11", signature: sig }), { show: false, reason: null });
  const worse = signatureOf(["labor", "food", "marketing"], 2_000_000);
  assert.deepEqual(shouldShowRedpenPopup({ record: rec, month: "2026-11", signature: worse }), { show: false, reason: null });
  // 다음 달(새 진단 대상 월)에는 다시 뜬다
  assert.deepEqual(shouldShowRedpenPopup({ record: rec, month: "2026-12", signature: sig }), { show: true, reason: "new-month" });
  // 일반 닫기를 해도 같은 달의 다시 보지 않기는 유지된다
  assert.equal(markRedpenPopupSeen(rec, { month: "2026-11", signature: worse, now: NOW }).mutedMonth, "2026-11");
  assert.equal(markRedpenPopupSeen(rec, { month: "2026-12", signature: worse, now: NOW }).mutedMonth, undefined);
});

test("매장별 독립 저장: 대운목장에서 닫아도 더블랙은 첫 진입으로 뜨고, 키도 매장별로 다르다", () => {
  const storage = new MemStorage();
  const sig = signatureOf(["labor"], 100_000);
  assert.equal(redpenPopupStorageKey("daewoon"), `${REDPEN_POPUP_KEY_PREFIX}daewoon`);
  assert.notEqual(redpenPopupStorageKey("daewoon"), redpenPopupStorageKey("black"));
  writeRedpenPopupRecord(storage, "daewoon", muteRedpenPopupForMonth(null, { month: "2026-11", signature: sig, now: NOW }));
  assert.equal(readRedpenPopupRecord(storage, "daewoon")?.mutedMonth, "2026-11");
  assert.equal(readRedpenPopupRecord(storage, "black"), null);
  assert.deepEqual(shouldShowRedpenPopup({ record: readRedpenPopupRecord(storage, "black"), month: "2026-11", signature: sig }), { show: true, reason: "first" });
  assert.ok(storage.map.has("th-redpen-popup:daewoon"));
  assert.ok(!storage.map.has("th-redpen-popup:black"));
});

test("SSR 안전성: window 가 없는 서버에서 저장소는 null, 읽기·쓰기는 던지지 않는다", () => {
  assert.equal(typeof window, "undefined");
  assert.equal(browserRedpenStorage(), null);
  assert.equal(readRedpenPopupRecord(browserRedpenStorage(), "daewoon"), null);
  assert.equal(writeRedpenPopupRecord(browserRedpenStorage(), "daewoon", { lastMonth: "2026-11", lastSignature: signatureOf([], 0) }), false);
  assert.equal(readRedpenPopupRecord(undefined, "daewoon"), null);
  assert.equal(writeRedpenPopupRecord(null, "daewoon", { lastMonth: "2026-11", lastSignature: signatureOf([], 0) }), false);
  assert.deepEqual(shouldShowRedpenPopup({ record: readRedpenPopupRecord(undefined, "daewoon"), month: "2026-11", signature: signatureOf([], 0) }), { show: true, reason: "first" });
  // 저장소가 막힌 브라우저(시크릿 모드·용량 초과)에서도 예외를 던지지 않는다
  const blocked: RedpenStorageLike = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("quota"); } };
  assert.equal(readRedpenPopupRecord(blocked, "daewoon"), null);
  assert.equal(writeRedpenPopupRecord(blocked, "daewoon", { lastMonth: "2026-11", lastSignature: signatureOf([], 0) }), false);
});

test("깨진 저장 값(JSON 아님·잘못된 월·잘못된 시그니처)은 기록 없음(첫 진입)으로 본다", () => {
  const storage = new MemStorage();
  const key = redpenPopupStorageKey("daewoon");
  for (const bad of ["{", "null", "[]", JSON.stringify({ lastMonth: "2026-11", lastSignature: "깨짐" }), JSON.stringify({ lastMonth: "11월", lastSignature: "red=none;leak=0" }), JSON.stringify({ lastSignature: "red=none;leak=0" })]) {
    storage.setItem(key, bad);
    assert.equal(readRedpenPopupRecord(storage, "daewoon"), null, bad);
  }
});

test("진단서 숫자는 기존 계산 그대로: buildRedpenForStore 가 장부에서 같은 진단서를 만든다", () => {
  const month = "2026-11";
  const tx = (p: Partial<Tx>): Tx => ({ id: `rp-${Math.random()}`, kind: "tx", storeId: "daewoon", date: "2026-11-10", type: "지출", category: "기타", amount: 0, ...p });
  const txs: Tx[] = [
    tx({ id: "s1", type: "매출", channel: "홀", category: "매장 매출", amount: 10_000_000 }),
    tx({ id: "f1", type: "매입", category: "식자재", amount: 3_400_000 }),
    tx({ id: "m1", type: "지출", category: "광고", amount: 800_000 }),
    tx({ id: "r1", type: "지출", category: "임대료", amount: 1_100_000 }),
  ];
  const staff: Staff[] = [];
  const d = buildRedpenForStore({ storeId: "daewoon", storeName: "대운목장", month, txs, fixed: [], staff, attendance: [], shifts: [], posMonths: [] });
  assert.equal(d.hasData, true);
  assert.equal(d.sales, 10_000_000);
  const by = Object.fromEntries(d.items.map((i) => [i.key, i]));
  assert.equal(by.marketing.level, "red");
  assert.equal(by.marketing.leak, 100_000); // 800,000 − 10,000,000×7%
  assert.equal(by.rent.level, "red");
  assert.equal(by.rent.leak, 100_000); // 1,100,000 − 10,000,000×10%
  assert.equal(by.food.level, "ok");
  assert.equal(by.labor.level, "ok");
  const same = diagnoseRedpen({ storeName: "대운목장", month, amounts: { sales: 10_000_000, labor: 0, food: 3_400_000, marketing: 800_000, rent: 1_100_000, profit: d.profit } });
  assert.equal(d.totalLeak, same.totalLeak);
  assert.equal(redpenPopupSignature(d), "red=marketing+rent;leak=2");
});

test("화면 소스: 홈에 조건부 자동 팝업이 붙고, 기존 「빨간펜 진단서」 버튼은 그대로 남아 있다", () => {
  const home = src("../src/app/tablehub/page.tsx");
  assert.ok(home.includes('import { RedpenAutoPopup } from "@th/components/RedpenAutoPopup"'));
  assert.ok(home.includes("<RedpenAutoPopup />"));
  assert.ok(home.includes("<RedpenDiagnosticTrigger />"));
  const modal = src("../src/tablehub/components/RedpenDiagnostic.tsx");
  for (const k of ["이번 달 다시 보지 않기", "확인", "auto && autoNote", "onClose(\"mute\")", "onClose(\"close\")", "useRedpenDialog", "Escape", "body.style.position = \"fixed\""]) assert.ok(modal.includes(k), k);
  assert.ok(modal.includes("buildRedpenForStore("));
  const popup = src("../src/tablehub/components/RedpenAutoPopup.tsx");
  assert.ok(popup.startsWith('"use client";'));
  assert.ok(popup.includes("useEffect("));
  assert.ok(popup.indexOf("useEffect(") < popup.indexOf("browserRedpenStorage(")); // 저장소는 effect 안에서만 읽는다(SSR 하이드레이션 차이 방지)
  assert.ok(!popup.includes("localStorage.") && !popup.includes("window.localStorage")); // 직접 접근하지 않고 browserRedpenStorage 헬퍼만 쓴다
  assert.ok(!popup.includes("supabase") && !popup.includes("fetch(")); // 서버·DB 호출 없음(DB 마이그레이션 없음)
  const lib = src("../src/tablehub/lib/redpenPopup.ts");
  assert.equal(lib.split("return window.localStorage").length - 1, 1); // window.localStorage 접근은 browserRedpenStorage 한 곳뿐
  assert.ok(lib.includes("typeof window === \"undefined\""));
  const css = src("../src/app/tablehub/tablehub.css");
  for (const k of [".th-rp-popwhy", ".th-rp-popfoot"]) assert.ok(css.includes(k), k);
});
