// 아침 카톡 알림톡 브리핑 (2026-12-26 유료화 2번):
//  · 설정 정규화·검증(기본 미입력·09:00·항목 토글·번호 중복 제거) · 권한(매니저 이상, staff/guest 차단)
//  · 실제 기록(tx·fixed·staff·attendance·shift·compliance·posmonth)으로만 조립 — 데이터 없으면 「기록 없음」/「—」
//  · 어댑터 dry-run 기본 가드(키 미설정 시 네트워크 0회) · 솔라피/알리고 payload · live 요청 모양
//  · 크론 경로·스케줄·문서 체크리스트 존재
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  ALIMTALK_ITEMS, ALIMTALK_TEMPLATE_BODY, ALIMTALK_TIMES, alimtalkPhone, alimtalkSettingsId, buildAlimtalkBriefing,
  buildAlimtalkMessage, maskAlimtalkPhone, normalizeAlimtalkSettings, parseAlimtalkPhones, validateAlimtalkSettings,
} from "../src/tablehub/lib/alimtalk";
import {
  alimtalkConfigFromEnv, alimtalkMissingForLive, buildAlimtalkPayload, isAlimtalkDryRun, sendAlimtalkMessage, type AlimtalkConfig,
} from "../src/tablehub/lib/alimtalkAdapter";
import { addDaysStr } from "../src/tablehub/lib/attendance";
import { buildClosingReceipt } from "../src/tablehub/lib/closingReceipt";
import { canOf, hiddenKindsFor, type AlimtalkItems, type AlimtalkSettings, type Attendance, type ComplianceRecord, type FixedCost, type Shift, type Staff, type Tx } from "../src/tablehub/lib/types";
import { kindWriteError, visibleRecordsFor } from "../src/tablehub/lib/tenant";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const TODAY = "2026-12-27"; // 일요일 · 이번 주(12/21 월 ~ 12/27 일) 진행 중
const YESTERDAY = "2026-12-26";
const ALL_ON: AlimtalkItems = { salesNet: true, compliance: true, weeklyHoliday: true, missingClose: true };

const tx = (p: Partial<Tx> & Pick<Tx, "storeId" | "date" | "type" | "amount">): Tx => ({ id: `tx-${Math.random().toString(36).slice(2)}`, kind: "tx", category: p.type === "매출" ? "매장 매출" : "식자재", ...p }) as Tx;

// ── 1. 설정 정규화·검증 ─────────────────────────────────────────────
test("기본 설정: 꺼짐 · 번호 없음(기본 미입력) · 09:00 · 항목 4개 모두 켬 · id 는 alimtalk-<매장>", () => {
  const s = normalizeAlimtalkSettings("daewoon", null);
  assert.equal(s.id, "alimtalk-daewoon");
  assert.equal(alimtalkSettingsId("daewoon"), "alimtalk-daewoon");
  assert.equal(s.kind, "alimtalk");
  assert.equal(s.storeId, "daewoon");
  assert.equal(s.enabled, false);
  assert.deepEqual(s.phones, []);
  assert.equal(s.time, "09:00");
  assert.deepEqual(s.items, ALL_ON);
  assert.deepEqual([...ALIMTALK_TIMES], ["08:00", "09:00", "10:00"]);
  assert.deepEqual(ALIMTALK_ITEMS.map((i) => i.key), ["salesNet", "compliance", "weeklyHoliday", "missingClose"]);
});

test("설정 정규화: 번호는 숫자만·중복 제거·잘못된 번호 버림, 라벨 기본값(대표/매니저), 시각은 3개 중 하나만", () => {
  const s = normalizeAlimtalkSettings("daewoon", {
    enabled: true,
    phones: [
      { label: "", phone: "010-8861-9468" },
      { label: "대표", phone: "+82 10 8861 9468" }, // 같은 번호 → 중복 제거
      { label: "매니저", phone: "010-1111-2222" },
      { label: "매니저", phone: "123" }, // 너무 짧음 → 버림
      "010-3333-4444" as never, // 문자열 형태도 허용
    ],
    time: "11:00" as never, // 허용되지 않은 시각 → 09:00
    items: { salesNet: false, weeklyHoliday: false } as never,
  });
  assert.equal(s.enabled, true);
  assert.deepEqual(s.phones, [
    { label: "대표", phone: "01088619468" },
    { label: "매니저", phone: "01011112222" },
    { label: "매니저", phone: "01033334444" },
  ]);
  assert.equal(s.time, "09:00");
  assert.deepEqual(s.items, { salesNet: false, compliance: true, weeklyHoliday: false, missingClose: true });
  assert.equal(alimtalkPhone("02-123-4567"), "021234567");
  assert.equal(alimtalkPhone("12"), "");
  assert.equal(maskAlimtalkPhone("01088619468"), "010-****-9468");
  assert.deepEqual(parseAlimtalkPhones("010-1111-2222, 02-123-4567\n01011112222"), ["01011112222", "021234567"]);
});

