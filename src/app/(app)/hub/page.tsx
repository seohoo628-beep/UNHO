import { redirect } from "next/navigation";
import { requireAppUser } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import HomeView from "./HomeView";
import { FOLDER_GROUPS, ARCHIVE_GROUP, type FolderGroup } from "@/lib/folders";
import { seoulToday } from "@/lib/time";
import { isCeoUser } from "@/lib/ceo";
import { canViewFinance } from "@/lib/finance";
import { visibleBottomTabs } from "@/lib/bottomTabs";
import { getSetting } from "@/lib/settings";
import { readKeys } from "@/lib/channels/config";
import {
  checklistFor, keysFor, labelByKeyOf, mergeForDay,
  type SmartItem, type CustomDailyItem, type WeeklyReport, type MonthlyReport,
} from "@/lib/dailyChecklist";
import { normalizePrefs, type UserPrefs } from "@/lib/userPrefs";
import { getFolderCounts } from "@/lib/folderCounts";
import {
  addDays, buildHomeChannelSummary, partitionDueItems,
  type HomeSaleRow, type HomeSyncLog,
} from "@/lib/homeKpi";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type DueItem = { id: string; text: string; due: string; kind: string; href: string };

const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];

// 운호컴퍼니 홈 — 테이블허브와 같은 라이트·미니멀 톤. 매출·주문·승인·오늘 할 일만 먼저 보여 준다.
// 오래된 지연(30일 초과)과 데일리 체크리스트·전체 메뉴는 접어 두고, 기존 경로는 그대로 둔다.
async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    return fallback;
  }
}

