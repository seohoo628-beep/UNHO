// 인맥 연락 시스템(/contacts) 순수 로직.
// 서버·클라이언트·테스트가 모두 같은 함수를 쓴다 — React/서버 전용 import 금지.
//
// · 재연락 D-day 계산(지연됨 · 오늘 · 이번 주 · 예정)과 생일 D-7 계산
// · 전화번호 정규화와 sms:/tel:/mailto: 링크 생성(Android/iOS 구분)
// · 맞춤 인사 문구 4종(안부·제안 후속·생일 축하·식사 약속)
// · 연락 기록/메타의 순수 스토어 조작(DB 마이그레이션 전에는 localStorage에 같은 모양으로 저장)
// · 명함·B2B 리드 매칭 힌트

import { SEOUL_TZ } from "./time";

export type Importance = "vip" | "core" | "normal";
export type ContactChannel = "sms" | "call" | "kakao" | "email" | "meet";

export const IMPORTANCE_LABEL: Record<Importance, string> = {
  vip: "VIP",
  core: "핵심",
  normal: "일반",
};
export const IMPORTANCE_ORDER: Record<Importance, number> = { vip: 0, core: 1, normal: 2 };
export const IMPORTANCES: Importance[] = ["vip", "core", "normal"];

export const CHANNEL_LABEL: Record<ContactChannel, string> = {
  sms: "문자",
  call: "전화",
  kakao: "카톡",
  email: "이메일",
  meet: "만남",
};
export const CHANNELS: ContactChannel[] = ["sms", "call", "kakao", "email", "meet"];

export function isImportance(v: unknown): v is Importance {
  return v === "vip" || v === "core" || v === "normal";
}
export function isContactChannel(v: unknown): v is ContactChannel {
  return v === "sms" || v === "call" || v === "kakao" || v === "email" || v === "meet";
}

/** 재연락 주기 프리셋(일) */
export const RECONTACT_PRESETS = [14, 30, 60, 90] as const;

/** 연락 완료 기록 버튼의 다음 연락 간격(일) — 30/60/90일 뒤 + 날짜 직접 */
export const RECORD_PRESETS = [30, 60, 90] as const;

/** 내 명함 링크(명함 안내용) */
export const MY_CARD_URL = "https://unho.vercel.app/card";

/** 이 기기에 임시 저장할 때 쓰는 localStorage 키 */
export const OUTREACH_STORAGE_KEY = "unho:contacts-outreach:v1";

export const SYNC_NOTICE_TEXT = "동기화 안내: DB 마이그레이션 적용 전에는 이 기기에 임시 저장됩니다";

export type OutreachMeta = {
  importance: Importance;
  recontactDays: number | null;
  lastContactedAt: string | null; // YYYY-MM-DD
  nextContactAt: string | null; // YYYY-MM-DD
};

export type OutreachLog = {
  id: string;
  contactId: string;
  channel: ContactChannel;
  note: string;
  contactedAt: string; // YYYY-MM-DD
  nextContactAt: string | null; // YYYY-MM-DD
  createdAt: string; // ISO
};

export type OutreachStore = {
  version: 1;
  meta: Record<string, OutreachMeta>;
  logs: OutreachLog[];
};

export const DEFAULT_META: OutreachMeta = {
  importance: "normal",
  recontactDays: null,
  lastContactedAt: null,
  nextContactAt: null,
};

export function metaOf(metaMap: Record<string, OutreachMeta> | null | undefined, contactId: string): OutreachMeta {
  return metaMap?.[contactId] ?? DEFAULT_META;
}

