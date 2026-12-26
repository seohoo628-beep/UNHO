"use client";

// 매출 분석 → 「메뉴별 판매량」 탭.
// FirstPOS 상품별(000029) 자동 동기화(scripts/firstpos-sync)나 엑셀 가져오기로 들어온 menusale 기록을
// 메뉴 이름으로 묶어 판매 수량·매출액·매출 비중을 순위로 보여 준다. 매장 범위는 상단 매장 선택(th.storeIds)을 따른다.
// 기간은 프리셋(전체·오늘·최근 7일·최근 30일·이번 달·지난달) 또는 직접 고른 시작일~종료일(기간 선택)로 본다.
// 같은 탭 안 「원가·마진」 보기로 바꾸면 메뉴별 원가(menucost)와 이어 원가율·개당 마진·월 총 공헌이익을 본다(?view=cost).
import Link from "next/link";
import { useMemo, useState } from "react";
import { useTh } from "@th/lib/store";
import { Kpi, Seg } from "@th/components/ui";
import { MenuMarginPanel } from "@th/components/MenuMarginPanel";
import { storeName } from "@th/lib/stores";
import {
  MENU_SALES_CUSTOM_RANGE, MENU_SALES_DEFAULT_RANGE, MENU_SALES_DEFAULT_SORT, MENU_SALES_RANGES, MENU_SALES_SORTS,
  menuSalesDateBounds, menuSalesEffectiveRange, summarizeMenuSales, type MenuRangeKey, type MenuSortKey,
} from "@th/lib/menuSales";
import type { MenuSale } from "@th/lib/types";

const won = (n: number) => Math.round(n).toLocaleString("ko-KR");

type MenuView = "sales" | "cost";
const MENU_VIEWS: { v: MenuView; l: string }[] = [
  { v: "sales", l: "판매량 순위" },
  { v: "cost", l: "원가·마진" },
];

