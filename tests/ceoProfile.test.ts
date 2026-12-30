// 최운호 대표 공식 프로필 페이지(/ceo, 정적 public/ceo/index.html) 회귀 테스트.
// - 검색엔진이 최운호·최서후·운호컴퍼니·주당의비결을 한 사람으로 묶도록 title/meta/OG/Person JSON-LD.
// - 공개 검증 팩트만 기재하고, 집 주소·계좌·미공개 수치·파킹 도메인(unocompany.net)은 넣지 않는다.
// - 로그인 없이 열리는 공개 정적 경로(미들웨어 통과·리라이트·엣지 캐시)가 /card 와 같은 방식으로 연결돼 있다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const html = src("../public/ceo/index.html");
const nextConfig = src("../next.config.mjs");
const middleware = src("../src/middleware.ts");

function ldGraph(): Record<string, unknown>[] {
  const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(m, "JSON-LD script block");
  const data = JSON.parse(m![1]);
  return Array.isArray(data["@graph"]) ? data["@graph"] : [data];
}

function ldPerson(): Record<string, unknown> {
  const person = ldGraph().find((n) => n["@type"] === "Person");
  assert.ok(person, "Person node in JSON-LD");
  return person!;
}

function ldOrganization(id = "https://unho.vercel.app/ceo#organization"): Record<string, unknown> {
  const org = ldGraph().find((n) => n["@type"] === "Organization" && n["@id"] === id);
  assert.ok(org, `Organization node in JSON-LD: ${id}`);
  return org!;
}