test("설정 검증: 수신을 켰는데 번호가 없으면 저장 불가, 꺼져 있으면 번호 없어도 통과", () => {
  assert.match(validateAlimtalkSettings({ enabled: true, phones: [] }), /번호/);
  assert.equal(validateAlimtalkSettings({ enabled: false, phones: [] }), "");
  assert.equal(validateAlimtalkSettings({ enabled: true, phones: [{ label: "대표", phone: "01088619468" }] }), "");
  assert.equal(validateAlimtalkSettings(normalizeAlimtalkSettings("daewoon", { enabled: true, phones: [{ label: "대표", phone: "01088619468" }] })), "");
});

// ── 2. 브리핑 조립 — 실제 기록 기준 ──────────────────────────────────
const staffRow: Staff = { id: "st-1", kind: "staff", storeId: "daewoon", name: "김철수", role: "홀", wageType: "시급", wage: 11000, active: true, healthCertExpiry: addDaysStr(TODAY, 3) };
const shiftDays = ["2026-12-21", "2026-12-22", "2026-12-23"];
const shifts: Shift[] = shiftDays.map((date, i) => ({ id: `sh-${i}`, kind: "shift", storeId: "daewoon", staffId: "st-1", date, start: "09:00", end: "18:00", breakMin: 60 }));
const attendance: Attendance[] = shiftDays.map((date, i) => ({
  id: `att-${i}`, kind: "attendance", storeId: "daewoon", staffId: "st-1", staffName: "김철수", date,
  inAt: `${date}T00:00:00.000Z`, outAt: `${date}T09:00:00.000Z`, verify: "검증됨",
}));
const compliance: ComplianceRecord[] = [
  { id: "cmp-daewoon-hygiene-store", kind: "compliance", storeId: "daewoon", docType: "위생교육", expiryDate: addDaysStr(TODAY, -1) },
];
const fixed: FixedCost[] = [{ id: "fx-1", kind: "fixed", storeId: "daewoon", name: "임대료", monthly: 3_100_000, category: "임대료" }];
const txs: Tx[] = [
  tx({ storeId: "daewoon", date: YESTERDAY, type: "매출", channel: "홀", pay: "카드", amount: 800_000, memo: "일 마감 입력" }),
  tx({ storeId: "daewoon", date: YESTERDAY, type: "매출", channel: "배민", pay: "배달앱정산", category: "배달 매출", amount: 300_000, memo: "일 마감 입력" }),
  tx({ storeId: "daewoon", date: YESTERDAY, type: "매입", category: "식자재", amount: 250_000 }),
  // 더블랙: 지난주 토요일(12/19)엔 매출이 있었는데 어제는 없음 → 마감 미제출
  tx({ storeId: "black", date: "2026-12-19", type: "매출", channel: "홀", pay: "카드", amount: 500_000 }),
];

const baseInput = { today: TODAY, txs, fixed, staff: [staffRow], attendance, shifts, compliance, posMonths: [] as never[] };

