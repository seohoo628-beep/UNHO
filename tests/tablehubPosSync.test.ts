// 테이블허브 POS 자동 동기화(2026-12-25):
// FirstPOS 일별(daily)·월별(monthly)·메뉴별(menu) 수신 API · 매장별 토큰 인증 · Windows PC 동기화 스크립트.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  POS_SYNC_MAX, isYmd, normalizePosSyncDaily, normalizePosSyncMenu, normalizePosSyncMonthly,
  posSyncDailyDedupKey, posSyncDailyId, posSyncMenuId, posSyncMenuPrefix, posSyncRequestOf, posSyncStoreAllowed,
} from "../src/tablehub/lib/posSync";
import { matchSyncToken, parseSyncTokens } from "../src/tablehub/lib/posSyncAuth";
import { summarize } from "../src/tablehub/lib/finance";

const DAILY = [
  { date: "2026-12-23", netSales: 2480000, grossSales: 2510000, discount: 30000, receipts: 15, card: 2350000, cash: 100000, other: 30000, channel: { hall: 2480000, takeout: 0, delivery: 0 } },
  { date: "2026-12-24", netSales: "2,708,000", discount: 12000, receipts: "14", card: 2638000, cash: 50000, other: 20000, channel: "홀" },
];

test("daily: 일자별 매출 → tx 1건(고정 id·dedupKey firstpos-daily-YYYY-MM-DD) · 다시 보내도 같은 id", () => {
  const n = normalizePosSyncDaily("daewoon", DAILY);
  assert.deepEqual(n.errors, []);
  assert.equal(n.txs.length, 2);
  const a = n.txs[0];
  assert.equal(a.kind, "tx"); assert.equal(a.type, "매출"); assert.equal(a.storeId, "daewoon");
  assert.equal(a.id, "firstpos-daily-daewoon-2026-12-23");
  assert.equal(a.id, posSyncDailyId("daewoon", "2026-12-23"));
  assert.equal(a.dedupKey, "firstpos-daily-2026-12-23");
  assert.equal(a.dedupKey, posSyncDailyDedupKey("2026-12-23"));
  assert.equal(a.amount, 2480000);
  assert.equal(a.grossSales, 2510000);
  assert.equal(a.discount, 30000);
  assert.equal(a.receipts, 15);
  assert.deepEqual(a.payBreakdown, { card: 2350000, cash: 100000, other: 30000 });
  assert.equal(a.pay, "카드");
  assert.equal(a.channel, "홀");
  assert.deepEqual(a.channelBreakdown, { hall: 2480000, takeout: 0, delivery: 0 });
  assert.equal(a.memo, "FirstPOS 자동 연동(일별)");
  // 두 번째 줄: 쉼표 숫자열, grossSales 생략 → net + discount 로 채운다
  const b = n.txs[1];
  assert.equal(b.amount, 2708000);
  assert.equal(b.grossSales, 2720000);
  assert.equal(b.receipts, 14);
  assert.equal(b.channelBreakdown, undefined);
  // 같은 날을 다시 보내도 같은 id → 업서트로 덮어쓴다(중복 없음)
  assert.deepEqual(normalizePosSyncDaily("daewoon", DAILY).txs.map((x) => x.id), n.txs.map((x) => x.id));
  // 다른 매장은 id 가 다르다
  assert.notEqual(posSyncDailyId("black", "2026-12-23"), a.id);
});

