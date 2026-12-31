// 테이블허브(외식 통합 운영 앱) 도메인 타입.
// 모든 기록은 th_records 한 테이블에 kind + data(jsonb)로 저장한다.

export type StoreId = "black" | "daewoon" | "saebyeok" | "matignon";

export type AccountType = "store_owner" | "franchise_hq";

export interface StoreDef {
  id: StoreId;
  name: string;
  en: string;
  concept: string;
  mark: string;
  custom?: boolean;
}

export type Channel = "홀" | "포장" | "배민" | "쿠팡이츠" | "요기요" | "땡겨요" | "기타";
export const CHANNELS: Channel[] = ["홀", "포장", "배민", "쿠팡이츠", "요기요", "땡겨요", "기타"];
export const DELIVERY_CHANNELS: Channel[] = ["배민", "쿠팡이츠", "요기요", "땡겨요"];

export type Kind =
  | "tx" | "batch" | "template" | "fixed" | "vendor"
  | "ingredient" | "recipe" | "menusale" | "stockcount"
  | "reservation" | "table"
  | "staff" | "shift" | "attendance" | "qrcard"
  | "checkTemplate" | "checkItem"
  | "content" | "review" | "mktChannel" | "settings" | "cashcount" | "posmonth" | "poshourly"
  | "compliance" | "menucost" | "dlvsettle" | "invite"
  | "alimtalk";

export interface Base {
  id: string;
  kind: Kind;
  storeId: StoreId;
  batchId?: string | null;
  dedupKey?: string | null;
  createdAt?: string;
  createdBy?: string | null;
  posSource?: string; // POS 자동 동기화 출처(예: firstpos)
}

// 거래(매출·매입·지출)
export interface Tx extends Base {
  kind: "tx";
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm
  type: "매출" | "매입" | "지출";
  channel?: Channel;
  pay?: string; // 카드·현금·계좌·배달앱정산
  category: string; // 매장 매출 / 식자재 / 주류 / 소모품 / 인건비 ...
  amount: number; // 원(부가세 포함)
  fee?: number; // 배달앱 수수료 합계
  feeEstimated?: boolean;
  settle?: number; // 정산예정액
  settleDate?: string;
  orderNo?: string;
  vendor?: string;
  memo?: string;
  items?: TxItem[];
  photo?: string; // 증빙 이미지 경로
  discount?: number; // 영수증에 적힌 할인 금액(매출에서 이미 뺀 금액). 참고용 표시
  // POS 일별 자동 동기화(mode: daily)가 함께 남기는 값
  grossSales?: number; // 총매출(할인 전)
  receipts?: number; // 영수건수
  payBreakdown?: { card: number; cash: number; other: number }; // 결제수단별 금액
  channelBreakdown?: { hall: number; takeout: number; delivery: number }; // 채널별 금액
}
export interface TxItem { name: string; qty: number; unit?: string; unitPrice: number; amount: number; ingredientId?: string }

export interface Batch extends Base {
  kind: "batch";
  source: string; // 원본 종류
  fileName: string;
  target: Kind;
  count: number;
  skipped: number;
  total: number; // 금액 합계
  undone?: boolean;
}

export type FieldKey =
  | "date" | "time" | "amount" | "deposit" | "pay" | "channel" | "orderNo" | "fee" | "settle" | "settleDate"
  | "menu" | "qty" | "memo" | "vendor" | "category"
  | "name" | "phone" | "party" | "request" | "rating" | "body"
  | "item" | "unit" | "unitPrice";

export interface Template extends Base {
  kind: "template";
  name: string;
  target: "tx-sales" | "tx-expense" | "tx-purchase" | "menusale" | "reservation" | "review";
  signature: string; // 머리글 서명
  mapping: Partial<Record<FieldKey, string>>; // 필드 → 머리글 이름
  defaultChannel?: Channel;
}

export interface FixedCost extends Base { kind: "fixed"; name: string; monthly: number; category: string }
export interface Vendor extends Base { kind: "vendor"; name: string; bizNo?: string; contact?: string; phone?: string; terms?: string }

