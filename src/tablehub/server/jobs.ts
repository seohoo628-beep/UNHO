// 정기 작업(cron 전용). 서버 액션이 아니므로 브라우저에서 직접 부를 수 없다.
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { sendSmsCore } from "@/lib/sms";
import type { Reservation, StoreSettings, Tx } from "../lib/types";
import { storeName } from "../lib/stores";
import { todayKst, addDays } from "../lib/finance";
import { morningReport } from "../lib/report";
import { loadKinds, toRow } from "./db";

export async function buildMorningReport(): Promise<{ text: string; phones: string[] }> {
  const today = todayKst();
  const recs = await loadKinds(["tx", "settings", "reservation"], addDays(today, -40));
  const settings = recs.filter((r) => r.kind === "settings") as StoreSettings[];
  const text = morningReport({ txs: recs.filter((r) => r.kind === "tx") as Tx[], settings, reservations: recs.filter((r) => r.kind === "reservation") as Reservation[], yesterday: addDays(today, -1), today });
  const phones = [...new Set(settings.flatMap((s) => (s.reportPhones ?? "").split(/[,\s]+/)).map((p) => p.replace(/\D/g, "")).filter((p) => p.length >= 9))];
  return { text, phones };
}

/** 예약 전날 확인 문자(해당 매장이 켠 경우, 연락처가 있는 확정 예약만). */
export async function sendReservationReminders(): Promise<{ sent: number; skipped: number }> {
  const tomorrow = addDays(todayKst(), 1);
  const recs = await loadKinds(["reservation", "settings"], tomorrow);
  const settings = recs.filter((r) => r.kind === "settings") as StoreSettings[];
  let sent = 0, skipped = 0;
  for (const r of recs.filter((x) => x.kind === "reservation") as (Reservation & { reminded?: boolean })[]) {
    const st = settings.find((s) => s.storeId === r.storeId);
    const phone = (r.phone ?? "").replace(/\D/g, "");
    if (r.date !== tomorrow || r.status !== "확정" || !st?.remindSms || phone.length < 9 || r.reminded) { skipped++; continue; }
    const tpl = st.remindTemplate || "[{매장}] {이름}님, 내일 {시간} {인원}명 예약 확인 문자입니다. 변경·취소는 매장으로 연락 부탁드립니다.";
    const text = tpl.replace("{매장}", storeName(r.storeId)).replace("{이름}", r.name).replace("{시간}", r.time).replace("{인원}", String(r.party));
    const res = await sendSmsCore([phone], text);
    if (res.ok) { sent++; await createSupabaseServiceClient().from("th_records").update(toRow({ ...r, reminded: true } as never, "system")).eq("id", r.id); } else skipped++;
  }
  return { sent, skipped };
}
