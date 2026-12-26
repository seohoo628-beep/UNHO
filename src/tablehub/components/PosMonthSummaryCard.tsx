"use client";

// 대시보드 「이번 달 마감」 요약 카드 — FirstPOS 월별종합(posmonth) 원본을 자동으로 요약한다.
// (posmonth 는 내부 기록 종류 이름이고, 화면에는 사장님 말로 「이번 달 마감」이라고 쓴다.)
// 일별 장부(tx)와는 따로 보여 주며 합산하지 않는다. posmonth 가 없으면 한 줄 안내만 남긴다.
import Link from "next/link";
import { useState } from "react";
import { useTh } from "@th/lib/store";
import { posMonthBoard } from "@th/lib/posMonth";
import { deltaPctText } from "@th/lib/kpiLabels";
import type { PosMonth } from "@th/lib/types";

const won = (n: number) => Math.round(n).toLocaleString("ko-KR");
const short = (n: number) => (n >= 10000 ? `${Math.round(n / 10000).toLocaleString("ko-KR")}만` : n ? won(n) : "-");
const monthOf = (m: string) => `${Number(m.slice(5))}월`;

export function PosMonthSummaryCard() {
  const th = useTh();
  const [yearPick, setYearPick] = useState("");
  const records = th.of<PosMonth>("posmonth");

  if (records.length === 0) {
    return (
      <Link className="th-card th-posmonth-link" href="/tablehub/analysis?tab=posmonth">
        <span className="th-strong">이번 달 마감 올리기 →</span>
        <span className="th-muted th-small">FirstPOS 「매출관리 → 월별종합」 엑셀을 올리면 POS 기준 이번 달·올해 매출이 여기에 자동으로 나타납니다.</span>
      </Link>
    );
  }

  const board = posMonthBoard(records, th.today, yearPick);
  const { totals, latest, rows } = board;
  // 선택한 매장 범위 중 일부 매장만 POS 기록이 있으면 이 카드는 그 매장들의 POS 합계라는 것을 밝힌다.
  const posStores = new Set(records.map((r) => r.storeId));
  const partialScope = th.storeIds.some((s) => !posStores.has(s));
  const peak = Math.max(1, ...rows.map((r) => r?.net ?? 0));
  const latestIdx = latest ? Number(latest.month.slice(5)) - 1 : -1;
  const gapTotal = board.filled.filter((r) => r.gap).reduce((a, r) => a + Math.abs(r.gapAmount), 0);
  const gapMonthsText = board.gapMonths.map(monthOf).join(", ");

  return (
    <div className="th-card th-posmonth">
      <div className="th-cardhead">
        <div>
          <h2>이번 달 마감 <span className="th-tag">POS 원본</span></h2>
          <div className="th-muted th-small">일별 장부와 별도 · 합산 안 함 · 엑셀 업로드·API 수신 시 자동 반영{partialScope ? ` · POS 기록이 있는 매장만 (${posStores.size}/${th.storeIds.length}곳)` : ""}</div>
        </div>
        <div className="th-actions">
          {board.gapCount > 0 && <span className="th-tag warn" title={`${gapMonthsText} 결제합계가 실매출과 다릅니다`}>확인 {board.gapCount}건</span>}
          {board.years.length > 1 && (
            <select className="th-input" style={{ width: "auto" }} value={board.year} onChange={(e) => setYearPick(e.target.value)} aria-label="POS 연도">
              {[...new Set([board.year, ...board.years])].sort().reverse().map((y) => <option key={y} value={y}>{y}년</option>)}
            </select>
          )}
          <Link className="th-btn sm" href="/tablehub/analysis?tab=posmonth">이번 달 마감 →</Link>
        </div>
      </div>

      <div className="th-pmstats">
        <div className="th-pmstat">
          <div className="lbl">{board.year}년 연간 누적 실매출</div>
          <div className="val">{won(totals.net)}<small>원</small></div>
          <div className="sub">총 영수 {won(totals.count)}건 · 평균 객단가 {won(totals.avgTicket)}원</div>
        </div>
        <div className="th-pmstat">
          <div className="lbl">최신 월{latest ? `(${monthOf(latest.month)})` : ""} 실매출{latest && latest.month === th.today.slice(0, 7) && <span className="th-tag">진행 중</span>}</div>
          {latest ? (
            <>
              <div className="val">{won(latest.net)}<small>원</small></div>
              <div className="sub">
                {board.mom == null
                  ? <span>전월 기록 없음</span>
                  : <span className={board.mom >= 0 ? "th-pos th-strong" : "th-neg th-strong"}>전월 대비 {deltaPctText(board.mom)}</span>}
                <span> · 영업 {latest.businessDays}일 · 객단가 {won(latest.avgTicket)}원</span>
              </div>
            </>
          ) : <div className="sub th-muted">이 해 기록이 없습니다</div>}
        </div>
      </div>

      <Link className="th-pmchart" href="/tablehub/analysis?tab=posmonth" aria-label={`${board.year}년 POS 월별 실매출 — 이번 달 마감 열기`}>
        <div className="th-pmbars" role="img" aria-label={`${board.year}년 POS 월별 실매출 막대`}>
          {rows.map((r, i) => (
            <div
              key={i}
              className={`col${i === latestIdx ? " now" : ""}${r?.gap ? " gap" : ""}`}
              title={r ? `${i + 1}월 실매출 ${won(r.net)}원 · 영업 ${r.businessDays}일 · ${won(r.count)}건${r.gap ? ` · 결제합계 불일치 ${won(Math.abs(r.gapAmount))}원` : ""}` : `${i + 1}월 기록 없음`}
            >
              <span className="v">{r ? short(r.net) : ""}</span>
              <div className="track">{r && <i style={{ height: `${Math.max(3, (r.net / peak) * 100)}%` }} />}</div>
              <span className="m">{i + 1}월{r?.gap && <i className="dot" aria-hidden="true" />}</span>
            </div>
          ))}
        </div>
      </Link>
      <div className="th-small th-muted th-pmfoot">
        <span>{board.gapCount > 0 ? `${gapMonthsText} 결제합계가 실매출과 ${won(gapTotal)}원 다릅니다 · 주황 점은 확인이 필요한 달` : "막대를 누르면 「이번 달 마감」 탭이 열립니다"}</span>
      </div>
    </div>
  );
}