export interface Ingredient extends Base {
  kind: "ingredient";
  name: string;
  category: string;
  unit: string;
  stock: number;
  safety: number;
  unitPrice: number; // 최근 단가(단위당)
  prevPrice?: number;
  vendor?: string;
  expiry?: string;
}
export interface RecipeLine { ingredientId: string; qty: number }
export interface Recipe extends Base { kind: "recipe"; menu: string; price: number; lines: RecipeLine[] }
export interface MenuSale extends Base { kind: "menusale"; date: string; menu: string; qty: number; amount: number }
export interface StockCount extends Base { kind: "stockcount"; date: string; ingredientId: string; counted: number; theoretical: number }

export type ResvStatus = "확정" | "방문 완료" | "취소" | "노쇼";
export interface Reservation extends Base {
  kind: "reservation";
  date: string;
  time: string;
  name: string;
  phone?: string;
  party: number;
  channel: string;
  request?: string;
  status: ResvStatus;
  tableId?: string;
  resvNo?: string;
  note?: string; // 고객 메모(알레르기 등)
  notified?: boolean; // 접수 문자 발송 여부
}
export interface TableDef extends Base { kind: "table"; name: string; seats: number }

// 직원별 세금·보험 유형. 기존 직원(값 없음)은 4대보험으로 본다.
export type TaxType = "four_ins" | "withholding_33" | "none";

// 고용형태 — 근로계약서에 적는 근로자 구분.
export type EmploymentType = "정규직" | "단시간" | "알바" | "대표";
export const EMPLOYMENT_TYPES: readonly EmploymentType[] = ["정규직", "단시간", "알바", "대표"];
export const WORK_DAY_LABELS: readonly string[] = ["월", "화", "수", "목", "금", "토", "일"];

/** 급여명세서 교부 기록(귀속월별). 4대보험 직원은 근로소득세·지방소득세를 간이세액표에서 확인해 적어 둘 수 있다. */
export interface PayslipIssue { issuedAt?: string; issuedBy?: string; incomeTax?: number; localTax?: number }

export interface Staff extends Base {
  kind: "staff";
  name: string;
  role: string;
  phone?: string;
  wageType: "월급" | "시급";
  wage: number;
  taxType?: TaxType;
  hireDate?: string;
  healthCertExpiry?: string;
  contractEnd?: string;
  active: boolean;
  // 근로계약서·급여명세서에 쓰는 조건(선택 — 값이 없으면 기본값으로 채운다). 기존 직원 기록은 그대로 읽힌다.
  employmentType?: EmploymentType;
  workDays?: string[]; // ["월","화",...] — 근무 요일
  workStart?: string; // HH:mm — 근무 시작
  workEnd?: string; // HH:mm — 근무 종료
  breakMin?: number; // 1일 휴게시간(분)
  payDay?: number; // 매월 급여 지급일(1~31, 기본 10일)
  mealAllowance?: number; // 월 비과세 식대(원)
  bankAccount?: string; // 급여 입금 계좌
  memo?: string; // 세무 전달 메모
  contractIssuedAt?: string; // 근로계약서 교부 완료 일시(ISO)
  contractIssuedBy?: string; // 교부 확인자
  contractSignedAt?: string; // 근로자 서명 일시(ISO)
  contractSignature?: string; // 근로자 서명 이미지(data URL)
  payslips?: Record<string, PayslipIssue>; // "YYYY-MM" → 급여명세서 교부 기록
}
export interface Shift extends Base { kind: "shift"; staffId: string; date: string; start: string; end: string; breakMin?: number }
// GPS로 위치를 확인하지 못했을 때 직원이 고른 사유(부분 검증 사유). 좌표 원본은 저장하지 않는다.
export type GpsIssue = "denied" | "unavailable" | "timeout" | "unsupported" | "outside";
export interface Attendance extends Base {
  kind: "attendance";
  staffId: string;
  staffName: string;
  memberId?: string;
  date: string;
  inAt?: string; // ISO
  outAt?: string;
  verify: "검증됨" | "부분 검증" | "수동";
  gpsOk?: boolean;
  qrOk?: boolean;
  distanceM?: number;
  editedBy?: string;
  qrKind?: "rolling" | "card" | "none"; // 출근 때 쓴 QR 종류: 30초 롤링 QR / 매장 고정 카드 QR / 없음
  gpsIssue?: GpsIssue; // GPS 미확인 사유(직원 선택)
  gpsNote?: string; // 사유 메모(직원 입력, 최대 120자)
}
// 매장별 고정 출퇴근 QR 카드 토큰(서버 전용, 화면으로 내보내지 않고 발급한 매니저 이상에게만 돌려준다).
export interface QrCard extends Base { kind: "qrcard"; nonce: string; issuedAt: string; issuedBy?: string; version: number }

