// 마감 영수증 카드 — 그 매장·그 날 하루의 「오늘 내 주머니에 진짜 남은 돈」 계산(순수 함수).
// 실제 장부(tx)·고정비(fixed)·직원 명부(staff)·근태(attendance)·근무표(shift)만으로 계산하고,
// 기록이 없는 항목은 0원으로 두되 상태를 「기록 없음」·「일할 추정」으로 밝힌다(가짜 숫자 금지).
import type { Attendance, FixedCost, Shift, Staff, StoreId, Tx } from "./types";
import { daysInMonth, isFixedLikeExpense, isFood, isNonOperatingTx, summarize } from "./finance";
import { estimateLaborWithLedger } from "./payroll";

export interface ReceiptLine {
  key: "food" | "labor" | "fee" | "fixed" | "etc";
  label: string;
  amount: number;
  status: string; // 장부 · 일할 추정 · 수수료율 추정 · 기록 없음 …
  note?: string;
}

export interface ClosingReceipt {
  storeId: StoreId;
  date: string;
  weekday: string; // 월 화 수 목 금 토 일
  sales: number; // 실매출(장부 매출 tx 합계)
  hasSales: boolean; // 그날 매출 기록이 있는지
  count: number | null; // 영수건수(POS 일별·영수증에 적힌 건수 합). 없으면 null = 미입력
  avgTicket: number | null; // 객단가 = 실매출 ÷ 건수. 건수가 없으면 null
  gross: number | null; // 총매출(할인 전). 기록에 있을 때만
  discount: number; // 할인(있을 때만)
  lines: ReceiptLine[]; // 빠져나간 돈
  totalOut: number; // 차감 합계
  net: number; // 오늘 내 주머니에 진짜 남은 돈 = 실매출 − 차감 합계
  netRate: number; // 순이익률(%) = net ÷ 실매출 × 100
  fixedMonthly: number; // 이 매장의 월 고정비 합계(일할 추정 근거)
  daysInMonth: number; // 그 달 일수
  posSource: boolean; // 매출이 POS 일별 동기화 값인지
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;
export const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];

export interface ClosingReceiptInput {
  storeId: StoreId;
  date: string; // YYYY-MM-DD
  txs: readonly Tx[];
  fixed: readonly FixedCost[];
  staff: readonly Staff[];
  attendance: readonly Attendance[];
  shifts: readonly Shift[];
}