test("브리핑: 어제 실매출·남은 돈은 마감 영수증과 같은 계산, D-7 보건증·만료 위생교육, 이번 주 예상 주휴수당, 마감 미제출 매장", () => {
  const b = buildAlimtalkBriefing({ ...baseInput, stores: [{ storeId: "daewoon", items: ALL_ON }, { storeId: "black", items: ALL_ON }] });
  assert.equal(b.date, TODAY);
  assert.equal(b.yesterday, YESTERDAY);
  assert.equal(b.dateLabel, "12/27");
  assert.deepEqual(b.sections.map((s) => s.key), ["salesNet", "compliance", "weeklyHoliday", "missingClose"]);

  // 어제 실매출·남은 돈 — buildClosingReceipt 와 같은 숫자
  const ref = buildClosingReceipt({ storeId: "daewoon", date: YESTERDAY, txs, fixed, staff: [staffRow], attendance, shifts });
  assert.ok(ref.hasSales && ref.sales === 1_100_000, "실매출 1,100,000");
  const salesLines = b.sections[0].lines.join("\n");
  assert.ok(salesLines.includes(`대운목장&구도로통닭 실매출 ${ref.sales.toLocaleString("ko-KR")}원`), salesLines);
  assert.ok(salesLines.includes(`남은 돈 ${ref.net.toLocaleString("ko-KR")}원`), salesLines);
  assert.ok(salesLines.includes("더블랙 실매출 기록 없음 · 남은 돈 —"), "기록 없는 매장은 가짜 숫자 금지: " + salesLines);

  // 서류: 보건증 D-3(직원 명부 만료일), 위생교육 만료(1일 지남)
  const cmpLines = b.sections[1].lines.join("\n");
  assert.ok(cmpLines.includes("김철수 보건증 D-3"), cmpLines);
  assert.ok(cmpLines.includes("대운목장&구도로통닭 위생교육 만료 (1일 지남)"), cmpLines);
  assert.equal(b.sections[1].hasData, true);

  // 주휴수당: 주 3일 × 8시간 = 24시간 → (24/40)×8×11,000 = 52,800원, 진행 중(예상)
  const holLines = b.sections[2].lines.join("\n");
  assert.ok(holLines.includes("이번 주 예상 52,800원 · 대상 1명"), holLines);
  assert.ok(holLines.includes("김철수 52,800원"), holLines);
  assert.ok(holLines.includes("진행 중(예상)"), holLines);

  // 마감 미제출: 더블랙만
  const missLines = b.sections[3].lines.join("\n");
  assert.ok(missLines.includes("더블랙 어제(12/26) 마감 미제출"), missLines);
  assert.ok(!missLines.includes("대운목장"), missLines);

  // 전체 문구·템플릿 변수
  assert.ok(b.text.startsWith("[테이블허브] 12/27 아침 브리핑"));
  assert.ok(b.text.includes("▸ 어제 실매출·남은 돈"));
  assert.equal(b.variables["#{날짜}"], "12/27");
  assert.ok(b.variables["#{매출요약}"].includes("대운목장&구도로통닭 실매출"));
  assert.ok(b.variables["#{서류알림}"].includes("김철수 보건증 D-3"));
  assert.ok(b.variables["#{주휴수당}"].includes("52,800원"));
  assert.ok(b.variables["#{미마감}"].includes("더블랙"));
  // 템플릿 초안의 변수와 만든 변수 키가 일치
  for (const key of Object.keys(b.variables)) assert.ok(ALIMTALK_TEMPLATE_BODY.includes(key), key);
});

test("기록이 전혀 없으면 가짜 금액 없이 「기록 없음」·「—」만 — hasData=false", () => {
  const b = buildAlimtalkBriefing({
    today: TODAY, stores: [{ storeId: "daewoon", items: ALL_ON }],
    txs: [], fixed: [], staff: [], attendance: [], shifts: [], compliance: [], posMonths: null,
  });
  assert.equal(b.sections.length, 4);
  assert.equal(b.sections[0].lines[0], "대운목장&구도로통닭 실매출 기록 없음 · 남은 돈 —");
  assert.equal(b.sections[1].lines[0], "기록 없음");
  assert.equal(b.sections[2].lines[0], "기록 없음");
  assert.ok(b.sections[3].lines[0].includes("기록 없음"));
  for (const s of b.sections) assert.equal(s.hasData, false, s.key);
  assert.ok(!/\d+원/.test(b.text), "숫자 금액을 지어내지 않는다: " + b.text);
});

test("포함 항목 토글: 끈 항목은 섹션·변수에서 빠지고 변수 값은 —", () => {
  const b = buildAlimtalkBriefing({
    ...baseInput, stores: [{ storeId: "daewoon", items: { salesNet: true, compliance: false, weeklyHoliday: false, missingClose: false } }],
  });
  assert.deepEqual(b.sections.map((s) => s.key), ["salesNet"]);
  assert.equal(b.variables["#{서류알림}"], "—");
  assert.equal(b.variables["#{주휴수당}"], "—");
  assert.equal(b.variables["#{미마감}"], "—");
  assert.ok(!b.text.includes("보건증"));
  const none = buildAlimtalkBriefing({ ...baseInput, stores: [{ storeId: "daewoon", items: { salesNet: false, compliance: false, weeklyHoliday: false, missingClose: false } }] });
  assert.equal(none.sections.length, 0);
  assert.equal(none.text, "[테이블허브] 12/27 아침 브리핑");
  assert.deepEqual(Object.values(none.variables), ["12/27", "—", "—", "—", "—"]);
});

