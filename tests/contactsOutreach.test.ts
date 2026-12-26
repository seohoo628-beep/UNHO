// 인맥 연락 시스템(/contacts) 순수 로직 + 안전장치 테스트.
//  · 재연락 D-day(지연·오늘·이번 주·예정) · 생일 D-7 계산
//  · 전화번호 정규화 · sms:/tel:/mailto: 링크(Android/iOS)
//  · 맞춤 문구 4종(안부·제안 후속·생일·식사 약속)
//  · localStorage 스토어 조작 · 명함/B2B 리드 매칭 힌트
//  · 0115 마이그레이션 미적용 시에도 500 없이 임시 저장으로 동작하는지(소스 검증)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  DEFAULT_META,
  GREETING_TEMPLATES,
  IMPORTANCE_LABEL,
  MY_CARD_URL,
  OUTREACH_STORAGE_KEY,
  RECONTACT_PRESETS,
  RECORD_PRESETS,
  addDays,
  birthdayLabel,
  buildGreeting,
  buildKpis,
  buildMailtoHref,
  buildMatchHints,
  buildSmsHref,
  buildTelHref,
  classifyContact,
  computeDueDate,
  daysUntilBirthday,
  diffDays,
  dueLabel,
  emptyStore,
  formatDateKo,
  honorificName,
  latestNoteFor,
  mailSubject,
  mergeStores,
  metaOf,
  normalizePhone,
  parseBirthday,
  parseOutreachStore,
  pickPhone,
  recordOutreachInStore,
  seoulTodayStr,
  serializeOutreachStore,
  setMetaInStore,
  sortLogs,
  splitQueue,
  suggestTemplate,
  weekRange,
  withCardLink,
  type OutreachLog,
  type OutreachMeta,
  type OutreachStore,
} from "../src/lib/contactsOutreach";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const TODAY = "2026-12-26"; // 토요일

function meta(p: Partial<OutreachMeta> = {}): OutreachMeta {
  return { ...DEFAULT_META, ...p };
}

function log(p: Partial<OutreachLog> = {}): OutreachLog {
  return {
    id: p.id ?? `l-${Math.random()}`,
    contactId: p.contactId ?? "c1",
    channel: p.channel ?? "sms",
    note: p.note ?? "",
    contactedAt: p.contactedAt ?? TODAY,
    nextContactAt: p.nextContactAt ?? null,
    createdAt: p.createdAt ?? "2026-12-26T01:00:00.000Z",
    ...p,
  };
}

// ── 날짜 ──
test("날짜 계산: addDays·diffDays·weekRange(월~일)·서울 오늘·한국어 표기", () => {
  assert.equal(addDays("2026-12-26", 30), "2027-01-25");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(addDays("2024-02-28", 1), "2024-02-29"); // 윤년
  assert.equal(diffDays("2026-12-26", "2027-01-25"), 30);
  assert.equal(diffDays("2026-12-26", "2026-12-20"), -6);

  // 2026-12-26(토) 이 속한 주: 월 12-21 ~ 일 12-27
  assert.deepEqual(weekRange("2026-12-26"), { start: "2026-12-21", end: "2026-12-27" });
  // 월요일은 그날이 시작
  assert.deepEqual(weekRange("2026-12-21"), { start: "2026-12-21", end: "2026-12-27" });
  // 일요일은 그 주의 끝
  assert.deepEqual(weekRange("2026-12-27"), { start: "2026-12-21", end: "2026-12-27" });
  // 해가 바뀌는 주
  assert.deepEqual(weekRange("2027-01-01"), { start: "2026-12-28", end: "2027-01-03" });

  // UTC 15:30 은 서울에서는 다음 날 00:30
  assert.equal(seoulTodayStr(new Date("2026-12-26T15:30:00Z")), "2026-12-27");
  assert.equal(seoulTodayStr(new Date("2026-12-26T14:59:00Z")), "2026-12-26");

  assert.equal(formatDateKo("2026-12-26"), "12월 26일 (토)");
  assert.equal(formatDateKo("2027-01-25"), "1월 25일 (월)");
  assert.equal(formatDateKo(null), "");
});

