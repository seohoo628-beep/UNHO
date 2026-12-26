// Apple App Store / Google Play 심사 대응: 앱(네이티브 래퍼) 안에서는 결제 유도·가격 문구를 숨긴다.
// 웹(PWA 포함)에서는 그대로 보여 준다. 앱은 로그인·이용만 하고, 구독 결제는 웹에서만 한다.
import { formatKrw, priceLabelOf, type PlanInfo } from "./plans";

export const NATIVE_HEADER = "x-tablehub-native";
/** 앱 래퍼 UA 표시. Capacitor 기본 UA 에 "Capacitor" 가 들어간다. */
export const NATIVE_UA_MARKERS = ["TableHubApp", "TableHubNative", "Capacitor", "TablehubAndroid", "TablehubIOS"] as const;

/**
 * 네이티브 앱 요청인가.
 * 우선순위: 환경 플래그(NEXT_PUBLIC_TABLEHUB_NATIVE=1) · 헤더(x-tablehub-native: 1/ios/android) · User-Agent.
 */
export function isNativeApp(opts: { header?: string | null; userAgent?: string | null; envFlag?: string | null } = {}): boolean {
  const flag = (opts.envFlag ?? "").trim().toLowerCase();
  if (flag === "1" || flag === "true") return true;
  const header = (opts.header ?? "").trim().toLowerCase();
  if (header === "1" || header === "true" || header === "ios" || header === "android") return true;
  const ua = opts.userAgent ?? "";
  return NATIVE_UA_MARKERS.some((m) => ua.includes(m));
}

/** 브라우저(클라이언트)에서 네이티브 래퍼 안인지 판정. 래퍼가 window.__TABLEHUB_NATIVE__=true 를 심는다. */
export function isNativeInBrowser(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { __TABLEHUB_NATIVE__?: boolean };
  if (w.__TABLEHUB_NATIVE__ === true) return true;
  try {
    return isNativeApp({ userAgent: typeof navigator !== "undefined" ? navigator.userAgent : null });
  } catch {
    return false;
  }
}

export interface BillingUiPolicy {
  native: boolean;
  /** 요금·가격 문구 표시 */
  showPricing: boolean;
  /** 요금제 카드(플랜 소개·가격·혜택) 표시 */
  showPlanCards: boolean;
  /** 카드 등록·구독 시작·재등록 같은 결제 유도 버튼 표시 */
  showCheckout: boolean;
  /** 무료 체험 잔여일 표시 */
  showTrialCountdown: boolean;
  /** "구독 상태는 웹 계정에서 관리됩니다" 안내 표시 */
  showManageNotice: boolean;
  /** 구독 해지 버튼(앱에서는 고객센터·웹 안내로 대체) */
  showCancelButton: boolean;
}

export function billingUiPolicy(native: boolean): BillingUiPolicy {
  return native
    ? { native: true, showPricing: false, showPlanCards: false, showCheckout: false, showTrialCountdown: true, showManageNotice: true, showCancelButton: false }
    : { native: false, showPricing: true, showPlanCards: true, showCheckout: true, showTrialCountdown: true, showManageNotice: false, showCancelButton: true };
}

/** 요금 표시 문구. 앱(네이티브)에서는 null → 화면에 가격이 그려지지 않는다. */
export function priceTextFor(plan: PlanInfo, native: boolean): string | null {
  if (native) return null;
  return priceLabelOf(plan);
}

/** 구독 시작 버튼 문구. 앱에서는 null. */
export function checkoutCtaFor(native: boolean): string | null {
  return native ? null : "카드 등록하고 구독 시작";
}

/** 기능 목록에서 금액이 들어간 문구를 앱에서는 뺀다. */
export function featuresFor(plan: PlanInfo, native: boolean): string[] {
  if (!native) return plan.features;
  return plan.features.filter((f) => !/\d[\d,]*원/.test(f));
}

/** "월 19,900원" 같은 가격 안내 문구를 앱에서 지우기 위한 도우미. */
export function priceMentionFor(amountKrw: number, native: boolean): string | null {
  return native ? null : `월 ${formatKrw(amountKrw)}`;
}
