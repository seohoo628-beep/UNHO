"use client";

import { useState } from "react";
import { useTh } from "../lib/store";

/** 지금 화면 본문 전체(스크롤 아래까지)를 한 장의 이미지로 만든다. */
async function captureContent(): Promise<Blob> {
  const node = document.querySelector<HTMLElement>(".th-content");
  if (!node) throw new Error("캡처할 화면을 찾지 못했습니다.");
  const { toBlob } = await import("html-to-image");
  const bg = getComputedStyle(document.querySelector(".th") ?? document.body).backgroundColor || "#ffffff";
  const opt = { pixelRatio: 2, backgroundColor: bg, cacheBust: true, filter: (el: HTMLElement) => !(el instanceof HTMLElement && el.dataset?.nocapture != null), style: { padding: "24px", maxWidth: "none" } };
  let blob: Blob | null = null;
  try { blob = await toBlob(node, opt); } catch { blob = await toBlob(node, { ...opt, skipFonts: true }); }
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
    setBusy(false);
  }
  return (
    <span data-nocapture="" style={{ display: "inline-flex", gap: 8 }}>
      <button className="th-btn" disabled={busy} onClick={() => run(false)}>{busy ? "만드는 중…" : "전체 캡처"}</button>
      <button className="th-btn" disabled={busy} onClick={() => run(true)}>공유하기</button>
    </span>
  );
}