test("급한 서류가 없으면 「D-7 이내 만료·긴급 서류 없음」, 미제출이 없으면 「어제 마감 미제출 매장 없음」", () => {
  const far: Staff = { ...staffRow, healthCertExpiry: addDaysStr(TODAY, 120) };
  const b = buildAlimtalkBriefing({
    today: TODAY, txs: txs.filter((t) => t.storeId === "daewoon"), fixed, staff: [far], attendance, shifts, compliance: [], posMonths: [],
    stores: [{ storeId: "daewoon", items: ALL_ON }],
  });
  assert.equal(b.sections[1].lines[0], "D-7 이내 만료·긴급 서류 없음");
  assert.equal(b.sections[1].hasData, true);
  assert.equal(b.sections[3].lines[0], "어제 마감 미제출 매장 없음");
});

test("buildAlimtalkMessage: 숫자만 번호 · 템플릿 코드 · 날짜 제목 · 변수 그대로", () => {
  const b = buildAlimtalkBriefing({ ...baseInput, stores: [{ storeId: "daewoon", items: ALL_ON }] });
  const m = buildAlimtalkMessage(b, { to: "010-8861-9468", templateCode: "KA_XXXX" });
  assert.equal(m.to, "01088619468");
  assert.equal(m.templateCode, "KA_XXXX");
  assert.ok(m.title.includes("12/27"));
  assert.deepEqual(m.variables, b.variables);
  assert.equal(m.text, b.text);
});

// ── 3. 발송 어댑터 — dry-run 기본 가드 ──────────────────────────────
const msg = { to: "01088619468", templateCode: "", title: "테이블허브 12/27 아침 브리핑", text: "본문", variables: { "#{날짜}": "12/27" } };
const fullSolapi: AlimtalkConfig = alimtalkConfigFromEnv({
  ALIMTALK_PROVIDER: "solapi", ALIMTALK_API_KEY: "k", ALIMTALK_API_SECRET: "s", ALIMTALK_PF_ID: "PF1", ALIMTALK_TEMPLATE_ID: "KA1", ALIMTALK_SENDER: "02-123-4567",
});
const fullAligo: AlimtalkConfig = alimtalkConfigFromEnv({
  ALIMTALK_PROVIDER: "aligo", ALIMTALK_API_KEY: "k", ALIMTALK_USER_ID: "uid", ALIMTALK_SENDER_KEY: "sk", ALIMTALK_TEMPLATE_ID: "TPL1", ALIMTALK_SENDER: "021234567",
});

test("환경변수: ALIMTALK_* 만 읽는다(기존 SOLAPI_API_KEY 자동 재사용 금지) · 키가 없으면 dry-run", () => {
  const cfg = alimtalkConfigFromEnv({ SOLAPI_API_KEY: "legacy-key", SOLAPI_API_SECRET: "legacy-secret", SMS_FROM: "0212345678" });
  assert.equal(cfg.apiKey, "");
  assert.equal(isAlimtalkDryRun(cfg), true);
  assert.ok(alimtalkMissingForLive(cfg).includes("ALIMTALK_API_KEY"));
  assert.equal(alimtalkConfigFromEnv({}).provider, "solapi");
  assert.equal(alimtalkConfigFromEnv({ ALIMTALK_PROVIDER: "aligo" }).provider, "aligo");
  assert.equal(isAlimtalkDryRun(fullSolapi), false);
  assert.equal(isAlimtalkDryRun(fullAligo), false);
  assert.deepEqual(alimtalkMissingForLive(fullSolapi), []);
  assert.deepEqual(alimtalkMissingForLive(fullAligo), []);
  // 하나라도 비면 dry-run
  assert.ok(alimtalkMissingForLive({ ...fullSolapi, pfId: "" }).includes("ALIMTALK_PF_ID"));
  assert.ok(alimtalkMissingForLive({ ...fullAligo, senderKey: "" }).includes("ALIMTALK_SENDER_KEY"));
  // ALIMTALK_DRY_RUN=1 이면 키가 있어도 발송 안 함
  const forced = alimtalkConfigFromEnv({ ALIMTALK_PROVIDER: "solapi", ALIMTALK_API_KEY: "k", ALIMTALK_API_SECRET: "s", ALIMTALK_PF_ID: "PF1", ALIMTALK_TEMPLATE_ID: "KA1", ALIMTALK_SENDER: "021234567", ALIMTALK_DRY_RUN: "1" });
  assert.equal(forced.dryRunForced, true);
  assert.equal(isAlimtalkDryRun(forced), true);
});

