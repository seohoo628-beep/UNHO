// 테이블허브 메타태그(링크 미리보기) 문구. 매장 이름을 나열하지 않고, 매장별 초대 링크에서는 그 매장 이름 하나만 쓴다.
import type { Metadata } from "next";
import { STORES, resolveStoreParam } from "./stores";

export const TH_TITLE = "TABLEHUB · 매장 통합 운영";
export const TH_DESCRIPTION = "매장 매출·손익·식자재·예약·근태 통합 운영";
const OG_BASE = { type: "website" as const, siteName: "TABLEHUB", locale: "ko_KR" };

/** /tablehub 기본 메타(매장명 없음). */
export function baseTablehubMetadata(): Metadata {
  return {
    title: TH_TITLE,
    description: TH_DESCRIPTION,
    openGraph: { title: TH_TITLE, description: TH_DESCRIPTION, ...OG_BASE },
    twitter: { card: "summary", title: TH_TITLE, description: TH_DESCRIPTION },
  };
}

/** /tablehub/join 메타. store 쿼리가 있으면 그 매장 이름 하나만, 없으면 중립 문구(빈 객체 = 상위 layout의 중립 메타 상속). */
export function joinMetadata(storeParam?: string | null): Metadata {
  const id = resolveStoreParam(storeParam);
  if (!id) return {};
  const store = STORES.find((s) => s.id === id);
  if (!store) return {};
  const title = `${store.name} · TABLEHUB`;
  const description = `${store.name} 매출·손익·식자재·예약·근태 통합 운영`;
  return {
    title,
    description,
    openGraph: { title, description, ...OG_BASE },
    twitter: { card: "summary", title, description },
  };
}