function i18nKeys(): string[] {
  const start = html.indexOf("var I18N = {");
  const end = html.indexOf("\n  };", start);
  assert.ok(start > 0 && end > start, "I18N dictionary in script");
  const block = html.slice(start, end);
  return Array.from(block.matchAll(/^ {4}(\w+): \{/gm)).map((m) => m[1]);
}

test("공식 프로필: 국·영문 제목과 한 줄 소개가 확정 문구 그대로다", () => {
  assert.ok(html.includes("<title>최운호 | 브랜드 창업가 · 주식회사 운호컴퍼니 대표</title>"));
  assert.ok(html.includes('data-i18n="oneline">약국 1,000곳·세븐일레븐·전 군 PX·오프라인 매장까지 직접 만들고 파는 소비재 대표<'));
  assert.ok(html.includes("en: 'Unho Choi | Founder & CEO, UNO Company'"));
  assert.ok(html.includes("en: 'Founder & CEO, UNO Company'"));
  assert.ok(html.includes("en: 'Founder building and scaling Korean consumer, health, and F&B brands across 1,000+ pharmacies, convenience stores, and global channels.'"));
  // AI 티 나는 추상 영문 슬로건 금지
  assert.ok(!/Building Brands|Connecting Industries/i.test(html));
});

test("공식 프로필: 색인 대상 메타(robots·canonical·OG·twitter)가 갖춰져 있다", () => {
  assert.ok(html.includes('<meta name="robots" content="index,follow'));
  assert.ok(!/noindex/i.test(html));
  assert.ok(html.includes('<link rel="canonical" href="https://unho.vercel.app/ceo">'));
  assert.ok(html.includes('<meta property="og:url" content="https://unho.vercel.app/ceo">'));
  assert.ok(html.includes('property="og:image" content="https://unho.vercel.app/ceo/og-ceo.jpg"'));
  assert.ok(html.includes('name="twitter:card" content="summary_large_image"'));
  assert.ok(html.includes('<meta property="og:image:width" content="1200">'));
  assert.ok(html.includes('<meta property="og:image:height" content="630">'));
  assert.ok(statSync(new URL("../public/ceo/og-ceo.jpg", import.meta.url)).size > 10000);
  // 재사용하는 스튜디오 프로필 사진
  assert.ok(html.includes('src="/card/unho-profile.jpg"'));
});

test("공식 프로필: Person JSON-LD가 최서후·Unho Choi·주당최대표를 한 사람으로 묶는다", () => {
  const p = ldPerson();
  assert.equal(p.name, "최운호");
  assert.deepEqual(p.alternateName, ["최서후", "Unho Choi", "주당최대표"]);
  assert.equal(p.url, "https://unho.vercel.app/ceo");
  const sameAs = p.sameAs as string[];
  assert.ok(sameAs.includes("https://www.instagram.com/choiunho_/"));
  assert.ok(sameAs.includes("https://unho.vercel.app/card"));
  assert.ok(sameAs.some((u) => u.includes("youtube.com/@")));
  // worksFor 는 @graph 의 Organization 노드를 @id 로 가리킨다
  assert.deepEqual(p.worksFor, { "@id": "https://unho.vercel.app/ceo#organization" });
  assert.equal(ldOrganization().name, "주식회사 운호컴퍼니");
  assert.ok(String(p.award).includes("제2026-4823호"));
});

test("공식 프로필: Organization JSON-LD가 운호컴퍼니·대표·브랜드·계열사를 연결한다", () => {
  const p = ldPerson();
  const org = ldOrganization();
  const beautybomb = ldOrganization("https://unho.vercel.app/ceo#beautybomb");

  assert.equal(org["@type"], "Organization");
  assert.equal(org.name, "주식회사 운호컴퍼니");
  assert.equal(org.legalName, "주식회사 운호컴퍼니");
  const alt = org.alternateName as string[];
  assert.ok(alt.includes("Unho Company"));
  assert.ok(alt.includes("UNO Company"));
  assert.equal(org.url, "https://unho.vercel.app/ceo");
  assert.equal(org.logo, "https://unho.vercel.app/unho-logo.svg");
  assert.equal(org.foundingDate, "2019");

  // 대표(창업자·법정대표자)는 페이지의 Person @id 로 연결된다
  assert.deepEqual(org.founder, { "@id": "https://unho.vercel.app/ceo#person" });
  assert.deepEqual(org.legalRepresentative, { "@id": "https://unho.vercel.app/ceo#person" });
  assert.deepEqual(p.worksFor, { "@id": "https://unho.vercel.app/ceo#organization" });

  // 관계 브랜드 3개
  const brands = org.brand as Record<string, unknown>[];
  assert.ok(Array.isArray(brands));
  for (const name of ["주당의비결", "무(無)당티", "코코보틀"]) {
    const b = brands.find((x) => x.name === name);
    assert.ok(b, `Brand 누락: ${name}`);
    assert.equal(b!["@type"], "Brand");
  }

  // 계열 뷰티밤 주식회사
  assert.equal(beautybomb.name, "뷰티밤 주식회사");
  assert.deepEqual(beautybomb.founder, { "@id": "https://unho.vercel.app/ceo#person" });
  assert.ok(String(org.description).includes("뷰티밤 주식회사"));

  // sameAs 는 검증된 공식 링크만. 파킹 도메인(unocompany.net)은 절대 넣지 않는다.
  assert.deepEqual(
    [...(org.sameAs as string[])].sort(),
    [
      "https://patents.google.com/patent/KR102964775B1/ko",
      "https://unho.vercel.app/card",
      "https://unho.vercel.app/ceo",
      "https://www.instagram.com/choiunho_/",
      "https://www.youtube.com/@%EC%B5%9C%EB%8C%80%ED%91%9C_TV",
    ].sort(),
  );
  assert.ok(!JSON.stringify(ldGraph()).includes("unocompany.net"));
});

test("공식 프로필: unho 호스트 robots·sitemap 이 /ceo 를 안내하고 대운목장 것은 그대로다", () => {
  const robotsUnho = src("../public/robots-unho.txt");
  const sitemapUnho = src("../public/sitemap-unho.xml");
  const robotsDaeun = src("../public/robots.txt");
  const sitemapDaeun = src("../public/sitemap.xml");

  assert.ok(robotsUnho.includes("User-agent: *"));
  assert.ok(robotsUnho.includes("Allow: /"));
  assert.ok(!/Disallow:\s*\/(ceo|card)\b/.test(robotsUnho));
  assert.ok(robotsUnho.includes("Sitemap: https://unho.vercel.app/sitemap.xml"));
  assert.ok(!robotsUnho.includes("unocompany.net"));

  assert.ok(sitemapUnho.includes("<loc>https://unho.vercel.app/ceo</loc>"));
  assert.ok(!sitemapUnho.includes("/card")); // /card 는 noindex
  assert.ok(!sitemapUnho.includes("daeunmokjang"));

  // 대운목장 홈페이지 robots·sitemap 은 그대로
  assert.ok(robotsDaeun.includes("Sitemap: https://daeunmokjang.vercel.app/sitemap.xml"));
  assert.ok(sitemapDaeun.includes("<loc>https://daeunmokjang.vercel.app/</loc>"));

  // 미들웨어가 대운목장 블록 뒤에서 호스트별로 갈라 내보낸다
  const daeunBlock = middleware.indexOf('hostName.includes("daeunmokjang")');
  const unhoBlock = middleware.indexOf('!hostName.includes("daeunmokjang")');
  assert.ok(daeunBlock > 0 && unhoBlock > daeunBlock);
  assert.ok(middleware.includes('url.pathname = "/robots-unho.txt"'));
  assert.ok(middleware.includes('url.pathname = "/sitemap-unho.xml"'));
});

test("공식 프로필: 검증된 공개 팩트만 담고 민감 정보·파킹 도메인은 없다", () => {
  for (const must of [
    "주식회사 운호컴퍼니",
    "뷰티밤 주식회사",
    "2019",
    "2022",
    "200억 원",
    "2,321건",
    "2,529만 회",
    "830만 명",
    "약국 1,000여 곳",
    "세븐일레븐",
    "전 군 PX",
    "쿠팡",
    "올리브영 온라인",
    "카카오 선물하기",
    "몽골 GS25",
    "Dependable One",
    "2027년 하반기",
    "주당의비결",
    "무(無)당티",
    "코코보틀",
    "대운목장 구도로통닭 신사점",
    "마티뇽 서울",
    "제10-2964775호",
    "제2026-4823호",
    "1억 7천만 원",
    "8만 2천 개",
    "마포복지재단",
    "2026년 12월 11일",
    "2026년 12월 18일",
    "임만규",
    "최서후",
    "서태지",
    "원티드",
    "패밀리",
  ]) {
    assert.ok(html.includes(must), must);
  }
  for (const banned of ["unocompany.net", "아현동", "공덕자이", "1002호", "10-8861-9468", "8861-9468", "계좌", "미납", "체납", "소송", "분쟁"]) {
    assert.ok(!html.includes(banned), `민감/금지 문자열: ${banned}`);
  }
  // 미공개·민감 건으로 보류한 이름은 프로필에 넣지 않는다
  for (const held of ["원해", "에르비안", "LIPS"]) assert.ok(!html.includes(held), held);
});

test("공식 프로필: CTA는 웹 명함·인스타그램 @choiunho_·이메일 3개다", () => {
  assert.ok(html.includes('href="/card"'));
  assert.ok(html.includes('href="https://www.instagram.com/choiunho_/"'));
  assert.ok(html.includes('href="mailto:seohoo628@gmail.com"'));
  assert.ok(html.includes("unho.vercel.app/card"));
});

test("공식 프로필: KR/EN 토글 — 모든 data-i18n 키가 사전에 있고 빈 값이 없다", () => {
  assert.ok(html.includes('data-lang="ko"'));
  assert.ok(html.includes('data-lang="en"'));
  const keys = new Set(i18nKeys());
  assert.ok(keys.has("metaTitle") && keys.has("name") && keys.has("oneline"));
  const used = Array.from(html.matchAll(/data-i18n(?:-aria|-alt)?="(\w+)"/g)).map((m) => m[1]);
  assert.ok(used.length > 60);
  for (const k of new Set(used)) assert.ok(keys.has(k), `I18N 누락 키: ${k}`);
  // ko/en 두 값이 모두 있는 항목만 사전에 둔다
  for (const k of keys) {
    const re = new RegExp(`^ {4}${k}: \\{[\\s\\S]*?\\n {4}\\}`, "m");
    const m = html.match(re);
    if (!m) continue;
    assert.ok(/\bko: /.test(m[0]) && /\ben: /.test(m[0]), `ko/en 누락: ${k}`);
  }
  // 토글 시 title·meta 도 함께 바뀐다
  assert.ok(html.includes("document.title = t('metaTitle')"));
  assert.ok(html.includes("setMeta('meta-desc', t('metaDesc'))"));
  assert.ok(html.includes("setMeta('og-title', t('metaTitle'))"));
});

test("공식 프로필: /card 와 같은 공개 정적 경로 — 리라이트·엣지 캐시·미들웨어 통과", () => {
  assert.ok(nextConfig.includes('{ source: "/ceo", destination: "/ceo/index.html" }'));
  assert.ok(/source: "\/ceo",\s*headers: \[\s*\{\s*key: "Cache-Control",\s*value: "public, max-age=0, s-maxage=86400, stale-while-revalidate=604800"/.test(nextConfig));
  assert.ok(nextConfig.includes('source: "/ceo/:path*"'));
  // 미들웨어 초입에서 세션 조회 전에 통과(공개 정적)
  assert.ok(middleware.includes('cardPath === "/ceo/index.html"'));
  assert.ok(middleware.includes('cardPath === "/ceo" || cardPath.startsWith("/ceo/")'));
  assert.ok(middleware.includes('path.startsWith("/ceo")'));
});
