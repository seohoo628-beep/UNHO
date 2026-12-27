import { test } from "node:test";
import assert from "node:assert/strict";
import { CAFE24_STATE_COOKIE, readCookie, verifyCafe24State } from "../src/lib/channels/cafe24OAuth";

test("카페24 OAuth: 쿠키 헤더에서 state 읽기 — 이름 정확히 일치하는 것만", () => {
  assert.equal(readCookie("a=1; cafe24_oauth_state=abc123; b=2", CAFE24_STATE_COOKIE), "abc123");
  assert.equal(readCookie("cafe24_oauth_state=abc%20123", CAFE24_STATE_COOKIE), "abc 123");
  assert.equal(readCookie("cafe24_oauth_state=\"abc\"", CAFE24_STATE_COOKIE), "abc");
  assert.equal(readCookie("my_cafe24_oauth_state=nope", CAFE24_STATE_COOKIE), "");
  assert.equal(readCookie("other=1", CAFE24_STATE_COOKIE), "");
  assert.equal(readCookie(null, CAFE24_STATE_COOKIE), "");
  assert.equal(readCookie(undefined, CAFE24_STATE_COOKIE), "");
});

test("카페24 OAuth: state 검증 — 쿠키 우선, 없거나 다르면 10분 안의 DB 기록으로 대체", () => {
  const now = 1_800_000_000_000;
  // 쿠키가 맞으면 통과(DB 가 비어 있어도).
  assert.deepEqual(verifyCafe24State({ queryState: "s1", cookieState: "s1", dbState: "", dbAt: NaN, now }), { ok: true, via: "cookie", reason: "쿠키 일치" });
  // 쿠키가 다르면 DB 로 대체 확인(10분 안).
  assert.deepEqual(verifyCafe24State({ queryState: "s1", cookieState: "s2", dbState: "s1", dbAt: now - 60_000, now }), { ok: true, via: "db", reason: "DB 일치" });
  // 쿠키가 없어도 DB 가 10분 안이면 통과(예전 흐름 호환).
  assert.equal(verifyCafe24State({ queryState: "s1", cookieState: "", dbState: "s1", dbAt: now - 9 * 60_000, now }).ok, true);
  // DB 가 10분을 넘기면 실패.
  const expired = verifyCafe24State({ queryState: "s1", cookieState: "", dbState: "s1", dbAt: now - 11 * 60_000, now });
  assert.equal(expired.ok, false);
  assert.equal(expired.reason, "DB 기록 만료");
  // 아무것도 없거나 다르면 실패하고 사유가 남는다.
  assert.equal(verifyCafe24State({ queryState: "s1", cookieState: "", dbState: "", dbAt: NaN, now }).ok, false);
  assert.equal(verifyCafe24State({ queryState: "s1", cookieState: "", dbState: "", dbAt: NaN, now }).reason, "저장된 state 없음");
  assert.equal(verifyCafe24State({ queryState: "s1", cookieState: "s2", dbState: "s3", dbAt: now - 1000, now }).reason, "state 불일치(쿠키)");
  assert.equal(verifyCafe24State({ queryState: "s1", cookieState: "", dbState: "s3", dbAt: now - 1000, now }).reason, "state 불일치(DB)");
  // state 가 비면 실패.
  assert.equal(verifyCafe24State({ queryState: "", cookieState: "", dbState: "", dbAt: NaN, now }).ok, false);
  // 미래 시각(시계 오차)의 DB 기록은 통과시키지 않는다.
  assert.equal(verifyCafe24State({ queryState: "s1", cookieState: "", dbState: "s1", dbAt: now + 60_000, now }).ok, false);
});
