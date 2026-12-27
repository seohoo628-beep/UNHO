// 쿠팡 OPEN API 고정 IP 프록시 경유 (PR #260 스마트스토어 패턴 재사용).
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import {
  COUPANG_PROXY_ENV,
  NAVER_COMMERCE_PROXY_ENV,
  SMS_PROXY_ENV,
  proxyUrlFromEnv,
  maskProxyUrl,
  sanitizeProxyError,
  proxyFetch,
} from "../src/lib/proxyFetch";
import { coupang, coupangProxyUrl } from "../src/lib/channels/coupang";

const PROXY_ENVS = ["COUPANG_PROXY_URL", "NAVER_COMMERCE_PROXY_URL", "SMS_PROXY_URL", "FIXIE_URL", "QUOTAGUARDSTATIC_URL"] as const;
const KEY_ENVS = ["COUPANG_VENDOR_ID", "COUPANG_ACCESS_KEY", "COUPANG_SECRET_KEY"] as const;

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

test("쿠팡 프록시 env 우선순위: COUPANG_PROXY_URL → NAVER_COMMERCE_PROXY_URL → SMS_PROXY_URL → FIXIE_URL → QUOTAGUARDSTATIC_URL → 없으면 직접", () => {
  assert.deepEqual([...COUPANG_PROXY_ENV], ["COUPANG_PROXY_URL", "NAVER_COMMERCE_PROXY_URL", "SMS_PROXY_URL", "FIXIE_URL", "QUOTAGUARDSTATIC_URL"]);
  const snap = snapshotEnv(...PROXY_ENVS);
  try {
    clearProxyEnv();
    assert.equal(proxyUrlFromEnv(COUPANG_PROXY_ENV), "");
    assert.equal(coupangProxyUrl(), "");
    // 직접 호출(공백 제거)
    process.env.QUOTAGUARDSTATIC_URL = "  http://u:p@quota.example:1010  ";
    assert.equal(coupangProxyUrl(), "http://u:p@quota.example:1010");
    process.env.FIXIE_URL = "http://u:p@fixie.example:2020";
    assert.equal(coupangProxyUrl(), "http://u:p@fixie.example:2020");
    process.env.SMS_PROXY_URL = "http://u:p@sms.example:3030";
    assert.equal(coupangProxyUrl(), "http://u:p@sms.example:3030");
    process.env.NAVER_COMMERCE_PROXY_URL = "http://u:p@naver.example:4040";
    assert.equal(coupangProxyUrl(), "http://u:p@naver.example:4040");
    process.env.COUPANG_PROXY_URL = "http://u:p@coupang.example:5050";
    assert.equal(coupangProxyUrl(), "http://u:p@coupang.example:5050");
    // 다른 채널의 전용 변수는 서로의 후보를 보지 않는다
    assert.equal(proxyUrlFromEnv(NAVER_COMMERCE_PROXY_ENV), "http://u:p@naver.example:4040");
    assert.equal(proxyUrlFromEnv(SMS_PROXY_ENV), "http://u:p@sms.example:3030");
    // 전용 변수가 공백뿐이면 다음 후보(네이버 커머스)로 폴백
    process.env.COUPANG_PROXY_URL = "   ";
    assert.equal(coupangProxyUrl(), "http://u:p@naver.example:4040");
  } finally {
    restoreEnv(snap);
  }
});

test("프록시 URL 마스킹·오류 정리: 쿠팡 프록시 ID·비밀번호가 밖으로 나오지 않는다", () => {
  const raw = "http://coupangid:CoupangProxySecret@proxy.example.com:8080/path?token=abc";
  assert.equal(maskProxyUrl(raw), "http://proxy.example.com:8080");
  const sanitized = sanitizeProxyError(`connect ECONNREFUSED ${raw} · CoupangProxySecret 다시`, raw);
  assert.ok(!sanitized.includes("CoupangProxySecret") && !sanitized.includes("coupangid"), sanitized);
  assert.ok(sanitized.includes("http://proxy.example.com:8080"));
});

test("쿠팡: 프록시 미설정이면 기존처럼 직접 fetch 로 발주서를 읽는다", async () => {
  const snap = snapshotEnv(...PROXY_ENVS, ...KEY_ENVS);
  const orig = globalThis.fetch;
  const calls: { url: string; init: any }[] = [];
  try {
    clearProxyEnv();
    process.env.COUPANG_VENDOR_ID = "V123";
    process.env.COUPANG_ACCESS_KEY = "AK";
    process.env.COUPANG_SECRET_KEY = "SK";
    globalThis.fetch = (async (input: unknown, init?: any) => {
      const url = String(input);
      calls.push({ url, init });
      return new Response(JSON.stringify({
        data: [{
          orderId: "O1",
          paidAt: "2026-12-01T10:20:30",
          orderItems: [{ vendorItemName: "주당의비결 정제", shippingCount: 2, cancelCount: 0, orderPrice: { currencyCode: "KRW", units: 52000 } }],
        }],
      }), { status: 200 });
    }) as typeof fetch;

    const lines = await coupang.fetch("2026-12-01", "2026-12-01");
    assert.equal(calls.length, 6, "상태 6종마다 한 번씩");
    assert.match(calls[0].url, /^https:\/\/api-gateway\.coupang\.com\/v2\/providers\/openapi\/apis\/api\/v5\/vendors\/V123\/ordersheets\?/);
    assert.match(calls[0].url, /status=ACCEPT/);
    assert.match(calls[0].init.headers.Authorization, /^CEA algorithm=HmacSHA256, access-key=AK, signed-date=\d{6}T\d{6}Z, signature=[0-9a-f]+$/);
    assert.equal(calls[0].init.headers["X-Requested-By"], "V123");
    assert.equal(calls[0].init.cache, "no-store");
    assert.equal(lines.length, 6);
    assert.deepEqual(lines[0], { orderId: "O1", date: "2026-12-01", name: "주당의비결 정제", qty: 2, amount: 52000, canceled: false });
  } finally {
    globalThis.fetch = orig;
    restoreEnv(snap);
  }
});

