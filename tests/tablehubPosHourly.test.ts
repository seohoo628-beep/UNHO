// 테이블허브 시간대별 매출 FirstPOS 연동 (2026-12-26):
//  · hourly 수신(mode: hourly) — 날짜·시간(0~23)별 실매출·영수건수 → poshourly(th_records, 고정 id)
//  · 파서: 000183 당일매출상세현황 IBSheet(영수증별 시각) · 모바일 mob_sale_time010.do 표 · 엑셀
//  · 매출 분석 「시간대별」 탭: 00~23시 막대 · 피크타임 Top 3 · 인력 배치 참고
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  POS_SYNC_MAX, normalizePosSyncHourly, parseSyncHour, posSyncHourlyDedupKey, posSyncHourlyId, posSyncRequestOf, posSyncStoreAllowed,
} from "../src/tablehub/lib/posSync";
import {
  HOURLY_DEFAULT_RANGE, HOURLY_RANGES, filterPosHourly, hourlyLabel, hourlyRangeFrom, hourlyRangeLabel,
  posHourlyDateBounds, staffingHints, summarizePosHourly,
} from "../src/tablehub/lib/posHourly";
import { ANALYSIS_HOURLY_TAB, ANALYSIS_TABS, analysisTabFromQuery, initialAnalysisTab } from "../src/tablehub/lib/analysis";
import type { PosHourly, StoreId } from "../src/tablehub/lib/types";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

const ph = (date: string, hour: number, net: number, count: number, storeId: StoreId = "daewoon"): PosHourly =>
  ({ id: `ph-${storeId}-${date}-${hour}`, kind: "poshourly", storeId, date, hour, net, count });

// 대운목장 3일(12/20~12/22), 하루 합계 2,700,000원 · 44건
const PER_DAY: [number, number, number][] = [[11, 100_000, 2], [15, 200_000, 4], [17, 500_000, 8], [18, 1_000_000, 15], [19, 600_000, 10], [20, 300_000, 5]];
const SAMPLE: PosHourly[] = [
  ...["2026-12-20", "2026-12-21", "2026-12-22"].flatMap((d) => PER_DAY.map(([h, n, c]) => ph(d, h, n, c))),
  ph("2026-12-22", 18, 9_900_000, 99, "black"), // 다른 매장 → 섞이면 안 된다
];

test("hourly: 날짜·시간(0~23)·실매출 → poshourly 1건(고정 id·dedupKey) · 다시 보내도 같은 id", () => {
  assert.ok((POS_SYNC_MAX.hourly ?? 0) >= 500);
  const n = normalizePosSyncHourly("daewoon", [
    { date: "2026-12-24", hour: 18, netSales: 2_480_000, count: 19, grossSales: 2_510_000, discount: 30_000 },
    { date: "2026-12-24", hour: "19시", netSales: "1,900,000", count: "12" },
    { date: "2026-12-24", hour: "20:00", netSales: 300_000, count: 3 },
    { date: "2026-12-24", hour: "00", netSales: 50_000 }, // count 없으면 0
    { date: "2026-12-24", hour: "11시", netSales: 0, count: 0 }, // 빈 시간대는 저장하지 않는다
  ]);
  assert.deepEqual(n.errors, []);
  assert.equal(n.rows.length, 4);
  const a = n.rows.find((r) => r.hour === 18)!;
  assert.equal(a.kind, "poshourly");
  assert.equal(a.storeId, "daewoon");
  assert.equal(a.id, "firstpos-hourly-daewoon-2026-12-24-18");
  assert.equal(a.id, posSyncHourlyId("daewoon", "2026-12-24", 18));
  assert.equal(a.dedupKey, "firstpos-hourly:daewoon:2026-12-24:18");
  assert.equal(a.dedupKey, posSyncHourlyDedupKey("daewoon", "2026-12-24", 18));
  assert.equal(a.net, 2_480_000);
  assert.equal(a.count, 19);
  assert.equal(a.gross, 2_510_000);
  assert.equal(a.discount, 30_000);
  assert.equal(a.date, "2026-12-24");
  assert.equal(a.source, "firstpos");
  assert.deepEqual(n.rows.map((r) => r.hour), [0, 18, 19, 20]); // 날짜 → 시간 순
  assert.deepEqual(n.dates, ["2026-12-24"]);
  // '19시'·'20:00' 도 시간으로 읽는다 · gross 생략 → net + discount
  const b = n.rows.find((r) => r.hour === 19)!;
  assert.equal(b.net, 1_900_000); assert.equal(b.count, 12); assert.equal(b.gross, 1_900_000);
  const zero = n.rows.find((r) => r.hour === 0)!;
  assert.equal(zero.count, 0);
  // 같은 날짜·시간을 다시 보내도 같은 id → 업서트로 덮어쓴다(중복 없음)
  assert.deepEqual(normalizePosSyncHourly("daewoon", [{ date: "2026-12-24", hour: 18, netSales: 1, count: 1 }]).rows.map((x) => x.id), [a.id]);
  // 다른 매장은 id 가 다르다
  assert.notEqual(posSyncHourlyId("black", "2026-12-24", 18), a.id);
});