test("dry-run: 키가 없으면 fetch 를 한 번도 부르지 않고 JSON payload 만 돌려준다(솔라피·알리고)", async () => {
  const noNet = (async () => { throw new Error("dry-run 에서 네트워크를 부르면 안 됩니다"); }) as unknown as typeof fetch;
  const orig = console.info; const logs: string[] = []; console.info = (s?: unknown) => { logs.push(String(s)); };
  try {
    const r1 = await sendAlimtalkMessage(msg, alimtalkConfigFromEnv({}), noNet);
    assert.equal(r1.ok, true); assert.equal(r1.dryRun, true); assert.equal(r1.provider, "solapi");
    const body = r1.payload.body as { messages: { to: string; kakaoOptions: { templateId: string; variables: Record<string, string>; disableSms: boolean } }[] };
    assert.equal(body.messages[0].to, "01088619468");
    assert.equal(body.messages[0].kakaoOptions.disableSms, true);
    assert.deepEqual(body.messages[0].kakaoOptions.variables, { "#{날짜}": "12/27" });
    assert.ok(logs[0].startsWith("[tablehub:alimtalk:dry-run]"));
    assert.ok(logs[0].includes("010-****-9468"), "로그에는 번호를 가려 남긴다");
    assert.ok(!logs[0].includes("01088619468"));

    const r2 = await sendAlimtalkMessage(msg, alimtalkConfigFromEnv({ ALIMTALK_PROVIDER: "aligo" }), noNet);
    assert.equal(r2.dryRun, true); assert.equal(r2.provider, "aligo");
    const form = r2.payload.form as Record<string, string>;
    assert.equal(form.receiver_1, "01088619468");
    assert.equal(form.failover, "N");
    assert.equal(form.message_1, "본문");
    // 강제 dry-run 이면 키가 다 있어도 발송하지 않는다
    const r3 = await sendAlimtalkMessage(msg, { ...fullSolapi, dryRunForced: true }, noNet);
    assert.equal(r3.dryRun, true);
  } finally { console.info = orig; }
});

test("live 솔라피: /messages/v4/send-many/detail 로 HMAC 인증 + kakaoOptions(pfId·templateId·variables) 전송(payload 그대로)", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ groupInfo: { groupId: "G-1", count: { registeredSuccess: 1, registeredFailed: 0 } } }), { status: 200 });
  }) as unknown as typeof fetch;
  const r = await sendAlimtalkMessage(msg, fullSolapi, fake);
  assert.equal(r.ok, true); assert.equal(r.dryRun, false); assert.equal(r.messageId, "G-1");
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.endsWith("/messages/v4/send-many/detail"));
  const headers = calls[0].init.headers as Record<string, string>;
  assert.ok(headers.Authorization.startsWith("HMAC-SHA256 apiKey=k, date="));
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.messages[0].to, "01088619468");
  assert.equal(body.messages[0].from, "021234567");
  assert.equal(body.messages[0].kakaoOptions.pfId, "PF1");
  assert.equal(body.messages[0].kakaoOptions.templateId, "KA1");
  assert.equal(body.messages[0].kakaoOptions.variables["#{날짜}"], "12/27");
  assert.equal(body.messages[0].kakaoOptions.disableSms, true);
  // 발송 실패 응답은 ok:false
  const failFetch = (async () => new Response(JSON.stringify({ errorMessage: "잔액 부족" }), { status: 400 })) as unknown as typeof fetch;
  const bad = await sendAlimtalkMessage(msg, fullSolapi, failFetch);
  assert.equal(bad.ok, false); assert.ok(String(bad.error).includes("잔액 부족"));
});

