/**
 * 채널 매출(channel_sales_daily) 이번 달 요약 — 대표 상황판·영업현황 화면이 함께 쓴다.
 *
 * /channel-sales 화면과 같은 테이블·같은 규칙이다(결제일 한국 시간, 취소·반품 제외, VAT 포함).
 * 숫자가 없는 채널은 0원으로 만들지 않고 hasRows=false("미집계")로 둔다.
 * 순수 계산만 두어 화면·테스트가 함께 쓴다.
 */
import { CHANNELS, CHANNEL_LABEL, addDays } from "./channelSales";

/** 채널 월 요약이 보여 주는 채널 — 직접 API 3채널 + 공구(공구 발주서 반영분). */
export const SUMMARY_CHANNELS = [...CHANNELS, "groupbuy"] as const;
export type SummaryChannel = (typeof SUMMARY_CHANNELS)[number];
export const SUMMARY_CHANNEL_LABEL: Record<SummaryChannel, string> = { ...CHANNEL_LABEL, groupbuy: "공구" };

export type ChannelDailyRow = {
  channel: string;
  sale_date: string;
  orders?: number | string | null;
  revenue?: number | string | null;
  fetched_at?: string | null;
};

export type ChannelSyncLogRow = {
  channel: string;
  ran_at: string;
  ok: boolean;
  message?: string | null;
};

export type ChannelMonthItem = {
  channel: SummaryChannel;
  label: string;
  /** 이번 달 합계(원). 그 채널 행이 없으면 0 */
  monthRevenue: number;
  monthOrders: number;
  /** 어제 합계(원). 어제 행이 없으면 null */
  yesterdayRevenue: number | null;
  /** 이번 달 수집된 행이 있는지 — false 이면 "미집계" */
  hasRows: boolean;
  lastOk: boolean | null;
  lastAt: string | null;
  lastMessage: string | null;
};

export type ChannelMonth = {
  today: string;
  month: string; // YYYY-MM
  /** 이번 달 수집된 행이 하나라도 있는지 */
  hasData: boolean;
  /** 이번 달 합계 — 수집된 행이 없으면 null */
  monthRevenue: number | null;
  monthOrders: number | null;
  yesterday: string;
  yesterdayRevenue: number | null;
  lastSyncAt: string | null;
  channels: ChannelMonthItem[];
};

const num = (v: unknown) => (v == null || v === "" ? 0 : Number(v) || 0);
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** 채널별 이번 달·어제 합계와 마지막 동기화 상태를 만든다. */
export function summarizeChannelMonth(
  rows: ChannelDailyRow[],
  logs: ChannelSyncLogRow[],
  today: string
): ChannelMonth {
  const month = today.slice(0, 7);
  const yesterday = addDays(today, -1);
  const valid = (rows ?? []).filter((r) => r && isDate(r.sale_date) && typeof r.channel === "string");
  const monthRows = valid.filter((r) => r.sale_date.startsWith(month));
  const yRows = valid.filter((r) => r.sale_date === yesterday);
  const hasData = monthRows.length > 0;

  const sumRev = (list: ChannelDailyRow[]) => list.reduce((a, r) => a + num(r.revenue), 0);
  const sumOrd = (list: ChannelDailyRow[]) => list.reduce((a, r) => a + num(r.orders), 0);

  const channels: ChannelMonthItem[] = (SUMMARY_CHANNELS as readonly SummaryChannel[]).map((ch) => {
    const mine = monthRows.filter((r) => r.channel === ch);
    const y = yRows.filter((r) => r.channel === ch);
    const log =
      (logs ?? [])
        .filter((l) => l && l.channel === ch && typeof l.ran_at === "string")
        .sort((a, b) => String(b.ran_at).localeCompare(String(a.ran_at)))[0] ?? null;
    return {
      channel: ch,
      label: SUMMARY_CHANNEL_LABEL[ch],
      monthRevenue: sumRev(mine),
      monthOrders: sumOrd(mine),
      yesterdayRevenue: y.length ? sumRev(y) : null,
      hasRows: mine.length > 0,
      lastOk: log ? !!log.ok : null,
      lastAt: log?.ran_at ?? null,
      lastMessage: log?.message ?? null,
    };
  });

  const logTimes = (logs ?? []).map((l) => l?.ran_at).filter((v): v is string => typeof v === "string");
  const lastSyncAt = logTimes.length ? logTimes.slice().sort().reverse()[0] : null;

  return {
    today,
    month,
    hasData,
    monthRevenue: hasData ? sumRev(monthRows) : null,
    monthOrders: hasData ? sumOrd(monthRows) : null,
    yesterday,
    yesterdayRevenue: yRows.length ? sumRev(yRows) : null,
    lastSyncAt,
    channels,
  };
}

/** 채널 라벨(이름만) — 상황판 문구용. */
export function activeChannelLabels(c: ChannelMonth): string[] {
  return c.channels.filter((x) => x.hasRows).map((x) => x.label);
}
export function idleChannelLabels(c: ChannelMonth): string[] {
  return c.channels.filter((x) => !x.hasRows).map((x) => x.label);
}
