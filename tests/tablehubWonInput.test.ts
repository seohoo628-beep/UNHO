import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatWonInput,
  parseWonInput,
  wonCaretAfterFormat,
  wonCaretPosition,
  wonDigitCountBefore,
} from "../src/tablehub/lib/wonInput";

test("formatWonInput: 천 단위 콤마를 실시간으로 붙인다", () => {
  assert.equal(formatWonInput("1"), "1");
  assert.equal(formatWonInput("12"), "12");
  assert.equal(formatWonInput("123"), "123");
  assert.equal(formatWonInput("1234"), "1,234");
  assert.equal(formatWonInput("1500000"), "1,500,000");
  assert.equal(formatWonInput("1234567890"), "1,234,567,890");
  assert.equal(formatWonInput("0"), "0");
  assert.equal(formatWonInput("0001234"), "1,234");
  assert.equal(formatWonInput(""), "");
});

test("formatWonInput: 붙여넣기·원 표시·공백·기호를 걷어 낸다", () => {
  assert.equal(formatWonInput("1,500,000"), "1,500,000");
  assert.equal(formatWonInput("1,500,000원"), "1,500,000");
  assert.equal(formatWonInput(" 1 500 000 "), "1,500,000");
  assert.equal(formatWonInput("₩15000"), "15,000");
  assert.equal(formatWonInput("15,000원 (부가세 포함)"), "15,000");
  assert.equal(formatWonInput("abc"), "");
  assert.equal(formatWonInput("1a5b0"), "150");
  assert.equal(formatWonInput(null), "");
  assert.equal(formatWonInput(undefined), "");
});

test("formatWonInput: 음수 금지 기본값은 부호를 지우고, 허용하면 -를 유지한다", () => {
  assert.equal(formatWonInput("-1500000"), "1,500,000");
  assert.equal(formatWonInput("-1500000", { allowNegative: true }), "-1,500,000");
  assert.equal(formatWonInput("-", { allowNegative: true }), "-");
  assert.equal(formatWonInput("-", { allowNegative: false }), "");
  assert.equal(formatWonInput("−1500", { allowNegative: true }), "-1,500");
  assert.equal(formatWonInput("-0", { allowNegative: true }), "0");
  assert.equal(formatWonInput("1-500", { allowNegative: true }), "1,500");
});

test("parseWonInput: 표시 문자열을 계산용 숫자로 바꾼다", () => {
  assert.equal(parseWonInput("1,500,000"), 1500000);
  assert.equal(parseWonInput("1,500,000원"), 1500000);
  assert.equal(parseWonInput(" 15 000 "), 15000);
  assert.equal(parseWonInput("0"), 0);
  assert.equal(parseWonInput(""), 0);
  assert.equal(parseWonInput(null), 0);
  assert.equal(parseWonInput(undefined), 0);
  assert.equal(parseWonInput("금액 없음"), 0);
  assert.equal(parseWonInput(1500000), 1500000);
});

test("parseWonInput: 음수는 허용할 때만 부호를 살린다", () => {
  assert.equal(parseWonInput("-1,500,000", { allowNegative: true }), -1500000);
  assert.equal(parseWonInput("-1,500,000"), 1500000);
  assert.equal(parseWonInput("-", { allowNegative: true }), 0);
});

test("커서: 끝에 이어 치면 맨 끝, 중간 수정은 같은 숫자 뒤에 머문다", () => {
  // 끝에 "1500000" 을 친 직후
  assert.equal(wonCaretAfterFormat("1500000", 7, "1,500,000"), 9);
  // "1,234,567" 중간의 2 뒤에 9를 넣어 "1,2934,567" 이 된 직후
  assert.equal(wonCaretAfterFormat("1,2934,567", 4, "12,934,567"), 4);
  // 맨 앞에 5를 넣어 "51,234" 가 된 직후
  assert.equal(wonCaretAfterFormat("51,234", 1, "51,234"), 1);
  // "1,000" 에서 마지막 0을 지워 "1,00" 이 된 직후 → "100", 끝
  assert.equal(wonCaretAfterFormat("1,00", 4, "100"), 3);
  // 콤마 앞에서 백스페이스("1,|234" → "1234") → "1,234" 에서 1 뒤
  assert.equal(wonCaretAfterFormat("1234", 1, "1,234"), 1);
  // 전부 지움
  assert.equal(wonCaretAfterFormat("", 0, ""), 0);
});

test("커서: 숫자 개수 세기와 위치 계산", () => {
  assert.equal(wonDigitCountBefore("1,234,567", 4), 3);
  assert.equal(wonDigitCountBefore("1,234,567", 0), 0);
  assert.equal(wonCaretPosition("1,500,000", 4), 5);
  assert.equal(wonCaretPosition("1,500,000", 1), 1);
  assert.equal(wonCaretPosition("1,500,000", 99), 9);
  assert.equal(wonCaretPosition("", 3), 0);
  // 허용 시 - 도 한 글자로 센다
  assert.equal(wonDigitCountBefore("-1,500", 6, { allowNegative: true }), 5);
  assert.equal(wonCaretAfterFormat("-1500", 5, "-1,500", { allowNegative: true }), 6);
});
