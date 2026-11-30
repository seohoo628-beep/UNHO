import { getSetting } from "@/lib/settings";

/** 채널 API 키. 환경 변수가 우선이고 없으면 설정(app_settings)에서 읽는다. 값은 화면·로그에 내보내지 않는다. */
export const CHANNEL_KEYS = {
  smartstore: [
    { env: "NAVER_COMMERCE_CLIENT_ID", key: "naver_commerce_client_id", label: "애플리케이션 ID" },
    { env: "NAVER_COMMERCE_CLIENT_SECRET", key: "naver_commerce_client_secret", label: "애플리케이션 시크릿", secret: true },
  ],
  cafe24: [
    { env: "CAFE24_MALL_ID", key: "cafe24_mall_id", label: "쇼핑몰 ID (mall_id)" },
    { env: "CAFE24_CLIENT_ID", key: "cafe24_client_id", label: "Client ID" },
    { env: "CAFE24_CLIENT_SECRET", key: "cafe24_client_secret", label: "Client Secret", secret: true },
  ],
  coupang: [
    { env: "COUPANG_VENDOR_ID", key: "coupang_vendor_id", label: "업체코드 (Vendor ID)" },
    { env: "COUPANG_ACCESS_KEY", key: "coupang_access_key", label: "Access Key" },
    { env: "COUPANG_SECRET_KEY", key: "coupang_secret_key", label: "Secret Key", secret: true },
  ],
} as const;

export type ChannelKeyDef = { env: string; key: string; label: string; secret?: boolean };

export async function readKey(def: { env: string; key: string }): Promise<string> {
  const e = process.env[def.env];
  return (e && e.trim()) || ((await getSetting(def.key)) ?? "").trim();
}

/** 채널의 키를 { 설정 키 이름: 값 } 으로 읽는다. 하나라도 비면 null. */
export async function readKeys(channel: keyof typeof CHANNEL_KEYS): Promise<Record<string, string> | null> {
  const defs = CHANNEL_KEYS[channel] as readonly ChannelKeyDef[];
  const vals = await Promise.all(defs.map(readKey));
  if (vals.some((v) => !v)) return null;
  return Object.fromEntries(defs.map((d, i) => [d.key, vals[i]]));
}