test("hourly: 시간 표기 파싱 — 숫자·'18'·'18시'·'18:32'·'1832'·'18시~19시'·'오후 6시', 24시 이상은 거절", () => {
  assert.equal(parseSyncHour(18), 18);
  assert.equal(parseSyncHour("18"), 18);
  assert.equal(parseSyncHour("18시"), 18);
  assert.equal(parseSyncHour("18:32"), 18);
  assert.equal(parseSyncHour("18시~19시"), 18);
  assert.equal(parseSyncHour("1832"), 18);
  assert.equal(parseSyncHour("오후 6시"), 18);
  assert.equal(parseSyncHour("오전 12시"), 0);
  assert.equal(parseSyncHour(0), 0);
  assert.equal(parseSyncHour(23), 23);
  for (const bad of [24, -1, "24시", "99", "abc", "", null, undefined, NaN, "25:00"]) {
    assert.equal(parseSyncHour(bad), null, String(bad));
  }
  assert.equal(parseSyncHour(18.7), 18); // 소수는 버림
});

test("hourly: 잘못된 날짜·시간·음수·중복(날짜·시간)·형식 오류는 errors 로 거르고, 오류가 있으면 rows 도 줄어든다", () => {
  const bad = normalizePosSyncHourly("daewoon", [
    { date: "2026-02-31", hour: 18, netSales: 1000 },
    { date: "2026-12-24", hour: 24, netSales: 1000 },
    { date: "2026-12-24", hour: "abc", netSales: 1000 },
    { date: "2026-12-24", hour: 18, netSales: -5 },
    { date: "2026-12-24", hour: 18, netSales: 1000 }, // 같은 날짜·시간 두 번
    { date: "2026-12-24", hour: 19, netSales: 1000, count: -1 },
    { date: "2026-12-24", hour: 20, netSales: 1000, discount: -1 },
    "not-object",
    { date: "2026-12-24", hour: 21, netSales: 5000, count: 2 },
  ]);
  assert.equal(bad.errors.length, 8);
  assert.equal(bad.rows.length, 1);
  assert.equal(bad.rows[0].hour, 21);
  assert.equal(bad.rows[0].net, 5000);
  // grossSales 가 net + discount 보다 작아도 시간대 기록은 그대로 저장한다(경고 개념 없음 — 원본 그대로)
  const g = normalizePosSyncHourly("daewoon", [{ date: "2026-12-24", hour: 22, netSales: 1000, discount: 100 }]);
  assert.equal(g.rows[0].gross, 1100);
});

test("요청 본문 해석: mode hourly · records/hourly 배열 별칭 · 단건 객체 · 모드 목록 안내에 hourly 포함", () => {
  const r1 = posSyncRequestOf({ mode: "hourly", records: [{ date: "2026-12-24", hour: 18, netSales: 1 }] });
  assert.equal(r1.mode, "hourly"); assert.equal(r1.list.length, 1); assert.deepEqual(r1.errors, []);
  const r2 = posSyncRequestOf({ mode: "HOURLY", hourly: [{ date: "2026-12-24", hour: 18, netSales: 1 }], store: "daewoon" });
  assert.equal(r2.mode, "hourly"); assert.equal(r2.store, "daewoon"); assert.equal(r2.list.length, 1);
  const r3 = posSyncRequestOf({ mode: "hourly", date: "2026-12-24", hour: 18, netSales: 1000, count: 1 }); // 단건 객체
  assert.equal(r3.list.length, 1);
  const r4 = posSyncRequestOf({ mode: "hourly", records: [] });
  assert.match(r4.errors[0], /기록이 없습니다/);
  const r5 = posSyncRequestOf({ mode: "weekly", records: [] });
  assert.match(r5.errors[0], /hourly/);
  assert.equal(posSyncStoreAllowed("black", "daewoon"), false);
  assert.equal(posSyncStoreAllowed("daewoon", "daewoon"), true);
  // hourly 도 daily·monthly·menu 와 같은 매장 검증을 받는다
  const n = normalizePosSyncHourly("daewoon", [{ date: "2026-12-24", hour: 18, netSales: 1000, count: 1 }]);
  assert.equal(n.rows[0].storeId, "daewoon");
});