// ── 전화번호 ──
test("전화번호 정규화: 하이픈·공백·국가번호(+82)·0 누락·여러 번호·짧은 번호", () => {
  assert.equal(normalizePhone("010-1234-5678"), "01012345678");
  assert.equal(normalizePhone("010 1234 5678"), "01012345678");
  assert.equal(normalizePhone("+82 10-1234-5678"), "01012345678");
  assert.equal(normalizePhone("+82-10-1234-5678"), "01012345678");
  assert.equal(normalizePhone("821012345678"), "01012345678");
  assert.equal(normalizePhone("+82 2-555-1234"), "025551234");
  assert.equal(normalizePhone("02-555-1234"), "025551234");
  assert.equal(normalizePhone("1012345678"), "01012345678");
  assert.equal(normalizePhone("010-1234-5678 / 02-555-1234"), "01012345678"); // 여러 개면 첫 번째
  assert.equal(normalizePhone("+1 (415) 555-0123"), "+14155550123");
  assert.equal(normalizePhone("1588-1234"), "15881234"); // 대표번호(8자리)는 유지
  assert.equal(normalizePhone("1234"), ""); // 너무 짧으면 빈 값
  assert.equal(normalizePhone(""), "");
  assert.equal(normalizePhone(null), "");

  assert.equal(pickPhone({ contact: "", contact2: "010-9999-0000" }), "01099990000");
  assert.equal(pickPhone({ contact: "010-1234-5678", contact2: "010-9999-0000" }), "01012345678");
});

test("1탭 연락 링크: sms는 Android ?body= / iOS &body=, tel·mailto·명함 링크", () => {
  const body = "김철수 대표님, 안녕하세요.\n운호컴퍼니 최운호입니다.";
  const enc = encodeURIComponent(body);

  assert.equal(buildSmsHref("010-1234-5678", body, false), `sms:01012345678?body=${enc}`);
  assert.equal(buildSmsHref("010-1234-5678", body, true), `sms:01012345678&body=${enc}`);
  assert.equal(buildSmsHref("010-1234-5678"), "sms:01012345678");
  assert.equal(buildSmsHref("", body), "");
  assert.equal(buildTelHref("010-1234-5678"), "tel:01012345678");
  assert.equal(buildTelHref("없음"), "");

  assert.equal(buildMailtoHref("a@b.com", "제목", "본문"), `mailto:a@b.com?subject=${encodeURIComponent("제목")}&body=${encodeURIComponent("본문")}`);
  assert.equal(buildMailtoHref("a@b.com"), "mailto:a@b.com");
  assert.equal(buildMailtoHref("not-an-email", "제목", "본문"), "");
  assert.equal(buildMailtoHref("", "제목"), "");

  // 명함 링크 토글: 붙였다 떼면 원래 문구로 돌아오고, 두 번 붙여도 한 번만
  const withCard = withCardLink(body, true);
  assert.ok(withCard.endsWith(`\n\n${MY_CARD_URL}`));
  assert.equal(withCardLink(withCard, false), body);
  assert.equal(withCardLink(withCardLink(body, true), true), withCard);
  assert.equal(MY_CARD_URL, "https://unho.vercel.app/card");
});

// ── 생일 ──
test("생일 파싱: 연도형·월일형·한국어·음력 표시·잘못된 값", () => {
  assert.deepEqual(parseBirthday("1988-03-14"), { month: 3, day: 14, lunar: false });
  assert.deepEqual(parseBirthday("1988.3.14"), { month: 3, day: 14, lunar: false });
  assert.deepEqual(parseBirthday("1988년 3월 14일"), { month: 3, day: 14, lunar: false });
  assert.deepEqual(parseBirthday("3/14"), { month: 3, day: 14, lunar: false });
  assert.deepEqual(parseBirthday("03-14"), { month: 3, day: 14, lunar: false });
  assert.deepEqual(parseBirthday("3월 14일"), { month: 3, day: 14, lunar: false });
  assert.deepEqual(parseBirthday("음력 8/15"), { month: 8, day: 15, lunar: true });
  assert.deepEqual(parseBirthday("1988-03-14 / 3/14"), { month: 3, day: 14, lunar: false });
  assert.equal(parseBirthday("1988년생"), null); // 월·일 없음 ← 지어내지 않는다
  assert.equal(parseBirthday("13/40"), null);
  assert.equal(parseBirthday("2/30"), null);
  assert.equal(parseBirthday(""), null);
  assert.equal(parseBirthday(null), null);
});