test("daily: 잘못된 날짜·0원·중복 날짜·음수 결제를 거르고, 총매출·결제 차이는 경고만 남긴다", () => {
  assert.equal(isYmd("2026-12-24"), true);
  assert.equal(isYmd("2026-02-31"), false);
  assert.equal(isYmd("2026-13-01"), false);
  const bad = normalizePosSyncDaily("daewoon", [
    { date: "2026-02-31", netSales: 1000 },
    { date: "2026-13-01", netSales: 1000 },
    { date: "2026-12-01", netSales: 0 },
    { date: "2026-12-02", netSales: 1000 },
    { date: "2026-12-02", netSales: 2000 }, // 같은 날짜 두 번
    { date: "2026-12-03", netSales: 1000, card: -5 },
    "not-object",
  ]);
  assert.equal(bad.txs.length, 1);
  assert.equal(bad.txs[0].date, "2026-12-02");
  assert.equal(bad.errors.length, 6);

  const w = normalizePosSyncDaily("daewoon", [{ date: "2026-12-05", netSales: 100000, grossSales: 120000, discount: 10000, card: 90000 }]);
  assert.equal(w.txs.length, 1);
  assert.equal(w.warnings.length, 2); // 총매출−할인(110,000) ≠ 실매출(100,000) · 결제(90,000) ≠ 실매출
  assert.ok(w.warnings.some((x) => x.includes("총매출")));
  assert.ok(w.warnings.some((x) => x.includes("결제수단")));
  // 채널 문자열 '배달' 은 앱 구분이 없으므로 기타, '포장' 은 포장
  const c = normalizePosSyncDaily("daewoon", [
    { date: "2026-12-06", netSales: 1000, channel: "배달" },
    { date: "2026-12-07", netSales: 1000, channel: "포장" },
  ]);
  assert.equal(c.txs[0].channel, "기타");
  assert.equal(c.txs[1].channel, "포장");
});

test("daily: 저장된 일별 tx 는 장부 매출 합계(summarize)에 하루 한 번만 잡힌다", () => {
  const n = normalizePosSyncDaily("daewoon", DAILY);
  const s = summarize({ txs: n.txs, fixed: [], from: "2026-12-01", to: "2026-12-31", storeIds: ["daewoon"] });
  assert.equal(s.sales, 2480000 + 2708000);
  assert.equal(s.salesCount, 2);
});

test("monthly: year·month·netSales 평면 필드 → posmonth 업서트(1~12월 월별 종합)", () => {
  const m = normalizePosSyncMonthly("daewoon", [{
    year: 2026, month: 12, businessDays: 22, grossSales: 50237800, discount: 1485920, netSales: 48751880, receipts: 238,
    supply: 44320740, vat: 4431140, payTotal: 48751880, card: 45179280, cash: 2585800, cashReceipt: 0, other: 986800,
    hall: 48751880, takeout: 0, delivery: 0,
  }]);
  assert.deepEqual(m.errors, []);
  assert.equal(m.records.length, 1);
  const r = m.records[0];
  assert.equal(r.kind, "posmonth");
  assert.equal(r.id, "posmonth-daewoon-2026-12");
  assert.equal(r.net, 48751880);
  assert.equal(r.gross, 50237800);
  assert.equal(r.discount, 1485920);
  assert.equal(r.count, 238);
  assert.equal(r.businessDays, 22);
  assert.equal(r.avgTicket, Math.round(48751880 / 238));
  assert.equal(r.supply, 44320740);
  assert.equal(r.vat, 4431140);
  assert.deepEqual(r.payment, { total: 48751880, cash: 2585800, cashReceipt: 0, card: 45179280, other: 986800 });
  assert.deepEqual(r.channel, { hall: 48751880, takeout: 0, delivery: 0 });
  // 예전 방식(month: 'YYYY-MM' + payment·channel 객체)도 그대로 받는다
  const legacy = normalizePosSyncMonthly("daewoon", [{ month: "2026-01", net: 36779450, gross: 38583500, discount: 1804050, count: 232, businessDays: 26, payment: { total: 36779450, card: 34669950, cash: 1161500, cashReceipt: 926000, other: 22000 }, channel: { hall: 36779450, takeout: 0, delivery: 0 } }]);
  assert.equal(legacy.records[0].id, "posmonth-daewoon-2026-01");
  // 같은 달을 다시 보내도 id 가 같다
  assert.equal(normalizePosSyncMonthly("daewoon", [{ year: 2026, month: 12, netSales: 100 }]).records[0].id, r.id);
  // 잘못된 달·0원·달 없음은 오류
  const bad = normalizePosSyncMonthly("daewoon", [{ year: 2026, month: 13, netSales: 100 }, { year: 2026, month: 2, netSales: 0 }, { netSales: 500 }]);
  assert.equal(bad.records.length, 0);
  assert.equal(bad.errors.length, 3);
});

