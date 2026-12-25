// 테이블허브 사진·캡처 자동 입력(2026-12-25): 예약·고객 / 식자재·원가 / 근무 스케줄 3곳 공용 인식 모듈(photoInput) 검증.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  applyPhotoIngredients, buildPhotoReservations, buildPhotoShifts, cleanStaffName, decimalOf, guessCategory,
  ingredientDupFlags, matchIngredient, matchStaff, normalizePhotoChannel, normalizePhotoIngredients,
  normalizePhotoReservations, normalizePhotoShifts, reservationDupFlags, resolvePhotoDate,
  samplePhotoIngredients, samplePhotoReservations, samplePhotoShifts, shiftDupFlags,
} from "../src/tablehub/lib/photoInput";
import type { Ingredient, Shift } from "../src/tablehub/lib/types";

test("예약 사진: 여러 건·여러 표기(오전/오후·점 표기·상대 날짜)를 한 번에 다듬는다", () => {
  const raw = {
    items: [
      { date: "12/26 (금)", time: "오후 6:30", name: "김하늘 님", party: "4명", phone: "010-1234-5678", channel: "캐치테이블", request: "창가 자리", resvNo: "" },
      { date: "2026.12.27", time: "19:00", name: "박준서", party: 2, phone: "", channel: "네이버", request: "", resvNo: "N-1024" },
      { date: "내일", time: "20시", name: "이서윤", party: "6", phone: "02-123-4567", channel: "카카오톡", request: "유아 의자", resvNo: "" },
      { date: "", time: "", name: "", party: 0 },
    ],
    unsure: ["time", "", 3],
  };
  const r = normalizePhotoReservations(raw, { year: 2026, today: "2026-12-25" });
  assert.equal(r.items.length, 3); // 빈 줄은 버린다
  assert.deepEqual(r.unsure, ["time"]);
  assert.deepEqual(r.items[0], { date: "2026-12-26", time: "18:30", name: "김하늘", party: 4, phone: "01012345678", channel: "캐치테이블", request: "창가 자리", resvNo: "" });
  assert.deepEqual(r.items[1], { date: "2026-12-27", time: "19:00", name: "박준서", party: 2, phone: "", channel: "네이버", request: "", resvNo: "N-1024" });
  // '내일'(2026-12-25 기준) = 12-26, 카카오톡 → 카카오, 지역번호(02)는 문자 받을 번호가 아니라 버린다
  assert.deepEqual(r.items[2], { date: "2026-12-26", time: "20:00", name: "이서윤", party: 6, phone: "", channel: "카카오", request: "유아 의자", resvNo: "" });
  // 배열만 돌려줘도(unsure 없이) 읽는다
  assert.equal(normalizePhotoReservations([{ date: "2026-12-30", time: "18:00", name: "최다건", party: 2 }], { year: 2026 }).items.length, 1);
  assert.equal(normalizePhotoReservations(null).items.length, 0);
});

test("식자재 사진: 품목 여러 건·단가 없으면 금액÷수량·수량 없으면 금액÷단가·분류 짐작", () => {
  const raw = {
    ingredients: [
      { name: "한우 등심", unit: "kg", qty: "10", unitPrice: "78,000원", vendor: "예시 축산", expiry: "2026-12-30", category: "" },
      { name: "대파", unit: "단", qty: 5, amount: 15000, vendor: "예시 식자재" },
      { name: "생닭", unit: "마리", qty: 0, unitPrice: 4800, amount: 48000 },
      { name: "양파", qty: "2.5", unitPrice: 1200, amount: 3000, expiry: "12/31" },
      { name: "", qty: 3 },
    ],
    unsure: ["expiry"],
  };
  const r = normalizePhotoIngredients(raw, { year: 2026 });
  assert.equal(r.items.length, 4);
  assert.deepEqual(r.unsure, ["expiry"]);
  assert.deepEqual(r.items[0], { name: "한우 등심", unit: "kg", qty: 10, unitPrice: 78000, vendor: "예시 축산", expiry: "2026-12-30", category: "육류" });
  assert.deepEqual(r.items[1], { name: "대파", unit: "단", qty: 5, unitPrice: 3000, vendor: "예시 식자재", expiry: "", category: "채소" });
  assert.deepEqual(r.items[2], { name: "생닭", unit: "마리", qty: 10, unitPrice: 4800, vendor: "", expiry: "", category: "육류" });
  assert.deepEqual(r.items[3], { name: "양파", unit: "", qty: 2.5, unitPrice: 1200, vendor: "", expiry: "2026-12-31", category: "채소" });
  assert.equal(decimalOf("1,500원"), 1500); assert.equal(decimalOf("1.5kg"), 1.5); assert.equal(decimalOf(""), 0); assert.equal(decimalOf(-3), 0);
  assert.equal(guessCategory("들기름"), "소스·양념"); assert.equal(guessCategory("코코넛워터"), "음료");
  assert.equal(guessCategory("버터"), "유제품"); assert.equal(guessCategory("쌀"), "곡물"); assert.equal(guessCategory("봉투"), "소모품");
  assert.equal(guessCategory("알 수 없는 품목"), "기타");
});

