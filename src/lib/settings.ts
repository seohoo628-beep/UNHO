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

export async function setSetting(key: string, value: string | null): Promise<void> {
  const svc = createSupabaseServiceClient();
  await svc
    .from("app_settings")
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: "key" });
}
