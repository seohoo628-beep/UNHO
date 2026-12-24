// 테이블허브 QA 개선(2026-12-24): 구글 로그인 토큰, 주소·이메일 확인, 계정 정리 안내, 품목형 매입, 포스 CSV, 문자 실패 안내.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAddress, emailTypo, reviewAccounts } from "../src/tablehub/lib/validate";
import { groupPurchases, markDuplicates, normalizeRows, purchaseGroupKey, guessMapping, headersOf, findHeaderRow, PURCHASE_TEMPLATE, type Grid } from "../src/tablehub/lib/importer";
import { parseCsv, posSalesFromGrid, posVendorOf, normalizePosSales } from "../src/tablehub/lib/pos";
import { profileOf, makeSignupToken, readSignupToken } from "../src/tablehub/server/google";
import { explainSmsFailures } from "../src/lib/sms";

test("주소: 시·구가 빠진 주소를 잡는다", () => {
  const bad = checkAddress("서울특별시 올림픽로 269 롯데캐슬골드");
  assert.equal(bad.ok, false);
  assert.ok(bad.problems.some((p) => p.includes("구·군")));
  assert.equal(checkAddress("서울특별시 송파구 올림픽로 269 롯데캐슬골드").ok, true);
  assert.equal(checkAddress("경기도 성남시 분당구 판교역로 166").ok, true);
  assert.equal(checkAddress("세종특별자치시 한누리대로 2130").ok, true);
  assert.equal(checkAddress("269, 올림픽로, 잠실동, 송파구, 서울특별시, 05551").ok, true);
  assert.ok(checkAddress("올림픽로 269").problems.some((p) => p.includes("시·도")));
  assert.ok(checkAddress("경기도 판교역로 166").problems.some((p) => p.includes("시·군")));
});

test("이메일 도메인 오타 안내", () => {
  assert.match(emailTypo("user1@nave.com"), /naver\.com/);
  assert.equal(emailTypo("user1b@naver.com"), "");
  assert.match(emailTypo("a@gmial.com"), /gmail\.com/);
});

test("계정 정리 안내: 오타 도메인·같은 이름·공용 계정, 삭제는 하지 않는다", () => {
  const list = [
    { id: "1", name: "홍길동", email: "user1@nave.com", status: "approved" },
    { id: "2", name: "홍길동", email: "user1b@naver.com", status: "pending" },
    { id: "3", name: "테스트_사무실", email: "sbj@example.com", status: "approved" },
    { id: "4", name: "김정상", email: "ok@naver.com", status: "approved" },
  ];
  const r = reviewAccounts(list);
  const by = Object.fromEntries(r.map((x) => [x.id, x.reasons.join(" ")]));
  assert.match(by["1"], /오타/); assert.match(by["1"], /같은 이름/);
  assert.match(by["2"], /같은 이름/);
  assert.match(by["3"], /공용 계정/);
  assert.equal(by["4"], undefined);
  assert.equal(list.length, 4); // 목록은 그대로
});

test("품목형 매입: 양식 그대로 읽고 거래처·일자별로 묶고, 다시 올리면 중복", () => {
  const grid: Grid = [...PURCHASE_TEMPLATE, ["2026-12-24", "다른상회", "대파", "", "단", 3000, 9000, "", "", ""], ["2026-12-24", "", "양파", 1, "", 100, 100, "", "", ""]];
  const hr = findHeaderRow(grid);
  const mapping = guessMapping(headersOf(grid, hr), "tx-purchase");
  assert.equal(mapping.item, "품목"); assert.equal(mapping.unitPrice, "단가"); assert.equal(mapping.vendor, "거래처");
  const rows = normalizeRows(grid, hr, { target: "tx-purchase", storeId: "daeun" as never, mapping, baseYear: 2026 });
  assert.equal(rows.filter((r) => r.ok).length, 3);
  assert.equal(rows.find((r) => r.item === "양파")?.error, "거래처가 없습니다");
  const pa = rows.find((r) => r.item === "대파")!;
  assert.equal(pa.qty, 3); // 수량이 비면 금액÷단가
  const groups = groupPurchases(rows.filter((r) => r.ok));
  assert.equal(groups.length, 2);
  const g = groups.find((x) => x.vendor === "예시상회")!;
  assert.equal(g.total, 260000); assert.equal(g.lines.length, 2);
  const keys = new Set(rows.map((r) => r.dedupKey));
  assert.equal(markDuplicates(rows, keys).filter((r) => r.duplicate).length, 3);
  assert.equal(purchaseGroupKey("daeun", g.lines.map((r) => r.dedupKey)), purchaseGroupKey("daeun", [...g.lines].reverse().map((r) => r.dedupKey)));
});

