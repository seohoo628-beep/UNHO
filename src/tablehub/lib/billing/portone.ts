// 포트원 V2 응답 해석(순수 함수). 포트원 V2 + 토스페이먼츠(신모듈) 채널이 2026-12-26 대표님 확정 기준이다.
// 문서: https://developers.portone.io/api/rest-v2 (빌링키·결제 REST, Authorization: PortOne <API_SECRET>)

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}
function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** 포트원 카드 브랜드 코드(HYUNDAI_CARD 등)·이름 → 표시 이름. 모르면 원문 그대로. */
export function portoneBrandToKorean(brand: string | null | undefined): string | null {
  const b = (brand ?? "").toUpperCase();
  if (!b) return null;
  const table: [string, string][] = [
    ["HYUNDAI", "현대카드"], ["SAMSUNG", "삼성카드"], ["SHINHAN", "신한카드"], ["LOTTE", "롯데카드"],
    ["HANA", "하나카드"], ["KB", "KB국민카드"], ["NH", "NH농협카드"], ["BC", "BC카드"], ["KAKAO", "카카오뱅크"],
    ["TOSS", "토스뱅크"], ["K_BANK", "케이뱅크"], ["IBK", "기업BC"], ["CITI", "씨티카드"],
  ];
  for (const [k, v] of table) if (b.includes(k)) return v;
  return brand ?? null;
}

export function last4OfCardNumber(cardNumber: string | null | undefined): string | null {
  const digits = String(cardNumber ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : null;
}

export interface ParsedPortoneBillingKey {
  billingKey: string;
  /** ISSUED | DELETED */
  status: string;
  customerId: string | null;
  cardCompany: string | null;
  cardLast4: string | null;
  cardType: string | null;
}

/** GET /billing-keys/{billingKey} (IssuedBillingKeyInfo) 해석 — 카드 정보는 method(s) 안 어디에나 있을 수 있어 방어적으로 찾는다. */
export function parsePortoneBillingKey(json: unknown): ParsedPortoneBillingKey | null {
  const j = obj(json);
  const billingKey = str(j.billingKey);
  if (!billingKey) return null;
  const method = obj(j.method);
  const methods = obj(j.methods);
  const card = obj(method.card) ?? {};
  const card2 = obj(methods.card);
  const anyCard = Object.keys(card).length ? card : card2;
  const card3 = obj(j.card);
  const c = Object.keys(anyCard).length ? anyCard : card3;
  const brand = str(c.brand) ?? str(c.cardCompany) ?? str(c.name);
  const number = str(c.number) ?? str(c.cardNumber) ?? str(c.last4);
  return {
    billingKey,
    status: str(j.status) ?? "ISSUED",
    customerId: str(obj(j.customer).id) ?? str(j.customerId),
    cardCompany: portoneBrandToKorean(brand),
    cardLast4: last4OfCardNumber(number),
    cardType: str(c.cardType) ?? str(c.type) ?? "CARD",
  };
}

export interface ParsedPortonePayment {
  paymentKey: string | null;
  orderId: string | null;
  /** 포트원은 성공이 PAID → 내부 형식 DONE 으로 맞춘다 */
  status: string | null;
  rawStatus: string | null;
  totalAmount: number | null;
  approvedAt: string | null;
}

/** POST /payments/{id}/billing-key·GET /payments/{id} 응답(Payment)을 내부 형식으로 맞춘다. */
export function parsePortonePayment(json: unknown): ParsedPortonePayment | null {
  const outer = obj(json);
  const p = Object.keys(obj(outer.payment)).length ? obj(outer.payment) : outer;
  const id = str(p.id) ?? str(p.paymentId);
  const status = str(p.status);
  if (!id && !status) return null;
  return {
    paymentKey: str(p.pgTxId) ?? str(p.transactionId) ?? id,
    orderId: id,
    status: status === "PAID" ? "DONE" : status,
    rawStatus: status,
    totalAmount: num(obj(p.amount).total) ?? num(p.totalAmount),
    approvedAt: str(p.paidAt) ?? str(p.requestedAt),
  };
}

export function parsePortoneError(json: unknown, fallback: string): { code: string; message: string } {
  const j = obj(json);
  const code = str(j.type) ?? str(j.code) ?? str(obj(j.error).type) ?? "UNKNOWN";
  const message = str(j.message) ?? str(obj(j.error).message) ?? fallback;
  return { code, message };
}