test("생일 D-day: 오늘·D-7 경계·연말 넘김·윤년 2/29·음력 제외", () => {
  assert.equal(daysUntilBirthday("12-26", TODAY), 0);
  assert.equal(daysUntilBirthday("12월 27일", TODAY), 1);
  assert.equal(daysUntilBirthday("1/2", TODAY), 7); // 연말을 넘어 D-7
  assert.equal(daysUntilBirthday("1/3", TODAY), 8); // D-7 밖
  assert.equal(daysUntilBirthday("12-25", TODAY), 364); // 올해는 지났고 내년 생일
  assert.equal(daysUntilBirthday("1988-12-26", TODAY), 0);
  // 2월 29일생: 2027년(평년)에는 2월 28일에 챙긴다
  assert.equal(daysUntilBirthday("2/29", "2027-02-27"), 1);
  // 음력은 환산하지 않는다
  assert.equal(daysUntilBirthday("음력 8/15", TODAY), null);
  // 생일 없음
  assert.equal(daysUntilBirthday("", TODAY), null);
});

// ── 분류 ──
test("다음 연락일: 직접 지정 → 없으면 마지막 연락일 + 주기", () => {
  assert.equal(computeDueDate(meta()), null);
  assert.equal(computeDueDate(meta({ lastContactedAt: "2026-11-26", recontactDays: 30 })), "2026-12-26");
  assert.equal(
    computeDueDate(meta({ lastContactedAt: "2026-11-26", recontactDays: 30, nextContactAt: "2027-01-10" })),
    "2027-01-10"
  );
  assert.equal(computeDueDate(meta({ lastContactedAt: "2026-11-26", recontactDays: null })), null);
});

test("큐 분류: 지연됨(빨강)·오늘(주황)·이번 주(초록)·예정·예약 전 + 생일 D-7", () => {
  const c = { birthday: "" };
  // 6일 지연
  let st = classifyContact(c, meta({ nextContactAt: "2026-12-20" }), TODAY);
  assert.equal(st.bucket, "overdue");
  assert.equal(st.daysUntilDue, -6);
  assert.equal(dueLabel(st), "6일 지연");

  // 오늘
  st = classifyContact(c, meta({ nextContactAt: "2026-12-26" }), TODAY);
  assert.equal(st.bucket, "today");
  assert.equal(dueLabel(st), "오늘 연락");

  // 이번 주(D-1 ~ D-7)
  st = classifyContact(c, meta({ nextContactAt: "2026-12-27" }), TODAY);
  assert.equal(st.bucket, "thisWeek");
  assert.equal(dueLabel(st), "D-1");
  st = classifyContact(c, meta({ nextContactAt: "2027-01-02" }), TODAY);
  assert.equal(st.bucket, "thisWeek");
  assert.equal(dueLabel(st), "D-7");

  // 그 이후 예정
  st = classifyContact(c, meta({ nextContactAt: "2027-01-03" }), TODAY);
  assert.equal(st.bucket, "upcoming");
  assert.equal(dueLabel(st), "D-8");

  // 예약 전
  st = classifyContact(c, meta(), TODAY);
  assert.equal(st.bucket, "none");
  assert.equal(st.dueDate, null);
  assert.equal(dueLabel(st), "예약 전");

  // 주기로 계산: 11-26 연락 + 30일 = 12-26 오늘
  st = classifyContact(c, meta({ lastContactedAt: "2026-11-26", recontactDays: 30 }), TODAY);
  assert.equal(st.bucket, "today");

  // 생일 D-7
  st = classifyContact({ birthday: "12-30" }, meta(), TODAY);
  assert.equal(st.birthdaySoon, true);
  assert.equal(st.birthdayToday, false);
  assert.equal(birthdayLabel(st), "생일 D-4");
  st = classifyContact({ birthday: "12-26" }, meta(), TODAY);
  assert.equal(birthdayLabel(st), "오늘 생일");
  st = classifyContact({ birthday: "1-5" }, meta(), TODAY);
  assert.equal(st.birthdaySoon, false);
  assert.equal(birthdayLabel(st), null);
  // 음력 생일은 D-7 로 잡지 않는다
  st = classifyContact({ birthday: "음력 12/30" }, meta(), TODAY);
  assert.equal(st.birthdaySoon, false);
});

