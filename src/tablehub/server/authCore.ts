// 비밀번호 해시와 세션 서명(순수 함수). 쿠키·DB에 기대지 않아 단독으로 검증할 수 있다.
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";

export const SESSION_DAYS = 30;

export function secret(): string {
  const base = process.env.TH_QR_SECRET || process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!base) throw new Error("서버 비밀값이 설정되지 않았습니다.");
  return createHash("sha256").update(`th-session:${base}`).digest("hex");
}

export const normEmail = (e: string) => String(e || "").trim().toLowerCase();
export const memberIdOf = (email: string) => `member-${createHash("sha256").update(normEmail(email)).digest("hex").slice(0, 24)}`;

export function hashPassword(password: string, salt = randomBytes(16).toString("hex")): { salt: string; hash: string } {
  return { salt, hash: scryptSync(password, salt, 64).toString("hex") };
}
export function checkPassword(password: string, salt: string, hash: string): boolean {
  const got = scryptSync(password, salt, 64);
  const want = Buffer.from(hash, "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

export function makeSession(memberId: string, nowMs = Date.now(), key = secret()): string {
  const body = `${memberId}.${nowMs + SESSION_DAYS * 86400000}`;
  return `${body}.${createHmac("sha256", key).update(body).digest("hex")}`;
}
export function readSession(token: string | undefined, nowMs = Date.now(), key = secret()): string | null {
  const [id, exp, sig] = String(token || "").split(".");
  if (!id || !exp || !sig || !(Number(exp) > nowMs)) return null;
  const want = Buffer.from(createHmac("sha256", key).update(`${id}.${exp}`).digest("hex"));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? id : null;
}
