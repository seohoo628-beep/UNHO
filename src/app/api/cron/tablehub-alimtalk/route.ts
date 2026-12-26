import { NextResponse } from "next/server";
import { loadKinds } from "@/tablehub/server/db";
import type { AlimtalkSettings, Attendance, ComplianceRecord, FixedCost, PosMonth, Shift, Staff, StoreId, Tx } from "@/tablehub/lib/types";
import { addDays } from "@/tablehub/lib/finance";
import { buildAlimtalkBriefing, buildAlimtalkMessage, maskAlimtalkPhone, normalizeAlimtalkSettings } from "@/tablehub/lib/alimtalk";
import { alimtalkConfigFromEnv, isAlimtalkDryRun, sendAlimtalkMessage } from "@/tablehub/lib/alimtalkAdapter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 테이블허브 아침 카톡 알림톡 브리핑 — 매일 08:00 / 09:00 / 10:00(KST) 슬롯.
// vercel.json schedule: "0 23,0,1 * * *" (UTC 23시=08 KST, 0시=09 KST, 1시=10 KST).
// 매장별 알림톡 설정(storeId·time)과 이번 슬롯(KST HH:00)이 같은 수신 번호로만 보낸다.
// 같은 번호가 여러 매장에 등록돼 있으면 한 통으로 묶는다.
// ALIMTALK_API_KEY 등 키가 없으면 절대 발송하지 않고 payload JSON 만 반환한다(dry-run).
// ?dry=1 이면 시각과 상관없이 켜진 설정 전체의 payload 를 확인한다(발송 없음).

const KST_MS = 9 * 3600 * 1000;

function kstNow(now = new Date()) {
  const d = new Date(now.getTime() + KST_MS);
  const today = d.toISOString().slice(0, 10);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  return { today, slot: `${hh}:00` };
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const dry = url.searchParams.get("dry") === "1" || url.searchParams.get("dry") === "true";
  const { today, slot } = kstNow();
  const cfg = alimtalkConfigFromEnv();
  const out: Record<string, unknown> = { ok: true, date: today, slot, dryRun: isAlimtalkDryRun(cfg) };

  try {
    // 지난 70일 기록(어제 매출·주휴 주차·4주 정기휴무 판단) + 날짜 없는 기록(설정·직원·서류).
    const recs = await loadKinds(
      ["alimtalk", "settings", "tx", "fixed", "staff", "attendance", "shift", "compliance", "posmonth"],
      addDays(today, -70),
    );
    const txs = recs.filter((r) => r.kind === "tx") as Tx[];
    const fixed = recs.filter((r) => r.kind === "fixed") as FixedCost[];
    const staff = recs.filter((r) => r.kind === "staff") as Staff[];
    const attendance = recs.filter((r) => r.kind === "attendance") as Attendance[];
    const shifts = recs.filter((r) => r.kind === "shift") as Shift[];
    const compliance = recs.filter((r) => r.kind === "compliance") as ComplianceRecord[];
    const posMonths = recs.filter((r) => r.kind === "posmonth") as PosMonth[];

    // 매장별 1건(같은 매장 기록이 여러 개면 나중 것이 이김 — loadKinds 는 created_at 오름차순).
    const byStore = new Map<StoreId, AlimtalkSettings>();
    for (const r of recs) if (r.kind === "alimtalk") byStore.set(r.storeId, normalizeAlimtalkSettings(r.storeId, r as Partial<AlimtalkSettings>));

    const due = [...byStore.values()].filter((s) => s.enabled && s.phones.length > 0 && (dry || s.time === slot));
    out.settings = [...byStore.values()].map((s) => ({ storeId: s.storeId, enabled: s.enabled, time: s.time, phones: s.phones.length, items: s.items }));

    // 수신 번호 + 시각으로 묶는다 — 같은 번호가 여러 매장에 등록되면 한 통에 모아 보낸다.
    const groups = new Map<string, { phone: string; time: string; stores: { storeId: StoreId; items: AlimtalkSettings["items"] }[]; templateCode?: string }>();
    for (const s of due) {
      for (const c of s.phones) {
        const key = `${c.phone}|${s.time}`;
        const g = groups.get(key) ?? { phone: c.phone, time: s.time, stores: [], templateCode: s.templateCode };
        if (!g.stores.some((x) => x.storeId === s.storeId)) g.stores.push({ storeId: s.storeId, items: s.items });
        if (!g.templateCode && s.templateCode) g.templateCode = s.templateCode;
        groups.set(key, g);
      }
    }

    const results: Record<string, unknown>[] = [];
    for (const g of groups.values()) {
      const briefing = buildAlimtalkBriefing({ today, stores: g.stores, txs, fixed, staff, attendance, shifts, compliance, posMonths });
      const msg = buildAlimtalkMessage(briefing, { to: g.phone, templateCode: g.templateCode });
      const sent = await sendAlimtalkMessage(msg, cfg);
      results.push({
        to: maskAlimtalkPhone(g.phone), time: g.time, stores: g.stores.map((s) => s.storeId),
        ok: sent.ok, dryRun: sent.dryRun, error: sent.error, messageId: sent.messageId,
        payload: sent.dryRun ? sent.payload : undefined,
      });
    }
    out.due = due.length;
    out.groups = results.length;
    out.sent = results.filter((r) => r.ok && !r.dryRun).length;
    out.results = results;
    if (isAlimtalkDryRun(cfg)) out.note = "dry-run: 알림톡 키(ALIMTALK_API_KEY 등)가 없어 발송하지 않고 payload만 반환합니다.";
  } catch (e) {
    out.ok = false;
    out.error = (e as Error).message;
  }
  return NextResponse.json(out);
}
