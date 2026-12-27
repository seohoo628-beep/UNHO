// 대표 통합 상황판: 돈·재고·업무·AI·고객 현황을 한 번에 모은다.
// 각 항목은 실패해도 null로 두고 화면에서 "데이터 없음"으로 보인다(한 곳 오류가 전체를 막지 않게).
//
// 숫자는 실제 연동 데이터만 쓴다.
//  · 온라인 매출: channel_sales_daily(카페24 등 실제 수집분) — /channel-sales 와 같은 규칙
//  · P&L: 구글 손익계산서 시트를 실시간으로 읽고, 시트가 이번 달까지 입력되지 않았으면 "미갱신"으로 표시하며
//         비율(영업이익률)은 근거가 약하므로 null 로 막는다. 시트를 못 읽을 때만 오래된 pnl_snapshots 로 대체한다.
//  · 미지급/미수: receivables·payables 실제 잔액 그대로(지연은 지급예정일 경과 잔액)
//  · 영업현황: mdt_sales 이번 달 기록. 기록 자체가 없으면 0원이 아니라 "기록 전"으로 구분한다.
import { addDays } from "@/lib/agentRoutines";
import { toLine } from "@/lib/mudangtea";
import { fetchPnlRows, extractMonthlyPnl, type MonthlyPnl } from "@/lib/pnl";
import { summarizeChannelMonth, type ChannelMonth } from "@/lib/channelMonth";

type Client = { from: (t: string) => any };

export type SituationPnl =
  | {
      source: "sheet";
      /** "9월" 처럼 시트의 기간 라벨 */
      label: string;
      monthNum: number | null;
      revenue: number | null;
      opProfit: number | null;
      /** 미갱신(입력 전) 월이면 근거가 약해 null 로 막는다 */
      margin: number | null;
      stale: boolean;
      /** 이번 달까지 비어 있는 기간 라벨(예: ["10월","11월","12월"]) */
      missingMonths: string[];
      snapshotDate: null;
    }
  | {
      source: "snapshot";
      /** 스냅샷 기준일 표기 (예: "09/18") */
      label: string;
      monthNum: null;
      revenue: number | null;
      opProfit: number | null;
      margin: number | null;
      stale: boolean;
      missingMonths: string[];
      snapshotDate: string;
    };

export type Situation = {
  today: string;
  pnl: SituationPnl | null;
  cash: null | {
    recvOpen: number;
    recvOverdue: number;
    recvOverdueN: number;
    recv7: number;
    pay7: number;
    payOverdue: number;
    payOverdueN: number;
    payOpen: number;
    /** 기한 경과 미지급 중 가장 늦은 지급예정일(YYYY-MM-DD) */
    payLastDue: string | null;
  };
  stock: null | { risky: { item: string; days: number; need: number }[]; total: number };
  expiry: null | { soon: number }; // 무당티 유통기한 90일 이내 로트
  /** 영업현황(mdt_sales) — 이번 달 기록과 판매처 수 */
  sales: null | { total: number; byLine: { line: string; revenue: number }[]; accounts: number; salesCount: number; allSalesCount: number | null };
  /** 온라인 채널 매출(channel_sales_daily) 이번 달 요약 */
  channel: ChannelMonth | null;
  approvals: number | null;
  todos: null | { overdue: number; dueToday: number };
  ai: null | { review: number; failed: number; report: string | null; reportAt: string | null };
  cs: null | { open: number; delayed: number };
};

const num = (v: unknown) => (v == null || v === "" ? 0 : Number(v) || 0);

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try { return await fn(); } catch { return null; }
}

/** 원화 짧은 표기 (상황판 타일용) */
export function krw(n: number): string {
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (a >= 1e8) return `${sign}${(a / 1e8).toFixed(a >= 1e9 ? 0 : 1)}억`;
  if (a >= 1e4) return `${sign}${Math.round(a / 1e4).toLocaleString("ko-KR")}만`;
  return `${sign}${Math.round(a).toLocaleString("ko-KR")}원`;
}

const monthNumOf = (today: string) => Number(today.slice(5, 7));

/**
 * 구글 손익계산서 시트(월간)에서 대표 상황판용 P&L 을 만든다.
 * 시트의 최근 매출 월이 이번 달보다 이전이면 미갱신(stale)으로 보고 영업이익률(margin)을 null 로 막는다.
 * (예: 9월 매출 31,580원만 입력된 상태의 "영업이익률 97%" 는 실제 수익성이 아니다.)
 */
