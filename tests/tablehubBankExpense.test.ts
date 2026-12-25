import { test } from "node:test";
import assert from "node:assert/strict";
import { findHeaderRow, headersOf, guessMapping, normalizeRows, dedupKeyChunks, DEDUP_KEY_CHUNK, type Grid } from "../src/tablehub/lib/importer";
import { BANK_EXPENSE_CATEGORIES, BANK_EXPENSE_CATEGORY_NAMES, suggestExpenseCategory, isSeparatedCategory } from "../src/tablehub/lib/bankExpense";

// 가명 샘플 — 은행 출금·입금이 한 열씩 나뉜 파일(기업은행 인터넷뱅킹 내보내기 형태)
const bank: Grid = [
  ["거래내역서"],
  ["조회기간", "2026-01-01 ~ 2026-12-31"],
  [],
  ["거래일시", "출금금액", "입금금액", "잔액", "거래내용", "보내는분", "받는분"],
  ["2026-03-04 15:06", "1,132,800", "-", "9,000,000", "한우 납품", "", "가나한우(주)"],
  ["2026-03-05 09:10", "-", "3,000,000", "12,000,000", "카드정산", "카드사", ""],
  ["2026-03-05 14:13", "550,000", "-", "11,450,000", "4대보험료", "", "가나보험"],
  ["2026-03-06 10:00", "64,900", "-", "11,385,100", "캐치테이블 예약앱", "", "가나페이"],
  ["2026-03-07 11:00", "240,000", "-", "11,145,100", "주방 냉장고 수리", "", "가나주방"],
  ["2026-03-08 12:00", "1,200,000", "-", "9,945,100", "대출이자", "", "가나캐피탈"],
];

test("은행 출금 파일: 입금금액 열을 따로 매핑하고 거래일시의 시각을 읽는다", () => {
  const hr = findHeaderRow(bank);
  assert.equal(hr, 3);
  const map = guessMapping(headersOf(bank, hr), "tx-expense");
  assert.equal(map.date, "거래일시");
  assert.equal(map.amount, "출금금액");
  assert.equal(map.deposit, "입금금액");
  assert.equal(map.memo, "거래내용");
  assert.equal(map.vendor, "받는분");
});

test("은행 출금 파일: 입금 거래는 오류로 빼고, 출금 행은 키워드로 분류를 제안한다", () => {
  const hr = findHeaderRow(bank);
  const rows = normalizeRows(bank, hr, { target: "tx-expense", storeId: "daewoon", mapping: guessMapping(headersOf(bank, hr), "tx-expense"), baseYear: 2026 });
  assert.equal(rows.length, 6);
  const dep = rows[1];
  assert.equal(dep.ok, false);
  assert.equal(dep.error, "입금 거래(지출 아님)");
  const ok = rows.filter((r) => r.ok);
  assert.equal(ok.length, 5);
  assert.deepEqual(ok.map((r) => r.category), ["식자재/주류", "세금/4대보험", "마케팅/플랫폼", "소모품/수선", "대출원리금/이자"]);
  assert.equal(ok[0].time, "15:06");
  assert.equal(ok[0].amount, 1132800);
});

test("분류 열이 있으면 파일의 분류를 그대로 쓴다 (자동 분류로 덮지 않는다)", () => {
  const g: Grid = [
    ["거래일시", "시각", "거래처", "금액", "분류", "메모", "거래번호"],
    ["2026-03-04", "15:06", "가나한우(주)", 1132800, "임대료/관리비", "직접 지정", "TEST-0001"],
  ];
  const map = guessMapping(headersOf(g, 0), "tx-expense");
  assert.equal(map.category, "분류");
  const rows = normalizeRows(g, 0, { target: "tx-expense", storeId: "daewoon", mapping: map, baseYear: 2026 });
  assert.equal(rows[0].ok, true);
  assert.equal(rows[0].category, "임대료/관리비");
  assert.equal(rows[0].orderNo, "TEST-0001");
  assert.ok(rows[0].dedupKey.includes("TEST-0001"));
});