test("menu: date·menuName·qty·sales → menusale(날짜·메뉴 고정 id) · 같은 날 같은 메뉴는 합친다", () => {
  const m = normalizePosSyncMenu("daewoon", [
    { date: "2026-12-24", menuName: "한우 채끝 스테이크", qty: 3, sales: 186000 },
    { date: "2026-12-24", menuName: "하우스 와인", qty: 5, sales: 60000 },
    { date: "2026-12-24", menuName: "하우스 와인", qty: 2, sales: 24000 },
    { date: "2026-12-23", menuName: "하우스 와인", qty: 1, sales: 12000 },
    { date: "bad", menuName: "x", qty: 1, sales: 1 },
    { date: "2026-12-24", menuName: "", qty: 1, sales: 1 },
    { date: "2026-12-24", menuName: "제로", qty: 0, sales: 0 },
  ]);
  assert.equal(m.menus.length, 3);
  assert.deepEqual(m.dates, ["2026-12-23", "2026-12-24"]);
  assert.equal(m.errors.length, 3);
  const wine = m.menus.find((x) => x.date === "2026-12-24" && x.menu === "하우스 와인")!;
  assert.equal(wine.kind, "menusale");
  assert.equal(wine.qty, 7);
  assert.equal(wine.amount, 84000);
  assert.equal(wine.id, posSyncMenuId("daewoon", "2026-12-24", "하우스 와인"));
  assert.ok(wine.id.startsWith(posSyncMenuPrefix("daewoon", "2026-12-24")));
  assert.equal(wine.dedupKey, "firstpos-menu:daewoon:2026-12-24:하우스 와인");
  // 다시 보내도 같은 id
  assert.deepEqual(normalizePosSyncMenu("daewoon", [{ date: "2026-12-24", menuName: "하우스 와인", qty: 1, sales: 100 }]).menus.map((x) => x.id), [wine.id]);
});

test("요청 본문 해석: mode 필수 · records/배열 별칭/단건 객체 · 다른 매장 차단", () => {
  const r1 = posSyncRequestOf({ mode: "daily", records: [{ date: "2026-12-24", netSales: 1 }] });
  assert.equal(r1.mode, "daily"); assert.equal(r1.list.length, 1); assert.deepEqual(r1.errors, []);
  const r2 = posSyncRequestOf({ mode: "MENU", menu: [{ date: "2026-12-24", menuName: "a", qty: 1 }], store: "daewoon" });
  assert.equal(r2.mode, "menu"); assert.equal(r2.store, "daewoon"); assert.equal(r2.list.length, 1);
  const r3 = posSyncRequestOf({ mode: "monthly", year: 2026, month: 12, netSales: 1000 }); // 단건 객체
  assert.equal(r3.list.length, 1);
  const r4 = posSyncRequestOf({ mode: "weekly", records: [] });
  assert.equal(r4.mode, null); assert.match(r4.errors[0], /daily/);
  const r5 = posSyncRequestOf({ mode: "daily", records: [] });
  assert.match(r5.errors[0], /기록이 없습니다/);
  assert.equal(posSyncRequestOf([]).mode, null);
  assert.equal(POS_SYNC_MAX.daily, 500);
  assert.equal(POS_SYNC_MAX.monthly, 36);

  // 최소 권한: 토큰 매장과 본문 store 가 다르면 거절
  assert.equal(posSyncStoreAllowed(undefined, "daewoon"), true);
  assert.equal(posSyncStoreAllowed("daewoon", "daewoon"), true);
  assert.equal(posSyncStoreAllowed("DAEWOON", "daewoon"), true);
  assert.equal(posSyncStoreAllowed("daeun", "daewoon"), true);
  assert.equal(posSyncStoreAllowed("black", "daewoon"), false);
});

