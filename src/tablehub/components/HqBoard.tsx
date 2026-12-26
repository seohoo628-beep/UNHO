"use client";

// 전 매장 신호등·랭킹 보드(프랜차이즈 본사·다점포 대표 전용) — 보여 주기만 하는 컴포넌트.
// 권한 없음(allowed=false)이면 매장 이름·숫자를 하나도 그리지 않고 안내만 보여 준다.
import React from "react";
import {
  HQ_SIGNAL_LABEL, HQ_SORT_KEYS, HQ_SORT_LABEL, HQ_THRESHOLDS,
  formatHqDelta, formatHqPct, formatHqWon, inspectionTargets, mainReason, signalCounts, sortHqRows,
  type HqBoard, type HqSignal, type HqSortKey, type HqStoreRow,
} from "../lib/hqBoard";
import type { StoreId } from "../lib/types";

export interface HqBoardViewProps {
  board: HqBoard;
  sort: HqSortKey;
  onSort?: (k: HqSortKey) => void;
  onOpenStore?: (storeId: StoreId) => void;
}

export function SignalBadge({ signal }: { signal: HqSignal }) {
  const tone = signal === "green" ? "good" : signal === "yellow" ? "warn" : signal === "red" ? "bad" : "";
  return <span className={`th-tag th-hqb-sig sig-${signal}${tone ? ` ${tone}` : ""}`}><i aria-hidden="true" />{HQ_SIGNAL_LABEL[signal]}</span>;
}

function RateValue({ v, kind }: { v: number | null; kind: "cost" | "labor" | "profit" }) {
  if (v == null) return <span className="th-muted">—</span>;
  if (kind === "cost") {
    const tone = v >= HQ_THRESHOLDS.costRed ? "th-neg" : v >= HQ_THRESHOLDS.costYellow ? "th-hqb-warn" : "";
    return <span className={tone}>{v}%</span>;
  }
  if (kind === "labor") {
    const tone = v >= HQ_THRESHOLDS.laborRed ? "th-neg" : v >= HQ_THRESHOLDS.laborYellow ? "th-hqb-warn" : "";
    return <span className={tone}>{v}%</span>;
  }
  const tone = v <= HQ_THRESHOLDS.profitRed ? "th-neg" : v < HQ_THRESHOLDS.profitYellow ? "th-hqb-warn" : "th-pos";
  return <span className={tone}>{v}%</span>;
}

function monthTitle(month: string): string {
  return `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`;
}

