// 아침 카톡 알림톡 브리핑 — 설정 정규화와 문구 조립(순수 함수).
// · 실제 매장 기록(tx·fixed·staff·attendance·shift·compliance·posmonth)으로만 조립한다.
// · 기록이 없는 항목은 가짜 숫자를 만들지 않고 「기록 없음」·「—」로 표기한다.
// · 실제 발송·과금은 하지 않는다(어댑터는 lib/alimtalkAdapter.ts, cron 은 키 미설정 시 dry-run).
import type { AlimtalkContact, AlimtalkItems, AlimtalkSettings, Attendance, ComplianceRecord, FixedCost, PosMonth, Shift, Staff, StoreId, Tx } from "./types";
import { storeName } from "./stores";
import { buildClosingReceipt } from "./closingReceipt";
import { buildComplianceItems } from "./compliance";
import { addDaysStr, weekStart, weeklySummary } from "./attendance";
import { missingCloses } from "./close";
import { normalizeReportPhone, reportPhoneList } from "./report";

export const ALIMTALK_TIMES = ["08:00", "09:00", "10:00"] as const;
export type AlimtalkTime = (typeof ALIMTALK_TIMES)[number];
export const DEFAULT_ALIMTALK_TIME: AlimtalkTime = "09:00";

export type AlimtalkItemKey = keyof AlimtalkItems;
export interface AlimtalkItemDef { key: AlimtalkItemKey; label: string; desc: string }
export const ALIMTALK_ITEMS: readonly AlimtalkItemDef[] = [
  { key: "salesNet", label: "어제 실매출·남은 돈", desc: "어제 매장별 실매출과 장부·고정비·인건비를 빼고 남은 돈(마감 영수증 기준)" },
  { key: "compliance", label: "보건증·위생교육 D-7/만료", desc: "D-7 이내이거나 이미 만료된 보건증·위생교육 수료증" },
  { key: "weeklyHoliday", label: "이번 주 예상 주휴수당", desc: "이번 주(월~일) 시급제 직원 예상 주휴수당 합계(진행 중 주는 예상치)" },
  { key: "missingClose", label: "마감 미제출 매장", desc: "어제 매출 마감을 올리지 않은 매장" },
] as const;
export const DEFAULT_ALIMTALK_ITEMS: AlimtalkItems = { salesNet: true, compliance: true, weeklyHoliday: true, missingClose: true };

/** 매장별 알림톡 설정 기록 id. 같은 매장은 같은 id 로 덮어쓴다. */
export const alimtalkSettingsId = (storeId: StoreId | string) => `alimtalk-${storeId}`;

export function isAlimtalkTime(v: unknown): v is AlimtalkTime {
  return typeof v === "string" && (ALIMTALK_TIMES as readonly string[]).includes(v);
}

/** 입력 번호를 숫자만 남긴 한국 번호로. 9자리 미만이면 빈 문자열(버린다). */
export function alimtalkPhone(raw: string): string {
  const d = normalizeReportPhone(raw);
  return d.length >= 9 ? d : "";
}

/** 쉼표·줄바꿈으로 붙여넣은 번호 문자열을 정규화 목록으로. */
export function parseAlimtalkPhones(raw: string): string[] {
  return reportPhoneList(raw).filter((p) => p.length >= 9);
}

/** 표시용 마스킹 번호(010-****-1234). */
export function maskAlimtalkPhone(p: string): string {
  const d = String(p ?? "").replace(/\D/g, "");
  if (d.length < 8) return "****";
  const head = d.startsWith("02") ? d.slice(0, 2) : d.slice(0, 3);
  return `${head}-****-${d.slice(-4)}`;
}

