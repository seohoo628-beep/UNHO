"use client";

// 장부 기록이 0건인 새 매장의 시작 카드.
// 텅 빈 표 대신 ① 사업자등록증으로 매장 확인 → ② 영수증 1장 찍기(또는 매출 1건 직접 입력)로 이끈다.
import Link from "next/link";
import { useState } from "react";
import { useTh } from "@th/lib/store";
import { useDefaultStore } from "@th/components/ui";
import { openPhotoSheet } from "@th/components/PhotoSheet";
import { BizCertOnboarding } from "@th/components/BizCertOnboarding";

function DocIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 12h6M9 16h4" /></svg>;
}
function CameraIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l1.1-1.8h6.4L16.3 6h1.2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z" /><circle cx="12" cy="12.4" r="3.4" /></svg>;
}

export function EmptyStoreStartCard() {
  const th = useTh();
  const storeId = useDefaultStore();
  const st = th.settings(storeId);
  const confirmed = !!(st.bizNo && st.onboardedAt);
  const [bizOpen, setBizOpen] = useState(false);

  return (
    <section className="th-start" aria-label="새 매장 시작 안내">
      <div className="th-start-eyebrow">30초 시작</div>
      <h2>영수증 1장으로 시작하세요</h2>
      <p className="th-start-lead">사업자등록증으로 매장을 확인하고, 오늘 영수증 한 장만 찍으면 장부와 순익이 바로 잡힙니다.</p>

      <div className="th-start-steps">
        <button type="button" className="th-startstep pri" onClick={() => setBizOpen(true)}>
          <span className="num">1</span>
          <span className="ico" aria-hidden="true"><DocIcon /></span>
          <span className="grow">
            <b>사업자등록증으로 매장 확인</b>
            <small>{confirmed ? `${st.storeName || st.placeName || "매장 정보"} · 확인됨` : "상호·사업자등록번호·업종을 한 번에"}</small>
          </span>
          <span className="arrow" aria-hidden="true">›</span>
        </button>
        <button type="button" className="th-startstep" onClick={openPhotoSheet}>
          <span className="num">2</span>
          <span className="ico" aria-hidden="true"><CameraIcon /></span>
          <span className="grow">
            <b>영수증 1장 찍기</b>
            <small>찍으면 오늘 순익까지 바로 반영</small>
          </span>
          <span className="arrow" aria-hidden="true">›</span>
        </button>
      </div>

      <p className="th-start-alt">영수증 없이 시작하려면 <Link href="/tablehub/ledger?add=1">매출 1건 직접 입력 →</Link></p>
      <p className="th-start-note">기록은 저장하기 전에 한 번 더 확인합니다. 나중에 사진으로 바꿔도 됩니다.</p>

      {bizOpen && (
        <BizCertOnboarding
          mode="profile"
          storeId={storeId}
          onClose={() => setBizOpen(false)}
          onDone={() => setBizOpen(false)}
        />
      )}
    </section>
  );
}