export function pnlFromMonthly(monthly: MonthlyPnl | null, today: string): SituationPnl | null {
  if (!monthly) return null;
  const idx = monthly.latestIdx;
  const label = monthly.periods[idx] ?? "";
  const pick = (key: string) => monthly.lines.find((l) => l.key === key)?.values[idx] ?? null;
  const revenue = pick("revenue");
  const opProfit = pick("op_profit");
  if (revenue == null || revenue <= 0) return null;
  const m = /^(\d{1,2})월$/.test(label) ? Number(label.replace("월", "")) : null;
  const cur = monthNumOf(today);
  const stale = m == null ? true : m < cur;
  const missingMonths: string[] = [];
  if (m != null && m < cur) for (let i = m + 1; i <= cur; i++) missingMonths.push(`${i}월`);
  return {
    source: "sheet",
    label,
    monthNum: m,
    revenue,
    opProfit,
    margin: stale ? null : pick("op_margin"),
    stale,
    missingMonths,
    snapshotDate: null,
  };
}

/** pnl_snapshots 한 행(최신) — 시트를 못 읽을 때의 대체. 기준일이 오래됐으면 미갱신으로 표시하고 비율은 막는다. */
export function pnlFromSnapshot(
  row: { snapshot_date?: string | null; revenue?: unknown; op_profit?: unknown; margin_pct?: unknown } | null,
  today: string
): SituationPnl | null {
  if (!row || !row.snapshot_date) return null;
  const date = String(row.snapshot_date);
  const revenue = row.revenue == null ? null : num(row.revenue);
  const opProfit = row.op_profit == null ? null : num(row.op_profit);
  if (revenue == null && opProfit == null) return null;
  const fresh = date >= addDays(today, -2);
  return {
    source: "snapshot",
    label: date.slice(5).replace("-", "/"),
    monthNum: null,
    revenue,
    opProfit,
    margin: fresh && row.margin_pct != null ? Number(row.margin_pct) : null,
    stale: !fresh,
    missingMonths: [],
    snapshotDate: date,
  };
}

/** 재고 일수 = 현재고 ÷ 일평균 출고. 리드타임+안전여유보다 짧으면 위험. */
export function stockRisk(items: { item: string; current_stock: unknown; out_30d: unknown; safety_days: unknown; lead_time_days: unknown }[]) {
  const risky = items
    .map((r) => {
      const daily = num(r.out_30d) / 30;
      const days = daily > 0 ? Math.floor(num(r.current_stock) / daily) : Infinity;
      const need = num(r.lead_time_days) + (num(r.safety_days) || 7);
      return { item: r.item, days, need };
    })
    .filter((r) => r.days !== Infinity && r.days < r.need)
    .sort((a, b) => a.days - b.days);
  return { risky: risky.slice(0, 5), total: risky.length };
}