export default async function Page() {
  const user = await requireAppUser();
  if (user.role === "vendor") redirect("/portal");
  if (user.role === "guest") redirect("/partner");

  const isOwner = user.role === "owner";
  const isCeo = isCeoUser(user);
  const isFinance = canViewFinance(user);
  const svc = createSupabaseServiceClient();
  const today = seoulToday();
  const monthStart = today.slice(0, 8) + "01";
  const weekTo = addDays(today, 7);
  const hourKst = (new Date().getUTCHours() + 9) % 24;

  // ── 채널 매출·주문(기존 백엔드 channel_sales_daily) ─────────────────────
  const [channelRows, channelLogs, channelConfigured, fc] = await Promise.all([
    safe(async () => {
      const { data, error } = await svc
        .from("channel_sales_daily")
        .select("channel, sale_date, orders, qty, revenue, canceled, fetched_at")
        .gte("sale_date", monthStart)
        .order("sale_date", { ascending: false })
        .limit(500);
      if (error) return [] as HomeSaleRow[];
      return (data ?? []) as HomeSaleRow[];
    }, [] as HomeSaleRow[]),
    safe(async () => {
      const { data, error } = await svc
        .from("channel_sync_log")
        .select("channel, ran_at, ok, message")
        .order("ran_at", { ascending: false })
        .limit(30);
      if (error) return [] as HomeSyncLog[];
      return (data ?? []) as HomeSyncLog[];
    }, [] as HomeSyncLog[]),
    safe(async () => {
      const [ss, c24, cp, c24Linked] = await Promise.all([
        readKeys("smartstore").then((v) => !!v),
        readKeys("cafe24").then((v) => !!v),
        readKeys("coupang").then((v) => !!v),
        getSetting("cafe24_refresh_token").then((v) => !!v).catch(() => false),
      ]);
      return { smartstore: ss, cafe24: c24 && c24Linked, coupang: cp };
    }, { smartstore: false, cafe24: false, coupang: false }),
    getFolderCounts().catch(() => ({ pending: 0, counts: {} as Record<string, number> })),
  ]);

  const channel = buildHomeChannelSummary({ rows: channelRows, logs: channelLogs, configured: channelConfigured, today });
  const pendingApprovals = fc.pending;
  const counts: Record<string, number> = fc.counts;

  // ── 마감 항목: 오늘·이번 주 Top 3 / 30일 초과는 보관함 건수만 ─────────────
  const dueItems = await safe(async () => {
    const qs: PromiseLike<{ data: any[] | null }>[] = [
      svc.from("todos").select("id,title,due_date").in("status", ["예정", "진행", "보류"]).not("due_date", "is", null).lte("due_date", weekTo).order("due_date", { ascending: true }).limit(1000),
    ];
    if (isCeo) qs.unshift(svc.from("ceo_todos").select("id,text,due_date").eq("done", false).not("due_date", "is", null).lte("due_date", weekTo).order("due_date", { ascending: true }).limit(1000));
    const res = await Promise.all(qs);
    const staff = res[isCeo ? 1 : 0]?.data ?? [];
    const ceo = isCeo ? (res[0]?.data ?? []) : [];
    const rows: DueItem[] = [
      ...ceo.map((r: any) => ({ id: String(r.id), text: r.text ?? "", due: r.due_date, kind: "CEO 투두", href: "/ceo-todos" })),
      ...staff.map((r: any) => ({ id: String(r.id), text: r.title ?? "", due: r.due_date, kind: "업무투두", href: "/todos" })),
    ];
    return rows;
  }, [] as DueItem[]);

  const ckDue = await safe(async () => {
    const isDue = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
    const scan = (parents: any[] | null, kind: string, href: string): DueItem[] => {
      const out: DueItem[] = [];
      for (const p of parents ?? []) {
        const list = Array.isArray(p.checklist) ? p.checklist : [];
        for (const c of list) {
          if (c?.done || !isDue(c?.due) || c.due > weekTo) continue;
          const parentText = String(p.text ?? p.title ?? "").trim();
          const itemText = String(c?.text ?? "").trim();
          out.push({ id: `${p.id}:${c.id}`, text: parentText ? `${parentText} › ${itemText}` : itemText, due: c.due, kind, href });
        }
      }
      return out;
    };
    const fetchCk = async (table: string, cols: string): Promise<any[] | null> => {
      let r = await svc.from(table).select(cols).neq("checklist", "[]").limit(1000);
      if (r.error) r = await svc.from(table).select(cols).limit(1000);
      return (r.data as any[] | null) ?? null;
    };
    const qs: Promise<any[] | null>[] = [fetchCk("todos", "id,title,checklist")];
    if (isCeo) { qs.push(fetchCk("ceo_todos", "id,text,checklist")); qs.push(fetchCk("reminders", "id,text,checklist")); }
    const r = await Promise.all(qs);
    let rows = scan(r[0], "업무투두 체크", "/todos");
    if (isCeo) { rows = rows.concat(scan(r[1], "CEO투두 체크", "/ceo-todos")); rows = rows.concat(scan(r[2], "리마인드 체크", "/reminders")); }
    return rows;
  }, [] as DueItem[]);

  const due = partitionDueItems([...dueItems, ...ckDue], today);

  // ── 오늘 체크리스트(접힌 영역에서 기존 기능 그대로) ───────────────────────
  const baseChecklist = checklistFor(isCeo);
  const baseKeys = keysFor(isCeo);
  const baseKeySet = new Set(baseKeys);
  const baseLabels = labelByKeyOf(baseChecklist);

  const [checks, checks40, customItems, members, prefs] = await Promise.all([
    safe(async () => {
      const { data } = await svc.from("daily_checks").select("item_key,done").eq("check_date", today);
      const m: Record<string, boolean> = {};
      ((data ?? []) as { item_key: string; done: boolean }[]).forEach((r) => { m[r.item_key] = !!r.done; });
      return m;
    }, {} as Record<string, boolean>),
    safe(async () => {
      const { data } = await svc.from("daily_checks").select("check_date,item_key").eq("done", true).gte("check_date", addDays(today, -40));
      return (data ?? []) as { check_date: string; item_key: string }[];
    }, [] as { check_date: string; item_key: string }[]),
    safe<CustomDailyItem[]>(async () => {
      const sel = "id,group_name,label,href,note,weekdays,assignee,created_by";
      let res: { data: any[] | null; error: { message?: string } | null } =
        await svc.from("daily_checklist_items").select(sel).eq("active", true).order("sort_order", { ascending: true });
      if (res.error && /assignee/.test(res.error.message ?? "")) {
        res = await svc.from("daily_checklist_items").select("id,group_name,label,href,note,weekdays,created_by").eq("active", true).order("sort_order", { ascending: true });
      }
      return ((res.data ?? []) as any[])
        .filter((r) => r.created_by === user.id || !r.assignee || r.assignee === user.name)
        .map((r) => ({
          id: r.id, group: r.group_name ?? "내 항목", label: r.label ?? "",
          href: r.href ?? undefined, note: r.note ?? undefined,
          weekdays: Array.isArray(r.weekdays) ? r.weekdays : undefined,
          assignee: r.assignee ?? undefined,
        }));
    }, []),
    safe<string[]>(async () => {
      const { data } = await svc.from("users").select("name").in("role", ["owner", "staff"]).eq("active", true).order("name");
      return [...new Set(((data ?? []) as { name: string | null }[]).map((r) => r.name).filter((n): n is string => !!n))];
    }, []),
    safe<UserPrefs>(async () => {
      const { data } = await svc.from("user_prefs").select("prefs").eq("user_id", user.id).maybeSingle();
      return normalizePrefs(data?.prefs);
    }, {}),
  ]);

  const hiddenDailyKeys = prefs.hiddenDailyKeys ?? [];
  const favFolders = prefs.favFolders ?? [];
  const hiddenFolders = prefs.hiddenFolders ?? [];
  const folderOrder = prefs.folderOrder ?? [];
  const folderGroupsMap = prefs.folderGroups ?? {};
  const todayDow = new Date(today + "T12:00:00+09:00").getDay();

  const cntByDay: Record<string, number> = {};
  for (const r of checks40) { if (baseKeySet.has(r.item_key)) cntByDay[r.check_date] = (cntByDay[r.check_date] || 0) + 1; }
  const streak = (() => {
    const need = baseKeys.length;
    const base = new Date(today + "T12:00:00+09:00");
    if ((cntByDay[today] || 0) < need) base.setDate(base.getDate() - 1);
    let s = 0;
    for (let i = 0; i < 40; i++) {
      const ds = base.toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
      if ((cntByDay[ds] || 0) >= need) { s++; base.setDate(base.getDate() - 1); } else break;
    }
    return s;
  })();

  const lastDays = (n: number) => {
    const days: { date: string; label: string }[] = [];
    for (let i = n - 1; i >= 0; i--) {
      const date = addDays(today, -i);
      const [y, m, d] = date.split("-").map(Number);
      days.push({ date, label: WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] });
    }
    return days;
  };
  const need = baseKeys.length || 1;
  const dayStatsOf = (days: { date: string; label: string }[]) =>
    days.map((d) => {
      const done = cntByDay[d.date] || 0;
      return { date: d.date, label: d.label, done, pct: Math.min(100, Math.round((done / need) * 100)) };
    });

  const weekly: WeeklyReport | null = (() => {
    const days = lastDays(7);
    const startDate = days[0].date;
    const byItem: Record<string, number> = {};
    for (const r of checks40) {
      if (r.check_date >= startDate && baseKeySet.has(r.item_key)) byItem[r.item_key] = (byItem[r.item_key] || 0) + 1;
    }
    const dayStats = dayStatsOf(days);
    const avgPct = Math.round(dayStats.reduce((s, d) => s + d.pct, 0) / dayStats.length);
    const missed = baseKeys
      .map((k) => ({ key: k, label: baseLabels[k] ?? k, done: byItem[k] || 0 }))
      .filter((m) => m.done < 5)
      .sort((a, b) => a.done - b.done)
      .slice(0, 5);
    return { dayStats, missed, need, avgPct };
  })();

  const monthly: MonthlyReport | null = (() => {
    const dayStats = dayStatsOf(lastDays(30));
    const avgPct = Math.round(dayStats.reduce((s, d) => s + d.pct, 0) / dayStats.length);
    const perfectDays = dayStats.filter((d) => d.pct >= 100).length;
    return { dayStats, avgPct, perfectDays, need };
  })();

  const todayGroups = mergeForDay(customItems, todayDow, baseChecklist);
  const todayKeys = todayGroups.flatMap((g) => g.items.map((i) => i.key)).filter((k) => !hiddenDailyKeys.includes(k));
  const doneToday = todayKeys.filter((k) => checks[k]).length;

  const smartItems: SmartItem[] = [
    { key: "sm_due", label: "오늘·이번 주 마감 업무 처리", href: "/todos", count: due.activeTotal },
    { key: "sm_appr", label: "승인 대기 콘텐츠 검토", href: "/approvals", count: pendingApprovals },
    ...(isCeo ? [{ key: "sm_ceo", label: "CEO 미완료 투두 정리", href: "/ceo-todos", count: counts["/ceo-todos"] ?? 0 }] : []),
  ].filter((s) => s.count > 0);

  // ── 전체 메뉴(접힌 영역) ──────────────────────────────────────────────
  const visible = (it: (typeof FOLDER_GROUPS)[number]["items"][number]) =>
    it.href !== "/hub" && (!it.owner || isOwner) && (!it.ceo || isCeo) && (!it.finance || isFinance);
  const ceoItems: (typeof FOLDER_GROUPS)[number]["items"] = [];
  const normalGroups = FOLDER_GROUPS.map((g) => {
    const items = [] as typeof g.items;
    for (const it of g.items) {
      if (!visible(it)) continue;
      if (isCeo && it.ceo && g.title !== ARCHIVE_GROUP) ceoItems.push(it);
      else items.push(it);
    }
    return { title: g.title, items };
  }).filter((g) => g.items.length > 0);
  const groups: FolderGroup[] = (ceoItems.length ? [{ title: "나만 보는 폴더", items: ceoItems }] : []).concat(normalGroups);
  const menuCount = groups.reduce((n, g) => n + g.items.length, 0);

  // 빠른 이동 — 하단 탭과 같은 경로(홈 제외). 라우팅은 그대로 보존한다.
  const quickTabs = visibleBottomTabs({ isOwner, isCeo, isFinance, isGuest: false })
    .filter((t) => t.href !== "/hub")
    .map((t) => ({ href: t.href, label: t.label }));

  return (
    <HomeView
      userName={user.name ?? ""}
      isCeo={isCeo}
      isFinance={isFinance}
      today={today}
      channel={channel}
      pendingApprovals={pendingApprovals}
      counts={counts}
      due={due}
      quickTabs={quickTabs}
      channelLink={isFinance ? "/channel-sales" : undefined}
      groups={groups}
      menuCount={menuCount}
      pref={{ favFolders, hiddenFolders, folderOrder, folderGroupsMap }}
      checklist={{
        initialDone: checks,
        smartItems,
        streak,
        customItems,
        todayDow,
        hiddenDailyKeys,
        weekly,
        monthly,
        eveningNudge: hourKst >= 15,
        members,
        baseGroups: baseChecklist,
        doneToday,
        totalToday: todayKeys.length,
      }}
    />
  );
}
