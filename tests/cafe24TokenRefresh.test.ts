// 카페24 refresh_token 회전 경합 방어 — 2027-01-02 06:50 KST invalid_grant 실측 뒤 보강.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cafe24TokenUsable, isCafe24InvalidGrant, planRefreshRetry } from "../src/lib/channels/cafe24";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const NOW = Date.parse("2027-01-02T00:00:00Z");
const iso = (min: number) => new Date(NOW + min * 60000).toISOString();

test("카페24 토큰 갱신 400 invalid_grant 만 회전 경합 후보로 본다", () => {
  assert.equal(isCafe24InvalidGrant(400, '{"error":"invalid_grant","error_description":"Invalid refresh_token"}'), true);
  assert.equal(isCafe24InvalidGrant(400, '{"error":"invalid_client"}'), false);
  assert.equal(isCafe24InvalidGrant(401, '{"error":"invalid_grant"}'), false);
  assert.equal(isCafe24InvalidGrant(500, "invalid_grant"), false);
});

test("access token 은 만료 5분 전까지면 저장된 값을 그대로 쓴다", () => {
  assert.equal(cafe24TokenUsable("A1", iso(120), NOW), true);
  assert.equal(cafe24TokenUsable("A1", iso(6), NOW), true);
  assert.equal(cafe24TokenUsable("A1", iso(4), NOW), false);
  assert.equal(cafe24TokenUsable("A1", iso(-30), NOW), false);
  assert.equal(cafe24TokenUsable(null, iso(60), NOW), false);
  assert.equal(cafe24TokenUsable("A1", null, NOW), false);
  assert.equal(cafe24TokenUsable("A1", "not-a-date", NOW), false);
});

test("갱신이 invalid_grant 로 실패해도 저장된 토큰이 이미 새 것으로 바뀌었으면 그 토큰을 쓴다", () => {
  // 다른 실행이 먼저 갱신해 저장한 access token 이 아직 살아 있으면 그걸로 성공시킨다.
  assert.equal(
    planRefreshRetry({ usedRefresh: "R1", storedAccess: "A2", storedExpires: iso(100), storedRefresh: "R2", now: NOW }),
    "use_stored",
  );
  // access 가 만료됐어도 refresh 가 다른 값(R2)이면 새 refresh 로 한 번 더 시도한다.
  assert.equal(
    planRefreshRetry({ usedRefresh: "R1", storedAccess: "A1", storedExpires: iso(-10), storedRefresh: "R2", now: NOW }),
    "retry_stored_refresh",
  );
  // 저장된 refresh 가 내가 쓴 그대로면(진짜 만료·철회) 재시도하지 않고 실패로 알린다.
  assert.equal(
    planRefreshRetry({ usedRefresh: "R1", storedAccess: "A1", storedExpires: iso(-10), storedRefresh: "R1", now: NOW }),
    "fail",
  );
  assert.equal(
    planRefreshRetry({ usedRefresh: "R1", storedAccess: null, storedExpires: null, storedRefresh: null, now: NOW }),
    "fail",
  );
});

test("카페24 토큰 쓰기는 한 번의 upsert(setSettings)로 원자적으로, 갱신은 동시 요청을 합쳐 한 번만 한다", () => {
  const s = src("../src/lib/channels/cafe24.ts");
  // access·refresh·만료를 나눠 쓰지 않는다(쓰는 사이 반쯤 갱신된 조합이 읽히면 invalid_grant).
  assert.ok(s.includes("await setSettings({"));
  assert.ok(!s.includes('setSetting("cafe24_access_token"'));
  assert.ok(!s.includes('setSetting("cafe24_refresh_token"'));
  assert.ok(s.includes("cafe24_access_token: String(j.access_token)"));
  assert.ok(s.includes("cafe24_refresh_token: String(j.refresh_token)"));
  assert.ok(s.includes("cafe24_access_expires: new Date(Date.now() + 110 * 60000).toISOString()"));
  // 한 인스턴스 안에서는 갱신을 한 번만 돌리고, invalid_grant 면 재시도 계획을 거친다.
  assert.ok(s.includes("refreshInFlight"));
  assert.ok(s.includes("planRefreshRetry("));
  assert.ok(s.includes("isCafe24InvalidGrant("));
  // 설정 저장소에 다중 키 upsert 가 있다.
  const settings = src("../src/lib/settings.ts");
  assert.ok(settings.includes("export async function setSettings("));
  assert.ok(settings.includes("upsert(rows, { onConflict: \"key\" })"));
});