test("근무표 사진: 여러 건·오전/오후·한 칸에 적힌 시간 범위·직원 이름 정리", () => {
  const raw = {
    shifts: [
      { date: "12/26 (금)", staffName: "예시 직원 A(홀)", start: "오후 5시", end: "23:00", breakMin: "30분" },
      { date: "2026-12-27", staffName: "예시 매니저 B 님", time: "11:00~20:00" },
      { date: "내일", staffName: "김지은", start: "10시", end: "15:00" },
      { date: "", staffName: "" },
    ],
    unsure: ["staffName"],
  };
  const r = normalizePhotoShifts(raw, { year: 2026, today: "2026-12-25" });
  assert.equal(r.items.length, 3);
  assert.deepEqual(r.unsure, ["staffName"]);
  assert.deepEqual(r.items[0], { date: "2026-12-26", staffName: "예시 직원 A", start: "17:00", end: "23:00", breakMin: 30 });
  assert.deepEqual(r.items[1], { date: "2026-12-27", staffName: "예시 매니저 B", start: "11:00", end: "20:00", breakMin: 0 });
  assert.deepEqual(r.items[2], { date: "2026-12-26", staffName: "김지은", start: "10:00", end: "15:00", breakMin: 0 });
  assert.equal(cleanStaffName("김지은(홀)"), "김지은");
  assert.equal(cleanStaffName("김지은 님"), "김지은");
  // 표가 아니라 날짜별 직원 이름만 적힌 형태도 JSON 배열로 오면 그대로 읽는다
  assert.equal(normalizePhotoShifts([{ date: "2026-12-28", staffName: "김지은", start: "17:00", end: "23:00" }], { year: 2026 }).items.length, 1);
});

test("날짜·채널 다듬기", () => {
  assert.equal(resolvePhotoDate("12월 26일 (금)", 2026), "2026-12-26");
  assert.equal(resolvePhotoDate("오늘", 2026, "2026-12-25"), "2026-12-25");
  assert.equal(resolvePhotoDate("모레", 2026, "2026-12-25"), "2026-12-27");
  assert.equal(resolvePhotoDate("2026-12-26T18:30", 2026), "2026-12-26");
  assert.equal(resolvePhotoDate("언젠가", 2026), "");
  assert.equal(normalizePhotoChannel("캐치테이블 예약"), "캐치테이블");
  assert.equal(normalizePhotoChannel("네이버 예약"), "네이버");
  assert.equal(normalizePhotoChannel("카카오톡 알림"), "카카오");
  assert.equal(normalizePhotoChannel("전화 예약"), "전화");
  assert.equal(normalizePhotoChannel(""), "기타");
});

test("이름 자동 매칭: 직원·식자재 모두 공백 무시 완전 일치 → 하나만 걸리는 부분 일치", () => {
  const staff = [{ id: "s1", name: "예시 직원 A" }, { id: "s2", name: "예시 매니저 B" }, { id: "s3", name: "김지은" }];
  assert.equal(matchStaff(staff, "예시 직원 A(홀)")?.id, "s1");
  assert.equal(matchStaff(staff, "김지은 님")?.id, "s3");
  assert.equal(matchStaff(staff, "지은")?.id, "s3");
  assert.equal(matchStaff(staff, "예시"), undefined); // 둘 다 걸리면 고르지 않는다
  assert.equal(matchStaff(staff, ""), undefined);
  const ings = [{ id: "i1", name: "한우 등심" }, { id: "i2", name: "생닭" }];
  assert.equal(matchIngredient(ings, "한우등심")?.id, "i1");
  assert.equal(matchIngredient(ings, "등심")?.id, "i1");
  assert.equal(matchIngredient(ings, "대파"), undefined);
});

