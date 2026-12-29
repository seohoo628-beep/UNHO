// 테이블허브 마케팅 채널 체크리스트 (2026-12-29 대표 지시
// "테이블허브 마케팅 체크리스트를 만들고 국내,글로벌 등록 해야할 채널들과 등록된 채널 체크도 추가해줘"
// + 추가 지시 "그외 마케팅 체크리스트에 추가할것들 다 넣어줘").
// 1) 기본 시드 55개(국내 15 · 글로벌 16 · SNS·콘텐츠 6 · 결제·매장오프라인 5 · 상시 운영·품질 루틴 13)와 대운목장 실제 등록 상태.
// 2) 구분·상태 필터, 완료율(완료 = 등록완료만), 체크 토글·상태 변경·최종 점검일.
// 3) 저장·권한: th_records(kind="mktChannel") 로 저장되고 매장 구성원(직원 포함)이 체크할 수 있다(장부 아님).
// 4) 화면: /tablehub/marketing/checklist 라우트와 사이드바·전체 메뉴 항목, 중첩 경로 활성 메뉴 하나만.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MARKETING_CATEGORIES, MARKETING_SEED, MARKETING_STATUSES,
  filterMarketingChannels, latestChecked, marketingChannelId, nextMarketingSort, seedMarketingChannels,
  setMarketingStatus, summarizeMarketingByCategory, summarizeMarketingChannels, toggleMarketingDone,
} from "../src/tablehub/lib/marketingChecklist";
import { activeNavHref, NAV, navAllowed } from "../src/tablehub/lib/nav";
import { canOf, hiddenKindsFor, LEDGER_KINDS, type MarketingChannel, type Role, type StoreId } from "../src/tablehub/lib/types";
import { kindWriteError, SYSTEM_KINDS, visibleRecordsFor } from "../src/tablehub/lib/tenant";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const TODAY = "2026-12-29";
const STORES: StoreId[] = ["daewoon", "black", "saebyeok", "matignon"];
const ROLES: Role[] = ["staff", "manager", "owner", "master", "guest"];

test("기본 시드: 55개 채널·루틴 — 국내 15 · 글로벌 16 · SNS·콘텐츠 6 · 결제·매장오프라인 5 · 상시 운영·품질 루틴 13, 키·이름 중복 없음", () => {
  assert.equal(MARKETING_SEED.length, 55);
  const byCat = Object.fromEntries(MARKETING_CATEGORIES.map((c) => [c, MARKETING_SEED.filter((s) => s.category === c).length]));
  assert.deepEqual(byCat, { "국내": 15, "글로벌": 16, "SNS·콘텐츠": 6, "결제·매장오프라인": 5, "상시 운영·품질 루틴": 13 });
  assert.equal(new Set(MARKETING_SEED.map((s) => s.key)).size, 55);
  assert.equal(new Set(MARKETING_SEED.map((s) => s.name)).size, 55);
  for (const s of MARKETING_SEED) assert.ok(MARKETING_STATUSES.includes(s.status), `${s.name} 상태 ${s.status}`);
});

test("기본 시드: 원래 19개 + 추가 지시 항목이 모두 들어 있고, 고덕지도·바이두지도는 분리됐다", () => {
  const names = MARKETING_SEED.map((s) => s.name);
  const must = [
    // 원래 국내 8
    "네이버 스마트플레이스", "네이버 예약", "네이버 플레이스 검색광고", "캐치테이블 파트너센터",
    "당근 비즈프로필", "카카오맵 / 카카오비즈니스", "티오더 메뉴 · 5개국어", "블루리본 / 미쉐린",
    // 원래 글로벌 11(마지막 합산 항목은 고덕지도·바이두지도로 분리)
    "Google 비즈니스 프로필", "Google Reserve / CatchTable Global", "Tripadvisor",
    "Apple Business Connect (Apple Maps)", "Yelp", "Creatrip (크리에이트립)", "Konest (코네스트)",
    "Klook (클룩)", "샤오홍슈 (小红书)", "따중디엔핑 (大众点评)", "고덕지도 (Amap)", "바이두지도 (百度地图)",
    // 추가 국내
    "다이닝코드", "식신", "카카오채널", "네이버 파워링크", "당근 동네광고",
    "네이버 블로그·카페 체험단", "배달앱 (배민·쿠팡이츠·요기요)",
    // 추가 SNS·콘텐츠
    "인스타그램 (국내·다국어 릴스)", "스레드", "유튜브 숏츠", "틱톡 (KO/EN/JP/ZH)",
    "메타 광고 (Instagram/Facebook)", "Lemon8 (동남아/일본)",
    // 추가 글로벌
    "KKday", "TraZy", "Visit Korea (한국관광공사)", "타베로그 (食べログ 코리아)",
    // 추가 결제·매장오프라인
    "알리페이 / 위챗페이 / 애플페이", "외국인 테이블텐트 (리뷰 시 주당의비결 1포)",
    "구글·따중디엔핑·샤오홍슈 리뷰 QR", "포토존 (화사·싸이 싸인벽)", "다국어 와이파이 안내",
    // 추가 상시 운영·품질 루틴 (섭외·SEO·리뷰 KPI·사진 품질)
    "푸드 인플루언서 지속 섭외", "네이버 블로거 지속 섭외", "해외 KOC(샤오홍슈·틱톡·인스타) 지속 섭외",
    "네이버 플레이스 SEO 최적화 세팅", "플레이스 주 1회 소식 변경", "구글 비즈니스 프로필 주 1회 게시물(Updates) 등록",
    "전 채널 상호·가격·영업시간 일치 정기 점검", "영수증 리뷰 하루 5개 이상 필수",
    "전 채널 리뷰 답글 24시간 내 작성", "외국인 구글·샤오홍슈·따중디엔핑 리뷰 확보",
    "메뉴 사진 실사 촬영 (AI 이미지 절대 금지)", "매장 내·외부·포토존 사진 실사 촬영 (AI 이미지 절대 금지)",
    "숏폼·릴스용 현장 퍼포먼스 실사 컷 확보",
  ];
  for (const n of must) assert.ok(names.includes(n), `시드에 「${n}」`);
  assert.ok(!names.includes("고덕지도 (Amap) / 바이두지도"), "합산 항목은 개별 분리");
  assert.ok(!names.some((n) => n.includes("블루리본 / 미쉐린 / 식신")), "식신은 개별 항목으로 분리");
});

