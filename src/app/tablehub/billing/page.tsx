import type { Metadata } from "next";
import { headers } from "next/headers";
import { currentPublicConfig } from "@/tablehub/server/billingService";
import { isNativeApp, NATIVE_HEADER } from "@/tablehub/lib/billing/nativeGuard";
import { BillingClient } from "@/tablehub/components/BillingClient";
import "./trial-report.css";

// 테이블허브 구독·결제 화면. 요청마다 환경변수(테스트 모드 가드)와 네이티브 헤더를 읽어 내려 준다.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata: Metadata = {
  title: "테이블허브 — 구독·결제",
  description: "30일 무료 체험과 매장 플랜(월 19,900원) 구독을 관리합니다.",
};

export default function BillingPage() {
  const h = headers();
  const config = currentPublicConfig();
  const native = isNativeApp({
    header: h.get(NATIVE_HEADER),
    userAgent: h.get("user-agent"),
    envFlag: process.env.NEXT_PUBLIC_TABLEHUB_NATIVE ?? null,
  });
  return <BillingClient config={config} nativeFromRequest={native} />;
}
