import bcrypt from "bcryptjs";
import { kstDate, okJson, addDays, type Fetcher, type OrderLine } from "@/lib/channelSales";
import { readKeys } from "./config";

/**
 * 네이버 커머스API(스마트스토어) — 결제된 주문을 읽는다.
 *  1) 토큰: client_id + timestamp 를 시크릿(bcrypt salt)으로 서명해 client_credentials 발급
 *  2) 변경 상품 주문 조회(lastChangedType=PAYED)로 그 날 결제된 상품 주문 번호를 모으고(조회 구간 최대 24시간)
 *  3) 상품 주문 상세 조회(한 번에 300건)로 금액·수량·현재 상태를 읽는다
 * 커머스API센터에 호출 IP 를 등록해야 한다(미등록이면 403).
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

    const ids: string[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      let lastChangedFrom = `${d}T00:00:00.000+09:00`;
      let moreSequence = "";
      for (let page = 0; page < 20; page++) {
        const qs = new URLSearchParams({ lastChangedFrom, lastChangedTo: `${d}T23:59:59.999+09:00`, lastChangedType: "PAYED", limitCount: "300" });
        if (moreSequence) qs.set("moreSequence", moreSequence);
        const j = await okJson(await fetch(`${BASE}/v1/pay-order/seller/product-orders/last-changed-statuses?${qs}`, { headers: h, cache: "no-store" }), "스마트스토어 변경 주문 조회");
        for (const x of (j.data?.lastChangeStatuses ?? []) as { productOrderId: string }[]) ids.push(x.productOrderId);
        const more = j.data?.more;
        if (!more?.moreFrom) break;
        lastChangedFrom = more.moreFrom;
        moreSequence = more.moreSequence ?? "";
      }
      await sleep(350); // 초당 호출 제한을 넘지 않게
    }

    const lines: OrderLine[] = [];
    const uniq = [...new Set(ids)];
    for (let i = 0; i < uniq.length; i += 300) {
      const j = await okJson(await fetch(`${BASE}/v1/pay-order/seller/product-orders/query`, { method: "POST", headers: h, body: JSON.stringify({ productOrderIds: uniq.slice(i, i + 300) }), cache: "no-store" }), "스마트스토어 주문 상세 조회");
      for (const x of (j.data ?? []) as { order?: Record<string, unknown>; productOrder?: Record<string, unknown> }[]) {
        const o = x.order ?? {}, p = x.productOrder ?? {};
        const paid = String(o.paymentDate ?? o.orderDate ?? "");
        if (!paid) continue;
        lines.push({
          orderId: String(o.orderId ?? p.productOrderId ?? ""), date: kstDate(paid), name: String(p.productName ?? "상품"),
          qty: Number(p.quantity) || 0, amount: Number(p.totalPaymentAmount) || 0, canceled: CANCELED.has(String(p.productOrderStatus ?? "")),
        });
      }
      await sleep(350);
    }
    return lines;
  },
};
