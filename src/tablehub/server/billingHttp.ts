// 구독·결제 API 라우트 공용 응답 도우미.
import { NextResponse } from "next/server";
import { BillingDbNotReadyError } from "./billingStore";

const NO_STORE = { "Cache-Control": "no-store" };

export function jsonOk<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status, headers: NO_STORE });
}

export function jsonError(status: number, code: string, error: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, code, error, ...extra }, { status, headers: NO_STORE });
}

export type HttpRes<T = unknown> = { ok: true; data: T } | { ok: false; status: number; code: string; error: string; extra?: Record<string, unknown> };

export function fromRes<T>(res: HttpRes<T>) {
  return res.ok ? jsonOk(res.data) : jsonError(res.status, res.code, res.error, res.extra ?? {});
}

export function handleBillingError(e: unknown) {
  if (e instanceof BillingDbNotReadyError) return jsonError(503, "BILLING_DB_NOT_READY", e.message);
  return jsonError(500, "INTERNAL_ERROR", (e as Error)?.message ?? "서버 오류가 발생했습니다.");
}

/** 요청 본문을 안전하게 JSON 으로 읽는다(비었거나 깨졌으면 null). */
export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const text = await req.text();
    if (!text) return {};
    const json = JSON.parse(text);
    return json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function strField(body: Record<string, unknown> | null, key: string): string | null {
  const v = body?.[key];
  return typeof v === "string" ? v : null;
}
