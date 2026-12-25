// 은행 출금 거래의 분류(카테고리) 자동 제안 — 거래처(vendor)·메모(memo)의 키워드 규칙(순수 함수).
// 테이블허브 「매입·지출 → 은행 CSV·엑셀 등록」에서 분류 열이 없는 은행 파일을 올렸을 때
// 행마다 분류를 채워 주고, 미리보기에서 사람이 확인한 뒤 저장한다. (자동 저장·확정 아님)

export interface BankExpenseCategory {
  name: string;
  kind: "영업" | "분리"; // 분리: 영업손익에 바로 합산하지 않고 대표 확인 후 포함/제외하는 항목
}

/** 대운목장 은행 지출 분류(영업지출 9 + 분리 검토 4). */
export const BANK_EXPENSE_CATEGORIES: BankExpenseCategory[] = [
  { name: "식자재/주류", kind: "영업" },
  { name: "인건비/급여", kind: "영업" },
  { name: "임대료/관리비", kind: "영업" },
  { name: "공과금/통신/렌탈", kind: "영업" },
  { name: "카드대금/결제", kind: "영업" },
  { name: "세금/4대보험", kind: "영업" },
  { name: "마케팅/플랫폼", kind: "영업" },
  { name: "소모품/수선", kind: "영업" },
  { name: "기타 영업지출", kind: "영업" },
  { name: "대출원리금/이자", kind: "분리" },
  { name: "계좌간/내부이체", kind: "분리" },
  { name: "개인/기타출금", kind: "분리" },
  { name: "법인카드 결제", kind: "분리" },
];

export const BANK_EXPENSE_CATEGORY_NAMES = BANK_EXPENSE_CATEGORIES.map((c) => c.name);

export interface BankExpenseRule {
  category: string;
  keywords: string[];
}

// 위에서부터 먼저 걸리는 규칙을 쓴다. (분리 항목 → 인건비 → 임대료 → 공과금 → 세금 → 마케팅 → 식자재 → 소모품 → 기타)
export const BANK_EXPENSE_RULES: BankExpenseRule[] = [
  { category: "대출원리금/이자", keywords: ["대출", "원리금", "상환금", "대출이자"] },
  { category: "계좌간/내부이체", keywords: ["가수금", "대여금", "내부이체", "계좌간"] },
  { category: "인건비/급여", keywords: ["급여", "상여금", "상여", "주급", "일당", "인건비", "알바", "급구", "니더", "설거지"] },
  { category: "임대료/관리비", keywords: ["임대료", "월세", "관리비"] },
  { category: "공과금/통신/렌탈", keywords: ["전기세", "전기요금", "한전", "가스", "수도", "인터넷", "LGU+", "통신", "렌탈", "코웨이", "방역", "세스코", "에너지", "도시가스"] },
  { category: "세금/4대보험", keywords: ["4대보험", "국민연금", "건강보험", "고용보험", "산재보험", "부가세", "법인세", "지방세", "세무"] },
  { category: "마케팅/플랫폼", keywords: ["마케팅", "광고", "인플루언서", "블로거", "체험단", "네이버", "구글", "FACEBK", "Facebook", "Meta", "캐치테이블", "티오더", "플레이스", "촬영", "바이럴", "릴스"] },
  { category: "식자재/주류", keywords: ["한우", "축산", "정육", "식자재", "주류", "와인", "막걸리", "식품", "유통", "푸드", "곡물", "쌀", "냉동", "편육", "수산", "해산물", "음료"] },
  { category: "소모품/수선", keywords: ["쿠팡", "다이소", "문구", "프린트", "인쇄", "간판", "메뉴판", "배너", "명함", "포스터", "주방", "냉장고", "덕트", "닥트", "CCTV", "공사", "수리", "수선", "세제", "포장지", "원산지", "불판"] },
  { category: "기타 영업지출", keywords: ["보험", "상표권", "식대", "복리후생", "접대", "예약금", "물류비", "선불카드"] },
];

const normKey = (v: unknown) => String(v ?? "").replace(/\s+/g, "").toLowerCase();

/** 거래처·메모에서 분류를 제안한다. 걸리는 규칙이 없으면 빈 문자열. */
export function suggestExpenseCategory(vendor: unknown, memo: unknown): string {
  const hay = normKey(`${vendor ?? ""} ${memo ?? ""}`);
  if (!hay) return "";
  for (const rule of BANK_EXPENSE_RULES) {
    if (rule.keywords.some((k) => hay.includes(normKey(k)))) return rule.category;
  }
  return "";
}

/** 분류명이 분리(영업손익에서 따로 확인) 항목인지. */
export function isSeparatedCategory(category: string): boolean {
  return BANK_EXPENSE_CATEGORIES.some((c) => c.name === category && c.kind === "분리");
}
