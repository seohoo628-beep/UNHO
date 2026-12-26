// 사업자등록증 사진·PDF 1장으로 매장을 등록하기 위한 순수 함수 모음.
// - AI가 읽은 값(또는 직접 입력)을 화면·저장에 쓸 형태로 정리한다.
// - 업태·종목에 맞는 기본 지출 카테고리를 고른다.
// - 국세청 진위/상태 검증은 아직 연동 전이며, 그 사실을 숨기지 않는다.
import type { AccountType, StoreSettings } from "./types";

export type { AccountType } from "./types";

export type BizCertFieldKey = "name" | "bizNo" | "ceo" | "address" | "bizType" | "bizItem" | "openDate";

export interface BizCertFields {
  name: string; // 상호명
  bizNo: string; // 사업자등록번호 000-00-00000
  ceo: string; // 대표자명
  address: string; // 사업장 주소
  bizType: string; // 업태
  bizItem: string; // 종목
  openDate: string; // 개업일 YYYY-MM-DD
}

export interface BizCertRead extends BizCertFields {
  email: string; // 전자세금계산서용 이메일(있으면)
  unsure: BizCertFieldKey[]; // 흐리거나 추정한 칸
}

export interface BizCertCreateInput extends BizCertFields {
  email?: string;
  expenseCategories: string[];
  categoryPreset?: string;
  categoryPresetLabel?: string;
  accountType?: AccountType;
  brandName?: string;
}

/** 가입 유형을 안전하게 읽는다. 모르는 값·빈 값은 매장 점주용으로 본다. */
export function normalizeAccountType(v: unknown): AccountType {
  return v === "franchise_hq" ? "franchise_hq" : "store_owner";
}

export interface AccountTypeGuide {
  type: AccountType;
  title: string;
  short: string;
  description: string;
  cta: string;
  sheetTitle: string;
  uploadTitle: string;
  needsBrandName: boolean; // 프랜차이즈 본사는 브랜드명을 함께 받는다
  afterSteps: string[]; // 등록 뒤 안내할 다음 단계
}

/** 가입 유형 두 갈래(매장 점주용 · 프랜차이즈 본사용)의 화면 문구와 다음 단계. */
export const ACCOUNT_TYPE_GUIDE: Record<AccountType, AccountTypeGuide> = {
  store_owner: {
    type: "store_owner",
    title: "매장 점주용",
    short: "내 매장 1개 운영",
    description: "사업자등록증 1장으로 3초 만에 내 매장을 등록하고, 영수증 1장부터 장부를 시작합니다.",
    cta: "사업자등록증 올려서 3초 매장 등록",
    sheetTitle: "사업자등록증으로 3초 매장 등록",
    uploadTitle: "사업자등록증 사진·PDF",
    needsBrandName: false,
    afterSteps: ["영수증 1장 찍기", "매출 1건 입력"],
  },
  franchise_hq: {
    type: "franchise_hq",
    title: "프랜차이즈 본사용",
    short: "다점포 통합 관리",
    description: "브랜드명과 본사 사업자등록증을 먼저 등록한 뒤, 전 지점 비교·통합 대시보드와 지점 초대를 준비합니다.",
    cta: "브랜드명·본사 사업자등록증 등록",
    sheetTitle: "프랜차이즈 본사 등록",
    uploadTitle: "본사 사업자등록증 사진·PDF",
    needsBrandName: true,
    afterSteps: ["전 지점 비교·통합 대시보드", "지점 초대 준비"],
  },
};

export const EMPTY_BIZ_CERT: BizCertFields = {
  name: "", bizNo: "", ceo: "", address: "", bizType: "", bizItem: "", openDate: "",
};

export const BIZ_CERT_LABELS: Record<BizCertFieldKey, string> = {
  name: "상호명", bizNo: "사업자등록번호", ceo: "대표자명", address: "사업장 주소",
  bizType: "업태", bizItem: "종목", openDate: "개업일",
};

