// 장부(tx) 한 건 수정 — 화면 「수정」 모달의 입력을 기존 기록에 적용한다(순수 함수, 화면·서버·테스트 공용).
// 날짜 · 구분(매출/매입/지출) · 채널/분류 · 금액 · 거래처 · 메모만 바꾸고,
// 수수료·정산·품목·증빙·POS 원본 값처럼 화면에 없는 칸은 그대로 둔다.
import { DELIVERY_CHANNELS, type Channel, type Tx } from "./types";

export interface TxEditInput {
  date: string;
  type: Tx["type"];
  channel?: Channel; // 구분이 매출일 때
  category?: string; // 구분이 매입·지출일 때
  amount: number;
  vendor?: string;
  memo?: string;
}

export const TX_EDIT_TYPES: Tx["type"][] = ["매출", "매입", "지출"];
export const TX_AMOUNT_MAX = 1_000_000_000;

/** 수정 입력 검사. 문제가 있으면 사람이 읽을 사유를, 없으면 null. */
export function validateTxEdit(i: TxEditInput): string | null {
  if (!i || !TX_EDIT_TYPES.includes(i.type)) return "구분(매출/지출)을 선택해 주세요.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(i.date ?? "").trim())) return "날짜를 확인해 주세요.";
  const amount = Number(i.amount);
  if (!Number.isFinite(amount) || amount <= 0) return "금액을 입력해 주세요.";
  if (amount > TX_AMOUNT_MAX) return "금액이 너무 큽니다. 다시 확인해 주세요.";
  if (i.type !== "매출" && !String(i.category ?? "").trim()) return "분류를 선택해 주세요.";
  return null;
}

/** 기존 기록(prev)에 수정 입력을 적용한 새 기록. 바뀐 게 없으면 내용이 같은 새 객체를 돌려준다. */
export function applyTxEdit(prev: Tx, i: TxEditInput): Tx {
  const type = i.type;
  const amount = Math.round(Number(i.amount) || 0);
  const next: Tx = {
    ...prev,
    date: String(i.date).trim(),
    type,
    amount,
    vendor: String(i.vendor ?? "").trim() || undefined,
    memo: String(i.memo ?? "").trim() || undefined,
  };
  if (type === "매출") {
    const channel = (i.channel ?? prev.channel ?? "홀") as Channel;
    const delivery = DELIVERY_CHANNELS.includes(channel);
    const channelChanged = prev.type !== "매출" || channel !== (prev.channel ?? "홀");
    next.channel = channel;
    // 채널을 바꿨거나 지출→매출로 바꿨을 때만 분류를 다시 정한다(그 밖에는 기존 분류를 그대로 둔다).
    if (channelChanged) next.category = delivery ? "배달 매출" : "매장 매출";
    else if (!next.category) next.category = "매장 매출";
  } else {
    next.channel = undefined;
    // 매출→지출로 바꾸면 매출에 붙어 있던 배달 수수료·정산·결제수단 정보는 더 이상 맞지 않아 지운다.
    if (prev.type === "매출") {
      next.fee = undefined; next.feeEstimated = undefined; next.settle = undefined; next.settleDate = undefined; next.pay = "기타";
    }
    next.category = String(i.category ?? "").trim() || (prev.type !== "매출" ? prev.category : "") || "기타";
  }
  return next;
}
