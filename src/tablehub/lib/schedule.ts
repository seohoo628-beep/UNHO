// 근무 스케줄 달력(순수 함수).
import type { Shift } from "./types";
import { shiftHours, weekStart } from "./payroll";

const add = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const weekDays = (week: string) => Array.from({ length: 7 }, (_, i) => add(week, i));

/** 월 달력: 월요일에서 시작하는 주 단위 날짜 배열(앞뒤 달 날짜 포함). */
export function monthGrid(month: string): string[][] {
  const first = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const last = `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
  const out: string[][] = [];
  for (let w = weekStart(first); w <= last; w = add(w, 7)) out.push(weekDays(w));
  return out;
}

export function dayStats(shifts: Shift[], date: string): { count: number; hours: number } {
  const list = shifts.filter((s) => s.date === date);
  return { count: new Set(list.map((s) => s.staffId)).size, hours: Math.round(list.reduce((a, s) => a + shiftHours(s), 0) * 10) / 10 };
}

/**
 * 요일별 권장 인원. 한 주에 배정한 총인원(연인원)은 그대로 두고, 요일별 평균 매출 비중대로 다시 나눈다.
 * 매출이 있는 요일은 최소 1명. 매출 기록이나 배정이 없으면 null.
 */
export function staffingSuggestion(avgByDow: number[], currentByDow: number[]): number[] | null {
  const total = currentByDow.reduce((a, b) => a + b, 0), sum = avgByDow.reduce((a, b) => a + b, 0);
  const open = avgByDow.filter((v) => v > 0).length;
  if (!total || !sum || total < open) return null;
  const out: number[] = avgByDow.map((v) => (v > 0 ? 1 : 0));
  const rest = total - open;
  const raw = avgByDow.map((v) => (v / sum) * rest);
  raw.forEach((v, i) => { out[i] += Math.floor(v); });
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => ({ i, f: v - Math.floor(v) })).filter((x) => avgByDow[x.i] > 0).sort((a, b) => b.f - a.f || avgByDow[b.i] - avgByDow[a.i]);
  for (let k = 0; left > 0 && order.length; k = (k + 1) % order.length, left--) out[order[k].i]++;
  return out;
}

/** 지난 주 근무를 이번 주로 복사한다. 이미 근무가 있는 직원·날짜는 건드리지 않는다. */
export function copyWeek(shifts: Shift[], fromWeek: string, toWeek: string, newId: () => string): Shift[] {
  const src = weekDays(fromWeek), dst = weekDays(toWeek);
  const has = new Set(shifts.filter((s) => dst.includes(s.date)).map((s) => `${s.staffId}|${s.date}`));
  return shifts.filter((s) => src.includes(s.date)).map((s) => ({ ...s, id: newId(), date: dst[src.indexOf(s.date)], createdAt: undefined, createdBy: undefined })).filter((s) => !has.has(`${s.staffId}|${s.date}`));
}
