// 테이블허브 장부 대표 권한 전용 (2026-12-29 대표 지시: "테이블허브 장부는 대표 권한만 볼수있게 수정").
// 1) 권한표: 대표 role 은 owner · master 두 가지. ledger 권한은 owner/master 만 true.
// 2) 서버(API 성격의 Server Action): 장부 기록(LEDGER_KINDS)은 매니저·직원·게스트에게 내려가지 않고(hiddenKindsFor),
//    저장·수정·삭제·가져오기·되돌리기·영수증 AI 읽기·문자 거래 파싱은 403 Forbidden(status:403)으로 막힌다.
// 3) 화면: 메뉴(NAV)·모바일 하단 탭(장부·매출분석)은 대표가 아니면 숨기고,
//    /tablehub/ledger · /pnl · /report · /analysis 직접 진입은 「대표 권한만 열람할 수 있습니다」 안내로 차단한다.
// 4) 홈·마감·사진 촬영·채널·설정·알림톡의 장부 숫자/링크도 대표가 아니면 그리지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canOf, hiddenKindsFor, LEDGER_KINDS, type Role } from "../src/tablehub/lib/types";
import { LEDGER_MSG, canUseLedger, kindWriteError, needError } from "../src/tablehub/lib/tenant";
import { LEDGER_DENIED_MSG, LEDGER_ROUTES, canViewLedger, isLedgerRoute, roleCanViewLedger } from "../src/tablehub/lib/ledgerAccess";
import { NAV, navAllowed } from "../src/tablehub/lib/nav";
import { canDeleteRecord } from "../src/tablehub/lib/audit";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const STORES = ["black", "daewoon", "saebyeok", "matignon"];
const ROLES: Role[] = ["staff", "manager", "owner", "master", "guest"];

test("권한표: ledger 권한은 대표(owner·master)만 — 매니저·직원·게스트는 false", () => {
  assert.equal(canOf("owner").ledger, true);
  assert.equal(canOf("master").ledger, true);
  for (const r of ["manager", "staff", "guest"] as Role[]) assert.equal(canOf(r).ledger, false, r);
  assert.equal(canUseLedger("owner"), true);
  assert.equal(canUseLedger("master"), true);
  for (const r of ["manager", "staff", "guest", "", null, undefined]) assert.equal(canUseLedger(r), false, String(r));
  // needError("ledger")·kindWriteError 의 안내 문구는 「대표 권한만 열람할 수 있습니다.」로 통일
  assert.equal(LEDGER_MSG, "대표 권한만 열람할 수 있습니다.");
  assert.equal(needError("manager", "ledger"), LEDGER_MSG);
  assert.equal(needError("staff", "ledger"), LEDGER_MSG);
  assert.equal(needError("owner", "ledger"), null);
  assert.equal(needError("master", "ledger"), null);
  assert.equal(LEDGER_DENIED_MSG, "대표 권한만 열람할 수 있습니다.");
});

test("장부 기록 종류(LEDGER_KINDS)는 대표가 아니면 부트스트랩에서 한 줄도 내려가지 않는다", () => {
  assert.deepEqual([...LEDGER_KINDS], ["tx", "fixed", "batch", "template", "vendor", "cashcount", "posmonth", "poshourly"]);
  for (const r of ["staff", "manager", "guest"] as Role[]) {
    for (const k of LEDGER_KINDS) assert.ok(hiddenKindsFor(r).includes(k), `${r} 에게 ${k} 를 내려보내지 않는다`);
  }
  for (const r of ["owner", "master"] as Role[]) assert.deepEqual(hiddenKindsFor(r), []);
  // 장부 기록 쓰기(저장·수정·삭제)도 대표만
  for (const k of LEDGER_KINDS) {
    for (const r of ["staff", "manager", "guest"] as Role[]) assert.equal(kindWriteError(r, k), LEDGER_MSG, `${r} ${k}`);
    for (const r of ["owner", "master"] as Role[]) assert.equal(kindWriteError(r, k), null, `${r} ${k}`);
  }
  // 장부 밖 기록은 기존 권한 그대로(예: 예약은 직원도 쓴다)
  assert.equal(kindWriteError("staff", "reservation"), null);
  assert.equal(kindWriteError("manager", "staff"), null);
  // tx 삭제는 대표만
  assert.equal(canDeleteRecord("staff", "tx"), false);
  assert.equal(canDeleteRecord("manager", "tx"), false);
  assert.equal(canDeleteRecord("owner", "tx"), true);
  assert.equal(canDeleteRecord("master", "tx"), true);
});

