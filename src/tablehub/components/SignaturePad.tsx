"use client";

// 근로자 서명란 — 손가락·마우스로 캔버스에 그리면 PNG data URL 로 돌려준다.
// 서명 값은 세이브 버튼을 눌렀을 때만 직원 기록(contractSignature)에 저장된다.
import { useEffect, useRef, useState } from "react";

export function SignaturePad({ value, onChange }: { value?: string; onChange: (dataUrl: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [hasInk, setHasInk] = useState(!!value);
  const initial = useRef(value ?? "");

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.lineWidth = 3;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111111";
    if (initial.current) {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(c.width / img.width, c.height / img.height, 1);
        const w = img.width * k, h = img.height * k;
        ctx.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
        setHasInk(true);
      };
      img.src = initial.current;
    }
  }, []);

  function pos(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  }
  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    try { c.setPointerCapture(e.pointerId); } catch { /* 무시 */ }
    drawing.current = true;
    last.current = pos(e);
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(last.current.x + 0.01, last.current.y);
    ctx.stroke();
    setHasInk(true);
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !last.current) return;
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
  }
  function up(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    try { ref.current?.releasePointerCapture(e.pointerId); } catch { /* 무시 */ }
    const c = ref.current;
    if (c) onChange(c.toDataURL("image/png"));
  }
  function clear() {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (c && ctx) ctx.clearRect(0, 0, c.width, c.height);
    setHasInk(false);
    onChange(null);
  }

  return (
    <div className="th-sign">
      <div className="th-sign-box">
        <canvas
          ref={ref}
          width={560}
          height={180}
          className="th-sign-canvas"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          aria-label="근로자 서명란"
        />
        {!hasInk && <span className="th-sign-hint">여기에 손가락 또는 마우스로 서명하세요</span>}
      </div>
      <div className="th-sign-foot">
        <span className="th-small th-muted">{hasInk ? "서명이 입력되었습니다. 저장 또는 교부 완료를 누르면 기록됩니다." : "서명은 저장 또는 교부 완료를 누를 때 직원 기록에 저장됩니다."}</span>
        <button type="button" className="th-btn sm ghost" onClick={clear}>지우기</button>
      </div>
    </div>
  );
}
