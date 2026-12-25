// 테이블허브 아침 리포트 문자 매장별 분리(2026-12-25):
// 번호가 등록된 매장만 담는다. 4매장 등록 번호는 전체, 1매장 등록 번호는 그 매장만.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STORES, STORE_IDS } from "../src/tablehub/lib/stores";
import { morningReport, morningReportBatches, morningReportRecipients, normalizeReportPhone, reportPhoneList } from "../src/tablehub/lib/report";
import type { Reservation, StoreId, StoreSettings, Tx } from "../src/tablehub/lib/types";

const TODAY = "2026-12-25";
const YESTERDAY = "2026-12-24";
const NAMES = STORES.map((s) => s.name); // 더블랙 · 대운목장&구도로통닭 · 새벽국밥 · 마티뇽서울
const SALES: Record<StoreId, number> = { black: 11_000_000, daewoon: 22_000_000, saebyeok: 33_000_000, matignon: 55_000_000 };
const MAN: Record<StoreId, string> = { black: "1,100만", daewoon: "2,200만", saebyeok: "3,300만", matignon: "5,500만" };
const NAME: Record<StoreId, string> = Object.fromEntries(STORES.map((s) => [s.id, s.name])) as Record<StoreId, string>;

const settingsOf = (storeId: StoreId, reportPhones?: string): StoreSettings => ({
  id: `settings-${storeId}`, kind: "settings", storeId, dailyTarget: 0, targetHall: 0, targetDelivery: 0,
  feeRates: {}, radiusM: 100, qrRequired: false, minWage: 10320, fivePlus: false, costCap: 38, dropAlert: 20,
  ...(reportPhones !== undefined ? { reportPhones } : {}),
});
const sale = (storeId: StoreId, date: string, amount = SALES[storeId]): Tx => ({ id: `tx-${storeId}-${date}`, kind: "tx", storeId, date, type: "매출", category: "홀", amount });
const resv = (storeId: StoreId, party: number, status: Reservation["status"] = "확정"): Reservation => ({ id: `r-${storeId}-${party}-${status}`, kind: "reservation", storeId, date: TODAY, time: "19:00", name: "테스트", party, channel: "네이버", status });

