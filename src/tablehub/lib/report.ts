// 아침 리포트 문구(순수 함수).
import type { Reservation, StoreId, StoreSettings, Tx } from "./types";
import { detectAlerts, man, summarize, targetStatus } from "./finance";
import { STORES, STORE_IDS, mergeSettings } from "./stores";
import { missingCloses } from "./close";

/** 전화번호를 숫자만 남기고 한국 번호 꼴로 맞춘다. 하이픈·공백·국가번호(+82, 0082)가 달라도 같은 번호 하나로 묶는다. */
export function normalizeReportPhone(raw: string): string {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.startsWith("0082")) d = d.slice(4);
  else if (d.startsWith("82")) d = d.slice(2);
  if (d.length >= 9 && !d.startsWith("0")) d = `0${d}`;
  return d;
}

/** 설정의 수신 번호 문자열(쉼표 구분)을 정규화한 번호 목록으로. 같은 번호가 표기만 달라도 한 번만 남는다. */
export function reportPhoneList(raw?: string | null): string[] {
  const out: string[] = [];
  for (const part of String(raw ?? "").split(/[,;\n]+/)) {
    const chunk = part.trim();
    if (!chunk) continue;
    const whole = normalizeReportPhone(chunk);
    const candidates = /\s/.test(chunk) && whole.length > 13 ? chunk.split(/\s+/).map(normalizeReportPhone) : [whole];
    for (const p of candidates) if (p.length >= 9 && !out.includes(p)) out.push(p);
  }
  return out;
}

export interface MorningReportRecipient {
  phone: string;
  /** 이 번호가 아침 리포트 수신 번호로 등록된 매장만. */
  stores: StoreId[];
}

/** 아침 리포트 수신 번호별로, 그 번호가 등록된 매장(들)만 묶는다. 4매장에 모두 등록된 번호는 4매장, 한 매장만 등록된 번호는 그 한 매장. */
export function morningReportRecipients(settings: readonly StoreSettings[]): MorningReportRecipient[] {
  const byPhone = new Map<string, StoreId[]>();
  for (const st of settings) {
    if (!STORE_IDS.includes(st.storeId)) continue;
    for (const phone of reportPhoneList(st.reportPhones)) {
      const list = byPhone.get(phone) ?? [];
      if (!list.includes(st.storeId)) list.push(st.storeId);
      byPhone.set(phone, list);
    }
  }
  return [...byPhone.entries()].map(([phone, stores]) => ({ phone, stores: STORE_IDS.filter((id) => stores.includes(id)) }));
}

export interface MorningReportBatch {
  stores: StoreId[];
  phones: string[];
  text: string;
}

/**
 * 아침 리포트를 수신 번호별로 나눈다. 같은 매장 묶음을 받는 번호들은 문자 한 통을 같이 받는다.
 * 한 매장만 등록된 번호에는 그 매장의 매출·예약·미입력·확인 필요만 담고, 다른 매장 이름이나 숫자는 넣지 않는다.
 */
export function morningReportBatches(i: { txs: Tx[]; settings: StoreSettings[]; reservations: Reservation[]; yesterday: string; today: string }): MorningReportBatch[] {
  const groups = new Map<string, { stores: StoreId[]; phones: string[] }>();
  for (const r of morningReportRecipients(i.settings)) {
    const key = r.stores.join(",");
    const g = groups.get(key) ?? { stores: r.stores, phones: [] };
    g.phones.push(r.phone);
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => ({ stores: g.stores, phones: g.phones, text: morningReport({ ...i, storeIds: g.stores }) }));
}

export function morningReport(i: { txs: Tx[]; settings: StoreSettings[]; reservations: Reservation[]; yesterday: string; today: string; storeIds?: readonly StoreId[] }): string {
  // storeIds를 주면 그 매장(들)만 집계·문구에 넣는다. 주지 않으면 4매장 전체.
  const ids = i.storeIds ? STORE_IDS.filter((id) => i.storeIds!.includes(id)) : STORE_IDS;
  const stores = STORES.filter((s) => ids.includes(s.id));
  const txs = i.txs.filter((t) => ids.includes(t.storeId));
  const settings = i.settings.filter((s) => ids.includes(s.storeId));
  const reservations = i.reservations.filter((r) => ids.includes(r.storeId));
  const names = Object.fromEntries(stores.map((s) => [s.id, s.name]));
  const lines: string[] = [`[테이블허브] ${i.yesterday.slice(5).replace("-", "/")} 실적`];
  let total = 0;
  for (const s of stores) {
    const sum = summarize({ txs, fixed: [], from: i.yesterday, to: i.yesterday, storeIds: [s.id] });
    total += sum.sales;
    const st = mergeSettings(s.id, settings.find((x) => x.storeId === s.id));
    const tg = st?.dailyTarget || st?.monthlyTarget ? targetStatus(txs, s.id, i.yesterday, st.dailyTarget, null, st.monthlyTarget) : null;
    lines.push(`${s.name} ${man(sum.sales)}원${tg ? ` (목표 ${tg.rate}%)` : ""}`);
  }
  if (stores.length > 1) lines.push(`합계 ${man(total)}원`);
  const alerts = detectAlerts(txs, settings, i.yesterday, names);
  if (alerts.length) lines.push("", "확인 필요", ...alerts.slice(0, 5).map((a) => `- ${a.text}`));
  const miss = missingCloses(txs, ids, i.today, 3);
  if (miss.length) lines.push("", "매출 미입력", ...miss.map((m) => `- ${names[m.storeId]}: ${m.dates.map((d) => d.slice(5).replace("-", "/")).join(", ")}`));
  const resv = reservations.filter((r) => r.date === i.today && r.status === "확정");
  lines.push("", `오늘 예약 ${resv.length}건 · ${resv.reduce((a, r) => a + (r.party || 0), 0)}명`);
  return lines.join("\n");
}