// ─────────────────────────────────────────────────────────────
// 날짜 (YYYY-MM-DD 문자열, 시간대 흔들림 없이 UTC 자정 기준)
// ─────────────────────────────────────────────────────────────

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDateStr(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = DATE_RE.exec(v);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function parseUtc(dateStr: string): Date | null {
  if (!isValidDateStr(dateStr)) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function toDateStr(dt: Date): string {
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/** YYYY-MM-DD 에서 days 만큼 더한 날짜 문자열 */
export function addDays(dateStr: string, days: number): string {
  const dt = parseUtc(dateStr);
  if (!dt) return dateStr;
  dt.setUTCDate(dt.getUTCDate() + days);
  return toDateStr(dt);
}

/** to - from (일 수). 양수면 to가 미래. */
export function diffDays(from: string, to: string): number {
  const a = parseUtc(from);
  const b = parseUtc(to);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** Asia/Seoul 기준 오늘 YYYY-MM-DD */
export function seoulTodayStr(now: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: SEOUL_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(now);
}

/** 오늘이 속한 주(월요일 시작 ~ 일요일 끝) */
export function weekRange(today: string): { start: string; end: string } {
  const dt = parseUtc(today);
  if (!dt) return { start: today, end: today };
  const dow = dt.getUTCDay(); // 0=일 … 6=토
  const offset = (dow + 6) % 7; // 월요일=0
  const start = addDays(today, -offset);
  return { start, end: addDays(start, 6) };
}

const WEEKDAY_KO = ["일", "월", "화", "수", "목", "금", "토"];

/** "2026-12-26" → "12월 26일 (토)" */
export function formatDateKo(dateStr: string | null | undefined): string {
  const dt = dateStr ? parseUtc(dateStr) : null;
  if (!dt) return "";
  return `${dt.getUTCMonth() + 1}월 ${dt.getUTCDate()}일 (${WEEKDAY_KO[dt.getUTCDay()]})`;
}

// ─────────────────────────────────────────────────────────────
// 전화번호 정규화 · 1탭 연락 링크
// ─────────────────────────────────────────────────────────────

/**
 * 한국 전화번호 표기를 정규화한다.
 *  · 숫자만 남기고, 한국 국가번호(+82/82)는 국내 표기(0…)로 바꾼다.
 *  · "010-1234-5678 / 02-123-4567"처럼 여러 개면 첫 번째만 쓴다.
 *  · 유효한 번호가 아니면(숫자 8자리 미만) 빈 문자열.
 */
export function normalizePhone(raw: string | null | undefined): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  // 여러 번호가 한 칸에 적힌 경우 첫 번째만
  const first = s.split(/[\/,·\n]|또는/)[0].trim();
  const plus = first.startsWith("+");
  let d = first.replace(/\D/g, "");
  if (!d) return "";

  // 한국 국가번호 82 → 국내 표기 (82 2 … 같은 서울 번호는 10자리)
  if (d.startsWith("82") && d.length >= 10 && d.length <= 13) {
    let rest = d.slice(2);
    if (rest.startsWith("0")) rest = rest.slice(1);
    d = "0" + rest;
  } else if (!plus && d.length === 10 && d.startsWith("10")) {
    // 맨 앞 0이 빠진 휴대폰(1012345678)
    d = "0" + d;
  }

  if (d.length < 8) return "";
  return plus && !d.startsWith("0") ? "+" + d : d;
}

/** 인맥의 대표 번호(연락처 → 없으면 연락처2) */
export function pickPhone(contact: { contact?: string | null; contact2?: string | null }): string {
  return normalizePhone(contact.contact) || normalizePhone(contact.contact2);
}

export function buildTelHref(phone: string | null | undefined): string {
  const n = normalizePhone(phone);
  return n ? `tel:${n}` : "";
}

/**
 * sms: 링크. 본문이 있으면 Android 는 `sms:번호?body=`, iOS 는 `sms:번호&body=` 형식을 쓴다.
 */
export function buildSmsHref(phone: string | null | undefined, body?: string | null, ios = false): string {
  const n = normalizePhone(phone);
  if (!n) return "";
  const b = (body ?? "").trim();
  if (!b) return `sms:${n}`;
  return `sms:${n}${ios ? "&" : "?"}body=${encodeURIComponent(b)}`;
}

export function isValidEmail(email: string | null | undefined): boolean {
  const e = String(email ?? "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

export function buildMailtoHref(email: string | null | undefined, subject?: string | null, body?: string | null): string {
  const e = String(email ?? "").trim();
  if (!isValidEmail(e)) return "";
  const q: string[] = [];
  const s = (subject ?? "").trim();
  const b = (body ?? "").trim();
  if (s) q.push(`subject=${encodeURIComponent(s)}`);
  if (b) q.push(`body=${encodeURIComponent(b)}`);
  return `mailto:${e}${q.length ? `?${q.join("&")}` : ""}`;
}

/** 문구 끝에 내 명함 링크를 붙이거나(include=true) 뗀다. */
export function withCardLink(body: string, include: boolean, url: string = MY_CARD_URL): string {
  const lines = String(body ?? "").split("\n");
  const stripped = lines.filter((l) => l.trim() !== url).join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
  if (!include) return stripped;
  return stripped ? `${stripped}\n\n${url}` : url;
}

// ─────────────────────────────────────────────────────────────
// 생일 파싱 · D-day
// ─────────────────────────────────────────────────────────────

export type ParsedBirthday = { month: number; day: number; lunar: boolean };

/**
 * 생일 자유 입력에서 월·일을 뽑는다.
 *  "1988-03-14", "1988.3.14", "1988년 3월 14일", "3/14", "03-14", "3월 14일", "음력 8/15" …
 *  월·일을 알 수 없으면 null.
 */
export function parseBirthday(raw: string | null | undefined): ParsedBirthday | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const lunar = /음력|음\s*력|\(\s*음\s*\)|\(음력\)/.test(s);

  let month = 0;
  let day = 0;

  const yearFirst = s.match(/(?:19|20)\d{2}\s*(?:년|[-./])\s*(\d{1,2})\s*(?:월|[-./])\s*(\d{1,2})/);
  if (yearFirst) {
    month = Number(yearFirst[1]);
    day = Number(yearFirst[2]);
  } else {
    // 연도가 없을 때: "1988" 같은 연도 숫자를 빼고 월/일만 찾는다.
    const noYear = s.replace(/(?:19|20)\d{2}\s*년?/g, " ");
    const md = noYear.match(/(\d{1,2})\s*(?:월|[-./])\s*(\d{1,2})/);
    if (md) {
      month = Number(md[1]);
      day = Number(md[2]);
    }
  }
  if (!month || !day) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  // 윤년(2024) 기준으로 실제 있는 날짜인지 확인
  const check = new Date(Date.UTC(2024, month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { month, day, lunar };
}

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function birthdayInYear(month: number, day: number, year: number): string {
  const d = month === 2 && day === 29 && !isLeapYear(year) ? 28 : day;
  return `${year}-${pad2(month)}-${pad2(d)}`;
}

/**
 * 다음 생일까지 남은 일수(0 = 오늘, 1~365). 생일이 없거나 음력이면 null(환산하지 않는다 — 지어내지 않음).
 */
export function daysUntilBirthday(raw: string | null | undefined, today: string): number | null {
  const p = parseBirthday(raw);
  if (!p || p.lunar) return null;
  const t = parseUtc(today);
  if (!t) return null;
  const y = t.getUTCFullYear();
  let target = birthdayInYear(p.month, p.day, y);
  if (target < today) target = birthdayInYear(p.month, p.day, y + 1);
  return diffDays(today, target);
}

// ─────────────────────────────────────────────────────────────
// 분류(지연됨 · 오늘 연락 · 이번 주 · 예정 · 예약 전)와 생일 D-7
// ─────────────────────────────────────────────────────────────

export type QueueBucket = "overdue" | "today" | "thisWeek" | "upcoming" | "none";

export type ContactStatus = {
  bucket: QueueBucket;
  dueDate: string | null;
  /** 음수 = 지연, 0 = 오늘, 양수 = 남은 일 */
  daysUntilDue: number | null;
  daysUntilBirthday: number | null;
  /** 생일이 오늘부터 7일 안 */
  birthdaySoon: boolean;
  birthdayToday: boolean;
};

/** 다음 연락 예정일: 직접 지정한 날짜 → 없으면 마지막 연락일 + 주기 */
export function computeDueDate(meta: OutreachMeta): string | null {
  if (meta.nextContactAt && isValidDateStr(meta.nextContactAt)) return meta.nextContactAt;
  if (meta.lastContactedAt && meta.recontactDays && meta.recontactDays > 0) {
    return addDays(meta.lastContactedAt, meta.recontactDays);
  }
  return null;
}

export function classifyContact(
  contact: { birthday?: string | null },
  meta: OutreachMeta,
  today: string
): ContactStatus {
  const dueDate = computeDueDate(meta);
  const daysUntilDue = dueDate ? diffDays(today, dueDate) : null;
  let bucket: QueueBucket = "none";
  if (daysUntilDue !== null) {
    if (daysUntilDue < 0) bucket = "overdue";
    else if (daysUntilDue === 0) bucket = "today";
    else if (daysUntilDue <= 7) bucket = "thisWeek";
    else bucket = "upcoming";
  }
  const daysUntilBirthdayVal = daysUntilBirthday(contact.birthday, today);
  return {
    bucket,
    dueDate,
    daysUntilDue,
    daysUntilBirthday: daysUntilBirthdayVal,
    birthdaySoon: daysUntilBirthdayVal !== null && daysUntilBirthdayVal <= 7,
    birthdayToday: daysUntilBirthdayVal === 0,
  };
}

export type QueueableContact = { id: string; name: string; birthday?: string | null };
export type QueuedContact<T> = { contact: T; meta: OutreachMeta; status: ContactStatus };

export type ContactQueue<T> = {
  overdue: QueuedContact<T>[];
  today: QueuedContact<T>[];
  thisWeek: QueuedContact<T>[];
  upcoming: QueuedContact<T>[];
  birthday: QueuedContact<T>[];
  unscheduled: QueuedContact<T>[];
};

function importanceCmp<T extends QueueableContact>(a: QueuedContact<T>, b: QueuedContact<T>): number {
  return (
    IMPORTANCE_ORDER[a.meta.importance] - IMPORTANCE_ORDER[b.meta.importance] ||
    String(a.contact.name ?? "").localeCompare(String(b.contact.name ?? ""), "ko")
  );
}

/** 사람 목록을 큐로 나누고 정렬한다. (지연된 사람이 가장 오래 지연된 순 → 중요도 → 이름) */
export function splitQueue<T extends QueueableContact>(
  contacts: T[],
  metaMap: Record<string, OutreachMeta>,
  today: string
): ContactQueue<T> {
  const q: ContactQueue<T> = {
    overdue: [],
    today: [],
    thisWeek: [],
    upcoming: [],
    birthday: [],
    unscheduled: [],
  };
  for (const contact of contacts) {
    const meta = metaOf(metaMap, contact.id);
    const status = classifyContact(contact, meta, today);
    const qc: QueuedContact<T> = { contact, meta, status };
    if (status.bucket === "overdue") q.overdue.push(qc);
    else if (status.bucket === "today") q.today.push(qc);
    else if (status.bucket === "thisWeek") q.thisWeek.push(qc);
    else if (status.bucket === "upcoming") q.upcoming.push(qc);
    else q.unscheduled.push(qc);
    if (status.birthdaySoon) q.birthday.push(qc);
  }
  const byDue = (a: QueuedContact<T>, b: QueuedContact<T>) =>
    (a.status.daysUntilDue ?? 0) - (b.status.daysUntilDue ?? 0) || importanceCmp(a, b);
  q.overdue.sort(byDue);
  q.today.sort(importanceCmp);
  q.thisWeek.sort(byDue);
  q.upcoming.sort(byDue);
  q.birthday.sort(
    (a, b) =>
      (a.status.daysUntilBirthday ?? 999) - (b.status.daysUntilBirthday ?? 999) || importanceCmp(a, b)
  );
  q.unscheduled.sort(importanceCmp);
  return q;
}

export type OutreachKpis = {
  overdue: number;
  today: number;
  birthday7: number;
  /** 이번 주(월~일)에 연락한 사람 수(중복 제외) */
  completedThisWeek: number;
};

export function buildKpis(
  contacts: QueueableContact[],
  metaMap: Record<string, OutreachMeta>,
  logs: OutreachLog[],
  today: string
): OutreachKpis {
  let overdue = 0;
  let todayCount = 0;
  let birthday7 = 0;
  const known = new Set<string>();
  for (const c of contacts) {
    known.add(c.id);
    const st = classifyContact(c, metaOf(metaMap, c.id), today);
    if (st.bucket === "overdue") overdue++;
    if (st.bucket === "today") todayCount++;
    if (st.birthdaySoon) birthday7++;
  }
  const { start, end } = weekRange(today);
  const done = new Set<string>();
  for (const l of logs) {
    if (l.contactedAt >= start && l.contactedAt <= end && known.has(l.contactId)) done.add(l.contactId);
  }
  return { overdue, today: todayCount, birthday7, completedThisWeek: done.size };
}

// ─────────────────────────────────────────────────────────────
// 맞춤 인사 문구 4종
// ─────────────────────────────────────────────────────────────

export type GreetingTemplateId = "checkin" | "followup" | "birthday" | "meetup";

export const GREETING_TEMPLATES: { id: GreetingTemplateId; label: string; caption: string }[] = [
  { id: "checkin", label: "안부·근황", caption: "오랜만에 안부 인사" },
  { id: "followup", label: "제안 후속", caption: "사업·협업 제안 후속 연락" },
  { id: "birthday", label: "생일 축하", caption: "생일 축하 인사" },
  { id: "meetup", label: "식사 약속", caption: "미팅·식사 약속 제안" },
];

export type GreetingContact = {
  name: string;
  title?: string | null;
  company?: string | null;
  whereMet?: string | null;
  note?: string | null;
};

const SENDER = "운호컴퍼니 최운호";

/** "김철수 대표님" — 직함이 없거나 '직원' 같은 일반 직책이면 "김철수님" */
export function honorificName(c: GreetingContact): string {
  const name = String(c.name ?? "").trim() || "선생";
  const title = String(c.title ?? "").trim();
  if (title && title !== "직원" && title !== "담당자" && title.length <= 6) return `${name} ${title}님`;
  return `${name}님`;
}

function memoText(memo: string | null | undefined): string {
  const one = String(memo ?? "").replace(/\s+/g, " ").trim();
  if (!one) return "";
  return one.length > 40 ? `${one.slice(0, 40)}…` : one;
}

function whereLine(c: GreetingContact, tail: string): string {
  const w = String(c.whereMet ?? "").trim();
  return w ? `지난번 ${w}에서 ${tail} ` : "";
}

/**
 * 맞춤 문구 생성. 확인되지 않은 사실은 지어내지 않는다 — 비어 있는 필드는 그 문장을 통째로 뺀다.
 * @param lastNote 직전 연락 메모(없으면 연락처 메모로 대체)
 */
export function buildGreeting(
  id: GreetingTemplateId,
  c: GreetingContact,
  lastNote?: string | null
): string {
  const honorific = honorificName(c);
  const company = String(c.company ?? "").trim();
  const memo = memoText(lastNote) || memoText(c.note);

  if (id === "birthday") {
    const where = whereLine(c, "뵌 기억이 납니다.");
    const lines = [
      `${honorific}, 생일 축하드립니다. ${SENDER}입니다.`,
      `${where}건강하시고 올 한 해 하시는 일 모두 잘 되시길 바랍니다.`,
      `${company ? `${company}의 일도 술술 풀리시길 바랍니다. ` : ""}좋은 하루 보내세요.`,
    ];
    return lines.join("\n");
  }

  if (id === "followup") {
    const lines = [
      `${honorific}, 안녕하세요. ${SENDER}입니다.`,
      "지난번 말씀드린 제안 건으로 후속 연락드립니다.",
      `${memo ? `지난번에 「${memo}」 관련해 말씀 나눴던 내용도 다시 여쭤봅니다. ` : ""}${
        company ? `${company}에서 검토하시는 데 참고가 될 내용이 있으면 정리해서 드리겠습니다. ` : ""
      }편하신 시간에 짧게 통화 가능하실지 궁금합니다.`,
    ];
    return lines.join("\n");
  }

  if (id === "meetup") {
    const where = whereLine(c, "뵌 이후로 오랜만에 인사드립니다.");
    const lines = [
      `${honorific}, 안녕하세요. ${SENDER}입니다.`,
      `${where}최근에 시간이 조금 여유가 생겨서 식사나 차 한잔 어떠실지 여쭤봅니다.`,
      `${company ? `${company}에서 하시는 일도 궁금합니다. ` : ""}편하신 날짜와 장소가 있으시면 알려 주세요. 맞춰서 준비하겠습니다.`,
    ];
    return lines.join("\n");
  }

  // checkin (기본)
  const where = whereLine(c, "뵌 이후로 오랜만에 연락드립니다.");
  const lines = [
    `${honorific}, 안녕하세요. ${SENDER}입니다.`,
    `${where}그동안 잘 지내셨는지 궁금합니다.`,
    `${company ? `${company}에서 하시는 일도 잘 되고 계신지요. ` : ""}짧게 답장 주셔도 좋습니다.`,
  ];
  return lines.join("\n");
}

/** 기본으로 골라 둘 문구: 생일이 임박했으면 생일 축하, 아니면 안부 */
export function suggestTemplate(status: { birthdaySoon: boolean }): GreetingTemplateId {
  return status.birthdaySoon ? "birthday" : "checkin";
}

export function mailSubject(id: GreetingTemplateId, c: GreetingContact): string {
  const name = String(c.name ?? "").trim() || "선생";
  if (id === "birthday") return `${name}님 생일 축하드립니다`;
  if (id === "followup") return `${name}님 제안 후속 연락드립니다`;
  if (id === "meetup") return `${name}님 식사 약속 제안드립니다`;
  return `${name}님 안부 인사드립니다`;
}

// ─────────────────────────────────────────────────────────────
// 스토어(로컬/서버 공통 모양) 조작
// ─────────────────────────────────────────────────────────────

export function emptyStore(): OutreachStore {
  return { version: 1, meta: {}, logs: [] };
}

function newLocalId(): string {
  try {
    const c = globalThis.crypto as Crypto | undefined;
    if (c && typeof c.randomUUID === "function") return c.randomUUID();
  } catch {
    /* ignore */
  }
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeMeta(raw: unknown): OutreachMeta {
  const x = (raw ?? {}) as Record<string, unknown>;
  const days = Number(x.recontactDays);
  return {
    importance: isImportance(x.importance) ? x.importance : "normal",
    recontactDays: Number.isFinite(days) && days > 0 ? Math.floor(days) : null,
    lastContactedAt: isValidDateStr(x.lastContactedAt) ? x.lastContactedAt : null,
    nextContactAt: isValidDateStr(x.nextContactAt) ? x.nextContactAt : null,
  };
}

function sanitizeLog(raw: unknown): OutreachLog | null {
  if (!raw || typeof raw !== "object") return null;
  const x = raw as Record<string, unknown>;
  if (typeof x.id !== "string" || typeof x.contactId !== "string" || !isValidDateStr(x.contactedAt)) return null;
  return {
    id: x.id,
    contactId: x.contactId,
    channel: isContactChannel(x.channel) ? x.channel : "sms",
    note: typeof x.note === "string" ? x.note : "",
    contactedAt: x.contactedAt,
    nextContactAt: isValidDateStr(x.nextContactAt) ? x.nextContactAt : null,
    createdAt: typeof x.createdAt === "string" ? x.createdAt : new Date(0).toISOString(),
  };
}

/** localStorage 문자열 → 스토어. 깨진 값은 안전하게 버린다. */
export function parseOutreachStore(raw: string | null | undefined): OutreachStore {
  const empty = emptyStore();
  if (!raw) return empty;
  try {
    const p = JSON.parse(raw) as Record<string, unknown>;
    if (!p || typeof p !== "object") return empty;
    const meta: Record<string, OutreachMeta> = {};
    if (p.meta && typeof p.meta === "object") {
      for (const [id, m] of Object.entries(p.meta as Record<string, unknown>)) {
        if (!id) continue;
        meta[id] = sanitizeMeta(m);
      }
    }
    const logs: OutreachLog[] = [];
    if (Array.isArray(p.logs)) {
      for (const l of p.logs) {
        const safe = sanitizeLog(l);
        if (safe) logs.push(safe);
      }
    }
    return { version: 1, meta, logs: sortLogs(logs) };
  } catch {
    return empty;
  }
}

export function serializeOutreachStore(store: OutreachStore): string {
  return JSON.stringify(store);
}

/** 연락 기록 정렬: 최근 연락일 → 늦게 만든 것 순 */
export function sortLogs(logs: OutreachLog[]): OutreachLog[] {
  return [...logs].sort((a, b) => {
    if (a.contactedAt !== b.contactedAt) return a.contactedAt < b.contactedAt ? 1 : -1;
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    return 0;
  });
}

/**
 * base(서버 또는 fixture) 위에 overlay(이 기기 저장분)를 합친다.
 * 기본은 overlay 우선. overlayMetaOnlyIfMissing=true 면 base에 없는 사람만 overlay 메타를 쓴다(서버 우선).
 */
export function mergeStores(
  base: OutreachStore,
  overlay: OutreachStore,
  opts?: { overlayMetaOnlyIfMissing?: boolean }
): OutreachStore {
  const meta: Record<string, OutreachMeta> = { ...base.meta };
  for (const [id, m] of Object.entries(overlay.meta)) {
    if (opts?.overlayMetaOnlyIfMissing && base.meta[id]) continue;
    meta[id] = m;
  }
  const seen = new Set(base.logs.map((l) => l.id));
  const logs = [...base.logs, ...overlay.logs.filter((l) => !seen.has(l.id))];
  return { version: 1, meta, logs: sortLogs(logs) };
}

export function setMetaInStore(
  store: OutreachStore,
  contactId: string,
  patch: Partial<OutreachMeta>
): OutreachStore {
  const prev = store.meta[contactId] ?? DEFAULT_META;
  const next: OutreachMeta = {
    importance: patch.importance !== undefined ? patch.importance : prev.importance,
    recontactDays: patch.recontactDays !== undefined ? patch.recontactDays : prev.recontactDays,
    lastContactedAt: patch.lastContactedAt !== undefined ? patch.lastContactedAt : prev.lastContactedAt,
    nextContactAt: patch.nextContactAt !== undefined ? patch.nextContactAt : prev.nextContactAt,
  };
  return { ...store, meta: { ...store.meta, [contactId]: next } };
}

export type RecordOutreachInput = {
  contactId: string;
  channel: ContactChannel;
  note?: string;
  contactedAt: string;
  nextContactAt?: string | null;
  /** 다음 연락 주기(일). undefined면 기존 값 유지, null이면 지움 */
  recontactDays?: number | null;
  id?: string;
  createdAt?: string;
};

/** 연락 완료 기록을 스토어에 추가하고, 이 사람의 마지막 연락일·다음 연락일·주기를 갱신한다. */
export function recordOutreachInStore(
  store: OutreachStore,
  input: RecordOutreachInput
): { store: OutreachStore; log: OutreachLog } {
  const prev = store.meta[input.contactId] ?? DEFAULT_META;
  const createdAt = input.createdAt ?? new Date().toISOString();
  const log: OutreachLog = {
    id: input.id ?? newLocalId(),
    contactId: input.contactId,
    channel: input.channel,
    note: String(input.note ?? "").trim(),
    contactedAt: input.contactedAt,
    nextContactAt: input.nextContactAt ?? null,
    createdAt,
  };
  const nextMeta: OutreachMeta = {
    ...prev,
    lastContactedAt: input.contactedAt,
    nextContactAt: input.nextContactAt ?? null,
    recontactDays: input.recontactDays !== undefined ? input.recontactDays : prev.recontactDays,
  };
  return {
    store: {
      version: 1,
      meta: { ...store.meta, [input.contactId]: nextMeta },
      logs: sortLogs([log, ...store.logs]),
    },
    log,
  };
}

/** 특정 인맥의 기록만 최신순 */
export function logsForContact(logs: OutreachLog[], contactId: string): OutreachLog[] {
  return sortLogs(logs.filter((l) => l.contactId === contactId));
}

/** 직전 연락 메모(최신 기록 중 메모가 있는 것) */
export function latestNoteFor(logs: OutreachLog[], contactId: string): string {
  const list = logsForContact(logs, contactId);
  for (const l of list) if (l.note && l.note.trim()) return l.note.trim();
  return "";
}

// ─────────────────────────────────────────────────────────────
// 명함·B2B 리드 매칭 힌트
// ─────────────────────────────────────────────────────────────

export type BusinessCardHintSource = {
  id: string;
  name?: string | null;
  company?: string | null;
  position?: string | null;
  mobile?: string | null;
  officePhone?: string | null;
  email?: string | null;
};

export type CrmLeadHintSource = {
  id: string;
  name?: string | null;
  kind?: string | null;
  contact?: string | null;
  stage?: string | null;
  nextFollowUp?: string | null;
};

export type MatchHint = {
  cards: { id: string; label: string }[];
  leads: { id: string; label: string }[];
};

export type HintContact = {
  id: string;
  contact?: string | null;
  contact2?: string | null;
  email?: string | null;
};

/** 같은 번호/이메일을 쓰는 명함과 B2B 리드를 찾아 인맥별 힌트로 묶는다. */
export function buildMatchHints(
  contacts: HintContact[],
  cards: BusinessCardHintSource[],
  leads: CrmLeadHintSource[]
): Record<string, MatchHint> {
  const byPhone = new Map<string, string[]>();
  const byEmail = new Map<string, string[]>();
  const push = (map: Map<string, string[]>, key: string, id: string) => {
    const list = map.get(key);
    if (list) {
      if (!list.includes(id)) list.push(id);
    } else map.set(key, [id]);
  };

  for (const c of contacts) {
    for (const raw of [c.contact, c.contact2]) {
      const p = normalizePhone(raw);
      if (p.length >= 9) push(byPhone, p, c.id);
    }
    const em = String(c.email ?? "").trim().toLowerCase();
    if (isValidEmail(em)) push(byEmail, em, c.id);
  }

  const out: Record<string, MatchHint> = {};
  const ensure = (id: string): MatchHint => {
    if (!out[id]) out[id] = { cards: [], leads: [] };
    return out[id];
  };

  for (const card of cards) {
    const ids = new Set<string>();
    for (const raw of [card.mobile, card.officePhone]) {
      const p = normalizePhone(raw);
      if (p.length >= 9) for (const id of byPhone.get(p) ?? []) ids.add(id);
    }
    const em = String(card.email ?? "").trim().toLowerCase();
    if (isValidEmail(em)) for (const id of byEmail.get(em) ?? []) ids.add(id);
    for (const id of ids) {
      ensure(id).cards.push({ id: card.id, label: [card.name, card.company].filter(Boolean).join(" · ") || "명함" });
    }
  }

  for (const lead of leads) {
    const raw = String(lead.contact ?? "").trim();
    const ids = new Set<string>();
    if (raw.includes("@")) {
      if (isValidEmail(raw)) for (const id of byEmail.get(raw.toLowerCase()) ?? []) ids.add(id);
    } else {
      const p = normalizePhone(raw);
      if (p.length >= 9) for (const id of byPhone.get(p) ?? []) ids.add(id);
    }
    for (const id of ids) {
      ensure(id).leads.push({ id: lead.id, label: [lead.name, lead.stage].filter(Boolean).join(" · ") || "리드" });
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────
// 브라우저 localStorage 얇은 래퍼 (서버/테스트에선 no-op)
// ─────────────────────────────────────────────────────────────

export function loadOutreachStore(): OutreachStore {
  try {
    if (typeof window === "undefined" || !window.localStorage) return emptyStore();
    return parseOutreachStore(window.localStorage.getItem(OUTREACH_STORAGE_KEY));
  } catch {
    return emptyStore();
  }
}

export function saveOutreachStore(store: OutreachStore): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(OUTREACH_STORAGE_KEY, serializeOutreachStore(store));
  } catch {
    /* 저장 불가(사생활 모드 등) — 화면 상태는 유지 */
  }
}

/** 상태 뱃지 문구: 지연 5일 · 오늘 · D-3 · D-12 · 예약 전 */
export function dueLabel(status: ContactStatus): string {
  if (status.bucket === "overdue") return `${Math.abs(status.daysUntilDue ?? 0)}일 지연`;
  if (status.bucket === "today") return "오늘 연락";
  if (status.daysUntilDue !== null && (status.bucket === "thisWeek" || status.bucket === "upcoming")) {
    return `D-${status.daysUntilDue}`;
  }
  return "예약 전";
}

/** 생일 뱃지 문구: 오늘 생일 · 생일 D-3 · (없으면 null) */
export function birthdayLabel(status: ContactStatus): string | null {
  if (status.daysUntilBirthday === null || !status.birthdaySoon) return null;
  if (status.daysUntilBirthday === 0) return "오늘 생일";
  return `생일 D-${status.daysUntilBirthday}`;
}