const str = (v: unknown) => (v == null ? "" : String(v).replace(/\s+/g, " ").trim());
const rawField = (r: Record<string, unknown>, ...names: string[]) => {
  for (const n of names) if (r[n] != null && str(r[n]) !== "") return r[n];
  return "";
};

/** 사업자등록번호를 000-00-00000 형식으로. 숫자가 10자리가 아니면 읽은 그대로 둔다. */
export function formatBizNo(v: unknown): string {
  const text = str(v);
  const digits = text.replace(/\D/g, "");
  return digits.length === 10 ? `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}` : text;
}

/** 10자리 사업자등록번호인지. */
export function bizNoDigits(v: unknown): string {
  return str(v).replace(/\D/g, "");
}
export function isValidBizNo(v: unknown): boolean {
  return /^\d{10}$/.test(bizNoDigits(v));
}

/** 개업일을 YYYY-MM-DD로. 2024년 3월 5일 · 2024.03.05 · 2024/3/5 · 20240305를 읽는다. 못 읽으면 빈 문자열. */
export function normalizeBizDate(v: unknown): string {
  const s = str(v);
  if (!s) return "";
  const compact = s.replace(/\s/g, "");
  let m = compact.match(/^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})\.?$/);
  if (!m) m = compact.match(/^(\d{4})년(\d{1,2})월(\d{1,2})일?$/);
  if (!m) m = compact.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return "";
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > 31) return "";
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return "";
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const UNSure_ALIASES: Record<string, BizCertFieldKey> = {
  name: "name", store_name: "name", storeName: "name", "상호": "name", "상호명": "name",
  bizNo: "bizNo", biz_no: "bizNo", biz_number: "bizNo", "사업자등록번호": "bizNo", "사업자번호": "bizNo",
  ceo: "ceo", owner: "ceo", representative: "ceo", "대표자": "ceo", "대표자명": "ceo",
  address: "address", addr: "address", "사업장주소": "address", "주소": "address",
  bizType: "bizType", biz_type: "bizType", business_type: "bizType", "업태": "bizType",
  bizItem: "bizItem", biz_item: "bizItem", business_item: "bizItem", "종목": "bizItem",
  openDate: "openDate", open_date: "openDate", opened_at: "openDate", "개업일": "openDate", "개업연월일": "openDate",
};

/** AI·수동 입력에서 받은 사업자등록증 값을 화면·저장에 쓸 형태로 정리한다. 없는 값은 지어내지 않는다. */
export function normalizeBizCert(raw: unknown): BizCertRead {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const unsureRaw = Array.isArray(r.unsure) ? r.unsure : [];
  const unsure: BizCertFieldKey[] = [];
  for (const u of unsureRaw) {
    const key = UNSure_ALIASES[str(u)] ?? UNSure_ALIASES[str(u).replace(/[\s_]+/g, "")];
    if (key && !unsure.includes(key)) unsure.push(key);
  }
  return {
    name: str(rawField(r, "name", "storeName", "store_name", "bizName", "business_name", "상호명")),
    bizNo: formatBizNo(rawField(r, "bizNo", "biz_no", "bizNumber", "biz_number", "number", "사업자등록번호")),
    ceo: str(rawField(r, "ceo", "owner", "representative", "representative_name", "대표자명")),
    address: str(rawField(r, "address", "addr", "location", "사업장주소")),
    bizType: str(rawField(r, "bizType", "biz_type", "business_type", "업태")),
    bizItem: str(rawField(r, "bizItem", "biz_item", "business_item", "종목")),
    openDate: normalizeBizDate(rawField(r, "openDate", "open_date", "opened_at", "open_date_ymd", "개업일")),
    email: str(rawField(r, "email", "tax_email", "세금계산서이메일")),
    unsure,
  };
}

