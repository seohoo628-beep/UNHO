// 사업자등록증 OCR 입력 가드와 사용자용 오류 안내(순수 함수).
// 서버 액션 thReadBizCert 가 이 함수들로 data URL 을 검사하고, 실패 원인과 상관없이
// "아래에서 직접 입력" 수동 입력 폴백을 안내한다. 실제 외부 호출이나 키는 다루지 않는다.
export type BizCertMediaType = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";

// data URL 의 base64 부분 길이 상한(문자 수). PDF 는 3MB 파일 ≈ 4MB base64 라 6,000,000 을 넘긴다.
export const BIZCERT_MAX_IMAGE_BASE64 = 4_000_000;
export const BIZCERT_MAX_PDF_BASE64 = 6_000_000;

export const BIZCERT_MANUAL_HINT = "아래에서 직접 입력해 주세요.";
export const BIZCERT_BAD_FILE = "JPG·PNG·WEBP 사진이나 PDF만 읽을 수 있습니다.";
export const BIZCERT_PDF_TOO_BIG = "PDF가 너무 큽니다. 3MB 이하로 올려 주세요.";
export const BIZCERT_IMAGE_TOO_BIG = "사진이 너무 큽니다. 더 작은 사진으로 올려 주세요.";
export const BIZCERT_AI_KEY_MISSING = `AI 키가 없어 자동으로 읽지 못했습니다. ${BIZCERT_MANUAL_HINT}`;
export const BIZCERT_EMPTY_RESULT = `사업자등록증에서 상호명과 사업자등록번호를 찾지 못했습니다. 더 밝고 선명한 사진으로 다시 올리거나 ${BIZCERT_MANUAL_HINT}`;
export const BIZCERT_AI_KEY_MISSING_NOTICE = "AI 키가 없어 자동으로 읽지 못했습니다. 아래에서 직접 입력해 주세요.";

export interface ParsedBizCertFile {
  mediaType: BizCertMediaType;
  base64: string;
  isPdf: boolean;
}
export type BizCertFileCheck = { ok: true; file: ParsedBizCertFile } | { ok: false; error: string };

/** data URL 을 검사해 mediaType 과 base64 를 꺼낸다. 형식·크기가 맞지 않으면 사용자 안내 문장을 돌려준다. */
export function parseBizCertDataUrl(dataUrl: unknown): BizCertFileCheck {
  const s = typeof dataUrl === "string" ? dataUrl : "";
  const m = /^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(s);
  if (!m) return { ok: false, error: BIZCERT_BAD_FILE };
  const mediaType = m[1] as BizCertMediaType;
  const base64 = m[2];
  if (base64.length < 16) return { ok: false, error: BIZCERT_BAD_FILE };
  const isPdf = mediaType === "application/pdf";
  if (isPdf && base64.length > BIZCERT_MAX_PDF_BASE64) return { ok: false, error: BIZCERT_PDF_TOO_BIG };
  if (!isPdf && base64.length > BIZCERT_MAX_IMAGE_BASE64) return { ok: false, error: BIZCERT_IMAGE_TOO_BIG };
  return { ok: true, file: { mediaType, base64, isPdf } };
}

/** AI 키가 없다는 오류 문장인지. (getAnthropic 의 한국어 문장·SDK 영문 오류 모두) */
export function isAiKeyMissingMessage(msg: string): boolean {
  return /API 키가 설정되지|ANTHROPIC API 키|api[ _-]?key.*(없|missing)/i.test(String(msg ?? ""));
}

/**
 * 사업자등록증 OCR 실패를 사용자 문장으로 바꾼다.
 * 어떤 실패든 수동 입력 폴백 안내("아래에서 직접 입력해 주세요")를 포함한다.
 */
export function bizCertOcrErrorMessage(e: unknown): string {
  const raw = (e as { message?: string })?.message ? String((e as { message?: string }).message) : String(e ?? "");
  const msg = raw.replace(/\s+/g, " ").trim();
  if (isAiKeyMissingMessage(msg)) return BIZCERT_AI_KEY_MISSING;
  if (/credit balance is too low/i.test(msg)) return `Anthropic AI 크레딧이 소진되어 자동으로 읽지 못했습니다. ${BIZCERT_MANUAL_HINT}`;
  if (/invalid x-api-key|authentication_error/i.test(msg)) return `AI API 키가 유효하지 않아 자동으로 읽지 못했습니다. ${BIZCERT_MANUAL_HINT}`;
  if (/rate.?limit|429|overloaded/i.test(msg)) return `AI 사용량이 잠시 몰렸습니다. 잠시 후 다시 시도하거나 ${BIZCERT_MANUAL_HINT}`;
  if (/AI 응답을 읽지 못했습니다|Unexpected token|JSON/i.test(msg)) return `사업자등록증 글자를 읽지 못했습니다. 더 선명한 사진으로 다시 올리거나 ${BIZCERT_MANUAL_HINT}`;
  if (/찾지 못했습니다/.test(msg)) return msg.includes("직접 입력") ? msg : `${msg} ${BIZCERT_MANUAL_HINT}`;
  const short = msg.slice(0, 120);
  return `자동으로 읽지 못했습니다${short ? `: ${short}` : ""}. ${BIZCERT_MANUAL_HINT}`;
}
