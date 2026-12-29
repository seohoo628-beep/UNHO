"use client";

// 하단 가운데 「사진 촬영(+)」 버튼과 빈 상태 안내에서 여는 사진 입력 시트.
// 새 인식 기능을 만들지 않고, 이미 있는 영수증(매출)·거래명세서(식자재)·근무표·예약 사진 입력 화면으로 바로 연결한다.
import Link from "next/link";
import { useEffect, useState } from "react";
import { Modal } from "./ui";
import { useTh } from "../lib/store";

export const PHOTO_SHEET_EVENT = "th:photo-sheet";

/** 어디서든(하단 버튼·빈 상태 버튼) 사진 촬영 시트를 연다. */
export function openPhotoSheet() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PHOTO_SHEET_EVENT));
}

export interface PhotoTarget { href: string; title: string; desc: string }
export const PHOTO_TARGETS: PhotoTarget[] = [
  { href: "/tablehub/ledger?shot=1", title: "매출 영수증", desc: "마감 영수증·일매출 정산서를 찍으면 날짜·총매출·카드·현금이 자동으로 채워집니다." },
  { href: "/tablehub/inventory?shot=1", title: "거래명세서·식자재", desc: "거래명세서·발주서를 찍으면 품목·수량·단가를 읽어 식자재에 반영합니다." },
  { href: "/tablehub/schedule?shot=1", title: "근무표", desc: "근무표 사진·캡처를 찍으면 날짜·직원·출퇴근 시간을 읽어 스케줄에 넣습니다." },
  { href: "/tablehub/reservations?shot=1", title: "예약·고객 캡처", desc: "캐치테이블·네이버·카카오톡 캡처를 찍으면 예약을 한 번에 등록합니다." },
];

const svg = (d: React.ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
const ICON = [
  svg(<><path d="M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21z" /><path d="M9 8h6M9 11.5h6M9 15h3.5" /></>),
  svg(<><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M8 9h8M8 12.5h8M8 16h5" /></>),
  svg(<><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16M8.5 14h3M8.5 17h6" /></>),
  svg(<><path d="M20 11.5a6.5 6.5 0 0 1-6.5 6.5H9l-4 2.5V15a6.5 6.5 0 0 1 6.5-6.5h2A6.5 6.5 0 0 1 20 11.5Z" /><path d="M9 11h6M9 14h4" /></>),
];

export function PhotoSheetModal({ onClose }: { onClose: () => void }) {
  const th = useTh();
  // 「매출 영수증」은 장부(/tablehub/ledger) 입력이라 대표 권한만 보인다(2026-12-29 장부 대표 권한 전용).
  const targets = PHOTO_TARGETS.filter((t) => th.can.ledger || !t.href.startsWith("/tablehub/ledger"));
  return (
    <Modal title="사진 촬영" onClose={onClose}>
      <p className="th-photosheet-lead">무엇을 찍을까요? 영수증·거래명세서·근무표를 찍으면 글자를 읽어 입력 화면에 채워 드립니다.</p>
      <div className="th-photosheet">
        {targets.map((t, i) => (
          <Link key={t.href} href={t.href} onClick={onClose} className="th-photosheet-item">
            <span className="th-photosheet-ico" aria-hidden="true">{ICON[PHOTO_TARGETS.indexOf(t) % ICON.length]}</span>
            <span className="grow"><b>{t.title}</b><span>{t.desc}</span></span>
            <span className="th-photosheet-arrow" aria-hidden="true">›</span>
          </Link>
        ))}
      </div>
      <p className="th-small th-muted" style={{ margin: "10px 0 0" }}>사진은 저장 전에 숫자·품목을 한 번 확인하고 저장합니다. 매장 밖에서도 앨범의 캡처를 고를 수 있습니다.</p>
    </Modal>
  );
}

/** Shell 안에 한 번 붙여 두면 「사진 촬영」 이벤트로 시트가 열린다. */
export function PhotoSheetHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const h = () => setOpen(true);
    window.addEventListener(PHOTO_SHEET_EVENT, h);
    return () => window.removeEventListener(PHOTO_SHEET_EVENT, h);
  }, []);
  return open ? <PhotoSheetModal onClose={() => setOpen(false)} /> : null;
}
