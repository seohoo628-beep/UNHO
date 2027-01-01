"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { canOf, type AnyRecord, type Can, type Kind, type Mode, type Role, type StoreId, type StoreSettings, type Tx } from "./types";
import { INVITE_STORE_KEY, STORE_IDS, defaultSettings, mergeSettings, registerStoreDef, registerStoresFromSettings, resolveStoreParam, storeDefFromSettings } from "./stores";
import { buildSeed } from "./seed";
import { todayKst } from "./finance";
import type { BizCertCreateInput } from "./bizcert";
import type { TxEditInput } from "./txEdit";
import { thBootstrap, thCreateStore, thImport, thRemove, thSave, thUndoBatch, thUpdateTx } from "../server/actions";

type Scope = StoreId | "all";
interface Ctx {
  ready: boolean; mode: Mode; role: Role; userName: string; dbReady: boolean; ai: boolean; sms: boolean;
  stores: StoreId[]; member: boolean; pending: number; can: Can; // 접근 가능한 매장·가입 계정 여부·승인 대기 수·권한
  records: AnyRecord[];
  of: <T extends AnyRecord>(kind: T["kind"]) => T[]; // 현재 매장 범위
  all: <T extends AnyRecord>(kind: T["kind"]) => T[]; // 전체 매장
  scope: Scope; setScope: (s: Scope) => void; storeIds: StoreId[];
  today: string;
  settings: (s: StoreId) => StoreSettings;
  save: (r: AnyRecord | AnyRecord[]) => Promise<boolean>;
  /** 장부(tx) 한 건 수정. 서버가 권한을 다시 보고 감사 로그(kind=audit)에 수정 전·후를 남긴다. */
  updateTx: (id: string, input: TxEditInput) => Promise<boolean>;
  remove: (id: string | string[]) => Promise<boolean>;
  importRows: (batch: AnyRecord, rows: AnyRecord[]) => Promise<{ saved: number; skipped: number } | null>;
  undoBatch: (batchId: string) => Promise<boolean>;
  createStore: (input: BizCertCreateInput) => Promise<{ ok: true; storeId: StoreId } | { ok: false; error: string }>;
  merge: (r: AnyRecord[]) => void;
  toast: (msg: string, bad?: boolean) => void;
}

const C = createContext<Ctx | null>(null);
export const uid = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** 매장별 초대 링크의 ?store= 값을 이 탭에 기억한다. 체험(로그인 전) 화면은 이 매장 하나만 보여 준다. */
function readInviteStore(): StoreId | null {
  try {
    const path = window.location.pathname;
    const fromQuery = resolveStoreParam(new URLSearchParams(window.location.search).get("store"));
    if (fromQuery) { sessionStorage.setItem(INVITE_STORE_KEY, fromQuery); return fromQuery; }
    if (path === "/tablehub/join" || path === "/tablehub/join/") { sessionStorage.removeItem(INVITE_STORE_KEY); return null; }
    return resolveStoreParam(sessionStorage.getItem(INVITE_STORE_KEY));
  } catch { return null; }
}