/** 저장된 설정(또는 비어 있는 값)을 안전한 형태로 맞춘다. 기본값: 꺼짐·번호 없음·09:00·항목 모두 켬. */
export function normalizeAlimtalkSettings(storeId: StoreId | string, raw?: Partial<AlimtalkSettings> | null): AlimtalkSettings {
  const phones: AlimtalkContact[] = [];
  const list = Array.isArray(raw?.phones) ? raw!.phones : [];
  for (const p of list) {
    const phone = alimtalkPhone(typeof p === "string" ? p : String(p?.phone ?? ""));
    if (!phone || phones.some((x) => x.phone === phone)) continue;
    const rawLabel = (typeof p === "string" ? "" : String(p?.label ?? "")).trim().slice(0, 20);
    const label = rawLabel || (phones.length === 0 ? "대표" : "매니저");
    phones.push({ label, phone });
  }
  const items: AlimtalkItems = { ...DEFAULT_ALIMTALK_ITEMS };
  const srcItems = raw?.items as Partial<AlimtalkItems> | undefined;
  if (srcItems && typeof srcItems === "object") {
    for (const d of ALIMTALK_ITEMS) if (typeof srcItems[d.key] === "boolean") items[d.key] = srcItems[d.key] as boolean;
  }
  const time = isAlimtalkTime(raw?.time) ? raw!.time as AlimtalkTime : DEFAULT_ALIMTALK_TIME;
  const templateCode = String(raw?.templateCode ?? "").trim().slice(0, 60) || undefined;
  return {
    id: alimtalkSettingsId(storeId), kind: "alimtalk", storeId: storeId as StoreId,
    enabled: raw?.enabled === true, phones, time, items, ...(templateCode ? { templateCode } : {}),
  };
}

/** 저장 가능한지 검사. 켠 상태에서 번호가 없으면 저장하지 않는다. 문제가 없으면 빈 문자열. */
export function validateAlimtalkSettings(s: Pick<AlimtalkSettings, "enabled" | "phones">): string {
  if (s.enabled && !(s.phones ?? []).length) return "아침 브리핑을 켜려면 받을 번호를 한 개 이상 넣어 주세요.";
  return "";
}

// ── 브리핑 문구 조립 ──────────────────────────────────────────────────
export const ALIMTALK_SECTION_TITLE: Record<AlimtalkItemKey, string> = {
  salesNet: "어제 실매출·남은 돈",
  compliance: "보건증·위생교육 D-7/만료",
  weeklyHoliday: "이번 주 예상 주휴수당",
  missingClose: "마감 미제출 매장",
};

export interface AlimtalkBriefingStore { storeId: StoreId; items: AlimtalkItems }

export interface AlimtalkBriefingInput {
  today: string; // YYYY-MM-DD (KST)
  stores: readonly AlimtalkBriefingStore[];
  txs: readonly Tx[];
  fixed: readonly FixedCost[];
  staff: readonly Staff[];
  attendance: readonly Attendance[];
  shifts: readonly Shift[];
  compliance: readonly ComplianceRecord[];
  posMonths?: readonly PosMonth[] | null;
  storeNames?: (id: StoreId) => string;
}

export interface AlimtalkBriefingSection {
  key: AlimtalkItemKey;
  title: string;
  lines: string[];
  /** 실제 기록이 있어서 만든 내용인지. false 면 「기록 없음」뿐이다. */
  hasData: boolean;
}

export interface AlimtalkBriefing {
  date: string; // 오늘 YYYY-MM-DD
  yesterday: string; // 어제 YYYY-MM-DD
  dateLabel: string; // M/D
  sections: AlimtalkBriefingSection[];
  /** 알림톡 본문(템플릿과 별개로 사람이 읽는 전체 문구). */
  text: string;
  /** 카카오 템플릿 치환 변수 — #{날짜}, #{매출요약}, #{서류알림}, #{주휴수당}, #{미마감}. */
  variables: Record<string, string>;
}

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const mmdd = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/** 심사에 올릴 카카오 알림톡 템플릿 초안(변수는 #{} 형식, 카카오 규칙). */
export const ALIMTALK_TEMPLATE_BODY = `[테이블허브] #{날짜} 아침 브리핑

#{매출요약}

#{서류알림}

#{주휴수당}

#{미마감}`;