export interface CheckTemplate extends Base { kind: "checkTemplate"; title: string; days: number[]; photoRequired: boolean; priority: boolean; phase: "오픈" | "마감" | "주간" | "월간" }
export interface CheckItem extends Base { kind: "checkItem"; date: string; title: string; done: boolean; doneBy?: string; photo?: string; photoRequired?: boolean; priority?: boolean; templateId?: string }

export interface Content extends Base { kind: "content"; channel: string; title: string; body: string; planDate: string; status: "초안" | "발행 계획" | "발행 완료" }
export interface Review extends Base { kind: "review"; date: string; channel: string; rating: number; body: string; reply?: string; author?: string }

// ── 마케팅 채널 체크리스트(2026-12-29 대표 지시) ──────────────────────────────
/** 채널 구분 — 국내 / 글로벌 / SNS·콘텐츠 / 결제·매장오프라인 / 상시 운영·품질 루틴. */
export type MarketingCategory = "국내" | "글로벌" | "SNS·콘텐츠" | "결제·매장오프라인" | "상시 운영·품질 루틴";
/** 등록 상태. 완료율은 「등록완료」만 완료로 센다. */
export type MarketingStatus = "등록완료" | "검토중" | "미등록" | "보류";
/** 매장별 마케팅 채널 등록 현황 1건. th_records(kind="mktChannel")에 저장한다. */
export interface MarketingChannel extends Base {
  kind: "mktChannel";
  name: string; // 채널명
  category: MarketingCategory; // 구분(국내·글로벌·SNS·콘텐츠·결제·매장오프라인·상시 운영·품질 루틴)
  region?: string; // 권역·주기(네이버·영문권·중화권·방한 외국인·주 1회·일일 KPI 등)
  status: MarketingStatus; // 등록 상태
  url?: string; // 등록·관리 URL
  memo?: string; // 메모·비고
  owner?: string; // 담당자
  lastChecked?: string; // 최종 점검일 YYYY-MM-DD
  sort?: number; // 표시 순서
  seedKey?: string; // 기본 시드 채널 구분 키(중복 시드 방지)
}

