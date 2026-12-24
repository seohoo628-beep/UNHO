"use client";

import { useState } from "react";
import { useTh } from "../lib/store";

// 웹 글꼴 CSS는 한 번만 만들어 다음 캡처부터 재사용한다(매번 글꼴 파일을 다시 받는 것이 가장 느린 구간).
let fontCss: Promise<string> | null = null;
const MAX_PIXELS = 16_000_000; // 긴 화면도 캔버스 한도 안에서 빠르게 만든다(약 4000×4000)

/** 지금 화면 본문 전체(스크롤 아래까지)를 한 장의 이미지로 만든다. */
async function captureContent(): Promise<Blob> {
  const node = document.querySelector<HTMLElement>(".th-content");
  if (!node) throw new Error("캡처할 화면을 찾지 못했습니다.");
  const { toBlob, getFontEmbedCSS } = await import("html-to-image");
  const bg = getComputedStyle(document.querySelector(".th") ?? document.body).backgroundColor || "#ffffff";
  const w = node.scrollWidth + 48, h = node.scrollHeight + 48;
  const pixelRatio = Math.max(1, Math.min(2, Math.sqrt(MAX_PIXELS / (w * h))));
  const filter = (el: HTMLElement) => !(el instanceof HTMLElement && el.dataset?.nocapture != null);
  if (!fontCss) fontCss = getFontEmbedCSS(node).catch(() => "");
  const fontEmbedCSS = await fontCss;
  const opt = { pixelRatio, backgroundColor: bg, cacheBust: false, filter, fontEmbedCSS: fontEmbedCSS || undefined, skipFonts: !fontEmbedCSS, style: { padding: "24px", maxWidth: "none" } };
  let blob: Blob | null = null;
  try { blob = await toBlob(node, opt); } catch { blob = await toBlob(node, { ...opt, fontEmbedCSS: undefined, skipFonts: true }); }
  if (!blob) throw new Error("이미지를 만들지 못했습니다.");
  return blob;
}

export function CaptureShare({ name }: { name: string }) {
  const th = useTh();
  const [busy, setBusy] = useState(false);
  const fileName = `테이블허브_${name}_${th.today}.png`;

  function saveFile(blob: Blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }
  async function run(share: boolean) {
    setBusy(true);
    const title = document.title; // 저장하는 동안에도 탭 제목을 비우지 않는다
    document.title = `이미지 만드는 중… · ${title || "TABLEHUB"}`;
    try {
      const blob = await captureContent();
      const file = new File([blob], fileName, { type: "image/png" });
      if (share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: `테이블허브 ${name}`, text: `${th.today} ${name}` });
      } else {
        saveFile(blob);
        th.toast(share ? "이 기기는 바로 공유를 지원하지 않아 이미지로 저장했습니다. 저장된 파일을 메신저에 올려 주세요." : "화면 전체를 이미지로 저장했습니다.");
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") th.toast((e as Error).message || "캡처하지 못했습니다.", true);
    }
    document.title = title || "TABLEHUB · 외식 통합 운영";
    setBusy(false);
  }
  return (
    <span data-nocapture="" style={{ display: "inline-flex", gap: 8 }}>
      <button className="th-btn" disabled={busy} onClick={() => run(false)}>{busy ? "만드는 중…" : "전체 캡처"}</button>
      <button className="th-btn" disabled={busy} onClick={() => run(true)}>공유하기</button>
    </span>
  );
}
