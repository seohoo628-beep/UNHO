// 거리 계산과 출근 QR 토큰(HMAC, 30초 창).
import { createHmac, timingSafeEqual } from "crypto";

export { distanceM } from "./distance";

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

// ── 매장 고정 QR 카드(인쇄용) ────────────────────────────────────────────
// 카운터 화면 QR과 달리 인쇄해 매장에 붙여 두는 QR. 매장 설정과 무관하게 매장마다 nonce 하나를 두고,
// 서명은 그 nonce로 만든다. 재발급하면 nonce가 바뀌어 예전 카드의 토큰은 전부 무효가 된다.
const CARD_TAG = "c";
const cardSign = (secret: string, storeId: string, nonce: string) =>
  createHmac("sha256", secret).update(`card:${storeId}:${nonce}`).digest("hex").slice(0, 24);

export function makeCardToken(secret: string, storeId: string, nonce: string): string {
  return `${storeId}.${CARD_TAG}.${nonce}.${cardSign(secret, storeId, nonce)}`;
}

/** 고정 QR 카드 토큰인지(형식만 확인 — 서명·재발급 여부는 verifyCardToken 이 본다). */
export function isCardToken(token: string): boolean {
  const [sid, tag, nonce, sig] = String(token || "").split(".");
  return !!sid && tag === CARD_TAG && !!nonce && !!sig;
}

export function verifyCardToken(secret: string, storeId: string, token: string, nonce: string): boolean {
  const [sid, tag, tokNonce, sig] = String(token || "").split(".");
  if (!nonce || sid !== storeId || tag !== CARD_TAG || tokNonce !== nonce || !sig) return false;
  const want = Buffer.from(cardSign(secret, storeId, nonce));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