test("포스 CSV: 메뉴 줄을 영수증 한 건으로 합치고, 번호 없는 줄은 자동 번호", () => {
  const csv = "\uFEFF판매일자,판매시간,영수증번호,메뉴명,수량,판매금액,결제수단\n2026-12-23,18:10,A1,삼겹살,2,36000,카드\n2026-12-23,18:10,A1,\"소주, 참이슬\",1,5000,카드\n2026-12-23,19:00,A2,목살,1,16000,현금\n합계,,,,,57000,\n";
  const grid = parseCsv(csv);
  assert.equal(grid[2][3], "소주, 참이슬");
  const { sales } = posSalesFromGrid(grid, "daeun" as never, 2026);
  assert.equal(sales.length, 2);
  const a1 = sales.find((s) => s.receiptNo === "A1")!;
  assert.equal(a1.amount, 41000);
  assert.equal((a1.items as unknown[]).length, 2);
  const n = normalizePosSales("daeun" as never, sales);
  assert.equal(n.txs.length, 2); assert.equal(n.menus.length, 3); assert.equal(n.errors.length, 0);
  const auto = posSalesFromGrid(parseCsv("일자,금액\n2026-12-23,10000\n"), "daeun" as never, 2026).sales;
  assert.match(String(auto[0].receiptNo), /^auto-2026-12-23/);
  assert.equal(posVendorOf("OKPOS"), "okpos"); assert.equal(posVendorOf("토스플레이스"), "tossplace"); assert.equal(posVendorOf("모름"), "etc");
});

test("구글 id_token 확인과 가입 신청 쿠키", () => {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Date.UTC(2026, 11, 24);
  const tok = (p: object) => `${enc({ alg: "RS256" })}.${enc(p)}.sig`;
  const good = { iss: "https://accounts.google.com", aud: "cid", exp: now / 1000 + 600, email: "Kim@Gmail.com", email_verified: true, name: "김", sub: "123" };
  assert.deepEqual(profileOf(tok(good), "cid", now), { email: "kim@gmail.com", name: "김", sub: "123" });
  assert.throws(() => profileOf(tok({ ...good, aud: "other" }), "cid", now), /다른 앱/);
  assert.throws(() => profileOf(tok({ ...good, email_verified: false }), "cid", now), /이메일 인증/);
  assert.throws(() => profileOf(tok({ ...good, exp: now / 1000 - 1 }), "cid", now), /만료/);
  const t = makeSignupToken("kim@gmail.com", "김", now, "k");
  assert.deepEqual(readSignupToken(t, now + 60000, "k"), { email: "kim@gmail.com", name: "김" });
  assert.equal(readSignupToken(t, now + 31 * 60000, "k"), null);
  assert.equal(readSignupToken(t.replace(/.$/, (c) => (c === "A" ? "B" : "A")), now, "k"), null);
  assert.equal(readSignupToken(t, now, "other"), null);
});

test("문자 실패 안내: 솔라피 사유를 그대로 묶어 보여 주고, 발신=수신이면 짚는다", () => {
  const msg = explainSmsFailures(Array.from({ length: 16 }, () => ({ to: "01012345678", code: "1062", reason: "발신번호 미등록" })), "010-1234-5678");
  assert.match(msg, /접수 거부/); assert.match(msg, /16건/); assert.match(msg, /코드 1062/); assert.match(msg, /같습니다/);
  assert.doesNotMatch(msg, /12345678/); // 번호는 가린다
});