export function ThProvider({ children }: { children: React.ReactNode }) {
  const [records, setRecords] = useState<AnyRecord[]>([]);
  const [meta, setMeta] = useState({ ready: false, mode: "demo" as Mode, role: "guest" as Role, userName: "게스트", dbReady: true, ai: false, sms: false, stores: [] as StoreId[], member: false, pending: 0, ledger: false });
  const [scope, setScopeState] = useState<Scope>("all");
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  // 화면은 배포 때 미리 만들어지므로 오늘 날짜를 그때 계산하면 하루가 지나 하이드레이션이 어긋난다.
  // 브라우저에서 처음 그린 뒤 정하고, 켜 둔 채 자정을 넘기면 1분 안에 바꾼다. 화면 본문은 ready 뒤에만 그린다.
  const [today, setToday] = useState("");
  useEffect(() => {
    const sync = () => setToday((prev) => { const t = todayKst(); return prev === t ? prev : t; });
    sync();
    const id = setInterval(sync, 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let alive = true;
    const invite = readInviteStore();
    const today = todayKst();
    thBootstrap().then((b) => {
      if (!alive) return;
      if (b.mode === "demo") {
        // 로그인 전 체험 화면: 매장별 초대 링크로 들어온 매장 하나만 보여 준다. 링크가 없으면 매장명을 하나도 보여 주지 않는다.
        const stores: StoreId[] = invite ? [invite] : [];
        setRecords(invite ? buildSeed(today).filter((r) => r.storeId === invite) : []);
        setMeta({ ready: true, mode: b.mode, role: b.role, userName: b.name, dbReady: true, ai: false, sms: false, stores, member: false, pending: 0, ledger: false });
        return;
      }
      // 사업자등록증으로 만든 새 매장은 설정 기록에 이름·업종이 있다. 화면의 매장 목록(STORES)에 먼저 붙여야
      // 매장 선택 바·카드·설정 화면이 저장된 이름을 그대로 보여 준다.
      registerStoresFromSettings(b.records.filter((r): r is StoreSettings => r.kind === "settings"));
      setRecords(b.records);
      setMeta({ ready: true, mode: b.mode, role: b.role, userName: b.name, dbReady: b.dbReady, ai: b.ai, sms: b.sms, stores: b.stores, member: b.member, pending: b.pending, ledger: !!b.ledger });
    }).catch(() => {
      if (alive) {
        const stores: StoreId[] = invite ? [invite] : [];
        setRecords(invite ? buildSeed(today).filter((r) => r.storeId === invite) : []);
        setMeta((m) => ({ ...m, ready: true, stores }));
      }
    });
    try { const s = localStorage.getItem("th-scope") as Scope | null; if (s && (s === "all" || STORE_IDS.includes(s))) setScopeState(s); } catch { /* 무시 */ }
    return () => { alive = false; };
  }, []);

  const toast = useCallback((text: string, bad = false) => { setMsg({ text, bad }); setTimeout(() => setMsg(null), 3200); }, []);
  const setScope = useCallback((s: Scope) => { setScopeState(s); try { localStorage.setItem("th-scope", s); } catch { /* 무시 */ } }, []);
  const merge = useCallback((list: AnyRecord[]) => setRecords((prev) => { const ids = new Set(list.map((r) => r.id)); return [...prev.filter((r) => !ids.has(r.id)), ...list]; }), []);

  // 서버 액션 요청이 응답 없이 끊기면(타임아웃·네트워크 오류·배포 중) 예외가 그대로 올라가 화면이 「저장 중…」에 갇힌다.
  // 실제 모드의 호출은 여기서 모두 잡아 안내 토스트를 띄우고 false 를 돌려준다.
  const callFailed = useCallback((what: string, e: unknown) => {
    const m = String((e as { message?: unknown })?.message ?? "").trim();
    toast(`${what}하지 못했습니다${m ? `: ${m}` : ""}. 연결을 확인하고 다시 시도해 주세요.`, true);
  }, [toast]);

  const save = useCallback(async (r: AnyRecord | AnyRecord[]) => {
    const list = Array.isArray(r) ? r : [r];
    if (meta.mode === "live") {
      try {
        const res = await thSave(list);
        if (!res.ok) { toast(res.error, true); return false; }
      } catch (e) { callFailed("저장", e); return false; }
    }
    merge(list);
    return true;
  }, [meta.mode, merge, toast, callFailed]);

  const updateTx = useCallback(async (id: string, input: TxEditInput) => {
    if (meta.mode === "live") {
      try {
        const res = await thUpdateTx(id, input);
        if (!res.ok) { toast(res.error, true); return false; }
        merge([res.data]);
        return true;
      } catch (e) { callFailed("수정", e); return false; }
    }
    const prev = records.find((r) => r.id === id && r.kind === "tx") as Tx | undefined;
    if (!prev) { toast("수정할 거래를 찾지 못했습니다.", true); return false; }
    const type = input.type;
    const next: Tx = { ...prev, date: input.date, type, amount: Math.round(input.amount), vendor: input.vendor?.trim() || undefined, memo: input.memo?.trim() || undefined };
    if (type === "매출") { next.channel = input.channel ?? prev.channel ?? "홀"; next.category = /배민|쿠팡|요기|땡겨/.test(next.channel) ? "배달 매출" : "매장 매출"; }
    else { next.channel = undefined; next.category = input.category?.trim() || prev.category || "기타"; }
    merge([next]);
    return true;
  }, [meta.mode, merge, records, toast, callFailed]);

  const remove = useCallback(async (id: string | string[]) => {
    const ids = Array.isArray(id) ? id : [id];
    if (meta.mode === "live") {
      try {
        const res = await thRemove(ids);
        if (!res.ok) { toast(res.error, true); return false; }
      } catch (e) { callFailed("삭제", e); return false; }
    }
    setRecords((prev) => prev.filter((r) => !ids.includes(r.id)));
    return true;
  }, [meta.mode, toast, callFailed]);

  const importRows = useCallback(async (batch: AnyRecord, rows: AnyRecord[]) => {
    if (meta.mode === "live") {
      try {
        const res = await thImport(batch, rows);
        if (!res.ok) { toast(res.error, true); return null; }
        merge(res.data.saved);
        return { saved: res.data.saved.length - 1, skipped: res.data.skipped };
      } catch (e) { callFailed("가져오기", e); return null; }
    }
    const have = new Set(records.map((p) => p.dedupKey).filter(Boolean));
    const fresh = rows.filter((x) => !x.dedupKey || !have.has(x.dedupKey));
    const main = (list: AnyRecord[]) => list.filter((r) => r.kind !== "menusale" || (batch as { target?: string }).target === "menusale").length;
    setRecords((prev) => [...prev, ...fresh, { ...batch, count: main(fresh), skipped: main(rows) - main(fresh) } as AnyRecord]);
    return { saved: fresh.length, skipped: rows.length - fresh.length };
  }, [meta.mode, merge, toast, records, callFailed]);

  const undoBatch = useCallback(async (batchId: string) => {
    if (meta.mode === "live") {
      try {
        const res = await thUndoBatch(batchId);
        if (!res.ok) { toast(res.error, true); return false; }
      } catch (e) { callFailed("되돌리기", e); return false; }
    }
    setRecords((prev) => prev.filter((r) => r.batchId !== batchId || r.kind === "batch").map((r) => (r.id === batchId ? ({ ...r, undone: true } as AnyRecord) : r)));
    return true;
  }, [meta.mode, toast, callFailed]);

  // 사업자등록증으로 새 매장 등록: 실제 모드에서는 서버에 설정 기록을 만들고, 체험 모드에서는 이 탭 안에서만 만든다(새로고침하면 사라짐).
  const createStore = useCallback(async (input: BizCertCreateInput): Promise<{ ok: true; storeId: StoreId } | { ok: false; error: string }> => {
    if (meta.mode === "live") {
      let res: Awaited<ReturnType<typeof thCreateStore>>;
      try { res = await thCreateStore(input); } catch (e) { callFailed("매장 등록", e); return { ok: false, error: "매장을 등록하지 못했습니다." }; }
      if (!res.ok) { toast(res.error, true); return { ok: false, error: res.error }; }
      const { storeId, settings, store } = res.data;
      registerStoreDef(store);
      merge([settings]);
      setMeta((m) => ({ ...m, stores: m.stores.includes(storeId) ? m.stores : [...m.stores, storeId] }));
      setScope(storeId);
      return { ok: true, storeId };
    }
    const storeId = `store-${Math.random().toString(36).slice(2, 10)}` as StoreId;
    const accountType = input.accountType === "franchise_hq" ? "franchise_hq" : "store_owner";
    const brandName = (input.brandName ?? "").trim();
    const settings: StoreSettings = {
      ...defaultSettings(storeId),
      id: `settings-${storeId}`, kind: "settings", storeId,
      storeName: accountType === "franchise_hq" ? `${brandName || input.name.trim()} 본사` : input.name.trim(),
      bizNo: input.bizNo, ceo: input.ceo, address: input.address,
      bizType: input.bizType, bizItem: input.bizItem, openDate: input.openDate,
      expenseCategories: input.expenseCategories,
      categoryPreset: input.categoryPreset, categoryPresetLabel: input.categoryPresetLabel,
      customStore: true, onboardedAt: new Date().toISOString(), accountType,
      brandName: brandName || (accountType === "franchise_hq" ? input.name.trim() : undefined),
    };
    registerStoreDef(storeDefFromSettings(settings));
    merge([settings]);
    setMeta((m) => ({ ...m, stores: [...m.stores, storeId] }));
    setScope(storeId);
    return { ok: true, storeId };
  }, [meta.mode, merge, setScope, toast, callFailed]);

  const storeIds = useMemo(() => (scope === "all" || !meta.stores.includes(scope) ? meta.stores : [scope]), [scope, meta.stores]);
  // 체험 모드는 예시(샘플) 데이터라 모든 화면을 볼 수 있게 한다(실제 장부 아님).
  // 실사용은 서버가 내려 준 ledger(대표이거나, 대표가 장부 권한을 켜 준 매니저)로 장부 권한을 정한다.
  const can = useMemo<Can>(() => (meta.mode === "demo" ? { staff: true, settings: true, members: false, ledger: true } : { ...canOf(meta.role), ledger: meta.ledger }), [meta.mode, meta.role, meta.ledger]);
  const byKind = useMemo(() => { const m = new Map<Kind, AnyRecord[]>(); for (const r of records) { const a = m.get(r.kind); if (a) a.push(r); else m.set(r.kind, [r]); } return m; }, [records]);
  const all = useCallback(<T extends AnyRecord>(kind: T["kind"]) => (byKind.get(kind) ?? []) as T[], [byKind]);
  const of = useCallback(<T extends AnyRecord>(kind: T["kind"]) => ((byKind.get(kind) ?? []) as T[]).filter((r) => storeIds.includes(r.storeId)), [byKind, storeIds]);
  const settings = useCallback((s: StoreId) => mergeSettings(s, (byKind.get("settings") ?? []).find((r) => r.storeId === s) as StoreSettings | undefined), [byKind]);

  const value: Ctx = { ...meta, can, records, of, all, scope, setScope, storeIds, today, settings, save, updateTx, remove, importRows, undoBatch, createStore, merge, toast };
  return (
    <C.Provider value={value}>
      {children}
      {msg && <div className={`th-toast${msg.bad ? " bad" : ""}`} role="status">{msg.text}</div>}
    </C.Provider>
  );
}

export function useTh(): Ctx {
  const c = useContext(C);
  if (!c) throw new Error("ThProvider 밖에서 useTh를 썼습니다.");
  return c;
}
