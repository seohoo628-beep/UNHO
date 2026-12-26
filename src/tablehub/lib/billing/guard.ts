// 결제 "테스트 모드 전용" 안전 가드(순수 함수).
// 2026-12-26 대표님 추천안 확정: 결제 기반은 포트원 V2 + 토스페이먼츠(신모듈) 채널.
//   · 포트원 V2(기본): PORTONE_STORE_ID · PORTONE_CHANNEL_KEY (+ 서버 결제 호출용 PORTONE_API_SECRET)
//   · 토스페이먼츠 직접(테스트 연동 대체 경로): TOSS_CLIENT_KEY · TOSS_SECRET_KEY (test_ 키만)
// 이번 PR(파운데이션)은 테스트 채널/테스트 키로만 동작하고 라이브 결제는 코드 차원에서 막는다.
// 라이브 전환은 별도 PR 에서 이 가드를 풀고 진행한다(환경변수 하나로 열리지 않게).

export type BillingGuardMode = "test" | "portone-test" | "unconfigured" | "blocked-live" | "blocked-unknown";
export type BillingProvider = "portone" | "toss";

export interface BillingGuardResult {
  mode: BillingGuardMode;
  /** 설정된 결제 어댑터. 미설정이면 null */
  provider: BillingProvider | null;
  /** 테스트 채널/테스트 키로 실제 API 호출이 가능한 상태인가 */
  testMode: boolean;
  /** 서버 결제 API(빌링키 조회·삭제·결제·조회)를 호출해도 되는가 */
  canCallProvider: boolean;
  /** 브라우저 결제창(빌링키 등록)을 열어도 되는가 */
  canIssueBillingKey: boolean;
  /** 토스 직접 연동일 때 브라우저 SDK 에 넣을 클라이언트 키(테스트 키일 때만, 그 외 null) */
  clientKey: string | null;
  /** 포트원 V2 브라우저 SDK 에 넣을 공개 값(storeId·channelKey). 포트원일 때만 */
  portone: { storeId: string; channelKey: string } | null;
  reason: string | null;
  message: string;
}

/** 테스트 모드 전용 가드: 라이브 키는 언제나 차단한다. */
export type KeyKind = "missing" | "test" | "live" | "unknown";

export function classifySecretKey(key: string | null | undefined): KeyKind {
  const k = (key ?? "").trim();
  if (!k) return "missing";
  if (/^test_(sk|gsk)_/.test(k)) return "test";
  if (/^live_(sk|gsk)_/.test(k)) return "live";
  return "unknown";
}

export function classifyClientKey(key: string | null | undefined): KeyKind {
  const k = (key ?? "").trim();
  if (!k) return "missing";
  if (/^test_(ck|gck)_/.test(k)) return "test";
  if (/^live_(ck|gck)_/.test(k)) return "live";
  return "unknown";
}

export interface BillingEnv {
  /** 포트원 V2 상점 아이디(store-…) */
  PORTONE_STORE_ID?: string | null;
  /** 포트원 V2 채널 키(토스페이먼츠 신모듈 채널) */
  PORTONE_CHANNEL_KEY?: string | null;
  /** 포트원 V2 API Secret. 빌링키 조회·삭제·결제(서버 호출)에 필요. 없으면 카드 등록창까지만 */
  PORTONE_API_SECRET?: string | null;
  /**
   * 포트원 V2 는 키 문자열(test_/live_)로 테스트·라이브를 구분할 수 없어(콘솔의 테스트 채널/실연동 채널 설정으로 결정),
   * 테스트 채널임을 명시적으로 확인한 경우에만("1") 호출을 허용한다.
   */
  PORTONE_TEST_MODE?: string | null;
  /** 토스페이먼츠 직접 연동(테스트) 클라이언트 키 */
  TOSS_CLIENT_KEY?: string | null;
  /** 토스페이먼츠 직접 연동(테스트) 시크릿 키 */
  TOSS_SECRET_KEY?: string | null;
  /** 서버에서 빌링키를 암호화해 저장할 때 쓰는 키(32바이트 base64). 없으면 빌링키 저장 불가 */
  TABLEHUB_BILLING_ENC_KEY?: string | null;
}

function nonEmpty(v: string | null | undefined): string | null {
  const s = (v ?? "").trim();
  return s ? s : null;
}