/** 11/1부터 어제까지 매일 매출. skip에 든 날(매장별)만 비운다. */
function history(skip: Partial<Record<StoreId, string[]>> = {}): Tx[] {
  const out: Tx[] = [];
  for (const id of STORE_IDS) {
    for (let d = new Date("2026-11-01T00:00:00Z"); d <= new Date(`${YESTERDAY}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
      const iso = d.toISOString().slice(0, 10);
      if (iso !== YESTERDAY && (skip[id] ?? []).includes(iso)) continue;
      out.push(sale(id, iso));
    }
  }
  return out;
}
const RESV: Reservation[] = [resv("daewoon", 2), resv("black", 5), resv("saebyeok", 3), resv("matignon", 4), resv("daewoon", 9, "취소")];

test("번호 정규화: 하이픈·공백·국가번호(+82, 0082)가 달라도 같은 번호 하나", () => {
  assert.equal(normalizeReportPhone("010-1234-5678"), "01012345678");
  assert.equal(normalizeReportPhone("+82 10-1234-5678"), "01012345678");
  assert.equal(normalizeReportPhone("82 10 1234 5678"), "01012345678");
  assert.equal(normalizeReportPhone("0082-10-1234-5678"), "01012345678");
  assert.equal(normalizeReportPhone(" 010 1234 5678 "), "01012345678");
  assert.deepEqual(reportPhoneList("010-1111-2222, 82 10 1111 2222; 01011112222"), ["01011112222"]);
  assert.deepEqual(reportPhoneList("010-1111-2222, 010-2222-3333"), ["01011112222", "01022223333"]);
  assert.deepEqual(reportPhoneList(""), []);
  assert.deepEqual(reportPhoneList(undefined), []);
  assert.deepEqual(reportPhoneList("12, abc"), []); // 너무 짧은 값은 버린다
});

test("① 4매장 모두에 등록된 번호는 4매장 전체 리포트를 한 통 받는다", () => {
  const settings = STORE_IDS.map((id) => settingsOf(id, "010-1111-2222"));
  const recipients = morningReportRecipients(settings);
  assert.deepEqual(recipients, [{ phone: "01011112222", stores: STORE_IDS }]);
  const batches = morningReportBatches({ txs: history(), settings, reservations: RESV, yesterday: YESTERDAY, today: TODAY });
  assert.equal(batches.length, 1);
  assert.deepEqual(batches[0].phones, ["01011112222"]);
  const text = batches[0].text;
  for (const n of NAMES) assert.ok(text.includes(n), `전체 리포트에 ${n} 가 있어야 합니다`);
  for (const id of STORE_IDS) assert.ok(text.includes(MAN[id]), `전체 리포트에 ${NAME[id]} 매출 ${MAN[id]} 이 있어야 합니다`);
  assert.ok(text.includes("합계 12,100만원"));
  assert.ok(text.includes("오늘 예약 4건 · 14명")); // 취소 1건(9명) 제외
  // 스코프 없는 기존 호출도 4매장 전체로 같다.
  assert.equal(morningReport({ txs: history(), settings, reservations: RESV, yesterday: YESTERDAY, today: TODAY }), text);
});

test("② 1매장만 등록된 번호는 그 매장만. 다른 매장 이름·숫자는 0건이다", () => {
  const settings = STORE_IDS.map((id) => settingsOf(id, id === "daewoon" ? "010-1111-2222, 010-2222-3333" : "010-1111-2222"));
  const recipients = morningReportRecipients(settings);
  assert.equal(recipients.length, 2);
  assert.deepEqual(recipients.find((r) => r.phone === "01022223333"), { phone: "01022223333", stores: ["daewoon"] });
  assert.deepEqual(recipients.find((r) => r.phone === "01011112222"), { phone: "01011112222", stores: STORE_IDS });
  const batches = morningReportBatches({ txs: history(), settings, reservations: RESV, yesterday: YESTERDAY, today: TODAY });
  const mine = batches.find((b) => b.phones.includes("01022223333"))!;
  assert.deepEqual(mine.stores, ["daewoon"]);
  const text = mine.text;
  assert.ok(text.includes(NAME.daewoon));
  assert.ok(text.includes(MAN.daewoon));
  assert.ok(text.includes("오늘 예약 1건 · 2명")); // 대운목장 것만(취소 9명·타 매장 예약 제외)
  for (const other of STORE_IDS.filter((id) => id !== "daewoon")) {
    assert.equal(text.includes(NAME[other]), false, `1매장 리포트에 다른 매장 이름: ${NAME[other]}`);
    assert.equal(text.includes(MAN[other]), false, `1매장 리포트에 다른 매장 매출: ${MAN[other]}`);
  }
  assert.equal(text.includes("합계"), false); // 한 매장뿐이라 합계 줄 없음
  // 같은 매장 데이터가 4매장 번호 쪽에는 그대로 다 들어간다.
  const all = batches.find((b) => b.phones.includes("01011112222"))!;
  for (const id of STORE_IDS) assert.ok(all.text.includes(MAN[id]));
  assert.ok(all.text.includes("합계 12,100만원"));
});

test("②-2 1매장 리포트에는 다른 매장의 미입력·확인 필요가 섞이지 않는다", () => {
  // 더블랙만 12/22 매출 누락. 대운목장은 매일 입력.
  const txs = history({ black: ["2026-12-22"] });
  const settings = STORE_IDS.map((id) => settingsOf(id, id === "daewoon" ? "010-1111-2222, 010-2222-3333" : "010-1111-2222"));
  const batches = morningReportBatches({ txs, settings, reservations: RESV, yesterday: YESTERDAY, today: TODAY });
  const daewoon = batches.find((b) => b.stores.includes("daewoon") && b.stores.length === 1)!.text;
  assert.equal(daewoon.includes("미입력"), false);
  assert.equal(daewoon.includes(NAME.black), false);
  const all = batches.find((b) => b.stores.length === 4)!.text;
  assert.ok(all.includes("매출 미입력"));
  assert.ok(all.includes(NAME.black));
  assert.ok(all.includes("12/22"));
});

test("③ 2매장만 등록된 번호는 그 2매장만 담고 합계도 그 2매장 합이다", () => {
  const settings = STORE_IDS.map((id) => settingsOf(id, id === "black" || id === "saebyeok" ? "010-3333-4444" : "010-1111-2222"));
  const batches = morningReportBatches({ txs: history(), settings, reservations: RESV, yesterday: YESTERDAY, today: TODAY });
  const two = batches.find((b) => b.phones.includes("01033334444"))!;
  assert.deepEqual(two.stores, ["black", "saebyeok"]);
  const text = two.text;
  assert.ok(text.includes(NAME.black));
  assert.ok(text.includes(NAME.saebyeok));
  assert.ok(text.includes("합계 4,400만원")); // 1,100 + 3,300
  assert.ok(text.includes("오늘 예약 2건 · 8명")); // 5 + 3
  for (const other of ["daewoon", "matignon"] as StoreId[]) {
    assert.equal(text.includes(NAME[other]), false);
    assert.equal(text.includes(MAN[other]), false);
  }
});

test("④ 표기만 다른 같은 번호는 합치고, 중복 번호·매장은 한 번만 보낸다", () => {
  const settings = [
    settingsOf("black", "010-5555-6666, 01055556666"), // 같은 번호 두 번 적음
    settingsOf("matignon", "+82 10-5555-6666"), // 국가번호 표기
    settingsOf("daewoon", "010 7777 8888"),
    settingsOf("saebyeok", "010-5555-6666"), // three stores share it
  ];
  const recipients = morningReportRecipients(settings);
  assert.deepEqual(recipients, [
    { phone: "01055556666", stores: ["black", "saebyeok", "matignon"] }, // 매장 순서는 STORES 순서
    { phone: "01077778888", stores: ["daewoon"] },
  ]);
  const batches = morningReportBatches({ txs: history(), settings, reservations: RESV, yesterday: YESTERDAY, today: TODAY });
  assert.equal(batches.length, 2);
  const shared = batches.find((b) => b.phones.includes("01055556666"))!;
  assert.deepEqual(shared.phones, ["01055556666"]); // 중복 번호 제거
  assert.deepEqual(shared.stores, ["black", "saebyeok", "matignon"]);
  assert.ok(shared.text.includes("합계 9,900만원")); // 1,100 + 3,300 + 5,500
  assert.equal(shared.text.includes(NAME.daewoon), false);
  assert.equal(shared.text.includes(MAN.daewoon), false);
  const solo = batches.find((b) => b.phones.includes("01077778888"))!;
  assert.deepEqual(solo.stores, ["daewoon"]);
  assert.equal(solo.text.includes(NAME.black), false);
  // 같은 매장 묶음을 받는 서로 다른 번호는 한 통을 같이 받는다
  const same = [settingsOf("daewoon", "010-1111-1111"), settingsOf("daewoon", "010-2222-2222")];
  const b2 = morningReportBatches({ txs: history(), settings: same, reservations: RESV, yesterday: YESTERDAY, today: TODAY });
  assert.equal(b2.length, 1);
  assert.deepEqual(b2[0].phones, ["01011111111", "01022222222"]);
  assert.deepEqual(b2[0].stores, ["daewoon"]);
});

test("번호가 하나도 없으면 보낼 묶음도 없다", () => {
  const settings = STORE_IDS.map((id) => settingsOf(id, ""));
  assert.deepEqual(morningReportRecipients(settings), []);
  assert.deepEqual(morningReportBatches({ txs: history(), settings, reservations: RESV, yesterday: YESTERDAY, today: TODAY }), []);
});

test("소스: 08:00 크론과 테스트 발송은 번호별 묶음(batches)으로 보낸다", () => {
  const cron = readFileSync(new URL("../src/app/api/cron/tablehub/route.ts", import.meta.url), "utf8");
  const actions = readFileSync(new URL("../src/tablehub/server/actions.ts", import.meta.url), "utf8");
  const jobs = readFileSync(new URL("../src/tablehub/server/jobs.ts", import.meta.url), "utf8");
  assert.ok(jobs.includes("morningReportBatches(base)"));
  assert.ok(jobs.includes("batches: MorningReportBatch[]"));
  assert.ok(/for \(const b of batches\).*sendSmsCore\(b\.phones, b\.text\)/s.test(cron));
  assert.equal(cron.includes("sendSmsCore(phones, text)"), false, "크론이 4매장 합산 문자를 모든 번호로 보내면 안 됩니다");
  assert.ok(/for \(const b of batches\)[\s\S]*sendSmsCore\(b\.phones, b\.text\)/.test(actions));
  assert.equal(actions.includes("sendSmsCore(phones, text)"), false, "테스트 발송도 번호별 문자를 써야 합니다");
});
