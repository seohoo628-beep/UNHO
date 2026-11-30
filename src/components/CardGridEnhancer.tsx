"use client";

import { useEffect } from "react";

const CLIP_OVER = 300; // 이 높이(px)를 넘는 카드만 접는다

/**
 * 화면 공용 보조 동작 두 가지. 화면마다 코드를 넣지 않도록 레이아웃에 한 번만 둔다.
 *  1) 카드 격자(.todo-cards)의 긴 카드를 접어 두고, 아래쪽 '펼치기'를 누르면 편다.
 *  2) 휴대폰용 표(.tbl-stack)의 칸에 열 이름(data-label)을 붙인다 — CSS 가 카드 모양으로 바꾼다.
 * React 가 관리하는 노드에는 data 속성만 붙인다(자식 추가·class 변경은 하지 않는다).
 */
export default function CardGridEnhancer() {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;

    const scan = () => {
      timer = null;
      document.querySelectorAll<HTMLElement>(".todo-cards > *").forEach((el) => {
        const state = el.dataset.tc;
        if (state === "open") return;
        const tall = el.scrollHeight > CLIP_OVER;
        if (tall && state !== "clip") el.dataset.tc = "clip";
        else if (!tall && state === "clip") delete el.dataset.tc;
      });
      document.querySelectorAll<HTMLTableElement>("table.tbl-stack").forEach((t) => {
        const heads = [...t.querySelectorAll("thead th")].map((th) => (th.textContent ?? "").trim());
        t.querySelectorAll("tbody tr").forEach((tr) => {
          [...tr.children].forEach((td, i) => {
            const label = (td as HTMLElement).hasAttribute("colspan") ? "" : heads[i] ?? "";
            if (td.getAttribute("data-label") !== label) td.setAttribute("data-label", label);
          });
        });
      });
    };
    const schedule = () => {
      if (timer === null) timer = setTimeout(scan, 120);
    };

    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      const card = t?.closest<HTMLElement>(".todo-cards > [data-tc]");
      if (!card) return;
      const r = card.getBoundingClientRect();
      if (card.dataset.tc === "clip" && e.clientY > r.bottom - 54) {
        e.preventDefault();
        e.stopPropagation();
        card.dataset.tc = "open";
      } else if (card.dataset.tc === "open" && t === card && e.clientY > r.bottom - 30) {
        card.dataset.tc = "clip";
        if (r.top < 0) card.scrollIntoView({ block: "nearest" });
      }
    };

    scan();
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    document.addEventListener("click", onClick, true);
    return () => {
      mo.disconnect();
      window.removeEventListener("resize", schedule);
      document.removeEventListener("click", onClick, true);
      if (timer !== null) clearTimeout(timer);
    };
  }, []);
  return null;
}
