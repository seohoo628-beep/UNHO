import crypto from "crypto";
import { getSetting } from "@/lib/settings";

// 솔라피(Solapi) 문자 발송 코어 — 서버 내부 전용(권한 검사 없음).
// 화면에서 쓰는 서버 액션은 smsActions.ts(권한 검사 포함)를 사용할 것.

export type SmsFailure = { to: string; code: string; reason: string };
export type SmsSendResult = { ok: boolean; sent?: number; failed?: number; error?: string; needsSetup?: boolean; failures?: SmsFailure[] };

const maskNo = (p: string) => (p.length >= 8 ? `${p.slice(0, 3)}-****-${p.slice(-4)}` : "****");
/** 솔라피 접수 거부 내역을 사람이 읽을 문장으로. 코드·사유는 솔라피가 준 그대로 보이고, 확인할 곳을 덧붙인다. */
export function explainSmsFailures(failures: SmsFailure[], from: string): string {
  if (!failures.length) return "";
  const groups = new Map<string, SmsFailure[]>();
  for (const f of failures) groups.set(`${f.code}|${f.reason}`, [...(groups.get(`${f.code}|${f.reason}`) ?? []), f]);
  const parts = [...groups.values()].map((g) => `${g[0].reason || "사유 없음"}${g[0].code ? ` (코드 ${g[0].code})` : ""} · ${g.length}건 · 받는 번호 ${g.slice(0, 3).map((x) => maskNo(x.to)).join(", ")}${g.length > 3 ? " 외" : ""}`);
  const self = failures.some((f) => onlyDigits(f.to) === onlyDigits(from));
  const tips = [
    self ? `발신번호(${maskNo(onlyDigits(from))})와 받는 번호가 같습니다. 대표 번호로 알림을 받으려면 발신번호를 다른 번호(매장 유선 등)로 등록해 보세요.` : "",
    "솔라피 콘솔 「발송 내역」에서 같은 코드의 상세 사유와 발신번호 등록 상태를 확인해 주세요.",
  ].filter(Boolean);
  return `발송 서비스 접수 거부: ${parts.join(" / ")}. ${tips.join(" ")}`;
}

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
    const failures: SmsFailure[] = (Array.isArray(data?.failedMessageList) ? data.failedMessageList : []).map((f: any) => ({ to: onlyDigits(String(f?.to ?? "")), code: String(f?.statusCode ?? ""), reason: String(f?.statusMessage ?? f?.reason ?? "") }));
    const failed = Math.max(Number(cnt?.registeredFailed ?? 0) || 0, failures.length);
    const sent = cnt?.registeredSuccess != null ? Number(cnt.registeredSuccess) || 0 : Math.max(0, messages.length - failed);
    const detail = failed ? explainSmsFailures(failures.length ? failures : [{ to: to[0], code: "", reason: "접수 거부(상세 없음)" }], from) : "";
    // 한 건도 접수되지 않았으면 실패로 돌려 화면이 「발송 접수」로 잘못 표시하지 않게 한다.
    if (sent === 0 && failed > 0) return { ok: false, sent, failed, failures, error: detail };
    return { ok: true, sent, failed, failures: failures.length ? failures : undefined, error: failed ? `일부 실패 ${failed}건 — ${detail}` : undefined };
  } catch (e: any) {
    return { ok: false, error: `발송 오류: ${e?.message || String(e)}` };
  }
}
