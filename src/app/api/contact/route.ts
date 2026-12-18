// 최운호 대표 디지털 명함(/card)의 '내 연락처 남기기' 접수 라우트.
// 상대방이 입력한 이름·휴대폰·소속/메모를 대표님께 즉시 알린다.
//   · Slack  : SLACK_WEBHOOK_URL (Vercel 환경변수, #일정관리 웹훅) — 비밀값은 코드에 두지 않는다.
//   · 이메일 : RESEND_API_KEY / NOTIFY_EMAIL / EMAIL_FROM (Vercel 환경변수, 미설정이면 생략)
// 하나라도 전달되면 ok, 둘 다 실패하면 502를 돌려준다. 로그인 없이 열린 공개 엔드포인트라
// 입력 길이 제한·허니팟·IP 기준 간단한 속도 제한을 둔다.

import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 8 * 1024;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 6;
const hits = new Map<string, number[]>();

function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return (req.headers.get("x-real-ip") || "unknown").trim();
}

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (arr.length >= RATE_MAX) {
    hits.set(ip, arr);
    return true;
  }
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return false;
}

function clean(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n/g, "\n").trim().slice(0, max);
}

// Slack mrkdwn 특수문자 무력화 (<!channel> 같은 멘션 주입 방지).
function slackSafe(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function postSlack(text: string): Promise<boolean> {
  const raw = process.env.SLACK_WEBHOOK_URL ?? "";
  const start = raw.lastIndexOf("https://");
  if (start < 0) return false;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(raw.slice(start).trim(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
      cache: "no-store",
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function sendMail(subject: string, text: string, html: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return false;
  const to = process.env.NOTIFY_EMAIL || "seohoo628@gmail.com";
  const from = process.env.EMAIL_FROM || "운호컴퍼니 알림 <onboarding@resend.dev>";
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to, subject, text, html }),
      signal: ctrl.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET() {
  return NextResponse.json({ ok: false, error: "POST only" }, { status: 405 });
}

export async function POST(req: Request) {
  if (rateLimited(clientIp(req))) {
    return NextResponse.json(
      { ok: false, error: "잠시 후 다시 시도해 주세요." },
      { status: 429 }
    );
  }

  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) {
      return NextResponse.json(
        { ok: false, error: "요청이 너무 큽니다." },
        { status: 413 }
      );
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("bad body");
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { ok: false, error: "잘못된 요청입니다." },
      { status: 400 }
    );
  }

  // 허니팟: 봇이 숨은 필드를 채웠으면 조용히 성공 응답만 준다.
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return NextResponse.json({ ok: true });
  }

  const name = clean(body.name, 60);
  const phone = clean(body.phone, 30);
  const memo = clean(body.memo, 500);

  if (!name) {
    return NextResponse.json(
      { ok: false, error: "성함을 입력해 주세요." },
      { status: 400 }
    );
  }
  const digits = phone.replace(/[^0-9+]/g, "");
  if (!/^\+?\d{8,15}$/.test(digits)) {
    return NextResponse.json(
      { ok: false, error: "휴대폰 번호를 정확히 입력해 주세요." },
      { status: 400 }
    );
  }

  const nowKst = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());

  const memoLine = memo ? memo : "-";

  const slackText = [
    "*[웹 명함] 새 연락처가 전달되었습니다*",
    `• 이름: ${slackSafe(name)}`,
    `• 휴대폰: ${slackSafe(phone)}`,
    `• 소속/메모: ${slackSafe(memoLine)}`,
    `• 접수: ${nowKst}`,
    "• 출처: https://unho.vercel.app/card",
  ].join("\n");

  const subject = `[웹 명함] ${name.replace(/[\r\n]/g, " ")} 님이 연락처를 남겼습니다`;
  const mailText = [
    "웹 명함에서 새 연락처가 전달되었습니다.",
    "",
    `이름: ${name}`,
    `휴대폰: ${phone}`,
    `소속/메모: ${memoLine}`,
    `접수: ${nowKst} (KST)`,
    "출처: https://unho.vercel.app/card",
  ].join("\n");
  const mailHtml = `<div style="font-family:-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;font-size:15px;line-height:1.7;color:#0E141B">
<p style="margin:0 0 14px"><b>[웹 명함] 새 연락처가 전달되었습니다</b></p>
<p style="margin:0">이름: ${escapeHtml(name)}<br>휴대폰: ${escapeHtml(phone)}<br>소속/메모: ${escapeHtml(memoLine).replace(/\n/g, "<br>")}<br>접수: ${escapeHtml(nowKst)} (KST)</p>
<p style="margin:14px 0 0;color:#6C7886;font-size:13px">출처: https://unho.vercel.app/card</p>
</div>`;

  const [slackOk, mailOk] = await Promise.all([
    postSlack(slackText),
    sendMail(subject, mailText, mailHtml),
  ]);

  if (!slackOk && !mailOk) {
    console.error("[contact] delivery failed: no channel succeeded");
    return NextResponse.json(
      { ok: false, error: "전송에 실패했습니다. 잠시 후 다시 시도해 주세요." },
      { status: 502 }
    );
  }

  const delivered: string[] = [];
  if (slackOk) delivered.push("slack");
  if (mailOk) delivered.push("email");
  return NextResponse.json({ ok: true, delivered });
}