/** 매입·매출 탭 상단 한 줄 요약 — 「이번 달 마감」(posmonth) 원본으로 바로 연결한다(일별 장부 목록과 별도 · 합산 안 함). */
export function PosMonthStrip() {
  const th = useTh();
  const records = th.of<PosMonth>("posmonth");
  if (records.length === 0) {
    return (
      <Link className="th-card th-posmonth-link" href="/tablehub/analysis?tab=posmonth">
        <span className="th-strong">이번 달 마감 · POS 엑셀 올리기 →</span>
        <span className="th-muted th-small">FirstPOS 「매출관리 → 월별종합」 엑셀을 올리면 POS 기준 이번 달·올해 매출이 대시보드와 여기에 자동으로 나타납니다.</span>
      </Link>
    );
  }
  const board = posMonthBoard(records, th.today);
  const { totals, latest } = board;
  const posStores = new Set(records.map((r) => r.storeId));
  const partialScope = th.storeIds.some((s) => !posStores.has(s));
  return (
    <Link className="th-card th-posmonth-strip" href="/tablehub/analysis?tab=posmonth" aria-label="이번 달 마감 열기">
      <span className="th-strong th-pmstriplbl">이번 달 마감 <span className="th-tag">POS 원본</span></span>
      {partialScope && <span className="th-muted th-small">POS 기록이 있는 매장만 ({posStores.size}/{th.storeIds.length}곳)</span>}
      <span className="th-pmstripv">
        <span>{board.year}년 <b>{won(totals.net)}원</b></span>
        {latest && <span> · {monthOf(latest.month)} <b>{won(latest.net)}원</b>{board.mom != null && <em className={board.mom >= 0 ? "th-pos" : "th-neg"}> {deltaPctText(board.mom)}</em>}</span>}
      </span>
      <span className="th-btn sm">이번 달 마감 →</span>
    </Link>
  );
}
