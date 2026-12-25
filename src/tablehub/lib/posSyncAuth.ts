// POS 자동 동기화 토큰 인증(순수 함수). 토큰 원문은 환경변수에만 두고 코드·저장소에는 절대 넣지 않는다.
// 매장별 환경변수 표기:
//   TABLEHUB_POS_SYNC_TOKEN_DAEWOON=...            (매장마다 하나)
//   TABLEHUB_POS_SYNC_TOKENS=daewoon=...,black=... (한 변수에 목록)
//   TABLEHUB_POS_SYNC_TOKEN=... + TABLEHUB_POS_SYNC_STORE=daewoon (한 매장만 쓸 때)
// 설정 화면에서 발급한 매장별 연동 키(thp_<매장>_...)는 server/pos.ts 의 storeOfPosKey 가 이어서 확인한다.
import { createHash, timingSafeEqual } from "crypto";
import { STORE_IDS } from "./stores";
import type { StoreId } from "./types";

export const SYNC_TOKEN_MIN_LEN = 16;

export interface SyncTokenEntry { storeId: StoreId; token: string; source: string }

const digest = (s: string) => createHash("sha256").update(s).digest();

/** 환경변수에서 매장별 동기화 토큰 목록을 읽는다. 너무 짧은 토큰은 무시한다. */
export function parseSyncTokens(env: Record<string, string | undefined>): SyncTokenEntry[] {
  const out: SyncTokenEntry[] = [];
  const add = (rawStore: string, rawToken: string | undefined, source: string) => {
    const storeId = String(rawStore ?? "").trim().toLowerCase();
    const token = String(rawToken ?? "").trim();
    if (!STORE_IDS.includes(storeId as StoreId)) return;
    if (token.length < SYNC_TOKEN_MIN_LEN) return;
    out.push({ storeId: storeId as StoreId, token, source });
  };
  for (const id of STORE_IDS) {
    const name = `TABLEHUB_POS_SYNC_TOKEN_${id.toUpperCase()}`;
    add(id, env[name], `env:${name}`);
  }
  for (const part of String(env.TABLEHUB_POS_SYNC_TOKENS ?? "").split(/[,;\n]+/)) {
    const m = /^\s*([A-Za-z_-]+)\s*[=:]\s*(\S+)\s*$/.exec(part);
    if (m) add(m[1], m[2], "env:TABLEHUB_POS_SYNC_TOKENS");
  }
  if (env.TABLEHUB_POS_SYNC_TOKEN && env.TABLEHUB_POS_SYNC_STORE) add(env.TABLEHUB_POS_SYNC_STORE, env.TABLEHUB_POS_SYNC_TOKEN, "env:TABLEHUB_POS_SYNC_TOKEN");
  return out;
}

/** 보낸 토큰이 환경변수의 어느 매장 토큰과 같은지(없으면 null). 해시를 비교해 길이가 달라도 같은 시간이 걸린다. */
export function matchSyncToken(token: string, env: Record<string, string | undefined> = process.env): SyncTokenEntry | null {
  const t = String(token ?? "").trim();
  if (t.length < 8) return null;
  const a = digest(t);
  let hit: SyncTokenEntry | null = null;
  for (const e of parseSyncTokens(env)) {
    if (timingSafeEqual(a, digest(e.token)) && !hit) hit = e;
  }
  return hit;
}