test("큐 정렬·분할: 지연은 오래된 순 → 중요도 → 이름, 생일은 임박한 순", () => {
  const contacts = [
    { id: "a", name: "김가", birthday: "" },
    { id: "b", name: "나다", birthday: "12-28" },
    { id: "c", name: "박라", birthday: "" },
    { id: "d", name: "최마", birthday: "12-26" },
    { id: "e", name: "정바", birthday: "" },
    { id: "f", name: "한사", birthday: "" },
  ];
  const metaMap: Record<string, OutreachMeta> = {
    a: meta({ nextContactAt: "2026-12-24", importance: "normal" }),
    b: meta({ nextContactAt: "2026-12-20", importance: "core" }),
    c: meta({ nextContactAt: "2026-12-24", importance: "vip" }),
    d: meta({ nextContactAt: "2026-12-26", importance: "normal" }),
    e: meta({ nextContactAt: "2026-12-30", importance: "vip" }),
    f: meta({ nextContactAt: "2027-02-01", importance: "normal" }),
  };
  const q = splitQueue(contacts, metaMap, TODAY);
  assert.deepEqual(q.overdue.map((x) => x.contact.id), ["b", "c", "a"]); // 6일 지연 → 2일 지연(중요도 vip가 일반보다 먼저)
  assert.deepEqual(q.today.map((x) => x.contact.id), ["d"]);
  assert.deepEqual(q.thisWeek.map((x) => x.contact.id), ["e"]);
  assert.deepEqual(q.upcoming.map((x) => x.contact.id), ["f"]);
  assert.deepEqual(q.birthday.map((x) => x.contact.id), ["d", "b"]); // 오늘 생일 → D-2
  assert.equal(q.unscheduled.length, 0);

  // 메타가 없는 사람은 예약 전으로
  const q2 = splitQueue([{ id: "z", name: "미정", birthday: "" }], {}, TODAY);
  assert.equal(q2.unscheduled.length, 1);
  assert.equal(q2.today.length, 0);
});

test("KPI: 지연·오늘·생일 D-7·이번 주 완료(중복 인원은 1명, 주 경계는 월~일)", () => {
  const contacts = [
    { id: "a", name: "김가", birthday: "12-30" },
    { id: "b", name: "나다", birthday: "" },
    { id: "c", name: "박라", birthday: "" },
    { id: "d", name: "최마", birthday: "01-10" },
  ];
  const metaMap: Record<string, OutreachMeta> = {
    a: meta({ nextContactAt: "2026-12-20" }),
    b: meta({ nextContactAt: "2026-12-26" }),
    c: meta({ nextContactAt: "2026-12-28" }),
    d: meta({ lastContactedAt: "2026-11-20", recontactDays: 30 }), // 12-20 지연
  };
  const logs: OutreachLog[] = [
    log({ id: "1", contactId: "a", contactedAt: "2026-12-21" }), // 이번 주 월요일
    log({ id: "2", contactId: "a", contactedAt: "2026-12-23" }), // 같은 사람 두 번 → 1명
    log({ id: "3", contactId: "b", contactedAt: "2026-12-27" }), // 이번 주 일요일
    log({ id: "4", contactId: "c", contactedAt: "2026-12-20" }), // 지난주 일요일 → 제외
    log({ id: "5", contactId: "d", contactedAt: "2026-12-28" }), // 다음 주 월요일 → 제외
    log({ id: "6", contactId: "없는사람", contactedAt: TODAY }), // 삭제된 인맥 → 제외
  ];
  const k = buildKpis(contacts, metaMap, logs, TODAY);
  assert.equal(k.overdue, 2); // a, d
  assert.equal(k.today, 1); // b
  assert.equal(k.birthday7, 1); // a (D-4)
  assert.equal(k.completedThisWeek, 2); // a, b
});

// ── 맞춤 문구 ──
const FULL = {
  name: "김철수",
  title: "대표",
  company: "한빛컴퍼니",
  whereMet: "2026 서울 브랜드 포럼",
  note: "자사몰 제휴 상담",
};