test("은행 출금 자동 분류 규칙: 분리 항목과 영업지출을 구분한다", () => {
  assert.equal(suggestExpenseCategory("가나한우(주)", "한우 납품"), "식자재/주류");
  assert.equal(suggestExpenseCategory("가나상사", "6월 급여"), "인건비/급여");
  assert.equal(suggestExpenseCategory("가나빌딩", "임대료"), "임대료/관리비");
  assert.equal(suggestExpenseCategory("한국전력", "전기요금"), "공과금/통신/렌탈");
  assert.equal(suggestExpenseCategory("가나보험", "4대보험료"), "세금/4대보험");
  assert.equal(suggestExpenseCategory("가나에이전시", "릴스 마케팅"), "마케팅/플랫폼");
  assert.equal(suggestExpenseCategory("쿠팡(주)", "주방 소모품"), "소모품/수선");
  assert.equal(suggestExpenseCategory("가나캐피탈", "대출이자"), "대출원리금/이자");
  assert.equal(suggestExpenseCategory("가나법인", "가수금 반환"), "계좌간/내부이체");
  assert.equal(suggestExpenseCategory("아무개", ""), "");
  assert.equal(BANK_EXPENSE_CATEGORY_NAMES.length, 13);
  assert.equal(BANK_EXPENSE_CATEGORIES.filter((c) => c.kind === "영업").length, 9);
  assert.equal(isSeparatedCategory("대출원리금/이자"), true);
  assert.equal(isSeparatedCategory("식자재/주류"), false);
});

test("대량(1,025행) 은행 출금 가져오기: 전부 정상·고유키 유일·중복키 조회는 100개씩 나눈다", () => {
  const g: Grid = [["거래일시", "시각", "거래처", "금액", "분류", "메모", "거래번호"]];
  for (let i = 0; i < 1025; i++) {
    const d = new Date(Date.UTC(2026, 0, 1 + Math.floor(i / 3)));
    const date = d.toISOString().slice(0, 10);
    const time = `${String(9 + (i % 10)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`;
    g.push([date, time, "가나거래처", 1000 + i, "기타 영업지출", "샘플 메모", `IBK-${date.replace(/-/g, "")}-${time.replace(":", "")}-${1000 + i}`]);
  }
  const rows = normalizeRows(g, 0, { target: "tx-expense", storeId: "daewoon", mapping: guessMapping(headersOf(g, 0), "tx-expense"), baseYear: 2026 });
  assert.equal(rows.length, 1025);
  assert.ok(rows.every((r) => r.ok));
  assert.equal(new Set(rows.map((r) => r.dedupKey)).size, 1025);
  const keys = rows.map((r) => r.dedupKey);
  const chunks = dedupKeyChunks(keys);
  assert.equal(DEDUP_KEY_CHUNK, 100);
  assert.equal(chunks.length, Math.ceil(1025 / 100));
  assert.ok(chunks.every((c) => c.length <= 100));
  // 한 청크를 .in() 질의 문자열로 만들었을 때 URL 길이가 안전 범위(8KB) 안에 든다
  const q = `dedup_key=in.(${chunks[0].map((k) => `"${k}"`).join(",")})`;
  assert.ok(encodeURIComponent(q).length < 8000, `chunk query too long: ${encodeURIComponent(q).length}`);
});

test("가져오기 미리보기·안내: 은행 지출은 분류 열과 입금 제외 안내를 보여 준다", async () => {
  const { readFileSync } = await import("node:fs");
  const iw = readFileSync(new URL("../src/tablehub/components/ImportWizard.tsx", import.meta.url), "utf8");
  assert.ok(iw.includes('target === "tx-expense" && <th>분류</th>'));
  assert.ok(iw.includes('target === "tx-expense" && <td>{r.category || "기타"}</td>'));
  assert.ok(iw.includes("분류 열이 없으면 거래처·메모 키워드로 분류를 자동 제안합니다"));
  assert.ok(iw.includes("입금 거래(지출 아님)"));
  const actions = readFileSync(new URL("../src/tablehub/server/actions.ts", import.meta.url), "utf8");
  assert.ok(actions.includes("dedupKeyChunks(keys)"));
});
