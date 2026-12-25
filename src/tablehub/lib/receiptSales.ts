// 영수증 사진으로 매출 입력: OCR 결과를 다듬고, 일 매출 마감과 같은 장부 기록(홀|카드·홀|현금·홀|기타)으로 바꾼다(순수 함수).
import { closeKey, type CloseAmounts } from "./close";

export interface SalesReceiptRead {
  date: string; // YYYY-MM-DD, 못 읽으면 ""
  total: number; // 총매출(할인 후 실제 받은 금액)
  card: number; // 카드 결제
  cash: number; // 현금 결제
  other: number; // 계좌이체·간편결제·상품권 등
  discount: number; // 할인·쿠폰·에누리
  count: number; // 사진 속 영수증 장수
  vendor: string; // 영수증의 매장명(표시용)
  unsure: string[]; // 흐리거나 추정한 필드
}

export const EMPTY_SALES_RECEIPT: SalesReceiptRead = { date: "", total: 0, card: 0, cash: 0, other: 0, discount: 0, count: 1, vendor: "", unsure: [] };

/** 금액 칸 정리: 쉼표·원·기호가 섞여도 숫자만 남긴다. 음수·NaN 은 0. */
export function wonOf(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0;
  const n = Number(String(v ?? "").replace(/[^0-9-]/g, ""));
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

/** AI가 돌려준 값을 화면에서 쓸 수 있게 다듬는다. 총매출이 비면 결제수단 합으로 채운다. */
export function normalizeSalesReceipt(raw: unknown): SalesReceiptRead {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const card = wonOf(r.card), cash = wonOf(r.cash), other = wonOf(r.other), discount = wonOf(r.discount);
  let total = wonOf(r.total);
  if (!total) total = card + cash + other;
  const date = typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : "";
  const count = Math.max(1, Math.min(30, Math.round(Number(r.count) || 1)));
  const unsure = Array.isArray(r.unsure) ? r.unsure.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()).slice(0, 8) : [];
  const vendor = typeof r.vendor === "string" ? r.vendor.trim().slice(0, 60) : "";
  return { date, total, card, cash, other, discount, count, vendor, unsure };
}

export interface SalesSplitAmounts { total: number; card: number; cash: number; other: number }

/** 카드·현금·기타를 일 매출 마감 칸(홀|카드, 홀|현금, 홀|기타)으로 바꾼다. 총매출에 못 미치는 차액은 기타로 넣어 합계가 총매출과 맞게 한다. */
export function salesAmounts(a: SalesSplitAmounts): CloseAmounts {
  const card = wonOf(a.card), cash = wonOf(a.cash);
  let other = wonOf(a.other);
  const total = wonOf(a.total);
  const rest = total - card - cash - other;
  if (rest > 0) other += rest;
  const out: CloseAmounts = {};
  if (card) out[closeKey("홀", "카드")] = card;
  if (cash) out[closeKey("홀", "현금")] = cash;
  if (other) out[closeKey("홀", "기타")] = other;
  return out;
}

/** 화면에 보여 줄 합계 점검. diff > 0 이면 결제수단에 아직 안 들어간 금액, diff < 0 이면 총매출보다 많은 금액. */
export function salesCheck(a: SalesSplitAmounts): { sum: number; diff: number; ok: boolean } {
  const sum = wonOf(a.card) + wonOf(a.cash) + wonOf(a.other);
  const diff = wonOf(a.total) - sum;
  return { sum, diff, ok: diff === 0 };
}
