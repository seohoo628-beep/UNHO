/**
 * 운호 ERP 주문 적재용 — 주문 목록을 ERP 공통 스키마로 바꾼다.
 *
 * 카페24 Admin API 주문 원본(orders[]) → work/unho-erp/adapters/cafe24.py 와 같은 공통 스키마.
 *   { 채널, 회사, 채널주문번호, 주문일시, 상태, 구매자, 수취인, 연락처, 우편번호, 주소, 배송메모, 결제금액,
 *     상품목록: [{ 채널상품코드, 채널상품명, 옵션, 수량, 금액, 상품주문번호 }] }
 * 수령인·연락처·주소가 들어 있으므로 이 결과는 인증된 운호 ERP 동기화 호출에만 쓴다(로그·화면에 남기지 않는다).
 *
 * 상태는 ERP가 쓰는 값으로 바로 정규화한다:
 *   신규(입금확인·상품준비중·배송준비중) / 출고완료(배송대기·배송중·배송완료·구매확정) /
 *   취소 / 반품 / 교환 / 입금전 / 그 밖의 낯선 상태는 원문 유지.
 */

export type ErpOrderLine = {
  채널상품코드: string;
  채널상품명: string;
  옵션: string;
  수량: number;
  금액: number;
  상품주문번호: string;
};

export type ErpOrder = {
  채널: string;
  회사: string;
  채널주문번호: string;
  주문일시: string;
  상태: string;
  구매자: string;
  수취인: string;
  연락처: string;
  우편번호: string;
  주소: string;
  배송메모: string;
  결제금액: number;
  상품목록: ErpOrderLine[];
};

export type ErpChannel = "cafe24";

const CHANNEL_LABEL: Record<ErpChannel, { channel: string; company: string }> = {
  cafe24: { channel: "카페24:주당의비결", company: "운호컴퍼니" },
};

/** 카페24 쇼핑몰에도 들어오는 마켓 연동 주문(스마트스토어·쿠팡) — 각 채널에서 따로 읽으므로 뺀다. */
const MARKET_PLACES = new Set(["shopn", "coupang"]);

/** 카페24 주문상태 코드 → ERP 상태. (API 문서의 주문상태 코드 기준) */
export function cafe24StatusToErp(code: unknown): string {
  const c = String(code ?? "").trim().toUpperCase();
  if (!c) return "신규";
  if (/^C\d/.test(c)) return "취소";
  if (/^R\d/.test(c)) return "반품";
  if (/^E\d/.test(c)) return "교환";
  if (c === "N00" || c === "N02") return c === "N02" ? "신규" : "입금전";
  if (c === "N10" || c === "N20") return "신규";
  if (c === "N21" || c === "N30" || c === "N40" || c === "N50") return "출고완료";
  if (c === "N22") return "배송보류";
  // 코드가 아니라 한글 상태 문구가 온 경우도 받아 준다.
  if (c.includes("취소")) return "취소";
  if (c.includes("반품")) return "반품";
  if (c.includes("교환")) return "교환";
  if (c.includes("입금전")) return "입금전";
  if (["배송대기", "배송중", "배송완료", "구매확정", "출고완료"].some((k) => c.includes(k))) return "출고완료";
  if (["입금확인", "상품준비중", "배송준비중", "발주확인", "결제완료"].some((k) => c.includes(k))) return "신규";
  return String(code ?? "").trim() || "신규";
}

function pick(obj: Record<string, unknown> | undefined | null, keys: string[]): unknown {
  if (!obj) return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}

function str(v: unknown): string {
  if (v === undefined || v === null) return "";
  return String(v).trim();
}

/** 금액: 숫자·문자열·{amount|units|value} 어느 형태든 원 단위 정수로. */
function money(v: unknown): number {
  if (v === undefined || v === null || v === "") return 0;
  if (typeof v === "number") return Number.isFinite(v) ? Math.round(v) : 0;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return money(o.amount ?? o.payment_amount ?? o.units ?? o.value ?? 0);
  }
  const n = Number(String(v).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? Math.round(n) : 0;
}

/** 카페24 시각(2026-12-27T10:20:30+09:00 등)을 ERP 표기(YYYY-MM-DD HH:MM:SS)로. */
export function cafe24DateTime(v: unknown): string {
  const s = str(v);
  if (!s) return "";
  return s.replace("T", " ").slice(0, 19);
}

export function isMarketPlaceOrder(raw: Record<string, unknown>): boolean {
  const place = str(raw.order_place_id ?? raw.orderPlaceId).toLowerCase();
  const market = str(raw.market_id ?? raw.marketId).toLowerCase();
  return MARKET_PLACES.has(place) || MARKET_PLACES.has(market);
}