export function MenuSalesPanel() {
  const th = useTh();
  const [view, setView] = useState<MenuView>(() => {
    if (typeof window === "undefined") return "sales";
    return new URLSearchParams(window.location.search).get("view") === "cost" ? "cost" : "sales";
  });
  const [range, setRange] = useState<MenuRangeKey>(MENU_SALES_DEFAULT_RANGE);
  const [sort, setSort] = useState<MenuSortKey>(MENU_SALES_DEFAULT_SORT);
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");

  const mine = useMemo(() => th.all<MenuSale>("menusale").filter((r) => th.storeIds.includes(r.storeId)), [th]);
  const bounds = useMemo(() => menuSalesDateBounds(mine), [mine]);
  const sel = menuSalesEffectiveRange(range, th.today, { from: customFrom, to: customTo }, bounds);
  const { from, to } = sel;
  const sum = useMemo(
    () => summarizeMenuSales(mine, { from, to, sort }),
    [mine, from, to, sort],
  );
  const storeLabel = th.storeIds.length === 1 ? storeName(th.storeIds[0]) : "전체 매장";

  // 「기간 선택」을 누르면 지금 보고 있던 [from, to] 를 시작일·종료일 칸에 채워 둔다(이미 고른 값이 있으면 유지).
  const pickRange = (r: MenuRangeKey) => {
    if (r === MENU_SALES_CUSTOM_RANGE && (!customFrom || !customTo)) {
      setCustomFrom(from);
      setCustomTo(to);
    }
    setRange(r);
  };

  // 메뉴별 판매 기록이 아직 하나도 없을 때 — 어디서 들어오는지 안내한다.
  if (!bounds) {
    return (
      <div className="th-menusales">
        <div className="th-menusaleview"><Seg value={view} options={MENU_VIEWS} onChange={setView} /></div>
        {view === "cost" ? (
          <MenuMarginPanel sales={mine} from={`${th.today.slice(0, 7)}-01`} to={th.today} />
        ) : (
          <div className="th-card th-menusales-empty">
            <div className="th-cardhead">
              <div><h2>메뉴별 판매량</h2><div className="th-muted th-small">{storeLabel}</div></div>
            </div>
            <div className="th-empty">
              <b className="th-strong">메뉴별 판매 기록이 아직 없습니다.</b><br />
              매장 PC의 FirstPOS 자동 동기화(<code>scripts/firstpos-sync</code>)가 매일 밤 메뉴별 판매를 보내면 여기에 순위·매출 비중이 자동으로 쌓입니다.<br />
              엑셀 파일(날짜·메뉴·수량·매출)로도 올릴 수 있습니다.
            </div>
            <div className="th-actions" style={{ justifyContent: "center", marginTop: 12 }}>
              <Link href="/tablehub/settings?tab=pos" className="th-btn pri">포스 연동 설정</Link>
              <Link href="/tablehub/ledger?import=1" className="th-btn">엑셀 업로드</Link>
            </div>
            <p className="th-small th-muted" style={{ textAlign: "center", marginTop: 12 }}>
              엑셀은 장부 → 가져오기 → 「메뉴별 판매 수량」을 고르고 날짜·메뉴·수량(·매출) 열을 맞춰 주세요.
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="th-menusales">
      <div className="th-menusaleview"><Seg value={view} options={MENU_VIEWS} onChange={setView} /></div>

      <div className="th-card th-menufilter">
        <div className="th-menufilter-row">
          <div className="th-menufilter-g">
            <span className="th-muted th-small">기간</span>
            <div className="th-seg th-menurange" role="group" aria-label="기간">
              {MENU_SALES_RANGES.map((r) => <button key={r} type="button" className={range === r ? "on" : ""} aria-pressed={range === r} onClick={() => pickRange(r)}>{r}</button>)}
            </div>
          </div>
          {view === "sales" && (
            <div className="th-menufilter-g">
              <span className="th-muted th-small">정렬</span>
              <div className="th-seg" role="group" aria-label="정렬">
                {MENU_SALES_SORTS.map((s) => <button key={s} type="button" className={sort === s ? "on" : ""} aria-pressed={sort === s} onClick={() => setSort(s)}>{s}</button>)}
              </div>
            </div>
          )}
        </div>
        {range === MENU_SALES_CUSTOM_RANGE && (
          <>
            <div className="th-menudates" role="group" aria-label="직접 기간 선택">
              <label className="th-menudate">
                <span>시작일</span>
                <input className="th-input" type="date" value={customFrom} aria-label="시작일" onChange={(e) => setCustomFrom(e.target.value)} />
              </label>
              <span className="th-menudate-sep" aria-hidden="true">~</span>
              <label className="th-menudate">
                <span>종료일</span>
                <input className="th-input" type="date" value={customTo} aria-label="종료일" onChange={(e) => setCustomTo(e.target.value)} />
              </label>
            </div>
            {sel.swapped && (
              <div className="th-menuhint" role="status">시작일이 종료일보다 늦어 {sel.from} ~ {sel.to} 기간으로 자동 보정했습니다.</div>
            )}
          </>
        )}
        <div className="th-muted th-small th-menuperiod">
          {storeLabel} · {from} — {to} · 전체 기록 {bounds.first} — {bounds.last}
        </div>
      </div>

      {view === "cost" ? (
        <MenuMarginPanel sales={mine} from={from} to={to} />
      ) : sum.menuCount === 0 ? (
        <div className="th-card">
          <div className="th-empty">
            선택한 기간에 메뉴별 판매 기록이 없습니다. (현재 기록: {bounds.first} ~ {bounds.last})
            <div style={{ marginTop: 12 }}><button type="button" className="th-btn sm" onClick={() => setRange("전체")}>기록 있는 기간 보기</button></div>
          </div>
        </div>
      ) : (
        <>
          <div className="th-grid c4 th-menukpis">
            <Kpi label="총 판매 수량" value={won(sum.totalQty)} unit="개" sub={`메뉴 ${sum.menuCount}종 합계`} />
            <Kpi label="메뉴별 매출 합계" value={won(sum.totalAmount)} unit="원" sub={range === "전체" ? "전체 기간" : `${from} ~ ${to}`} />
            <Kpi label="판매 메뉴 종류" value={won(sum.menuCount)} unit="개" sub="팔린 메뉴 이름 기준" />
            <div className="th-card th-kpi th-menu-top">
              <div className="lbl">Top 1 메뉴 · {sort}</div>
              <div className="val">{sum.top?.menu}</div>
              <div className="sub">{sum.top ? `${won(sum.top.qty)}개 · ${won(sum.top.amount)}원 · 매출 비중 ${sum.totalAmount > 0 ? `${sum.top.share}%` : "—"}` : ""}</div>
            </div>
          </div>

          <div className="th-card th-menuranks">
            <div className="th-cardhead">
              <div><h2>메뉴별 판매 순위</h2><div className="th-muted th-small">{sort} 기준 · 전체 {sum.menuCount}종</div></div>
              <span className="th-tag">{sort === "매출순" ? "매출액 높은 순" : "판매 수량 많은 순"}</span>
            </div>
            <div className="th-menurank-head" aria-hidden="true">
              <span>순위</span><span>메뉴</span><span className="num">수량</span><span className="num">매출액</span><span className="num">비중</span>
            </div>
            <ol className="th-menulist">
              {sum.items.map((it) => (
                <li key={it.menu} className={`th-menurank r${it.rank}`}>
                  <span className={`no${it.rank <= 3 ? " top" : ""}`}>{it.rank}</span>
                  <div className="body">
                    <div className="line">
                      <b className="nm">{it.menu}</b>
                      <span className="qty">{won(it.qty)}개</span>
                      <span className="amt">{won(it.amount)}원</span>
                      <span className="share">{sum.totalAmount > 0 ? `${it.share}%` : "—"}</span>
                    </div>
                    <div className="bar" role="img" aria-label={`${it.menu} 매출 비중 ${sum.totalAmount > 0 ? `${it.share}%` : "—"}`}>
                      <i style={{ width: `${Math.max(it.bar > 0 ? 1.5 : 0, Math.min(100, it.bar))}%` }} />
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </>
      )}
    </div>
  );
}
