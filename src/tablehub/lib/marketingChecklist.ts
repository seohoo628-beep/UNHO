// 테이블허브 마케팅 채널 체크리스트(순수 함수·기본 시드).
// 2026-12-29 대표 지시: "테이블허브 마케팅 체크리스트를 만들고 국내,글로벌 등록 해야할 채널들과 등록된 채널 체크도 추가해줘."
// + 추가 지시: "그외 마케팅 체크리스트에 추가할것들 다 넣어줘" (국내·SNS·글로벌·매장 오프라인·결제 항목 보강, 고덕지도·바이두지도 분리).
// + 추가 지시: "그외 푸드인플루언서 지속 섭외 블로거 지속섭외 seo최적화세팅 …" (상시 운영·품질 루틴 13개 추가).
// 모든 기록은 th_records(kind="mktChannel") 1건에 채널 하나가 들어가고, 매장별로 따로 저장한다.
import type { MarketingCategory, MarketingChannel, MarketingStatus, StoreId } from "./types";

export const MARKETING_CATEGORIES: readonly MarketingCategory[] = ["국내", "글로벌", "SNS·콘텐츠", "결제·매장오프라인", "상시 운영·품질 루틴"];
export const MARKETING_STATUSES: readonly MarketingStatus[] = ["등록완료", "검토중", "미등록", "보류"];

/** 상태 칩 색상(테이블허브 `.th-tag` 클래스). */
export const MARKETING_STATUS_TONE: Record<MarketingStatus, string> = {
  등록완료: "good",
  검토중: "warn",
  보류: "dark",
  미등록: "",
};

/** 기본 시드 채널 1개. status·memo 는 「대운목장&구도로통닭 신사점」의 2026-12-29 실제 상태다. */
export interface MarketingSeedItem {
  key: string;
  name: string;
  category: MarketingCategory;
  region?: string;
  status: MarketingStatus;
  url?: string;
  memo?: string;
}

