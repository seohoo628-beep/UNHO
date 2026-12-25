// 정기 작업(cron 전용). 서버 액션이 아니므로 브라우저에서 직접 부를 수 없다.
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { sendSmsCore } from "@/lib/sms";
import type { CashCount, Reservation, StoreSettings, Tx } from "../lib/types";
import { storeName } from "../lib/stores";
import { todayKst, addDays } from "../lib/finance";
import { morningReport, morningReportBatches, reportPhoneList, type MorningReportBatch } from "../lib/report";
import { monthlyReportText, weeklyReportText } from "../lib/insight";
import { loadKinds, toRow } from "./db";

export async function buildMorningReport(): Promise<{ text: string; phones: string[]; batches: MorningReportBatch[] }> {
  const today = todayKst();
  const recs = await loadKinds(["tx", "settings", "reservation"], addDays(today, -40));
  const settings = recs.filter((r) => r.kind === "settings") as StoreSettings[];
  const base = { txs: recs.filter((r) => r.kind === "tx") as Tx[], settings, reservations: recs.filter((r) => r.kind === "reservation") as Reservation[], yesterday: addDays(today, -1), today };
  // text는 4매장 전체(슬랙 웹후크용), 문자는 batches대로 번호가 등록된 매장만 담아 보낸다.
  const batches = morningReportBatches(base);
  const phones = [...new Set(batches.flatMap((b) => b.phones))];
  return { text: morningReport(base), phones, batches };
}

const phonesOf = (settings: StoreSettings[]) => [...new Set(settings.flatMap((s) => reportPhoneList(s.reportPhones)))];

/** 매월 1일: 지난달 마감 요약. 1일이 아니면 null. 수신 번호는 아침 리포트와 같다. */
export async function buildMonthlyReport(today = todayKst()): Promise<{ text: string; phones: string[]; month: string } | null> {
  if (today.slice(8, 10) !== "01") return null;
  const [y, m] = today.split("-").map(Number);
  const month = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  const [py, pm] = month.split("-").map(Number);
  const since = pm === 1 ? `${py - 1}-11-01` : pm === 2 ? `${py - 1}-12-01` : `${py}-${String(pm - 2).padStart(2, "0")}-01`; // 전월 비교와 휴무 요일 판단용으로 두 달 더
  const recs = await loadKinds(["tx", "settings"], since);
  const txs = (recs.filter((r) => r.kind === "tx") as Tx[]);
  if (!txs.some((t) => t.type === "매출" && t.date.startsWith(month))) return null;
  return { text: monthlyReportText({ txs, month, link: `https://unho.vercel.app/tablehub/report?month=${month}` }), phones: phonesOf(recs.filter((r) => r.kind === "settings") as StoreSettings[]), month };
}

/** 월요일: 지난주 요약(슬랙용). 월요일이 아니면 null. */
export async function buildWeeklyReport(today = todayKst()): Promise<string | null> {
  if (new Date(today + "T00:00:00Z").getUTCDay() !== 1) return null;
  const recs = await loadKinds(["tx", "cashcount"], addDays(today, -45));
  const txs = recs.filter((r) => r.kind === "tx") as Tx[];
  if (!txs.some((t) => t.type === "매출" && t.date >= addDays(today, -7))) return null;
  return weeklyReportText({ txs, counts: recs.filter((r) => r.kind === "cashcount") as CashCount[], today });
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