test("화면 접근 규칙: owner·master 만 허용, 체험 모드(demo)는 예시 데이터라 허용", () => {
  assert.equal(roleCanViewLedger("owner"), true);
  assert.equal(roleCanViewLedger("master"), true);
  for (const r of ["manager", "staff", "guest"]) assert.equal(roleCanViewLedger(r), false, r);
  assert.equal(canViewLedger("manager", "live"), false);
  assert.equal(canViewLedger("staff", "live"), false);
  assert.equal(canViewLedger("owner", "live"), true);
  assert.equal(canViewLedger("master", "live"), true);
  assert.equal(canViewLedger("guest", "demo"), true); // 로그인 전 체험(샘플 데이터)
  assert.equal(canViewLedger("manager", "demo"), true);
  // 장부 전용 경로
  assert.deepEqual([...LEDGER_ROUTES], ["/tablehub/ledger", "/tablehub/pnl", "/tablehub/report", "/tablehub/analysis"]);
  for (const p of ["/tablehub/ledger", "/tablehub/ledger?close=2026-12-29", "/tablehub/pnl", "/tablehub/report", "/tablehub/analysis?tab=posmonth"]) assert.equal(isLedgerRoute(p), true, p);
  for (const p of ["/tablehub", "/tablehub/reservations", "/tablehub/attendance", "/tablehub/staff", "/tablehub/ledger2"]) assert.equal(isLedgerRoute(p), false, p);
});

test("메뉴(NAV): 장부·손익·매출 분석은 대표(owner·master)에게만 보이고 매니저·직원에게는 숨는다", () => {
  const ledger = NAV.find((n) => n.href === "/tablehub/ledger")!;
  const pnl = NAV.find((n) => n.href === "/tablehub/pnl")!;
  const analysis = NAV.find((n) => n.href === "/tablehub/analysis")!;
  for (const n of [ledger, pnl, analysis]) assert.equal(n.need, "ledger", n.href);
  for (const r of ["owner", "master"] as Role[]) for (const n of [ledger, pnl, analysis]) assert.equal(navAllowed(n, r, STORES, canOf(r)), true, `${r} ${n.href}`);
  for (const r of ["manager", "staff", "guest"] as Role[]) for (const n of [ledger, pnl, analysis]) assert.equal(navAllowed(n, r, STORES, canOf(r)), false, `${r} ${n.href}`);
  // 다른 메뉴는 그대로 남는다
  for (const href of ["/tablehub", "/tablehub/reservations", "/tablehub/attendance", "/tablehub/inventory", "/tablehub/closing"]) {
    const n = NAV.find((x) => x.href === href)!;
    for (const r of ROLES) assert.equal(navAllowed(n, r, STORES, canOf(r)), true, `${r} ${href}`);
  }
});