export interface StoreSettings extends Base {
  kind: "settings";
  dailyTarget: number; // 홀·배달 목표를 나눠 적으면 그 합
  monthlyTarget?: number; // 월 매출 목표(원). 있으면 월 목표는 이 값, 일 목표는 월 목표 ÷ 그 달 일수
  targetHall?: number; // 일 목표 — 홀·포장
  targetDelivery?: number; // 일 목표 — 배달
  feeRates: Partial<Record<Channel, number>>; // %
  lat?: number;
  lng?: number;
  placeName?: string; // 지도에서 고른 장소 이름
  address?: string;
  radiusM: number;
  qrRequired: boolean;
  minWage: number;
  fivePlus: boolean; // 상시 5인 이상
  costCap: number; // 원가율 상한 %
  dropAlert: number; // 매출 하락 경고 %
  reportPhones?: string; // 아침 리포트 수신 번호(쉼표)
  reportWebhook?: boolean;
  remindSms?: boolean; // 예약 전날 확인 문자
  remindTemplate?: string;
  resvSms?: boolean; // 예약 등록 즉시 접수 문자(고객·대표). 기본 켜짐
  resvTemplate?: string;
  ownerPhones?: string; // 예약 접수 알림을 받을 대표 번호(쉼표)
  // 사업자등록증으로 새 매장을 등록할 때 함께 저장하는 사업자·온보딩 정보
  storeName?: string; // 매장 표시 이름(새 매장은 상호명에서 만든다)
  bizNo?: string; // 사업자등록번호(000-00-00000)
  ceo?: string; // 대표자명
  bizType?: string; // 업태
  bizItem?: string; // 종목
  openDate?: string; // 개업일 YYYY-MM-DD
  categoryPreset?: string; // 업종별 기본 지출 카테고리 키
  categoryPresetLabel?: string; // 업종별 기본 지출 카테고리 이름
  expenseCategories?: string[]; // 장부 지출 분류에 먼저 보여 줄 업종별 카테고리
  customStore?: boolean; // 사업자등록증으로 만든 새 매장
  onboardedAt?: string; // 사업자등록증 확인을 마친 시각(ISO)
  accountType?: AccountType; // 가입 유형: 매장 점주용 · 프랜차이즈 본사용
  brandName?: string; // 프랜차이즈 본사 계정의 브랜드명
  parentStoreId?: StoreId; // 프랜차이즈 지점 초대를 수락해 만든 매장의 본사 매장 id
  branchInviteId?: string; // 지점 매장을 만든 초대 기록 id(감사·추적용)
}

/** 일 마감 때 센 금고 현금. expected = 준비금 + 그날 현금 매출, diff = counted − expected. */
export interface CashCount extends Base { kind: "cashcount"; date: string; float: number; cashSales: number; counted: number; expected: number; diff: number; memo?: string }

/** POS 월별 종합 매출(FirstPOS '월별종합' 엑셀 원본). 일별 장부(tx)와 따로 보관하며 매출 합계에는 더하지 않는다. */
export interface PosMonth extends Base {
  kind: "posmonth";
  month: string; // YYYY-MM
  source: "firstpos";
  businessDays: number; // 영업 일수
  gross: number; // 총매출
  discount: number; // 총할인
  net: number; // 실매출
  count: number; // 영수건수
  avgTicket: number; // 객단가(원)
  supply: number; // 공급가액(가액)
  vat: number; // 부가세
  payment: { total: number; cash: number; cashReceipt: number; card: number; other: number };
  channel: { hall: number; takeout: number; delivery: number };
}

/** POS 시간대별 매출(FirstPOS '시간대별 매출' · 000183 당일매출상세현황). 날짜·시간(0~23시)마다 한 줄. 일별 매출(tx)·월별 종합(posmonth)과 섞지 않는다. */
export interface PosHourly extends Base {
  kind: "poshourly";
  date: string; // YYYY-MM-DD
  hour: number; // 0~23
  net: number; // 그 시간대 실매출(원)
  count: number; // 영수건수
  gross?: number; // 총매출(할인 전)
  discount?: number; // 할인
  card?: number; // 카드
  cash?: number; // 현금
  other?: number; // 기타 결제
  source?: "firstpos";
}

// ── 보건증·영업신고증·위생교육 수료증(만료 관리) ─────────────────────
export type ComplianceDocType = "보건증" | "영업신고증" | "위생교육";
/** 서류 1건. 보건증은 staffId 로 직원과 연결하고, 영업신고증·위생교육은 매장 단위(staffId 없음)다. */
export interface ComplianceRecord extends Base {
  kind: "compliance";
  docType: ComplianceDocType;
  staffId?: string; // 보건증 대상 직원 id
  staffName?: string; // 직원 이름 스냅샷(직원이 지워져도 표시용)
  issuedDate?: string; // 발급일 YYYY-MM-DD
  expiryDate?: string; // 만료일 YYYY-MM-DD. 영업신고증은 유효기간이 없어 비울 수 있다
  photoId?: string; // 증빙 사진·PDF(th_records kind=photo id)
  memo?: string;
  source?: "manual" | "ocr";
}