/** 그 매장·그 날의 마감 영수증 데이터를 만든다. 대시보드 손익과 같은 엔진(summarize)을 써서 숫자가 어긋나지 않는다. */
export function buildClosingReceipt(i: ClosingReceiptInput): ClosingReceipt {
  const storeId = i.storeId;
  const date = i.date;
  const dayTxs = i.txs.filter((t) => t.storeId === storeId && t.date === date);
  const salesTxs = dayTxs.filter((t) => t.type === "매출");
  const sales = salesTxs.reduce((a, t) => a + t.amount, 0);
  const hasSales = salesTxs.length > 0 && sales > 0;

  // 건수·객단가: POS 일별 동기화(tx.receipts)나 영수증 인식값이 있을 때만. 일 마감 칸(카드·현금)은 건수를 모른다.
  const withCount = salesTxs.filter((t) => typeof t.receipts === "number" && (t.receipts ?? 0) > 0);
  const count = withCount.length ? withCount.reduce((a, t) => a + (t.receipts ?? 0), 0) : null;
  const avgTicket = count && count > 0 ? Math.round(sales / count) : null;
  const withGross = salesTxs.filter((t) => typeof t.grossSales === "number" && (t.grossSales ?? 0) > 0);
  const gross = withGross.length ? withGross.reduce((a, t) => a + (t.grossSales ?? 0), 0) : null;
  const discount = salesTxs.reduce((a, t) => a + (t.discount ?? 0), 0);
  const posSource = salesTxs.some((t) => !!t.posSource);

  // 대시보드·손익과 같은 계산: 장부에 실제 인건비 지출이 있는 달은 추정치를 더하지 않는다(이중 합산 방지).
  const staff = i.staff.filter((s) => s.storeId === storeId);
  const attendance = i.attendance.filter((a) => a.storeId === storeId);
  const shifts = i.shifts.filter((s) => s.storeId === storeId);
  const laborEst = estimateLaborWithLedger([...i.txs], storeId, [...staff], [...attendance], [...shifts], date, date, daysInMonth);
  const sum = summarize({
    txs: [...i.txs],
    fixed: [...i.fixed],
    from: date,
    to: date,
    storeIds: [storeId],
    laborByStore: { [storeId]: laborEst },
  });

  // 인건비: 장부에 적힌 인건비 지출(등록분)과 명부·근태·근무표로 일할 계산한 추정분을 나눠 상태에 적는다.
  const ledgerLabor = dayTxs
    .filter((t) => t.type !== "매출" && !isNonOperatingTx(t) && !isFood(t) && (t.category || "").includes("인건비"))
    .reduce((a, t) => a + t.amount, 0);
  const laborEstimate = Math.max(0, sum.labor - ledgerLabor);
  const laborStatus = ledgerLabor > 0 && laborEstimate > 0 ? "장부+일할 추정" : ledgerLabor > 0 ? "장부" : laborEstimate > 0 ? "일할 추정" : "기록 없음";
  const laborNote = [ledgerLabor > 0 ? `장부 ${ledgerLabor.toLocaleString("ko-KR")}원` : "", laborEstimate > 0 ? "명부·근태 기준 일할 계산" : ""].filter(Boolean).join(" · ") || undefined;

  // 고정비: 월 고정비를 그 달 일수로 나눈 일할 추정 + 장부에 실제로 적힌 임대료·관리비·공과금 등.
  const ledgerFixed = dayTxs
    .filter((t) => isFixedLikeExpense(t) && !isFood(t) && !(t.category || "").includes("인건비"))
    .reduce((a, t) => a + t.amount, 0);
  const fixedEstimate = sum.fixed;
  const fixedAmount = fixedEstimate + ledgerFixed;
  const fixedStatus = fixedEstimate > 0 && ledgerFixed > 0 ? "장부+일할 추정" : ledgerFixed > 0 ? "장부" : fixedEstimate > 0 ? "일할 추정" : "기록 없음";
  const fixedMonthly = i.fixed.filter((f) => f.storeId === storeId).reduce((a, f) => a + f.monthly, 0);
  const fixedNote = [fixedEstimate > 0 ? `월 ${fixedMonthly.toLocaleString("ko-KR")}원 ÷ ${daysInMonth(date.slice(0, 7))}일` : "", sum.fixedSkipped > 0 ? "이번 달 장부의 실제 임대·공과금 지출이 있어 이중 합산 제외" : ""].filter(Boolean).join(" · ") || undefined;

  // 나머지 지출(소모품·마케팅·기타). 고정비 줄에 넣은 실제 임대·공과금 지출은 뺀다.
  const etcAmount = Math.max(0, sum.otherExpense - ledgerFixed);

  const lines: ReceiptLine[] = [
    { key: "food", label: "식자재·매입", amount: sum.food, status: sum.food > 0 ? "장부" : "기록 없음" },
    { key: "labor", label: "인건비", amount: sum.labor, status: laborStatus, note: laborNote },
    { key: "fee", label: "배달·플랫폼 수수료", amount: sum.fee, status: sum.fee > 0 ? (sum.feeEstimated ? "수수료율 추정" : "장부") : "기록 없음" },
    { key: "fixed", label: "하루 고정 지출", amount: fixedAmount, status: fixedStatus, note: fixedNote },
    { key: "etc", label: "기타 지출", amount: etcAmount, status: etcAmount > 0 ? "장부" : "기록 없음" },
  ];
  const totalOut = lines.reduce((a, l) => a + l.amount, 0);
  const net = sales - totalOut;
  const netRate = sales > 0 ? Math.round((net / sales) * 1000) / 10 : 0;

  return {
    storeId,
    date,
    weekday: weekdayOf(date),
    sales,
    hasSales,
    count,
    avgTicket,
    gross,
    discount,
    lines,
    totalOut,
    net,
    netRate,
    fixedMonthly,
    daysInMonth: daysInMonth(date.slice(0, 7)),
    posSource,
  };
}

/** 복사·공유용 한 줄 요약 텍스트(카톡 붙여넣기). */
export function receiptText(store: string, r: ClosingReceipt): string {
  const n = (v: number) => Math.round(v).toLocaleString("ko-KR");
  const out = [
    `[${store}] ${r.date} (${r.weekday}) 마감`,
    `실매출 ${n(r.sales)}원${r.count != null ? ` · ${n(r.count)}건 · 객단가 ${n(r.avgTicket ?? 0)}원` : " · 건수 미입력"}`,
    ...r.lines.filter((l) => l.amount > 0).map((l) => `- ${l.label} ${n(l.amount)}원${l.status.includes("추정") ? ` (${l.status.replace("일할 추정", "하루 환산")})` : ""}`),
    `오늘 내 주머니에 진짜 남은 돈 ${r.net < 0 ? "−" : ""}${n(Math.abs(r.net))}원 (순이익률 ${r.netRate}%)`,
  ];
  return out.join("\n");
}

/** 이미지 파일 이름에 쓸 안전한 문자열. */
export const receiptFileName = (store: string, date: string) => `테이블허브_마감영수증_${store.replace(/[\\/:*?"<>|\s&]+/g, "")}_${date}.png`;