test("모바일 하단 탭·사이드바·전체 메뉴: 하단 「장부」 탭은 「마케팅」으로 바뀌고, 매출분석 탭만 대표 권한으로 남는다", () => {
  const nav = src("../src/tablehub/components/MobileNav.tsx");
  // 2026-12-29 대표 지시 「하단 장부 마케팅으로 변경」 — 하단 탭에서 장부를 뺐고(사이드바·전체 메뉴의 NAV 에는 대표 전용으로 그대로),
  // 2번째 탭은 모든 구성원용 마케팅 체크리스트(/tablehub/marketing/checklist)다.
  assert.ok(!nav.includes('label: "장부"'));
  assert.ok(!nav.includes('"/tablehub/ledger"'));
  assert.ok(nav.includes('{ href: "/tablehub/marketing/checklist", label: "마케팅", icon: ICON.mega, on: isOn(path, "/tablehub/marketing") },'));
  const mktLine = nav.split("\n").find((l) => l.includes('label: "마케팅"'))!;
  assert.ok(!mktLine.includes("canLedger"), "마케팅 탭은 대표·매니저·직원 모두에게 보인다");
  assert.ok(nav.includes("const canLedger = th.can.ledger;"));
  assert.ok(nav.includes("...(canLedger ? [{ href: \"/tablehub/analysis\", label: \"매출분석\""));
  assert.ok(nav.includes("th-tabbar-few")); // 대표 외: 남은 탭(홈·마케팅·사진 촬영·출퇴근) 4칸으로 펼침
  const css = src("../src/app/tablehub/tablehub.css");
  assert.ok(css.includes(".th-tabbar.th-tabbar-few"));
  assert.ok(css.includes(".th-tabbar.th-tabbar-few { grid-template-columns:repeat(4,minmax(0,1fr)); }"));
  // 사이드바·시트 모두 NAV 를 navAllowed 로 걸러 그린다 → 장부(need: ledger)는 대표에게만
  const shell = src("../src/tablehub/components/Shell.tsx");
  assert.ok(shell.includes("const NAV = ALL_NAV.filter((n) => navAllowed(n, th.role, th.stores, th.can));"));
  assert.ok(nav.includes("NAV.filter((n) => navAllowed(n, th.role, th.stores, th.can))"));
});

