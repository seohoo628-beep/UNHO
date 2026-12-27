"use client";

// 장부 「돈 들어온 것·나간 것」 기간 탐색기.
// 일·주·월·년 어느 기간에서도 ‹ 이전 · 다음 › 화살표로 옮기고, 가운데에서
//  · 월 → 「2026년 12월」 목록(2025년 1월 ~ 이번 달)에서 바로 점프
//  · 년 → 「2026년」 목록(2025년 ~ 올해)에서 바로 점프
//  · 일·주 → 날짜 선택(캘린더)으로 바로 점프
// 미래 기간(오늘 이후)과 2025년 이전은 화살표를 막는다. 오늘이 아닌 기간을 보고 있으면 「이번 달」 등으로 돌아온다.
import { periodRange, type Period } from "@th/lib/finance";
import {
  currentPeriodLabel, isCurrentPeriod, monthOptions, navAvailability, PERIOD_NAV_MIN_DATE, shiftAnchor, yearOptions,
} from "@th/lib/periodNav";

function Chevron({ left }: { left?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={left ? "m14.5 6-6 6 6 6" : "m9.5 6 6 6-6 6"} />
    </svg>
  );
}

export function PeriodNavigator({ period, anchor, today, onChange }: {
  period: Period;
  anchor: string; // 기준일 YYYY-MM-DD
  today: string; // 오늘 YYYY-MM-DD
  onChange: (anchor: string) => void;
}) {
  const { canPrev, canNext } = navAvailability(period, anchor, today);
  const { from } = periodRange(period, anchor);
  const unit = period === "일" ? "일" : period === "주" ? "주" : period === "월" ? "달" : "해";
  const prevLabel = `이전 ${unit}`;
  const nextLabel = `다음 ${unit}`;
  return (
    <div className="th-pnav" role="group" aria-label="기간 이동">
      <button type="button" className="th-pnav-arrow" aria-label={prevLabel} title={prevLabel} disabled={!canPrev} onClick={() => onChange(shiftAnchor(period, anchor, -1))}>
        <Chevron left />
      </button>
      {period === "월" && (
        <span className="th-pnav-pick">
          <select
            className="th-pnav-sel" aria-label="연월 선택" value={anchor.slice(0, 7)}
            onChange={(e) => e.target.value && onChange(`${e.target.value}-01`)}
          >
            {monthOptions(today, anchor).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </span>
      )}
      {period === "년" && (
        <span className="th-pnav-pick">
          <select
            className="th-pnav-sel" aria-label="연도 선택" value={anchor.slice(0, 4)}
            onChange={(e) => e.target.value && onChange(`${e.target.value}-01-01`)}
          >
            {yearOptions(today, anchor).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </span>
      )}
      {(period === "일" || period === "주") && (
        <input
          className="th-pnav-sel th-pnav-date" type="date"
          aria-label={period === "일" ? "날짜 선택" : "주간 선택 — 날짜를 고르면 그 주를 봅니다"}
          value={period === "일" ? anchor : from} min={PERIOD_NAV_MIN_DATE} max={today}
          onChange={(e) => e.target.value && onChange(e.target.value)}
        />
      )}
      <button type="button" className="th-pnav-arrow" aria-label={nextLabel} title={nextLabel} disabled={!canNext} onClick={() => onChange(shiftAnchor(period, anchor, 1))}>
        <Chevron />
      </button>
      {!isCurrentPeriod(period, anchor, today) && (
        <button type="button" className="th-pnav-now" onClick={() => onChange(today)}>{currentPeriodLabel(period)}</button>
      )}
    </div>
  );
}
