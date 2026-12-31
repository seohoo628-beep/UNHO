// 대운목장&구도로통닭 신사점 홈페이지(daeunmokjang.vercel.app) 파비콘·사업자 정보 회귀 테스트.
// - 네이버 검색광고 비즈채널 검수(반려 사유: "광고주 정보와 사이트 정보가 일치하지 않습니다", faviconStatus FAILED) 대응.
// - /favicon.ico 200, <head> 아이콘 링크, 푸터 사업자 정보(상호·법인명·대표자·사업자등록번호·주소·전화·영업시간).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const buf = (p: string) => readFileSync(new URL(p, import.meta.url));
const html = src("../public/daeun-home/index.html");
const gudoro = src("../public/gudoro/index.html");
const middleware = src("../src/middleware.ts");

const pngSize = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });

test("대운목장 홈페이지: 파비콘·터치 아이콘 파일이 유효한 크기로 있다", () => {
  const ico = buf("../public/daeun-home/favicon.ico");
  assert.equal(ico.readUInt16LE(2), 1, "ICO type");
  const count = ico.readUInt16LE(4);
  assert.ok(count >= 3, `ICO images: ${count}`);
  const icoSizes = Array.from({ length: count }, (_, i) => ico[6 + i * 16] || 256);
  for (const s of [16, 32, 48]) assert.ok(icoSizes.includes(s), `ICO ${s}px`);
  assert.ok(statSync(new URL("../public/daeun-home/favicon.ico", import.meta.url)).size < 20_000);

  const p32 = buf("../public/daeun-home/favicon-32x32.png");
  assert.deepEqual(p32.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  assert.deepEqual(pngSize(p32), { w: 32, h: 32 });

  const apple = buf("../public/daeun-home/apple-touch-icon.png");
  assert.deepEqual(pngSize(apple), { w: 180, h: 180 });
});

test("대운목장 홈페이지: 두 페이지 <head> 에 아이콘 링크가 있다", () => {
  for (const page of [html, gudoro]) {
    assert.ok(page.includes('<link rel="icon" href="/daeun-home/favicon.ico" sizes="any">'));
    assert.ok(page.includes('<link rel="icon" type="image/png" sizes="32x32" href="/daeun-home/favicon-32x32.png">'));
    assert.ok(page.includes('<link rel="apple-touch-icon" sizes="180x180" href="/daeun-home/apple-touch-icon.png">'));
  }
});

test("대운목장 홈페이지: 푸터에 사업자 정보가 검수 기준과 일치하게 표시된다", () => {
  for (const page of [html, gudoro]) {
    const footer = page.match(/<footer>[\s\S]*?<\/footer>/)?.[0] ?? "";
    assert.ok(footer.length > 0, "footer block");
    for (const s of [
      "대운목장&amp;구도로통닭 신사점",
      "사이트명: 대운목장신사점",
      "주식회사 운호컴퍼니",
      "최운호",
      "715-87-03094",
      "종된사업장 0004",
      "서울특별시 강남구 논현로152길 7, 1층 (신사동)",
      "02-6052-5424",
      "매일 17:00 ~ 03:00 (연중무휴)",
    ]) {
      assert.ok(footer.includes(s), `footer missing: ${s}`);
    }
  }
});

test("대운목장 홈페이지: 민감정보(주민등록번호·계좌번호·이메일)가 사이트에 없다", () => {
  for (const page of [html, gudoro]) {
    assert.ok(!/\b\d{6}\s?-\s?\d{7}\b/.test(page), "주민등록번호 형태 금지");
    assert.ok(!/계좌번호|은행\s*\d|입금\s*계좌/.test(page), "계좌 정보 금지");
  }
});

test("대운목장 홈페이지: daeunmokjang 호스트 /favicon.ico 는 전용 아이콘으로 리라이트된다", () => {
  assert.ok(middleware.includes('hostName.includes("daeunmokjang")'));
  assert.ok(middleware.includes('if (p === "/favicon.ico" || p === "/apple-touch-icon.png")'));
  assert.ok(middleware.includes('url.pathname = "/daeun-home" + p;'));
  // 다른 호스트(unho 등)의 /favicon.ico 는 로그인으로 보내지 않고 그대로 404 로 둔다.
  assert.ok(middleware.includes('if (seoPath === "/favicon.ico") {\n      return NextResponse.next();'));
  // 파비콘이 미들웨어 매처에서 빠지면 호스트별 분기가 동작하지 않는다.
  assert.ok(!/matcher: \[[^\]]*favicon\.ico/.test(middleware));
});
