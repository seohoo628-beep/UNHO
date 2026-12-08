"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { AnyRecord, Kind, Mode, Role, StoreId, StoreSettings } from "./types";
import { STORE_IDS, defaultSettings } from "./stores";
import { buildSeed } from "./seed";
import { todayKst } from "./finance";
import { thBootstrap, thImport, thRemove, thSave, thUndoBatch } from "../server/actions";

type Scope = StoreId | "all";
interface Ctx {
  ready: boolean; mode: Mode; role: Role; userName: string; dbReady: boolean; ai: boolean; sms: boolean;
  records: AnyRecord[];
  of: <T extends AnyRecord>(kind: T["kind"]) => T[]; // 현재 매장 범위
  all: <T extends AnyRecord>(kind: T["kind"]) => T[]; // 전체 매장
  scope: Scope; setScope: (s: Scope) => void; storeIds: StoreId[];
  today: string;
  settings: (s: StoreId) => StoreSettings;
  save: (r: AnyRecord | AnyRecord[]) => Promise<boolean>;
  remove: (id: string | string[]) => Promise<boolean>;
  importRows: (batch: AnyRecord, rows: AnyRecord[]) => Promise<{ saved: number; skipped: number } | null>;
  undoBatch: (batchId: string) => Promise<boolean>;
  merge: (r: AnyRecord[]) => void;
  toast: (msg: string, bad?: boolean) => void;
}

const C = createContext<Ctx | null>(null);
export const uid = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function ThProvider({ children }: { children: React.ReactNode }) {
  const [records, setRecords] = useState<AnyRecord[]>([]);
  const [meta, setMeta] = useState({ ready: false, mode: "demo" as Mode, role: "guest" as Role, userName: "게스트", dbReady: true, ai: false, sms: false });
  const [scope, setScopeState] = useState<Scope>("all");
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const today = useMemo(() => todayKst(), []);

  useEffect(() => {
    let alive = true;
    thBootstrap().then((b) => {
      if (!alive) return;
      setRecords(b.mode === "demo" ? buildSeed(today) : b.records);
      setMeta({ ready: true, mode: b.mode, role: b.role, userName: b.name, dbReady: b.dbReady, ai: b.ai, sms: b.sms });
    }).catch(() => { if (alive) { setRecords(buildSeed(today)); setMeta((m) => ({ ...m, ready: true })); } });
    try { const s = localStorage.getItem("th-scope") as Scope | null; if (s && (s === "all" || STORE_IDS.includes(s))) setScopeState(s); } catch { /* 무시 */ }
    return () => { alive = false; };
  }, [today]);

  const toast = useCallback((text: string, bad = false) => { setMsg({ text, bad }); setTimeout(() => setMsg(null), 3200); }, []);
  const setScope = useCallback((s: Scope) => { setScopeState(s); try { localStorage.setItem("th-scope", s); } catch { /* 무시 */ } }, []);
  const merge = useCallback((list: AnyRecord[]) => setRecords((prev) => { const ids = new Set(list.map((r) => r.id)); return [...prev.filter((r) => !ids.has(r.id)), ...list]; }), []);

  const save = useCallback(async (r: AnyRecord | AnyRecord[]) => {
    const list = Array.isArray(r) ? r : [r];
    if (meta.mode === "live") {
      const res = await thSave(list);
      if (!res.ok) { toast(res.error, true); return false; }
    }
    merge(list);
    return true;
  }, [meta.mode, merge, toast]);

  const remove = useCallback(async (id: string | string[]) => {
    const ids = Array.isArray(id) ? id : [id];
    if (meta.mode === "live") {
      const res = await thRemove(ids);
      if (!res.ok) { toast(res.error, true); return false; }
    }
    setRecords((prev) => prev.filter((r) => !ids.includes(r.id)));
    return true;
  }, [meta.mode, toast]);

  const importRows = useCallback(async (batch: AnyRecord, rows: AnyRecord[]) => {
    if (meta.mode === "live") {
      const res = await thImport(batch, rows);
      if (!res.ok) { toast(res.error, true); return null; }
      merge(res.data.saved);
      return { saved: res.data.saved.length - 1, skipped: res.data.skipped };
    }
    const have = new Set(records.map((p) => p.dedupKey).filter(Boolean));
    const fresh = rows.filter((x) => !x.dedupKey || !have.has(x.dedupKey));
    const main = (list: AnyRecord[]) => list.filter((r) => r.kind !== "menusale" || (batch as { target?: string }).target === "menusale").length;
    setRecords((prev) => [...prev, ...fresh, { ...batch, count: main(fresh), skipped: main(rows) - main(fresh) } as AnyRecord]);
    return { saved: fresh.length, skipped: rows.length - fresh.length };
  }, [meta.mode, merge, toast, records]);

  const undoBatch = useCallback(async (batchId: string) => {
    if (meta.mode === "live") {
      const res = await thUndoBatch(batchId);
      if (!res.ok) { toast(res.error, true); return false; }
    }
    setRecords((prev) => prev.filter((r) => r.batchId !== batchId || r.kind === "batch").map((r) => (r.id === batchId ? ({ ...r, undone: true } as AnyRecord) : r)));
    return true;
  }, [meta.mode, toast]);

  const storeIds = useMemo(() => (scope === "all" ? STORE_IDS : [scope]), [scope]);
  const byKind = useMemo(() => { const m = new Map<Kind, AnyRecord[]>(); for (const r of records) { const a = m.get(r.kind); if (a) a.push(r); else m.set(r.kind, [r]); } return m; }, [records]);
  const all = useCallback(<T extends AnyRecord>(kind: T["kind"]) => (byKind.get(kind) ?? []) as T[], [byKind]);
  const of = useCallback(<T extends AnyRecord>(kind: T["kind"]) => ((byKind.get(kind) ?? []) as T[]).filter((r) => storeIds.includes(r.storeId)), [byKind, storeIds]);
  const settings = useCallback((s: StoreId) => ({ ...defaultSettings(s), ...((byKind.get("settings") ?? []).find((r) => r.storeId === s) as StoreSettings | undefined) }), [byKind]);

  const value: Ctx = { ...meta, records, of, all, scope, setScope, storeIds, today, settings, save, remove, importRows, undoBatch, merge, toast };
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
