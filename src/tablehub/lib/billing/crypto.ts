// 빌링키 암호화(AES-256-GCM)·지문. 빌링키 원문은 DB·로그·화면 어디에도 남기지 않는다.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

const PREFIX = "v1";
const AAD = Buffer.from("tablehub-billing-key-v1", "utf8");

/** 환경변수 TABLEHUB_BILLING_ENC_KEY(base64, 32바이트)를 32바이트 키로 읽는다. 형식이 틀리면 null. */
export function encKeyFromEnv(env: { TABLEHUB_BILLING_ENC_KEY?: string | null }): Buffer | null {
  const raw = (env.TABLEHUB_BILLING_ENC_KEY ?? "").trim();
  if (!raw) return null;
  try {
    const k = Buffer.from(raw, "base64");
    return k.length === 32 ? k : null;
  } catch {
    return null;
  }
}

/** 새 암호화 키(32바이트 base64) — 설정 안내용. */
export function generateEncKeyBase64(): string {
  return randomBytes(32).toString("base64");
}

/** 빌링키 원문 → `v1.<iv>.<tag>.<ciphertext>` (base64url 각각). */
export function encryptBillingKey(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(AAD);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIX, iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(".");
}

/** 암호문을 푼다. 키가 다르거나 값이 바뀌었으면 null. */
export function decryptBillingKey(token: string | null | undefined, key: Buffer | null | undefined): string | null {
  if (!token || !key) return null;
  const [ver, ivB64, tagB64, ctB64] = token.split(".");
  if (ver !== PREFIX || !ivB64 || !tagB64 || !ctB64) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64url"));
    decipher.setAAD(AAD);
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    const plain = Buffer.concat([decipher.update(Buffer.from(ctB64, "base64url")), decipher.final()]).toString("utf8");
    return plain || null;
  } catch {
    return null;
  }
}

/** 빌링키 지문(SHA-256 앞 16자). 원문 없이 같은 빌링키인지 비교할 때만 쓴다. */
export function fingerprintBillingKey(plain: string): string {
  return createHash("sha256").update(`tablehub-billing-key-fp:${plain}`).digest("hex").slice(0, 16);
}
