import crypto from "crypto";
import { getSetting } from "@/lib/settings";

// 솔라피(Solapi) 문자 발송 코어 — 서버 내부 전용(권한 검사 없음).
// 화면에서 쓰는 서버 액션은 smsActions.ts(권한 검사 포함)를 사용할 것.

export type SmsSendResult = { ok: boolean; sent?: number; failed?: number; error?: string; needsSetup?: boolean };

export async function smsConfig() {
  const key = process.env.SOLAPI_API_KEY || (await getSetting("solapi_api_key"));
  const secret = process.env.SOLAPI_API_SECRET || (await getSetting("solapi_api_secret"));
  const from = process.env.SMS_FROM || (await getSetting("sms_from"));
  return { key: key?.trim() || "", secret: secret?.trim() || "", from: (from || "").replace(/[^\d]/g, "") };
}

// 솔라피는 문자 발송 키에 고정 IP 등록을 요구하는데, Vercel 서버는 IP 가 바뀐다.
// 고정 IP 프록시 주소가 환경변수에 있으면 솔라피 요청만 그 경로로 보낸다(Fixie·QuotaGuard 연동은 변수를 자동으로 넣는다).
export function smsProxyUrl(): string {
  return (process.env.SMS_PROXY_URL || process.env.FIXIE_URL || process.env.QUOTAGUARDSTATIC_URL || "").trim();
}

/** 솔라피 API 호출. 프록시가 설정돼 있으면 고정 IP 로 나간다. */
export async function solapiRequest(path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ ok: boolean; status: number; data: any }> {
  const url = `https://api.solapi.com${path}`;
  const proxy = smsProxyUrl();
  if (!proxy) {
    const res = await fetch(url, { method: init.method ?? "GET", headers: init.headers, body: init.body, cache: "no-store" });
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
  }
  const [{ HttpsProxyAgent }, https] = await Promise.all([import("https-proxy-agent"), import("https")]);
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: init.method ?? "GET", headers: init.headers, agent: new HttpsProxyAgent(proxy), timeout: 20000 }, (res) => {
      let buf = "";
      res.setEncoding("utf8");
      res.on("data", (c) => { buf += c; });
      res.on("end", () => {
        const status = res.statusCode ?? 0;
        let data: any = {};
        try { data = JSON.parse(buf); } catch { /* 본문이 JSON 이 아니면 빈 객체 */ }
        resolve({ ok: status >= 200 && status < 300, status, data });
      });
    });
    req.on("timeout", () => req.destroy(new Error("프록시 응답 시간 초과")));
    req.on("error", reject);
    if (init.body) req.write(init.body);
    req.end();
  });
}

export function onlyDigits(s: string): string {
  return String(s || "").replace(/[^\d]/g, "");
}

// 대량 문자 발송(90byte 초과 시 자동 LMS). 호출자가 권한을 책임진다.
export async function sendSmsCore(numbers: string[], text: string): Promise<SmsSendResult> {
  const body = (text || "").trim();
  if (!body) return { ok: false, error: "메시지 내용이 비었습니다." };
  const to = Array.from(new Set((numbers || []).map(onlyDigits).filter((n) => n.length >= 9))).slice(0, 1000);
  if (!to.length) return { ok: false, error: "보낼 번호가 없습니다." };

  const { key, secret, from } = await smsConfig();
  if (!key || !secret || !from) return { ok: false, needsSetup: true, error: "문자 발송 설정(SOLAPI 키·발신번호)이 없습니다." };

  const date = new Date().toISOString();
  const salt = crypto.randomBytes(32).toString("hex");
  const signature = crypto.createHmac("sha256", secret).update(date + salt).digest("hex");
  const auth = `HMAC-SHA256 apiKey=${key}, date=${date}, salt=${salt}, signature=${signature}`;

  const isLong = Buffer.byteLength(body, "utf8") > 90;
  const messages = to.map((t) => ({ to: t, from, text: body, type: isLong ? "LMS" : "SMS" }));

  try {
    const res = await solapiRequest("/messages/v4/send-many/detail", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: auth },
      body: JSON.stringify({ messages }),
    });
    const data = res.data;
    if (!res.ok) {
      const why = String(data?.errorMessage || data?.message || res.status);
      const hint = /허용되지 않은 IP/.test(why) && !smsProxyUrl() ? " 솔라피는 고정 IP 등록이 필요합니다. 설정의 문자 발송 안내를 확인하세요." : "";
      return { ok: false, error: `발송 실패: ${why}${hint}` };
    }
    const cnt = data?.groupInfo?.count ?? {};
    const sent = Number(cnt?.registeredSuccess ?? messages.length) || 0;
    const failed = Number(cnt?.registeredFailed ?? 0) || 0;
    return { ok: true, sent, failed };
  } catch (e: any) {
    return { ok: false, error: `발송 오류: ${e?.message || String(e)}` };
  }
}