// ── 메뉴별 원가(레시피) — 메뉴 판매량(menusale)과 메뉴 이름으로 이어 마진을 본다 ──
export interface MenuCostEntry extends Base {
  kind: "menucost";
  menu: string; // 메뉴 이름(menusale.menu 와 같은 이름)
  price: number; // 판매가(원)
  foodCost: number; // 식자재 원가(1인분, 원)
  packagingCost?: number; // 포장재·부자재 원가(1개, 원)
  memo?: string;
}

// ── 배달앱(배민·쿠팡이츠·요기요…) 실정산 — 정산표의 주문매출·차감·실입금을 분리해 남긴다 ──
export type DeliveryPlatform = "배민" | "쿠팡이츠" | "요기요" | "땡겨요" | "기타";
export interface DeliverySettlement extends Base {
  kind: "dlvsettle";
  platform: DeliveryPlatform;
  month: string; // 정산월 YYYY-MM
  date: string; // YYYY-MM-DD (월 1일 또는 정산일) — rec_date 저장용
  settleDate?: string; // 입금(예정)일 YYYY-MM-DD
  orderRevenue: number; // 주문 매출(소비자 결제 기준)
  storeDiscount?: number; // 사장님 부담 할인·쿠폰
  commission: number; // 중개·이용 수수료
  deliveryFee: number; // 배달비(사장님 부담 배달팁)
  adPromo: number; // 광고·프로모션
  paymentFee: number; // 카드·결제 수수료
  otherDeduction?: number; // 기타 차감
  actualDeposit: number | null; // 실입금액(통장에 꽂힌 돈). null = 입금 확인 전
  memo?: string;
  source?: "manual" | "paste" | "sample";
  sample?: boolean; // 예시(샘플) 데이터 — 실제 정산표 아님
}

// ── 아침 카톡 알림톡 브리핑 설정(매장별 1건, id = alimtalk-<매장>) ─────────────
/** 알림톡을 받을 사람. label 은 표시용(대표·매니저 등), phone 은 숫자만 남긴 번호. */
export interface AlimtalkContact { label: string; phone: string }
/** 브리핑에 넣을 항목 토글. */
export interface AlimtalkItems { salesNet: boolean; compliance: boolean; weeklyHoliday: boolean; missingClose: boolean }
/** 매장별 아침 알림톡 브리핑 설정. 매니저 이상만 보고 바꾼다(hiddenKindsFor·needKind). */
export interface AlimtalkSettings extends Base {
  kind: "alimtalk";
  enabled: boolean; // 아침 브리핑 수신 ON/OFF
  phones: AlimtalkContact[]; // 수신 번호(대표 본인·매니저). 기본 미입력
  time: "08:00" | "09:00" | "10:00"; // 발송 시각(KST)
  items: AlimtalkItems; // 포함 항목
  templateCode?: string; // 카카오 알림톡 승인 템플릿 코드(심사 후 발급). 비우면 환경변수 ALIMTALK_TEMPLATE_ID
}

export type AnyRecord =
  | Tx | Batch | Template | FixedCost | Vendor | Ingredient | Recipe | MenuSale | StockCount
  | CashCount | PosMonth | PosHourly | Reservation | TableDef | Staff | Shift | Attendance | QrCard | CheckTemplate | CheckItem | Content | Review | MarketingChannel | StoreSettings
  | ComplianceRecord | MenuCostEntry | DeliverySettlement | AlimtalkSettings;