/** 기본 시드 55개 — 국내 15 · 글로벌 16 · SNS·콘텐츠 6 · 결제·매장오프라인 5 · 상시 운영·품질 루틴 13. */
export const MARKETING_SEED: readonly MarketingSeedItem[] = [
  // ── 국내 (15) ────────────────────────────────────────────────────────────
  { key: "naver-place", name: "네이버 스마트플레이스", category: "국내", region: "네이버", status: "등록완료", url: "https://new.smartplace.naver.com", memo: "place 1059786655" },
  { key: "naver-booking", name: "네이버 예약", category: "국내", region: "네이버", status: "등록완료", url: "https://booking.naver.com", memo: "bizes 1633289" },
  { key: "naver-place-ad", name: "네이버 플레이스 검색광고", category: "국내", region: "네이버", status: "등록완료", url: "https://searchad.naver.com", memo: "검토중→운영가능 · daon_628 · 노출 0 확인중" },
  { key: "catchtable", name: "캐치테이블 파트너센터", category: "국내", region: "예약", status: "등록완료", url: "https://manager.catchtable.co.kr", memo: "매장 페이지 app.catchtable.co.kr/ct/shop/daeunmokjang" },
  { key: "daangn-profile", name: "당근 비즈프로필", category: "국내", region: "로컬", status: "등록완료", url: "https://www.daangn.com/kr/local-profile/9u8mx2owhit8/", memo: "3720900 · 구도로 상호 반영" },
  { key: "kakao-map", name: "카카오맵 / 카카오비즈니스", category: "국내", region: "카카오", status: "보류", url: "https://business.kakao.com", memo: "2단계 인증 필요" },
  { key: "tiorder", name: "티오더 메뉴 · 5개국어", category: "국내", region: "테이블오더", status: "등록완료", memo: "90개 유료 5개국어 반영" },
  { key: "blue-ribbon-michelin", name: "블루리본 / 미쉐린", category: "국내", region: "가이드·미디어", status: "미등록", memo: "점검" },
  { key: "diningcode", name: "다이닝코드", category: "국내", region: "가이드·미디어", status: "미등록", url: "https://www.diningcode.com", memo: "점검" },
  { key: "siksin", name: "식신", category: "국내", region: "가이드·미디어", status: "미등록", url: "https://www.siksinhot.com", memo: "점검" },
  { key: "kakao-channel", name: "카카오채널", category: "국내", region: "카카오", status: "미등록", url: "https://business.kakao.com", memo: "점검" },
  { key: "naver-powerlink", name: "네이버 파워링크", category: "국내", region: "네이버", status: "미등록", url: "https://searchad.naver.com", memo: "점검" },
  { key: "daangn-local-ad", name: "당근 동네광고", category: "국내", region: "로컬", status: "미등록", url: "https://business.daangn.com", memo: "점검" },
  { key: "naver-blog-experience", name: "네이버 블로그·카페 체험단", category: "국내", region: "네이버", status: "검토중", memo: "진행" },
  { key: "delivery-apps", name: "배달앱 (배민·쿠팡이츠·요기요)", category: "국내", region: "배달앱", status: "미등록", memo: "해당 시" },

  // ── 글로벌 (16) ──────────────────────────────────────────────────────────
  { key: "google-business", name: "Google 비즈니스 프로필", category: "글로벌", region: "영문권", status: "등록완료", url: "https://maps.google.com/?cid=13457801146554313062", memo: "37종 4개언어 · 상호 이의신청 심사중" },
  { key: "google-reserve", name: "Google Reserve / CatchTable Global", category: "글로벌", region: "영문권", status: "미등록", memo: "확인중" },
  { key: "tripadvisor", name: "Tripadvisor", category: "글로벌", region: "영문권", status: "미등록", url: "https://www.tripadvisor.com", memo: "착수대기" },
  { key: "apple-business-connect", name: "Apple Business Connect (Apple Maps)", category: "글로벌", region: "영문권", status: "미등록", url: "https://businessconnect.apple.com", memo: "착수대기" },
  { key: "yelp", name: "Yelp", category: "글로벌", region: "영문권", status: "미등록", url: "https://biz.yelp.com", memo: "착수대기" },
  { key: "creatrip", name: "Creatrip (크리에이트립)", category: "글로벌", region: "방한 외국인", status: "미등록", url: "https://www.creatrip.com", memo: "착수대기" },
  { key: "konest", name: "Konest (코네스트)", category: "글로벌", region: "방한 외국인", status: "미등록", url: "https://www.konest.com", memo: "착수대기" },
  { key: "klook", name: "Klook (클룩)", category: "글로벌", region: "방한 외국인", status: "미등록", url: "https://www.klook.com" },
  { key: "xiaohongshu", name: "샤오홍슈 (小红书)", category: "글로벌", region: "중화권", status: "미등록", url: "https://www.xiaohongshu.com" },
  { key: "dianping", name: "따중디엔핑 (大众点评)", category: "글로벌", region: "중화권", status: "미등록", url: "https://www.dianping.com" },
  { key: "amap", name: "고덕지도 (Amap)", category: "글로벌", region: "중화권", status: "미등록", url: "https://www.amap.com" },
  { key: "baidu-map", name: "바이두지도 (百度地图)", category: "글로벌", region: "중화권", status: "미등록", url: "https://map.baidu.com" },
  { key: "kkday", name: "KKday", category: "글로벌", region: "방한 외국인", status: "미등록", url: "https://www.kkday.com" },
  { key: "trazy", name: "TraZy", category: "글로벌", region: "방한 외국인", status: "미등록", url: "https://www.trazy.com" },
  { key: "visit-korea", name: "Visit Korea (한국관광공사)", category: "글로벌", region: "방한 외국인", status: "미등록", url: "https://www.visitkorea.or.kr" },
  { key: "tabelog", name: "타베로그 (食べログ 코리아)", category: "글로벌", region: "일본", status: "미등록", url: "https://tabelog.com" },

  // ── SNS·콘텐츠 (6) ───────────────────────────────────────────────────────
  { key: "instagram", name: "인스타그램 (국내·다국어 릴스)", category: "SNS·콘텐츠", region: "국내·글로벌", status: "등록완료", url: "https://www.instagram.com/biglucky_mokjang/", memo: "@biglucky_mokjang" },
  { key: "threads", name: "스레드", category: "SNS·콘텐츠", region: "국내·글로벌", status: "보류", url: "https://www.threads.net", memo: "로그아웃 상태" },
  { key: "youtube-shorts", name: "유튜브 숏츠", category: "SNS·콘텐츠", region: "국내·글로벌", status: "미등록", url: "https://www.youtube.com" },
  { key: "tiktok", name: "틱톡 (KO/EN/JP/ZH)", category: "SNS·콘텐츠", region: "KO·EN·JP·ZH", status: "미등록", url: "https://www.tiktok.com" },
  { key: "meta-ads", name: "메타 광고 (Instagram/Facebook)", category: "SNS·콘텐츠", region: "국내·글로벌", status: "미등록", url: "https://adsmanager.facebook.com" },
  { key: "lemon8", name: "Lemon8 (동남아/일본)", category: "SNS·콘텐츠", region: "동남아·일본", status: "미등록", url: "https://www.lemon8-app.com" },

  // ── 결제·매장오프라인 (5) ────────────────────────────────────────────────
  { key: "offline-pay", name: "알리페이 / 위챗페이 / 애플페이", category: "결제·매장오프라인", region: "매장 결제", status: "미등록", memo: "확인필요" },
  { key: "foreigner-tabletent", name: "외국인 테이블텐트 (리뷰 시 주당의비결 1포)", category: "결제·매장오프라인", region: "테이블", status: "검토중", memo: "제작중" },
  { key: "review-qr", name: "구글·따중디엔핑·샤오홍슈 리뷰 QR", category: "결제·매장오프라인", region: "테이블", status: "미등록", memo: "준비중" },
  { key: "photo-zone", name: "포토존 (화사·싸이 싸인벽)", category: "결제·매장오프라인", region: "매장", status: "등록완료", memo: "운영중" },
  { key: "wifi-guide", name: "다국어 와이파이 안내", category: "결제·매장오프라인", region: "매장 안내", status: "미등록", memo: "확인필요" },

  // ── 상시 운영·품질 루틴 (13) — 반복 루틴이라 「검토중」(진행·점검 중)으로 시작한다. 주기·KPI는 권역·메모에 적는다. ──
  // 섭외·바이럴 루틴
  { key: "influencer-food", name: "푸드 인플루언서 지속 섭외", category: "상시 운영·품질 루틴", region: "상시·주간", status: "검토중", memo: "주기: 상시/주간" },
  { key: "influencer-blog", name: "네이버 블로거 지속 섭외", category: "상시 운영·품질 루틴", region: "상시·주간", status: "검토중", memo: "주기: 상시/주간" },
  { key: "influencer-global-koc", name: "해외 KOC(샤오홍슈·틱톡·인스타) 지속 섭외", category: "상시 운영·품질 루틴", region: "상시·주간", status: "검토중", memo: "주기: 상시/주간" },
  // SEO·채널 관리
  { key: "place-seo", name: "네이버 플레이스 SEO 최적화 세팅", category: "상시 운영·품질 루틴", region: "상시", status: "검토중", memo: "대표키워드·상세설명·찾아오는길·메뉴명" },
  { key: "place-news-weekly", name: "플레이스 주 1회 소식 변경", category: "상시 운영·품질 루틴", region: "주 1회", status: "검토중", memo: "매주 필수" },
  { key: "google-updates-weekly", name: "구글 비즈니스 프로필 주 1회 게시물(Updates) 등록", category: "상시 운영·품질 루틴", region: "주 1회", status: "검토중", memo: "매주 필수" },
  { key: "channel-consistency", name: "전 채널 상호·가격·영업시간 일치 정기 점검", category: "상시 운영·품질 루틴", region: "정기", status: "검토중", memo: "구 가격·구 상호 잔재 제거" },
  // 리뷰·전환 KPI
  { key: "receipt-review-daily", name: "영수증 리뷰 하루 5개 이상 필수", category: "상시 운영·품질 루틴", region: "일일 KPI", status: "검토중", memo: "하루 5개 이상 · 일일 KPI" },
  { key: "review-reply-24h", name: "전 채널 리뷰 답글 24시간 내 작성", category: "상시 운영·품질 루틴", region: "상시", status: "검토중", memo: "AI 티 금지" },
  { key: "foreign-review", name: "외국인 구글·샤오홍슈·따중디엔핑 리뷰 확보", category: "상시 운영·품질 루틴", region: "상시", status: "검토중", memo: "리뷰 시 주당의비결 1포" },
  // 사진·영상 품질 원칙
  { key: "menu-photo-real", name: "메뉴 사진 실사 촬영 (AI 이미지 절대 금지)", category: "상시 운영·품질 루틴", region: "품질 원칙", status: "검토중", memo: "AI 이미지 절대 금지" },
  { key: "store-photo-real", name: "매장 내·외부·포토존 사진 실사 촬영 (AI 이미지 절대 금지)", category: "상시 운영·품질 루틴", region: "품질 원칙", status: "검토중", memo: "AI 이미지 절대 금지" },
  { key: "reels-live-cut", name: "숏폼·릴스용 현장 퍼포먼스 실사 컷 확보", category: "상시 운영·품질 루틴", region: "수시", status: "검토중", memo: "고기 굽기·오븐통닭 컷팅" },
];

