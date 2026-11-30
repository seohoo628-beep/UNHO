/**
 * 직접 입력 세금계산서(manual_tax_invoices) 발행 — 화면(/invoices)과 채팅 연동(/api/ops)이 같은 규칙을 쓴다.
 * db 는 호출한 쪽 권한의 클라이언트를 받는다(화면은 로그인 사용자, 채팅 연동은 service_role).
 */
import { getPopbillConfig, registIssue, describePopbillError } from "@/lib/popbill";
import { buildTaxinvoiceLines, digits } from "@/lib/popbillInvoice";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = { from(table: string): any };
export type IssueResult = { ok: boolean; message: string; missing?: string[]; total?: number; test?: boolean; confirm?: string };

async function load(db: Db, id: string) {
  const { data } = await db.from("manual_tax_invoices").select("*").eq("id", id).maybeSingle();
  const m = data as any;
  if (!m) return null;
  const corpName = m.supplier === "뷰티밤" ? "뷰티밤㈜" : "㈜운호컴퍼니";
  const { data: corp } = await db.from("corporations").select("name, business_no, ceo, address, biz_type, biz_item, tax_contact, tax_email").eq("name", corpName).maybeSingle();
  const c = (corp ?? {}) as any;
  return { m, c, corpName };
}

const build = (m: any, c: any, corpName: string, mgtKey: string) =>
  buildTaxinvoiceLines(
    { writeDate: m.write_date, taxType: m.tax_type, purpose: m.purpose, note: m.note, items: m.items ?? [] },
    { corpNum: c.business_no, corpName: c.name ?? corpName, ceo: c.ceo, address: c.address, bizType: c.biz_type, bizItem: c.biz_item, contact: c.tax_contact, email: c.tax_email },
    { corpNum: m.buyer_biz_no, corpName: m.buyer_name, ceo: m.buyer_ceo, address: m.buyer_address, bizType: m.buyer_biz_type, bizItem: m.buyer_biz_item, email: m.buyer_email },
    mgtKey
  );

/** 발행 전 점검 — 빠진 항목이 있는지만 본다(팝빌을 부르지 않는다). */
export async function checkManualInvoice(db: Db, id: string): Promise<IssueResult> {
  const x = await load(db, id);
  if (!x) return { ok: false, message: "계산서를 찾지 못했습니다." };
  const built = build(x.m, x.c, x.corpName, "CHECK");
  if (!built.ok) return { ok: false, message: `발행 전에 채워야 할 항목: ${built.missing.join(", ")}`, missing: built.missing };
  return { ok: true, message: "발행할 수 있습니다.", total: built.total };
}

/** 팝빌 즉시 발행. 운영 모드 성공 시 승인번호를 기록한다. 권한 확인은 호출한 쪽에서 한다. */
export async function issueManualInvoiceWith(db: Db, id: string, memo: string): Promise<IssueResult> {
  const cfg = await getPopbillConfig();
  if (!cfg) return { ok: false, message: "팝빌 키가 없습니다. 설정 → 팝빌 전자세금계산서에서 저장하세요." };
  const x = await load(db, id);
  if (!x) return { ok: false, message: "계산서를 찾지 못했습니다." };
  const { m, c, corpName } = x;
  if (m.status !== "작성") return { ok: false, message: `이미 ${m.status}된 계산서입니다.` };
  const mgtKey = (cfg.isTest ? "MT-" : "M-") + String(m.id).replace(/[^0-9a-f]/gi, "").slice(0, 20);
  const built = build(m, c, corpName, mgtKey);
  if (!built.ok) return { ok: false, message: `발행 전에 채워야 할 항목: ${built.missing.join(", ")}`, missing: built.missing };
  try {
    const res = await registIssue(cfg, digits(c.business_no), built.invoice, `${memo} ${m.id}`);
    if (cfg.isTest) {
      await db.from("manual_tax_invoices").update({ issue_error: null }).eq("id", id);
      return { ok: true, test: true, total: built.total, message: `테스트 발행 성공(test.popbill.com, 국세청 미전송). 합계 ${built.total.toLocaleString("ko-KR")}원. 상태는 '작성' 그대로입니다.` };
    }
    const confirm = res.ntsConfirmNum || `팝빌 ${mgtKey}`;
    await db.from("manual_tax_invoices").update({ status: "발행", nts_confirm_num: confirm, popbill_mgt_key: mgtKey, issue_error: null, issued_at: new Date().toISOString() }).eq("id", id);
    return { ok: true, total: built.total, confirm, message: `발행했습니다. 승인번호 ${confirm} · 합계 ${built.total.toLocaleString("ko-KR")}원` };
  } catch (e) {
    const msg = describePopbillError(e as { code?: number; message?: string });
    await db.from("manual_tax_invoices").update({ issue_error: msg.slice(0, 500) }).eq("id", id);
    return { ok: false, message: msg };
  }
}
