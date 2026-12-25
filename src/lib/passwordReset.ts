// 로그인 화면의 「비밀번호 찾기」·「비밀번호 재설정」에서 공용으로 쓰는 규칙과 안내 문구.
// 화면(클라이언트 컴포넌트)과 테스트가 같은 규칙을 보도록 여기에 모아 둔다.

export const MIN_NEW_PASSWORD_LENGTH = 8;

/** 비밀번호 재설정 메일이 돌아올 주소. 현재 origin 기준으로만 만든다(외부 주소 주입 금지). */
export function passwordResetRedirectTo(origin: string): string {
  const base = origin.replace(/\/+$/, "");
  return `${base}/login/reset`;
}

/** 새 비밀번호·확인 입력 검사. 문제가 없으면 null, 있으면 화면에 보여 줄 안내 문구. */
export function validateNewPassword(password: string, confirm: string): string | null {
  if (!password) return "새 비밀번호를 입력해 주세요.";
  if (password.length < MIN_NEW_PASSWORD_LENGTH) {
    return `비밀번호는 ${MIN_NEW_PASSWORD_LENGTH}자 이상이어야 합니다.`;
  }
  if (password !== confirm) return "새 비밀번호와 확인 입력이 일치하지 않습니다.";
  return null;
}

type AuthLikeError = { status?: number; code?: string; message?: string } | null | undefined;

function errorMeta(err: AuthLikeError) {
  const status = err?.status ?? 0;
  const code = String(err?.code ?? "").toLowerCase();
  const message = String(err?.message ?? "").toLowerCase();
  return { status, text: `${code} ${message}` };
}

export const RESET_LINK_SENT_MESSAGE =
  "입력하신 이메일이 등록되어 있다면 비밀번호 재설정 링크를 보내 드렸습니다. 메일함(스팸함 포함)을 확인해 주세요.";
export const PASSWORD_CHANGED_MESSAGE = "비밀번호가 변경되었습니다.";
export const RESET_LINK_INVALID_MESSAGE =
  "재설정 링크가 만료되었거나 이미 사용되었습니다. 로그인 화면에서 비밀번호 재설정을 다시 요청해 주세요.";

export type ResetRequestOutcome = { kind: "sent" } | { kind: "error"; message: string };

/**
 * resetPasswordForEmail 오류 분류.
 * 계정 존재 여부를 드러내지 않도록, 미등록 이메일에 대한 오류도 성공과 같은 안내(kind: "sent")로 처리한다.
 */
export function classifyResetRequestError(err: AuthLikeError): ResetRequestOutcome {
  const { status, text } = errorMeta(err);
  if (/user not found|user_not_found/.test(text)) return { kind: "sent" };
  if (status === 429 || /rate limit|too many|over_email_send_rate_limit|over_request_rate_limit/.test(text)) {
    return { kind: "error", message: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요." };
  }
  if (/unable to validate email|invalid.*email|email.*invalid/.test(text)) {
    return { kind: "error", message: "이메일 주소를 확인해 주세요." };
  }
  return {
    kind: "error",
    message: "재설정 메일을 보내지 못했습니다. 네트워크 연결을 확인하고 잠시 후 다시 시도해 주세요.",
  };
}

export type PasswordUpdateOutcome =
  | { kind: "ok" }
  | { kind: "error"; message: string; expired?: boolean };

/** updateUser({ password }) 오류 분류. */
export function classifyPasswordUpdateError(err: AuthLikeError): PasswordUpdateOutcome {
  const { status, text } = errorMeta(err);
  if (
    status === 401 ||
    /auth session missing|session_not_found|session.*(expired|not found)|refresh token|jwt expired|invalid claim/.test(text)
  ) {
    return {
      kind: "error",
      expired: true,
      message: "재설정 세션이 만료되었습니다. 로그인 화면에서 비밀번호 재설정을 다시 요청해 주세요.",
    };
  }
  if (/same.*password|different from the old|should be different/.test(text)) {
    return { kind: "error", message: "기존 비밀번호와 다른 새 비밀번호를 입력해 주세요." };
  }
  if (status === 422 || /weak.?password|password.*(short|weak)|at least \d+|password_length/.test(text)) {
    return { kind: "error", message: "비밀번호가 너무 약합니다. 8자 이상의 다른 비밀번호를 입력해 주세요." };
  }
  if (status === 429 || /rate limit|too many/.test(text)) {
    return { kind: "error", message: "요청이 너무 많습니다. 잠시 후 다시 시도해 주세요." };
  }
  return {
    kind: "error",
    message: "비밀번호를 변경하지 못했습니다. 네트워크 연결을 확인하고 잠시 후 다시 시도해 주세요.",
  };
}
