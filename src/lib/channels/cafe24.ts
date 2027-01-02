import { getSetting, setSettings } from "@/lib/settings";
import { kstDate, okJson, type Fetcher, type OrderLine } from "@/lib/channelSales";
import { CHANNEL_KEYS, readKey, readKeys } from "./config";

/**
 * 카페24 Admin API(자사몰) — 결제일 기준 주문 목록을 읽는다.
 * 인증은 OAuth: 대표가 /api/cafe24/start 에서 한 번 승인하면 refresh token 을 app_settings 에 두고,
 * access token(약 2시간)이 끝나면 자동으로 다시 받는다. refresh token 은 쓸 때마다 새 값으로 바뀌므로 매번 저장한다.
 */
export const CAFE24_API_VERSION = "2026-12-01";
export const CAFE24_SCOPE = "mall.read_order";
const MARKET_PLACES = new Set(["shopn", "coupang"]);
const base = (mall: string) => `https://${mall}.cafe24api.com/api/v2`;
const basic = (id: string, secret: string) => "Basic " + Buffer.from(`${id}:${secret}`).toString("base64");

/**
 * 카페24 Admin API GET. X-Cafe24-Api-Version 을 붙여 호출하되, 카페24가 그 버전을 더 이상 받지 않으면
 * (400 "... version you requested is not available") 헤더 없이 한 번 더 부른다 — 헤더가 없으면 개발자센터에
 * 설정된 앱 기본 버전으로 동작한다. 2026-12-28 실측: 2026-06-01 이 거부되고 앱 기본값이 2026-12-01 이었다.
 */
export async function cafe24AdminGet(url: string, token: string, what: string): Promise<any> {
  const baseHeaders = { Authorization: `Bearer ${token}`, "content-type": "application/json" };
  const res = await fetch(url, { headers: { ...baseHeaders, "X-Cafe24-Api-Version": CAFE24_API_VERSION }, cache: "no-store" });
  const text = await res.text();
  if (!res.ok && res.status === 400 && /version.*not available/i.test(text)) {
    const retry = await fetch(url, { headers: baseHeaders, cache: "no-store" });
    return okJson(retry, what);
  }
  if (!res.ok) throw new Error(`${what} 실패 (${res.status}) ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${what}: JSON이 아닌 응답 ${text.slice(0, 120)}`);
  }
}

async function saveTokens(j: Record<string, unknown>) {
  if (!j.access_token || !j.refresh_token) throw new Error("카페24 토큰 응답에 access_token·refresh_token 이 없습니다.");
  // 세 값을 한 번의 upsert 로 저장한다. 나눠 쓰면 그 사이 다른 실행이 '새 access + 옛 refresh' 를 읽어
  // 이미 회전된 refresh_token 으로 갱신하다 invalid_grant 로 실패한다(2027-01-02 06:50 실측).
  await setSettings({
    cafe24_access_token: String(j.access_token),
    cafe24_refresh_token: String(j.refresh_token),
    // 응답의 expires_at 은 시간대 표시가 없는 한국 시각이라 그대로 쓰면 9시간 어긋난다. 발급 시점 + 110분으로 직접 잡는다.
    cafe24_access_expires: new Date(Date.now() + 110 * 60000).toISOString(),
  });
}

/** 어느 키가 비어 있는지 화면 메시지에 그대로 보여 주기 위한 짧은 메모(값은 담지 않는다). */
async function cafe24KeyNote(): Promise<string> {
  const defs = CHANNEL_KEYS.cafe24 as readonly { env: string; key: string; label: string }[];
  const have = await Promise.all(defs.map(async (d) => !!(await readKey(d))));
  return defs.map((d, i) => `${d.label} ${have[i] ? "있음" : "없음"}`).join(" · ");
}

/** 승인 코드 → 토큰 저장. /api/cafe24/callback 에서 부른다. */
export async function exchangeCafe24Code(code: string, redirectUri: string): Promise<void> {
  const k = await readKeys("cafe24");
  if (!k) throw new Error(`카페24 키 미설정 (${await cafe24KeyNote()})`);
  const body = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri });
  const j = await okJson(await fetch(`${base(k.cafe24_mall_id)}/oauth/token`, { method: "POST", headers: { Authorization: basic(k.cafe24_client_id, k.cafe24_client_secret), "content-type": "application/x-www-form-urlencoded" }, body, cache: "no-store" }), "카페24 토큰 발급");
  await saveTokens(j);
}

