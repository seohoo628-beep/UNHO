import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import {
  NAVER_COMMERCE_PROXY_ENV,
  SMS_PROXY_ENV,
  proxyUrlFromEnv,
  maskProxyUrl,
  sanitizeProxyError,
  proxyFetch,
} from "../src/lib/proxyFetch";
import { smartstore, naverCommerceProxyUrl } from "../src/lib/channels/naverCommerce";

const PROXY_ENVS = ["NAVER_COMMERCE_PROXY_URL", "SMS_PROXY_URL", "FIXIE_URL", "QUOTAGUARDSTATIC_URL"] as const;
const KEY_ENVS = ["NAVER_COMMERCE_CLIENT_ID", "NAVER_COMMERCE_CLIENT_SECRET"] as const;
// 커머스API 서명은 client_secret 을 bcrypt salt 로 쓴다 — 테스트도 salt 형식 문자열을 넣는다.
const TEST_SECRET = "$2a$10$CwTycUXWue0Thq9StjUM0u";

type EnvSnap = Record<string, string | undefined>;
const snapshotEnv = (...names: readonly string[]): EnvSnap => Object.fromEntries(names.map((n) => [n, process.env[n]]));
const restoreEnv = (snap: EnvSnap) => {
  for (const [n, v] of Object.entries(snap)) {
    if (v === undefined) delete process.env[n];
    else process.env[n] = v;
  }
};
const clearProxyEnv = () => { for (const n of PROXY_ENVS) delete process.env[n]; };

/** CONNECT 터널만 받는 최소 프록시. status !== 200 이면 CONNECT 를 거부한다. */
async function startConnectProxy(rec: { status: number; hits: { target: string; auth?: string }[] }) {
  const server = http.createServer((_req, res) => { res.writeHead(405); res.end(); });
  server.on("connect", (req, clientSocket, head) => {
    rec.hits.push({ target: String(req.url), auth: req.headers["proxy-authorization"] as string | undefined });
    if (rec.status !== 200) {
      clientSocket.end(`HTTP/1.1 ${rec.status} Proxy Error\r\nContent-Length: 0\r\n\r\n`);
      return;
    }
    const [host, portStr] = String(req.url).split(":");
    const upstream = net.connect(Number(portStr), host, () => {
      clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head?.length) upstream.write(head);
      upstream.pipe(clientSocket);
      clientSocket.pipe(upstream);
    });
    upstream.on("error", () => clientSocket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n"));
    clientSocket.on("error", () => upstream.destroy());
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as net.AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}

/** 평범한 로컬 HTTP 서버(프록시 터널의 목적지). 받은 요청을 그대로 기록하고 JSON 으로 되돌려준다. */
async function startTarget() {
  const seen: { method?: string; url?: string; headers: http.IncomingHttpHeaders; body: string }[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ echoed: body }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as net.AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    seen,
    close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }),
  };
}

test("스마트스토어 프록시 env 우선순위: NAVER_COMMERCE_PROXY_URL → SMS_PROXY_URL → FIXIE_URL → QUOTAGUARDSTATIC_URL → 없으면 직접", () => {
  const snap = snapshotEnv(...PROXY_ENVS);
  try {
    clearProxyEnv();
    assert.equal(proxyUrlFromEnv(NAVER_COMMERCE_PROXY_ENV), "");
    assert.equal(naverCommerceProxyUrl(), "");
    // 직접 fetch 인자(공백 제거)
    process.env.QUOTAGUARDSTATIC_URL = "  http://u:p@quota.example:1010  ";
    assert.equal(naverCommerceProxyUrl(), "http://u:p@quota.example:1010");
    process.env.FIXIE_URL = "http://u:p@fixie.example:2020";
    assert.equal(naverCommerceProxyUrl(), "http://u:p@fixie.example:2020");
    process.env.SMS_PROXY_URL = "http://u:p@sms.example:3030";
    assert.equal(naverCommerceProxyUrl(), "http://u:p@sms.example:3030");
    // 문자용 조회(SMS_PROXY_ENV)는 전용 변수를 보지 않는다
    process.env.NAVER_COMMERCE_PROXY_URL = "http://u:p@naver.example:4040";
    assert.equal(naverCommerceProxyUrl(), "http://u:p@naver.example:4040");
    assert.equal(proxyUrlFromEnv(SMS_PROXY_ENV), "http://u:p@sms.example:3030");
    // 전용 변수가 공백뿐이면 다음 후보로 폴백
    process.env.NAVER_COMMERCE_PROXY_URL = "   ";
    assert.equal(naverCommerceProxyUrl(), "http://u:p@sms.example:3030");
  } finally {
    restoreEnv(snap);
  }
});

