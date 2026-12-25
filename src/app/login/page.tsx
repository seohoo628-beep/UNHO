"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  RESET_LINK_SENT_MESSAGE,
  classifyResetRequestError,
  passwordResetRedirectTo,
} from "@/lib/passwordReset";

type Mode = "login" | "forgot";

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // 비밀번호 찾기(재설정 메일 요청) 상태
  const [resetEmail, setResetEmail] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const router = useRouter();

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const supabase = createSupabaseBrowserClient();

    const { error: signErr } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (signErr) {
      setLoading(false);
      // 비밀번호 오류(400)와 서버 장애(네트워크·5xx·프로젝트 일시정지)를 구분해 안내한다.
      const status = (signErr as { status?: number }).status;
      const msg = (signErr.message || "").toLowerCase();
      const isCredential = status === 400 || /invalid login credentials|invalid_credentials/.test(msg);
      setError(
        isCredential
          ? "이메일 또는 비밀번호가 올바르지 않습니다."
          : "로그인 서버에 연결할 수 없습니다. 데이터베이스(Supabase)가 일시정지되었거나 점검 중일 수 있습니다. 잠시 후 다시 시도하세요."
      );
      return;
    }

    // 등록된 사용자 확인 + 최초 로그인 시 auth_id 연결
    let ok = false;
    let reason = "";
    try {
      const res = await fetch("/api/auth/session-link", { method: "POST" });
      const json = await res.json();
      ok = !!json.ok;
      reason = json.error ?? "";
    } catch {
      ok = false;
    }

    setLoading(false);
    if (!ok) {
      await supabase.auth.signOut();
      setError(
        reason === "no-account"
          ? "등록되지 않은 계정입니다. 관리자에게 문의하세요."
          : "로그인에 실패했습니다. 다시 시도하세요."
      );
      return;
    }

    router.push("/"); // 루트에서 역할별 랜딩(대표=CEO 투두, 그 외=홈)으로 분기
    router.refresh();
  }

  function openForgot() {
    setError(null);
    setResetError(null);
    setResetSent(false);
    if (!resetEmail && email.trim()) setResetEmail(email.trim());
    setMode("forgot");
  }

  function backToLogin() {
    setResetError(null);
    setResetSent(false);
    setResetLoading(false);
    setMode("login");
  }

  async function onResetRequest(e: React.FormEvent) {
    e.preventDefault();
    setResetError(null);
    setResetLoading(true);
    const supabase = createSupabaseBrowserClient();

    const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
      resetEmail.trim().toLowerCase(),
      { redirectTo: passwordResetRedirectTo(window.location.origin) }
    );

    setResetLoading(false);
    if (resetErr) {
      const outcome = classifyResetRequestError(resetErr);
      if (outcome.kind === "error") {
        setResetError(outcome.message);
        return;
      }
    }
    setResetSent(true);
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

        {mode === "login" ? (
          <>
            <h1 style={{ fontSize: 20 }}>운호컴퍼니 운영 플랫폼</h1>
            <p className="muted" style={{ marginTop: 6, marginBottom: 20 }}>
              등록된 이메일과 비밀번호로 로그인합니다.
            </p>

            <form onSubmit={onSubmit}>
              <label className="field">
                <span>이메일</span>
                <input
                  type="email"
                  required
                  value={email}
                  placeholder="name@unhocompany.com"
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label className="field">
                <span>비밀번호</span>
                <input
                  type="password"
                  required
                  value={password}
                  placeholder="비밀번호"
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <button className="btn primary" style={{ width: "100%" }} disabled={loading}>
                {loading ? "로그인 중..." : "로그인"}
              </button>
            </form>

            {error && (
              <p className="muted" role="alert" style={{ color: "var(--owner)", marginTop: 12 }}>
                {error}
              </p>
            )}

            <div style={{ textAlign: "center", marginTop: 16 }}>
              <button type="button" className="login-text-btn" onClick={openForgot}>
                비밀번호를 잊으셨나요?
              </button>
            </div>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 20 }}>비밀번호 찾기</h1>
            <p className="muted" style={{ marginTop: 6, marginBottom: 20 }}>
              가입한 이메일 주소를 입력하시면 비밀번호 재설정 링크를 보내 드립니다.
            </p>

            {resetSent ? (
              <>
                <p role="status" style={{ margin: "0 0 18px", lineHeight: 1.65 }}>
                  {RESET_LINK_SENT_MESSAGE}
                </p>
                <button type="button" className="btn primary" style={{ width: "100%" }} onClick={backToLogin}>
                  로그인으로 돌아가기
                </button>
              </>
            ) : (
              <form onSubmit={onResetRequest}>
                <label className="field">
                  <span>이메일</span>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={resetEmail}
                    placeholder="name@unhocompany.com"
                    onChange={(e) => setResetEmail(e.target.value)}
                    disabled={resetLoading}
                  />
                </label>
                <button className="btn primary" style={{ width: "100%" }} disabled={resetLoading}>
                  {resetLoading ? "메일 보내는 중..." : "재설정 메일 받기"}
                </button>
              </form>
            )}

            {resetError && (
              <p className="muted" role="alert" style={{ color: "var(--owner)", marginTop: 12 }}>
                {resetError}
              </p>
            )}

            {!resetSent && (
              <div style={{ textAlign: "center", marginTop: 16 }}>
                <button type="button" className="login-text-btn" onClick={backToLogin} disabled={resetLoading}>
                  로그인으로 돌아가기
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
