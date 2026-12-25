// 테이블허브 영수증 사진 원탭 매출 입력(2026-12-25):
// 대운목장&구도로통닭 실제 포스 영수증 3장(186,000 + 207,000 + 330,000 = 723,000) 형식을 읽어 매출로 저장한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeSalesReceipt, salesAmounts, salesCheck, wonOf } from "../src/tablehub/lib/receiptSales";
import { buildCloseTxs, closeAmountsOf, closeKey, closeTotals, isCloseTx, RECEIPT_SALES_MEMO } from "../src/tablehub/lib/close";
import type { Tx } from "../src/tablehub/lib/types";

test("영수증 인식 결과: 사진 속 영수증 3장 합계(723,000원·현금)를 그대로 받는다", () => {
  const r = normalizeSalesReceipt({ date: "2026-09-28", total: "723,000", card: 0, cash: "723,000원", other: "", discount: "0", count: "3", vendor: "대운목장(주)주당의비결", unsure: [] });
  assert.deepEqual(r, { date: "2026-09-28", total: 723000, card: 0, cash: 723000, other: 0, discount: 0, count: 3, vendor: "대운목장(주)주당의비결", unsure: [] });
  // 186,000 + 207,000 + 330,000
  assert.equal(186000 + 207000 + 330000, r.total);
});

test("영수증 인식 결과: 쉼표·원·음수·이상한 날짜·빈 응답을 안전하게 다듬는다", () => {
  assert.equal(wonOf("₩207,000"), 207000); assert.equal(wonOf(-500), 0); assert.equal(wonOf("abc"), 0);
  const r = normalizeSalesReceipt({ date: "2026.09.28", total: 0, card: "500,000", cash: 123000, discount: "-3,000", count: 0, unsure: ["total", "", 3, "cash"] });
  assert.equal(r.date, ""); // YYYY-MM-DD 가 아니면 비운다
  assert.equal(r.total, 623000); // 총매출이 비면 결제수단 합으로 채운다
  assert.equal(r.discount, 0); assert.equal(r.count, 1);
  assert.deepEqual(r.unsure, ["total", "cash"]);
  assert.deepEqual(normalizeSalesReceipt(null), { date: "", total: 0, card: 0, cash: 0, other: 0, discount: 0, count: 1, vendor: "", unsure: [] });
});

test("영수증 금액 → 일 마감 칸: 카드·현금·기타가 홀 매출 칸으로 가고 남은 차액은 기타로 채운다", () => {
  assert.deepEqual(salesAmounts({ total: 723000, card: 0, cash: 723000, other: 0 }), { [closeKey("홀", "현금")]: 723000 });
  assert.deepEqual(salesAmounts({ total: 1000000, card: 800000, cash: 150000, other: 0 }), { [closeKey("홀", "카드")]: 800000, [closeKey("홀", "현금")]: 150000, [closeKey("홀", "기타")]: 50000 });
  assert.deepEqual(salesAmounts({ total: 0, card: 0, cash: 0, other: 0 }), {});
  assert.deepEqual(salesCheck({ total: 723000, card: 0, cash: 723000, other: 0 }), { sum: 723000, diff: 0, ok: true });
  assert.deepEqual(salesCheck({ total: 723000, card: 0, cash: 0, other: 0 }), { sum: 0, diff: 723000, ok: false });
  assert.deepEqual(salesCheck({ total: 100000, card: 130000, cash: 0, other: 0 }), { sum: 130000, diff: -30000, ok: false });
});

test("영수증 저장: 일 매출 마감과 같은 id 로 들어가고 할인·증빙 사진·메모가 첫 기록에 붙는다", () => {
  const amounts = salesAmounts({ total: 723000, card: 0, cash: 723000, other: 0 });
  const { save, removeIds } = buildCloseTxs("daewoon", "2026-09-28", amounts, {}, { memo: RECEIPT_SALES_MEMO, discount: 5000, photo: "photo-1" });
  assert.equal(save.length, 1);
  const t = save[0];
  assert.equal(t.id, "close-daewoon-2026-09-28-홀-현금"); // DailyClose 와 같은 칸 → 다시 저장하면 덮어쓴다
  assert.ok(isCloseTx(t));
  assert.deepEqual([t.type, t.channel, t.pay, t.amount, t.discount, t.photo, t.memo], ["매출", "홀", "현금", 723000, 5000, "photo-1", "영수증 사진 입력"]);
  assert.equal(closeTotals(amounts).total, 723000);
  assert.deepEqual(closeAmountsOf(save, "daewoon", "2026-09-28"), amounts); // 일 마감 화면이 그대로 불러온다
  assert.equal(removeIds.length, 9); // 나머지 빈 칸(10칸 중 1칸 사용)은 지운다

  // 옵션 없이(기존 DailyClose) 부르면 메모는 "일 마감 입력", 할인·사진은 붙지 않는다
  const plain = buildCloseTxs("daewoon", "2026-09-28", amounts, {});
  assert.deepEqual([plain.save[0].memo, plain.save[0].discount, plain.save[0].photo], ["일 마감 입력", undefined, undefined]);

  // 카드·현금이 같이 있으면 합계가 총매출과 맞고 할인은 첫 기록에만 붙는다
  const both = buildCloseTxs("daewoon", "2026-12-25", salesAmounts({ total: 1000000, card: 800000, cash: 150000, other: 50000 }), {}, { memo: RECEIPT_SALES_MEMO, discount: 10000 });
  assert.equal(both.save.length, 3);
  assert.equal(both.save.reduce((a: number, x: Tx) => a + x.amount, 0), 1000000);
  assert.equal(both.save.filter((x) => x.discount).length, 1);
});