/** 매장별 기본 시드 채널의 고정 id. 같은 매장·같은 채널이면 몇 번을 시드해도 같은 id라 중복이 생기지 않는다. */
export function marketingChannelId(storeId: string, key: string): string {
  return `mkt-${storeId}-${key}`;
}

/**
 * 매장의 기본 시드 채널 목록을 만든다.
 * 대운목장은 2026-12-29 실제 등록 상태·메모를 그대로 넣고, 다른 매장은 같은 채널 목록을 「미등록」으로 채운다.
 * (다른 매장의 등록 여부는 확인하지 않았으므로 완료로 표시하지 않는다.)
 */
export function seedMarketingChannels(storeId: StoreId, today: string): MarketingChannel[] {
  const daewoon = storeId === "daewoon";
  return MARKETING_SEED.map((s, i) => ({
    id: marketingChannelId(storeId, s.key),
    kind: "mktChannel" as const,
    storeId,
    name: s.name,
    category: s.category,
    ...(s.region ? { region: s.region } : {}),
    status: daewoon ? s.status : "미등록",
    ...(s.url ? { url: s.url } : {}),
    ...(daewoon && s.memo ? { memo: s.memo } : {}),
    ...(daewoon ? { lastChecked: today } : {}),
    sort: i + 1,
    seedKey: s.key,
  }));
}

