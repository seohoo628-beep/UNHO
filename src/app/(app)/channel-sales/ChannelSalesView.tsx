import { CHANNELS, CHANNEL_LABEL } from "@/lib/channelSales";
import { ChannelCard, SyncAllButton, type ChannelCardStatus } from "./ChannelSalesClient";
import "../hub/hub.css";
import "./channel-sales.css";

// 채널 매출 연동 화면(서버 컴포넌트) — 데이터 로딩(page.tsx)과 분리해
// 같은 화면을 미리보기·테스트에서도 그대로 띄울 수 있게 한다.
// 홈(/hub)·테이블허브와 같은 라이트 톤(.cs)으로 표시한다.

/** 이 화면이 보여 주는 채널 — 직접 API 3채널 + 공구(공구 발주서 반영분). */
const VIEW_CHANNELS = [...CHANNELS, "groupbuy"] as const;
type ViewChannel = (typeof VIEW_CHANNELS)[number];
const VIEW_LABEL: Record<ViewChannel, string> = { ...CHANNEL_LABEL, groupbuy: "공구" };

export type ChannelSalesRow = {
  channel: ViewChannel; sale_date: string; orders: number; qty: number; revenue: number; canceled: number;
  top_items: { name: string; qty: number; revenue: number }[];
};

const won = (v: number) => Math.round(v || 0).toLocaleString("ko-KR");
const md = (d: string) => d.slice(5).replace("-", "/");

export type ChannelSalesViewProps = {
  today: string;
  days: string[];
  rows: ChannelSalesRow[];
  status: ChannelCardStatus[];
  isOwner: boolean;
  cafe24Message?: string;
  missing?: boolean;
};