test("대운목장 시드: 2026-12-29 실제 등록 상태 그대로 — 9 / 55 완료 (16%)", () => {
  const list = seedMarketingChannels("daewoon", TODAY);
  assert.equal(list.length, 55);
  assert.equal(new Set(list.map((c) => c.id)).size, 55);
  for (const c of list) {
    assert.equal(c.kind, "mktChannel");
    assert.equal(c.storeId, "daewoon");
    assert.equal(c.lastChecked, TODAY);
  }
  const sum = summarizeMarketingChannels(list);
  assert.deepEqual(sum, { total: 55, done: 9, pct: 16, byStatus: { "등록완료": 9, "검토중": 15, "미등록": 29, "보류": 2 } });
  const byCat = summarizeMarketingByCategory(list);
  assert.deepEqual([byCat["국내"].done, byCat["국내"].total], [6, 15]);
  assert.deepEqual([byCat["글로벌"].done, byCat["글로벌"].total], [1, 16]);
  assert.deepEqual([byCat["SNS·콘텐츠"].done, byCat["SNS·콘텐츠"].total], [1, 6]);
  assert.deepEqual([byCat["결제·매장오프라인"].done, byCat["결제·매장오프라인"].total], [1, 5]);
  assert.deepEqual([byCat["상시 운영·품질 루틴"].done, byCat["상시 운영·품질 루틴"].total], [0, 13]);
  assert.equal(byCat["상시 운영·품질 루틴"].byStatus["검토중"], 13);

  const get = (name: string) => list.find((c) => c.name === name)!;
  assert.equal(get("네이버 스마트플레이스").status, "등록완료");
  assert.ok(get("네이버 스마트플레이스").memo?.includes("1059786655"));
  assert.ok(get("네이버 예약").memo?.includes("1633289"));
  assert.equal(get("네이버 플레이스 검색광고").status, "등록완료");
  assert.ok(get("네이버 플레이스 검색광고").memo?.includes("daon_628"));
  assert.equal(get("카카오맵 / 카카오비즈니스").status, "보류");
  assert.ok(get("카카오맵 / 카카오비즈니스").memo?.includes("2단계 인증"));
  assert.equal(get("티오더 메뉴 · 5개국어").status, "등록완료");
  assert.equal(get("당근 비즈프로필").status, "등록완료");
  assert.equal(get("Google 비즈니스 프로필").status, "등록완료");
  assert.ok(get("Google 비즈니스 프로필").url?.includes("cid=13457801146554313062"));
  assert.equal(get("인스타그램 (국내·다국어 릴스)").status, "등록완료");
  assert.ok(get("인스타그램 (국내·다국어 릴스)").memo?.includes("@biglucky_mokjang"));
  assert.equal(get("스레드").status, "보류");
  assert.equal(get("네이버 블로그·카페 체험단").status, "검토중");
  assert.equal(get("외국인 테이블텐트 (리뷰 시 주당의비결 1포)").status, "검토중");
  assert.ok(get("외국인 테이블텐트 (리뷰 시 주당의비결 1포)").memo?.includes("제작중"));
  assert.equal(get("포토존 (화사·싸이 싸인벽)").status, "등록완료");
  assert.ok(get("포토존 (화사·싸이 싸인벽)").memo?.includes("운영중"));
  assert.equal(get("카카오채널").status, "미등록");
  assert.equal(get("바이두지도 (百度地图)").status, "미등록");
  // 상시 운영·품질 루틴: 주기·KPI·품질 원칙은 권역 태그와 메모에
  assert.equal(get("플레이스 주 1회 소식 변경").region, "주 1회");
  assert.ok(get("플레이스 주 1회 소식 변경").memo?.includes("매주 필수"));
  assert.equal(get("영수증 리뷰 하루 5개 이상 필수").region, "일일 KPI");
  assert.ok(get("영수증 리뷰 하루 5개 이상 필수").memo?.includes("하루 5개 이상"));
  assert.ok(get("메뉴 사진 실사 촬영 (AI 이미지 절대 금지)").memo?.includes("AI 이미지 절대 금지"));
  assert.ok(get("전 채널 리뷰 답글 24시간 내 작성").memo?.includes("AI 티 금지"));
  assert.ok(get("외국인 구글·샤오홍슈·따중디엔핑 리뷰 확보").memo?.includes("주당의비결 1포"));
  assert.equal(get("푸드 인플루언서 지속 섭외").region, "상시·주간");
});