test("맞춤 문구 4종: 이름·직함·회사·만난 곳·직전 메모를 자연스럽게 채운다", () => {
  assert.equal(honorificName(FULL), "김철수 대표님");
  assert.equal(honorificName({ name: "김철수", title: "직원" }), "김철수님");
  assert.equal(honorificName({ name: "김철수", title: "" }), "김철수님");

  assert.deepEqual(GREETING_TEMPLATES.map((t) => t.id), ["checkin", "followup", "birthday", "meetup"]);
  assert.deepEqual(GREETING_TEMPLATES.map((t) => t.label), ["안부·근황", "제안 후속", "생일 축하", "식사 약속"]);

  const checkin = buildGreeting("checkin", FULL, "");
  assert.ok(checkin.startsWith("김철수 대표님, 안녕하세요. 운호컴퍼니 최운호입니다."));
  assert.ok(checkin.includes("2026 서울 브랜드 포럼"));
  assert.ok(checkin.includes("한빛컴퍼니"));

  const followup = buildGreeting("followup", FULL, "샘플 발송 후 회신 대기");
  assert.ok(followup.includes("지난번 말씀드린 제안 건으로 후속 연락드립니다."));
  assert.ok(followup.includes("「샘플 발송 후 회신 대기」")); // 직전 메모
  assert.ok(followup.includes("한빛컴퍼니"));
  // 직전 메모가 없으면 연락처 메모를 쓴다
  const followup2 = buildGreeting("followup", FULL, "");
  assert.ok(followup2.includes("「자사몰 제휴 상담」"));

  const birthday = buildGreeting("birthday", FULL, "");
  assert.ok(birthday.includes("김철수 대표님, 생일 축하드립니다. 운호컴퍼니 최운호입니다."));
  assert.ok(birthday.includes("2026 서울 브랜드 포럼"));

  const meetup = buildGreeting("meetup", FULL, "");
  assert.ok(meetup.includes("식사나 차 한잔"));
  assert.ok(meetup.includes("한빛컴퍼니"));

  // 4종 모두 이모지 없음 · 서명 고정
  for (const t of GREETING_TEMPLATES) {
    const text = buildGreeting(t.id, FULL, "통화");
    assert.ok(!/\p{Extended_Pictographic}/u.test(text), `${t.id} 문구에 이모지가 있으면 안 됩니다`);
    assert.ok(text.includes("운호컴퍼니 최운호"));
  }

  // 기본값 선택: 생일 임박이면 생일 축하, 아니면 안부
  assert.equal(suggestTemplate({ birthdaySoon: true }), "birthday");
  assert.equal(suggestTemplate({ birthdaySoon: false }), "checkin");
  assert.equal(mailSubject("birthday", FULL), "김철수님 생일 축하드립니다");
  assert.equal(mailSubject("checkin", { name: "김철수" }), "김철수님 안부 인사드립니다");
});

test("맞춤 문구: 비어 있는 정보는 지어내지 않는다(없는 문장은 통째로 빠짐)", () => {
  const minimal = { name: "이영희" };
  const checkin = buildGreeting("checkin", minimal, "");
  assert.equal(
    checkin,
    "이영희님, 안녕하세요. 운호컴퍼니 최운호입니다.\n그동안 잘 지내셨는지 궁금합니다.\n짧게 답장 주셔도 좋습니다."
  );
  const followup = buildGreeting("followup", minimal, "");
  assert.ok(!followup.includes("「")); // 메모 없음 → 메모 문장 없음
  assert.ok(!followup.includes("검토하시는 데")); // 회사 없음 → 회사 문장 없음
  const meetup = buildGreeting("meetup", minimal, "");
  assert.ok(!meetup.includes("지난번 "));
  const birthday = buildGreeting("birthday", minimal, "");
  assert.ok(!birthday.includes("지난번 "));
  // 긴 메모는 40자로 줄인다
  const longMemo = "가".repeat(60);
  const f = buildGreeting("followup", FULL, longMemo);
  assert.ok(f.includes("가".repeat(40) + "…"));
  assert.ok(!f.includes("가".repeat(41)));
});

