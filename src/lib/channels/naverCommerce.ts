import bcrypt from "bcryptjs";
import { kstDate, okJson, addDays, type Fetcher, type OrderLine } from "@/lib/channelSales";
import { readKeys } from "./config";

/**
 * 네이버 커머스API(스마트스토어) — 결제된 주문을 읽는다.
 *  1) 토큰: client_id + timestamp 를 시크릿(bcrypt salt)으로 서명해 client_credentials 발급
 *  2) 조건형 상품 주문 조회(rangeType=PAYED_DATETIME)로 결제일 기준 주문의 금액·수량·현재 상태를 읽는다
 * 커머스API센터 애플리케이션에 호출 IP 를 등록해야 한다(미등록이면 403 GW.IP_NOT_ALLOWED).
 */
const BASE = "https://api.commerce.naver.com/external";
const CANCELED = new Set(["CANCELED", "RETURNED", "CANCELED_BY_NOPAYMENT"]);

async function token(id: string, secret: string): Promise<string> {
  const ts = Date.now();
  const sign = Buffer.from(bcrypt.hashSync(`${id}_${ts}`, secret), "utf-8").toString("base64");
  const body = new URLSearchParams({ client_id: id, timestamp: String(ts), client_secret_sign: sign, grant_type: "client_credentials", type: "SELF" });
  const j = await okJson(await fetch(`${BASE}/v1/oauth2/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body, cache: "no-store" }), "스마트스토어 토큰 발급");
  if (!j.access_token) throw new Error("스마트스토어 토큰 발급: access_token 없음");
  return j.access_token as string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const smartstore: Fetcher = {
  configured: async () => !!(await readKeys("smartstore")),
  async fetch(from, to) {
    const k = await readKeys("smartstore");
    if (!k) throw new Error("스마트스토어 키 미설정");
    const tk = await token(k.naver_commerce_client_id, k.naver_commerce_client_secret);
    const h = { Authorization: `Bearer ${tk}`, "content-type": "application/json" };

    // 조건형 상품 주문 조회: 결제 일시 기준, 한 번에 24시간·300건. 날짜별로 끊어 읽고 페이지를 넘긴다.
    const lines: OrderLine[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      for (let page = 1; page <= 30; page++) {
        const qs = new URLSearchParams({ from: `${d}T00:00:00.000+09:00`, to: `${d}T23:59:59.999+09:00`, rangeType: "PAYED_DATETIME", pageSize: "300", page: String(page) });
        const j = await okJson(await fetch(`${BASE}/v1/pay-order/seller/product-orders?${qs}`, { headers: h, cache: "no-store" }), "스마트스토어 주문 조회");
        for (const c of (j.data?.contents ?? []) as { productOrderId?: string; content?: { order?: Record<string, unknown>; productOrder?: Record<string, unknown> } }[]) {
          const o = c.content?.order ?? {}, p = c.content?.productOrder ?? {};
          const paid = String(o.paymentDate ?? o.orderDate ?? "");
          if (!paid) continue;
          lines.push({
            orderId: String(o.orderId ?? c.productOrderId ?? ""), date: kstDate(paid), name: String(p.productName ?? "상품"),
            qty: Number(p.quantity) || 0, amount: Number(p.totalPaymentAmount) || 0, canceled: CANCELED.has(String(p.productOrderStatus ?? "")),
          });
        }
        if (!j.data?.pagination?.hasNext) break;
        await sleep(300);
      }
      await sleep(300); // 호출 제한(429 GW.RATE_LIMIT)을 넘지 않게
    }
    return lines;
  },
};
