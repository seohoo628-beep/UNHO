"use client";

import { useState } from "react";

/** 연동 키는 버튼을 눌렀을 때만 화면에 그린다(어깨너머·스크린샷 노출을 줄인다). */
export default function RevealKey({ value }: { value: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* 클립보드가 막히면 보이는 값에서 직접 복사 */
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        미니앱 연동 키 보기
      </button>
    );
  }
  return (
    <div>
      <pre
        className="mono"
        style={{ whiteSpace: "pre-wrap", wordBreak: "break-all", margin: "0 0 10px", padding: 10, background: "var(--line)", borderRadius: 8, fontSize: 13 }}
      >
        {value}
      </pre>
      <button type="button" className="btn" onClick={copy}>
        {copied ? "복사됨" : "복사"}
      </button>
      <button type="button" className="btn" style={{ marginLeft: 8 }} onClick={() => setOpen(false)}>
        숨기기
      </button>
    </div>
  );
}
