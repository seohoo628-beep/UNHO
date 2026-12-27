import crypto from "crypto";
import { kstDate, okJson, type Fetcher, type OrderLine } from "@/lib/channelSales";
import { COUPANG_PROXY_ENV, proxyFetch, proxyUrlFromEnv, type ProxyFetchInit } from "@/lib/proxyFetch";
import { readKeys } from "./config";

/**
 * 쿠팡 OPEN API(Wing, 판매자 배송 주문) — 발주서 목록을 상태별로 읽는다.
 * 인증: CEA HmacSHA256, 서명 대상 = signed-date + METHOD + path + query.
 * 발주서 조회(v5)는 상태(status)가 필수라 상태마다 한 번씩 부른다. 조회 구간은 최대 31일.
 * 취소·반품이 끝난 주문은 이 목록에 나오지 않는다(매출에서 자연히 빠진다). 로켓배송(쿠팡 매입) 매출은 이 API에 없다.
 * Wing 에서 키를 발급할 때 호출 IP 를 등록해야 한다(미등록이면 403 Not allowed IP). 키는 180일마다 다시 발급한다.
 * Vercel 서버 IP 는 바뀌므로, 고정 IP 프록시가 설정돼 있으면 호출을 그 경로로 보낸다.
 */
const HOST = "https://api-gateway.coupang.com";
const STATUSES = ["ACCEPT", "INSTRUCT", "DEPARTURE", "DELIVERING", "FINAL_DELIVERY", "NONE_TRACKING"];

/** 쿠팡 호출이 나갈 고정 IP 프록시. 전용 COUPANG_PROXY_URL 이 먼저고, 없으면 스마트스토어·문자용 프록시로 폴백한다. */
export function coupangProxyUrl(): string {
  return proxyUrlFromEnv(COUPANG_PROXY_ENV);
}

/** 쿠팡 호출. 프록시가 없으면 직접 fetch, 있으면 고정 IP 프록시 경유. */
function coupangFetch(url: string, init: ProxyFetchInit, what: string): Promise<Response> {
  return proxyFetch(url, init, coupangProxyUrl(), { what });
}

/** v5 는 금액이 { currencyCode, units, nanos } 객체로 온다(예전 판은 숫자). 둘 다 읽는다. */
export const money = (v: unknown): number => (v && typeof v === "object" ? Number((v as { units?: unknown }).units) || 0 : Number(v) || 0);

export function coupangAuth(accessKey: string, secretKey: string, method: string, path: string, query: string, now = new Date()): string {
  const iso = now.toISOString(); // 2026-12-01T03:04:05.678Z → 261201T030405Z
  const signedDate = `${iso.slice(2, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}T${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
  const signature = crypto.createHmac("sha256", secretKey).update(signedDate + method + path + query).digest("hex");
  return `CEA algorithm=HmacSHA256, access-key=${accessKey}, signed-date=${signedDate}, signature=${signature}`;
}

export const coupang: Fetcher = {
  configured: async () => !!(await readKeys("coupang")),
  async fetch(from, to) {
    const k = await readKeys("coupang");
    if (!k) throw new Error("쿠팡 키 미설정");
    const path = `/v2/providers/openapi/apis/api/v5/vendors/${k.coupang_vendor_id}/ordersheets`;
    const lines: OrderLine[] = [];
    for (const status of STATUSES) {
      let nextToken = "";
      for (let page = 0; page < 40; page++) {
        const qs = new URLSearchParams({ createdAtFrom: `${from}+09:00`, createdAtTo: `${to}+09:00`, status, maxPerPage: "50" });
        if (nextToken) qs.set("nextToken", nextToken);
        const query = qs.toString();
        const j = await okJson(await coupangFetch(`${HOST}${path}?${query}`, {
          headers: { Authorization: coupangAuth(k.coupang_access_key, k.coupang_secret_key, "GET", path, query), "content-type": "application/json;charset=UTF-8", "X-Requested-By": k.coupang_vendor_id },
          cache: "no-store",
        }, `쿠팡 주문 조회(${status})`), `쿠팡 주문 조회(${status})`);
        for (const o of (j.data ?? []) as Record<string, unknown>[]) {
          const when = String(o.paidAt ?? o.orderedAt ?? "");
          if (!when) continue;
          // 쿠팡 시각은 한국 시간 문자열(2026-12-01T10:20:30)로 온다.
          const date = /^\d{4}-\d{2}-\d{2}/.test(when) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(when) ? when.slice(0, 10) : kstDate(when);
          for (const it of (o.orderItems ?? []) as Record<string, unknown>[]) {
            const count = Number(it.shippingCount) || 0, cancel = Number(it.cancelCount) || 0;
            const price = money(it.orderPrice) || money(it.salesPrice) * count;
            const name = String(it.vendorItemName ?? it.sellerProductName ?? "상품");
            const base = { orderId: String(o.orderId ?? ""), date, name };
            if (count - cancel > 0) lines.push({ ...base, qty: count - cancel, amount: count ? (price * (count - cancel)) / count : price, canceled: false });
            if (cancel > 0 && count) lines.push({ ...base, qty: cancel, amount: (price * cancel) / count, canceled: true });
          }
        }
        nextToken = String(j.nextToken ?? "");
        if (!nextToken) break;
      }
    }
    return lines;
  },
};
