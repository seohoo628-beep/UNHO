import { test } from "node:test";
import assert from "node:assert/strict";
import { captureKeywordTrends, computeRising, pickForSeed, risingMessage, todayKst, type SnapRow } from "../src/lib/keywordTrends";

const st = (keyword: string, total: number) => ({ keyword, pc: 0, mobile: total, total, comp: "높음" });
const snap = (keyword: string, captured_on: string, total: number, seed = "숙취해소제"): SnapRow => ({ keyword, captured_on, seed, total });

test("급상승 키워드: 기준 키워드는 검색수가 적어도 저장하고, 연관은 많은 순으로 자른다", () => {
  const picked = pickForSeed("숙취해소제", [st("숙취해소제", 100), st("헛개", 5000), st("작은말", 50), st("컨디션", 9000), st("헛개", 5000)], 1);
  assert.deepEqual(picked.map((p) => p.keyword), ["숙취해소제", "컨디션"]);
});

test("급상승 키워드: 일주일 전 값과 비교해 비율·증가량 둘 다 넘어야 한다", () => {
  const rows = [
    snap("헛개", "2026-11-30", 6000), snap("헛개", "2026-11-23", 5000), snap("헛개", "2026-11-29", 5900),
    snap("소폭", "2026-11-30", 10500), snap("소폭", "2026-11-23", 10000), // +5%
    snap("작은말", "2026-11-30", 400), snap("작은말", "2026-11-23", 200), // +100% 지만 +200회
  ];
  const r = computeRising(rows, new Map([["숙취해소제", "주당의비결"]]));
  assert.equal(r.length, 1);
  assert.deepEqual({ k: r[0].keyword, prev: r[0].prev, d: r[0].prevDate, diff: r[0].diff, brand: r[0].brand }, { k: "헛개", prev: 5000, d: "2026-11-23", diff: 1000, brand: "주당의비결" });
  assert.equal(Math.round(r[0].rate * 100), 20);
});

test("급상승 키워드: 일주일치가 없으면 가장 오래된 값과 비교하고, 하루치뿐이면 건너뛴다", () => {
  const r = computeRising([snap("헛개", "2026-11-30", 6000), snap("헛개", "2026-11-28", 4000), snap("신규", "2026-11-30", 9000)]);
  assert.deepEqual(r.map((x) => [x.keyword, x.prevDate]), [["헛개", "2026-11-28"]]);
});

test("급상승 키워드: 알림 글 — 없으면 빈 문자열", () => {
  assert.equal(risingMessage([]), "");
  const [x] = computeRising([snap("헛개", "2026-11-30", 6000), snap("헛개", "2026-11-23", 5000)]);
  assert.equal(risingMessage([x], "2026-11-30"), "[급상승 키워드 11/30] 1개\n1. 헛개 — 월 6,000회, 11/23 대비 +20% (+1,000)");
});

test("급상승 키워드: 날짜는 한국 시간 기준", () => {
  assert.equal(todayKst(new Date("2026-11-29T22:40:00Z")), "2026-11-30");
});

test("급상승 키워드: 수집 — 한 키워드가 실패해도 나머지는 저장하고 중복은 한 번만", async () => {
  let saved: { keyword: string; seed: string }[] = [];
  const db = {
    from(table: string) {
      if (table === "keyword_seeds")
        return { select: () => ({ eq: () => ({ order: async () => ({ data: [{ keyword: "숙취해소제", brand: null }, { keyword: "실패", brand: null }, { keyword: "헛개", brand: null }], error: null }) }) }) };
      return { upsert: async (rows: typeof saved) => ((saved = rows), { error: null }) };
    },
  };
  const r = await captureKeywordTrends(db, async ([k]) => {
    if (k === "실패") throw new Error("키워드도구 실패 (429)");
    return [st(k, 1000), st("헛개", 5000)];
  }, "2026-11-30");
  assert.deepEqual({ seeds: r.seeds, stored: r.stored, failed: r.failed, error: r.error }, { seeds: 3, stored: 2, failed: ["실패"], error: "키워드도구 실패 (429)" });
  assert.deepEqual(saved.map((s) => [s.keyword, s.seed]), [["숙취해소제", "숙취해소제"], ["헛개", "숙취해소제"]]);
});