test("다른 매장 시드는 같은 55개 채널·루틴을 「미등록」으로만 채운다(등록 여부를 지어내지 않는다)", () => {
  for (const storeId of ["black", "saebyeok", "matignon"] as StoreId[]) {
    const list = seedMarketingChannels(storeId, TODAY);
    assert.equal(list.length, 55);
    const sum = summarizeMarketingChannels(list);
    assert.equal(sum.done, 0, storeId);
    assert.equal(sum.byStatus["미등록"], 55, storeId);
    assert.ok(list.every((c) => !c.memo && !c.lastChecked), `${storeId}: 메모·점검일은 대운목장 것만`);
    assert.ok(list.every((c) => c.id.startsWith(`mkt-${storeId}-`)));
  }
  // 같은 매장·같은 날은 몇 번을 시드해도 같은 id → upsert 해도 중복이 생기지 않는다
  const a = seedMarketingChannels("daewoon", TODAY);
  const b = seedMarketingChannels("daewoon", "2027-01-02");
  assert.deepEqual(a.map((c) => c.id), b.map((c) => c.id));
  assert.equal(a[0].id, marketingChannelId("daewoon", MARKETING_SEED[0].key));
});

test("필터·정렬: 구분(국내→글로벌→SNS·콘텐츠→결제·매장오프라인→상시 운영·품질 루틴)과 상태로 거른다", () => {
  const list = seedMarketingChannels("daewoon", TODAY);
  assert.equal(filterMarketingChannels(list, "전체", "전체").length, 55);
  assert.equal(filterMarketingChannels(list, "국내", "전체").length, 15);
  assert.equal(filterMarketingChannels(list, "글로벌", "전체").length, 16);
  assert.equal(filterMarketingChannels(list, "SNS·콘텐츠", "전체").length, 6);
  assert.equal(filterMarketingChannels(list, "결제·매장오프라인", "전체").length, 5);
  assert.equal(filterMarketingChannels(list, "상시 운영·품질 루틴", "전체").length, 13);
  assert.equal(filterMarketingChannels(list, "전체", "등록완료").length, 9);
  assert.equal(filterMarketingChannels(list, "글로벌", "등록완료").length, 1);
  assert.equal(filterMarketingChannels(list, "결제·매장오프라인", "검토중").length, 1);
  assert.equal(filterMarketingChannels(list, "상시 운영·품질 루틴", "검토중").length, 13);
  assert.equal(filterMarketingChannels(list, "국내", "보류").length, 1);
  const all = filterMarketingChannels(list, "전체", "전체");
  assert.equal(all[0].name, "네이버 스마트플레이스");
  assert.equal(all[all.length - 1].name, "숏폼·릴스용 현장 퍼포먼스 실사 컷 확보");
  const dom = filterMarketingChannels(list, "국내", "전체");
  assert.deepEqual(dom.map((c) => c.sort), Array.from({ length: 15 }, (_, i) => i + 1));
});

