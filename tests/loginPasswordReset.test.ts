import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MIN_NEW_PASSWORD_LENGTH,
  PASSWORD_CHANGED_MESSAGE,
  RESET_LINK_SENT_MESSAGE,
  classifyPasswordUpdateError,
  classifyResetRequestError,
  passwordResetRedirectTo,
  validateNewPassword,
} from "../src/lib/passwordReset";

test("비밀번호 찾기: 재설정 링크 주소는 현재 origin 기준 /login/reset 으로만 만든다", () => {
  assert.equal(passwordResetRedirectTo("https://unho.vercel.app"), "https://unho.vercel.app/login/reset");
  assert.equal(passwordResetRedirectTo("http://localhost:3000/"), "http://localhost:3000/login/reset");
  assert.equal(passwordResetRedirectTo("https://preview-abc.vercel.app"), "https://preview-abc.vercel.app/login/reset");
});

test("비밀번호 찾기: 성공 안내는 계정 존재 여부를 드러내지 않는 문구다", () => {
  assert.equal(
    RESET_LINK_SENT_MESSAGE,
    "입력하신 이메일이 등록되어 있다면 비밀번호 재설정 링크를 보내 드렸습니다. 메일함(스팸함 포함)을 확인해 주세요."
  );
  // 미등록 이메일 오류도 같은 성공 안내로 처리해 계정 유무를 노출하지 않는다.
  assert.equal(classifyResetRequestError({ status: 400, message: "User not found" }).kind, "sent");
  assert.equal(classifyResetRequestError({ status: 422, code: "user_not_found", message: "User not found" }).kind, "sent");
});

test("비밀번호 찾기: 레이트리밋·잘못된 이메일·네트워크 오류를 한글로 구분 안내한다", () => {
  const rate = classifyResetRequestError({ status: 429, message: "Email rate limit exceeded" });
  assert.equal(rate.kind, "error");
  assert.match(rate.kind === "error" ? rate.message : "", /요청이 너무 많습니다/);

  const bad = classifyResetRequestError({ status: 400, message: "Unable to validate email address: invalid format" });
  assert.equal(bad.kind, "error");
  assert.match(bad.kind === "error" ? bad.message : "", /이메일 주소를 확인/);

  const net = classifyResetRequestError({ status: 0, message: "Failed to fetch" });
  assert.equal(net.kind, "error");
  assert.match(net.kind === "error" ? net.message : "", /네트워크 연결/);
});

test("새 비밀번호: 최소 8자와 확인 입력 일치를 검사한다", () => {
  assert.equal(MIN_NEW_PASSWORD_LENGTH, 8);
  assert.match(validateNewPassword("", "") ?? "", /입력해 주세요/);
  assert.match(validateNewPassword("1234567", "1234567") ?? "", /8자 이상/);
  assert.match(validateNewPassword("abcdefgh", "abcdefgx") ?? "", /일치하지 않습니다/);
  assert.equal(validateNewPassword("abcdefgh", "abcdefgh"), null);
});

test("새 비밀번호: 만료된 세션·약한 비밀번호·기존과 같은 비밀번호·레이트리밋을 구분한다", () => {
  const expired = classifyPasswordUpdateError({ status: 401, message: "Invalid Refresh Token: Refresh Token Not Found" });
  assert.equal(expired.kind, "error");
  assert.equal(expired.kind === "error" && expired.expired, true);

  const missing = classifyPasswordUpdateError({ status: 400, code: "session_not_found", message: "Auth session missing!" });
  assert.equal(missing.kind === "error" && missing.expired, true);

  const same = classifyPasswordUpdateError({ status: 422, message: "New password should be different from the old password." });
  assert.equal(same.kind, "error");
  assert.match(same.kind === "error" ? same.message : "", /기존 비밀번호와 다른/);

  const weak = classifyPasswordUpdateError({ status: 422, code: "weak_password", message: "Password should be at least 6 characters." });
  assert.equal(weak.kind, "error");
  assert.match(weak.kind === "error" ? weak.message : "", /너무 약합니다/);

  const rate = classifyPasswordUpdateError({ status: 429, message: "Request rate limit reached" });
  assert.match(rate.kind === "error" ? rate.message : "", /요청이 너무 많습니다/);

  const net = classifyPasswordUpdateError({ status: 0, message: "Failed to fetch" });
  assert.match(net.kind === "error" ? net.message : "", /네트워크 연결/);

  assert.equal(PASSWORD_CHANGED_MESSAGE, "비밀번호가 변경되었습니다.");
});