/** 신규 매장 등록에 꼭 필요한 값인지. 부족한 칸을 사람이 읽을 문장으로 돌려준다. */
export function bizCertProblems(f: Partial<BizCertFields>): string[] {
  const out: string[] = [];
  if (!str(f.name)) out.push("상호명을 입력해 주세요.");
  if (!str(f.bizNo)) out.push("사업자등록번호를 입력해 주세요.");
  else if (!isValidBizNo(f.bizNo)) out.push("사업자등록번호 10자리를 확인해 주세요.");
  if (str(f.openDate) && normalizeBizDate(f.openDate) !== str(f.openDate)) out.push("개업일은 연도·월·일을 확인해 주세요.");
  return out;
}

export interface ExpensePreset {
  key: "korean" | "meat" | "cafe" | "pub" | "delivery" | "default";
  label: string;
  categories: string[];
}

const PRESETS: Record<ExpensePreset["key"], ExpensePreset> = {
  korean: {
    key: "korean", label: "한식·국밥·분식",
    categories: ["식자재", "주류", "인건비", "임대료", "공과금", "배달수수료", "마케팅", "소모품"],
  },
  meat: {
    key: "meat", label: "육류·구이·치킨",
    categories: ["식자재(육류)", "주류", "인건비", "임대료", "공과금", "배달수수료", "마케팅", "소모품"],
  },
  cafe: {
    key: "cafe", label: "카페·베이커리",
    categories: ["식자재(원두·재료)", "포장·소모품", "인건비", "임대료", "공과금", "배달수수료", "마케팅", "기타"],
  },
  pub: {
    key: "pub", label: "주점·호프·바",
    categories: ["주류", "식자재(안주)", "인건비", "임대료", "공과금", "마케팅", "소모품", "기타"],
  },
  delivery: {
    key: "delivery", label: "배달·포장 전문",
    categories: ["식자재", "주류", "포장·소모품", "인건비", "임대료", "공과금", "배달수수료", "마케팅"],
  },
  default: {
    key: "default", label: "일반 음식점",
    categories: ["식자재", "주류", "소모품", "인건비", "임대료", "공과금", "배달수수료", "마케팅", "기타"],
  },
};

/** 업태·종목 글자로 기본 지출 카테고리를 고른다. 더 구체적인 업종(카페·주점·육류)을 한식보다 먼저 본다. */
export function expensePresetOf(bizType: unknown, bizItem: unknown): ExpensePreset {
  const text = `${str(bizType)} ${str(bizItem)}`.toLowerCase();
  if (!text.trim()) return { ...PRESETS.default, categories: [...PRESETS.default.categories] };
  let key: ExpensePreset["key"] = "default";
  if (/(카페|커피|coffee|cafe|제과|베이커|빵|디저트|음료|주스|tea|티숍)/.test(text)) key = "cafe";
  else if (/(주점|호프|술집|바\b|pub|bar\b|포차|이자카야|와인바|칵테일)/.test(text)) key = "pub";
  else if (/(육류|고기|정육|구이|숯불|돼지|한우|소고기|닭|치킨|삼겹|갈비|곱창)/.test(text)) key = "meat";
  else if (/(배달|포장|테이크아웃|밀키트|도시락)/.test(text)) key = "delivery";
  else if (/(한식|국밥|백반|분식|찌개|탕|면|김치|한정식|식당|음식점)/.test(text)) key = "korean";
  const p = PRESETS[key];
  return { ...p, categories: [...p.categories] };
}

/** 저장된 설정에서 사업자 정보를 화면 입력 칸으로 꺼낸다. */
export function fieldsFromSettings(s: Partial<StoreSettings>): BizCertFields {
  return {
    name: s.storeName ?? "", bizNo: s.bizNo ?? "", ceo: s.ceo ?? "", address: s.address ?? "",
    bizType: s.bizType ?? "", bizItem: s.bizItem ?? "", openDate: s.openDate ?? "",
  };
}

