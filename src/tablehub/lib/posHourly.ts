// 매출 분석 「시간대별」 탭 — poshourly(FirstPOS 시간대별 매출: 날짜·시간별 실매출·영수건수) 집계·피크타임·인력 배치 참고 (순수 함수).
// FirstPOS 당일매출상세현황(000183)·모바일 시간대별 매출(mob_sale_time010.do)에서 동기화된 0~23시 기록을 쓴다.
// 일별 매출(tx)·월별 종합(posmonth)과는 섞지 않는다(합산하지 않음).
import { addDays } from "./finance";
import type { PosHourly, StoreId } from "./types";

export const HOURLY_RANGES = ["최근 4주", "최근 8주", "최근 12주", "전체"] as const;
export type HourlyRangeKey = (typeof HOURLY_RANGES)[number];
export const HOURLY_DEFAULT_RANGE: HourlyRangeKey = "최근 8주";

const pad = (n: number) => String(n).padStart(2, "0");
const joinKo = (xs: string[]) => xs.join("·");

/** 시간대 표시: 0→'00시' … 23→'23시' (00~23시 막대 라벨). */
export const hourlyLabel = (hour: number) => `${pad(hour)}시`;
/** 피크타임 구간 표시: 18→'18시–19시'. */
export const hourlyRangeLabel = (hour: number) => `${hour}시–${hour + 1}시`;

/** 기간 키 → 시작일(YYYY-MM-DD). 「전체」는 null. 최근 N주 = 오늘 포함 N×7일. */
export function hourlyRangeFrom(range: HourlyRangeKey, today: string): string | null {
  if (range === "최근 4주") return addDays(today, -27);
  if (range === "최근 8주") return addDays(today, -55);
  if (range === "최근 12주") return addDays(today, -83);
  return null;
}

