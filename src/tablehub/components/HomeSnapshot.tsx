"use client";

// 홈(/tablehub) 맨 위 3숫자 요약 — 모바일 전용(≤980px). 순백/오프화이트 바탕에 딥 차콜 글자, 포인트 컬러 딥 그린(#0F766E) 한 색.
// 숫자는 장부(tx)·고정비·명부·근태에서 계산한 값만 쓰고, 기록이 없으면 「기록 없음」으로 정직하게 표시한다(가짜 숫자 금지).
// 기록이 하나도 없는 새 매장에는 0원 대신 시작 안내와 「사진 촬영」 버튼을 보여 준다.
import { openPhotoSheet } from "./PhotoSheet";

export interface HomeSnapshotProps {
  dateLabel: string; // "12월 26일 토요일"
  todaySales: number;
  todayProfit: number; // 오늘 내 주머니에 진짜 남은 돈(추정) = 매출 − 오늘 나간 돈
  hasTodaySales: boolean;
  lastWeekSales: number; // 지난주 같은 요일 매출
  wowDiff: number | null; // 전주 대비 % — 지난주 같은 요일 기록이 없으면 null
  hasAnyData: boolean; // 장부·이번 달 마감 기록이 하나라도 있는지
}

const won = (n: number) => Math.round(n).toLocaleString("ko-KR");

function CameraIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l1.1-1.8h6.4L16.3 6h1.2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z" /><circle cx="12" cy="12.4" r="3.4" /></svg>;
}

export function HomeSnapshot(p: HomeSnapshotProps) {
  // 새 매장(기록 없음): 0원 대신 시작 안내. 모바일·데스크톱 모두 보여 준다.
  if (!p.hasAnyData) {
    return (
      <section className="th-hs th-hs-start" aria-label="시작 안내">
        <div className="th-hs-startico" aria-hidden="true"><CameraIcon /></div>
        <b>아직 기록이 없습니다</b>
        <p>영수증이나 거래명세서 사진 1장을 찍으면 바로 시작됩니다.</p>
        <button type="button" className="th-hs-startbtn" onClick={openPhotoSheet}>사진 촬영</button>
        <span className="th-hs-startnote">영수증은 매출로, 거래명세서는 식자재로 자동 정리됩니다.</span>
      </section>
    );
  }

  const wow = p.wowDiff;
  const wowUp = wow != null && wow > 0;
  return (
    <section className="th-hs" aria-label="오늘 요약">
      <div className="th-hs-lbl">오늘 실매출</div>
      <div className="th-hs-big">{won(p.todaySales)}<small>원</small></div>
      <div className="th-hs-sub">{p.dateLabel}{!p.hasTodaySales && " · 아직 오늘 매출 기록이 없습니다"}</div>

      <div className="th-hs-card">
        <div className="th-hs-cardlbl">진짜 남은 돈 (추정)</div>
        {p.hasTodaySales ? (
          <>
            <div className={`th-hs-cardval${p.todayProfit < 0 ? " neg" : ""}`}>{p.todayProfit < 0 ? "−" : ""}{won(Math.abs(p.todayProfit))}<small>원</small></div>
            <div className="th-hs-cardsub">총매출에서 오늘 나간 돈을 뺀 금액</div>
          </>
        ) : (
          <>
            <div className="th-hs-cardval none">기록 없음</div>
            <div className="th-hs-cardsub">오늘 매출을 입력하면 바로 계산됩니다</div>
          </>
        )}
      </div>

      <div className="th-hs-lbl">전주 대비</div>
      <div className={`th-hs-big${wowUp ? " pos" : ""}`}>
        {wow == null ? "기록 없음" : <>{wow > 0 ? "+" : wow < 0 ? "−" : ""}{Math.abs(wow)}<small>%</small></>}
      </div>
      <div className="th-hs-sub">
        {wow != null ? "지난주 같은 요일보다" : p.lastWeekSales > 0 ? "오늘 매출이 입력되면 비교해 드립니다" : "지난주 같은 요일 기록이 없습니다"}
      </div>
    </section>
  );
}
