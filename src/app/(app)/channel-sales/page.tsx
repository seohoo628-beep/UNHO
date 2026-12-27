import { redirect } from "next/navigation";
import { requireAppUser } from "@/lib/auth";
import { canViewFinance } from "@/lib/finance";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSetting } from "@/lib/settings";
import { CHANNELS, CHANNEL_LABEL, kstDate, lastDays, type Channel } from "@/lib/channelSales";
import { CHANNEL_KEYS, readKey, type ChannelKeyDef } from "@/lib/channels/config";
import ChannelSalesView, { type ChannelSalesRow } from "./ChannelSalesView";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Log = { channel: Channel; ran_at: string; ok: boolean; message: string | null };

// 판매 채널 매출 연동. 매일 06:50에 스마트스토어·카페24·쿠팡 주문을 읽어 하루 단위로 합친다.
// 화면(라이트 톤)은 ChannelSalesView — 홈(/hub)·테이블허브와 같은 토큰(.cs)을 쓴다.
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
  const rows = (salesRes.data ?? []) as ChannelSalesRow[];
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

  return (
    <ChannelSalesView
      today={today}
      days={days}
      rows={rows}
      status={status}
      isOwner={user.role === "owner"}
      cafe24Message={searchParams?.cafe24}
      missing={missing}
    />
  );
}