test("프록시 URL 마스킹: ID·비밀번호·경로·쿼리를 지우고 프로토콜+호스트만 남긴다", () => {
  assert.equal(maskProxyUrl("http://user1:sup3rsecret@proxy.example.com:8080/path?token=abc"), "http://proxy.example.com:8080");
  assert.equal(maskProxyUrl("https://id:pass@gate.example.io"), "https://gate.example.io");
  assert.equal(maskProxyUrl("user:pass@proxy.example.com:3128"), "http://proxy.example.com:3128");
  assert.equal(maskProxyUrl(""), "");
  assert.equal(maskProxyUrl(null), "");
  for (const bad of ["http://user1:sup3rsecret@", "sup3rsecret-not-a-url", "http://user1:sup3rsecret@[bad"]) {
    const m = maskProxyUrl(bad);
    assert.ok(!m.includes("sup3rsecret"), `마스킹 실패: ${m}`);
    assert.ok(!m.includes("user1"), `마스킹 실패: ${m}`);
  }
  assert.equal(sanitizeProxyError("connect ECONNREFUSED http://user1:sup3rsecret@proxy.example.com:8080/x", "http://user1:sup3rsecret@proxy.example.com:8080"),
    "connect ECONNREFUSED http://proxy.example.com:8080/x");
  const sanitized = sanitizeProxyError("auth user1:sup3rsecret failed, sup3rsecret 다시", "http://user1:sup3rsecret@proxy.example.com:8080");
  assert.ok(!sanitized.includes("sup3rsecret") && !sanitized.includes("user1"), sanitized);
});

test("proxyFetch: 프록시가 없으면 기존 직접 fetch 그대로(하위호환)", async () => {
  const orig = globalThis.fetch;
  const calls: { url: string; init: unknown }[] = [];
  globalThis.fetch = (async (input: unknown, init?: unknown) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;
  try {
    const init = { method: "POST", headers: { "content-type": "application/json" }, body: "{\"a\":1}", cache: "no-store" as const };
    const res = await proxyFetch("https://api.example.test/x", init, "", { what: "테스트" });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.example.test/x");
    assert.equal(calls[0].init, init); // 같은 init 객체를 그대로 넘긴다
  } finally {
    globalThis.fetch = orig;
  }
});

test("proxyFetch: 프록시가 있으면 CONNECT 터널로 나가고 응답·본문·헤더가 그대로 온다", async () => {
  const target = await startTarget();
  const rec = { status: 200, hits: [] as { target: string; auth?: string }[] };
  const proxy = await startConnectProxy(rec);
  try {
    const proxyUrl = proxy.url.replace("http://", "http://proxyid:proxysecret@");
    const res = await proxyFetch(`${target.url}/v1/orders?page=1`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-test": "1" },
      body: new URLSearchParams({ client_id: "cid", type: "SELF" }),
    }, proxyUrl, { what: "테스트" });
    assert.equal(res.status, 200);
    assert.equal(res.ok, true);
    assert.deepEqual(await res.json(), { echoed: "client_id=cid&type=SELF" });
    assert.equal(rec.hits.length, 1);
    assert.equal(rec.hits[0].target, target.url.replace("http://", ""));
    assert.equal(rec.hits[0].auth, `Basic ${Buffer.from("proxyid:proxysecret").toString("base64")}`);
    assert.equal(target.seen.length, 1);
    assert.equal(target.seen[0].method, "POST");
    assert.equal(target.seen[0].url, "/v1/orders?page=1");
    assert.equal(target.seen[0].headers["x-test"], "1");
    assert.equal(target.seen[0].body, "client_id=cid&type=SELF");
  } finally {
    await proxy.close();
    await target.close();
  }
});

test("proxyFetch: 프록시 연결 실패 오류에 ID·비밀번호가 나오지 않는다(호스트만)", async () => {
  const dead = http.createServer();
  await new Promise<void>((r) => dead.listen(0, "127.0.0.1", r));
  const port = (dead.address() as net.AddressInfo).port;
  await new Promise<void>((r) => dead.close(() => r()));
  const proxyUrl = `http://proxyuser:ProxySecret123@127.0.0.1:${port}`;
  await assert.rejects(proxyFetch("https://api.example.test/x", {}, proxyUrl, { what: "테스트" }), (err: Error) => {
    assert.match(err.message, new RegExp(`^테스트 고정 IP 프록시\\(http://127\\.0\\.0\\.1:${port}\\) 경유 실패: `));
    assert.ok(!err.message.includes("proxyuser"), err.message);
    assert.ok(!err.message.includes("ProxySecret123"), err.message);
    return true;
  });
});