/** 저장할 설정 조각으로 바꾼다. */
export function settingsPatchFromFields(f: BizCertFields) {
  return {
    storeName: str(f.name), bizNo: formatBizNo(f.bizNo), ceo: str(f.ceo), address: str(f.address),
    bizType: str(f.bizType), bizItem: str(f.bizItem), openDate: normalizeBizDate(f.openDate),
  };
}

// ── 국세청 사업자 상태 검증 (키 미설정 시 미연동 · 수동 확인) ─────────────────
export type BizVerifyStatus = "valid" | "invalid" | "unconfigured" | "error";
export interface BizStatusResult {
  status: BizVerifyStatus;
  supported: boolean; // 국세청 API가 실제로 연결돼 확인했는지
  message: string;
  checkedAt?: string;
}
export type BizStatusVerifier = (bizNo: string) => Promise<BizStatusResult>;

/** 국세청 진위 확인용 공공데이터포털(data.go.kr) 키가 환경변수에 있는지. 없으면 항상 미연동·수동 확인으로 표시한다. */
export const NTS_VERIFY_KEY_ENV = "NTS_BUSINESS_VERIFY_KEY";
export function ntsVerifyConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return !!String(env[NTS_VERIFY_KEY_ENV] ?? "").trim();
}

/** 화면 배지 문구. 확인된 척하지 않고, 자동 확인이 꺼져 있으면 「미연동 · 수동 확인」으로 표시한다. */
export function bizVerifyBadge(r: BizStatusResult | null | undefined): string {
  if (!r) return "확인 전";
  if (r.status === "valid") return r.supported ? "확인됨" : "미연동 · 수동 확인";
  if (r.status === "invalid") return "확인 필요";
  if (r.status === "error") return "미연동 · 수동 확인";
  return "미연동 · 수동 확인";
}

export interface VerifyBizStatusOptions {
  /** 국세청 자동 확인 키가 설정돼 있는지(서버에서 ntsVerifyConfigured() 로 넘긴다). 기본 false = 미연동. */
  configured?: boolean;
  fetchImpl?: typeof fetch;
  nowIso?: string;
}

/**
 * 국세청 진위/상태 검증 창구. 공공데이터포털(data.go.kr) API 키(NTS_BUSINESS_VERIFY_KEY)가 없으면
 * "확인됨"을 흉내 내지 않고 「미연동 · 수동 확인」 상태를 그대로 돌려준다.
 * 키가 있어도 자동 조회는 아직 켜지 않았으므로 확인된 척하지 않는다(error + 수동 확인 안내).
 */
export const verifyBizStatus: (bizNo: string, opts?: VerifyBizStatusOptions) => Promise<BizStatusResult> = async (bizNo, opts = {}) => {
  if (!isValidBizNo(bizNo)) {
    return { status: "invalid", supported: false, message: "사업자등록번호 10자리를 확인해 주세요." };
  }
  if (!opts.configured) {
    return {
      status: "unconfigured",
      supported: false,
      ...(opts.nowIso ? { checkedAt: opts.nowIso } : {}),
      message: "국세청 사업자 상태 검증은 아직 연결되지 않았습니다(미연동). 사업자등록증의 사업자등록번호·상호를 수동 확인해 주세요.",
    };
  }
  return {
    status: "error",
    supported: false,
    ...(opts.nowIso ? { checkedAt: opts.nowIso } : {}),
    message: "국세청 자동 진위 확인은 준비 중입니다. 사업자등록증의 사업자등록번호·상호를 수동 확인해 주세요.",
  };
};

/** 체험 화면에서만 쓰는 예시 사업자등록증 값. 실제 인식 결과가 아니다. */
export const DEMO_BIZ_CERT: BizCertFields = {
  name: "대운목장 신사점",
  bizNo: "715-87-03094",
  ceo: "최운호",
  address: "서울특별시 강남구 논현로152길 7",
  bizType: "음식점업",
  bizItem: "한식·육류",
  openDate: "2026-03-02",
};