test("인증: 매장별 환경변수 토큰(TABLEHUB_POS_SYNC_TOKEN_<매장> · 목록 · 단일+매장)만 통과한다", () => {
  const env = {
    TABLEHUB_POS_SYNC_TOKEN_DAEWOON: "A".repeat(24),
    TABLEHUB_POS_SYNC_TOKENS: "black=bbbbbbbbbbbbbbbbbbbbbb, saebyeok:cccccccccccccccccccc",
    TABLEHUB_POS_SYNC_TOKEN: "short", // 16자 미만은 무시
    TABLEHUB_POS_SYNC_STORE: "matignon",
  };
  assert.deepEqual(parseSyncTokens(env).map((e) => e.storeId).sort(), ["black", "daewoon", "saebyeok"]);
  assert.equal(matchSyncToken("A".repeat(24), env)?.storeId, "daewoon");
  assert.equal(matchSyncToken("bbbbbbbbbbbbbbbbbbbbbb", env)?.storeId, "black");
  assert.equal(matchSyncToken("cccccccccccccccccccc", env)?.storeId, "saebyeok");
  assert.equal(matchSyncToken("A".repeat(23) + "B", env), null); // 한 글자 달라도 거절
  assert.equal(matchSyncToken("", env), null);
  assert.equal(matchSyncToken("x".repeat(30), env), null);
  // 단일 토큰 + 매장 지정
  const single = { TABLEHUB_POS_SYNC_TOKEN: "z".repeat(20), TABLEHUB_POS_SYNC_STORE: "matignon" };
  assert.equal(matchSyncToken("z".repeat(20), single)?.storeId, "matignon");
  // 매장 지정 없이 단일 토큰만 있으면 어느 매장으로도 쓰지 않는다
  assert.equal(parseSyncTokens({ TABLEHUB_POS_SYNC_TOKEN: "z".repeat(20) }).length, 0);
  assert.equal(parseSyncTokens({}).length, 0);
});

test("소스: 자동 동기화 API(/tablehub/api/pos/sync · 별칭 /api/tablehub/pos/sync)와 처리기", () => {
  const sync = readFileSync(new URL("../src/app/tablehub/api/pos/sync/route.ts", import.meta.url), "utf8");
  for (const k of ["storeOfSyncToken", "handlePosSyncBody", "posTokenOf", "daily", "monthly", "menu"]) assert.ok(sync.includes(k), k);
  const alias = readFileSync(new URL("../src/app/api/tablehub/pos/sync/route.ts", import.meta.url), "utf8");
  assert.ok(alias.includes('from "@/app/tablehub/api/pos/sync/route"'));
  const handler = readFileSync(new URL("../src/tablehub/server/posApi.ts", import.meta.url), "utf8");
  for (const k of ["posSyncStoreAllowed", "403", "receivePosSyncDaily", "receivePosMonthly", "adaptPosMonthSyncList", "receivePosSyncMenu", "413"]) assert.ok(handler.includes(k), k);
  const server = readFileSync(new URL("../src/tablehub/server/pos.ts", import.meta.url), "utf8");
  for (const k of ["export async function storeOfSyncToken", "export async function receivePosSyncDaily", "export async function receivePosSyncMenu", "matchSyncToken", "posSyncMenuPrefix"]) assert.ok(server.includes(k), k);
  const legacy = readFileSync(new URL("../src/app/tablehub/api/pos/route.ts", import.meta.url), "utf8");
  assert.ok(legacy.includes("handlePosSyncBody")); // 기존 주소로 mode 본문을 보내도 같은 처리기로
  const auth = readFileSync(new URL("../src/tablehub/lib/posSyncAuth.ts", import.meta.url), "utf8");
  for (const k of ["TABLEHUB_POS_SYNC_TOKEN_", "TABLEHUB_POS_SYNC_TOKENS", "timingSafeEqual", "SYNC_TOKEN_MIN_LEN"]) assert.ok(auth.includes(k), k);
  // 별칭 경로는 미들웨어 로그인 리다이렉트를 받지 않는다(라우트가 토큰으로 인증)
  const mw = readFileSync(new URL("../src/middleware.ts", import.meta.url), "utf8");
  assert.ok(mw.includes('path.startsWith("/api/tablehub/pos")'));
});

