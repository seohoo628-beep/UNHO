// 테이블허브(외식 통합 운영 앱) 도메인 타입.
// 모든 기록은 th_records 한 테이블에 kind + data(jsonb)로 저장한다.

export type StoreId = "black" | "daewoon" | "saebyeok" | "matignon";

export interface StoreDef {
  id: StoreId;
  name: string;
  en: string;
  concept: string;
  mark: string;
}

export type Channel = "홀" | "포장" | "배민" | "쿠팡이츠" | "요기요" | "땡겨요" | "기타";
export const CHANNELS: Channel[] = ["홀", "포장", "배민", "쿠팡이츠", "요기요", "땡겨요", "기타"];
export const DELIVERY_CHANNELS: Channel[] = ["배민", "쿠팡이츠", "요기요", "땡겨요"];

export type Kind =
  | "tx" | "batch" | "template" | "fixed" | "vendor"
  | "ingredient" | "recipe" | "menusale" | "stockcount"
  | "reservation" | "table"
  | "staff" | "shift" | "attendance"
  | "checkTemplate" | "checkItem"
  | "content" | "review" | "settings";

export interface Base {
  id: string;
  kind: Kind;
  storeId: StoreId;
  batchId?: string | null;
  dedupKey?: string | null;
  createdAt?: string;
  createdBy?: string | null;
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
  | "date" | "time" | "amount" | "pay" | "channel" | "orderNo" | "fee" | "settle" | "settleDate"
  | "menu" | "qty" | "memo" | "vendor" | "category"
  | "name" | "phone" | "party" | "request" | "rating" | "body";

export interface Template extends Base {
  kind: "template";
  name: string;
  target: "tx-sales" | "tx-expense" | "menusale" | "reservation" | "review";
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
}
export interface TableDef extends Base { kind: "table"; name: string; seats: number }

export interface Staff extends Base {
  kind: "staff";
  name: string;
  role: string;
  phone?: string;
  wageType: "월급" | "시급";
  wage: number;
  hireDate?: string;
  healthCertExpiry?: string;
  contractEnd?: string;
  active: boolean;
}
export interface Shift extends Base { kind: "shift"; staffId: string; date: string; start: string; end: string }
export interface Attendance extends Base {
  kind: "attendance";
  staffId: string;
  staffName: string;
  date: string;
  inAt?: string; // ISO
  outAt?: string;
  verify: "검증됨" | "부분 검증" | "수동";
  gpsOk?: boolean;
  qrOk?: boolean;
  distanceM?: number;
  editedBy?: string;
}

export interface CheckTemplate extends Base { kind: "checkTemplate"; title: string; days: number[]; photoRequired: boolean; priority: boolean; phase: "오픈" | "마감" | "주간" | "월간" }
export interface CheckItem extends Base { kind: "checkItem"; date: string; title: string; done: boolean; doneBy?: string; photo?: string; photoRequired?: boolean; priority?: boolean; templateId?: string }

export interface Content extends Base { kind: "content"; channel: string; title: string; body: string; planDate: string; status: "초안" | "발행 계획" | "발행 완료" }
export interface Review extends Base { kind: "review"; date: string; channel: string; rating: number; body: string; reply?: string; author?: string }

export interface StoreSettings extends Base {
  kind: "settings";
  dailyTarget: number;
  feeRates: Partial<Record<Channel, number>>; // %
  lat?: number;
  lng?: number;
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
}

export type AnyRecord =
  | Tx | Batch | Template | FixedCost | Vendor | Ingredient | Recipe | MenuSale | StockCount
  | Reservation | TableDef | Staff | Shift | Attendance | CheckTemplate | CheckItem | Content | Review | StoreSettings;

export type Mode = "demo" | "live";
export type Role = "master" | "staff" | "guest";