export default function ChannelSalesView({ today, days, rows, status, isOwner, cafe24Message, missing }: ChannelSalesViewProps) {
  const sum = (pred: (r: ChannelSalesRow) => boolean) => rows.filter(pred).reduce((a, r) => a + r.revenue, 0);
  const month = today.slice(0, 7);
  const yesterday = days[days.length - 2];
  const byDay = days.slice().reverse().map((d) => ({ d, cells: VIEW_CHANNELS.map((c) => rows.find((r) => r.channel === c && r.sale_date === d) ?? null) }));
  const maxDay = Math.max(1, ...byDay.map((x) => x.cells.reduce((a, r) => a + (r?.revenue ?? 0), 0)));
  const items = new Map<string, { qty: number; revenue: number }>();
  for (const r of rows) for (const it of r.top_items ?? []) {
    const cur = items.get(it.name) ?? items.set(it.name, { qty: 0, revenue: 0 }).get(it.name)!;
    cur.qty += it.qty; cur.revenue += it.revenue;
  }
  const topItems = [...items.entries()].sort((a, b) => b[1].revenue - a[1].revenue).slice(0, 10);

  return (
    <div className="cs">
      <header className="cs-top">
        <div className="cs-top-txt">
          <div className="cs-eyebrow">매출 연동 · 운호컴퍼니</div>
          <h1>채널 매출 연동</h1>
          <p>카페24 주문은 매일 06:50에 자동으로, 스마트스토어·쿠팡 주문은 운호 ERP 실주문 동기화로 가져와 채널별 일 매출로 합칩니다. 공구는 공구 발주서 집계를 반영합니다. 금액은 결제 금액(VAT 포함, 취소·반품 제외)이고 주문자 정보는 저장하지 않습니다.</p>
        </div>
        <div className="cs-actions">
          <SyncAllButton />
        </div>
      </header>

      {cafe24Message && (
        <div className="cs-flash" role="status"><b>카페24</b><span>{cafe24Message}</span></div>
      )}
      {missing && (
        <div className="cs-notice">
          <b>DB 준비 필요</b>
          <p>Supabase SQL Editor에서 <span className="cs-mono">supabase/migrations/0112_channel_sales.sql</span>을 실행하세요.</p>
        </div>
      )}

      <section className="cs-kpis" aria-label="매출 요약">
        <div className="cs-kpi cs-kpi-lead">
          <div className="cs-kpi-lbl">이번 달 합계</div>
          <div className="cs-kpi-val accent">{won(sum((r) => r.sale_date.startsWith(month)))}원</div>
          <div className="cs-kpi-sub">{Number(month.slice(5, 7))}월 누적 · 결제 금액</div>
        </div>
        <div className="cs-kpi">
          <div className="cs-kpi-lbl">어제 · {md(yesterday)}</div>
          <div className="cs-kpi-val">{won(sum((r) => r.sale_date === yesterday))}원</div>
          <div className="cs-kpi-sub">결제 기준 · 취소 제외</div>
        </div>
        {VIEW_CHANNELS.map((c) => (
          <div key={c} className="cs-kpi">
            <div className="cs-kpi-lbl">{VIEW_LABEL[c]}</div>
            <div className="cs-kpi-val">{won(sum((r) => r.channel === c && r.sale_date.startsWith(month)))}원</div>
            <div className="cs-kpi-sub">이번 달</div>
          </div>
        ))}
      </section>

      <section className="cs-cards" aria-label="채널 연결">
        {status.map((s) => <ChannelCard key={s.channel} s={s} isOwner={isOwner} />)}
      </section>

      <section className="cs-card" aria-label="일별 매출">
        <div className="cs-card-head">
          <div>
            <h2 className="cs-h2">일별 매출</h2>
            <p className="cs-sub">최근 30일 · 결제 금액(취소·반품 제외)</p>
          </div>
        </div>
        {rows.length === 0 ? (
          <p className="cs-empty">아직 가져온 매출이 없습니다. 채널 키를 저장하고 &lsquo;지금 가져오기&rsquo;를 누르세요.</p>
        ) : (
          <div className="cs-tblwrap">
            <table className="cs-tbl">
              <thead>
                <tr>
                  <th>날짜</th>
                  {VIEW_CHANNELS.map((c) => <th key={c} className="cs-num">{VIEW_LABEL[c]}</th>)}
                  <th className="cs-num">합계</th>
                  <th className="cs-num">주문</th>
                  <th className="cs-barcol" aria-label="합계 막대"></th>
                </tr>
              </thead>
              <tbody>
                {byDay.map(({ d, cells }) => {
                  const total = cells.reduce((a, r) => a + (r?.revenue ?? 0), 0);
                  return (
                    <tr key={d}>
                      <td>{md(d)}</td>
                      {cells.map((r, i) => <td key={i} className={`cs-num${r ? "" : " cs-muted"}`}>{r ? won(r.revenue) : "-"}</td>)}
                      <td className="cs-num cs-strong">{won(total)}</td>
                      <td className="cs-num">{cells.reduce((a, r) => a + (r?.orders ?? 0), 0)}</td>
                      <td className="cs-barcol"><div className="cs-bar"><i style={{ width: `${(total / maxDay) * 100}%` }} /></div></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {topItems.length > 0 && (
        <section className="cs-card" aria-label="많이 팔린 상품">
          <div className="cs-card-head">
            <div>
              <h2 className="cs-h2">많이 팔린 상품</h2>
              <p className="cs-sub">최근 30일 · 일별 상위 5개 합산</p>
            </div>
          </div>
          <div className="cs-tblwrap">
            <table className="cs-tbl cs-tbl-items">
              <thead><tr><th>상품</th><th className="cs-num">수량</th><th className="cs-num">매출</th></tr></thead>
              <tbody>{topItems.map(([name, v]) => <tr key={name}><td className="cs-item">{name}</td><td className="cs-num">{won(v.qty)}</td><td className="cs-num">{won(v.revenue)}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}

      <p className="cs-foot">카페24는 매일 06:50 자동 동기화 · 스마트스토어·쿠팡은 운호 ERP 동기화 · 주문자 정보는 저장하지 않습니다</p>
    </div>
  );
}
