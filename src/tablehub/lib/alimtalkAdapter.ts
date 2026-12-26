// 카카오 알림톡 발송 어댑터(서버 전용, 순수 HTTP) — 솔라피(Solapi) · 알리고(Aligo).
// 기본 가드: ALIMTALK_API_KEY 가 없으면 절대 외부로 보내지 않고 JSON payload 만 돌려준다(dry-run).
// 이번 PR 범위에서는 실제 과금·발송을 하지 않는다. 키가 모두 설정된 배포에서만 live 로 나간다.
import crypto from "crypto";
import type { AlimtalkMessageDraft } from "./alimtalk";

export type AlimtalkProvider = "solapi" | "aligo";

export interface AlimtalkConfig {
  provider: AlimtalkProvider;
  apiKey: string;
  apiSecret: string;
  userId: string; // 알리고 userid
  pfId: string; // 솔라피 카카오 채널 프로필 ID(pfId)
  templateId: string; // 기본 템플릿 코드(설정의 templateCode 가 있으면 그 값이 우선)
  senderKey: string; // 알리고 발신프로필 키(senderkey)
  sender: string; // 발신번호(사전 등록)
  dryRunForced: boolean; // ALIMTALK_DRY_RUN=1 이면 키가 있어도 보내지 않음
  baseUrl?: string;
}

const clean = (v: unknown) => String(v ?? "").trim();

/** 환경변수에서 어댑터 설정을 읽는다. ALIMTALK_ 접두사만 쓴다(기존 문자 SOLAPI 키를 자동으로 재사용하지 않는다). */
export function alimtalkConfigFromEnv(env: Record<string, string | undefined> = process.env): AlimtalkConfig {
  const provider: AlimtalkProvider = clean(env.ALIMTALK_PROVIDER).toLowerCase() === "aligo" ? "aligo" : "solapi";
  const flag = clean(env.ALIMTALK_DRY_RUN).toLowerCase();
  return {
    provider,
    apiKey: clean(env.ALIMTALK_API_KEY),
    apiSecret: clean(env.ALIMTALK_API_SECRET),
    userId: clean(env.ALIMTALK_USER_ID),
    pfId: clean(env.ALIMTALK_PF_ID),
    templateId: clean(env.ALIMTALK_TEMPLATE_ID),
    senderKey: clean(env.ALIMTALK_SENDER_KEY),
    sender: clean(env.ALIMTALK_SENDER).replace(/\D/g, ""),
    dryRunForced: flag === "1" || flag === "true" || flag === "yes",
    baseUrl: clean(env.ALIMTALK_BASE_URL) || undefined,
  };
}

/** live 발송에 필요한데 비어 있는 환경변수 이름 목록. 하나라도 있으면 dry-run. */
export function alimtalkMissingForLive(cfg: AlimtalkConfig): string[] {
  const missing: string[] = [];
  if (!cfg.apiKey) missing.push("ALIMTALK_API_KEY");
  if (cfg.provider === "aligo") {
    if (!cfg.userId) missing.push("ALIMTALK_USER_ID");
    if (!cfg.senderKey) missing.push("ALIMTALK_SENDER_KEY");
  } else {
    if (!cfg.apiSecret) missing.push("ALIMTALK_API_SECRET");
    if (!cfg.pfId) missing.push("ALIMTALK_PF_ID");
  }
  if (!cfg.templateId) missing.push("ALIMTALK_TEMPLATE_ID");
  if (!cfg.sender) missing.push("ALIMTALK_SENDER");
  return missing;
}

/** 지금 발송하지 않고 payload 만 돌려줄 상태인지. 키 미설정 또는 ALIMTALK_DRY_RUN. */
export function isAlimtalkDryRun(cfg: AlimtalkConfig): boolean {
  return cfg.dryRunForced || alimtalkMissingForLive(cfg).length > 0;
}

export interface AlimtalkSendResult {
  ok: boolean;
  dryRun: boolean;
  provider: AlimtalkProvider;
  /** 외부로 나가는(나갔을) 요청 본문. dry-run 에서는 이 JSON 을 로그로 남기고 반환한다. 비밀값은 넣지 않는다. */
  payload: Record<string, unknown>;
  status?: number;
  error?: string;
  messageId?: string;
}

const digits = (s: string) => String(s ?? "").replace(/\D/g, "");
const mask = (p: string) => {
  const d = digits(p);
  return d.length >= 8 ? `${d.slice(0, 3)}-****-${d.slice(-4)}` : "****";
};

/** 발송 요청 본문(비밀값 제외 — 로그·dry-run 반환용). 실제 인증 헤더/키는 live 요청에서만 붙인다. */
export function buildAlimtalkPayload(cfg: AlimtalkConfig, msg: AlimtalkMessageDraft): Record<string, unknown> {
  const templateCode = msg.templateCode || cfg.templateId || "";
  if (cfg.provider === "aligo") {
    return {
      provider: "aligo",
      endpoint: "https://kakaoapi.aligo.in/akv10/alimtalk/send/",
      form: {
        userid: cfg.userId || "(ALIMTALK_USER_ID)",
        senderkey: cfg.senderKey ? "(설정됨)" : "(ALIMTALK_SENDER_KEY)",
        tpl_code: templateCode,
        sender: cfg.sender || "(ALIMTALK_SENDER)",
        receiver_1: digits(msg.to),
        subject_1: msg.title,
        message_1: msg.text,
        failover: "N",
      },
    };
  }
  return {
    provider: "solapi",
    endpoint: "https://api.solapi.com/messages/v4/send-many/detail",
    body: {
      messages: [
        {
          to: digits(msg.to),
          from: cfg.sender || "(ALIMTALK_SENDER)",
          text: msg.text,
          kakaoOptions: {
            pfId: cfg.pfId || "(ALIMTALK_PF_ID)",
            templateId: templateCode,
            variables: msg.variables,
            disableSms: true,
          },
        },
      ],
    },
  };
}

