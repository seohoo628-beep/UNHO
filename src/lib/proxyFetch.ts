/**
 * 고정 IP 프록시 경유 fetch 공용 헬퍼.
 * 솔라피(문자)·네이버 커머스API(스마트스토어)·쿠팡 OPEN API 처럼 호출 IP 를 미리 등록해야 하는 API 가
 * 같은 프록시(고정 IP)를 타도록 한다. 프록시 주소가 비어 있으면 일반 fetch 그대로 쓴다.
 */

/** 솔라피 문자용 프록시 환경변수(앞에 있는 것이 우선). Fixie·QuotaGuard 연동이 자동으로 넣어 주는 변수 이름도 포함한다. */
export const SMS_PROXY_ENV = ["SMS_PROXY_URL", "FIXIE_URL", "QUOTAGUARDSTATIC_URL"] as const;
/** 스마트스토어용: 전용 변수가 있으면 먼저 쓰고, 없으면 문자용 프록시로 폴백한다. */
export const NAVER_COMMERCE_PROXY_ENV = ["NAVER_COMMERCE_PROXY_URL", ...SMS_PROXY_ENV] as const;
/** 쿠팡용: 전용 변수가 있으면 먼저 쓰고, 없으면 스마트스토어 → 문자용 프록시로 폴백한다. */
export const COUPANG_PROXY_ENV = ["COUPANG_PROXY_URL", ...NAVER_COMMERCE_PROXY_ENV] as const;

/** 환경변수 목록에서 처음으로 비어 있지 않은 프록시 주소. 아무것도 없으면 "". */
export function proxyUrlFromEnv(names: readonly string[]): string {
  for (const name of names) {
    const v = (process.env[name] ?? "").trim();
    if (v) return v;
  }
  return "";
}

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const HOST_PORT = /^\[?[A-Za-z0-9.\-]+\]?:\d+$/;

const safeDecode = (s: string) => {
  try { return decodeURIComponent(s); } catch { return s; }
};

/** 문자열을 URL 로 읽을 수 있으면 스킴만 채워 돌려준다. 프록시 주소가 아닌 값이면 null. */
function parseProxyUrl(raw: string): URL | null {
  const s = raw.trim();
  if (!s) return null;
  const candidate = SCHEME.test(s) ? s : /^[^/@\s]+@[^/@\s]+$/.test(s) || HOST_PORT.test(s) ? `http://${s}` : "";
  if (!candidate) return null;
  try {
    const u = new URL(candidate);
    return u.host ? u : null;
  } catch {
    return null;
  }
}

/** 프록시 주소에서 ID·비밀번호·경로를 지우고 프로토콜+호스트(포트)만 남긴다. 로그·오류 메시지용. */
export function maskProxyUrl(raw: string | null | undefined): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  const u = parseProxyUrl(s);
  return u ? `${u.protocol}//${u.host}` : "(프록시 주소)";
}

/** 오류 메시지에 섞여 나온 프록시 주소·자격증명(ID/비밀번호)을 지운다. */
export function sanitizeProxyError(message: string, proxy?: string | null): string {
  let out = String(message ?? "");
  const p = String(proxy ?? "").trim();
  if (!p) return out;
  out = out.split(p).join(maskProxyUrl(p));
  const u = parseProxyUrl(p);
  if (u) {
    const user = [u.username, safeDecode(u.username)].filter((x) => x.length >= 4);
    const pass = [u.password, safeDecode(u.password)].filter((x) => x.length >= 3);
    const pair = [
      `${u.username}:${u.password}`,
      `${safeDecode(u.username)}:${safeDecode(u.password)}`,
    ].filter((x) => x.length >= 4);
    for (const part of [...pair, ...user, ...pass]) out = out.split(part).join("***");
  }
  // 주소에서 자격증명 부분(user:pass@)이 통째로 들어 있으면 지운다.
  return out.replace(/(\/\/)[^/@\s]+@/g, "$1***@");
}

export type ProxyFetchInit = {
  method?: string;
  headers?: HeadersInit;
  body?: string | URLSearchParams | Uint8Array | null;
  cache?: RequestCache;
};

export type ProxyFetchOptions = {
  /** 요청 이름(오류 메시지 앞에 붙는다). 예: "스마트스토어 토큰 발급" */
  what?: string;
  /** 응답 시간 제한(ms). 기본 20초. */
  timeoutMs?: number;
};

/**
 * 고정 IP 프록시를 경유하는 fetch.
 * - proxy 가 비어 있으면 기존 직접 fetch(url, init) 그대로(동작·반환형 동일).
 * - 프록시가 있으면 https-proxy-agent 로 CONNECT 터널을 만들어 요청하고, 응답을 표준 Response 로 돌려준다
 *   (okJson(res, what) 를 그대로 쓸 수 있다).
 * - 오류 메시지에는 프록시 호스트만 남기고 ID·비밀번호는 절대 넣지 않는다.
 */
export async function proxyFetch(url: string, init: ProxyFetchInit = {}, proxy?: string | null, opts: ProxyFetchOptions = {}): Promise<Response> {
  const proxyUrl = String(proxy ?? "").trim();
  if (!proxyUrl) return fetch(url, init as RequestInit);

  const prefix = opts.what ? `${opts.what} ` : "";
  const timeoutMs = opts.timeoutMs ?? 20000;

  try {
    const target = new URL(url);
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((v, k) => { headers[k] = v; });
    const method = (init.method ?? "GET").toUpperCase();
    const payload: string | Buffer | null =
      init.body == null ? null
        : typeof init.body === "string" ? init.body
          : init.body instanceof URLSearchParams ? init.body.toString()
            : Buffer.from(init.body);

    const [{ HttpsProxyAgent }, https, http] = await Promise.all([import("https-proxy-agent"), import("https"), import("http")]);
    const agent = new HttpsProxyAgent(proxyUrl);
    const lib = target.protocol === "http:" ? http : https;

    return await new Promise<Response>((resolve, reject) => {
      const req = lib.request(target, { method, headers, agent, timeout: timeoutMs }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer | string) => chunks.push(typeof c === "string" ? Buffer.from(c) : c));
        res.on("error", reject);
        res.on("end", () => {
          const status = res.statusCode ?? 0;
          if (status < 200 || status > 599) { reject(new Error(`응답 상태 ${status}`)); return; }
          const resHeaders = new Headers();
          for (const [k, v] of Object.entries(res.headers)) {
            if (Array.isArray(v)) for (const x of v) resHeaders.append(k, x);
            else if (v != null) resHeaders.set(k, String(v));
          }
          const empty = status === 204 || status === 205 || status === 304;
          resolve(new Response(empty ? null : Buffer.concat(chunks), { status, headers: resHeaders }));
        });
      });
      req.on("timeout", () => req.destroy(new Error("응답 시간 초과")));
      req.on("error", reject);
      if (payload != null) req.write(payload);
      req.end();
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(`${prefix}고정 IP 프록시(${maskProxyUrl(proxyUrl)}) 경유 실패: ${sanitizeProxyError(msg, proxyUrl)}`);
  }
}