test("쿠팡: 프록시 env 가 있으면 직접 fetch 를 쓰지 않고 전용 → 네이버 커머스 → SMS 순서로 프록시를 탄다", async () => {
  const snap = snapshotEnv(...PROXY_ENVS, ...KEY_ENVS);
  const orig = globalThis.fetch;
  let directFetchCalls = 0;
  const rec = { status: 407, hits: [] as { target: string; auth?: string }[] };
  const proxy = await startConnectProxy(rec);
  try {
    process.env.COUPANG_VENDOR_ID = "V123";
    process.env.COUPANG_ACCESS_KEY = "AK";
    process.env.COUPANG_SECRET_KEY = "SK";
    globalThis.fetch = (async () => { directFetchCalls++; throw new Error("직접 fetch 가 불리면 안 됩니다"); }) as typeof fetch;

    const expectProxyFail = async (secrets: string[]) => {
      await assert.rejects(coupang.fetch("2026-12-01", "2026-12-01"), (err: Error) => {
        assert.match(err.message, /쿠팡 주문 조회\(ACCEPT\) 실패 \(407\)/);
        for (const s of secrets) assert.ok(!err.message.includes(s), `프록시 자격증명 노출: ${err.message}`);
        return true;
      });
    };

    // 1) 전용 COUPANG_PROXY_URL 이 있으면 NAVER_COMMERCE_PROXY_URL 보다 먼저
    clearProxyEnv();
    process.env.COUPANG_PROXY_URL = proxy.url.replace("http://", "http://coupangid:CoupangProxySecret@");
    process.env.NAVER_COMMERCE_PROXY_URL = proxy.url.replace("http://", "http://naverid:NaverProxySecret@");
    await expectProxyFail(["CoupangProxySecret", "coupangid"]);
    assert.equal(directFetchCalls, 0);
    assert.equal(rec.hits.length, 1);
    assert.equal(rec.hits[0].target, "api-gateway.coupang.com:443");
    assert.equal(rec.hits[0].auth, `Basic ${Buffer.from("coupangid:CoupangProxySecret").toString("base64")}`);

    // 2) 전용 변수가 없으면 NAVER_COMMERCE_PROXY_URL 로 폴백
    delete process.env.COUPANG_PROXY_URL;
    await expectProxyFail(["NaverProxySecret", "naverid"]);
    assert.equal(rec.hits.length, 2);
    assert.equal(rec.hits[1].auth, `Basic ${Buffer.from("naverid:NaverProxySecret").toString("base64")}`);

    // 3) 그다음 SMS_PROXY_URL → FIXIE_URL → QUOTAGUARDSTATIC_URL
    delete process.env.NAVER_COMMERCE_PROXY_URL;
    process.env.SMS_PROXY_URL = proxy.url.replace("http://", "http://smsid:SmsProxySecret@");
    await expectProxyFail(["SmsProxySecret", "smsid"]);
    assert.equal(rec.hits.length, 3);

    delete process.env.SMS_PROXY_URL;
    process.env.FIXIE_URL = proxy.url;
    await expectProxyFail([]);
    assert.equal(rec.hits.length, 4);

    process.env.QUOTAGUARDSTATIC_URL = proxy.url;
    delete process.env.FIXIE_URL;
    await expectProxyFail([]);
    assert.equal(rec.hits.length, 5);
    assert.ok(rec.hits.every((h) => h.target === "api-gateway.coupang.com:443"));
    assert.equal(directFetchCalls, 0);
  } finally {
    globalThis.fetch = orig;
    restoreEnv(snap);
    await proxy.close();
  }
});

test("proxyFetch: 쿠팡 프록시 연결 실패 오류에도 ID·비밀번호가 나오지 않는다(호스트만)", async () => {
  const dead = http.createServer();
  await new Promise<void>((r) => dead.listen(0, "127.0.0.1", r));
  const port = (dead.address() as net.AddressInfo).port;
  await new Promise<void>((r) => dead.close(() => r()));
  const proxyUrl = `http://coupanguser:CoupangProxySecret123@127.0.0.1:${port}`;
  await assert.rejects(proxyFetch("https://api-gateway.coupang.com/x", {}, proxyUrl, { what: "쿠팡 주문 조회(ACCEPT)" }), (err: Error) => {
    assert.match(err.message, new RegExp(`^쿠팡 주문 조회\\(ACCEPT\\) 고정 IP 프록시\\(http://127\\.0\\.0\\.1:${port}\\) 경유 실패: `));
    assert.ok(!err.message.includes("coupanguser"), err.message);
    assert.ok(!err.message.includes("CoupangProxySecret123"), err.message);
    return true;
  });
});
