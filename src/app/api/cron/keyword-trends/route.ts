import { NextResponse } from "next/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { adConfigured, getNaverKeys, keywordStats } from "@/lib/naver";
import { captureKeywordTrends, computeRising, postSlack, readRecentSnapshots, readSeeds, risingMessage } from "@/lib/keywordTrends";
import { notifyUsers } from "@/lib/notify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * 급상승 키워드 수집·알림.
 * vercel.json schedule: "40 22 * * *" (= 07:40 Asia/Seoul, 매일).
 *
 * 기준 키워드와 연관 키워드의 검색수를 저장하고, 일주일 전보다 15%·300회 이상
 * 늘어난 키워드를 대표에게 알린다(플랫폼 알림 + SLACK_WEBHOOK_URL 이 있으면 슬랙).
 * 네이버 검색광고 키가 없으면 아무것도 하지 않는다(응답 {skipped}).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!adConfigured(await getNaverKeys())) {
    return NextResponse.json({ skipped: "네이버 검색광고 API 키 미설정" });
  }

  const db = createSupabaseServiceClient();
  try {
    const captured = await captureKeywordTrends(db, keywordStats);
    const [rows, seeds] = await Promise.all([readRecentSnapshots(db), readSeeds(db)]);
    const rising = computeRising(rows, new Map(seeds.map((s) => [s.keyword, s.brand])));
    const text = risingMessage(rising);
    let slack = false;
    if (text) {
      slack = await postSlack(text);
      const { data: owners } = await db.from("users").select("id").eq("role", "owner");
      await notifyUsers({
        userIds: ((owners ?? []) as { id: string }[]).map((o) => o.id),
        type: "keyword",
        title: `급상승 키워드 ${rising.length}개`,
        body: rising.slice(0, 3).map((r) => `${r.keyword} +${Math.round(r.rate * 100)}%`).join(", "),
        link: "/keywords",
      });
    }
    return NextResponse.json({ ok: captured.failed.length < Math.max(captured.seeds, 1), ...captured, rising: rising.length, slack });
  } catch (e) {
    // 0109 마이그레이션 전이면 테이블이 없다 — 오류로 알려 조치하게 한다.
    const msg = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? "수집 실패");
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
