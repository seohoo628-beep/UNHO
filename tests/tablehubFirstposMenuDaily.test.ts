// FirstPOS 메뉴별 판매(menu) 7배 과대 버그 수정(2027-01-01):
// 상품별(000029) 표는 행에 날짜가 없는 기간 합계라, 하루씩 조회해 그 날짜로 저장해야 한다.
//  · scripts/firstpos-sync/sync_firstpos.py — menu 를 하루 단위로 조회·변환(오늘 날짜로 몰아넣지 않는다)
//  · POST /tablehub/api/pos/sync — menu 본문의 선택 dates(매출 0인 날의 옛 기록까지 지운다)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { posSyncMenuClearDates, posSyncRequestOf } from "../src/tablehub/lib/posSync";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

test("menu 요청 본문의 dates(선택): 실제 날짜만 남기고, menu 일 때만 읽는다", () => {
  const r = posSyncRequestOf({
    mode: "menu",
    records: [{ date: "2026-12-31", menuName: "참이슬", qty: 4, sales: 24000 }],
    dates: ["2026-12-30", "2026-12-31", "2026-12-30", "2026-02-31", "어제", "", null],
  });
  assert.equal(r.mode, "menu");
  assert.deepEqual(r.dates, ["2026-12-30", "2026-12-31"]);
  assert.deepEqual(r.errors, []);
  // dates 가 없으면 빈 배열(하위 호환 — 예전 PC 스크립트도 그대로 동작)
  assert.deepEqual(posSyncRequestOf({ mode: "menu", records: [{ date: "2026-12-31", menuName: "a", qty: 1 }] }).dates, []);
  // 다른 mode 의 dates 는 읽지 않는다
  assert.deepEqual(posSyncRequestOf({ mode: "daily", records: [{ date: "2026-12-31", netSales: 1000 }], dates: ["2026-12-30"] }).dates, []);
});

test("posSyncMenuClearDates: records 날짜 + dates 를 합쳐 중복 제거·정렬, 날짜 아닌 값은 버린다", () => {
  assert.deepEqual(posSyncMenuClearDates(["2026-12-31"], ["2026-12-30", "2026-12-31", "bad", "2026-02-31"]), ["2026-12-30", "2026-12-31"]);
  assert.deepEqual(posSyncMenuClearDates([], ["2026-12-30"]), ["2026-12-30"]);
  assert.deepEqual(posSyncMenuClearDates(["2026-12-31"]), ["2026-12-31"]);
});

test("소스: 수신 처리기가 menu dates 를 저장소까지 넘긴다 · 옛 기록은 날짜별로 지우고 새로 쓴다", () => {
  const lib = src("../src/tablehub/lib/posSync.ts");
  assert.ok(lib.includes("export function posSyncMenuClearDates"));
  assert.ok(lib.includes("POS_SYNC_MENU_MAX_DATES"));
  const api = src("../src/tablehub/server/posApi.ts");
  assert.ok(api.includes("receivePosSyncMenu(storeId, p.list, p.dates)"));
  const server = src("../src/tablehub/server/pos.ts");
  assert.ok(server.includes("posSyncMenuClearDates(n.dates, clearDates"));
  assert.ok(server.includes("receivePosSyncMenu(storeId: StoreId, list: unknown[], clearDates: string[] = [])"));
});

test("스크립트: menu 는 하루씩 조회해 그 날짜로 저장한다(오늘 날짜로 몰아넣지 않는다)", () => {
  const py = src("../scripts/firstpos-sync/sync_firstpos.py");
  // 하루씩 도는 루프 + 그 날짜를 default_date 로 넘김
  assert.ok(py.includes("def menu_days(today: dt.date, days_back: int)"));
  assert.ok(py.includes("def convert_menu_by_day("));
  assert.ok(py.includes("def menu_days_look_unfiltered("));
  assert.ok(py.includes("for day in day_list:"));
  assert.ok(py.includes("_read_ibsheet_rows(fr, log, mode, day, day)"));
  assert.ok(py.includes("_convert_ibsheet_menu(_read_ibsheet_rows(fr, log, mode, day, day), default_date=day)"));
  assert.ok(py.includes("records = convert_menu_by_day(per_day)"));
  assert.ok(py.includes('{"dates": menu_dates} if mode == "menu" else None'));
  // _convert_ibsheet_menu 은 조회한 날(default_date)을 쓰고, 무조건 today 로 채우지 않는다
  assert.ok(py.includes("def _convert_ibsheet_menu(rows: list[dict], default_date: str = \"\")"));
  assert.ok(!py.includes("today_s = dt.date.today().isoformat()"));
  // 날짜 필터가 안 먹어 날마다 같은 기간 합계가 오면 저장하지 않는다
  assert.ok(py.includes("menu_days_look_unfiltered(per_day)"));
  // 하루치 기본값: menu 는 override 없이 부를 때도 오늘 하루만(기간 합계를 한 날짜로 몰지 않게)
  assert.ok(py.includes('days_back = 29 if mode == "daily" else 0'));
  // page_size 가 <select> 가 아닌 화면(상품별 000029)에서 나던 JS 예외 방지 — 날짜를 넣은 뒤 evaluate 가 끝까지 가야 조회가 돈다
  assert.ok(py.includes("ps && ps.options && ps.options.length > 0"));
  // 환경변수 문서
  const ex = src("../scripts/firstpos-sync/.env.example");
  assert.ok(ex.includes("FIRSTPOS_MENU_DAYS_BACK=7"));
  const readme = src("../scripts/firstpos-sync/README.md");
  assert.ok(readme.includes("FIRSTPOS_MENU_DAYS_BACK") && readme.includes("하루씩"));
});

test("파이썬 단위 테스트: 날짜별 변환·병합·필터 미적용 가드", (t) => {
  const py = spawnSync("python3", ["--version"]);
  if (py.error || py.status !== 0) return t.skip("python3 없음 — 파이썬 단위 테스트를 건너뜁니다");
  const r = spawnSync("python3", ["-m", "unittest", "discover", "-s", "scripts/firstpos-sync", "-p", "test_*.py"], {
    cwd: new URL("..", import.meta.url).pathname, encoding: "utf8",
  });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stderr, /Ran \d+ tests/);
  assert.match(r.stderr, /OK/);
});
