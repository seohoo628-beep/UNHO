/**
 * 카페24 OAuth 의 state 검증 도우미.
 * state 는 /api/cafe24/start 가 HttpOnly 쿠키(10분)로 심고 callback 이 그 쿠키를 읽어 확인한다.
 * (예전에는 app_settings 에만 저장해 callback 이 되읽었는데, 라우트 핸들러 사이에서 저장→조회가
 *  어긋나는 경우가 있어 쿠키를 1순위로 두고 DB 기록은 10분 안의 보조 확인용으로만 쓴다.)
 */
export const CAFE24_STATE_COOKIE = "cafe24_oauth_state";
export const CAFE24_STATE_MAX_AGE_S = 10 * 60;

/** Cookie 헤더에서 이름 하나의 값을 읽는다(없으면 ""). 이름은 정확히 같아야 한다. */
export function readCookie(header: string | null | undefined, name: string): string {
  for (const part of String(header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() !== name) continue;
    const raw = part.slice(i + 1).trim().replace(/^"|"$/g, "");
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return "";
}

export type StateCheck = { ok: boolean; via: "cookie" | "db" | "none"; reason: string };

/**
 * 승인 결과의 state 가 방금 시작한 값과 같은지 본다.
 * 쿠키가 있으면 쿠키를 먼저 보고, 없거나 다르면 10분 안의 DB 기록으로 대체 확인한다.
 * 실패 사유는 화면 메시지에 그대로 넣을 수 있게 짧은 한국어로 돌려준다(값 자체는 담지 않는다).
 */
export function verifyCafe24State(input: { queryState: string; cookieState: string; dbState: string; dbAt: number; now: number }): StateCheck {
  const { queryState, cookieState, dbState, dbAt, now } = input;
  if (!queryState) return { ok: false, via: "none", reason: "state 없음" };
  if (cookieState && cookieState === queryState) return { ok: true, via: "cookie", reason: "쿠키 일치" };
  if (dbState && dbState === queryState) {
    if (Number.isFinite(dbAt) && now - dbAt <= CAFE24_STATE_MAX_AGE_S * 1000 && now - dbAt >= 0) {
      return { ok: true, via: "db", reason: "DB 일치" };
    }
    return { ok: false, via: "none", reason: "DB 기록 만료" };
  }
  if (cookieState) return { ok: false, via: "none", reason: "state 불일치(쿠키)" };
  return { ok: false, via: "none", reason: dbState ? "state 불일치(DB)" : "저장된 state 없음" };
}
