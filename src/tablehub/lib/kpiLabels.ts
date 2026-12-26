// KPI 카드 숫자·라벨 표기 규칙(순수 함수).
// · 금액: 천 단위 콤마 + 「원」, 음수는 유니코드 마이너스(−).
// · 비율: 분모가 0이면 0% 가 아니라 「—」. 분자·분모의 기간을 같게 해서 비율을 낸다.
// · 장부 KPI 4장의 값·부제는 ledgerKpiCards() 한 곳에서 만들어 화면과 검산 테스트가 같은 문구를 쓴다.
import type { Summary } from "./finance";
import type { PosPeriodKind } from "./posMonth";

export const DASH = "—";

/** 천 단위 콤마. 음수는 유니코드 마이너스(−)로 적고, -0 은 0 으로 적는다. */
export const numText = (n: number): string => {
  const v = Math.round(n);
  if (v === 0) return "0";
  return v < 0 ? `−${Math.abs(v).toLocaleString("ko-KR")}` : v.toLocaleString("ko-KR");
};

/** 금액 + 원. 음수는 「−23,913,500원」. */
export const wonText = (n: number): string => `${numText(n)}원`;

/** 부호가 있는 금액: +1,234원 · −56,000원 · 0원. */
export const signedWonText = (n: number): string => {
  const r = Math.round(n);
  return r > 0 ? `+${r.toLocaleString("ko-KR")}원` : r < 0 ? `−${Math.abs(r).toLocaleString("ko-KR")}원` : "0원";
};

/** 비율(%). rate 는 이미 % 단위 값(소수 1자리). 음수는 「−25%」, 분모가 0이면 「—」. */
export const rateText = (rate: number, denom: number): string => {
  if (!(denom > 0)) return DASH;
  const r = Math.round(rate * 10) / 10;
  return `${r < 0 ? "−" : ""}${Math.abs(r)}%`;
};

/** a ÷ b × 100 (%). b 가 0이면 「—」. */
export const ratioText = (a: number, b: number): string => rateText(b > 0 ? (a / b) * 100 : 0, b);

/** 이미 % 단위인 비율 값(분모가 0이면 null) → 「−25%」 · null 이면 「—」. */
export const optRateText = (rate: number | null | undefined): string => (rate == null ? DASH : rateText(rate, 1));

/** 증감률 표기: +12.3% · −4.5% · 0%. */
export const signedPctText = (v: number): string => {
  const r = Math.round(v * 10) / 10;
  return r > 0 ? `+${r}%` : r < 0 ? `−${Math.abs(r)}%` : "0%";
};

/** 직전 기간 대비 증감(Delta) 표기: ▲ +12.3% · ▼ −4.5% · 0%. */
export const deltaPctText = (v: number | null | undefined): string => {
  if (v == null) return "직전 기간 자료 없음";
  const r = Math.round(v * 10) / 10;
  return r > 0 ? `▲ +${r}%` : r < 0 ? `▼ −${Math.abs(r)}%` : "0%";
};

export interface LedgerKpiCardModel {
  label: string;
  value: string;
  unit: "원";
  sub: string;
}

export interface LedgerKpiModel {
  sales: LedgerKpiCardModel;
  expense: LedgerKpiCardModel;
  fee: LedgerKpiCardModel;
  settle: LedgerKpiCardModel;
  /** 매입·지출 합계에 비영업 출금이 포함돼 있을 때만 붙이는 각주. 없으면 null. */
  nonOpNote: string | null;
  /** POS 기록이 선택한 매장 범위를 모두 덮지 않아 장부 기준으로 표시할 때의 각주. 없으면 null. */
  posPartialNote: string | null;
}

export type LedgerKpiSummary = Pick<Summary,
  "sales" | "salesCount" | "food" | "labor" | "otherExpense" | "fee" | "feeRate" | "deliverySales" | "costRate" | "nonOpCount" | "nonOpAmount">;

/**
 * /tablehub/ledger 상단 KPI 4장(조회 매출 · 매입·지출 · 배달 수수료 · 정산 예정액).
 *  · 조회 매출 = 월·년이면 POS 월별 원본(posmonth) 실매출, 아니면 장부 매출.
 *  · 매입·지출 = 장부의 식자재 + 기타 지출 + 인건비(비영업 출금 포함 — 장부 목록과 같은 범위).
 *  · 식자재 원가율의 분모는 화면에 보이는 매출과 같은 기간·같은 기준(조회 매출)을 쓴다.
 *    POS 원본을 반영한 달·해에서는 view.costRate(POS 매출 대비)를 쓰고, 장부 매출 기준 비율(sum.costRate)을 쓰지 않는다.
 */
export function ledgerKpiCards(i: {
  sum: LedgerKpiSummary; // 장부(tx) 요약(includeNonOperating: true)
  view: Pick<Summary, "sales" | "costRate">; // 월·년 POS 원본 반영 요약(withPosSales 결과, POS 없으면 sum)
  pos: { label: string; count: number; months: number } | null; // null 이면 일·주 또는 POS 기록 없음(또는 일부 매장만 POS)
  posPartial?: { covered: number; total: number } | null; // POS 기록이 범위를 덮지 않아 장부 기준으로 표시하는 경우
  period: PosPeriodKind;
  pending: number;
}): LedgerKpiModel {
  const { sum, view, pos, period, pending } = i;
  const posBadgeNote = pos ? "POS 매출 대비" : "";
  const expenseTotal = sum.food + sum.otherExpense + sum.labor;
  const salesSub = pos
    ? `${numText(pos.count)}건 · ${pos.label} POS 월별종합${period === "년" && pos.months < 12 ? ` (기록 ${pos.months}개월)` : ""}`
    : i.posPartial
      ? `${sum.salesCount}건 · POS 기록 ${i.posPartial.covered}/${i.posPartial.total}개 매장만 있어 장부 기준`
      : `${sum.salesCount}건`;
  const expenseSub = view.sales > 0
    ? `식자재 원가율 ${rateText(view.costRate, view.sales)}${posBadgeNote ? ` · ${posBadgeNote}` : ""}`
    : "식자재 원가율 — · 매출 기록 없음";
  const feeSub = sum.deliverySales > 0
    ? `배달 매출 ${numText(sum.deliverySales)}원의 ${rateText(sum.feeRate, sum.deliverySales)}${pos ? " · 장부 기준" : ""}`
    : `배달 매출 기록 없음${pos ? " · 장부 기준" : ""}`;
  const nonOpNote = sum.nonOpCount > 0
    ? `매입·지출 합계에는 대출원리금·계좌이체 같은 비영업 출금 ${sum.nonOpCount}건(${numText(sum.nonOpAmount)}원)이 포함됩니다.`
    : null;
  const posPartialNote = !pos && i.posPartial
    ? `POS 월별 기록이 ${i.posPartial.covered}/${i.posPartial.total}개 매장만 있어 매출·원가율은 장부(tx) 기준으로 표시했습니다.`
    : null;
  return {
    sales: { label: "조회 매출", value: numText(view.sales), unit: "원", sub: salesSub },
    expense: { label: "매입·지출", value: numText(expenseTotal), unit: "원", sub: expenseSub },
    fee: { label: "배달 수수료", value: numText(sum.fee), unit: "원", sub: feeSub },
    settle: { label: "정산 예정액", value: numText(pending), unit: "원", sub: "오늘 이후 입금 예정 배달앱 정산" },
    nonOpNote, posPartialNote,
  };
}