test("중복 의심 표시: 이미 있는 예약·같은 사진 안의 앞줄, 기존 근무·사진 안 중복", () => {
  const existing = [{ storeId: "daewoon" as const, date: "2026-12-25", time: "19:00", name: "박예시" }];
  assert.deepEqual(reservationDupFlags([
    { date: "2026-12-25", time: "19:00", name: "박예시" },
    { date: "2026-12-26", time: "18:30", name: "김하늘" },
    { date: "2026-12-26", time: "18:30", name: "김 하늘" },
  ], existing, "daewoon"), [true, false, true]);
  assert.deepEqual(reservationDupFlags([{ date: "2026-12-25", time: "19:00", name: "박예시" }], existing, "black"), [false]);
  assert.deepEqual(ingredientDupFlags([{ name: "대파" }, { name: "생닭" }, { name: "대 파" }]), [false, false, true]);

  const shifts: Shift[] = [{ id: "sh-old", kind: "shift", storeId: "black", staffId: "st-1", date: "2026-12-26", start: "10:00", end: "18:00" }];
  assert.deepEqual(shiftDupFlags(
    [{ date: "2026-12-26" }, { date: "2026-12-27" }, { date: "2026-12-27" }, { date: "2026-12-28" }],
    ["st-1", "st-1", "st-1", "st-2"], shifts,
  ), [
    { existing: true, dup: false }, { existing: false, dup: false }, { existing: false, dup: true }, { existing: false, dup: false },
  ]);
});

test("예약 저장: 체크한 줄만, 이미 있는 dedupKey 는 빼고 등록한다", () => {
  const all = [{ id: "rs-1", dedupKey: "reservation:daewoon:2026-12-25:19:00:박예시:4444" }];
  const base = { party: 2, phone: "", channel: "기타", request: "", resvNo: "", on: true };
  const rows = [
    { ...base, date: "2026-12-25", time: "19:00", name: "박예시", party: 6, phone: "01000004444", channel: "네이버" },
    { ...base, date: "2026-12-26", time: "18:30", name: "김하늘", party: 4, channel: "캐치테이블", request: "창가 자리" },
    { ...base, date: "2026-12-26", time: "19:00", name: "체크안함", on: false },
    { ...base, date: "2026-12-27", time: "", name: "예약번호", resvNo: "N-1024" },
  ];
  const r = buildPhotoReservations("daewoon", rows, all, () => "new-id");
  assert.equal(r.fresh.length, 2); assert.equal(r.dup, 1);
  assert.equal(r.fresh[0].dedupKey, "reservation:daewoon:2026-12-26:18:30:김하늘:");
  assert.deepEqual([r.fresh[0].kind, r.fresh[0].storeId, r.fresh[0].status, r.fresh[0].party, r.fresh[0].request, r.fresh[0].phone], ["reservation", "daewoon", "확정", 4, "창가 자리", undefined]);
  assert.equal(r.fresh[1].dedupKey, "reservation:daewoon:N-1024");
  assert.equal(buildPhotoReservations("daewoon", rows.filter((x) => x.on), all, () => "x").dup, 1);
  assert.equal(buildPhotoReservations("daewoon", [{ ...base, date: "", time: "", name: "날짜없음" }], [], () => "x").fresh.length, 0);
});