export function buildAlimtalkBriefing(input: AlimtalkBriefingInput): AlimtalkBriefing {
  const { today } = input;
  const yesterday = addDaysStr(today, -1);
  const dateLabel = mmdd(today);
  const names = input.storeNames ?? ((id: StoreId) => storeName(id));
  const active = input.stores.filter((s) => s.storeId);
  const ids = [...new Set(active.map((s) => s.storeId))];
  const on = (key: AlimtalkItemKey) => active.some((s) => s.items[key]);
  const sections: AlimtalkBriefingSection[] = [];

  // ① 어제 실매출·남은 돈 — 마감 영수증과 같은 계산(장부·고정비·근태 기준).
  if (on("salesNet")) {
    const stores = active.filter((s) => s.items.salesNet);
    const lines: string[] = [];
    let hasData = false;
    for (const { storeId } of stores) {
      const r = buildClosingReceipt({
        storeId, date: yesterday,
        txs: input.txs, fixed: input.fixed, staff: input.staff, attendance: input.attendance, shifts: input.shifts,
      });
      const name = names(storeId);
      if (!r.hasSales) { lines.push(`${name} 실매출 기록 없음 · 남은 돈 —`); continue; }
      hasData = true;
      const estimated = r.lines.some((l) => l.amount > 0 && l.status.includes("추정"));
      lines.push(`${name} 실매출 ${won(r.sales)} · 남은 돈 ${won(r.net)}${estimated ? " (일부 추정)" : ""}`);
    }
    sections.push({ key: "salesNet", title: ALIMTALK_SECTION_TITLE.salesNet, lines: lines.length ? lines : ["기록 없음"], hasData });
  }

  // ② 보건증·위생교육 D-7/만료 — 영업신고증은 유효기간이 없어 뺀다.
  if (on("compliance")) {
    const items = buildComplianceItems({
      stores: ids, storeNames: names,
      staff: input.staff.filter((s) => ids.includes(s.storeId)),
      records: input.compliance.filter((r) => ids.includes(r.storeId)),
      today,
    });
    const hasData = items.length > 0;
    const alerts = items
      .filter((i) => i.docType !== "영업신고증" && (i.state.status === "d7" || i.state.status === "expired"))
      .sort((a, b) => (a.state.daysLeft ?? 0) - (b.state.daysLeft ?? 0));
    const lines: string[] = [];
    if (!hasData) lines.push("기록 없음");
    else if (!alerts.length) lines.push("D-7 이내 만료·긴급 서류 없음");
    else {
      for (const i of alerts.slice(0, 5)) {
        lines.push(i.state.status === "expired"
          ? `${i.name} ${i.docType} 만료 (${-i.state.daysLeft!}일 지남)`
          : `${i.name} ${i.docType} D-${i.state.daysLeft}`);
      }
      if (alerts.length > 5) lines.push(`외 ${alerts.length - 5}건`);
    }
    sections.push({ key: "compliance", title: ALIMTALK_SECTION_TITLE.compliance, lines, hasData });
  }

  // ③ 이번 주 예상 주휴수당 — 시급제 재직 직원만, 월~일 주차(진행 중이면 예상).
  if (on("weeklyHoliday")) {
    const stores = active.filter((s) => s.items.weeklyHoliday);
    const wIds = stores.map((s) => s.storeId);
    const ws = weekStart(today);
    const hourly = input.staff.filter((s) => wIds.includes(s.storeId) && s.active && s.wageType === "시급" && s.wage > 0);
    const rows = hourly.map((s) => ({
      staff: s,
      week: weeklySummary(
        s.id, ws,
        input.shifts.filter((x) => x.storeId === s.storeId),
        input.attendance.filter((x) => x.storeId === s.storeId),
        { wage: s.wage, today },
      ),
    }));
    const lines: string[] = [];
    let hasData = false;
    if (!rows.length) lines.push("기록 없음");
    else if (rows.every((r) => r.week.basis === "none")) lines.push("근무 기록 없음");
    else {
      hasData = true;
      const eligible = rows.filter((r) => r.week.eligible && r.week.holidayPay > 0);
      const total = eligible.reduce((a, r) => a + r.week.holidayPay, 0);
      const inProgress = rows.some((r) => r.week.eligible && !r.week.final);
      if (!eligible.length) lines.push(`이번 주 예상 주휴수당 0원 (대상 ${rows.length}명 중 0명)`);
      else {
        lines.push(`이번 주 예상 ${won(total)} · 대상 ${eligible.length}명${inProgress ? " (진행 중 주 · 예상)" : ""}`);
        for (const r of eligible.slice(0, 3)) {
          lines.push(`${r.staff.name} ${won(r.week.holidayPay)} (${r.week.reason})`);
        }
        if (eligible.length > 3) lines.push(`외 ${eligible.length - 3}명`);
      }
    }
    sections.push({ key: "weeklyHoliday", title: ALIMTALK_SECTION_TITLE.weeklyHoliday, lines, hasData });
  }

  // ④ 마감 미제출 매장 — 어제 매출 기록이 없는(정기 휴무 제외) 매장.
  if (on("missingClose")) {
    const stores = active.filter((s) => s.items.missingClose);
    const mIds = stores.map((s) => s.storeId);
    const soldIds = new Set(input.txs.filter((t) => t.type === "매출" && mIds.includes(t.storeId)).map((t) => t.storeId as StoreId));
    const miss = missingCloses([...input.txs], mIds, today, 1, input.posMonths ?? null);
    const lines: string[] = [];
    let hasData = false;
    for (const { storeId } of stores) {
      const name = names(storeId);
      if (!soldIds.has(storeId)) { lines.push(`${name} 매출 기록 없음`); continue; }
      hasData = true;
      const m = miss.find((x) => x.storeId === storeId);
      if (m) lines.push(`${name} 어제(${mmdd(yesterday)}) 마감 미제출`);
    }
    if (hasData && !lines.some((l) => l.includes("미제출"))) lines.push("어제 마감 미제출 매장 없음");
    sections.push({ key: "missingClose", title: ALIMTALK_SECTION_TITLE.missingClose, lines: lines.length ? lines : ["기록 없음"], hasData });
  }

  const header = `[테이블허브] ${dateLabel} 아침 브리핑`;
  const blocks = sections.map((s) => `▸ ${s.title}\n${s.lines.map((l) => `· ${l}`).join("\n")}`);
  const text = [header, ...blocks].join("\n\n");

  const varOf = (key: AlimtalkItemKey) => {
    const sec = sections.find((s) => s.key === key);
    if (!sec) return "—";
    return sec.lines.map((l) => `· ${l}`).join("\n");
  };
  const variables: Record<string, string> = {
    "#{날짜}": dateLabel,
    "#{매출요약}": varOf("salesNet"),
    "#{서류알림}": varOf("compliance"),
    "#{주휴수당}": varOf("weeklyHoliday"),
    "#{미마감}": varOf("missingClose"),
  };

  return { date: today, yesterday, dateLabel, sections, text, variables };
}

export interface AlimtalkMessageDraft {
  to: string; // 숫자만
  templateCode: string; // 승인 템플릿 코드(비면 환경변수)
  variables: Record<string, string>;
  text: string;
  title: string;
}

/** 브리핑 → 알림톡 메시지(템플릿 코드·치환 변수·본문). */
export function buildAlimtalkMessage(briefing: AlimtalkBriefing, o: { to: string; templateCode?: string }): AlimtalkMessageDraft {
  return {
    to: String(o.to ?? "").replace(/\D/g, ""),
    templateCode: String(o.templateCode ?? "").trim(),
    variables: briefing.variables,
    text: briefing.text,
    title: `테이블허브 ${briefing.dateLabel} 아침 브리핑`,
  };
}