export type Mode = "demo" | "live";
// master = 플랫폼 대표 계정(가입 승인 포함 전체). owner = 매장 대표 권한, manager = 매니저, staff = 직원.
export type Role = "master" | "owner" | "manager" | "staff" | "guest";
export type MemberRole = "owner" | "manager" | "staff";
export const ROLE_LABEL: Record<Role, string> = { master: "마스터", owner: "대표", manager: "매니저", staff: "직원", guest: "게스트" };
export type MemberStatus = "pending" | "approved" | "rejected";
/** 가입 계정(화면용). 비밀번호 정보는 서버 밖으로 나가지 않는다. */
export interface Member { id: string; email: string; name: string; phone?: string; stores: StoreId[]; reqRole: MemberRole; role: MemberRole; status: MemberStatus; createdAt?: string; decidedAt?: string; google?: boolean; /** 매니저에게만 따로 켜 주는 장부 권한 */ ledger?: boolean }
/** 매니저가 대표에게 따로 받은 장부 권한(가입 승인·권한 화면의 「장부·지출입력 권한」)인지. manager 에게만 적용한다. */
export function hasLedgerGrant(role: Role | string | null | undefined, ledgerGrant?: boolean | null): boolean {
  return role === "manager" && !!ledgerGrant;
}
export interface Can { staff: boolean; settings: boolean; members: boolean; ledger: boolean }
/**
 * 역할별 권한. ledger(장부 열람·작성·수정, 지출 입력)는 대표(master·owner) 또는
 * 대표가 「장부 권한」을 따로 켜 준 매니저(ledgerGrant)만 true 다(2026-12-31 대표 지시).
 * 장부 권한을 받아도 설정·가입 승인·매장 관리(settings·members)는 열리지 않고, 보이는 범위는 그 계정에 배정된 매장으로 한정된다.
 * 장부 기록 삭제(되돌리기 포함)는 ledgerGrant 로 열리지 않는다(canDeleteRecord 는 역할만 본다).
 */
export function canOf(role: Role, ledgerGrant?: boolean): Can {
  const leader = role === "master" || role === "owner";
  // ledger(장부 열람·수정)는 대표(master·owner) 또는 장부 권한을 받은 매니저만.
  return { staff: role === "master" || role === "owner" || role === "manager", settings: leader, members: role === "master", ledger: leader || hasLedgerGrant(role, ledgerGrant) };
}

/**
 * 장부(회계) 기록 종류 — 대표(master·owner) 또는 장부 권한을 받은 매니저만 조회·수정·열람한다
 * (2026-12-29 대표 지시 "테이블허브 장부는 대표 권한만 볼 수 있게", 2026-12-31 장부 권한을 받은 매니저 허용).
 * 거래(tx: 매출·매입·지출) · 고정비 · 장부 가져오기 이력/양식 · 거래처 · 현금 시재 · POS 매출 집계(posmonth·poshourly).
 */
export const LEDGER_KINDS: readonly Kind[] = ["tx", "fixed", "batch", "template", "vendor", "cashcount", "posmonth", "poshourly"];

/**
 * 서버가 화면으로 내려 주지 않는 기록 종류. 직원·게스트에게는 직원 명부(kind="staff")를 아예 보내지 않는다.
 * 근로계약서 조건·서명·급여명세서 교부 기록·급여 정보가 모두 직원 명부에 들어 있어, 목록·타인 급여 열람이 원천 차단된다.
 * 장부 기록(LEDGER_KINDS)은 대표가 아니면(매니저·직원·게스트) 한 줄도 내려가지 않는다 — 장부 권한을 받은 매니저(ledgerGrant)에게는 내려간다.
 */
export function hiddenKindsFor(role: Role, ledgerGrant?: boolean): Kind[] {
  const can = canOf(role, ledgerGrant);
  // 위생 서류(compliance)·메뉴 원가/마진(menucost)·배달 실정산(dlvsettle)·알림톡 설정(alimtalk)도 매니저 이상만 본다.
  const hidden: Kind[] = can.staff ? [] : ["staff", "compliance", "menucost", "dlvsettle", "alimtalk"];
  if (!can.ledger) hidden.push(...LEDGER_KINDS);
  return hidden;
}

/** 알림함 한 줄. 직원 입력·가입 신청 등을 매니저 이상이 확인한다(서버에서만 만든다). */
/** 알림에 딸린 문자 발송 결과. sent는 발송 서비스가 접수했다는 뜻이고 휴대폰 수신 완료를 뜻하지 않는다. */
export interface NoticeSms { status: "sent" | "failed" | "off"; to?: string; error?: string; resvId?: string; resentAt?: string }
export interface Notice { id: string; storeId: StoreId; title: string; body: string; by: string; link?: string | null; read: boolean; at: string; sms?: NoticeSms }
