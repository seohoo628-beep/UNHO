import { redirect } from "next/navigation";
import { requireAppUser } from "@/lib/auth";
import { canViewFinance } from "@/lib/finance";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSetting } from "@/lib/settings";
import { CHANNELS, CHANNEL_LABEL, kstDate, lastDays, type Channel } from "@/lib/channelSales";
import { CHANNEL_KEYS, readKey, type ChannelKeyDef } from "@/lib/channels/config";
import { ChannelCard, SyncAllButton } from "./ChannelSalesClient";
import "../hub/hub.css";
import "./channel-sales.css";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Row = { channel: Channel; sale_date: string; orders: number; qty: number; revenue: number; canceled: number; top_items: { name: string; qty: number; revenue: number }[] };
type Log = { channel: Channel; ran_at: string; ok: boolean; message: string | null };
const won = (v: number) => Math.round(v || 0).toLocaleString("ko-KR");
const md = (d: string) => d.slice(5).replace("-", "/");

// 판매 채널 매출 연동. 매일 06:50에 스마트스토어·카페24·쿠팡 주문을 읽어 하루 단위로 합친다.
// 홈(/hub)·테이블허브와 같은 라이트 톤(.cs)으로 표시한다.
export default async function ChannelSalesPage({ searchParams }: { searchParams?: { cafe24?: string } }) {
  const user = await requireAppUser();
  if (!canViewFinance(user)) redirect("/hub");
  const db = createSupabaseServerClient();
  const today = kstDate(new Date());
  const days = lastDays(today, 30);

  const [salesRes, logRes] = await Promise.all([
    db.from("channel_sales_daily").select("channel, sale_date, orders, qty, revenue, canceled, top_items").gte("sale_date", days[0]).order("sale_date", { ascending: false }).limit(500),
    db.from("channel_sync_log").select("channel, ran_at, ok, message").order("ran_at", { ascending: false }).limit(30),
  ]);
  const missing = !!salesRes.error;
  const rows = (salesRes.data ?? []) as Row[];
  const logs = (logRes.data ?? []) as Log[];

  const status = await Promise.all(
    CHANNELS.map(async (c) => {
      const defs = CHANNEL_KEYS[c] as readonly ChannelKeyDef[];
      const have = await Promise.all(defs.map(async (d) => !!(await readKey(d))));
      const fromEnv = defs.every((d) => !!process.env[d.env]?.trim());
      const linked = c !== "cafe24" || !!(await getSetting("cafe24_refresh_token"));
      return { channel: c, label: CHANNEL_LABEL[c], configured: have.every(Boolean), fromEnv, linked, fields: defs.map((d, i) => ({ key: d.key, label: d.label, secret: !!d.secret, saved: have[i] })), last: logs.find((l) => l.channel === c) ?? null };
    })
  );

  const sum = (pred: (r: Row) => boolean) => rows.filter(pred).reduce((a, r) => a + r.revenue, 0);
  const month = today.slice(0, 7);
  const yesterday = days[days.length - 2];
  const byDay = days.slice().reverse().map((d) => ({ d, cells: CHANNELS.map((c) => rows.find((r) => r.channel === c && r.sale_date === d) ?? null) }));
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
          <p>스마트스토어 · 카페24 · 쿠팡 주문을 매일 06:50에 가져와 채널별 일 매출로 합칩니다. 금액은 결제 금액(VAT 포함, 취소·반품 제외)이고 주문자 정보는 저장하지 않습니다.</p>
        </div>
        <div className="cs-actions">
          <SyncAllButton />
        </div>
      </header>

      {searchParams?.cafe24 && (
        <div className="cs-flash" role="status"><b>카페24</b><span>{searchParams.cafe24}</span></div>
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
        {CHANNELS.map((c) => (
          <div key={c} className="cs-kpi">
            <div className="cs-kpi-lbl">{CHANNEL_LABEL[c]}</div>
            <div className="cs-kpi-val">{won(sum((r) => r.channel === c && r.sale_date.startsWith(month)))}원</div>
            <div className="cs-kpi-sub">이번 달</div>
          </div>
        ))}
      </section>

      <section className="cs-cards" aria-label="채널 연결">
        {status.map((s) => <ChannelCard key={s.channel} s={s} isOwner={user.role === "owner"} />)}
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
                  {CHANNELS.map((c) => <th key={c} className="cs-num">{CHANNEL_LABEL[c]}</th>)}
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
            <table className="cs-tbl">
              <thead><tr><th>상품</th><th className="cs-num">수량</th><th className="cs-num">매출</th></tr></thead>
              <tbody>{topItems.map(([name, v]) => <tr key={name}><td>{name}</td><td className="cs-num">{won(v.qty)}</td><td className="cs-num">{won(v.revenue)}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}

      <p className="cs-foot">매일 06:50 자동 동기화 · 주문자 정보는 저장하지 않습니다</p>
    </div>
  );
}