test("식자재 반영: 기존 품목은 재고·단가 업데이트, 새 품목은 신규 등록, 같은 품목 두 줄은 합산", () => {
  const ings: Ingredient[] = [
    { id: "ing-d1", kind: "ingredient", storeId: "daewoon", name: "한우 등심", category: "육류", unit: "kg", stock: 12, safety: 8, unitPrice: 78000, vendor: "예시 축산" },
    { id: "ing-d2", kind: "ingredient", storeId: "daewoon", name: "생닭", category: "육류", unit: "마리", stock: 24, safety: 15, unitPrice: 4800, vendor: "예시 계육" },
    { id: "ing-b1", kind: "ingredient", storeId: "black", name: "한우 채끝", category: "육류", unit: "kg", stock: 3, safety: 5, unitPrice: 92000, vendor: "예시 축산" },
  ];
  let n = 0;
  const out = applyPhotoIngredients(ings, "daewoon", [
    { name: "한우 등심", unit: "kg", qty: 10, unitPrice: 82000, vendor: "새 거래처", expiry: "", category: "육류", matchId: "ing-d1" },
    { name: "대파", unit: "단", qty: 5, unitPrice: 3000, vendor: "예시 식자재", expiry: "2026-12-30", category: "채소" },
    { name: "대파", unit: "단", qty: 3, unitPrice: 3000, vendor: "예시 식자재", expiry: "", category: "채소" },
    { name: "생닭", unit: "마리", qty: 20, unitPrice: 4800, vendor: "", expiry: "", category: "육류", matchId: "ing-d2" },
  ], () => `ing-new-${++n}`);
  assert.equal(out.length, 3); // 한우 등심(업데이트), 대파(신규·합산), 생닭(업데이트)
  assert.deepEqual([out[0].id, out[0].stock, out[0].prevPrice, out[0].unitPrice, out[0].vendor], ["ing-d1", 22, 78000, 82000, "예시 축산"]);
  assert.deepEqual([out[1].id, out[1].name, out[1].stock, out[1].unitPrice, out[1].category, out[1].safety, out[1].expiry], ["ing-new-1", "대파", 8, 3000, "채소", 0, "2026-12-30"]);
  // 같은 단가면 직전 단가를 남기지 않고, 다른 매장 품목은 건드리지 않는다
  assert.deepEqual([out[2].id, out[2].stock, out[2].unitPrice, out[2].prevPrice], ["ing-d2", 44, 4800, undefined]);
  assert.equal(ings[0].stock, 12); assert.equal(ings[2].stock, 3);
});

test("근무 저장: 직원 매칭된 줄만, 같은 직원·날짜 기존 근무는 덮어쓰고 사진 안 중복은 마지막 줄로", () => {
  const staff = [{ id: "st-1", storeId: "black" as const }, { id: "st-2", storeId: "black" as const }];
  const existing: Shift[] = [{ id: "sh-old", kind: "shift", storeId: "black", staffId: "st-1", date: "2026-12-26", start: "10:00", end: "18:00" }];
  let n = 0;
  const rows = [
    { date: "2026-12-26", staffName: "A", start: "17:00", end: "23:00", breakMin: 0, staffId: "st-1" },
    { date: "2026-12-27", staffName: "A", start: "17:00", end: "23:00", breakMin: 30, staffId: "st-1" },
    { date: "2026-12-27", staffName: "A", start: "18:00", end: "22:00", breakMin: 0, staffId: "st-1" },
    { date: "2026-12-28", staffName: "B", start: "11:00", end: "20:00", breakMin: 0, staffId: "st-2" },
    { date: "2026-12-28", staffName: "C", start: "11:00", end: "20:00", breakMin: 0, staffId: "st-unknown" },
    { date: "2026-12-29", staffName: "B", start: "", end: "20:00", breakMin: 0, staffId: "st-2" },
  ];
  const r = buildPhotoShifts(rows, staff, existing, () => `new-${++n}`);
  assert.equal(r.save.length, 3); assert.equal(r.overwrite, 1);
  const byKey = new Map(r.save.map((s) => [`${s.staffId}|${s.date}`, s]));
  assert.deepEqual([byKey.get("st-1|2026-12-26")!.id, byKey.get("st-1|2026-12-26")!.start, byKey.get("st-1|2026-12-26")!.end], ["sh-old", "17:00", "23:00"]);
  assert.deepEqual([byKey.get("st-1|2026-12-27")!.id, byKey.get("st-1|2026-12-27")!.start, byKey.get("st-1|2026-12-27")!.end], ["new-1", "18:00", "22:00"]);
  assert.deepEqual([byKey.get("st-2|2026-12-28")!.id, byKey.get("st-2|2026-12-28")!.storeId, byKey.get("st-2|2026-12-28")!.breakMin], ["new-2", "black", undefined]);
  assert.equal(byKey.has("st-2|2026-12-29"), false);
});

test("체험 화면 예시 결과: 예약·식자재·근무표 모두 여러 건", () => {
  const r = samplePhotoReservations("2026-12-25");
  assert.equal(r.length, 4);
  assert.equal(r[3].date, "2026-12-25"); assert.equal(r[3].name, "박예시"); // 체험 예약과 겹치는 중복 의심 예시
  const ing = samplePhotoIngredients("2026-12-25");
  assert.equal(ing.length, 4);
  assert.equal(ing[2].name, "대파"); assert.equal(ing[3].name, "대파");
  assert.equal(ing[2].expiry, "2026-12-30");
  const sh = samplePhotoShifts("2026-12-25");
  assert.equal(sh.length, 4);
  assert.equal(sh[0].staffName, "예시 직원 A"); assert.equal(sh[3].staffName, "김신규");
});

