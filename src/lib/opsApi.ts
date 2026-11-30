/**
 * 채팅 연동(/api/ops)이 할 수 있는 일. 세금계산서 · CS · 출고 · 발주 · 재고.
 * 되돌릴 수 없는 일(계산서 발행)은 '작성 → 점검 → 발행' 세 단계로 나눠, 대화에서 대표가 확인한 뒤에만 발행한다.
 * db 는 최소 계약만 요구한다 — 규칙을 단위 테스트로 잠근다.
 */
import { normalizeItems, totalsOf } from "@/lib/docs";
import { seoulToday } from "@/lib/time";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Db = { from(table: string): any };
export type OpsResult = { ok: boolean; error?: string; [k: string]: unknown };
type P = Record<string, unknown>;

const str = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());
const numOrNull = (v: unknown) => { const n = Number(String(v ?? "").replace(/,/g, "")); return v === "" || v == null || !Number.isFinite(n) ? null : n; };
const dateOr = (v: unknown, d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : d);
const lim = (v: unknown, d = 30) => Math.min(Math.max(Number(v) || d, 1), 200);
// 감사 로그는 쓸 때만 불러온다(서버 전용 모듈이라 단위 테스트에서 이 파일을 읽을 수 있게).
const audit = async (action: "created" | "updated" | "deleted", entity: string, label: string) => {
  try {
    const { logAudit } = await import("@/lib/audit");
    await logAudit({ actorId: null, actorName: "Claude 채팅", action, entity, label } as any);
  } catch { /* 기록 실패는 본 작업을 막지 않는다 */ }
};

export const OPS_ACTIONS = [
  "help", "vendor.find",
  "invoice.list", "invoice.create", "invoice.check", "invoice.issue", "invoice.cancel",
  "cs.list", "cs.add", "cs.answer",
  "shipment.list", "shipment.add",
  "po.list", "po.create", "po.update",
  "inventory.list",
] as const;

/** 거래처 이름으로 찾기(부분 일치). 계산서·발주에서 상호만 말해도 사업자 정보를 채우는 데 쓴다. */
async function findVendors(db: Db, q: string) {
  const { data, error } = await db.from("vendors").select("id, name, kind, business_no, ceo, address, email, contact_name, phone, lead_time_days, moq").ilike("name", `%${q}%`).limit(10);
  if (error) throw error;
  return (data ?? []) as any[];
}

/** 발주번호: PO-YYMMDD-NN (그날 순번). */
export function nextPoNumber(date: string, existing: string[]): string {
  const base = `PO-${date.slice(2).replace(/-/g, "")}-`;
  const max = existing.filter((x) => x?.startsWith(base)).map((x) => Number(x.slice(base.length)) || 0).reduce((a, b) => Math.max(a, b), 0);
  return base + String(max + 1).padStart(2, "0");
}

