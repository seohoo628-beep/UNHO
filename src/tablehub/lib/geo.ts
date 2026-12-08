// 거리 계산과 출근 QR 토큰(HMAC, 30초 창).
import { createHmac, timingSafeEqual } from "crypto";

export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000, rad = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

export const QR_WINDOW_SEC = 30;
const slotOf = (nowMs: number) => Math.floor(nowMs / 1000 / QR_WINDOW_SEC);
const sign = (secret: string, storeId: string, slot: number) => createHmac("sha256", secret).update(`${storeId}:${slot}`).digest("hex").slice(0, 20);

export function makeQrToken(secret: string, storeId: string, nowMs = Date.now()): string {
  const slot = slotOf(nowMs);
  return `${storeId}.${slot}.${sign(secret, storeId, slot)}`;
}

/** 현재 창과 직전 창만 인정한다(최대 60초). 다른 매장 토큰·만료 토큰은 거부. */
export function verifyQrToken(secret: string, storeId: string, token: string, nowMs = Date.now()): boolean {
  const [sid, slotStr, sig] = String(token || "").split(".");
  if (sid !== storeId || !slotStr || !sig) return false;
  const slot = Number(slotStr);
  const cur = slotOf(nowMs);
  if (!Number.isInteger(slot) || slot > cur || slot < cur - 1) return false;
  const want = Buffer.from(sign(secret, storeId, slot));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