test("소스: 세 화면 상단에 사진·캡처 히어로와 미리보기 모달이 붙고 기존 기능은 남아 있다", () => {
  const root = new URL("../src/", import.meta.url);
  const read = (p: string) => readFileSync(new URL(p, root), "utf8");
  const cap = read("tablehub/components/PhotoCapture.tsx");
  const resv = read("app/tablehub/reservations/page.tsx");
  const inv = read("app/tablehub/inventory/page.tsx");
  const sch = read("app/tablehub/schedule/page.tsx");
  const actions = read("tablehub/server/actions.ts");

  // 공용 모듈: 3종 제목·카메라 촬영/앨범 선택·체험 안내·서버 인식 호출
  for (const t of ["사진·캡처로 예약 입력", "사진·캡처로 식자재 입력", "사진·캡처로 근무표 입력"]) assert.ok(cap.includes(t), t);
  assert.ok(cap.includes("사진·캡처 자동 입력"));
  assert.ok(cap.includes("accept=\"image/*\""));
  assert.ok(cap.includes("capture=\"environment\""));
  assert.ok(cap.includes("카메라로 촬영"));
  assert.ok(cap.includes("앨범·캡처에서 선택"));
  assert.ok(cap.includes("체험 화면에서는 자동 인식을 하지 않습니다. 예시 결과를 확인해 보세요."));
  assert.ok(cap.includes("thReadPhoto("));
  for (const k of ["th-photolist", "th-photorow", "중복 의심", "직원 미매칭", "기존 품목 업데이트", "신규 품목으로 등록", "th-shotsave"]) assert.ok(cap.includes(k), k);

  // 각 화면: PageHead 바로 아래 히어로, 모달 연결, 기존 기능 유지
  assert.ok(resv.includes("import { PhotoHero, ReservationPhotoModal } from \"@th/components/PhotoCapture\""));
  assert.ok(resv.indexOf("<PhotoHero kind=\"reservation\"") > resv.indexOf("<PageHead"));
  assert.ok(resv.includes("<ReservationPhotoModal"));
  for (const keep of ["알림 붙여넣기", "function PasteResv", "테이블 설정", "예약 목록 파일"]) assert.ok(resv.includes(keep), keep);

  assert.ok(inv.includes("import { IngredientPhotoModal, PhotoHero } from \"@th/components/PhotoCapture\""));
  assert.ok(inv.indexOf("<PhotoHero kind=\"ingredient\"") > inv.indexOf("<PageHead"));
  assert.ok(inv.includes("<IngredientPhotoModal"));
  for (const keep of ["레시피 등록", "function RecipeForm", "메뉴 판매 파일", "식자재 등록"]) assert.ok(inv.includes(keep), keep);

  assert.ok(sch.includes("import { PhotoHero, ShiftPhotoModal } from \"@th/components/PhotoCapture\""));
  assert.ok(sch.includes("{canEdit && <PhotoHero kind=\"shift\""));
  assert.ok(sch.includes("<ShiftPhotoModal"));
  for (const keep of ["지난주 복사", "function DayModal", "copyPrev"]) assert.ok(sch.includes(keep), keep);

  // 서버: 공용 인식 액션과 종류별 프롬프트·정규화
  assert.ok(actions.includes("export async function thReadPhoto(kind: PhotoKind, dataUrl: string)"));
  const i = actions.indexOf("const PHOTO_SYSTEM");
  assert.ok(i > 0);
  const block = actions.slice(i, actions.indexOf("export async function thAiText"));
  for (const k of ["캐치테이블", "거래명세서", "근무표", "여러 건", "unsure", "normalizePhotoReservations", "normalizePhotoIngredients", "normalizePhotoShifts"]) assert.ok(block.includes(k), k);
  // 기존 매입·매출 영수증 OCR 은 그대로 남아 있다
  assert.ok(actions.includes("export async function thReadReceipt"));
  assert.ok(actions.includes("export async function thReadSalesReceipt"));
});
