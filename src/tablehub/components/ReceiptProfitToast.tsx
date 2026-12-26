"use client";

// 영수증·사진 입력을 저장한 직후, 감열지 띠처럼 "방금 1건 기장 완료 · 오늘 순익 · 이번 달 남은 돈" 변동을 잠깐 보여 준다.
// 숫자는 입력 전후 장부를 계산한 결과(receiptProfitFeedback)만 쓴다. 저장 성공 뒤에만 띄운다.
import { useEffect, useRef, useState } from "react";
import { signedWon, type ReceiptProfitFeedback } from "@th/lib/receiptFeedback";

export const RECEIPT_PROFIT_EVENT = "th:receipt-profit";
export type ReceiptProfitDetail = ReceiptProfitFeedback & { count?: number };

/** 어디서든 영수증 기장 완료 토스트를 띄운다. */
export function showReceiptProfitToast(feedback: ReceiptProfitFeedback, count = 1) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ReceiptProfitDetail>(RECEIPT_PROFIT_EVENT, { detail: { ...feedback, count } }));
}

export function ReceiptProfitToastHost() {
  const [data, setData] = useState<ReceiptProfitDetail | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const serial = useRef(0);

  useEffect(() => {
    const on = (e: Event) => {
      const detail = (e as CustomEvent<ReceiptProfitDetail>).detail;
      if (!detail) return;
      serial.current += 1;
      setData(detail);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setData(null), 5200);
    };
    window.addEventListener(RECEIPT_PROFIT_EVENT, on);
    return () => {
      window.removeEventListener(RECEIPT_PROFIT_EVENT, on);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  if (!data) return null;
  const count = Math.max(1, data.count ?? 1);
  const noChange = !data.hasChange;
  const dayPhrase = data.dayLabel === "오늘" ? "오늘 순익" : `${data.dayLabel} 순익`;
  const monthPhrase = data.monthLabel === "이번 달" ? "이번 달 남은 돈" : `${data.monthLabel} 남은 돈`;
  return (
    <div className="th-rtoast" role="status" aria-live="polite" key={serial.current}>
      <span className="th-rtoast-scan" aria-hidden="true" />
      <div className="th-rtoast-head"><span>RECEIPT</span><span>{data.dateLabel}</span></div>
      <div className="th-rtoast-title">방금 {count}건 기장 완료</div>
      <div className="th-rtoast-main">
        {dayPhrase} <b className={data.dayDelta < 0 ? "neg" : "pos"}>{signedWon(data.dayDelta)}</b> 반영됨
      </div>
      <div className="th-rtoast-sub">
        {noChange ? "이미 반영된 금액과 같습니다" : <>{monthPhrase} <b className={data.monthDelta < 0 ? "neg" : "pos"}>{signedWon(data.monthDelta)}</b> 반영</>}
      </div>
      <div className="th-rtoast-foot">테이블허브 · 자동 반영</div>
    </div>
  );
}