// ── 스토어 ──
test("연락 완료 기록: 로그 추가 + 마지막 연락일·다음 연락일·주기 갱신", () => {
  let store: OutreachStore = emptyStore();
  store = setMetaInStore(store, "c1", { importance: "vip" });
  const r1 = recordOutreachInStore(store, {
    contactId: "c1",
    channel: "sms",
    note: "  안부 문자  ",
    contactedAt: TODAY,
    nextContactAt: "2027-01-25",
    recontactDays: 30,
    id: "log-1",
    createdAt: "2026-12-26T01:00:00.000Z",
  });
  assert.equal(r1.log.note, "안부 문자");
  assert.equal(r1.log.id, "log-1");
  const m = r1.store.meta.c1;
  assert.equal(m.importance, "vip"); // 중요도 유지
  assert.equal(m.lastContactedAt, TODAY);
  assert.equal(m.nextContactAt, "2027-01-25");
  assert.equal(m.recontactDays, 30);
  assert.equal(r1.store.logs.length, 1);

  // 분류: 기록 후 30일 뒤가 다음 연락일 → 오늘 큐에서 빠진다
  const st = classifyContact({ birthday: "" }, metaOf(r1.store.meta, "c1"), TODAY);
  assert.equal(st.bucket, "upcoming");
  assert.equal(st.dueDate, "2027-01-25");

  // 날짜 직접: 주기는 유지, 다음 연락일만 바뀐다
  const r2 = recordOutreachInStore(r1.store, {
    contactId: "c1",
    channel: "meet",
    note: "점심",
    contactedAt: TODAY,
    nextContactAt: "2027-03-01",
    id: "log-2",
    createdAt: "2026-12-26T02:00:00.000Z",
  });
  assert.equal(r2.store.meta.c1.recontactDays, 30);
  assert.equal(r2.store.meta.c1.nextContactAt, "2027-03-01");
  assert.equal(r2.store.logs.length, 2);
  assert.equal(r2.store.logs[0].id, "log-2"); // 최신이 앞
  assert.equal(latestNoteFor(r2.store.logs, "c1"), "점심");

  // 주기 없이 기록
  const r3 = recordOutreachInStore(emptyStore(), {
    contactId: "c2",
    channel: "call",
    contactedAt: TODAY,
    nextContactAt: null,
    id: "log-3",
  });
  assert.equal(r3.store.meta.c2.lastContactedAt, TODAY);
  assert.equal(r3.store.meta.c2.nextContactAt, null);
  assert.equal(r3.store.meta.c2.recontactDays, null);
  // 다음 연락일이 없고 주기도 없으면 예약 전
  assert.equal(classifyContact({ birthday: "" }, metaOf(r3.store.meta, "c2"), TODAY).bucket, "none");
});

test("localStorage 스토어: 직렬화 왕복·깨진 값 방어·병합(중복 로그 제거)", () => {
  const store: OutreachStore = {
    version: 1,
    meta: { c1: meta({ importance: "core", recontactDays: 14, lastContactedAt: "2026-12-01", nextContactAt: "2026-12-15" }) },
    logs: [log({ id: "a", contactId: "c1", contactedAt: "2026-12-01" }), log({ id: "b", contactId: "c1", contactedAt: "2026-12-10" })],
  };
  const round = parseOutreachStore(serializeOutreachStore(store));
  assert.deepEqual(round, { ...store, logs: sortLogs(store.logs) });
  assert.equal(OUTREACH_STORAGE_KEY, "unho:contacts-outreach:v1");

  // 깨진 JSON·이상한 값은 안전하게 무시
  assert.deepEqual(parseOutreachStore("{not json"), emptyStore());
  assert.deepEqual(parseOutreachStore(null), emptyStore());
  const messy = parseOutreachStore(
    JSON.stringify({
      meta: { x: { importance: "황제", recontactDays: -5, lastContactedAt: "2026-13-99", nextContactAt: "nope" }, y: null },
      logs: [{ id: 1 }, { id: "ok", contactId: "c1", channel: "carrier-pigeon", contactedAt: "2026-12-01" }, { id: "bad-date", contactId: "c1", contactedAt: "어제" }],
    })
  );
  assert.equal(messy.meta.x.importance, "normal");
  assert.equal(messy.meta.x.recontactDays, null);
  assert.equal(messy.meta.x.lastContactedAt, null);
  assert.equal(messy.logs.length, 1);
  assert.equal(messy.logs[0].channel, "sms");
  assert.equal(messy.logs[0].note, "");

  // 병합: base(서버) + overlay(이 기기). 같은 id 로그는 한 번만.
  const base: OutreachStore = { version: 1, meta: { c1: meta({ importance: "vip" }) }, logs: [log({ id: "a", contactedAt: "2026-12-01" })] };
  const overlay: OutreachStore = { version: 1, meta: { c1: meta({ importance: "normal" }), c2: meta({ importance: "core" }) }, logs: [log({ id: "a", contactedAt: "2026-12-01" }), log({ id: "b", contactedAt: "2026-12-10" })] };
  const merged = mergeStores(base, overlay);
  assert.equal(merged.meta.c1.importance, "normal"); // 기본은 overlay 우선(로컬이 진실)
  assert.equal(merged.meta.c2.importance, "core");
  assert.equal(merged.logs.length, 2);
  const mergedServerFirst = mergeStores(base, overlay, { overlayMetaOnlyIfMissing: true });
  assert.equal(mergedServerFirst.meta.c1.importance, "vip"); // 서버 우선
  assert.equal(mergedServerFirst.meta.c2.importance, "core"); // 서버에 없는 사람은 로컬에서 채움
});

