import { redirect } from "next/navigation";
import { requireAppUser } from "@/lib/auth";
import { canViewFinance } from "@/lib/finance";
import { seoulToday } from "@/lib/time";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSetting } from "@/lib/settings";
import { MDT_CATALOG_KEY, MDT_LINES_KEY, MDT_UNITS_KEY, EMPTY_CATALOG, parseCatalogs, productCosts, type MdtCatalog, allLines, parseUnits, unitOf, parseCustomLines, settingsIdOf, toLine, type MdtAccount, type MdtLine, type MdtLot, type MdtSale, type MdtSettings, type MdtShipment } from "@/lib/mudangtea";
import { addDays } from "@/lib/channelSales";
import { summarizeChannelMonth, type ChannelMonth } from "@/lib/channelMonth";
import MudangteaClient from "./MudangteaClient";
import "../hub/hub.css";
import "../light.css";

export const dynamic = "force-dynamic";

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));

export default async function Page() {
  const user = await requireAppUser();
  if (user.role === "vendor") redirect("/portal");
  // 공급가·이익이 보이는 화면이라 재무 열람 권한자만.
  if (!canViewFinance(user)) redirect("/hub");

  const supabase = createSupabaseServerClient();
  const today = seoulToday();
  // 온라인 채널 매출(channel_sales_daily) — /channel-sales 와 같은 테이블의 실제 수집분.
  const channelFrom = [today.slice(0, 8) + "01", addDays(today, -1)].sort()[0];
  const [st, acc, lots, sales, ships, chRows, chLogs] = await Promise.all([
    supabase.from("mdt_settings").select("*"),
    supabase.from("mdt_accounts").select("*").order("created_at"),
    supabase.from("mdt_lots").select("*").order("expiry"),
    supabase.from("mdt_sales").select("*").order("sale_date", { ascending: false }),
    supabase.from("mdt_shipments").select("*").order("ship_date", { ascending: false }),
    supabase.from("channel_sales_daily").select("channel, sale_date, orders, revenue").gte("sale_date", channelFrom).order("sale_date", { ascending: false }).limit(1000),
    supabase.from("channel_sync_log").select("channel, ran_at, ok, message").order("ran_at", { ascending: false }).limit(20),
  ]);
  const dbReady = ![st, acc, lots, sales, ships].some((r) => r.error);
  const channel: ChannelMonth | null = chRows.error
    ? null
    : summarizeChannelMonth((chRows.data ?? []) as never[], (chLogs.error ? [] : (chLogs.data ?? [])) as never[], today);

  const toSettings = (r: Record<string, unknown> | undefined): MdtSettings | null =>
    r
      ? {
          supplyPriceIncl: n(r.supply_price_incl),
          vatRate: Number(r.vat_rate ?? 0.1),
          retailPrice: n(r.retail_price),
          shipPerCarton: n(r.ship_per_carton),
          boxesPerCarton: n(r.boxes_per_carton),
        }
      : null;
  const stRows = (st.data ?? []) as Record<string, unknown>[];
  // 0110 전에는 line 열이 없다 — 그때는 전부 무당티로 본다.
  const linesReady = !acc.data?.length || "line" in (acc.data[0] as object);
  const accounts: MdtAccount[] = (acc.data ?? []).map((r) => ({
    id: r.id, name: s(r.name), channel: s(r.channel), stage: s(r.stage), dealType: s(r.deal_type), salePrice: n(r.sale_price),
    contact: s(r.contact), nextAction: s(r.next_action), nextDate: s(r.next_date), note: s(r.note), line: toLine(r.line),
  }));
  const lotRows: MdtLot[] = (lots.data ?? []).map((r) => ({ id: r.id, lotNo: s(r.lot_no), receivedDate: s(r.received_date), expiry: s(r.expiry), qtyIn: Number(r.qty_in) || 0, note: s(r.note), line: toLine(r.line) }));
  const saleRows: MdtSale[] = (sales.data ?? []).map((r) => ({
    id: r.id, saleDate: s(r.sale_date), accountId: s(r.account_id), lotId: s(r.lot_id), qty: Number(r.qty) || 0,
    unitPrice: Number(r.unit_price) || 0, shipCost: n(r.ship_cost), note: s(r.note), product: s(r.product),
  }));
  const shipRows: MdtShipment[] = (ships.data ?? []).map((r) => ({ id: r.id, shipDate: s(r.ship_date), kind: s(r.kind), accountId: s(r.account_id), cost: Number(r.cost) || 0, note: s(r.note), line: toLine(r.line) }));

  const customLines = parseCustomLines(await getSetting(MDT_LINES_KEY).catch(() => null));
  const lines = allLines(customLines, [...accounts, ...lotRows, ...shipRows].map((x) => x.line ?? "무당티"));
  const savedUnits = parseUnits(await getSetting(MDT_UNITS_KEY).catch(() => null));
  const units = Object.fromEntries(lines.map((l) => [l, unitOf(l, savedUnits)])) as Record<MdtLine, string>;
  const savedCatalogs = parseCatalogs(await getSetting(MDT_CATALOG_KEY).catch(() => null));
  const catalogs = Object.fromEntries(lines.map((l) => [l, savedCatalogs[l] ?? EMPTY_CATALOG])) as Record<MdtLine, MdtCatalog>;
  // 품목 공급가가 있으면 가격 설정이 비어 있어도 원가 계산에 쓰이게 설정에 실어 보낸다.
  const settingsByLine = Object.fromEntries(
    lines.map((l) => {
      const base = toSettings(stRows.find((r) => r.id === settingsIdOf(l)));
      const costs = productCosts(catalogs[l]);
      if (!Object.keys(costs).length) return [l, base];
      return [l, { ...(base ?? { supplyPriceIncl: null, vatRate: 0.1, retailPrice: null, shipPerCarton: null, boxesPerCarton: null }), productCosts: costs }];
    })
  ) as Record<MdtLine, MdtSettings | null>;

  return (
    <div className="lt">
    <MudangteaClient
      dbReady={dbReady}
      today={today}
      isOwner={user.role === "owner"}
      channel={channel}
      lines={lines}
      customLines={customLines}
      units={units}
      catalogs={catalogs}
      settingsByLine={settingsByLine}
      linesReady={linesReady}
      accounts={accounts}
      lots={lotRows}
      sales={saleRows}
      shipments={shipRows}
    />
    </div>
  );
}
