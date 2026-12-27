"use server";

import crypto from "crypto";
import { revalidatePath } from "next/cache";
import { requireAppUser } from "@/lib/auth";
import { setSetting } from "@/lib/settings";
import { smsConfig, smsProxyUrl, solapiRequest } from "@/lib/sms";
import { sanitizeProxyError } from "@/lib/proxyFetch";

type Result = { ok: boolean; message?: string };

/** 문자 발송(솔라피) 키 저장 — 대표 전용. undefined 는 "건드리지 않음", 빈 문자열은 "삭제". */
export async function saveSmsKeys(v: { key?: string; secret?: string; from?: string }): Promise<Result> {
  const u = await requireAppUser();
  if (u.role !== "owner") return { ok: false, message: "대표만 설정할 수 있습니다." };
  const from = v.from === undefined ? undefined : v.from.replace(/[^\d]/g, "");
  if (from && (from.length < 8 || from.length > 11)) return { ok: false, message: "발신번호는 숫자 8~11자리여야 합니다." };
  const map: [string, string | undefined][] = [
    ["solapi_api_key", v.key],
    ["solapi_api_secret", v.secret],
    ["sms_from", from],
  ];
  await Promise.all(map.filter(([, val]) => val !== undefined).map(([k, val]) => setSetting(k, (val ?? "").trim() || null)));
  revalidatePath("/settings");
  return { ok: true, message: "저장되었습니다. ‘연결 테스트’로 확인하세요." };
}

/** 문자를 보내지 않고 키만 확인한다(솔라피 잔액 조회). 발신번호 사전등록 여부는 실제 발송 때 확인된다. */
export async function testSms(): Promise<Result> {
  const u = await requireAppUser();
  if (u.role !== "owner") return { ok: false, message: "대표만 가능합니다." };
  const { key, secret, from } = await smsConfig();
  const missing = [!key && "API 키", !secret && "API 시크릿", !from && "발신번호"].filter(Boolean);
  if (!key || !secret) return { ok: false, message: `${missing.join(", ")}이(가) 없습니다.` };
  const date = new Date().toISOString();
  const salt = crypto.randomBytes(32).toString("hex");
  const signature = crypto.createHmac("sha256", secret).update(date + salt).digest("hex");
  try {
    const res = await solapiRequest("/cash/v1/balance", {
      headers: { Authorization: `HMAC-SHA256 apiKey=${key}, date=${date}, salt=${salt}, signature=${signature}` },
    });
    const data = res.data;
    const tail0 = from ? "" : " 발신번호가 아직 없어 발송은 되지 않습니다.";
    // 서명은 통과했지만 이 키에 잔액 조회 권한만 없는 경우: 키 자체는 맞다. 발송 권한은 실제 발송 때 확인된다.
    const errText = String(data?.errorMessage || data?.message || "");
    if (!res.ok && (res.status === 403 || data?.errorCode === "Forbidden") && /권한|permission|scope/i.test(errText)) {
      return { ok: true, message: `키가 확인되었습니다. 이 키에는 잔액 조회 권한이 없어 잔액은 표시하지 못합니다(발송과는 무관).${tail0}` };
    }
    if (!res.ok) return { ok: false, message: `연결 실패: ${errText || res.status}` };
    const bal = Number(data?.balance ?? 0) + Number(data?.point ?? 0);
    const tail = from ? "" : " 발신번호가 아직 없어 발송은 되지 않습니다.";
    return { ok: true, message: `키가 확인되었습니다. 잔액 ${bal.toLocaleString("ko-KR")}원.${tail}` };
  } catch (e: any) {
    return { ok: false, message: `연결 오류: ${e?.message || String(e)}` };
  }
}

/** 문자 요청이 어떤 IP 로 나가는지 확인한다. 고정 IP 프록시가 있으면 그 IP(솔라피 허용 IP 에 등록할 값)를 돌려준다. */
export async function checkSmsEgress(): Promise<Result> {
  const u = await requireAppUser();
  if (u.role !== "owner") return { ok: false, message: "대표만 가능합니다." };
  const proxy = smsProxyUrl();
  if (!proxy) return { ok: false, message: "고정 IP 경로가 설정되지 않았습니다. 지금은 서버 IP 가 요청마다 바뀌어 솔라피가 발송을 거절합니다." };
  try {
    const [{ HttpsProxyAgent }, https] = await Promise.all([import("https-proxy-agent"), import("https")]);
    const ip = await new Promise<string>((resolve, reject) => {
      const req = https.get("https://api.ipify.org", { agent: new HttpsProxyAgent(proxy), timeout: 15000 }, (res) => {
        let buf = ""; res.setEncoding("utf8"); res.on("data", (c) => { buf += c; }); res.on("end", () => resolve(buf.trim()));
      });
      req.on("timeout", () => req.destroy(new Error("응답 시간 초과")));
      req.on("error", reject);
    });
    if (!/^[\d.]+$/.test(ip)) return { ok: false, message: "고정 IP 를 확인하지 못했습니다." };
    return { ok: true, message: `고정 IP 경로 사용 중: ${ip} — 이 값을 솔라피 「허용 IP 관리 → IP 직접 입력」에 등록하세요. 서비스가 IP 를 두 개 주면 둘 다 등록합니다.` };
  } catch (e: any) {
    return { ok: false, message: `고정 IP 경로 오류: ${sanitizeProxyError(e?.message || String(e), proxy)}` };
  }
}
