// 대운목장 홈페이지(daeunmokjang.vercel.app) Google Ads 전환 추적(AW-18667724314 · '길찾기') 회귀 테스트.
// - <head>: gtag.js 로더 + gtag('config', 'AW-18667724314')
// - 네이버·구글·카카오 지도·길찾기 링크 클릭 시 conversion 이벤트(send_to 'AW-18667724314/yeFDCN3gnNkdEJq8u8VF') 발화.
//   (2027-01-01 Google Ads 전환 상세 '이벤트 스니펫 → 클릭' 원문 기준)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const html = src("../public/daeun-home/index.html");
const gudoro = src("../public/gudoro/index.html");

const AW_ID = "AW-18667724314";
const SEND_TO = "AW-18667724314/yeFDCN3gnNkdEJq8u8VF";

// 페이지의 클릭 리스너가 쓰는 정규식(MAP_LINK)을 그대로 꺼내 실제 URL로 검증한다.
function mapLinkRegex(page: string): RegExp {
  const m = page.match(/const MAP_LINK=(\/.*\/i);/);
  assert.ok(m, "MAP_LINK 정규식이 페이지에 있어야 한다");
  const parts = m[1].match(/^\/(.*)\/([a-z]*)$/);
  assert.ok(parts, "MAP_LINK 정규식 형식");
  return new RegExp(parts[1], parts[2]);
}

test("대운목장 홈페이지: <head> 에 AW-18667724314 gtag.js 와 config 가 있다", () => {
  for (const page of [html, gudoro]) {
    const head = page.match(/<head>[\s\S]*?<\/head>/)?.[0] ?? "";
    assert.ok(head.length > 0, "<head> block");
    assert.ok(head.includes(`<script async src="https://www.googletagmanager.com/gtag/js?id=${AW_ID}"></script>`));
    assert.ok(head.includes("window.dataLayer = window.dataLayer || [];"));
    assert.ok(head.includes("function gtag(){dataLayer.push(arguments);}"));
    assert.ok(head.includes("gtag('js', new Date());"));
    assert.ok(head.includes(`gtag('config', '${AW_ID}');`));
    // Google 태그는 페이지당 하나만
    assert.equal(page.split(`gtag/js?id=${AW_ID}`).length - 1, 1);
  }
});

test("대운목장 홈페이지: '길찾기' 전환 라벨(send_to)이 Google Ads 공식 스니펫 값과 같다", () => {
  for (const page of [html, gudoro]) {
    assert.ok(
      page.includes(`gtag('event','conversion',{send_to:'${SEND_TO}',value:1.0,currency:'KRW'});`),
      "conversion 이벤트 send_to 라벨",
    );
  }
});

test("대운목장 홈페이지: 지도·길찾기 링크 클릭 시 전환 발화, 예약·전화 링크는 제외", () => {
  const re = mapLinkRegex(html);
  assert.deepEqual(mapLinkRegex(gudoro).source, re.source);
  for (const url of [
    "https://map.naver.com/p/entry/place/1059786655",
    "https://map.kakao.com/?url=http://place.map.kakao.com/123",
    "https://place.map.kakao.com/123456",
    "https://www.google.com/maps/place/Seoul",
    "https://www.google.co.kr/maps/search/?api=1&query=daeunmokjang",
    "https://maps.google.com/?q=daeunmokjang",
    "https://maps.app.goo.gl/abc123",
  ]) assert.ok(re.test(url), `지도·길찾기 링크여야 한다: ${url}`);
  for (const url of [
    "https://m.place.naver.com/place/1059786655/booking",
    "https://m.place.naver.com/place/1059786655/home",
    "tel:02-6052-5424",
    "https://daeunmokjang.vercel.app/gudoro",
    "https://blog.naver.com/somebody",
  ]) assert.ok(!re.test(url), `지도·길찾기 링크가 아니어야 한다: ${url}`);

  for (const page of [html, gudoro]) {
    // 실제 페이지에 지도로 길찾기 링크가 있고, document 클릭을 캡처 단계에서 잡는다.
    assert.ok(page.includes('href="https://map.naver.com/p/entry/place/1059786655"'), "네이버 지도로 길찾기 link");
    assert.ok(page.includes("document.addEventListener('click'"), "click listener");
    assert.ok(re.test("https://map.naver.com/p/entry/place/1059786655"));
  }
});
