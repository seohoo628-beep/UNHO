// 카페24 Admin API 버전 폴백 — 버전 헤더가 거부되면 헤더 없이(앱 기본 버전) 한 번 더 호출한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type net from "node:net";
import { CAFE24_API_VERSION, cafe24AdminGet } from "../src/lib/channels/cafe24";

async function startStub(handler: (req: http.IncomingMessage, res: http.ServerResponse) => void) {
  const server = http.createServer(handler);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as net.AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/admin/orders`,
    close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}

test("카페24 버전 헤더가 400(version not available)이면 헤더 없이 재시도해 성공한다", async () => {
  const seen: (string | undefined)[] = [];
  const stub = await startStub((req, res) => {
    seen.push(req.headers["x-cafe24-api-version"] as string | undefined);
    if (req.headers["x-cafe24-api-version"]) {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { code: 400, message: "2026-06-01 version you requested is not available. The default value for the app version is 2026-12-01." } }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ orders: [{ order_id: "20261227-0000012" }] }));
  });
  try {
    const j = await cafe24AdminGet(stub.url, "test-token", "카페24 주문 조회");
    assert.equal(j.orders[0].order_id, "20261227-0000012");
    assert.deepEqual(seen, [CAFE24_API_VERSION, undefined]);
    assert.equal(CAFE24_API_VERSION, "2026-12-01");
  } finally {
    await stub.close();
  }
});

test("버전과 무관한 400 오류는 재시도하지 않고 그대로 던진다", async () => {
  let calls = 0;
  const stub = await startStub((_req, res) => {
    calls++;
    res.writeHead(400, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { code: 400, message: "invalid date range" } }));
  });
  try {
    await assert.rejects(() => cafe24AdminGet(stub.url, "test-token", "카페24 주문 조회"), /invalid date range/);
    assert.equal(calls, 1);
  } finally {
    await stub.close();
  }
});