test("소스: 설정·매출 분석의 'POS 자동 연동 안내(실시간 API 수신)' 연결", () => {
  const settings = readFileSync(new URL("../src/app/tablehub/settings/page.tsx", import.meta.url), "utf8");
  for (const k of ["POS 자동 연동 안내 (실시간 API 수신)", "/tablehub/api/pos/sync", "TABLEHUB_POS_SYNC_TOKEN_", "install_windows_task.bat", "/tablehub/analysis?tab=posmonth"]) assert.ok(settings.includes(k), k);
  const analysis = readFileSync(new URL("../src/app/tablehub/analysis/page.tsx", import.meta.url), "utf8");
  assert.ok(analysis.includes("POS 자동 연동 안내(실시간 API 수신)"));
  assert.ok(analysis.includes("/tablehub/settings?tab=pos"));
  assert.ok(analysis.includes("<PosMonthPanel />"));
});

test("소스: scripts/firstpos-sync — .env 에서만 비밀번호·토큰을 읽고, 비밀 값은 저장소에 없다", () => {
  const dir = new URL("../scripts/firstpos-sync/", import.meta.url);
  for (const f of ["sync_firstpos.py", "install_windows_task.bat", "run_now.bat", ".env.example", "README.md", "requirements.txt", ".gitignore"]) assert.ok(existsSync(new URL(f, dir)), f);
  const py = readFileSync(new URL("sync_firstpos.py", dir), "utf8");
  for (const k of ["load_env", "ENV_FILE", "os.environ.setdefault", "/tablehub/api/pos/sync", "FIRSTPOS_LOGIN_PW", "TABLEHUB_POS_SYNC_TOKEN", "parse_monthly", "parse_daily", "parse_menu", "--dry-run", "--probe", "Bearer {token}", "X-Pos-Vendor"]) assert.ok(py.includes(k), k);
  const bat = readFileSync(new URL("install_windows_task.bat", dir), "utf8");
  for (const k of ["schtasks /Create", "23:30", "02:00", "sync_firstpos.py", ".env.example", "TableHub FirstPOS Sync 2330", "TableHub FirstPOS Sync 0200"]) assert.ok(bat.includes(k), k);
  const ex = readFileSync(new URL(".env.example", dir), "utf8");
  assert.ok(ex.includes("TABLEHUB_POS_SYNC_TOKEN="));
  assert.ok(ex.includes("FIRSTPOS_LOGIN_PW="));
  assert.ok(!/TABLEHUB_POS_SYNC_TOKEN=\S+/.test(ex)); // 예시에 실제 토큰 없음
  assert.ok(!/FIRSTPOS_LOGIN_PW=\S+/.test(ex)); // 예시에 실제 비밀번호 없음
  assert.ok(!/thp_[a-z]+_[A-Za-z0-9_-]{10,}/.test(ex));
  const gi = readFileSync(new URL(".gitignore", dir), "utf8");
  assert.ok(gi.includes(".env")); assert.ok(gi.includes("!.env.example"));
  const readme = readFileSync(new URL("README.md", dir), "utf8");
  for (const k of ["install_windows_task.bat", "run_now.bat", "inbox", "23:30", "FIRSTPOS_USE_BROWSER"]) assert.ok(readme.includes(k), k);
  // 스크립트 안에 실제 비밀번호·토큰처럼 보이는 값이 없다
  assert.ok(!/103647/.test(py)); // 매장코드도 코드가 아니라 .env 에 둔다
  assert.ok(!/thp_[a-z]+_/.test(py));
});