// ── 명함·리드 힌트 ──
test("명함·B2B 리드 매칭: 같은 번호·이메일이면 카드에 힌트를 단다", () => {
  const contacts = [
    { id: "c1", contact: "010-1234-5678", contact2: "", email: "kim@hanbit.com" },
    { id: "c2", contact: "02-555-1234", contact2: "", email: "" },
    { id: "c3", contact: "010-0000-0000", contact2: "", email: "" },
  ];
  const cards = [
    { id: "card1", name: "김철수", company: "한빛컴퍼니", position: "대표", mobile: "+82 10-1234-5678", officePhone: "", email: "" },
    { id: "card2", name: "김철수", company: "한빛컴퍼니", position: "대표", mobile: "", officePhone: "", email: "KIM@hanbit.com" },
    { id: "card3", name: "무관", company: "다른회사", position: "", mobile: "010-7777-7777", officePhone: "", email: "other@x.com" },
    { id: "card4", name: "박라", company: "라컴퍼니", position: "", mobile: "", officePhone: "02-555-1234", email: "" },
  ];
  const leads = [
    { id: "lead1", name: "한빛컴퍼니", kind: "buyer", contact: "kim@hanbit.com", stage: "제안" },
    { id: "lead2", name: "김철수", kind: "seller", contact: "010-1234-5678", stage: "회신" },
    { id: "lead3", name: "무관리드", kind: "seller", contact: "010-8888-8888", stage: "발굴" },
  ];
  const hints = buildMatchHints(contacts, cards, leads);
  assert.deepEqual(hints.c1.cards.map((c) => c.id), ["card1", "card2"]);
  assert.equal(hints.c1.cards[0].label, "김철수 · 한빛컴퍼니");
  assert.deepEqual(hints.c1.leads.map((l) => l.id), ["lead1", "lead2"]);
  assert.deepEqual(hints.c2.cards.map((c) => c.id), ["card4"]);
  assert.equal(hints.c3, undefined); // 일치 없음
  assert.equal(hints.c1.leads[0].label, "한빛컴퍼니 · 제안");
});

// ── 소스 안전장치(마이그레이션 미적용 · 권한 · 외부 자동 발송 없음) ──
test("0115 마이그레이션: 컬럼·로그 테이블·CEO RLS 가 멱등 SQL 로 들어 있다", () => {
  const path = "../supabase/migrations/0115_contacts_outreach.sql";
  assert.ok(existsSync(new URL(path, import.meta.url)), "0115 마이그레이션 파일이 있어야 합니다");
  const sql = src(path);
  for (const col of ["importance", "recontact_days", "last_contacted_at", "next_contact_at"]) {
    assert.ok(new RegExp(`add column if not exists ${col}`).test(sql), `${col} 컬럼`);
  }
  assert.ok(sql.includes("create table if not exists public.contact_outreach_logs"));
  assert.ok(sql.includes("alter table public.contact_outreach_logs enable row level security"));
  assert.ok(sql.includes("using (public.current_user_is_ceo())"));
  assert.ok(sql.includes("with check (public.current_user_is_ceo())"));
  assert.ok(sql.includes("on delete cascade"));
  assert.ok(/channel\s+text not null check \(channel in \('sms', 'call', 'kakao', 'email', 'meet'\)\)/.test(sql));
  assert.ok(sql.includes("'vip', 'core', 'normal'"));
});

