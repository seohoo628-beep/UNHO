// 토스페이먼츠 웹훅 서명 검증(순수 함수).
// 문서(웹훅 이벤트): base = "{원문 본문}:{tosspayments-webhook-transmission-time}" 을 보안 키로 HMAC-SHA256 → base64.
// 헤더 tosspayments-webhook-signature 는 "v1:<base64>" 가 쉼표로 여러 개 올 수 있고, 하나라도 맞으면 통과.
// 전송 시각이 수신 시각과 5분 넘게 차이 나면 처리하지 않는다(재생 공격 방지).
import { createHmac, timingSafeEqual } from "crypto";

export const WEBHOOK_TIME_HEADER = "tosspayments-webhook-transmission-time";
export const WEBHOOK_SIGNATURE_HEADER = "tosspayments-webhook-signature";
export const WEBHOOK_TOLERANCE_MS = 300 * 1000;

export type WebhookVerifyReason = "missing" | "secret-missing" | "stale" | "bad-format" | "mismatch";

export interface WebhookVerifyResult {
  ok: boolean;
  reason?: WebhookVerifyReason;
}

export function computeTossWebhookSignature(rawBody: string, transmissionTime: string, secret: string): string {
  return createHmac("sha256", secret).update(`${rawBody}:${transmissionTime}`, "utf8").digest("base64");
}

export function verifyTossWebhook(args: {
  rawBody: string;
  transmissionTime: string | null;
  signatureHeader: string | null;
  secret: string | null | undefined;
  nowMs?: number;
  toleranceMs?: number;
}): WebhookVerifyResult {
  const secret = args.secret ?? "";
  if (!secret) return { ok: false, reason: "secret-missing" };
  if (!args.transmissionTime || !args.signatureHeader) return { ok: false, reason: "missing" };
  const t = Date.parse(args.transmissionTime);
  if (!Number.isFinite(t)) return { ok: false, reason: "bad-format" };
  const tolerance = args.toleranceMs ?? WEBHOOK_TOLERANCE_MS;
  const now = args.nowMs ?? Date.now();
  if (Math.abs(now - t) > tolerance) return { ok: false, reason: "stale" };

  // 보안 키는 64자리 문자열을 UTF-8 바이트 그대로 HMAC 키로 쓴다(hex 디코딩 아님).
  const digest = createHmac("sha256", secret).update(`${args.rawBody}:${args.transmissionTime}`, "utf8").digest();
  const parts = args.signatureHeader.split(",").map((s) => s.trim()).filter(Boolean);
  let wellFormed = 0;
  for (const p of parts) {
    let payload: string | null = null;
    if (p.startsWith("v1:")) payload = p.slice(3);
    else if (p.startsWith("v1=")) payload = p.slice(3);
    if (!payload) continue;
    let given: Buffer;
    try {
      given = Buffer.from(payload, "base64");
    } catch {
      continue;
    }
    if (given.length === 0) continue;
    wellFormed++;
    if (given.length === digest.length && timingSafeEqual(given, digest)) return { ok: true };
  }
  return { ok: false, reason: wellFormed ? "mismatch" : "bad-format" };
}

export interface ParsedTossWebhook {
  eventId: string | null;
  eventType: string;
  orderId: string | null;
  paymentKey: string | null;
  status: string | null;
  totalAmount: number | null;
  mId: string | null;
}

function txt(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** 웹훅 본문 해석. 금액·상태는 참고용이며, 믿기 전에 결제 조회 API 로 교차 확인한다. */
export function parseTossWebhook(rawBody: string): ParsedTossWebhook | null {
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (!json || typeof json !== "object") return null;
  const j = json as Record<string, unknown>;
  const data = (j.data && typeof j.data === "object" ? j.data : j) as Record<string, unknown>;
  const eventType = txt(j.eventType) ?? txt(j.type) ?? txt(data.eventType) ?? "";
  const eventId = txt(j.eventId) ?? txt(data.eventId) ?? null;
  const total = typeof data.totalAmount === "number" ? data.totalAmount : typeof data.amount === "number" ? data.amount : null;
  return {
    eventId,
    eventType,
    orderId: txt(data.orderId),
    paymentKey: txt(data.paymentKey),
    status: txt(data.status),
    totalAmount: total,
    mId: txt(data.mId),
  };
}
