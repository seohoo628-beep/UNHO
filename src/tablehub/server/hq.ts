"use server";

// 「전 매장 신호등·랭킹」 보드 — 서버 가드.
// 요청마다 who() 로 로그인 계정의 역할·매장을 다시 읽고, 대표(다점포)·마스터가 아니면
// 기록을 아예 읽지 않고 빈 보드(숫자 없음)만 돌려준다. 허용된 경우에도 w.stores 에 속한 매장만 집계한다.
import { who } from "./auth";
import { loadAll } from "./db";
import { todayKst } from "../lib/finance";
import { buildHqBoard, hqBoardAccess, type HqBoard } from "../lib/hqBoard";

export type HqBoardResult = { ok: true; data: HqBoard } | { ok: false; error: string };

export async function thHqBoard(): Promise<HqBoardResult> {
  try {
    const w = await who();
    const today = todayKst();
    const access = hqBoardAccess(w.role, w.stores);
    // 권한 없음(직원·매니저·게스트, 매장 1곳 대표): DB 를 읽지 않고 숫자 없는 빈 보드.
    if (w.mode !== "live" || !access.allowed) {
      return { ok: true, data: buildHqBoard({ role: w.role, stores: w.stores, today, records: [] }) };
    }
    const records = (await loadAll([])).filter((r) => w.stores.includes(r.storeId));
    return { ok: true, data: buildHqBoard({ role: w.role, stores: w.stores, today, records }) };
  } catch (e) {
    return { ok: false, error: (e as { message?: string })?.message ?? String(e) };
  }
}
