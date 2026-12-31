// 장부 수정·삭제 감사 로그(경량) — 서버 액션이 th_records(kind="audit")에 남긴다.
// 화면 저장(thSave)으로는 건드릴 수 없고, thAuditLog 로 대표 이상만 읽는다.
import type { AnyRecord, Role, Tx } from "./types";
import { canOf } from "./types";
import { isLedgerKind } from "./tenant";

export const AUDIT_KIND = "audit";
export type AuditAction = "update" | "delete";

/** 감사 로그 한 줄. prevSummary = 바뀌기 전 기록을 사람이 읽을 수 있게 줄인 요약. */
export interface AuditEntry {
  who: string; // 작업한 사람 이름
  whoId?: string | null; // 가입 계정이면 member id
  whoRole?: Role;
  when: string; // ISO
  storeId: string;
  targetId: string;
  targetKind: string;
  action: AuditAction;
  prevSummary: string;
  /** 수정(update)일 때 바뀐 뒤 내용 요약. 삭제에는 없다. */
  nextSummary?: string;
}

/** 화면에 보여 줄 감사 로그 항목. */
export interface AuditLogItem extends AuditEntry {
  id: string;
  at: string; // created_at
}

const num = (n: number) => {
  const v = Math.round(n);
  const s = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${v < 0 ? "-" : ""}${s}`;
};

/**
 * 장부 기록(LEDGER_KINDS: 거래·고정비·가져오기·양식·거래처·현금 시재·POS 집계)은 대표(owner·master)만 삭제할 수 있다.
 * 2026-12-31 장부 권한을 받은 매니저는 장부를 조회·작성·수정할 수 있지만 삭제(되돌리기 포함)는 열리지 않는다 —
 * 역할만 보고 판단하며(ledgerGrant 를 받지 않는다), needKind 단계에서도 막히지 않은 종류라면 여기서 한 번 더 막는다.
 * 그 밖의 기록 종류는 기존대로 needKind 권한만 본다.
 */
export function canDeleteRecord(role: Role, kind: string): boolean {
  if (isLedgerKind(kind)) return canOf(role).ledger;
  return true;
}

/** 삭제가 막혔을 때 보여 줄 사유. */
export const TX_DELETE_DENIED = "장부(매출·지출) 기록 삭제는 대표 권한만 할 수 있습니다.";

/** 이전 기록을 한 줄로 요약한다(감사 로그 prevSummary). 길면 200자에서 자른다. */
export function summarizeRecord(r: AnyRecord): string {
  const x = r as AnyRecord & Record<string, unknown>;
  const str = (v: unknown) => (v == null || v === "" ? "" : String(v));
  let out = "";
  if (r.kind === "tx") {
    const t = r as Tx;
    out = [
      str(t.date),
      str(t.time),
      str(t.type),
      t.type === "매출" ? str(t.channel ?? "홀") : str(t.category),
      t.type !== "매출" ? str(t.vendor) : str(t.pay),
      typeof t.amount === "number" ? `${num(t.amount)}원` : "",
      t.fee ? `수수료 ${num(t.fee)}원` : "",
      t.memo ? `· ${t.memo}` : "",
    ].filter(Boolean).join(" ");
  } else {
    const label = str(x.name ?? x.title ?? x.menu ?? x.staffName ?? x.docType ?? x.date ?? x.month);
    const extra = [
      typeof x.amount === "number" ? `${num(x.amount)}원` : "",
      typeof x.monthly === "number" ? `월 ${num(x.monthly)}원` : "",
      str(x.date),
      str(x.status),
      str(x.memo),
    ].filter(Boolean).join(" · ");
    out = [str(r.kind), label, extra].filter(Boolean).join(" ");
  }
  return out.length > 200 ? `${out.slice(0, 199)}…` : out;
}

/** 키 순서가 달라도 같은 내용인지 비교할 수 있게 정렬한 JSON 문자열. */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(",")}}`;
}

/** 저장 내용(data)이 이전과 실제로 달라졌는지. id·kind·storeId·dedupKey 같은 봉투 필드는 뺀다. */
export function recordDataOf(r: AnyRecord): Record<string, unknown> {
  const { id: _id, kind: _kind, storeId: _storeId, dedupKey: _dedupKey, batchId: _batchId, createdAt: _createdAt, createdBy: _createdBy, ...data } = r as AnyRecord & Record<string, unknown>;
  return data;
}

export function isChanged(prev: AnyRecord, next: AnyRecord): boolean {
  return stableStringify(recordDataOf(prev)) !== stableStringify(recordDataOf(next));
}

/** 감사 로그 th_records 행으로 바꾼다. id 고정 규칙 없이 무작위(감사 기록은 지우거나 덮어쓰지 않는다). */
export function toAuditRow(id: string, e: AuditEntry): { id: string; kind: string; store_id: string; data: AuditEntry; created_by: string; updated_at: string } {
  return { id, kind: AUDIT_KIND, store_id: e.storeId, data: e, created_by: e.who, updated_at: e.when };
}
