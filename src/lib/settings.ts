import { createSupabaseServiceClient } from "@/lib/supabase/service";

// 앱 설정 key/value. cron·callback 에서 service_role 로 읽고 쓴다.
export async function getSetting(key: string): Promise<string | null> {
  const svc = createSupabaseServiceClient();
  const { data } = await svc
    .from("app_settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  return data?.value ?? null;
}

/**
 * getSetting 과 같은 조회지만, 실패했을 때 원인(error)까지 돌려준다(진단용).
 * getSetting 은 오류를 삼키고 null 을 주기 때문에, 화면 메시지에 "왜 없는지"를 보여 줄 때 쓴다.
 * 오류 문구에는 설정 값이 아닌 Supabase 오류 코드·메시지만 담는다.
 */
export async function getSettingDetail(key: string): Promise<{ value: string | null; error: string }> {
  try {
    const svc = createSupabaseServiceClient();
    const { data, error } = await svc
      .from("app_settings")
      .select("value")
      .eq("key", key)
      .maybeSingle();
    if (error) return { value: null, error: `${error.code ?? "ERR"} ${error.message ?? ""}`.trim().slice(0, 160) };
    return { value: data?.value ?? null, error: "" };
  } catch (e) {
    return { value: null, error: (e instanceof Error ? e.message : String(e)).slice(0, 160) };
  }
}

/** 진단용: 이 실행 환경에서 app_settings 가 어떻게 보이는지 한 줄로 정리한다(값은 담지 않고 행 수·키 이름만).
 * Supabase SDK 경로와 REST 직접 호출을 함께 적어, SDK 문제인지 권한·DB 문제인지 가른다. */
export async function appSettingsProbe(): Promise<string> {
  const out: string[] = [];
  try {
    const svc = createSupabaseServiceClient();
    const { data, error } = await svc.from("app_settings").select("key").limit(500);
    const keys = ((data ?? []) as { key: string }[]).map((r) => String(r.key));
    const c24 = keys.filter((k) => k.startsWith("cafe24"));
    out.push(error ? `sdk 오류 ${String(error.code ?? "")} ${String(error.message ?? "").slice(0, 60)}` : `sdk 행 ${keys.length}개`);
    out.push(`cafe24 키 [${c24.join(",") || "없음"}]`);
  } catch (e) {
    out.push(`sdk 예외 ${(e instanceof Error ? e.message : String(e)).slice(0, 60)}`);
  }
  try {
    const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
    const r = await fetch(`${base}/rest/v1/app_settings?select=key&key=like.cafe24*`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store" });
    const body = await r.text();
    let n = -1;
    try { n = (JSON.parse(body) as unknown[]).length; } catch { /* JSON 아니면 -1 */ }
    out.push(`직접호출 ${r.status} 행 ${n} · 서비스키 ${key ? "있음" : "없음"}`);
  } catch (e) {
    out.push(`직접호출 예외 ${(e instanceof Error ? e.message : String(e)).slice(0, 60)}`);
  }
  return out.join(" · ");
}

export async function setSetting(key: string, value: string | null): Promise<void> {
  const svc = createSupabaseServiceClient();
  await svc
    .from("app_settings")
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: "key" });
}
