import { createSupabaseServiceClient } from "@/lib/supabase/service";

// 앱 설정 key/value. cron·callback 에서 service_role 로 읽고 쓴다.
// 라우트 핸들러(카페24 콜백 실측)에서 maybeSingle(단일 객체 응답)이 오류 없이 null 을 돌려주는 사례가 있어
// 배열 응답(limit 1)의 첫 행을 꺼내는 방식으로 읽는다.
async function selectSettingRow(key: string): Promise<{ row: { value?: string | null } | null; error: string }> {
  const svc = createSupabaseServiceClient();
  const { data, error } = await svc.from("app_settings").select("value").eq("key", key).limit(1);
  if (error) return { row: null, error: `${error.code ?? "ERR"} ${error.message ?? ""}`.trim().slice(0, 160) };
  const row = (Array.isArray(data) ? data[0] : data) as { value?: string | null } | null | undefined;
  return { row: row ?? null, error: "" };
}

export async function getSetting(key: string): Promise<string | null> {
  const { row } = await selectSettingRow(key);
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string | null): Promise<void> {
  const svc = createSupabaseServiceClient();
  await svc
    .from("app_settings")
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: "key" });
}