test("live 알리고: kakaoapi.aligo.in/akv10/alimtalk/send/ 로 form(senderkey·tpl_code·receiver_1·message_1) 전송", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ code: 0, message: "성공적으로 전송요청 하였습니다.", info: { mid: 987 } }), { status: 200 });
  }) as unknown as typeof fetch;
  const r = await sendAlimtalkMessage(msg, fullAligo, fake);
  assert.equal(r.ok, true); assert.equal(r.dryRun, false); assert.equal(r.messageId, "987");
  assert.ok(calls[0].url.startsWith("https://kakaoapi.aligo.in/akv10/alimtalk/send/"));
  const form = new URLSearchParams(String(calls[0].init.body));
  assert.equal(form.get("senderkey"), "sk");
  assert.equal(form.get("tpl_code"), "TPL1");
  assert.equal(form.get("receiver_1"), "01088619468");
  assert.equal(form.get("message_1"), "본문");
  assert.equal(form.get("failover"), "N");
  const failFetch = (async () => new Response(JSON.stringify({ code: -99, message: "포인트가 부족합니다." }), { status: 200 })) as unknown as typeof fetch;
  const bad = await sendAlimtalkMessage(msg, fullAligo, failFetch);
  assert.equal(bad.ok, false); assert.ok(String(bad.error).includes("포인트가 부족"));
});

test("buildAlimtalkPayload 는 비밀값(API 키·시크릿·senderkey)을 넣지 않는다", () => {
  const p1 = JSON.stringify(buildAlimtalkPayload(fullSolapi, msg));
  assert.ok(!p1.includes('"k"')); assert.ok(!p1.includes('"s"')); assert.ok(!p1.includes("HMAC"));
  assert.ok(!p1.includes("apiKey")); assert.ok(!p1.includes("apiSecret"));
  const p2 = JSON.stringify(buildAlimtalkPayload(fullAligo, msg));
  assert.ok(!p2.includes('"apikey"')); assert.ok(!p2.includes('"sk"')); assert.ok(!p2.includes("apikey"));
});

// ── 4. 권한 가드 ────────────────────────────────────────────────────
test("권한: staff·guest 는 알림톡 설정 조회·변경 불가(매니저 이상 전용) — hiddenKindsFor·needKind·화면 가드", () => {
  assert.equal(canOf("staff").staff, false);
  assert.equal(canOf("guest").staff, false);
  assert.equal(canOf("manager").staff, true);
  assert.equal(canOf("owner").staff, true);
  assert.equal(canOf("master").staff, true);
  for (const r of ["staff", "guest"] as const) {
    assert.ok(hiddenKindsFor(r).includes("alimtalk"), `${r} 에게 alimtalk 설정을 내려보내지 않는다`);
    assert.ok(hiddenKindsFor(r).includes("staff"));
  }
  assert.deepEqual(hiddenKindsFor("manager"), ["tx", "fixed", "batch", "template", "vendor", "cashcount", "posmonth", "poshourly"]); // 매니저에게도 장부 기록은 내려가지 않는다(2026-12-29  장부 대표 권한 전용)
  assert.deepEqual(hiddenKindsFor("owner"), []);

  // 테넌트 규칙(tenant.ts): 직원은 알림톡 설정을 쓰지 못하고, 부트스트랩 목록에서도 빠진다
  assert.ok(kindWriteError("staff", "alimtalk"));
  assert.ok(kindWriteError("guest", "alimtalk"));
  assert.equal(kindWriteError("manager", "alimtalk"), null);
  assert.equal(kindWriteError("owner", "alimtalk"), null);
  const view = visibleRecordsFor({ role: "staff", stores: ["daewoon"], name: "김직원" }, [
    { id: "alimtalk-daewoon", kind: "alimtalk", storeId: "daewoon", enabled: true, phones: [], time: "09:00", items: ALL_ON } as AlimtalkSettings,
  ]);
  assert.equal(view.length, 0, "직원에게는 알림톡 설정이 내려가지 않는다");
  assert.equal(visibleRecordsFor({ role: "manager", stores: ["daewoon"], name: "박매니저" }, [
    { id: "alimtalk-daewoon", kind: "alimtalk", storeId: "daewoon", enabled: true, phones: [], time: "09:00", items: ALL_ON } as AlimtalkSettings,
  ]).length, 1);
  assert.ok(src("../src/tablehub/lib/tenant.ts").includes('kind === "alimtalk" && !can.staff'));

  const actions = src("../src/tablehub/server/actions.ts");
  assert.ok(actions.includes('if (kind === "alimtalk" && !can.staff) throw new Error(NEED_MSG.staff);'));
  assert.ok(actions.includes("export async function thAlimtalkDryRun"));
  assert.ok(actions.includes("requireLive(\"staff\")"));
  // 알림톡 dry-run 미리보기는 어제 매출(장부)을 읽으므로 대표 권한만(2026-12-29)
  const dry = actions.slice(actions.indexOf("export async function thAlimtalkDryRun"), actions.indexOf("// ── 예약 접수 문자"));
  assert.ok(dry.includes("requireLive(\"ledger\")"));
  assert.ok(actions.includes("dryRunForced: true"), "dry-run 미리보기는 강제 dry-run 이라 절대 외부로 보내지 않는다");

  const panel = src("../src/tablehub/components/AlimtalkPanel.tsx");
  assert.ok(panel.includes("if (!th.can.staff)"));
  assert.ok(panel.indexOf("if (!th.can.staff)") < panel.indexOf("<AlimtalkClient"));
  assert.ok(panel.includes("매니저 이상"));
  const settingsPage = src("../src/app/tablehub/settings/page.tsx");
  assert.ok(settingsPage.includes("import { AlimtalkPanel } from \"@th/components/AlimtalkPanel\""));
  assert.ok(settingsPage.includes("\"카톡 알림톡\""));
  assert.ok(settingsPage.includes("t === \"alimtalk\""));
  assert.ok(settingsPage.includes("<AlimtalkPanel />"));
  const typesSrc = src("../src/tablehub/lib/types.ts");
  assert.ok(typesSrc.includes("export interface AlimtalkSettings"));
  assert.ok(typesSrc.includes("export function hiddenKindsFor(role: Role, ledgerGrant?: boolean): Kind[]"));
});

