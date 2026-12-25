"use client";

import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  MIN_NEW_PASSWORD_LENGTH,
  PASSWORD_CHANGED_MESSAGE,
  RESET_LINK_INVALID_MESSAGE,
  classifyPasswordUpdateError,
  validateNewPassword,
} from "@/lib/passwordReset";

type Phase = "checking" | "ready" | "invalid" | "success";

// 이메일의 비밀번호 재설정 링크로 들어오는 화면.
// Supabase 복구 세션(PASSWORD_RECOVERY 이벤트 / PKCE code 교환 / hash 토큰 / token_hash)을 확인한 뒤
// 새 비밀번호를 받아 updateUser({ password })로 변경한다.
export default function ResetPasswordPage() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [invalidMessage, setInvalidMessage] = useState(RESET_LINK_INVALID_MESSAGE);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    let cancelled = false;

    // 늦게 도착하는 PASSWORD_RECOVERY 이벤트가 "invalid" 판정을 덮어쓸 수 있게 하되,
    // 이미 폼을 띄웠거나 성공한 상태를 되돌리지는 않는다.
    const settle = (next: Phase) => {
      if (cancelled) return;
      setPhase((prev) => {
        if (prev === "success") return prev;
        if (next === "invalid" && prev === "ready") return prev;
        return next;
      });
    };

    const url = new URL(window.location.href);
    const redirectError = url.searchParams.get("error") || url.searchParams.get("error_code");
    if (redirectError) {
      window.history.replaceState(null, "", url.pathname);
      setPhase("invalid");
      return;
    }

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" && session) settle("ready");
    });

    (async () => {
      try {
        // 1) hash 토큰(#access_token=...&refresh_token=...&type=recovery) — implicit 형식 링크 호환
        const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
        const accessToken = hash.get("access_token");
        const refreshToken = hash.get("refresh_token");
        if (accessToken && refreshToken) {
          const { error: setErr } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          window.history.replaceState(null, "", url.pathname + url.search);
          if (!setErr) {
            settle("ready");
            return;
          }
        }

        // 2) token_hash 형식(?token_hash=...&type=recovery) — 다른 브라우저에서 연 링크도 검증 가능
        const tokenHash = url.searchParams.get("token_hash");
        const type = url.searchParams.get("type");
        if (tokenHash && type === "recovery") {
          const { error: otpErr } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
          window.history.replaceState(null, "", url.pathname);
          settle(otpErr ? "invalid" : "ready");
          return;
        }

        // 3) PKCE code(?code=...) — createBrowserClient 초기화 시 자동 교환. getSession 이 초기화 완료를 기다린다.
        const { data: sessionData } = await supabase.auth.getSession();
        settle(sessionData.session ? "ready" : "invalid");
      } catch {
        settle("invalid");
      }
    })();

    return () => {
      cancelled = true;
      authListener.subscription.unsubscribe();
    };
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const validation = validateNewPassword(password, confirm);
    if (validation) {
      setError(validation);
      return;
    }

    setLoading(true);
    const supabase = createSupabaseBrowserClient();
    const { error: updateErr } = await supabase.auth.updateUser({ password });
    setLoading(false);

    if (updateErr) {
      const outcome = classifyPasswordUpdateError(updateErr);
      if (outcome.kind === "error") {
        if (outcome.expired) {
          setInvalidMessage(outcome.message);
          setPhase("invalid");
          return;
        }
        setError(outcome.message);
        return;
      }
    }

    setPassword("");
    setConfirm("");
    setPhase("success");
    // 재설정 세션을 남기지 않고, 새 비밀번호로 로그인 화면에서 다시 로그인하게 한다(실패해도 성공 안내는 유지).
    try {
      await supabase.auth.signOut();
    } catch {
      /* 무시 */
    }
  }

  return (
    <div className="login-wrap">
      {/* 3D 배경 씬 — 원근 그리드 바닥 + 깊이가 다른 부유 광원 (장식용) */}
      <div className="login-floor" aria-hidden />
      <div className="login-orb a" aria-hidden />
      <div className="login-orb b" aria-hidden />
      <div className="login-orb c" aria-hidden />
      <div className="login-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/unho-logo.svg" alt="(주)운호컴퍼니 UNHO COMPANY" style={{ display: "block", width: "100%", maxWidth: 360, margin: "0 auto 18px", mixBlendMode: "multiply" }} />

        <h1 style={{ fontSize: 20 }}>비밀번호 재설정</h1>

        {phase === "checking" && (
          <p className="muted" role="status" style={{ marginTop: 6, marginBottom: 0 }}>
            재설정 링크를 확인하고 있습니다...
          </p>
        )}

        {phase === "invalid" && (
          <>
            <p className="muted" role="alert" style={{ marginTop: 6, marginBottom: 20, lineHeight: 1.65 }}>
              {invalidMessage}
            </p>
            <a className="btn primary" href="/login" style={{ display: "block", width: "100%", textAlign: "center" }}>
              로그인 화면으로 이동
            </a>
          </>
        )}

        {phase === "success" && (
          <>
            <p role="status" style={{ marginTop: 6, marginBottom: 20, lineHeight: 1.65 }}>
              {PASSWORD_CHANGED_MESSAGE}
            </p>
            <a className="btn primary" href="/login" style={{ display: "block", width: "100%", textAlign: "center" }}>
              로그인 화면으로 이동
            </a>
          </>
        )}

        {phase === "ready" && (
          <>
            <p className="muted" style={{ marginTop: 6, marginBottom: 20 }}>
              새로 사용할 비밀번호를 입력해 주세요.
            </p>
            <form onSubmit={onSubmit}>
              <label className="field">
                <span>새 비밀번호</span>
                <input
                  type="password"
                  required
                  minLength={MIN_NEW_PASSWORD_LENGTH}
                  autoComplete="new-password"
                  value={password}
                  placeholder={`${MIN_NEW_PASSWORD_LENGTH}자 이상`}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={loading}
                />
              </label>
              <label className="field">
                <span>비밀번호 확인</span>
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={confirm}
                  placeholder="새 비밀번호를 한 번 더 입력"
                  onChange={(e) => setConfirm(e.target.value)}
                  disabled={loading}
                />
              </label>
              <button className="btn primary" style={{ width: "100%" }} disabled={loading}>
                {loading ? "변경 중..." : "비밀번호 변경"}
              </button>
            </form>

            {error && (
              <p className="muted" role="alert" style={{ color: "var(--owner)", marginTop: 12 }}>
                {error}
              </p>
            )}

            <div style={{ textAlign: "center", marginTop: 16 }}>
              <a className="login-text-btn" href="/login">
                로그인 화면으로 돌아가기
              </a>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