export function HqBoardView({ board, sort, onSort, onOpenStore }: HqBoardViewProps) {
  if (!board.allowed) {
    return (
      <div className="th-card th-hqb-gate" role="note">
        <h2>전 매장 보드를 열 수 없습니다</h2>
        <p className="th-muted" style={{ margin: "8px 0 0", lineHeight: 1.7 }}>{board.reason}</p>
      </div>
    );
  }
  const ranked = sortHqRows(board.rows, sort);
  const targets = inspectionTargets(board.rows, 3);
  const counts = signalCounts(board.rows);
  const day = Number(board.today.slice(8, 10));

  return (
    <div className="th-hqb">
      <div className="th-hqb-counts" aria-label="신호등 요약">
        <span className="th-hqb-chip red"><i aria-hidden="true" />개선 필요 <b>{counts.red}</b></span>
        <span className="th-hqb-chip yellow"><i aria-hidden="true" />주의 <b>{counts.yellow}</b></span>
        <span className="th-hqb-chip green"><i aria-hidden="true" />양호 <b>{counts.green}</b></span>
        <span className="th-hqb-chip none"><i aria-hidden="true" />데이터 없음 <b>{counts.none}</b></span>
      </div>

      <section className="th-card th-hqb-inspect" aria-label="우선 점검 매장">
        <div className="th-cardhead">
          <div>
            <h2>우선 점검 매장</h2>
            <div className="th-muted th-small">신호등이 나쁜 매장부터 최대 3곳입니다. 누르면 그 매장 홈으로 바로 들어갑니다.</div>
          </div>
          <span className="th-tag">하위 {targets.length}곳</span>
        </div>
        {targets.length === 0 ? (
          <div className="th-empty">점검할 매장 기록이 아직 없습니다.</div>
        ) : (
          <ol className="th-hqb-tlist">
            {targets.map((r, i) => (
              <li key={r.storeId}>
                <button type="button" className={`th-hqb-tcard sig-${r.signal}`} onClick={() => onOpenStore?.(r.storeId)} aria-label={`${r.name} 매장 홈으로`}>
                  <span className="num" aria-hidden="true">{i + 1}</span>
                  <span className="grow">
                    <span className="top"><b>{r.name}</b><SignalBadge signal={r.signal} /></span>
                    <span className="why">{mainReason(r)}{r.reasons.length > 1 ? ` 외 ${r.reasons.length - 1}건` : ""}</span>
                    <span className="nums">원가율 {formatHqPct(r.costRate)} · 인건비율 {formatHqPct(r.laborRate)} · 영업이익률 {formatHqPct(r.profitRate)}</span>
                  </span>
                  <span className="arrow" aria-hidden="true">›</span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="th-card th-hqb-board" aria-label="전 매장 랭킹">
        <div className="th-cardhead">
          <div>
            <h2>전 매장 랭킹</h2>
            <div className="th-muted th-small">{monthTitle(board.month)} 1일~{day}일 실적 · 기준일 {board.today}</div>
          </div>
        </div>
        <div className="th-hqb-sort" role="group" aria-label="정렬 기준">
          {HQ_SORT_KEYS.map((k) => (
            <button type="button" key={k} className={sort === k ? "on" : ""} aria-pressed={sort === k} onClick={() => onSort?.(k)}>{HQ_SORT_LABEL[k]}</button>
          ))}
        </div>
        <div className="th-hqb-rows">
          {ranked.map((r, i) => (
            <HqStoreCard key={r.storeId} row={r} rank={r.data ? i + 1 : null} onOpen={onOpenStore} />
          ))}
        </div>
        <p className="th-small th-muted th-hqb-note">
          당월 = 이번 달 1일~오늘(실매출은 POS 월별 원본이 있으면 POS 실매출, 없으면 장부 매출) · 전월 = 지난달 전체 · 영업이익은 세금 미반영 추정치입니다.
          신호등 기준: 원가율 38%↑ · 인건비율 35%↑ · 영업이익률 0%↓ · 오늘 마감 미제출 → 빨강(개선 필요), 원가율 35%↑ · 인건비율 30%↑ · 영업이익률 5% 미만 → 노랑(주의).
          기록이 없는 매장은 숫자를 만들지 않고 「데이터 없음」·「—」로 표시합니다.
        </p>
      </section>
    </div>
  );
}

function HqStoreCard({ row: r, rank, onOpen }: { row: HqStoreRow; rank: number | null; onOpen?: (storeId: StoreId) => void }) {
  return (
    <article className={`th-hqb-row sig-${r.signal}`} data-store={r.storeId}>
      <div className="th-hqb-rowtop">
        <span className="rank" aria-label={rank ? `${rank}위` : "순위 없음"}>{rank ?? "—"}</span>
        <div className="grow">
          <div className="nm"><b>{r.name}</b><SignalBadge signal={r.signal} /></div>
          <div className="sub">{mainReason(r)}{r.reasons.length > 1 ? ` 외 ${r.reasons.length - 1}건` : ""}</div>
        </div>
        <button type="button" className="th-btn sm" onClick={() => onOpen?.(r.storeId)} aria-label={`${r.name} 매장 열기`}>열기</button>
      </div>
      <dl className="th-hqb-nums">
        <div className="wide">
          <dt>당월 실매출</dt>
          <dd>
            <b>{formatHqWon(r.currentSales)}</b>
            <small className={r.salesDeltaPct == null ? "" : r.salesDeltaPct >= 0 ? "th-pos" : "th-neg"}>{formatHqDelta(r.salesDeltaPct)}</small>
          </dd>
        </div>
        <div><dt>전월 실매출</dt><dd>{formatHqWon(r.prevSales)}</dd></div>
        <div><dt>원가율</dt><dd>{r.costRate == null ? <span className="th-muted">—</span> : <RateValue v={r.costRate} kind="cost" />}</dd></div>
        <div><dt>인건비율</dt><dd>{r.laborRate == null ? <span className="th-muted">—</span> : <RateValue v={r.laborRate} kind="labor" />}</dd></div>
        <div><dt>영업이익(률)</dt><dd>{r.profit == null ? <span className="th-muted">—</span> : <>{formatHqWon(r.profit)} <em className={r.profitRate == null ? "" : r.profitRate <= HQ_THRESHOLDS.profitRed ? "th-neg" : r.profitRate < HQ_THRESHOLDS.profitYellow ? "th-hqb-warn" : ""}>({formatHqPct(r.profitRate)})</em></>}</dd></div>
        <div>
          <dt>오늘 마감</dt>
          <dd>{r.closedToday == null ? <span className="th-muted">—</span> : r.closedToday ? <span className="th-pos">제출</span> : <span className="th-neg">미제출</span>}</dd>
        </div>
      </dl>
    </article>
  );
}
