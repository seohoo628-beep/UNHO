"use client";

// 매출 분석 → 「시간대별」 탭.
// FirstPOS 시간대별 매출(poshourly: 000183 당일매출상세현황 · mob_sale_time010.do) 기록으로 00~23시 막대·
// 피크타임 Top 3·인력 배치 참고를 보여 준다. 매장 범위는 상단 매장 선택(th.storeIds)을 따르고 기간은 최근 4·8·12주·전체다.
import Link from "next/link";
import { useMemo, useState } from "react";
import { useTh } from "@th/lib/store";
import { Kpi } from "@th/components/ui";
import { storeName } from "@th/lib/stores";
import { man } from "@th/lib/finance";
import {
  HOURLY_DEFAULT_RANGE, HOURLY_RANGES, hourlyRangeFrom, posHourlyDateBounds, staffingHints, summarizePosHourly, type HourlyRangeKey,
} from "@th/lib/posHourly";
import type { PosHourly } from "@th/lib/types";

const won = (n: number) => Math.round(n).toLocaleString("ko-KR");

export function HourlySalesPanel() {
  const th = useTh();
  const [range, setRange] = useState<HourlyRangeKey>(HOURLY_DEFAULT_RANGE);

  const mine = useMemo(() => th.all<PosHourly>("poshourly").filter((r) => th.storeIds.includes(r.storeId)), [th]);
  const bounds = useMemo(() => posHourlyDateBounds(mine), [mine]);

  const presetFrom = hourlyRangeFrom(range, th.today);
  const from = presetFrom ?? bounds?.first ?? th.today;
  const to = presetFrom ? th.today : bounds?.last ?? th.today;

  const sum = useMemo(() => summarizePosHourly(mine, { from, to }), [mine, from, to]);
  const hints = useMemo(() => staffingHints(sum), [sum]);
  const storeLabel = th.storeIds.length === 1 ? storeName(th.storeIds[0]) : "전체 매장";

  // 시간대별 매출 기록이 아직 하나도 없을 때 — 어디서 들어오는지 안내한다.
  if (!bounds) {
    return (
      <div className="th-card th-hourly-empty">
        <div className="th-cardhead">
          <div><h2>시간대별 매출</h2><div className="th-muted th-small">{storeLabel}</div></div>
        </div>
        <div className="th-empty">
          <b className="th-strong">시간대별 매출 기록이 아직 없습니다.</b><br />
          매장·사무실 PC의 FirstPOS 자동 동기화(<code>scripts/firstpos-sync</code>)가 당일매출상세현황(000183)의 영수 시각을 시간대별로 묶어 보내면 00~23시 막대와 피크타임이 자동으로 채워집니다.<br />
          모바일 시간대별 매출(mob_sale_time010.do) 표로도 들어옵니다.
        </div>
        <div className="th-actions" style={{ justifyContent: "center", marginTop: 12 }}>
          <Link href="/tablehub/settings?tab=pos" className="th-btn pri">포스 연동 설정</Link>
        </div>
      </div>
    );
  }

  const peakHours = new Set(sum.peaks.map((p) => p.hour));
  const activeHours = sum.hours.filter((h) => h.total > 0).length;
  const top = sum.peaks[0];

  return (
    <div className="th-hourly">
      <div className="th-card th-hourly-filter">
        <div className="th-menufilter-g">
          <span className="th-muted th-small">기간</span>
          <div className="th-seg" role="group" aria-label="기간">
            {HOURLY_RANGES.map((r) => (
              <button key={r} type="button" className={range === r ? "on" : ""} aria-pressed={range === r} onClick={() => setRange(r)}>{r}</button>
            ))}
          </div>
        </div>
        <div className="th-muted th-small th-hourly-period">
          {storeLabel} · {from} — {to} · {sum.days}일 · 전체 기록 {bounds.first} — {bounds.last}
        </div>
      </div>

      {sum.total <= 0 ? (
        <div className="th-card">
          <div className="th-empty">
            선택한 기간에 시간대별 매출 기록이 없습니다. (현재 기록: {bounds.first} ~ {bounds.last})
            <div style={{ marginTop: 12 }}><button type="button" className="th-btn sm" onClick={() => setRange("전체")}>기록 있는 기간 보기</button></div>
          </div>
        </div>
      ) : (
        <>
          <div className="th-grid c4 th-hourlykpis">
            <Kpi label="시간대별 매출 합계" value={won(sum.total)} unit="원" sub={`${sum.days}일 · 일평균 ${won(sum.days ? sum.total / sum.days : 0)}원`} />
            <Kpi label="피크타임 1위" value={top ? top.label : "—"} sub={top ? `${won(top.total)}원 · ${top.count}건 · 비중 ${top.share}%` : ""} />
            <Kpi label="피크 Top 3 집중도" value={String(sum.topShare)} unit="%" sub={sum.peaks.map((p) => p.label).join(" · ")} />
            <Kpi label="영수건수" value={won(sum.count)} unit="건" sub={`매출 있는 시간 ${activeHours}개 · 하루 평균 ${sum.days ? Math.round((sum.count / sum.days) * 10) / 10 : 0}건`} />
          </div>

          <div className="th-card">
            <div className="th-cardhead">
              <div>
                <h2>시간대별 매출 (00~23시)</h2>
                <div className="th-muted th-small">막대 = 시간대 실매출 · 진한 막대 = 피크 Top 3 · 시간대 합계는 POS 시간대별 매출 원본 기준입니다(일별 손익과 별도)</div>
              </div>
            </div>
            <div className="th-hbars hours th-hourbars">
              {sum.hours.map((h) => (
                <div key={h.hour} className={`${peakHours.has(h.hour) ? "best " : ""}${h.total <= 0 ? "zero" : ""}`.trim() || undefined}>
                  <span className="k">{h.label}</span>
                  <span className="track"><i style={{ width: `${h.total > 0 ? Math.max(1.5, h.bar) : 0}%` }} /></span>
                  <b>{h.total > 0 ? `${man(h.total)}원` : "0원"}</b>
                  <em>{h.count > 0 ? `${h.count}건` : ""}</em>
                </div>
              ))}
            </div>
          </div>

          <div className="th-grid c2 th-hourlybottom">
            <div className="th-card">
              <div className="th-cardhead">
                <div><h2>피크타임 Top 3</h2><div className="th-muted th-small">매출이 가장 높은 세 시간대 · 기간 합계 기준</div></div>
              </div>
              <ol className="th-peaklist">
                {sum.peaks.map((p) => (
                  <li key={p.hour} className={`th-peakrow r${p.rank}`}>
                    <span className={`no${p.rank === 1 ? " top" : ""}`}>{p.rank}</span>
                    <div className="body">
                      <div className="line">
                        <b className="hr">{p.label}</b>
                        <span className="rg">{p.rangeLabel}</span>
                        <span className="amt">{won(p.total)}원</span>
                        <span className="share">{p.share}%</span>
                      </div>
                      <div className="bar" role="img" aria-label={`${p.label} 피크 매출 비중 ${p.share}%`}><i style={{ width: `${Math.max(1.5, p.bar)}%` }} /></div>
                      <div className="sub th-muted th-small">{p.count}건 · 일평균 {won(p.avg)}원 · 하루 평균 {sum.days ? Math.round((p.count / sum.days) * 10) / 10 : 0}건</div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div className="th-card">
              <div className="th-cardhead">
                <div><h2>인력 배치 참고</h2><div className="th-muted th-small">POS 영수 시각 기준 · 실제 근무표·휴게 시간과 함께 보세요</div></div>
              </div>
              <ul className="th-staffhints">
                {hints.map((h) => (
                  <li key={h.key} className={`th-staffhint k-${h.key}`}>
                    <span className="t">{h.title}</span>
                    <span className="b">{h.body}</span>
                  </li>
                ))}
              </ul>
              <p className="th-small th-muted" style={{ margin: "10px 0 0" }}>피크타임은 매출 기준입니다. 영수 건수는 위 표와 Top 3 줄에서 함께 볼 수 있습니다.</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