/** 매장 범위 안 poshourly 기록의 가장 이른 날·가장 늦은 날. 기록이 없으면 null. */
export function posHourlyDateBounds(records: readonly PosHourly[], storeIds?: readonly StoreId[]): { first: string; last: string } | null {
  let first: string | null = null, last: string | null = null;
  for (const r of records) {
    if (storeIds && !storeIds.includes(r.storeId)) continue;
    if (!r.date || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
    if (!first || r.date < first) first = r.date;
    if (!last || r.date > last) last = r.date;
  }
  return first && last ? { first, last } : null;
}

/** 매장·기간(from~to, 양 끝 포함)으로 poshourly 기록을 거른다. from/to 가 없으면 그쪽은 제한하지 않는다. */
export function filterPosHourly(
  records: readonly PosHourly[],
  o: { storeIds?: readonly StoreId[]; from?: string | null; to?: string | null } = {},
): PosHourly[] {
  return records.filter((r) => {
    if (o.storeIds && !o.storeIds.includes(r.storeId)) return false;
    if (o.from && r.date < o.from) return false;
    if (o.to && r.date > o.to) return false;
    return true;
  });
}

export interface HourBucket {
  hour: number;
  label: string; // '00시' … '23시'
  total: number; // 기간 합계 실매출
  count: number; // 기간 합계 영수건수
  share: number; // 전체 대비 비중(%, 소수 1자리)
  avg: number; // 기록 있는 날 기준 하루 평균(원)
  bar: number; // 막대 길이(%). 가장 높은 시간대 = 100
}

export interface PeakHour {
  rank: number;
  hour: number;
  label: string; // '18시'
  rangeLabel: string; // '18시–19시'
  total: number;
  count: number;
  share: number; // 전체 대비 비중(%)
  avg: number; // 하루 평균(원)
  bar: number; // 막대 길이(%) — 피크 1위 기준
}

export interface HourlySummary {
  hours: HourBucket[]; // 항상 00~23시 24개(기록 없는 시간은 0)
  total: number; // 기간 실매출 합계
  count: number; // 기간 영수건수 합계
  days: number; // 기록이 있는 날 수
  peaks: PeakHour[]; // 매출이 있는 시간 중 상위 3개(매출 같으면 이른 시간 먼저)
  topShare: number; // 피크 Top 3 비중 합(%)
  from: string | null; // 집계에 들어간 첫 기록 날짜
  to: string | null;
}

/**
 * 시간대별 매출 집계.
 *  · 00~23시 버킷 24개를 항상 돌려준다(기록 없는 시간은 0원).
 *  · hour 가 0~23 밖이거나 net·count 가 숫자가 아닌 줄은 쓰지 않는다.
 *  · share = 이 시간대 매출 ÷ 전체 × 100 (소수 1자리). avg = 전체 ÷ 기록 있는 날 수.
 */
export function summarizePosHourly(
  records: readonly PosHourly[],
  o: { storeIds?: readonly StoreId[]; from?: string | null; to?: string | null } = {},
): HourlySummary {
  const total = Array<number>(24).fill(0);
  const count = Array<number>(24).fill(0);
  const days = new Set<string>();
  let from: string | null = null, to: string | null = null;
  for (const r of filterPosHourly(records, o)) {
    const hour = Number(r.hour);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue;
    const net = Number(r.net), cnt = Number(r.count);
    if (!Number.isFinite(net) || !Number.isFinite(cnt) || net < 0 || cnt < 0) continue;
    if (net === 0 && cnt === 0) continue;
    total[hour] += net;
    count[hour] += cnt;
    days.add(r.date);
    if (!from || r.date < from) from = r.date;
    if (!to || r.date > to) to = r.date;
  }
  const sum = total.reduce((a, x) => a + x, 0);
  const cntSum = count.reduce((a, x) => a + x, 0);
  const dayCount = days.size;
  const peakTotal = Math.max(0, ...total);
  const shareOf = (v: number) => (sum > 0 ? Math.round((v / sum) * 1000) / 10 : 0);
  const hours: HourBucket[] = total.map((t, hour) => ({
    hour,
    label: hourlyLabel(hour),
    total: t,
    count: count[hour],
    share: shareOf(t),
    avg: dayCount > 0 ? Math.round(t / dayCount) : 0,
    bar: peakTotal > 0 ? Math.round((t / peakTotal) * 1000) / 10 : 0,
  }));
  const ranked = hours
    .filter((h) => h.total > 0)
    .sort((a, b) => b.total - a.total || a.hour - b.hour)
    .slice(0, 3);
  const peaks: PeakHour[] = ranked.map((h, i) => ({
    rank: i + 1, hour: h.hour, label: h.label, rangeLabel: hourlyRangeLabel(h.hour),
    total: h.total, count: h.count, share: h.share, avg: h.avg, bar: h.bar,
  }));
  const topShare = sum > 0 ? Math.round((peaks.reduce((a, p) => a + p.total, 0) / sum) * 1000) / 10 : 0;
  return { hours, total: sum, count: cntSum, days: dayCount, peaks, topShare, from, to };
}

export interface StaffingHint {
  key: "peak" | "quiet" | "ratio";
  title: string;
  body: string;
}

/**
 * 인력 배치 참고 문구(데이터에서 계산한 것만 — 확인 안 된 숫자를 만들지 않는다).
 *  · peak  : 피크 Top 3 와 비중 → 첫 피크 1시간 전까지 인원 채우기
 *  · quiet : 매출이 가장 적은 두 시간 → 교대·휴게·준비 시간
 *  · ratio : 피크 1위 ÷ 한산 시간 배수 → 인원을 피크 쪽으로 옮기기
 * 기록이 없거나 매출 있는 시간대가 4개 미만이면 ratio 는 내지 않는다.
 */
export function staffingHints(s: HourlySummary): StaffingHint[] {
  if (!s.peaks.length || s.total <= 0) return [];
  const hints: StaffingHint[] = [];
  const top = s.peaks[0];
  const peakLabels = joinKo(s.peaks.map((p) => p.label));
  const firstPeak = Math.min(...s.peaks.map((p) => p.hour));
  const prepHour = Math.max(0, firstPeak - 1);
  hints.push({
    key: "peak",
    title: "피크타임 집중",
    body: `피크타임 Top 3(${peakLabels})에 매출의 ${s.topShare}%가 몰립니다. 첫 피크(${hourlyRangeLabel(firstPeak)}) 전 ${hourlyLabel(prepHour)}까지 홀·주방 인원을 채워 두세요.`,
  });
  const active = s.hours.filter((h) => h.total > 0);
  if (active.length >= 4) {
    const quiet = [...active].sort((a, b) => a.total - b.total || a.hour - b.hour).slice(0, 2).sort((a, b) => a.hour - b.hour);
    hints.push({
      key: "quiet",
      title: "한산 시간",
      body: `${quiet.map((q) => `${q.label}(${q.share}%)`).join("·")}가 가장 한산합니다. 이 시간대는 교대·휴게·준비 시간으로 돌리세요.`,
    });
    const low = quiet[0];
    if (low.total > 0) {
      hints.push({
        key: "ratio",
        title: "인력 배치",
        body: `피크 1위 ${top.label} 매출은 한산한 ${low.label}의 ${(top.total / low.total).toFixed(1)}배입니다. 같은 인원을 피크 시간대(${top.rangeLabel})로 옮겨 배치하면 인건비를 줄일 수 있습니다.`,
      });
    }
  }
  return hints;
}