test("시간대별 집계: 00~23시 버킷 24개 · 합계·비중·일평균·막대(피크=100) · 다른 매장은 제외", () => {
  assert.equal(HOURLY_DEFAULT_RANGE, "최근 8주");
  assert.deepEqual([...HOURLY_RANGES], ["최근 4주", "최근 8주", "최근 12주", "전체"]);
  const s = summarizePosHourly(SAMPLE, { storeIds: ["daewoon"] });
  assert.equal(s.hours.length, 24);
  assert.deepEqual(s.hours.map((h) => h.label).slice(0, 3), ["00시", "01시", "02시"]);
  assert.equal(s.hours[23].label, "23시");
  assert.equal(s.total, 8_100_000); // 하루 2,700,000 × 3일 (black 9,900,000 제외)
  assert.equal(s.count, 132);
  assert.equal(s.days, 3);
  assert.equal(s.from, "2026-12-20");
  assert.equal(s.to, "2026-12-22");
  const h18 = s.hours[18];
  assert.equal(h18.total, 3_000_000);
  assert.equal(h18.count, 45);
  assert.equal(h18.share, 37); // 3,000,000 / 8,100,000 = 37.0%
  assert.equal(h18.avg, 1_000_000); // ÷ 3일
  assert.equal(h18.bar, 100);
  assert.equal(s.hours[19].share, 22.2);
  assert.equal(s.hours[19].bar, 60);
  assert.equal(s.hours[0].total, 0); // 기록 없는 시간은 0
  assert.equal(s.hours[0].share, 0);
  assert.equal(s.hours[0].bar, 0);
  assert.equal(hourlyLabel(7), "07시");
  assert.equal(hourlyRangeLabel(18), "18시–19시");
  // 피크 Top 3: 18시 → 19시 → 17시 (매출 내림차순, 같으면 이른 시간)
  assert.deepEqual(s.peaks.map((p) => p.hour), [18, 19, 17]);
  assert.deepEqual(s.peaks.map((p) => p.rank), [1, 2, 3]);
  assert.equal(s.peaks[0].rangeLabel, "18시–19시");
  assert.equal(s.peaks[0].bar, 100);
  assert.equal(s.peaks[1].bar, 60);
  assert.equal(s.topShare, 77.8); // (3,000,000+1,800,000+1,500,000) / 8,100,000
  // 합계가 0인 시간대만 있으면 peaks 는 비어 있다
  const empty = summarizePosHourly([], { storeIds: ["daewoon"] });
  assert.equal(empty.total, 0); assert.equal(empty.peaks.length, 0); assert.equal(empty.days, 0);
  assert.equal(empty.hours.length, 24);
  // 잘못된 시간(25시)·음수는 집계에서 뺀다
  const dirty = summarizePosHourly([
    { ...ph("2026-12-24", 25, 1000, 1) }, { ...ph("2026-12-24", 18, -10, 1) }, ph("2026-12-24", 18, 1000, 2),
  ], { storeIds: ["daewoon"] });
  assert.equal(dirty.total, 1000); assert.equal(dirty.count, 2);
});

