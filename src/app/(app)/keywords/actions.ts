"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireAppUser } from "@/lib/auth";
import { adConfigured, getNaverKeys, keywordStats } from "@/lib/naver";
import { captureKeywordTrends } from "@/lib/keywordTrends";

type Result = { ok: boolean; message: string };

async function guard() {
  const user = await requireAppUser();
  if (user.role !== "owner" && user.role !== "staff") throw new Error("권한이 없습니다.");
  return user;
}

/** 기준 키워드 추가. 키워드도구가 한글·영문·숫자만 받으므로 그 외 문자는 턴다. */
export async function addSeed(fd: FormData): Promise<Result> {
  await guard();
  const keyword = String(fd.get("keyword") ?? "").replace(/[^0-9A-Za-z가-힣]/g, "");
  const brand = String(fd.get("brand") ?? "").trim() || null;
  if (!keyword) return { ok: false, message: "키워드를 입력하세요." };
  const { error } = await createSupabaseServerClient()
    .from("keyword_seeds")
    .upsert({ keyword, brand, active: true }, { onConflict: "keyword" });
  if (error) return { ok: false, message: error.message };
  revalidatePath("/keywords");
  return { ok: true, message: `"${keyword}" 추가했습니다. 다음 수집부터 포함됩니다.` };
}

export async function removeSeed(keyword: string): Promise<Result> {
  await guard();
  const { error } = await createSupabaseServerClient().from("keyword_seeds").delete().eq("keyword", keyword);
  if (error) return { ok: false, message: error.message };
  revalidatePath("/keywords");
  return { ok: true, message: `"${keyword}" 삭제했습니다. 쌓인 기록은 남습니다.` };
}

/** 지금 한 번 수집. 정기 작업(매일 07:40)과 같은 함수를 쓴다. */
export async function captureNow(): Promise<Result> {
  await guard();
  if (!adConfigured(await getNaverKeys()))
    return { ok: false, message: "네이버 검색광고 API 키가 없습니다. 설정 화면에서 먼저 저장하세요." };
  try {
    const r = await captureKeywordTrends(createSupabaseServerClient(), keywordStats);
    revalidatePath("/keywords");
    if (r.failed.length)
      return { ok: r.stored > 0, message: `${r.stored}개 저장, 실패 ${r.failed.join(", ")} — ${r.error ?? ""}` };
    return { ok: true, message: `기준 키워드 ${r.seeds}개, 연관 포함 ${r.stored}개 저장했습니다.` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String((e as { message?: string })?.message ?? "수집 실패") };
  }
}
