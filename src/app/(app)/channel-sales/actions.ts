"use server";

import { revalidatePath } from "next/cache";
import { requireAppUser } from "@/lib/auth";
import { canViewFinance } from "@/lib/finance";
import { setSetting } from "@/lib/settings";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { CHANNELS, CHANNEL_LABEL, type Channel } from "@/lib/channelSales";
import { CHANNEL_KEYS, type ChannelKeyDef } from "@/lib/channels/config";
import { syncAllChannels } from "@/lib/channels";

type Result = { ok: boolean; message: string };
const isChannel = (c: string): c is Channel => (CHANNELS as readonly string[]).includes(c);

/** 채널 API 키 저장(대표만). 빈 칸은 건드리지 않는다. */
export async function saveChannelKeys(channel: string, values: Record<string, string>): Promise<Result> {
  const u = await requireAppUser();
  if (u.role !== "owner") return { ok: false, message: "대표만 저장할 수 있습니다." };
  if (!isChannel(channel)) return { ok: false, message: "모르는 채널입니다." };
  const defs = CHANNEL_KEYS[channel] as readonly ChannelKeyDef[];
  let n = 0;
  for (const d of defs) {
    const v = (values[d.key] ?? "").trim();
    if (v) { await setSetting(d.key, v); n++; }
  }
  revalidatePath("/channel-sales");
  return { ok: true, message: n ? `${CHANNEL_LABEL[channel]} 키 ${n}개를 저장했습니다. '지금 가져오기'로 확인하세요.` : "입력한 값이 없습니다." };
}

export async function clearChannelKeys(channel: string): Promise<Result> {
  const u = await requireAppUser();
  if (u.role !== "owner") return { ok: false, message: "대표만 지울 수 있습니다." };
  if (!isChannel(channel)) return { ok: false, message: "모르는 채널입니다." };
  for (const d of CHANNEL_KEYS[channel] as readonly ChannelKeyDef[]) await setSetting(d.key, null);
  if (channel === "cafe24") for (const k of ["cafe24_refresh_token", "cafe24_access_token", "cafe24_access_expires"]) await setSetting(k, null);
  revalidatePath("/channel-sales");
  return { ok: true, message: `${CHANNEL_LABEL[channel]} 키를 지웠습니다.` };
}

/** 지금 가져오기. 처음 연결할 때는 최근 30일, 평소에는 3일이면 충분하다. */
export async function syncNow(channel: string, days: number): Promise<Result> {
  const u = await requireAppUser();
  if (!canViewFinance(u)) return { ok: false, message: "권한이 없습니다." };
  const only = isChannel(channel) ? channel : undefined;
  const results = await syncAllChannels(createSupabaseServiceClient(), { days: Math.min(Math.max(days || 3, 1), 31), only });
  revalidatePath("/channel-sales");
  return {
    ok: results.every((r) => r.ok),
    message: results.map((r) => `${CHANNEL_LABEL[r.channel]}: ${r.skipped ? "키 미설정" : r.ok ? r.message : `실패 — ${r.message}`}`).join("\n"),
  };
}
