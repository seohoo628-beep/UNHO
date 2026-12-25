// 금액 입력 칸용 천 단위 콤마 포맷(순수 함수).
// 화면에는 "1,500,000"처럼 보여 주고, 저장·계산에는 숫자(1500000)만 쓴다.

export interface WonInputOptions {
  /** 음수(-) 입력 허용. 기본은 숫자만 남긴다. */
  allowNegative?: boolean;
}

const MINUS = "-";

function isMinusChar(ch: string): boolean {
  return ch === "-" || ch === "\u2212" || ch === "\uFF0D";
}

function isSignificant(ch: string, allowNegative: boolean): boolean {
  return /\d/.test(ch) || (allowNegative && isMinusChar(ch));
}

/** 숫자 문자열에 천 단위 콤마를 넣는다. 앞자리 0은 숫자 하나만 남기고 지운다. */
function groupDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * 입력 중인 문자열(타이핑·붙여넣기)을 표시용 금액 형식으로 바꾼다.
 * "1500000" → "1,500,000", "1,500,000원" → "1,500,000", " 1 500 000 " → "1,500,000"
 * allowNegative 이면 맨 앞의 "-"를 유지한다("-"만 입력 중이면 "-").
 */
export function formatWonInput(raw: string | number | null | undefined, opts: WonInputOptions = {}): string {
  const allowNegative = !!opts.allowNegative;
  const s = raw == null ? "" : String(raw);
  const trimmed = s.replace(/^\s+/, "");
  const rawNegative = allowNegative && isMinusChar(trimmed.charAt(0));
  const digits = s.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  if (!digits) return rawNegative ? MINUS : "";
  const negative = rawNegative && digits !== "0";
  const grouped = groupDigits(digits);
  return negative ? `${MINUS}${grouped}` : grouped;
}

/**
 * 표시 문자열을 계산에 쓰는 숫자로 바꾼다. "1,500,000원" → 1500000, 빈 칸 → 0.
 * allowNegative 이고 맨 앞에 "-"가 있으면 음수로 돌려준다.
 */
export function parseWonInput(text: string | number | null | undefined, opts: WonInputOptions = {}): number {
  if (typeof text === "number") return Number.isFinite(text) ? Math.round(text) : 0;
  const allowNegative = !!opts.allowNegative;
  const s = text == null ? "" : String(text);
  const negative = allowNegative && isMinusChar(s.replace(/^\s+/, "").charAt(0));
  const digits = s.replace(/\D/g, "");
  if (!digits) return 0;
  const n = Number(digits);
  if (!Number.isFinite(n) || n === 0) return 0;
  return negative ? -n : n;
}

/** 커서 앞에 있는 숫자(와 허용 시 부호) 개수를 센다. */
export function wonDigitCountBefore(text: string, caret: number, opts: WonInputOptions = {}): number {
  const allowNegative = !!opts.allowNegative;
  const before = text.slice(0, Math.max(0, caret));
  let n = 0;
  for (const ch of before) if (isSignificant(ch, allowNegative)) n++;
  return n;
}

/** 같은 개수의 숫자(와 허용 시 부호) 뒤에 커서를 둘 위치. */
export function wonCaretPosition(formatted: string, significantCount: number, opts: WonInputOptions = {}): number {
  const allowNegative = !!opts.allowNegative;
  if (significantCount <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (isSignificant(formatted[i], allowNegative)) {
      seen++;
      if (seen >= significantCount) return i + 1;
    }
  }
  return formatted.length;
}

/**
 * 포맷 전 문자열과 커서 위치를 주면, 포맷 후 커서 위치를 돌려준다.
 * 백스페이스·중간 수정 때 콤마가 끼어들어도 커서가 같은 숫자 옆에 머문다.
 */
export function wonCaretAfterFormat(
  prevText: string,
  caret: number,
  formatted: string,
  opts: WonInputOptions = {},
): number {
  return wonCaretPosition(formatted, wonDigitCountBefore(prevText, caret, opts), opts);
}
