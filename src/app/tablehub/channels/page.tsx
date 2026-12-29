"use client";

import { useState } from "react";
import { useTh } from "@th/lib/store";
import { PageHead } from "@th/components/ui";
import { ImportWizard } from "@th/components/ImportWizard";
import type { Batch } from "@th/lib/types";

const LIST: { name: string; desc: string; url: string; source?: string }[] = [
  { name: "배달의민족", desc: "주문 · 정산 · 메뉴 관리", url: "https://self.baemin.com", source: "배달의민족 정산·주문" },
  { name: "쿠팡이츠", desc: "주문 · 매출 · 프로모션", url: "https://store.coupangeats.com", source: "쿠팡이츠 정산·주문" },
  { name: "요기요", desc: "주문 · 영업 · 메뉴 관리", url: "https://ceo.yogiyo.co.kr", source: "요기요 정산·주문" },
  { name: "땡겨요", desc: "주문 · 가게 · 정산 관리", url: "https://boss.ddangyo.com", source: "땡겨요 정산·주문" },
  { name: "네이버 스마트플레이스", desc: "매장 정보 · 리뷰 · 예약", url: "https://new.smartplace.naver.com" },
  { name: "Google 비즈니스", desc: "검색 · 지도 · 리뷰 관리", url: "https://business.google.com" },
  { name: "캐치테이블", desc: "예약 · 웨이팅 · 테이블", url: "https://www.catchtable.co.kr" },
  { name: "Instagram", desc: "피드 · 릴스 · 메시지", url: "https://www.instagram.com" },
  { name: "캐시노트", desc: "카드 매출 · 입금 조회", url: "https://app.cashnote.kr", source: "캐시노트 내보내기" },
];

export default function Channels() {
  const th = useTh();
  const [open, setOpen] = useState(false);
  // 장부(매출·정산 가져오기·배치 이력)는 대표 권한만 — 대표가 아니면 채널 바로가기만 보여 준다.
  const canLedger = th.can.ledger;
  const batches = th.all<Batch>("batch").filter((b) => !b.undone);
  const last = (source?: string) => source ? batches.filter((b) => b.source === source).map((b) => b.createdAt ?? "").sort().pop() : undefined;
  return (
    <>
      <PageHead eyebrow="ALL YOUR CHANNELS, ONE PLACE" title="채널 허브" lead="각 채널 관리화면에서 파일을 내려받아 올리면 매출·수수료·정산이 한곳에 모입니다.">
        {canLedger && <button className="th-btn pri" onClick={() => setOpen(true)}>파일 가져오기</button>}
      </PageHead>
      <div className="th-banner">배달앱·예약 채널은 공식 연동 승인 전이라 실시간 자동 수집이 아닙니다. 하루 한 번 관리화면에서 내려받은 파일을 올리는 방식이며, 연동된 것처럼 표시하지 않습니다.</div>
      {!canLedger && <div className="th-banner">매출·정산 파일 가져오기(장부 반영)는 대표 권한만 사용할 수 있습니다. 채널 관리화면 바로가기는 그대로 쓸 수 있습니다.</div>}
      {canLedger && (
      <div className="th-card th-hub" style={{ marginBottom: 14 }}>
        <div className="grow"><h2 style={{ margin: 0 }}>포스(POS) 매출 자동 수신</h2><p className="th-muted" style={{ margin: "4px 0 0" }}>포스 업체가 결제 내역을 보내 주면 장부에 바로 들어갑니다. 매장별 연동 키와 전달용 규격은 설정에 있습니다.</p></div>
        <a className="th-btn" href="/tablehub/settings?tab=pos">포스 연동 설정</a>
      </div>
      )}
      <div className="th-grid c3">
        {LIST.map((c) => { const at = last(c.source); return (
          <div className="th-card" key={c.name}>
            <div className="th-cardhead"><h2>{c.name}</h2>{c.source ? (canLedger ? (at !== undefined ? <span className="th-tag good">최근 가져옴 {at ? at.slice(5, 10) : "방금"}</span> : <span className="th-tag">파일 가져오기 전</span>) : <span className="th-tag">바로가기</span>) : <span className="th-tag">바로가기</span>}</div>
            <p className="th-muted" style={{ margin: "0 0 12px" }}>{c.desc}</p>
            <div className="th-actions"><a className="th-btn sm" href={c.url} target="_blank" rel="noreferrer">공식 관리화면 열기</a>{canLedger && c.source && <button className="th-btn sm" onClick={() => setOpen(true)}>파일 올리기</button>}</div>
          </div>); })}
      </div>
      {canLedger && open && <ImportWizard onClose={() => setOpen(false)} />}
    </>
  );
}