export const CAFE24_REFRESH_WHAT = "카페24 토큰 갱신(2주 넘게 쓰지 않았다면 다시 연결)";

/** 카페24 토큰 갱신이 400 invalid_grant — 이 refresh_token 이 이미 회전됐거나 만료됐다는 응답. */
export function isCafe24InvalidGrant(status: number, body: string): boolean {
  return status === 400 && /invalid_grant/i.test(body);
}

/** 저장된 access token 이 지금 쓸 수 있는지(만료 5분 전까지는 새로 받는다). */
export function cafe24TokenUsable(access: string | null, expires: string | null, now: number): boolean {
  if (!access || !expires) return false;
  const t = Date.parse(expires);
  return Number.isFinite(t) && t - now > 5 * 60000;
}

export type RefreshRetryPlan = "use_stored" | "retry_stored_refresh" | "fail";

/**
 * refresh_token 갱신이 invalid_grant 로 실패했을 때 다음에 할 일.
 * refresh_token 은 쓸 때마다 새 값으로 회전한다 — 방금 쓴 토큰이 이미 다른 실행(크론·수동 동기화·ERP 주문 API)에서
 * 회전돼 저장돼 있으면, 지금 저장된 access token(아직 유효)이나 새 refresh token 으로 한 번 더 시도해 성공한 쪽 토큰을 되찾는다.
 */
export function planRefreshRetry(input: { usedRefresh: string; storedAccess: string | null; storedExpires: string | null; storedRefresh: string | null; now: number }): RefreshRetryPlan {
  const { usedRefresh, storedAccess, storedExpires, storedRefresh, now } = input;
  if (cafe24TokenUsable(storedAccess, storedExpires, now)) return "use_stored";
  if (storedRefresh && storedRefresh !== usedRefresh) return "retry_stored_refresh";
  return "fail";
}

async function readCafe24Tokens(): Promise<{ access: string | null; expires: string | null; refresh: string | null }> {
  const [access, expires, refresh] = await Promise.all([getSetting("cafe24_access_token"), getSetting("cafe24_access_expires"), getSetting("cafe24_refresh_token")]);
  return { access, expires, refresh };
}

type RefreshResult = { ok: true; access: string } | { ok: false; invalidGrant: boolean; message: string };

async function requestTokenRefresh(k: Record<string, string>, refresh: string): Promise<RefreshResult> {
  const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: refresh });
  const res = await fetch(`${base(k.cafe24_mall_id)}/oauth/token`, { method: "POST", headers: { Authorization: basic(k.cafe24_client_id, k.cafe24_client_secret), "content-type": "application/x-www-form-urlencoded" }, body, cache: "no-store" });
  const text = await res.text();
  if (!res.ok) {
    return { ok: false, invalidGrant: isCafe24InvalidGrant(res.status, text), message: `${CAFE24_REFRESH_WHAT} 실패 (${res.status}) ${text.slice(0, 300)}` };
  }
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(text);
  } catch {
    return { ok: false, invalidGrant: false, message: `${CAFE24_REFRESH_WHAT}: JSON이 아닌 응답 ${text.slice(0, 120)}` };
  }
  await saveTokens(j);
  return { ok: true, access: String(j.access_token) };
}

async function refreshAccessToken(k: Record<string, string>, refreshUsed: string): Promise<string> {
  const first = await requestTokenRefresh(k, refreshUsed);
  if (first.ok) return first.access;
  if (!first.invalidGrant) throw new Error(first.message);
  // 동시 갱신 경합이었는지 저장된 토큰을 다시 읽어 본다(방금 성공한 다른 실행이 새 토큰을 저장했다).
  const now = Date.now();
  const stored = await readCafe24Tokens();
  const plan = planRefreshRetry({ usedRefresh: refreshUsed, storedAccess: stored.access, storedExpires: stored.expires, storedRefresh: stored.refresh, now });
  if (plan === "use_stored") return stored.access as string;
  if (plan === "retry_stored_refresh") {
    const second = await requestTokenRefresh(k, stored.refresh as string);
    if (second.ok) return second.access;
    throw new Error(second.message);
  }
  throw new Error(first.message);
}

