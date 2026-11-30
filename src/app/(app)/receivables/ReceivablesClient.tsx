"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DbSetupNotice } from "@/components/DbSetupNotice";
import { createReceivable, updateReceivable, deleteReceivable, settleReceivable, addReceipt, issueTaxInvoice, type ReceivableInput, type TaxFields } from "./actions";
import { SUPPLIERS, TAX_TYPES, INVOICE_KINDS, supplyOf, vatOf } from "@/lib/taxInvoice";
import FolderHistoryButton from "@/components/FolderHistoryButton";

export interface Receivable extends ReceivableInput {
  id: string;
  settledAt?: string;
}

const SETTLE_SQL = `alter table public.receivables add column if not exists settled_at timestamptz;`;

// supabase/migrations/0097_tax_invoice_ledger.sql 과 같은 내용
const TAX_SQL = `alter table public.vendors add column if not exists biz_type text;
alter table public.vendors add column if not exists biz_item text;
alter table public.vendors add column if not exists tax_email text;
alter table public.receivables add column if not exists supplier text check (supplier is null or supplier in ('운호컴퍼니','뷰티밤'));
alter table public.receivables add column if not exists vendor_id uuid references public.vendors(id) on delete set null;
alter table public.receivables add column if not exists supply_date date;
alter table public.receivables add column if not exists quantity numeric;
alter table public.receivables add column if not exists unit_price bigint;
alter table public.receivables add column if not exists supply_amount bigint;
alter table public.receivables add column if not exists tax_type text not null default '과세' check (tax_type in ('과세','영세','면세'));
alter table public.receivables add column if not exists invoice_kind text not null default '청구' check (invoice_kind in ('청구','영수'));
alter table public.receivables add column if not exists invoice_no text;
alter table public.receivables add column if not exists invoice_issued_at date;
create index if not exists receivables_supply_date_idx on public.receivables(supply_date);
create index if not exists receivables_vendor_idx on public.receivables(vendor_id);`;

const emptyTax = (): TaxFields => ({
  supplier: "", vendorId: "", supplyDate: "", quantity: null, unitPrice: null, supplyAmount: null,
  taxType: "과세", invoiceKind: "청구", invoiceNo: "", invoiceIssuedAt: "",
});

type VendorOpt = { id: string; name: string };

const SETUP_SQL = `create table if not exists public.receivables (
  id uuid primary key default gen_random_uuid(),
  counterparty text not null, item text,
  billed bigint not null default 0, received bigint not null default 0,
  bill_date date, due_date date, note text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists receivables_due_idx on public.receivables(due_date);
alter table public.receivables enable row level security;
drop policy if exists receivables_all on public.receivables;
create policy receivables_all on public.receivables for all to authenticated
  using (public.current_app_role() in ('owner','staff'))
  with check (public.current_app_role() in ('owner','staff'));`;

const won = (n: number) => (n ? n.toLocaleString("ko-KR") : "-");
const empty = (): Receivable => ({ id: "", counterparty: "", item: "", billed: 0, received: 0, billDate: "", dueDate: "", note: "" });

// 상태 파생: 완료 / 부분입금 / 지연 / 미수
function statusOf(r: Receivable, today: string): { label: string; color: string } {
  const outstanding = r.billed - r.received;
  if (outstanding <= 0 && r.billed > 0) return { label: "완료", color: "var(--ok, #16a34a)" };
  if (r.dueDate && r.dueDate < today && outstanding > 0) return { label: "지연", color: "var(--owner, #b91c1c)" };
  if (r.received > 0) return { label: "부분입금", color: "var(--accent)" };
  return { label: "미수", color: "var(--ink-2)" };
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "9px 11px",
  border: "1px solid var(--line-2)",
  borderRadius: "var(--radius)",
  background: "var(--surface)",
  color: "var(--ink)",
};

export type PopbillState = { ready: boolean; isTest: boolean } | null;

