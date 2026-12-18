/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // 시간대는 전부 Asia/Seoul로 고정 (서버 런타임 기본값)
  env: {
    TZ: "Asia/Seoul",
  },
  // 커머스 마케팅 인터뷰지(public/commerce-interview) 를 확장자 없는 주소로 연결.
  async rewrites() {
    return [
      { source: "/commerce-interview", destination: "/commerce-interview/index.html" },
      // 대운목장 & 구도로통닭 매장 홈페이지(정적, public/daeun-home). /daeun 은 매장 운영 플랫폼이라 경로를 분리.
      { source: "/daeun-home", destination: "/daeun-home/index.html" },
      // 구도로통닭 신사본점 전용 랜딩(정적, public/gudoro).
      { source: "/gudoro", destination: "/gudoro/index.html" },
      // 최운호 대표 디지털 명함(정적, public/card).
      { source: "/card", destination: "/card/index.html" },
    ];
  },
  // 디지털 명함의 '연락처 바로 저장' 파일은 내려받을 때 '최운호_연락처.vcf' 이름으로 저장되게 한다.
  async headers() {
    return [
      // 정적 명함 페이지는 엣지 캐시를 30초만 두고(백그라운드 재검증 60초), 브라우저는 매번 재검증한다.
      // HTML을 고쳐 배포하면 모바일에서도 곧바로 새 버전이 내려오도록 캐시를 짧게 유지한다.
      {
        source: "/card",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=0, s-maxage=30, stale-while-revalidate=60",
          },
        ],
      },
      {
        source: "/card/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=0, s-maxage=30, stale-while-revalidate=60",
          },
        ],
      },
      {
        source: "/card/unho-contact.vcf",
        headers: [
          {
            key: "Content-Disposition",
            value:
              "attachment; filename=\"unho-contact.vcf\"; filename*=UTF-8''%EC%B5%9C%EC%9A%B4%ED%98%B8_%EC%97%B0%EB%9D%BD%EC%B2%98.vcf",
          },
        ],
      },
    ];
  },
  // 명함 OCR은 축소한 이미지를 base64로 서버액션에 전달 → 기본 1MB 한도 상향.
  experimental: {
    serverActions: { bodySizeLimit: "8mb" },
  },
};

export default nextConfig;
