"use client";

import { useEffect, useState } from "react";

export default function ThemeToggle() {
  const [dark, setDark] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const saved = (() => {
      try {
        return localStorage.getItem("theme");
      } catch {
        return null;
      }
    })();
    const isDark =
      saved === "dark" ||
      (saved !== "light" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
    setDark(!!isDark);
    setReady(true);
  }, []);

  const toggle = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("theme", next);
    } catch {
      /* ignore */
    }
    setDark(!dark);
  };

  if (!ready) return null;
  return (
    <button className="theme-toggle" onClick={toggle} title="라이트/다크 전환" aria-label="테마 전환">
      {dark ? (
        <><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-1px", marginRight: 4 }}><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2.2M12 19.3v2.2M4.6 4.6 6.1 6.1M17.9 17.9l1.5 1.5M2.5 12h2.2M19.3 12h2.2M4.6 19.4 6.1 17.9M17.9 6.1l1.5-1.5" /></svg>라이트</>
      ) : (
        <><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-1px", marginRight: 4 }}><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" /></svg>다크</>
      )}
    </button>
  );
}