export async function runOps(db: Db, action: string, p: P): Promise<OpsResult> {
  const today = seoulToday();
  switch (action) {
    case "help":
      return { ok: true, actions: OPS_ACTIONS };

    case "vendor.find": {
      if (!str(p.q)) return { ok: false, error: "q(거래처 이름)가 필요합니다." };
      return { ok: true, vendors: await findVendors(db, str(p.q)) };
    }

    /* ── 세금계산서 ─────────────────────────────────────────── */
    case "invoice.list": {
      let q = db.from("manual_tax_invoices").select("id, supplier, buyer_name, write_date, supply_total, tax_total, total, status, nts_confirm_num, issue_error").order("write_date", { ascending: false }).limit(lim(p.limit));
      if (str(p.status)) q = q.eq("status", str(p.status));
      const { data, error } = await q;
      if (error) throw error;
      return { ok: true, invoices: data ?? [] };
    }
    case "invoice.create": {
      const taxType = ["과세", "영세", "면세"].includes(str(p.taxType)) ? str(p.taxType) : "과세";
      const items = normalizeItems((Array.isArray(p.items) ? p.items : []) as any[], taxType);
      if (!items.length) return { ok: false, error: "품목(items: [{name, qty, unit_price} 또는 {name, supply}])이 필요합니다." };
      // 거래처에 등록돼 있으면 사업자 정보를 가져오고, 요청에 적힌 값이 있으면 그 값이 우선한다.
      let v: any = null;
      if (str(p.vendorId)) v = (await db.from("vendors").select("*").eq("id", str(p.vendorId)).maybeSingle()).data;
      else if (str(p.buyerName)) {
        const found = await findVendors(db, str(p.buyerName));
        const exact = found.filter((x) => x.name === str(p.buyerName));
        if (exact.length === 1) v = exact[0];
        else if (found.length > 1 && !str(p.buyerBizNo)) return { ok: false, error: "같은 이름의 거래처가 여러 곳입니다. vendorId 로 지정하세요.", candidates: found.map((x) => ({ id: x.id, name: x.name, business_no: x.business_no })) };
        else if (found.length === 1) v = found[0];
      }
      const buyerName = str(p.buyerName) || v?.name || "";
      if (!buyerName) return { ok: false, error: "buyerName(공급받는자 상호)이 필요합니다." };
      const t = totalsOf(items);
      const row = {
        supplier: str(p.supplier) === "뷰티밤" ? "뷰티밤" : "운호컴퍼니",
        vendor_id: v?.id ?? null,
        buyer_name: buyerName, buyer_biz_no: str(p.buyerBizNo) || v?.business_no || null, buyer_ceo: str(p.buyerCeo) || v?.ceo || null,
        buyer_address: str(p.buyerAddress) || v?.address || null, buyer_biz_type: str(p.buyerBizType) || null, buyer_biz_item: str(p.buyerBizItem) || null,
        buyer_email: str(p.buyerEmail) || v?.email || null,
        write_date: dateOr(p.writeDate, today), tax_type: taxType, purpose: str(p.purpose) === "영수" ? "영수" : "청구",
        items, supply_total: t.supply, tax_total: t.tax, total: t.total, note: str(p.note) || null,
      };
      const { data, error } = await db.from("manual_tax_invoices").insert(row).select("id").maybeSingle();
      if (error) throw error;
      const id = (data as any)?.id as string;
      const { checkManualInvoice } = await import("@/lib/manualInvoiceIssue");
      const check = await checkManualInvoice(db, id);
      await audit("created", "tax_invoice", `${buyerName} ${t.total.toLocaleString("ko-KR")}원 (작성)`);
      return { ok: true, id, invoice: row, readyToIssue: check.ok, missing: check.missing ?? [] };
    }
    case "invoice.check": {
      const { checkManualInvoice } = await import("@/lib/manualInvoiceIssue");
      const r = await checkManualInvoice(db, str(p.id));
      return { ...r, ok: true, readyToIssue: r.ok };
    }
    case "invoice.issue": {
      // 국세청으로 나가면 되돌릴 수 없다. 대화에서 대표가 금액·거래처를 확인했다는 표시가 있어야 한다.
      if (p.confirmed !== true) return { ok: false, error: "confirmed: true 가 필요합니다(대표 확인 후 발행)." };
      const { issueManualInvoiceWith } = await import("@/lib/manualInvoiceIssue");
      const r = await issueManualInvoiceWith(db, str(p.id), "채팅 발행");
      if (r.ok && !r.test) await audit("updated", "tax_invoice", `발행 ${r.confirm ?? ""}`);
      return { ...r, ...(r.ok ? {} : { error: r.message }) };
    }
    case "invoice.cancel": {
      const { error } = await db.from("manual_tax_invoices").update({ status: "취소", updated_at: new Date().toISOString() }).eq("id", str(p.id)).eq("status", "작성");
      if (error) throw error;
      return { ok: true, message: "작성 상태의 계산서를 취소했습니다(이미 발행된 건은 바뀌지 않습니다)." };
    }

    /* ── CS ─────────────────────────────────────────────────── */
    case "cs.list": {
      let q = db.from("cs_inquiries").select("id, received_at, channel, brand, customer, order_no, category, content, status, answer").order("received_at", { ascending: false }).limit(lim(p.limit));
      q = str(p.status) ? q.eq("status", str(p.status)) : q.neq("status", "완료");
      const { data, error } = await q;
      if (error) throw error;
      return { ok: true, inquiries: data ?? [] };
    }
    case "cs.add": {
      const rows = (Array.isArray(p.rows) ? p.rows : [p]).map((r: any) => ({
        received_at: dateOr(r.receivedAt, today), channel: str(r.channel) || null, brand: str(r.brand) || null, customer: str(r.customer) || null,
        order_no: str(r.orderNo) || null, category: str(r.category) || null, content: str(r.content), status: "미처리",
      })).filter((r) => r.content);
      if (!rows.length) return { ok: false, error: "content(문의 내용)가 필요합니다." };
      const { error } = await db.from("cs_inquiries").insert(rows);
      if (error) throw error;
      await audit("created", "cs", `문의 ${rows.length}건`);
      return { ok: true, added: rows.length };
    }
    case "cs.answer": {
      const status = ["미처리", "처리중", "완료"].includes(str(p.status)) ? str(p.status) : "완료";
      const patch: P = { status, updated_at: new Date().toISOString() };
      if (str(p.answer)) patch.answer = str(p.answer);
      const { error } = await db.from("cs_inquiries").update(patch).eq("id", str(p.id));
      if (error) throw error;
      await audit("updated", "cs", `문의 ${status}`);
      return { ok: true };
    }

    /* ── 출고 ───────────────────────────────────────────────── */
    case "shipment.list": {
      let q = db.from("shipments").select("id, ship_date, channel, brand, order_no, item, qty, carrier, tracking_no, status, note").order("ship_date", { ascending: false }).limit(lim(p.limit));
      if (str(p.status)) q = q.eq("status", str(p.status));
      const { data, error } = await q;
      if (error) throw error;
      return { ok: true, shipments: data ?? [] };
    }
    case "shipment.add": {
      const rows = (Array.isArray(p.rows) ? p.rows : [p]).map((r: any) => ({
        ship_date: dateOr(r.shipDate, today), channel: str(r.channel) || null, brand: str(r.brand) || null, order_no: str(r.orderNo) || null,
        item: str(r.item), qty: numOrNull(r.qty) ?? 1, carrier: str(r.carrier) || null, tracking_no: str(r.trackingNo) || null, note: str(r.note) || null,
      })).filter((r) => r.item);
      if (!rows.length) return { ok: false, error: "item(품목)이 필요합니다." };
      const { error } = await db.from("shipments").insert(rows);
      if (error) throw error;
      await audit("created", "shipment", `출고 ${rows.length}건`);
      return { ok: true, added: rows.length };
    }

    /* ── 발주 ───────────────────────────────────────────────── */
    case "po.list": {
      let q = db.from("purchase_orders").select("id, po_number, po_date, vendor_id, item, order_qty, unit_price, order_amount, receipt_date, receipt_qty, status, note").order("po_date", { ascending: false }).limit(lim(p.limit));
      if (str(p.status)) q = q.eq("status", str(p.status));
      const { data, error } = await q;
      if (error) throw error;
      return { ok: true, orders: data ?? [] };
    }
    case "po.create": {
      const item = str(p.item), qty = numOrNull(p.qty);
      if (!item || !qty || qty <= 0) return { ok: false, error: "item(품목)과 qty(수량)가 필요합니다." };
      let v: any = null;
      if (str(p.vendorId)) v = (await db.from("vendors").select("id, name, email, contact_name, phone, lead_time_days, moq").eq("id", str(p.vendorId)).maybeSingle()).data;
      else if (str(p.vendor)) {
        const found = await findVendors(db, str(p.vendor));
        if (found.length !== 1) return { ok: false, error: found.length ? "거래처가 여러 곳입니다. vendorId 로 지정하세요." : "등록된 거래처가 없습니다. 거래처·발주 화면에서 먼저 등록하세요.", candidates: found.map((x) => ({ id: x.id, name: x.name })) };
        v = found[0];
      }
      if (!v) return { ok: false, error: "vendor(거래처 이름) 또는 vendorId 가 필요합니다." };
      const poDate = dateOr(p.poDate, today);
      const { data: sameDay } = await db.from("purchase_orders").select("po_number").ilike("po_number", `PO-${poDate.slice(2).replace(/-/g, "")}-%`);
      const unit = numOrNull(p.unitPrice);
      const row = {
        po_number: nextPoNumber(poDate, ((sameDay ?? []) as any[]).map((x) => x.po_number)), po_date: poDate, vendor_id: v.id, item, order_qty: qty,
        unit_price: unit, order_amount: unit === null ? null : unit * qty, status: "발주", note: str(p.note) || null,
      };
      const { data, error } = await db.from("purchase_orders").insert(row).select("id").maybeSingle();
      if (error) throw error;
      await audit("created", "purchase_order", `${row.po_number} ${v.name} ${item} ${qty}`);
      return {
        ok: true, id: (data as any)?.id, order: row,
        vendor: { name: v.name, email: v.email, contact: v.contact_name, phone: v.phone, leadTimeDays: v.lead_time_days, moq: v.moq },
        warning: v.moq && qty < v.moq ? `최소 발주 수량(${v.moq})보다 적습니다.` : undefined,
      };
    }
    case "po.update": {
      const patch: P = { updated_at: new Date().toISOString() };
      if (["발주", "부분입고", "입고완료", "계산서수취", "지급완료", "취소"].includes(str(p.status))) patch.status = str(p.status);
      if (str(p.receiptDate)) patch.receipt_date = dateOr(p.receiptDate, today);
      if (numOrNull(p.receiptQty) !== null) patch.receipt_qty = numOrNull(p.receiptQty);
      if (str(p.lotNo)) patch.lot_no = str(p.lotNo);
      if (str(p.expiryDate)) patch.expiry_date = dateOr(p.expiryDate, today);
      if (str(p.note)) patch.note = str(p.note);
      const { error } = await db.from("purchase_orders").update(patch).eq("id", str(p.id));
      if (error) throw error;
      await audit("updated", "purchase_order", `발주 ${str(p.status) || "수정"}`);
      return { ok: true };
    }

    /* ── 재고(발주 판단용) ──────────────────────────────────── */
    case "inventory.list": {
      const { data, error } = await db.from("inventory_items").select("item, current_stock, out_30d, safety_days, lead_time_days").limit(500);
      if (error) throw error;
      const rows = ((data ?? []) as any[]).map((r) => {
        const daily = (Number(r.out_30d) || 0) / 30;
        const days = daily > 0 ? Math.floor((Number(r.current_stock) || 0) / daily) : null;
        const need = (Number(r.lead_time_days) || 0) + (Number(r.safety_days) || 0);
        return { ...r, daysLeft: days, reorder: days !== null && days <= need };
      });
      return { ok: true, items: rows.sort((a, b) => (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9)) };
    }
  }
  return { ok: false, error: `모르는 action 입니다: ${action}`, actions: OPS_ACTIONS };
}