test("시간대별 기간 필터: 최근 4·8·12주(오늘 포함) · 전체(기록 범위) · 기간 밖은 빠진다", () => {
  assert.equal(hourlyRangeFrom("최근 4주", "2026-12-25"), "2026-11-28");
  assert.equal(hourlyRangeFrom("최근 8주", "2026-12-25"), "2026-10-31");
  assert.equal(hourlyRangeFrom("최근 12주", "2026-12-25"), "2026-10-03");
  assert.equal(hourlyRangeFrom("전체", "2026-12-25"), null);
  assert.deepEqual(posHourlyDateBounds(SAMPLE, ["daewoon"]), { first: "2026-12-20", last: "2026-12-22" });
  assert.deepEqual(posHourlyDateBounds(SAMPLE, ["saebyeok"]), null);
  assert.equal(filterPosHourly(SAMPLE, { storeIds: ["daewoon"], from: "2026-12-21", to: "2026-12-22" }).length, 12);
  const two = summarizePosHourly(SAMPLE, { storeIds: ["daewoon"], from: "2026-12-21", to: "2026-12-22" });
  assert.equal(two.total, 5_400_000);
  assert.equal(two.days, 2);
  assert.equal(two.hours[18].avg, 1_000_000); // 하루 평균은 기록 있는 날(2일)로 나눈다
  // 12/22 하루만 → 하루 합계 2,700,000
  const one = summarizePosHourly(SAMPLE, { storeIds: ["daewoon"], from: "2026-12-22", to: "2026-12-22" });
  assert.equal(one.total, 2_700_000);
  assert.equal(one.days, 1);
  // 기간 밖
  assert.equal(summarizePosHourly(SAMPLE, { storeIds: ["daewoon"], from: "2026-11-01", to: "2026-11-30" }).total, 0);
  // 경계 포함
  assert.equal(summarizePosHourly(SAMPLE, { storeIds: ["daewoon"], from: "2026-12-20", to: "2026-12-20" }).total, 2_700_000);
});

test("인력 배치 참고: 피크타임 집중 · 한산 시간 · 피크/한산 배수 — 데이터에서 계산한 문구만 낸다", () => {
  const s = summarizePosHourly(SAMPLE, { storeIds: ["daewoon"] });
  const hints = staffingHints(s);
  assert.deepEqual(hints.map((h) => h.key), ["peak", "quiet", "ratio"]);
  const peak = hints.find((h) => h.key === "peak")!;
  assert.ok(peak.body.includes("피크타임 Top 3(18시·19시·17시)"));
  assert.ok(peak.body.includes("77.8%"));
  assert.ok(peak.body.includes("첫 피크(17시–18시) 전 16시까지"));
  const quiet = hints.find((h) => h.key === "quiet")!;
  assert.ok(quiet.body.includes("11시(3.7%)·15시(7.4%)"));
  assert.ok(quiet.body.includes("교대·휴게·준비"));
  const ratio = hints.find((h) => h.key === "ratio")!;
  assert.ok(ratio.body.includes("피크 1위 18시"));
  assert.ok(ratio.body.includes("한산한 11시의 10.0배"));
  assert.ok(ratio.body.includes("인건비를 줄일 수 있습니다"));
  // 기록이 없으면 참고 문구도 없다(숫자를 지어내지 않는다)
  assert.deepEqual(staffingHints(summarizePosHourly([], {})), []);
  // 매출 있는 시간대가 4개 미만이면 한산·배수 문구는 내지 않는다
  const few = summarizePosHourly([ph("2026-12-24", 18, 100_000, 3), ph("2026-12-24", 19, 50_000, 2)], { storeIds: ["daewoon"] });
  assert.deepEqual(staffingHints(few).map((h) => h.key), ["peak"]);
});

test("매출 분석 탭: 「시간대별」이 추가되고 ?tab=hourly 딥링크로 바로 열린다(기존 별칭은 그대로)", () => {
  assert.deepEqual([...ANALYSIS_TABS], ["요일·시간대", "시간대별", "월별 종합(POS)", "메뉴별 판매량", "현금 시재"]);
  assert.equal(ANALYSIS_HOURLY_TAB, "시간대별");
  assert.equal(analysisTabFromQuery("hourly"), "시간대별");
  assert.equal(analysisTabFromQuery("poshourly"), "시간대별");
  assert.equal(analysisTabFromQuery("HOURLY"), "시간대별");
  assert.equal(analysisTabFromQuery("시간대별"), "시간대별");
  assert.equal(analysisTabFromQuery("시간대별 매출"), "시간대별");
  assert.equal(initialAnalysisTab("hourly", { posMonths: [], txs: [], storeIds: ["daewoon"], from: "2026-10-30", to: "2026-12-24" }), "시간대별");
  // 기존 딥링크는 그대로
  assert.equal(analysisTabFromQuery("dow"), "요일·시간대");
  assert.equal(analysisTabFromQuery("hour"), "요일·시간대");
  assert.equal(analysisTabFromQuery("posmonth"), "월별 종합(POS)");
  assert.equal(analysisTabFromQuery("menu"), "메뉴별 판매량");
  assert.equal(analysisTabFromQuery("cash"), "현금 시재");
});

