"use client";

// 홈(/tablehub) 맨 위 「어제 · 이번 주 · 이번 달」 3대 핵심 지표 — 모바일 전용(≤980px). 순백/오프화이트 바탕에 딥 차콜 글자, 포인트 컬러 딥 그린(#0F766E) 한 색.
// · 어제 실매출(완결 기준)을 메인 카드로 크게, 이번 주 · 이번 달을 나란히 둔다.
// · 각 카드에 매출 · 진짜 남은 돈(추정) · 전주/전월 대비 % 를 함께 보여 주고, 카드를 누르면 그 기간이 걸린 장부(/tablehub/ledger)로 간다.
// · 이번 달 인건비 · 식자재 · 지출을 누르면 분류 필터가 걸린 장부로 간다.
// · 영업 중인 오늘 실매출은 맨 아래에 작게 보조 표기한다(0원이거나 부분일 때 당황스럽지 않게).
// 숫자는 장부(tx)·고정비·명부·근태에서 계산한 값만 쓰고, 기록이 없으면 「기록 없음」으로 정직하게 표시한다(가짜 숫자 금지).
// 기록이 하나도 없는 새 매장에는 0원 대신 사업자등록증 확인 → 영수증 1장 찍기 2단계 시작 카드를 보여 준다.
import Link from "next/link";
import type { HomeKpiCard, HomeKpiResult } from "../lib/homeKpi";
import { EmptyStoreStartCard } from "./EmptyStoreStartCard";

export interface HomeSnapshotProps {
  dateLabel: string; // "12월 26일 토요일"
  todaySales: number;
  todayProfit: number; // 오늘 내 주머니에 진짜 남은 돈(추정) = 매출 − 오늘 나간 돈
  hasTodaySales: boolean;
  lastWeekSales: number; // 지난주 같은 요일 매출
  wowDiff: number | null; // 전주 대비 % — 지난주 같은 요일 기록이 없으면 null
  hasAnyData: boolean; // 장부·이번 달 마감 기록이 하나라도 있는지
  kpi: HomeKpiResult; // 어제 · 이번 주 · 이번 달 3대 지표(홈Kpi.ts)
}

const won = (n: number) => Math.round(n).toLocaleString("ko-KR");
const pctText = (v: number | null) => (v == null ? "기록 없음" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)}%`);

/** 카드 하나 — 매출 · 진짜 남은 돈(추정) · 전주/전월 대비 %. 누르면 그 기간 장부로 이동한다. */
function KpiCard({ c, main }: { c: HomeKpiCard; main?: boolean }) {
  const up = c.comparePct != null && c.comparePct > 0;
  return (
    <Link className={`th-kpcard${main ? " main" : ""}`} href={c.href} aria-label={`${c.label} ${c.rangeLabel} 장부 보기`} data-kpi={c.key}>
      <span className="th-kpcard-top">
        <span className="th-kpcard-lbl">{c.label}</span>
        {main && <span className="th-kpcard-badge">완결</span>}
        <span className="th-kpcard-arrow" aria-hidden="true">›</span>
      </span>
      <span className="th-kpcard-range">{c.rangeLabel}</span>
      {c.hasSales
        ? <b className="th-kpcard-val">{won(c.sales)}<small>원</small></b>
        : <b className="th-kpcard-val none">기록 없음</b>}
      <span className="th-kpcard-row"><em>{main ? "진짜 남은 돈 (추정)" : "남은 돈 (추정)"}</em><b className={c.profit < 0 ? "neg" : ""}>{c.hasSales ? `${c.profit < 0 ? "−" : ""}${won(Math.abs(c.profit))}원` : "—"}</b></span>
      <span className="th-kpcard-row"><em>{c.compareLabel}</em><b className={up ? "pos" : ""}>{pctText(c.comparePct)}</b></span>
      <span className="th-kpcard-cmp">{c.compareSub}</span>
    </Link>
  );
}

export function HomeSnapshot(p: HomeSnapshotProps) {
  // 새 매장(기록 없음): 0원 대신 2단계 시작 카드. 모바일·데스크톱 모두 보여 준다.
  if (!p.hasAnyData) return <EmptyStoreStartCard />;

  const k = p.kpi;
  const wow = p.wowDiff;
  const wowUp = wow != null && wow > 0;
  return (
    <section className="th-hs" aria-label="어제·이번 주·이번 달 요약">
      <div className="th-kpcards">
        <KpiCard c={k.yesterday} main />
        <div className="th-kpsub">
          <KpiCard c={k.week} />
          <KpiCard c={k.month} />
        </div>
      </div>

      <div className="th-kpcosts" aria-label="이번 달 나간 돈">
        <div className="th-kpcosts-h"><span>이번 달 나간 돈</span><b>{won(k.costs.spend)}원</b></div>
        <div className="th-kpcosts-grid">
          <Link href={k.costHrefs.labor} data-cost="인건비"><span>인건비</span><b>{won(k.costs.labor)}원</b></Link>
          <Link href={k.costHrefs.food} data-cost="식자재"><span>식자재</span><b>{won(k.costs.food)}원</b></Link>
          {/* 지출은 인건비·식자재까지 포함한 전체 나간 돈이다(합계 칸). 인건비·식자재와 나란히 있어 부분 항목처럼 보이지 않게 「전체」를 붙인다. */}
          <Link href={k.costHrefs.spend} data-cost="지출"><span>지출(전체)</span><b>{won(k.costs.spend)}원</b></Link>
        </div>
      </div>

      <div className="th-kptoday" aria-label="오늘 실매출">
        <div className="th-kptoday-row">
          <span className="th-kptoday-lbl">오늘 실매출</span>
          <b className={`th-kptoday-val${p.hasTodaySales ? "" : " none"}`}>{p.hasTodaySales ? `${won(p.todaySales)}원` : "기록 없음"}</b>
        </div>
        <div className="th-kptoday-sub">
          {p.hasTodaySales
            ? <>진짜 남은 돈(추정) {p.todayProfit < 0 ? "−" : ""}{won(Math.abs(p.todayProfit))}원 · 총매출에서 오늘 나간 돈을 뺀 금액</>
            : <>아직 오늘 매출 기록이 없습니다 · 오늘 매출을 입력하면 바로 계산됩니다</>}
          {" · "}
          {wow != null
            ? <>지난주 같은 요일보다 <b className={wowUp ? "pos" : ""}>{wow > 0 ? "+" : wow < 0 ? "−" : ""}{Math.abs(wow)}%</b></>
            : p.lastWeekSales > 0 ? "지난주 같은 요일보다 — 오늘 매출이 입력되면 비교해 드립니다" : "지난주 같은 요일 기록이 없습니다"}
        </div>
      </div>
      <div className="th-kptoday-date">{p.dateLabel} 기준 · 카드를 누르면 그 기간 장부가 열립니다</div>
    </section>
  );
}