export interface MarketingSummary {
  total: number;
  done: number;
  pct: number;
  byStatus: Record<MarketingStatus, number>;
}

/** 완료 = 상태 「등록완료」. 나머지(검토중·미등록·보류)는 완료로 세지 않는다. */
export function summarizeMarketingChannels(list: readonly MarketingChannel[]): MarketingSummary {
  const byStatus: Record<MarketingStatus, number> = { 등록완료: 0, 검토중: 0, 미등록: 0, 보류: 0 };
  for (const c of list) {
    if (byStatus[c.status] !== undefined) byStatus[c.status] += 1;
  }
  const total = list.length;
  const done = byStatus["등록완료"];
  return { total, done, pct: total ? Math.round((done / total) * 100) : 0, byStatus };
}

/** 구분(국내·글로벌·SNS·콘텐츠·결제·매장오프라인)별 완료율. */
export function summarizeMarketingByCategory(list: readonly MarketingChannel[]): Record<MarketingCategory, MarketingSummary> {
  const out = {} as Record<MarketingCategory, MarketingSummary>;
  for (const cat of MARKETING_CATEGORIES) {
    out[cat] = summarizeMarketingChannels(list.filter((c) => c.category === cat));
  }
  return out;
}

const CATEGORY_ORDER: Record<MarketingCategory, number> = { "국내": 0, "글로벌": 1, "SNS·콘텐츠": 2, "결제·매장오프라인": 3, "상시 운영·품질 루틴": 4 };

/** 구분·상태 필터. 구분 순서(국내→글로벌→SNS·콘텐츠→결제·매장오프라인) 뒤에 시드 순서대로 정렬한다. */
export function filterMarketingChannels(
  list: readonly MarketingChannel[],
  category: MarketingCategory | "전체",
  status: MarketingStatus | "전체",
): MarketingChannel[] {
  return list
    .filter((c) => (category === "전체" || c.category === category) && (status === "전체" || c.status === status))
    .slice()
    .sort((a, b) => (CATEGORY_ORDER[a.category] ?? 9) - (CATEGORY_ORDER[b.category] ?? 9) || (a.sort ?? 9999) - (b.sort ?? 9999) || a.name.localeCompare(b.name, "ko"));
}

/**
 * 체크박스 토글 — 완료면 「미등록」으로, 완료가 아니면 「등록완료」로 바꾸고 최종 점검일을 오늘로 적는다.
 * (검토중·보류였다가 체크하면 등록완료로 올라간다.)
 */
export function toggleMarketingDone(c: MarketingChannel, today: string): MarketingChannel {
  const next: MarketingStatus = c.status === "등록완료" ? "미등록" : "등록완료";
  return { ...c, status: next, lastChecked: today };
}

/** 상태만 바꾸고 최종 점검일을 오늘로 적는다. 같은 상태면 그대로 돌려준다. */
export function setMarketingStatus(c: MarketingChannel, status: MarketingStatus, today: string): MarketingChannel {
  if (c.status === status) return c;
  return { ...c, status, lastChecked: today };
}

/** 새 채널을 목록 끝에 붙일 때 쓸 다음 순서 값. */
export function nextMarketingSort(list: readonly MarketingChannel[]): number {
  return list.reduce((m, c) => Math.max(m, c.sort ?? 0), 0) + 1;
}

/** 마지막 점검일(가장 최근 날짜) — 없으면 빈 문자열. */
export function latestChecked(list: readonly MarketingChannel[]): string {
  return list.reduce((m, c) => (c.lastChecked && c.lastChecked > m ? c.lastChecked : m), "");
}