test("소스: 매입·매출 화면은 히어로 [ 매출 | 매입·지출 ] 스위치와 3버튼·접힌 더보기로 정리한다", () => {
  const src = readFileSync(new URL("../src/app/tablehub/ledger/page.tsx", import.meta.url), "utf8");
  // 1) 히어로 카드 상단 2탭 스위치 (기본 매출)
  assert.ok(src.includes("type HeroTab = \"매출\" | \"매입·지출\""));
  assert.ok(src.includes('useState<HeroTab>("매출")'));
  assert.ok(src.includes("th-shotseg"));
  assert.ok(src.includes('role="tablist"'));
  assert.ok(src.includes('aria-selected={tab === "매출"}'));
  assert.ok(src.includes('aria-selected={tab === "매입·지출"}'));
  // 2) 매출 탭: 기존 원탭 영수증 입력 그대로
  assert.ok(src.includes("영수증 사진 찍어서 매출 입력"));
  assert.ok(src.includes("카메라로 촬영"));
  assert.ok(src.includes("앨범에서 선택"));
  assert.ok(src.includes('capture="environment"'));
  assert.ok(src.includes('accept="image/*,application/pdf"'));
  assert.ok(src.includes("영수증 없이 일 매출 마감"));
  for (const label of ["총매출", "카드", "현금", "할인", "매출 저장하기"]) assert.ok(src.includes(label), label);
  assert.ok(src.includes("thReadSalesReceipt"));
  assert.ok(src.includes("buildCloseTxs(storeId, f.date, amounts, th.settings(storeId).feeRates"));
  // 3) 매입·지출 탭: 큰 버튼 3개 + 아이콘
  assert.ok(src.includes("th-shotbtns three"));
  for (const label of ["영수증 사진·PDF", "은행 CSV·엑셀 등록", "직접 입력"]) assert.ok(src.includes(label), label);
  for (const icon of ["<ReceiptIcon />", "<BankIcon />", "<PenIcon />"]) assert.ok(src.includes(icon), icon);
  assert.ok(src.includes('onReceipt={() => setModal("receipt")}'));
  assert.ok(src.includes('onBank={() => setModal("bank")}'));
  assert.ok(src.includes('onManual={() => setModal("add")}'));
  // 매입 OCR 은 기존 thReadReceipt 를 그대로 쓰고, 직접 입력은 매입이 기본값
  assert.ok(src.includes("thReadReceipt(url)"));
  assert.ok(src.includes('<AddTx onClose={() => setModal(null)} initType="매입" />'));
  // 은행 CSV·엑셀 등록: 은행 거래내역(지출) 원본이 먼저 선택된 파일 가져오기(품목 매입 엑셀도 선택 가능)
  assert.ok(src.includes('only={["tx-expense", "tx-purchase"]} initialSource="은행 거래내역(지출)" title="은행 CSV·엑셀 등록"'));
  const iw = readFileSync(new URL("../src/tablehub/components/ImportWizard.tsx", import.meta.url), "utf8");
  assert.ok(iw.includes("initialSource?: string"));
  assert.ok(iw.includes("sources.findIndex((s) => s.label === initialSource)"));
  assert.ok(iw.includes('title={title ?? "파일 가져오기"}'));
  assert.ok(iw.includes('accept=".xlsx,.xls,.csv"'));
  // 4) 더보기: 중복되지 않는 보조 도구만 남긴다
  assert.ok(src.includes("관리자·기타 도구"));
  assert.ok(src.includes("th-moregrid"));
  const more = src.slice(src.indexOf("th-moregrid"), src.indexOf('th-fab"'));
  for (const label of ["CSV 내보내기", "가져오기 이력", "문자 붙여넣기", "품목 매입 엑셀"]) assert.ok(more.includes(label), `더보기 안에 있어야 합니다: ${label}`);
  for (const label of ["직접 등록", "파일 가져오기", "매입 영수증 사진·PDF"]) assert.equal(more.includes(label), false, `더보기에 중복되면 안 됩니다: ${label}`);
  const head = src.slice(src.indexOf("<PageHead"), src.indexOf("ReceiptHero"));
  assert.equal(head.includes("th-btn"), false); // PageHead 안에 버튼이 없다
  assert.ok(src.includes('aria-label="일 매출 마감 입력"'));
});

test("소스: 매출 영수증 OCR 프롬프트는 대운목장 실제 영수증 형식과 여러 장 합계를 읽는다", () => {
  const src = readFileSync(new URL("../src/tablehub/server/actions.ts", import.meta.url), "utf8");
  const i = src.indexOf("SALES_RECEIPT_SYSTEM");
  assert.ok(i > 0);
  const prompt = src.slice(i, src.indexOf("export async function thReadSalesReceipt"));
  for (const key of ["[매출일]", "합계 금액", "받을 금액", "결제금액", "현금영수증", "할인", "여러 장", "카드", "현금", "unsure"]) assert.ok(prompt.includes(key), key);
  const fn = src.slice(src.indexOf("export async function thReadSalesReceipt"), src.indexOf("export async function thAiText"));
  assert.ok(fn.includes("normalizeSalesReceipt(data)"));
  assert.ok(fn.includes("askJson<unknown>"));
  // 기존 매입 영수증 OCR 은 그대로 남아 있다
  assert.ok(src.includes("export async function thReadReceipt"));
});