/** 카페24 Admin API 주문 1건 → ERP 공통 스키마. */
export function mapCafe24OrderToErp(raw: Record<string, unknown>, channel: ErpChannel = "cafe24"): ErpOrder | null {
  const orderNo = str(pick(raw, ["order_id", "order_no", "order_code"]));
  if (!orderNo) return null;
  if (isMarketPlaceOrder(raw)) return null;

  const labels = CHANNEL_LABEL[channel];
  const buyer = (raw.buyer && typeof raw.buyer === "object" ? (raw.buyer as Record<string, unknown>) : {}) || {};
  const receivers = Array.isArray(raw.receivers) ? (raw.receivers as Record<string, unknown>[]) : [];
  const receiver = receivers.length ? receivers[0] : raw.receiver && typeof raw.receiver === "object" ? (raw.receiver as Record<string, unknown>) : {};

  const buyerName = str(pick(raw, ["buyer_name"]) ?? pick(buyer, ["name", "user_name"]));
  const phone = str(
    pick(receiver, ["receiver_cellphone", "cellphone", "receiver_phone", "phone"]) ??
      pick(raw, ["receiver_cellphone", "receiver_phone"]) ??
      pick(buyer, ["cellphone", "phone"]) ??
      pick(raw, ["buyer_cellphone", "buyer_phone"])
  );
  const zip = str(pick(receiver, ["receiver_zipcode", "zipcode", "zip_code"]) ?? pick(raw, ["receiver_zipcode", "zipcode"]));
  const addr1 = str(
    pick(receiver, ["receiver_address1", "address1", "receiver_address", "address"]) ??
      pick(raw, ["receiver_address1", "receiver_address", "receiver_address_full"])
  );
  const addr2 = str(pick(receiver, ["receiver_address2", "address2"]) ?? pick(raw, ["receiver_address2"]));
  const address = [addr1, addr2].filter(Boolean).join(" ");
  const message = str(
    pick(raw, ["shipping_message", "delivery_message", "message"]) ?? pick(receiver, ["shipping_message", "delivery_message"])
  );

  const statusRaw = pick(raw, ["order_status_text", "order_status"]);
  const canceled = str(raw.canceled).toUpperCase() === "T";
  const status = canceled ? "취소" : cafe24StatusToErp(statusRaw);

  const rawItems = (Array.isArray(raw.items) ? raw.items : Array.isArray(raw.order_items) ? raw.order_items : []) as Record<string, unknown>[];
  const lines: ErpOrderLine[] = [];
  for (const it of rawItems) {
    const qty = Math.max(0, Math.round(Number(pick(it, ["quantity", "qty"]) ?? 0) || 0));
    const lineAmount = money(pick(it, ["payment_amount", "total_amount", "product_price", "price"]));
    lines.push({
      채널상품코드: str(pick(it, ["product_no", "product_code", "item_code"])),
      채널상품명: str(pick(it, ["product_name", "product_name_ko", "name"])),
      옵션: str(pick(it, ["option_value", "option_name", "option"])),
      수량: qty,
      금액: lineAmount,
      상품주문번호: str(pick(it, ["order_item_code", "item_code", "item_no", "order_item_no"])),
    });
  }
  if (!lines.length) {
    lines.push({ 채널상품코드: "", 채널상품명: "", 옵션: "", 수량: 0, 금액: 0, 상품주문번호: "" });
  }

  const actual = raw.actual_order_amount;
  const payment = money(actual) || money(pick(raw, ["total_payment_amount", "payment_amount", "order_price_amount"]));

  return {
    채널: labels.channel,
    회사: labels.company,
    채널주문번호: orderNo,
    주문일시: cafe24DateTime(pick(raw, ["payment_date", "order_date"])),
    상태: status,
    구매자: buyerName,
    수취인: str(pick(receiver, ["receiver_name", "name"]) ?? pick(raw, ["receiver_name"])),
    연락처: phone,
    우편번호: zip,
    주소: address,
    배송메모: message,
    결제금액: payment,
    상품목록: lines,
  };
}

/** 카페24 Admin API 주문 목록 → ERP 공통 스키마 목록(마켓 연동 주문·주문번호 없는 행 제외). */
export function mapCafe24OrdersToErp(orders: Record<string, unknown>[], channel: ErpChannel = "cafe24"): ErpOrder[] {
  const out: ErpOrder[] = [];
  for (const o of orders ?? []) {
    const mapped = mapCafe24OrderToErp(o, channel);
    if (mapped) out.push(mapped);
  }
  return out;
}