test("체크 토글·상태 변경은 최종 점검일을 오늘로 기록한다", () => {
  const list = seedMarketingChannels("daewoon", TODAY);
  const todo = list.find((c) => c.name === "다이닝코드")!;
  const done = toggleMarketingDone(todo, "2027-01-03");
  assert.equal(done.status, "등록완료");
  assert.equal(done.lastChecked, "2027-01-03");
  assert.equal(done.name, todo.name); // 나머지 필드 유지
  const back = toggleMarketingDone(done, "2027-01-04");
  assert.equal(back.status, "미등록");
  assert.equal(back.lastChecked, "2027-01-04");
  // 보류·검토중이었다가 체크하면 등록완료로 올라간다
  assert.equal(toggleMarketingDone(list.find((c) => c.name === "카카오맵 / 카카오비즈니스")!, TODAY).status, "등록완료");
  assert.equal(toggleMarketingDone(list.find((c) => c.name === "스레드")!, TODAY).status, "등록완료");
  // 상태만 바꾸기: 같은 상태면 같은 객체, 다르면 점검일 갱신
  const hold = list.find((c) => c.name === "카카오맵 / 카카오비즈니스")!;
  assert.equal(setMarketingStatus(hold, "보류", "2027-02-01"), hold);
  const moved = setMarketingStatus(hold, "미등록", "2027-02-01");
  assert.equal(moved.status, "미등록");
  assert.equal(moved.lastChecked, "2027-02-01");
  assert.equal(nextMarketingSort(list), 56);
  assert.equal(latestChecked(list), TODAY);
});

test("권한: 마케팅 체크리스트는 장부가 아니라 매장 구성원(직원 포함)이 조회·저장할 수 있다", () => {
  const list = seedMarketingChannels("daewoon", TODAY);
  assert.ok(!(LEDGER_KINDS as readonly string[]).includes("mktChannel"));
  assert.ok(!(SYSTEM_KINDS as readonly string[]).includes("mktChannel"));
  for (const r of ROLES) {
    assert.ok(!hiddenKindsFor(r).includes("mktChannel"), `${r} 부트스트랩에 보임`);
    assert.equal(kindWriteError(r, "mktChannel"), null, `${r} 저장 가능`);
  }
  for (const r of ["staff", "manager", "owner", "master"] as Role[]) {
    const visible = visibleRecordsFor({ role: r, stores: ["daewoon"], name: "테스트", memberId: "m1" }, list);
    assert.equal(visible.length, 55, r);
  }
  // 다른 매장 구성원에게는 내려가지 않는다
  assert.equal(visibleRecordsFor({ role: "staff", stores: ["black"], name: "테스트" }, list).length, 0);
  // 알림함 소음 방지: 저장할 때마다 알림을 쌓지 않는다
  const notice = src("../src/tablehub/server/notice.ts");
  assert.ok(notice.includes('"mktChannel"'));
  assert.ok(notice.includes("const SKIP = new Set([\"checkItem\", \"batch\", \"mktChannel\"]);"));
});

test("화면: /tablehub/marketing/checklist 라우트 · 사이드바 메뉴 · 중첩 경로 활성 메뉴 하나", () => {
  const page = src("../src/app/tablehub/marketing/checklist/page.tsx");
  assert.ok(page.includes("MarketingChecklist"));
  const comp = src("../src/tablehub/components/MarketingChecklist.tsx");
  assert.ok(comp.includes("국내") && comp.includes("글로벌") && comp.includes("상시 운영·품질 루틴"));
  assert.ok(comp.includes("summarizeMarketingChannels"));
  assert.ok(comp.includes("seedMarketingChannels"));
  assert.ok(comp.includes("toggleMarketingDone"));
  assert.ok(comp.includes("aria-valuenow"));

  const item = NAV.find((n) => n.href === "/tablehub/marketing/checklist");
  assert.ok(item, "NAV 에 마케팅 체크리스트 항목");
  assert.equal(item!.label, "마케팅 체크리스트");
  assert.equal(item!.group, "GROWTH");
  for (const r of ROLES) assert.equal(navAllowed(item!, r, STORES, canOf(r)), true, r);

  // 중첩 경로에서는 자식 메뉴 하나만 활성
  assert.equal(activeNavHref("/tablehub/marketing/checklist"), "/tablehub/marketing/checklist");
  assert.equal(activeNavHref("/tablehub/marketing"), "/tablehub/marketing");
  assert.equal(activeNavHref("/tablehub/ledger"), "/tablehub/ledger");
  assert.equal(activeNavHref("/tablehub/attendance/qr"), "/tablehub/attendance");
  assert.equal(activeNavHref("/tablehub"), "/tablehub");
  assert.equal(activeNavHref("/tablehub/nothing-here"), null);
  const shell = src("../src/tablehub/components/Shell.tsx");
  assert.ok(shell.includes("activeNavHref(path, NAV)"));
  assert.ok(shell.includes("const NAV = ALL_NAV.filter((n) => navAllowed(n, th.role, th.stores, th.can));"));
  const mnav = src("../src/tablehub/components/MobileNav.tsx");
  assert.ok(mnav.includes("activeNavHref(path, list)"));
  assert.ok(mnav.includes("NAV.filter((n) => navAllowed(n, th.role, th.stores, th.can))"));
});