export default function ReceivablesClient({ rows, dbReady, today, settleReady, taxReady = false, vendors = [], popbill = null }: { rows: Receivable[]; dbReady: boolean; today: string; settleReady?: boolean; taxReady?: boolean; vendors?: VendorOpt[]; popbill?: PopbillState }) {
  return dbReady ? (
    <Board rows={rows} today={today} settleReady={settleReady} taxReady={taxReady} vendors={vendors} popbill={popbill} />
  ) : (
    <>
      <div className="page-head">
        <h1 style={{ margin: 0 }}>미수금 내역</h1>
      </div>
      <DbSetupNotice title="미수금 내역" sql={SETUP_SQL} />
    </>
  );
}

function Board({ rows, today, settleReady, taxReady, vendors, popbill = null }: { rows: Receivable[]; today: string; settleReady?: boolean; taxReady: boolean; vendors: VendorOpt[]; popbill?: PopbillState }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [q, setQ] = useState("");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [edit, setEdit] = useState<Receivable | null>(null);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState("");
  const [receiptFor, setReceiptFor] = useState<string | null>(null);
  const [receiptVal, setReceiptVal] = useState("");

  const run = (p: Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const r = await p;
      if (!r.ok) setErr(r.error ?? "오류가 발생했습니다.");
      else {
        setErr("");
        router.refresh();
      }
    });

  const submitReceipt = (id: string) => {
    const won = Math.round((Number(receiptVal) || 0) * 10000);
    if (won <= 0) { setReceiptFor(null); return; }
    run(addReceipt(id, won));
    setReceiptFor(null);
    setReceiptVal("");
  };

  const activeRows = useMemo(() => rows.filter((r) => !r.settledAt), [rows]);
  const settledRows = useMemo(() => rows.filter((r) => !!r.settledAt), [rows]);

  const list = useMemo(
    () =>
      activeRows.filter((r) => {
        const outstanding = r.billed - r.received;
        if (onlyOpen && outstanding <= 0) return false;
        return !q || (r.counterparty + r.item + r.note).toLowerCase().includes(q.toLowerCase());
      }),
    [activeRows, q, onlyOpen]
  );

  const totalBilled = activeRows.reduce((s, r) => s + r.billed, 0);
  const totalReceived = activeRows.reduce((s, r) => s + r.received, 0);
  const totalOutstanding = totalBilled - totalReceived;
  const overdue = activeRows.reduce((s, r) => s + (r.dueDate && r.dueDate < today ? Math.max(0, r.billed - r.received) : 0), 0);

  return (
    <div>
      <div className="page-head" style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ margin: 0 }}>미수금 내역</h1>
          <p className="muted" style={{ margin: "2px 0 0", fontSize: 13 }}>
            거래처 {rows.length}건 · <span style={{ color: "var(--ok, #16a34a)" }}>DB 공유</span>
            {pending ? " · 저장 중…" : ""}
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <FolderHistoryButton entity="receivables" label="미수금" />
          <button className="btn" onClick={() => { setEdit(null); setOpen(true); }} style={{ background: "var(--accent)", color: "var(--accent-ink)", borderColor: "var(--accent)" }}>+ 미수금 추가</button>
        </div>
      </div>

      {err && <div className="card" style={{ padding: 10, marginBottom: 12, color: "var(--owner, #b91c1c)", background: "var(--owner-bg, #fef2f2)" }}>{err}</div>}

      {!settleReady && (
        <div style={{ marginBottom: 14 }}>
          <DbSetupNotice title="수금완료 기능 (완료 처리·완료함으로 이동)" sql={SETTLE_SQL} />
        </div>
      )}

      {settleReady && !taxReady && (
        <div style={{ marginBottom: 14 }}>
          <DbSetupNotice title="세금계산서 항목 (공급자 법인·매출처·공급일·공급가액·승인번호)" sql={TAX_SQL} />
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, marginBottom: 16 }}>
        <Stat label="총 청구액" value={won(totalBilled)} />
        <Stat label="총 입금액" value={won(totalReceived)} />
        <Stat label="미수금 잔액" value={won(totalOutstanding)} accent />
        <Stat label="연체(예정일 경과)" value={won(overdue)} danger />
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap", alignItems: "center" }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="거래처·항목 검색…" style={{ ...inputStyle, maxWidth: 260 }} />
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--ink-2)" }}>
          <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> 미수 잔액만
        </label>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <table className="tbl-stack" style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 880 }}>
          <thead>
            <tr style={{ textAlign: "left", color: "var(--ink-2)" }}>
              <th style={th}>거래처</th>
              <th style={th}>항목</th>
              <th style={{ ...th, textAlign: "right" }}>청구액</th>
              <th style={{ ...th, textAlign: "right" }}>입금액</th>
              <th style={{ ...th, textAlign: "right" }}>미수금</th>
              <th style={th}>청구일</th>
              <th style={th}>입금예정</th>
              <th style={th}>상태</th>
              {taxReady && <th style={th}>계산서</th>}
              <th style={th}></th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 && (
              <tr><td colSpan={taxReady ? 10 : 9} className="muted" style={{ padding: 24, textAlign: "center" }}>내역이 없습니다. ‘+ 미수금 추가’로 등록하세요.</td></tr>
            )}
            {list.map((r) => {
              const outstanding = r.billed - r.received;
              const st = statusOf(r, today);
              return (
                <tr key={r.id} style={{ borderTop: "1px solid var(--line)" }}>
                  <td data-label="거래처" style={{ ...td, fontWeight: 600 }}>{r.counterparty}</td>
                  <td data-label="항목" style={{ ...td, color: "var(--ink-2)", maxWidth: 200 }}>{r.item || "-"}</td>
                  <td data-label="청구액" style={{ ...td, textAlign: "right" }}>{won(r.billed)}</td>
                  <td data-label="입금액" style={{ ...td, textAlign: "right" }}>{won(r.received)}</td>
                  <td data-label="미수금" style={{ ...td, textAlign: "right", fontWeight: 700, color: outstanding > 0 ? "var(--owner, #b91c1c)" : "var(--ink-2)" }}>{won(outstanding)}</td>
                  <td data-label="청구일" style={{ ...td, whiteSpace: "nowrap", color: "var(--ink-2)" }}>{r.billDate || "-"}</td>
                  <td data-label="입금예정" style={{ ...td, whiteSpace: "nowrap", color: st.label === "지연" ? "var(--owner, #b91c1c)" : "var(--ink-2)" }}>{r.dueDate || "-"}</td>
                  <td data-label="상태" style={{ ...td, whiteSpace: "nowrap", fontWeight: 700, color: st.color }}>{st.label}</td>
                  {taxReady && <td data-label="계산서" style={{ ...td, whiteSpace: "nowrap", fontSize: 12.5 }}><InvoiceBadge t={r.tax} />{popbill?.ready && r.tax?.supplier && !r.tax.invoiceNo && <IssueButton id={r.id} isTest={popbill.isTest} label={`${r.counterparty} · ${r.item || ""}`} />}</td>}
                  <td data-label="관리" style={{ ...td, whiteSpace: "nowrap" }}>
                    {receiptFor === r.id ? (
                      <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                        <input
                          type="number"
                          step="0.1"
                          autoFocus
                          value={receiptVal}
                          onChange={(e) => setReceiptVal(e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Enter") submitReceipt(r.id); if (e.key === "Escape") setReceiptFor(null); }}
                          placeholder="만원"
                          style={{ ...inputStyle, width: 80, padding: "4px 6px" }}
                        />
                        <button className="btn" style={{ ...smBtn, background: "var(--accent)", color: "var(--accent-ink)", borderColor: "var(--accent)" }} disabled={pending} onClick={() => submitReceipt(r.id)}>확인</button>
                        <button className="btn" style={smBtn} onClick={() => setReceiptFor(null)}>취소</button>
                      </span>
                    ) : (
                      <>
                        <button className="btn" style={{ ...smBtn, background: "var(--accent)", color: "var(--accent-ink)", borderColor: "var(--accent)" }} disabled={pending} onClick={() => { setReceiptFor(r.id); setReceiptVal(""); }} title="일부 금액 수금 기재">부분수금</button>{" "}
                        {settleReady && (
                          <button className="btn" style={{ ...smBtn, background: "var(--ok, #16a34a)", color: "#fff", borderColor: "var(--ok, #16a34a)" }} disabled={pending} onClick={() => run(settleReceivable(r.id, true))}>수금완료</button>
                        )}{" "}
                        <button className="btn" style={smBtn} onClick={() => { setEdit(r); setOpen(true); }}>수정</button>{" "}
                        <button className="btn" style={{ ...smBtn, color: "var(--owner, #b91c1c)" }} disabled={pending} onClick={() => { if (confirm("삭제할까요?")) run(deleteReceivable(r.id)); }}>삭제</button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 수금완료 섹션 */}
      {settledRows.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <button className="btn" onClick={() => setShowDone((v) => !v)} style={{ marginBottom: 10 }}>
            {showDone ? "▼" : "▶"} 수금완료 ({settledRows.length})
          </button>
          {showDone && (
            <div className="card" style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, minWidth: 720 }}>
                <thead>
                  <tr style={{ textAlign: "left", color: "var(--ink-2)" }}>
                    <th style={th}>거래처</th>
                    <th style={th}>항목</th>
                    <th style={{ ...th, textAlign: "right" }}>입금액</th>
                    <th style={th}>완료일</th>
                    <th style={th}></th>
                  </tr>
                </thead>
                <tbody>
                  {settledRows.map((r) => (
                    <tr key={r.id} style={{ borderTop: "1px solid var(--line)", opacity: 0.8 }}>
                      <td style={{ ...td, fontWeight: 600, textDecoration: "line-through" }}>{r.counterparty}</td>
                      <td style={{ ...td, color: "var(--ink-2)" }}>{r.item || "-"}</td>
                      <td style={{ ...td, textAlign: "right" }}>{won(r.received || r.billed)}</td>
                      <td style={{ ...td, whiteSpace: "nowrap", color: "var(--ink-2)" }}>{(r.settledAt || "").slice(0, 10) || "-"}</td>
                      <td style={{ ...td, whiteSpace: "nowrap" }}>
                        <button className="btn" style={smBtn} disabled={pending} onClick={() => run(settleReceivable(r.id, false))}>되돌리기</button>{" "}
                        <button className="btn" style={{ ...smBtn, color: "var(--owner, #b91c1c)" }} disabled={pending} onClick={() => { if (confirm("삭제할까요?")) run(deleteReceivable(r.id)); }}>삭제</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {open && (
        <ReceivableModal
          initial={edit}
          today={today}
          taxReady={taxReady}
          vendors={vendors}
          pending={pending}
          onClose={() => setOpen(false)}
          onSave={(r) => {
            const { id, settledAt: _s, ...inp } = r;
            if (!taxReady) delete inp.tax;
            run(id ? updateReceivable(id, inp) : createReceivable(inp));
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

function Stat({ label, value, accent, danger }: { label: string; value: string; accent?: boolean; danger?: boolean }) {
  return (
    <div className="card" style={{ padding: "12px 14px" }}>
      <div className="muted" style={{ fontSize: 12 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2, color: danger ? "var(--owner, #b91c1c)" : accent ? "var(--accent)" : "var(--ink)" }}>{value}</div>
    </div>
  );
}

// 팝빌 즉시 발행 버튼(대표 전용으로 서버에서 내려줄 때만 보인다)
function IssueButton({ id, isTest, label }: { id: string; isTest: boolean; label: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", gap: 2, marginLeft: 6, verticalAlign: "middle" }}>
      <button
        className="btn sm primary"
        disabled={pending}
        onClick={() => {
          if (!confirm(`${isTest ? "[테스트] " : ""}${label}\n이 건의 전자세금계산서를 ${isTest ? "팝빌 테스트베드에" : "국세청에"} 발행할까요?`)) return;
          start(async () => {
            const r = await issueTaxInvoice(id);
            setMsg({ ok: r.ok, text: r.message });
          });
        }}
      >{pending ? "발행 중…" : isTest ? "테스트 발행" : "계산서 발행"}</button>
      {msg && <span style={{ fontSize: 11.5, whiteSpace: "normal", maxWidth: 260, color: msg.ok ? "var(--ok)" : "var(--owner)" }}>{msg.text}</span>}
    </span>
  );
}

// 세금계산서 발행 상태: 승인번호 있으면 발행, 공급자 지정됐으면 미발행, 아니면 대상 아님
function InvoiceBadge({ t }: { t?: TaxFields }) {
  if (!t || !t.supplier) return <span className="muted">-</span>;
  if (t.invoiceNo) return <span style={{ color: "var(--ok, #16a34a)", fontWeight: 600 }} title={`승인번호 ${t.invoiceNo}`}>발행 {t.invoiceIssuedAt?.slice(5) || ""}</span>;
  if (t.taxType === "면세") return <span style={{ color: "var(--ink-2)" }}>{t.supplier} · 면세계산서</span>;
  return <span style={{ color: "var(--accent)", fontWeight: 600 }}>{t.supplier} · 미발행</span>;
}

function ReceivableModal({ initial, today, pending, taxReady, vendors, onClose, onSave }: { initial: Receivable | null; today: string; pending: boolean; taxReady: boolean; vendors: VendorOpt[]; onClose: () => void; onSave: (r: Receivable) => void }) {
  const [f, setF] = useState<Receivable>(() => {
    const base = initial ?? { ...empty(), billDate: today };
    return taxReady ? { ...base, tax: base.tax ?? emptyTax() } : base;
  });
  const set = (k: keyof Receivable, v: any) => setF((p) => ({ ...p, [k]: v }));
  const t = f.tax;
  const setT = (k: keyof TaxFields, v: any) => setF((p) => ({ ...p, tax: { ...(p.tax ?? emptyTax()), [k]: v } }));
  const numOrNull = (v: string) => (v === "" ? null : Number(v));
  const supply = t ? supplyOf({ supplyAmount: t.supplyAmount, quantity: t.quantity, unitPrice: t.unitPrice }) : null;
  const vat = supply != null && t ? vatOf(supply, t.taxType) : 0;
  const outstanding = (Number(f.billed) || 0) - (Number(f.received) || 0);
  return (
    <div onMouseDown={onClose} style={backdrop}>
      <div className="card" onMouseDown={(e) => e.stopPropagation()} style={{ padding: 20, width: "100%", maxWidth: taxReady ? 640 : 480, maxHeight: "90vh", overflowY: "auto" }}>
        <h3 style={{ marginTop: 0 }}>{initial ? "미수금 수정" : "미수금 추가"}</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <Field label="거래처"><input style={inputStyle} value={f.counterparty} onChange={(e) => set("counterparty", e.target.value)} /></Field>
          <Field label="항목/내용"><input style={inputStyle} value={f.item} onChange={(e) => set("item", e.target.value)} /></Field>
          <Field label="청구액(만원)"><input type="number" step="0.1" style={inputStyle} value={f.billed ? f.billed / 10000 : ""} placeholder="0" onChange={(e) => set("billed", e.target.value === "" ? 0 : Math.round(Number(e.target.value) * 10000))} /></Field>
          <Field label="입금액(만원)"><input type="number" step="0.1" style={inputStyle} value={f.received ? f.received / 10000 : ""} placeholder="0" onChange={(e) => set("received", e.target.value === "" ? 0 : Math.round(Number(e.target.value) * 10000))} /></Field>
          <Field label="청구일"><input type="date" style={inputStyle} value={f.billDate} onChange={(e) => set("billDate", e.target.value)} /></Field>
          <Field label="입금예정일"><input type="date" style={inputStyle} value={f.dueDate} onChange={(e) => set("dueDate", e.target.value)} /></Field>
          <div style={{ gridColumn: "1 / -1" }}>
            <Field label="비고"><textarea rows={2} style={{ ...inputStyle, resize: "vertical" }} value={f.note} onChange={(e) => set("note", e.target.value)} /></Field>
          </div>
        </div>
        {t && (
          <fieldset style={{ border: "1px solid var(--line-2)", borderRadius: "var(--radius)", padding: "10px 12px 12px", marginTop: 14 }}>
            <legend style={{ fontSize: 12.5, fontWeight: 700, padding: "0 4px" }}>세금계산서 (매출)</legend>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <Field label="공급자 법인">
                <select style={inputStyle} value={t.supplier} onChange={(e) => setT("supplier", e.target.value)}>
                  <option value="">(발행 대상 아님)</option>
                  {SUPPLIERS.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </Field>
              <Field label="매출처(거래처 목록)">
                <select style={inputStyle} value={t.vendorId} onChange={(e) => {
                  const id = e.target.value;
                  setT("vendorId", id);
                  const v = vendors.find((x) => x.id === id);
                  if (v && !f.counterparty.trim()) set("counterparty", v.name);
                }}>
                  <option value="">(선택)</option>
                  {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
              </Field>
              <Field label="공급일(작성일자)"><input type="date" style={inputStyle} value={t.supplyDate} onChange={(e) => setT("supplyDate", e.target.value)} /></Field>
              <Field label="과세유형 / 영수·청구">
                <div style={{ display: "flex", gap: 6 }}>
                  <select style={inputStyle} value={t.taxType} onChange={(e) => setT("taxType", e.target.value)}>
                    {TAX_TYPES.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                  <select style={inputStyle} value={t.invoiceKind} onChange={(e) => setT("invoiceKind", e.target.value)}>
                    {INVOICE_KINDS.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                </div>
              </Field>
              <Field label="수량"><input type="number" style={inputStyle} value={t.quantity ?? ""} onChange={(e) => setT("quantity", numOrNull(e.target.value))} /></Field>
              <Field label="단가(원)"><input type="number" style={inputStyle} value={t.unitPrice ?? ""} onChange={(e) => setT("unitPrice", numOrNull(e.target.value))} /></Field>
              <Field label="공급가액(원, 비우면 수량×단가)"><input type="number" style={inputStyle} value={t.supplyAmount ?? ""} placeholder={supply != null ? String(supply) : ""} onChange={(e) => setT("supplyAmount", numOrNull(e.target.value))} /></Field>
              <Field label="세액 / 합계">
                <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, minHeight: 38 }}>
                  <span>{supply != null ? `${vat.toLocaleString("ko-KR")} / ${(supply + vat).toLocaleString("ko-KR")}원` : "-"}</span>
                  {supply != null && f.billed !== supply + vat && (
                    <button type="button" className="btn" style={smBtn} onClick={() => set("billed", supply + vat)}>청구액에 반영</button>
                  )}
                </div>
              </Field>
              <Field label="승인번호(발행 후)"><input style={inputStyle} value={t.invoiceNo} onChange={(e) => setT("invoiceNo", e.target.value)} /></Field>
              <Field label="발행일"><input type="date" style={inputStyle} value={t.invoiceIssuedAt} onChange={(e) => setT("invoiceIssuedAt", e.target.value)} /></Field>
            </div>
            <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>
              한 건 = 품목 1개. 공급자·매출처·공급일·공급가액이 있으면 경리 에이전트가 월별 발행 대상으로 자동 수집합니다. 매출처 사업자정보는 거래처·발주 화면에서 입력하세요.
            </div>
          </fieldset>
        )}
        <div className="muted" style={{ fontSize: 13, marginTop: 12 }}>
          미수금 잔액 <b style={{ color: outstanding > 0 ? "var(--owner, #b91c1c)" : "var(--ink)" }}>{won(outstanding)}원</b> · 금액은 만원 단위 입력(예: 100 = 100만원)
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
          <button className="btn" onClick={onClose}>취소</button>
          <button className="btn" disabled={!f.counterparty.trim() || pending} onClick={() => onSave(f)} style={{ background: "var(--accent)", color: "var(--accent-ink)", borderColor: "var(--accent)" }}>저장</button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "block" }}>
      <span style={{ display: "block", fontSize: 12, color: "var(--ink-2)", marginBottom: 4, fontWeight: 600 }}>{label}</span>
      {children}
    </label>
  );
}

const th: React.CSSProperties = { padding: "10px 12px", fontSize: 11.5, textTransform: "uppercase", letterSpacing: "0.03em", fontWeight: 700 };
const td: React.CSSProperties = { padding: "10px 12px", verticalAlign: "top" };
const smBtn: React.CSSProperties = { padding: "3px 9px", fontSize: 12 };
const backdrop: React.CSSProperties = { position: "fixed", inset: 0, background: "rgba(16,20,24,0.5)", display: "grid", placeItems: "center", zIndex: 100, padding: 20 };
