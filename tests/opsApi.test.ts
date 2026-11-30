import { test } from "node:test";
import assert from "node:assert/strict";
import { nextPoNumber, runOps, OPS_ACTIONS } from "../src/lib/opsApi";

const noDb = { from() { throw new Error("DB를 부르면 안 되는 경로"); } };

test("채팅 연동: 발주번호는 그날 순번으로 이어진다", () => {
  assert.equal(nextPoNumber("2026-12-01", []), "PO-261201-01");
  assert.equal(nextPoNumber("2026-12-01", ["PO-261201-01", "PO-261201-07", "PO-261130-09"]), "PO-261201-08");
});

test("채팅 연동: 계산서 발행은 대표 확인 표시 없이는 나가지 않는다", async () => {
  const r = await runOps(noDb, "invoice.issue", { id: "x" });
  assert.equal(r.ok, false);
  assert.match(String(r.error), /confirmed/);
  assert.equal((await runOps(noDb, "invoice.issue", { id: "x", confirmed: "true" })).ok, false);
});

test("채팅 연동: 모르는 요청과 빈 입력은 DB를 건드리지 않고 거절한다", async () => {
  assert.equal((await runOps(noDb, "drop.everything", {})).ok, false);
  assert.equal((await runOps(noDb, "invoice.create", { buyerName: "거래처" })).ok, false);
  assert.equal((await runOps(noDb, "po.create", { vendor: "거래처", item: "", qty: 10 })).ok, false);
  assert.equal((await runOps(noDb, "cs.add", { content: " " })).ok, false);
  assert.deepEqual((await runOps(noDb, "help", {})).actions, OPS_ACTIONS);
});