export function evaluateBillingGuard(env: BillingEnv): BillingGuardResult {
  // ── 1) 포트원 V2 + 토스페이먼츠(신모듈) 채널 (기본) ────────────────────────
  const storeId = nonEmpty(env.PORTONE_STORE_ID);
  const channelKey = nonEmpty(env.PORTONE_CHANNEL_KEY);
  if (storeId && channelKey) {
    const portone = { storeId, channelKey };
    if (nonEmpty(env.PORTONE_TEST_MODE) !== "1") {
      return {
        mode: "blocked-live", provider: "portone", testMode: false, canCallProvider: false, canIssueBillingKey: false,
        clientKey: null, portone: null, reason: "portone_test_mode_unconfirmed",
        message: "포트원 채널 키가 들어 있지만 테스트 채널임이 확인되지 않아 결제 호출을 막았습니다. 테스트 채널(토스페이먼츠 신모듈)임을 확인한 뒤 PORTONE_TEST_MODE=1 을 설정해 주세요.",
      };
    }
    const hasSecret = !!nonEmpty(env.PORTONE_API_SECRET);
    if (!hasSecret) {
      return {
        mode: "portone-test", provider: "portone", testMode: true, canCallProvider: false, canIssueBillingKey: true,
        clientKey: null, portone, reason: "portone_secret_missing",
        message: "포트원 테스트 채널로 카드 등록창은 열 수 있지만, PORTONE_API_SECRET 이 없어 빌링키 저장·정기결제 호출은 아직 할 수 없습니다.",
      };
    }
    return {
      mode: "portone-test", provider: "portone", testMode: true, canCallProvider: true, canIssueBillingKey: true,
      clientKey: null, portone, reason: null,
      message: "포트원 V2 + 토스페이먼츠(신모듈) 테스트 채널입니다. 실제로 돈이 빠져나가지 않습니다.",
    };
  }

  // ── 2) 토스페이먼츠 직접 빌링키(테스트 연동 대체 경로) ──────────────────────
  const clientKind = classifyClientKey(env.TOSS_CLIENT_KEY);
  const secretKind = classifySecretKey(env.TOSS_SECRET_KEY);

  if (clientKind === "live" || secretKind === "live") {
    return {
      mode: "blocked-live", provider: "toss", testMode: false, canCallProvider: false, canIssueBillingKey: false,
      clientKey: null, portone: null, reason: "live_key_blocked",
      message: "라이브 결제 키가 들어 있지만 이번 버전은 테스트 모드 전용으로 라이브 결제를 막아 두었습니다. 라이브 전환 전에는 test_ 키를 넣어 주세요.",
    };
  }

  if (clientKind === "unknown" || secretKind === "unknown") {
    return {
      mode: "blocked-unknown", provider: "toss", testMode: false, canCallProvider: false, canIssueBillingKey: false,
      clientKey: null, portone: null, reason: "unknown_key_format",
      message: "토스페이먼츠 키 형식을 확인할 수 없어 결제 호출을 막았습니다. 개발자센터의 test_ck_·test_sk_ 테스트 키를 넣어 주세요.",
    };
  }

  if (clientKind === "test" && secretKind === "test") {
    return {
      mode: "test", provider: "toss", testMode: true, canCallProvider: true, canIssueBillingKey: true,
      clientKey: (env.TOSS_CLIENT_KEY ?? "").trim(), portone: null, reason: null,
      message: "토스페이먼츠 테스트 키(TOSS_CLIENT_KEY) 직접 연동 · 테스트 모드입니다. 실제로 돈이 빠져나가지 않습니다.",
    };
  }

  const missing = [clientKind === "missing" ? "TOSS_CLIENT_KEY" : null, secretKind === "missing" ? "TOSS_SECRET_KEY" : null].filter(Boolean).join("·");
  return {
    mode: "unconfigured", provider: null, testMode: false, canCallProvider: false, canIssueBillingKey: false,
    clientKey: null, portone: null, reason: "env_missing",
    message: `결제 설정이 꺼져 있습니다. 포트원 V2(PORTONE_STORE_ID·PORTONE_CHANNEL_KEY·PORTONE_API_SECRET, 테스트 채널 확인 시 PORTONE_TEST_MODE=1) 또는 토스페이먼츠 테스트 키(${missing})를 넣으면 테스트 결제로 동작합니다.`,
  };
}

/** 빌링키 암호화 키(32바이트 base64)가 제대로 들어 있는지. */
export function encKeyConfigured(env: BillingEnv): boolean {
  const raw = (env.TABLEHUB_BILLING_ENC_KEY ?? "").trim();
  if (!raw) return false;
  try {
    return Buffer.from(raw, "base64").length === 32;
  } catch {
    return false;
  }
}

/** 브라우저로 내려도 되는 결제 설정(클라이언트 키·storeId·channelKey 는 공개 값, API Secret 은 절대 내리지 않는다). */
export interface PublicBillingConfig {
  mode: BillingGuardMode;
  provider: BillingProvider | null;
  testMode: boolean;
  /** 서버 결제 호출(빌링키 확인·삭제·정기결제)이 가능한 상태인가 */
  canCallServer: boolean;
  clientKey: string | null;
  portone: { storeId: string; channelKey: string } | null;
  encKeyConfigured: boolean;
  notice: string;
}

export function publicBillingConfig(env: BillingEnv): PublicBillingConfig {
  const g = evaluateBillingGuard(env);
  return {
    mode: g.mode,
    provider: g.provider,
    testMode: g.testMode,
    canCallServer: g.canCallProvider,
    clientKey: g.canIssueBillingKey ? g.clientKey : null,
    portone: g.canIssueBillingKey ? g.portone : null,
    encKeyConfigured: encKeyConfigured(env),
    notice: g.message,
  };
}
