// 토스페이먼츠 응답 해석(순수 함수)과 카드사 코드 표.
// 문서: https://docs.tosspayments.com/reference (자동결제 Billing 객체 · Payment 객체 · 기관 코드)

/** 카드사 두 자리 코드 → 표시 이름(토스페이먼츠 "기관 코드" 표 그대로). */
export const CARD_COMPANY_BY_CODE: Record<string, string> = {
  "3K": "기업BC", "46": "광주은행", "71": "롯데카드", "30": "한국산업은행", "31": "BC카드", "51": "삼성카드",
  "38": "새마을금고", "41": "신한카드", "62": "신협", "36": "씨티카드", "33": "우리BC카드", "W1": "우리카드",
  "37": "우체국", "39": "저축은행중앙회", "35": "전북은행", "42": "제주은행", "15": "카카오뱅크", "3A": "케이뱅크",
  "24": "토스뱅크", "21": "하나카드", "61": "현대카드", "11": "KB국민카드", "91": "NH농협카드", "34": "수협은행",
  "6D": "다이너스", "4M": "마스터카드", "3C": "유니온페이", "7A": "아메리칸익스프레스", "4J": "JCB", "4V": "VISA",
};

export function cardCompanyFromCode(code: string | null | undefined): string | null {
  if (!code) return null;
  return CARD_COMPANY_BY_CODE[String(code).trim()] ?? null;
}

/** 카드 번호(마스킹 포함)에서 끝 4자리 숫자만. */
export function last4Of(cardNumber: string | null | undefined): string | null {
  const digits = String(cardNumber ?? "").replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : null;
}

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}
function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export interface ParsedBillingIssue {
  billingKey: string;
  customerKey: string | null;
  authenticatedAt: string | null;
  cardCompany: string | null;
  cardLast4: string | null;
  cardType: string | null;
  issuerCode: string | null;
}

/**
 * POST /v1/billing/authorizations/issue 응답(Billing 객체)을 해석한다.
 * 2024-06-01 버전부터 cardCompany·cardNumber 가 빠지고 card.issuerCode·card.number 로 온다 → 둘 다 받는다.
 */
export function parseBillingIssue(json: unknown): ParsedBillingIssue | null {
  const j = obj(json);
  const billingKey = str(j.billingKey);
  if (!billingKey) return null;
  const card = obj(j.card);
  const method = obj(j.method);
  const issuerCode = str(card.issuerCode) ?? str(j.issuerCode);
  const cardCompany =
    str(card.cardCompany) ?? str(j.cardCompany) ?? str(obj(method.card).company) ?? str(method.cardCompany) ?? cardCompanyFromCode(issuerCode);
  const cardNumber = str(card.number) ?? str(card.cardNumber) ?? str(j.cardNumber);
  return {
    billingKey,
    customerKey: str(j.customerKey),
    authenticatedAt: str(j.authenticatedAt),
    cardCompany,
    cardLast4: last4Of(cardNumber),
    cardType: str(card.cardType) ?? str(j.cardType),
    issuerCode,
  };
}

export interface ParsedPayment {
  paymentKey: string | null;
  orderId: string | null;
  status: string | null;
  totalAmount: number | null;
  approvedAt: string | null;
  mId: string | null;
  cardCompany: string | null;
  cardLast4: string | null;
}

export function parsePayment(json: unknown): ParsedPayment {
  const j = obj(json);
  const card = obj(j.card);
  const issuerCode = str(card.issuerCode);
  return {
    paymentKey: str(j.paymentKey),
    orderId: str(j.orderId),
    status: str(j.status),
    totalAmount: num(j.totalAmount),
    approvedAt: str(j.approvedAt),
    mId: str(j.mId),
    cardCompany: str(card.cardCompany) ?? str(j.cardCompany) ?? cardCompanyFromCode(issuerCode),
    cardLast4: last4Of(str(card.number) ?? str(j.cardNumber)),
  };
}

export interface TossErrorBody {
  code: string;
  message: string;
}

export function parseTossError(json: unknown, fallback: string): TossErrorBody {
  const j = obj(json);
  return { code: str(j.code) ?? "UNKNOWN", message: str(j.message) ?? fallback };
}

/** 시크릿 키 Basic 인증 헤더: base64(SECRET_KEY + ":") */
export function basicAuthHeader(secretKey: string): string {
  return `Basic ${Buffer.from(`${secretKey}:`, "utf8").toString("base64")}`;
}