test("마이그레이션 전에도 500·빈 화면이 아니다: 서버 프로브 → localStorage 임시 저장 + 안내 배지", () => {
  const page = src("../src/app/(app)/contacts/page.tsx");
  // 컬럼·로그 테이블 프로브 결과로 migrationReady 를 정하고, 실패해도 화면은 그대로 그린다
  assert.ok(page.includes("id,importance,recontact_days,last_contacted_at,next_contact_at"));
  assert.ok(page.includes("from(\"contact_outreach_logs\")"));
  assert.ok(page.includes("const migrationReady = columnsReady && logsReady"));
  assert.ok(page.includes("isCeoUser(user)")); // 권한 가드 유지
  assert.ok(page.includes("if (!isCeoUser(user)) redirect(\"/\")"));
  // select * 로 기존 컬럼만 있어도 목록은 뜬다
  assert.ok(page.includes("from(\"contacts\").select(\"*\")"));

  const client = src("../src/app/(app)/contacts/ContactsClient.tsx");
  assert.ok(client.includes("DB 마이그레이션 적용 전에는 이 기기에 임시 저장됩니다"));
  assert.ok(client.includes("loadOutreachStore") && client.includes("saveOutreachStore"));
  assert.ok(client.includes("if (!migrationReady)"));
  assert.ok(client.includes("mergeStores")); // 새로고침해도 이 기기 기록 유지

  const actions = src("../src/app/(app)/contacts/actions.ts");
  assert.ok(actions.includes("export async function recordOutreach"));
  assert.ok(actions.includes("export async function saveOutreachMeta"));
  assert.ok(actions.includes("isOutreachSchemaMissing")); // 42703/42P01 이면 tableMissing=true 로 돌려준다
  assert.ok(actions.includes("if (!isCeoUser(user)) throw new Error")); // 기존 권한 가드 재사용
});

test("외부 자동 발송 없음: 1탭 링크(sms:/tel:/mailto:)와 복사만 쓴다 · 이모지 없는 새 UI", () => {
  const sheet = src("../src/app/(app)/contacts/OutreachSheet.tsx");
  assert.ok(sheet.includes("buildSmsHref") && sheet.includes("buildTelHref") && sheet.includes("buildMailtoHref"));
  assert.ok(sheet.includes("navigator.clipboard"));
  // 문자·메일 자동 발송 API 호출 없음
  assert.ok(!/fetch\(|sendSms|nodemailer|solapi|알리고|sendBulkSms/i.test(sheet));
  // 새 UI(시트)에 이모지 금지
  assert.ok(!/\p{Extended_Pictographic}/u.test(sheet), "연락 시트에 이모지가 있으면 안 됩니다");
  const sheetStrings = sheet.match(/["'`][^"'`]*[\uAC00-\uD7A3][^"'`]*["'`]/g) ?? [];
  assert.ok(sheetStrings.length > 10);

  // 시트는 ESC 로 닫히고 배경 스크롤을 잠근다
  assert.ok(sheet.includes("e.key === \"Escape\""));
  assert.ok(sheet.includes("document.body.style.overflow = \"hidden\""));

  // 큐 카드·KPI·탭 구성
  const client = src("../src/app/(app)/contacts/ContactsClient.tsx");
  for (const label of ["지연", "오늘 연락", "생일 D-7", "이번 주 완료"]) {
    assert.ok(client.includes(`>${label}<`) || client.includes(label), `KPI 라벨 ${label}`);
  }
  assert.ok(client.includes("href=\"/business-cards\"") && client.includes("href=\"/crm\""));
  // 원클릭 기록 버튼 30/60/90 은 RECONTACT_PRESETS(14/30/60/90) 에서 나온다
  assert.deepEqual([...RECONTACT_PRESETS], [14, 30, 60, 90]);
  assert.deepEqual([...RECORD_PRESETS], [30, 60, 90]); // 연락 완료 버튼: 30/60/90일 뒤 + 날짜 직접
  assert.ok(client.includes("recordOutreachInStore"));
  assert.equal(IMPORTANCE_LABEL.vip, "VIP");
});
