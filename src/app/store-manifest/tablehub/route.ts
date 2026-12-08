import { NextResponse } from "next/server";

// 테이블허브 설치용 매니페스트. 회사 앱(scope "/")과 겹치지 않게 "/tablehub" 범위로만 설치된다.
export const dynamic = "force-dynamic";

export function GET() {
  const manifest = {
    name: "TABLEHUB 외식 통합 운영",
    short_name: "테이블허브",
    description: "더블랙 · 대운목장&구도로통닭 · 새벽국밥 · 마티뇽서울 매출·예약·식자재·근태",
    id: "unho-tablehub-app",
    start_url: "/tablehub",
    scope: "/tablehub",
    display: "standalone",
    background_color: "#f6f3ee",
    theme_color: "#1d1b18",
    orientation: "portrait-primary",
    lang: "ko",
    icons: [
      { src: "/icons/tablehub-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/tablehub-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/tablehub-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new NextResponse(JSON.stringify(manifest), { headers: { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "no-store" } });
}
