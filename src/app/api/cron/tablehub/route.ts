import { NextResponse } from "next/server";
import { buildMonthlyReport, buildMorningReport, sendReservationReminders } from "@/tablehub/server/jobs";
import { sendSmsCore } from "@/lib/sms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 테이블허브 매일 08:00(KST) 작업: 아침 리포트 문자 + 내일 예약 확인 문자 + (매월 1일) 지난달 마감 요약.
// vercel.json schedule: "0 23 * * *" (= 08:00 Asia/Seoul).
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const out: Record<string, unknown> = {};
  try {
    const { text, phones } = await buildMorningReport();
    out.report = phones.length ? await sendSmsCore(phones, text) : { skipped: "수신 번호 없음" };
    const hook = process.env.SLACK_WEBHOOK_TABLEHUB;
    if (hook) {
      const url = `https://${hook.split("https://").pop()}`;
      out.webhook = (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) })).status;
    }
  } catch (e) { out.reportError = (e as Error).message; }
  // 매월 1일: 지난달 마감 요약(아침 리포트와 같은 번호로).
  try {
    const m = await buildMonthlyReport();
    if (m) {
      out.monthly = m.phones.length ? await sendSmsCore(m.phones, m.text) : { skipped: "수신 번호 없음" };
      const hook = process.env.SLACK_WEBHOOK_TABLEHUB;
      if (hook) await fetch(`https://${hook.split("https://").pop()}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: m.text }) });
    }
  } catch (e) { out.monthlyError = (e as Error).message; }
  try { out.reminders = await sendReservationReminders(); } catch (e) { out.remindError = (e as Error).message; }
  return NextResponse.json(out);
}