/** 한 프로세스(서버리스 인스턴스) 안에서 동시에 여러 요청이 들어와도 토큰 갱신은 한 번만 한다. */
let refreshInFlight: Promise<string> | null = null;

async function accessToken(k: Record<string, string>): Promise<string> {
  const cur = await readCafe24Tokens();
  if (cafe24TokenUsable(cur.access, cur.expires, Date.now())) return cur.access as string;
  if (!cur.refresh) throw new Error("카페24 승인이 필요합니다. 채널 매출 연동 화면에서 ‘카페24 연결’을 누르세요.");
  if (!refreshInFlight) {
    refreshInFlight = refreshAccessToken(k, cur.refresh).finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
}

/**
 * 카페24 Admin API 원본 주문 목록 — 운호 ERP 주문 적재 전용(품목·수령인·주문자 embed 포함).
 * 채널 매출 집계(fetch)와 같은 토큰·같은 주문 필터(마켓 연동 주문 제외는 호출부에서)를 쓴다.
 * 수령인·연락처·주소가 들어 있으므로 응답은 인증된 호출자에게만 내려보낸다.
 */
export async function fetchCafe24OrdersRaw(from: string, to: string): Promise<Record<string, any>[]> {
  const k = await readKeys("cafe24");
  if (!k) throw new Error("카페24 키 미설정");
  const tk = await accessToken(k);
  const out: Record<string, any>[] = [];
  for (let offset = 0; offset <= 8000; offset += 100) {
    const qs = new URLSearchParams({ start_date: from, end_date: to, date_type: "pay_date", limit: "100", offset: String(offset), embed: "items,receivers,buyer" });
    const j = await cafe24AdminGet(`${base(k.cafe24_mall_id)}/admin/orders?${qs}`, tk, "카페24 주문 조회");
    const orders = (j.orders ?? []) as Record<string, any>[];
    out.push(...orders);
    if (orders.length < 100) break;
  }
  return out;
}

export const cafe24: Fetcher = {
  configured: async () => !!(await readKeys("cafe24")) && !!(await getSetting("cafe24_refresh_token")),
  async fetch(from, to) {
    const k = await readKeys("cafe24");
    if (!k) throw new Error("카페24 키 미설정");
    const tk = await accessToken(k);
    const lines: OrderLine[] = [];
    for (let offset = 0; offset <= 8000; offset += 100) {
      const qs = new URLSearchParams({ start_date: from, end_date: to, date_type: "pay_date", limit: "100", offset: String(offset), embed: "items" });
      const j = await cafe24AdminGet(`${base(k.cafe24_mall_id)}/admin/orders?${qs}`, tk, "카페24 주문 조회");
      const orders = (j.orders ?? []) as Record<string, any>[];
      for (const o of orders) {
        const when = String(o.payment_date ?? o.order_date ?? "");
        if (!when) continue;
        // 마켓 연동 주문(스마트스토어·쿠팡)이 카페24 주문 목록에도 들어온다. 각 채널에서 따로 읽으므로 여기서는 뺀다.
        if (MARKET_PLACES.has(String(o.order_place_id ?? "").toLowerCase()) || MARKET_PLACES.has(String(o.market_id ?? "").toLowerCase())) continue;
        const items = (o.items ?? []) as Record<string, any>[];
        const first = String(items[0]?.product_name ?? "주문");
        lines.push({
          orderId: String(o.order_id ?? ""), date: kstDate(when), name: items.length > 1 ? `${first} 외 ${items.length - 1}` : first,
          qty: items.reduce((a, it) => a + (Number(it.quantity) || 0), 0) || 1,
          amount: Number(o.actual_order_amount?.payment_amount ?? o.payment_amount) || 0, canceled: o.canceled === "T",
        });
      }
      if (orders.length < 100) break;
    }
    return lines;
  },
};