test("화면: 시간대별 탭 — 00~23시 막대·피크타임 Top 3·인력 배치 참고·빈 상태 안내", () => {
  const page = src("../src/app/tablehub/analysis/page.tsx");
  const panel = src("../src/tablehub/components/HourlySalesPanel.tsx");
  const css = src("../src/app/tablehub/tablehub.css");
  assert.ok(page.includes('import { HourlySalesPanel } from "@th/components/HourlySalesPanel"'));
  assert.ok(page.includes('tab === "시간대별" && ('));
  assert.ok(page.includes("<HourlySalesPanel />"));
  assert.ok(page.includes("hasPosHourly") && page.includes('setTab("시간대별")'));
  assert.ok(page.includes('th.all<PosHourly>("poshourly")'));
  // 막대는 항상 00~23시 24개 — sum.hours 를 그대로 그린다
  assert.ok(panel.includes('th.all<PosHourly>("poshourly")') && panel.includes("th.storeIds.includes(r.storeId)"));
  assert.ok(panel.includes("sum.hours.map("));
  assert.ok(panel.includes("시간대별 매출 (00~23시)"));
  assert.ok(panel.includes("피크타임 Top 3") && panel.includes("인력 배치 참고"));
  assert.ok(panel.includes("HOURLY_RANGES.map(") && panel.includes("staffingHints(sum)"));
  assert.ok(panel.includes("시간대별 매출 기록이 아직 없습니다"));
  assert.ok(panel.includes("scripts/firstpos-sync") && panel.includes("mob_sale_time010.do"));
  assert.ok(panel.includes('href="/tablehub/settings?tab=pos"'));
  for (const key of [".th-hourly-filter", ".th-hourly-period", ".th-peakrow", ".th-staffhint", ".th-hourly-empty"]) assert.ok(css.includes(key), key);
  // 시간대별 탭의 POS 자동 수신 안내 + 연동 설정 링크
  assert.ok(page.includes("시간대별 매출 자동 수신"));
  const settings = src("../src/app/tablehub/settings/page.tsx");
  assert.ok(settings.includes("hourly"));
  assert.ok(settings.includes("firstpos-hourly-"));
  assert.ok(settings.includes("/tablehub/analysis?tab=hourly"));
});

test("소스: 수신 API·저장소·동기화 스크립트에 hourly 경로가 연결돼 있다", () => {
  const route = src("../src/app/tablehub/api/pos/sync/route.ts");
  for (const k of ["hourly", "poshourly", "firstpos-hourly"]) assert.ok(route.includes(k), k);
  const api = src("../src/tablehub/server/posApi.ts");
  for (const k of ["receivePosSyncHourly", 'p.mode === "hourly"']) assert.ok(api.includes(k), k);
  const server = src("../src/tablehub/server/pos.ts");
  for (const k of ["export async function receivePosSyncHourly", "normalizePosSyncHourly", "poshourly"]) assert.ok(server.includes(k), k);
  const types = src("../src/tablehub/lib/types.ts");
  assert.ok(types.includes('kind: "poshourly"') && types.includes("export interface PosHourly"));
  const legacy = src("../src/app/tablehub/api/pos/route.ts");
  assert.ok(legacy.includes("handlePosSyncBody")); // 기존 주소로 hourly 를 보내도 같은 처리기

  const py = src("../scripts/firstpos-sync/sync_firstpos.py");
  for (const k of [
    '"hourly": "000183"', "day_detail010", "_convert_ibsheet_hourly", "_hourly_from_table_rows", "_read_mobile_hourly",
    "mob_sale_time010.do", "_hour_of", "parse_hourly", "FIRSTPOS_HOURLY_DAYS_BACK", "FIRSTPOS_HOURLY_URL", '"hourly": 500',
  ]) assert.ok(py.includes(k), k);
  // 기존 모드는 그대로
  for (const k of ['"daily": "000199"', '"monthly": "000213"', '"menu": "000029"', "day_total010", "month_total010", "prod011", "FIRSTPOS_DAILY_DAYS_BACK"]) {
    assert.ok(py.includes(k), k);
  }
  const ex = src("../scripts/firstpos-sync/.env.example");
  assert.ok(ex.includes("FIRSTPOS_HOURLY_DAYS_BACK=14"));
  assert.ok(ex.includes("FIRSTPOS_HOURLY_URL="));
  const readme = src("../scripts/firstpos-sync/README.md");
  assert.ok(readme.includes("hourly") && readme.includes("000183") && readme.includes("시간대별"));
  // 비밀번호·토큰처럼 보이는 값은 여전히 없다
  assert.ok(!/FIRSTPOS_LOGIN_PW\s*=\s*\S+/.test(py));
});