/** 대표 일일 보고 본문에서 '결론' 부분만 */
export function reportHeadline(note: string | null): string | null {
  if (!note) return null;
  const body = note.replace(/^\[AI 정기업무 결과[^\n]*\n[^\n]*\n\n/, "").split("\n\n[업무 지시]")[0];
  const m = body.match(/결론[^\n]*\n([\s\S]*?)(?:\n\s*(?:#+\s*)?\**\s*2[.)]|$)/);
  return (m ? m[1] : body).trim().split("\n").slice(0, 4).join("\n").slice(0, 400) || null;
}

/** 영업현황(mdt_sales) 표시 상태 — 기록이 아예 없으면 0원이 아니라 "기록 전". */
export function mdtSalesState(s: { allSalesCount: number | null; salesCount: number; total: number }): "none" | "no-month" | "has" {
  if (s.allSalesCount === 0) return "none";
  if (s.salesCount === 0 || s.total <= 0) return "no-month";
  return "has";
}

/** 상황판 아래 "숫자 기준" 메모 — 오해하기 쉬운 숫자의 출처와 한계를 솔직하게 적는다. */
export function situationNotes(s: Situation): string[] {
  const notes: string[] = [];
  if (s.pnl?.stale) {
    const basis =
      s.pnl.source === "sheet"
        ? `P&L 시트는 ${s.pnl.label}까지만 입력됨(${s.pnl.missingMonths.join("·") || "이번 달"} 입력 전)`
        : `P&L 스냅샷 기준일 ${s.pnl.label}(미갱신)`;
    notes.push(`${basis} — 영업이익률 같은 비율은 표시하지 않습니다.`);
  }
  if (s.cash && s.cash.payOverdue > 0) {
    notes.push(
      `미지급: payables 기준 지급예정일이 지난 잔액 ${krw(s.cash.payOverdue)}(${s.cash.payOverdueN}건` +
        (s.cash.payLastDue ? ` · 지급예정일 최대 ${s.cash.payLastDue}` : "") +
        `). 실제 미지급 잔액 전체 ${krw(s.cash.payOpen)}.`
    );
  }
  if (s.channel) {
    if (s.channel.hasData) {
      const active = s.channel.channels.filter((c) => c.hasRows).map((c) => c.label);
      const idle = s.channel.channels.filter((c) => !c.hasRows).map((c) => c.label);
      notes.push(
        `온라인 매출: channel_sales_daily 실제 수집분(${active.join("·")})` +
          (idle.length ? ` · ${idle.join("·")} 미집계` : "") +
          ` · VAT 포함·취소 제외.`
      );
    } else {
      notes.push("온라인 매출: 이번 달 channel_sales_daily 수집분이 없습니다(연동 키·동기화 확인 필요).");
    }
  }
  if (s.sales) {
    if (mdtSalesState(s.sales) === "none") {
      notes.push(`영업현황: mdt_sales에 기록된 판매가 아직 없습니다(판매처 ${s.sales.accounts}곳 등록) — 0원이 아니라 “기록 전”입니다.`);
    } else if (mdtSalesState(s.sales) === "no-month") {
      notes.push("영업현황: 이번 달 판매 기록은 없습니다(이전 달 기록은 있음).");
    }
  }
  return notes;
}

export async function buildSituation(db: Client, today: string): Promise<Situation> {
  const in7 = addDays(today, 7);
  const monthStart = today.slice(0, 8) + "01";
  const fromDate = [monthStart, addDays(today, -1)].sort()[0];

  const [pnl, cash, stock, expiry, sales, channel, approvals, todos, ai, cs] = await Promise.all([
    // P&L: 시트 실시간 우선 → 실패/빈 시트면 최신 스냅샷(기준일 표시)
    safe(async () => {
      const snapP = db.from("pnl_snapshots").select("snapshot_date, revenue, op_profit, margin_pct, roas").order("snapshot_date", { ascending: false }).limit(1);
      const sheet = await Promise.race([
        fetchPnlRows().catch(() => ({ ok: false as const, rows: undefined as string[][] | undefined })),
        // 시트 응답이 느려도 상황판이 멈추지 않게 4초 상한(그때는 스냅샷으로 대체)
        new Promise<{ ok: false; rows: undefined }>((res) => setTimeout(() => res({ ok: false, rows: undefined }), 4000)),
      ]);
      const snapRes = await snapP;
      const snapRow = ((snapRes?.data ?? []) as any[])[0] ?? null;
      if (sheet.ok && sheet.rows) {
        const fromSheet = pnlFromMonthly(extractMonthlyPnl(sheet.rows), today);
        if (fromSheet) return fromSheet;
      }
      return pnlFromSnapshot(snapRow, today);
    }),
    safe(async () => {
      const [r, p] = await Promise.all([
        db.from("receivables").select("billed, received, due_date").limit(2000),
        db.from("payables").select("amount, paid, due_date").limit(2000),
      ]);
      if (r.error && p.error) return null;
      const recv = ((r.data ?? []) as any[]).map((x) => ({ bal: num(x.billed) - num(x.received), due: x.due_date as string | null })).filter((x) => x.bal > 0);
      const pay = ((p.data ?? []) as any[]).map((x) => ({ bal: num(x.amount) - num(x.paid), due: x.due_date as string | null })).filter((x) => x.bal > 0);
      const overdue = recv.filter((x) => x.due && x.due < today);
      const payOverdueRows = pay.filter((x) => x.due && x.due < today);
      const payDues = payOverdueRows.map((x) => x.due as string).sort();
      return {
        recvOpen: recv.reduce((s, x) => s + x.bal, 0),
        recvOverdue: overdue.reduce((s, x) => s + x.bal, 0),
        recvOverdueN: overdue.length,
        recv7: recv.filter((x) => x.due && x.due >= today && x.due <= in7).reduce((s, x) => s + x.bal, 0),
        pay7: pay.filter((x) => x.due && x.due >= today && x.due <= in7).reduce((s, x) => s + x.bal, 0),
        payOverdue: payOverdueRows.reduce((s, x) => s + x.bal, 0),
        payOverdueN: payOverdueRows.length,
        payOpen: pay.reduce((s, x) => s + x.bal, 0),
        payLastDue: payDues.length ? payDues[payDues.length - 1] : null,
      };
    }),
    safe(async () => {
      const { data, error } = await db.from("inventory_items").select("item, current_stock, out_30d, safety_days, lead_time_days").limit(500);
      if (error) return null;
      return stockRisk((data ?? []) as any[]);
    }),
    safe(async () => {
      const { data, error } = await db.from("mdt_lots").select("expiry").lte("expiry", addDays(today, 90)).limit(200);
      if (error) return null;
      return { soon: (data ?? []).length };
    }),
    safe(async () => {
      const [sl, ac, all] = await Promise.all([
        db.from("mdt_sales").select("account_id, qty, unit_price").gte("sale_date", monthStart).limit(2000),
        db.from("mdt_accounts").select("*").limit(2000),
        db.from("mdt_sales").select("id", { count: "exact", head: true }),
      ]);
      if (sl.error || ac.error) return null;
      return {
        ...salesByLine((sl.data ?? []) as any[], (ac.data ?? []) as any[]),
        accounts: ((ac.data ?? []) as any[]).length,
        salesCount: ((sl.data ?? []) as any[]).length,
        allSalesCount: all.error ? null : (all.count ?? 0),
      };
    }),
    // 온라인 채널 매출 — /channel-sales 와 같은 channel_sales_daily 실제 수집분
    safe(async () => {
      const [sr, lg] = await Promise.all([
        db.from("channel_sales_daily").select("channel, sale_date, orders, revenue").gte("sale_date", fromDate).order("sale_date", { ascending: false }).limit(1000),
        db.from("channel_sync_log").select("channel, ran_at, ok, message").order("ran_at", { ascending: false }).limit(20),
      ]);
      if (sr.error) return null;
      return summarizeChannelMonth(((sr.data ?? []) as any[]), lg.error ? [] : ((lg.data ?? []) as any[]), today);
    }),
    safe(async () => {
      const { count, error } = await db.from("approval_requests").select("id", { count: "exact", head: true }).eq("status", "pending");
      return error ? null : count ?? 0;
    }),
    safe(async () => {
      const { data, error } = await db.from("todos").select("due_date").in("status", ["예정", "진행"]).lte("due_date", today).limit(1000);
      if (error) return null;
      const rows = (data ?? []) as { due_date: string }[];
      return { overdue: rows.filter((x) => x.due_date < today).length, dueToday: rows.filter((x) => x.due_date === today).length };
    }),
    safe(async () => {
      const [rv, fl, rp] = await Promise.all([
        db.from("todos").select("id", { count: "exact", head: true }).not("routine_id", "is", null).eq("status", "진행").like("note", "[AI 정기업무 결과%"),
        db.from("todos").select("id", { count: "exact", head: true }).not("routine_id", "is", null).eq("agent_status", "실패").gte("due_date", today),
        db.from("todos").select("note, agent_run_at").not("routine_id", "is", null).like("title", "%대표 일일 보고%").like("note", "[AI 정기업무 결과%").order("agent_run_at", { ascending: false, nullsFirst: false }).limit(1),
      ]);
      if (rv.error) return null;
      const last = ((rp.data ?? []) as { note: string; agent_run_at: string | null }[])[0];
      return { review: rv.count ?? 0, failed: fl.count ?? 0, report: reportHeadline(last?.note ?? null), reportAt: last?.agent_run_at ?? null };
    }),
    safe(async () => {
      const [c, s] = await Promise.all([
        db.from("cs_inquiries").select("id", { count: "exact", head: true }).neq("status", "완료"),
        db.from("shipments").select("id", { count: "exact", head: true }).in("status", ["지연", "반품"]).gte("ship_date", addDays(today, -7)),
      ]);
      if (c.error && s.error) return null;
      return { open: c.count ?? 0, delayed: s.count ?? 0 };
    }),
  ]);
  return { today, pnl, cash, stock, expiry, sales, channel, approvals, todos, ai, cs };
}

/** 영업현황 이번 달 매출을 구분별로 합친다. 판매 기록의 구분은 판매처를 따른다(구분 없는 옛 자료는 무당티). */
export function salesByLine(
  sales: { account_id: string; qty: unknown; unit_price: unknown }[],
  accounts: { id: string; line?: unknown }[]
): { total: number; byLine: { line: string; revenue: number }[] } {
  const lineOf = new Map(accounts.map((a) => [a.id, toLine(a.line)]));
  const by = new Map<string, number>();
  for (const x of sales) {
    const l = lineOf.get(x.account_id) ?? toLine(null);
    by.set(l, (by.get(l) ?? 0) + num(x.qty) * num(x.unit_price));
  }
  const byLine = [...by.entries()].map(([line, revenue]) => ({ line, revenue })).filter((x) => x.revenue > 0).sort((a, b) => b.revenue - a.revenue);
  return { total: byLine.reduce((a, x) => a + x.revenue, 0), byLine };
}