test("장부 전용 화면 4곳은 대표가 아니면 「대표 권한만 열람할 수 있습니다」 안내로 차단한다", () => {
  const guard = src("../src/tablehub/components/LedgerOnly.tsx");
  assert.ok(guard.includes("대표 권한만 열람할 수 있습니다"));
  assert.ok(guard.includes("canViewLedger(th.role, th.mode, th.can.ledger)"));
  assert.ok(guard.includes("<LedgerLocked />"));
  assert.ok(guard.includes("data-ledger-locked"));
  for (const p of ["ledger", "pnl", "report", "analysis"]) {
    const page = src(`../src/app/tablehub/${p}/page.tsx`);
    assert.ok(page.includes("LedgerOnly"), `${p} 페이지에 LedgerOnly 가드`);
    assert.ok(/export default function \w+\(\) \{ return <LedgerOnly>/.test(page), `${p} 기본 내보내기를 LedgerOnly 로 감쌌다`);
  }
  // 장부 화면의 삭제 권한 표시는 역할 기준 그대로(장부 권한을 받은 매니저도 삭제는 못 한다)
  const ledger = src("../src/app/tablehub/ledger/page.tsx");
  assert.ok(ledger.includes('const canDeleteTx = canDeleteRecord(th.role, "tx");'));
  assert.equal(ledger.includes("const canDeleteTx = th.can.staff;"), false);
});

test("서버(Server Action) 경계: 장부 조회·수정·삭제·가져오기·AI 읽기를 대표만 허용하고 403 상태를 돌려준다", () => {
  const a = src("../src/tablehub/server/actions.ts");
  // 403 Forbidden 상태 부착
  assert.ok(a.includes("function forbidden(message: string): Error & { status: number }"));
  assert.ok(a.includes("const st = (e as { status?: number })?.status;"));
  assert.ok(a.includes("if (isLedgerKind(kind) && !canOf(w.role, w.ledger).ledger) throw forbidden(LEDGER_MSG);"));
  // 부트스트랩: 장부 기록은 hiddenKindsFor 로 빠진다
  assert.ok(a.includes("visibleRecordsFor({ role: w.role, stores: w.stores, name: w.name, memberId: w.memberId, ledger: w.ledger }, await loadAll(hiddenKindsFor(w.role, w.ledger)))"));
  // thSave·thRemove·thUpdateTx·thImport 모두 needKind/checkRecord 를 거친다
  const block = (name: string) => { const s = a.indexOf(`export async function ${name}(`); const n = a.indexOf("\nexport ", s + 1); return a.slice(s, n < 0 ? undefined : n); };
  assert.ok(block("thSave").includes("records.forEach((r) => checkRecord(r, w))"));
  assert.ok(block("thRemove").includes("needKind(w, r.kind)"));
  assert.ok(block("thUpdateTx").includes('needKind(w, "tx")'));
  assert.ok(block("thImport").includes("records.forEach((r) => checkRecord(r, w))"));
  // 가져오기 되돌리기(장부 삭제)는 대표만
  assert.ok(block("thUndoBatch").includes("if (!canOf(w.role).ledger) throw forbidden(LEDGER_MSG);"));
  assert.equal(block("thUndoBatch").includes("canOf(w.role).staff"), false);
  // 영수증·매출 영수증 AI 읽기, 거래 문자 파싱, 알림톡 미리보기(장부 숫자 포함)
  assert.ok(block("thReadReceipt").includes('requireLive("ledger")'));
  assert.ok(block("thReadSalesReceipt").includes('requireLive("ledger")'));
  assert.ok(block("thAiText").includes('if (task === "tx" && !canOf(w.role, w.ledger).ledger) throw forbidden(LEDGER_MSG);'));
  assert.ok(block("thAlimtalkDryRun").includes('requireLive("ledger")'));
  // 감사 로그는 기존대로 대표 이상(settings)
  assert.ok(block("thAuditLog").includes('requireLive("settings")'));
});

test("홈·마감·사진 촬영·채널·설정·알림톡: 대표가 아니면 장부 숫자·링크를 그리지 않는다", () => {
  const home = src("../src/app/tablehub/page.tsx");
  assert.ok(home.includes("const canLedger = th.can.ledger;"));
  assert.ok(home.includes("{canLedger ? <HomeSnapshot {...snapshot} /> : <LedgerLocked"));
  assert.ok(home.includes("{canLedger && <ClosingReceiptTrigger />}"));
  assert.ok(home.includes("{canLedger && <RedpenDiagnosticTrigger />}"));
  assert.ok(home.includes("{canLedger && <PosMonthSummaryCard />}"));
  assert.ok(home.includes("{canLedger && <Link className=\"th-btn pri\" href=\"/tablehub/ledger?import=1\">매출 가져오기</Link>}"));
  // 대표 KPI(총 매출·총 비용·영업이익)와 차트·매장 카드도 canLedger 안에만 있다
  assert.ok(home.includes("{canLedger && (<>\n        <Kpi lead icon={ICON.wallet} label=\"총 매출\""));
  assert.ok(home.includes("{canLedger && (\n      <div className=\"th-grid c2\">\n        <div className=\"th-card\">\n          <div className=\"th-cardhead\"><div><h2>매출 흐름</h2>"));
  assert.ok(home.includes("{canLedger && (<>\n      <div className=\"th-sectitle\"><h2>우리 매장"));
  // 홈의 오늘 할 일·오늘 예약은 누구나 그대로 본다
  assert.ok(home.includes("<h2>오늘의 할 일</h2>") && home.includes("<h2>오늘 예약</h2>"));

  const closing = src("../src/app/tablehub/closing/page.tsx");
  assert.ok(closing.includes("... (canLedger ? [") || closing.includes("...(canLedger ? ["));
  assert.ok(closing.includes("{canLedger && (\n      <div className=\"th-card th-rcp-promo\">"));

  const photo = src("../src/tablehub/components/PhotoSheet.tsx");
  assert.ok(photo.includes("const targets = PHOTO_TARGETS.filter((t) => th.can.ledger || !t.href.startsWith(\"/tablehub/ledger\"));"));

  const channels = src("../src/app/tablehub/channels/page.tsx");
  assert.ok(channels.includes("const canLedger = th.can.ledger;"));
  assert.ok(channels.includes("{canLedger && <button className=\"th-btn pri\" onClick={() => setOpen(true)}>파일 가져오기</button>}"));
  assert.ok(channels.includes("{canLedger && open && <ImportWizard onClose={() => setOpen(false)} />}"));

  const settings = src("../src/app/tablehub/settings/page.tsx");
  assert.ok(settings.includes("{th.can.ledger && (\n      <div className=\"th-card\">\n        <div className=\"th-cardhead\"><h2>저장된 가져오기 양식</h2>"));

  const alim = src("../src/tablehub/components/AlimtalkPanel.tsx");
  assert.ok(alim.includes("{!th.can.ledger ? ("));
  assert.ok(alim.includes("알림톡 미리보기와 발송 페이로드는 대표 권한만 볼 수 있습니다"));
});