test("스마트스토어: 프록시 미설정이면 기존처럼 직접 fetch 로 토큰·주문을 읽는다", async () => {
  const snap = snapshotEnv(...PROXY_ENVS, ...KEY_ENVS);
  const orig = globalThis.fetch;
  const calls: { url: string; init: any }[] = [];
  try {
    clearProxyEnv();
    process.env.NAVER_COMMERCE_CLIENT_ID = "cid";
    process.env.NAVER_COMMERCE_CLIENT_SECRET = TEST_SECRET;
    globalThis.fetch = (async (input: unknown, init?: any) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.includes("/v1/oauth2/token")) return new Response(JSON.stringify({ access_token: "tk-123" }), { status: 200 });
      return new Response(JSON.stringify({
        data: {
          contents: [{
            productOrderId: "p1",
            content: {
              order: { orderId: "O1", paymentDate: "2026-12-01T10:00:00+09:00" },
              productOrder: { productName: "주당의비결 정제", quantity: 2, totalPaymentAmount: 52000, productOrderStatus: "PAYED" },
            },
          }],
          pagination: { hasNext: false },
        },
      }), { status: 200 });
    }) as typeof fetch;

    const lines = await smartstore.fetch("2026-12-01", "2026-12-01");
    assert.deepEqual(lines, [{ orderId: "O1", date: "2026-12-01", name: "주당의비결 정제", qty: 2, amount: 52000, canceled: false }]);
    assert.equal(calls.length, 2);
    assert.match(calls[0].url, /^https:\/\/api\.commerce\.naver\.com\/external\/v1\/oauth2\/token$/);
    assert.equal(calls[0].init.method, "POST");
    assert.equal(calls[0].init.body.get("client_id"), "cid");
    assert.equal(calls[0].init.body.get("grant_type"), "client_credentials");
    assert.match(calls[1].url, /\/v1\/pay-order\/seller\/product-orders\?/);
    assert.match(calls[1].url, /rangeType=PAYED_DATETIME/);
    assert.equal(calls[1].init.headers.Authorization, "Bearer tk-123");
  } finally {
    globalThis.fetch = orig;
    restoreEnv(snap);
  }
});

test("스마트스토어: 프록시 env 가 있으면 직접 fetch 를 쓰지 않고 전용 → SMS_PROXY_URL 순서로 프록시를 탄다", async () => {
  const snap = snapshotEnv(...PROXY_ENVS, ...KEY_ENVS);
  const orig = globalThis.fetch;
  let directFetchCalls = 0;
  const dedicated = { status: 407, hits: [] as { target: string; auth?: string }[] };
  const sms = { status: 407, hits: [] as { target: string; auth?: string }[] };
  const pDedicated = await startConnectProxy(dedicated);
  const pSms = await startConnectProxy(sms);
  try {
    process.env.NAVER_COMMERCE_CLIENT_ID = "cid";
    process.env.NAVER_COMMERCE_CLIENT_SECRET = TEST_SECRET;
    globalThis.fetch = (async () => { directFetchCalls++; throw new Error("직접 fetch 가 불리면 안 됩니다"); }) as typeof fetch;

    // 1) 전용 NAVER_COMMERCE_PROXY_URL 이 있으면 SMS_PROXY_URL 보다 먼저
    clearProxyEnv();
    process.env.NAVER_COMMERCE_PROXY_URL = pDedicated.url.replace("http://", "http://naverid:NaverProxySecret@");
    process.env.SMS_PROXY_URL = pSms.url.replace("http://", "http://smsid:SmsProxySecret@");
    await assert.rejects(smartstore.fetch("2026-12-01", "2026-12-01"), (err: Error) => {
      assert.match(err.message, /스마트스토어 토큰 발급 실패 \(407\)/);
      assert.ok(!err.message.includes("NaverProxySecret") && !err.message.includes("naverid"), err.message);
      return true;
    });
    assert.equal(directFetchCalls, 0);
    assert.deepEqual(dedicated.hits.map((h) => h.target), ["api.commerce.naver.com:443"]);
    assert.equal(dedicated.hits[0].auth, `Basic ${Buffer.from("naverid:NaverProxySecret").toString("base64")}`);
    assert.equal(sms.hits.length, 0);

    // 2) 전용 변수가 없으면 SMS_PROXY_URL 로 폴백
    delete process.env.NAVER_COMMERCE_PROXY_URL;
    await assert.rejects(smartstore.fetch("2026-12-01", "2026-12-01"), (err: Error) => {
      assert.match(err.message, /스마트스토어 토큰 발급 실패 \(407\)/);
      assert.ok(!err.message.includes("SmsProxySecret") && !err.message.includes("smsid"), err.message);
      return true;
    });
    assert.equal(directFetchCalls, 0);
    assert.equal(sms.hits.length, 1);
    assert.equal(sms.hits[0].target, "api.commerce.naver.com:443");

    // 3) FIXIE_URL / QUOTAGUARDSTATIC_URL 도 같은 폴백
    delete process.env.SMS_PROXY_URL;
    process.env.FIXIE_URL = pSms.url;
    await assert.rejects(smartstore.fetch("2026-12-01", "2026-12-01"), /\(407\)/);
    process.env.QUOTAGUARDSTATIC_URL = pSms.url;
    delete process.env.FIXIE_URL;
    await assert.rejects(smartstore.fetch("2026-12-01", "2026-12-01"), /\(407\)/);
    assert.equal(sms.hits.length, 3);
    assert.equal(directFetchCalls, 0);
  } finally {
    globalThis.fetch = orig;
    restoreEnv(snap);
    await pDedicated.close();
    await pSms.close();
  }
});