/** dry-run 로그용 — 수신 번호를 가린 사본. */
export function redactAlimtalkPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const body = payload.body as { messages?: { to?: string }[] } | undefined;
  if (body?.messages) {
    return { ...payload, body: { ...body, messages: body.messages.map((m) => ({ ...m, to: mask(String(m.to ?? "")) })) } };
  }
  const form = payload.form as Record<string, unknown> | undefined;
  if (form) return { ...payload, form: { ...form, receiver_1: mask(String(form.receiver_1 ?? "")) } };
  return payload;
}

/**
 * 알림톡 한 건 발송.
 * · dry-run(기본): 네트워크를 호출하지 않고 payload JSON 을 로그(console.info)로 남기고 반환한다.
 * · live: 솔라피 /messages/v4/send-many/detail (HMAC-SHA256 인증) 또는 알리고 /akv10/alimtalk/send/ (form).
 */
export async function sendAlimtalkMessage(
  msg: AlimtalkMessageDraft,
  cfg: AlimtalkConfig = alimtalkConfigFromEnv(),
  fetchImpl: typeof fetch = fetch,
): Promise<AlimtalkSendResult> {
  const payload = buildAlimtalkPayload(cfg, msg);
  if (isAlimtalkDryRun(cfg)) {
    console.info(`[tablehub:alimtalk:dry-run] ${JSON.stringify(redactAlimtalkPayload(payload))}`);
    return { ok: true, dryRun: true, provider: cfg.provider, payload };
  }
  const templateCode = msg.templateCode || cfg.templateId;
  if (!templateCode) return { ok: false, dryRun: false, provider: cfg.provider, payload, error: "알림톡 템플릿 코드가 없습니다(ALIMTALK_TEMPLATE_ID)." };
  const to = digits(msg.to);
  if (to.length < 9) return { ok: false, dryRun: false, provider: cfg.provider, payload, error: "받는 번호가 없습니다." };

  try {
    if (cfg.provider === "aligo") {
      const form = new URLSearchParams({
        apikey: cfg.apiKey, userid: cfg.userId, senderkey: cfg.senderKey, tpl_code: templateCode, sender: cfg.sender,
        receiver_1: to, subject_1: msg.title, message_1: msg.text, failover: "N",
      });
      const res = await fetchImpl("https://kakaoapi.aligo.in/akv10/alimtalk/send/", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form.toString(),
      });
      const data = (await res.json().catch(() => ({}))) as { code?: number | string; message?: string; info?: { mid?: string | number } };
      if (!res.ok || Number(data?.code) !== 0) {
        return { ok: false, dryRun: false, provider: "aligo", payload, status: res.status, error: `알리고 발송 실패: ${data?.message ?? res.status}` };
      }
      return { ok: true, dryRun: false, provider: "aligo", payload, status: res.status, messageId: data?.info?.mid != null ? String(data.info.mid) : undefined };
    }
    // 솔라피: 기존 문자(sms.ts)와 같은 HMAC-SHA256 인증.
    const base = cfg.baseUrl || "https://api.solapi.com";
    const date = new Date().toISOString();
    const salt = crypto.randomBytes(32).toString("hex");
    const signature = crypto.createHmac("sha256", cfg.apiSecret).update(date + salt).digest("hex");
    const auth = `HMAC-SHA256 apiKey=${cfg.apiKey}, date=${date}, salt=${salt}, signature=${signature}`;
    const body = JSON.stringify({
      messages: [{
        to, from: cfg.sender, text: msg.text,
        kakaoOptions: { pfId: cfg.pfId, templateId: templateCode, variables: msg.variables, disableSms: true },
      }],
    });
    const res = await fetchImpl(`${base}/messages/v4/send-many/detail`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: auth }, body,
    });
    const data = (await res.json().catch(() => ({}))) as { errorMessage?: string; message?: string; groupInfo?: { groupId?: string; count?: { registeredSuccess?: number; registeredFailed?: number } } };
    if (!res.ok) {
      return { ok: false, dryRun: false, provider: "solapi", payload, status: res.status, error: `솔라피 발송 실패: ${data?.errorMessage || data?.message || res.status}` };
    }
    const failed = Number(data?.groupInfo?.count?.registeredFailed ?? 0);
    if (failed > 0 && Number(data?.groupInfo?.count?.registeredSuccess ?? 0) === 0) {
      return { ok: false, dryRun: false, provider: "solapi", payload, status: res.status, error: "솔라피 접수 거부" };
    }
    return { ok: true, dryRun: false, provider: "solapi", payload, status: res.status, messageId: data?.groupInfo?.groupId };
  } catch (e) {
    return { ok: false, dryRun: false, provider: cfg.provider, payload, error: `발송 오류: ${(e as Error)?.message ?? String(e)}` };
  }
}
