// 사업자등록증 OCR 파이프라인 점검·보강(2026-12-26 베타 마감):
// 실제 키·사업자등록증을 외부로 보내지 않고, 입력 가드·오류 안내·수동 입력 폴백·국세청 미연동 표시만 시험한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BIZCERT_AI_KEY_MISSING, BIZCERT_BAD_FILE, BIZCERT_EMPTY_RESULT, BIZCERT_IMAGE_TOO_BIG, BIZCERT_MANUAL_HINT, BIZCERT_MAX_IMAGE_BASE64,
  BIZCERT_MAX_PDF_BASE64, BIZCERT_PDF_TOO_BIG, bizCertOcrErrorMessage, isAiKeyMissingMessage, parseBizCertDataUrl,
} from "../src/tablehub/lib/bizcertOcr";
import { bizVerifyBadge, normalizeBizCert, ntsVerifyConfigured, verifyBizStatus } from "../src/tablehub/lib/bizcert";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const dataUrl = (mime: string, len: number) => `data:${mime};base64,${"A".repeat(len)}`;

test("OCR 입력 가드: JPG·PNG·WEBP·PDF data URL 만, Image/PDF 크기 상한", () => {
  for (const mime of ["image/jpeg", "image/png", "image/webp"]) {
    const r = parseBizCertDataUrl(dataUrl(mime, 64));
    assert.equal(r.ok, true);
    if (r.ok) { assert.equal(r.file.isPdf, false); assert.equal(r.file.mediaType, mime); assert.equal(r.file.base64.length, 64); }
  }
  const pdf = parseBizCertDataUrl(dataUrl("application/pdf", 64));
  assert.equal(pdf.ok, true);
  if (pdf.ok) assert.equal(pdf.file.isPdf, true);

  // 형식 거절
  for (const bad of [dataUrl("image/gif", 64), dataUrl("text/html", 64), "https://example.com/a.jpg", "data:image/jpeg;base64,", "data:image/jpeg;base64,AAAA", "", null, undefined, 42]) {
    const r = parseBizCertDataUrl(bad as unknown);
    assert.equal(r.ok, false, String(bad));
    if (!r.ok) assert.equal(r.error, BIZCERT_BAD_FILE);
  }
  // base64 가 아닌 문자(줄바꿈·공백 포함)는 거절
  assert.equal(parseBizCertDataUrl("data:image/png;base64," + "A".repeat(30) + "\n" + "A".repeat(30)).ok, false);

  // 크기 상한: 이미지 4,000,000자 / PDF 6,000,000자
  const imgOk = parseBizCertDataUrl(dataUrl("image/jpeg", BIZCERT_MAX_IMAGE_BASE64));
  assert.equal(imgOk.ok, true);
  const imgBig = parseBizCertDataUrl(dataUrl("image/jpeg", BIZCERT_MAX_IMAGE_BASE64 + 1));
  assert.equal(imgBig.ok, false);
  if (!imgBig.ok) assert.equal(imgBig.error, BIZCERT_IMAGE_TOO_BIG);
  const pdfOk = parseBizCertDataUrl(dataUrl("application/pdf", BIZCERT_MAX_PDF_BASE64));
  assert.equal(pdfOk.ok, true);
  const pdfBig = parseBizCertDataUrl(dataUrl("application/pdf", BIZCERT_MAX_PDF_BASE64 + 1));
  assert.equal(pdfBig.ok, false);
  if (!pdfBig.ok) assert.equal(pdfBig.error, BIZCERT_PDF_TOO_BIG);
});

test("OCR 오류 안내: 키 누락·인증·크레딧·과부하·응답 파싱·빈 결과 모두 수동 입력 폴백을 안내한다", () => {
  assert.equal(isAiKeyMissingMessage("ANTHROPIC API 키가 설정되지 않았습니다. 설정 화면에서 키를 입력하거나 환경변수를 등록하세요."), true);
  assert.equal(isAiKeyMissingMessage("401 api key missing"), true);
  assert.equal(isAiKeyMissingMessage("credit balance is too low"), false);

  const keyMissing = bizCertOcrErrorMessage(new Error("ANTHROPIC API 키가 설정되지 않았습니다. 설정 화면에서 키를 입력하거나 환경변수를 등록하세요."));
  assert.equal(keyMissing, BIZCERT_AI_KEY_MISSING);
  assert.ok(keyMissing.includes(BIZCERT_MANUAL_HINT));

  const cases: [unknown, string][] = [
    [new Error("invalid x-api-key"), "유효하지 않아"],
    [new Error("Your credit balance is too low to access the Anthropic API"), "크레딧"],
    [new Error("429 rate limit exceeded"), "몰렸습니다"],
    [new Error("AI 응답을 읽지 못했습니다. 다시 시도해 주세요."), "글자를 읽지 못했습니다"],
    [new Error(BIZCERT_EMPTY_RESULT), "찾지 못했습니다"],
    [new Error("알 수 없는 서버 오류 boom"), "자동으로 읽지 못했습니다"],
  ];
  for (const [err, expect] of cases) {
    const msg = bizCertOcrErrorMessage(err);
    assert.ok(msg.includes(expect), `${expect} ← ${msg}`);
    assert.ok(msg.includes(BIZCERT_MANUAL_HINT), `수동 입력 폴백 문구가 빠지면 안 됩니다: ${msg}`);
  }
  // 문자열 오류·빈 오류도 안내 문장으로 바뀐다
  assert.ok(bizCertOcrErrorMessage("boom").includes(BIZCERT_MANUAL_HINT));
  assert.ok(bizCertOcrErrorMessage(null).includes(BIZCERT_MANUAL_HINT));
  // 빈 결과: 상호명·사업자등록번호가 모두 없으면 성공으로 내보내지 않는다(호출부가 BIZCERT_EMPTY_RESULT 로 실패 처리)
  const empty = normalizeBizCert({});
  assert.equal(!empty.name && !empty.bizNo, true);
  assert.ok(BIZCERT_EMPTY_RESULT.includes(BIZCERT_MANUAL_HINT));
});