// ── 5. 크론·설정·문서 ───────────────────────────────────────────────
test("크론 엔드포인트: CRON_SECRET 인증 · 슬롯(KST) 일치 · dry-run 가드 · vercel.json 스케줄", () => {
  const route = src("../src/app/api/cron/tablehub-alimtalk/route.ts");
  assert.ok(route.includes("process.env.CRON_SECRET"));
  assert.ok(route.includes("authorization") && route.includes("Bearer ${secret}"));
  assert.ok(route.includes("isAlimtalkDryRun(cfg)"));
  assert.ok(route.includes("sendAlimtalkMessage(msg, cfg)"));
  assert.ok(route.includes("s.time === slot"));
  assert.ok(route.includes("dryRun: isAlimtalkDryRun(cfg)"));
  assert.ok(route.includes("maskAlimtalkPhone"));
  const vercel = JSON.parse(src("../vercel.json")) as { crons: { path: string; schedule: string }[] };
  const cron = vercel.crons.find((c) => c.path === "/api/cron/tablehub-alimtalk");
  assert.ok(cron, "vercel.json 에 알림톡 크론 등록");
  assert.equal(cron!.schedule, "0 23,0,1 * * *"); // UTC 23·0·1시 = KST 08·09·10시
});

test("체크리스트 문서: 확인일·공식 단가(솔라피 13원/알리고 6.5원)·비즈니스 채널 인증·템플릿 심사·출처", () => {
  assert.ok(existsSync(new URL("../docs/tablehub-alimtalk-checklist.md", import.meta.url)));
  const doc = src("../docs/tablehub-alimtalk-checklist.md");
  for (const k of ["2026-12-26", "13원", "6.5원", "VAT 별도", "비즈니스 채널", "템플릿 심사", "검수", "영업일", "solapi.com", "aligo.in", "kakaobusiness.gitbook.io", "ALIMTALK_API_KEY", "dry-run"]) {
    assert.ok(doc.includes(k), `문서에 ${k} 포함`);
  }
  // 브리핑 조립 코드에 금액 하드코딩이 없어야 한다(가짜 금액 금지)
  const lib = src("../src/tablehub/lib/alimtalk.ts");
  assert.ok(!/\d{1,3}(,\d{3})+원/.test(lib), "하드코딩된 금액 없음");
  assert.ok(!/\d{1,3}(,\d{3})+\s*원/.test(lib));
  // CSS: 카톡 말풍선 미리보기 스타일
  const css = src("../src/app/tablehub/tablehub.css");
  for (const k of [".th-alim-phone", ".th-alim-bubble", ".th-alim-sec", ".th-alim-line", ".th-alim-item", ".th-alim-addrow", ".th-alim-topform", ".th-alim-chip"]) assert.ok(css.includes(k), k);
});