test("국세청 진위 확인: 키 미설정이면 미연동 · 수동 확인으로 표시하고, 확인된 척하지 않는다", async () => {
  assert.equal(ntsVerifyConfigured({}), false);
  assert.equal(ntsVerifyConfigured({ NTS_BUSINESS_VERIFY_KEY: "   " }), false);
  assert.equal(ntsVerifyConfigured({ NTS_BUSINESS_VERIFY_KEY: "key-123" }), true);

  const unconfigured = await verifyBizStatus("715-87-03094"); // 기본 configured=false
  assert.equal(unconfigured.status, "unconfigured");
  assert.equal(unconfigured.supported, false);
  assert.ok(unconfigured.message.includes("미연동"));
  assert.ok(unconfigured.message.includes("수동 확인"));
  assert.equal(bizVerifyBadge(unconfigured), "미연동 · 수동 확인");

  const configured = await verifyBizStatus("715-87-03094", { configured: true });
  assert.equal(configured.status, "error"); // 키가 있어도 자동 조회는 아직 켜지 않음 — 확인됨으로 속이지 않는다
  assert.equal(configured.supported, false);
  assert.ok(configured.message.includes("수동 확인"));
  assert.equal(bizVerifyBadge(configured), "미연동 · 수동 확인");

  const invalid = await verifyBizStatus("123");
  assert.equal(invalid.status, "invalid");
  assert.equal(bizVerifyBadge(invalid), "확인 필요");

  assert.equal(bizVerifyBadge(null), "확인 전");
  assert.equal(bizVerifyBadge({ status: "valid", supported: true, message: "" }), "확인됨");
  assert.equal(bizVerifyBadge({ status: "valid", supported: false, message: "" }), "미연동 · 수동 확인");
});

test("소스: thReadBizCert 가 입력 가드·오류 안내·수동 폴백을 쓰고, 대표 이상만 호출한다", () => {
  const actions = src("../src/tablehub/server/actions.ts");
  const start = actions.indexOf("export async function thReadBizCert(");
  assert.ok(start > 0);
  const block = actions.slice(start, actions.indexOf("\nexport ", start + 1));
  assert.ok(block.includes('requireLive("settings")'));
  assert.ok(block.includes("parseBizCertDataUrl(dataUrl)"));
  assert.ok(block.includes("bizCertOcrErrorMessage(e)"));
  assert.ok(block.includes("BIZCERT_EMPTY_RESULT"));
  assert.equal(block.includes("dataUrl.match("), false); // 인라인 정규식 대신 공용 가드
  // 외부 전송은 Anthropic Vision 경로 한 곳(askJson→getAnthropic)뿐. OpenAI 키는 이 경로에 없다.
  assert.equal(block.includes("OPENAI_API_KEY"), false);
  assert.ok(block.includes("askJson<unknown>"));
  // 화면: AI 키 없음 안내 + 수동 입력 폴백 + 국세청 미연동 배지
  const bc = src("../src/tablehub/components/BizCertOnboarding.tsx");
  for (const k of ["bizVerifyBadge(bizStatus)", "AI 키가 설정되지 않아 자동 인식을 쓸 수 없습니다", "직접 입력해 주세요", "thReadBizCert", "verifyBizStatus"]) assert.ok(bc.includes(k), k);
  // 국세청 배지 문구는 bizcert.ts 한 곳에서 만든다
  const bizcert = src("../src/tablehub/lib/bizcert.ts");
  assert.ok(bizcert.includes("NTS_VERIFY_KEY_ENV"));
  assert.ok(bizcert.includes("미연동 · 수동 확인"));
  // 다른 OCR(영수증·매출영수증·사진입력)에도 이미지 크기 상한이 있다
  assert.ok((actions.match(/사진이 너무 큽니다\. 더 작은 사진으로 올려 주세요\./g) ?? []).length >= 3);
});
