"use client";

// 매출 분석 → 「메뉴별 판매량」 탭 안의 「원가·마진」 보기.
// 메뉴별 판매량(menusale)에 메뉴 원가(menucost: 판매가·식자재 원가·포장재/부자재 원가)를 이어
// 원가율% · 개당 마진 · 월 총 공헌이익을 계산하고, 「많이 팔리는데 남는 게 없는 메뉴」를 빨간펜 진단서와 같은 톤으로 강조한다.
// 민감한 마진 지표라 매니저 이상만(서버에서도 직원에게는 menucost 를 내려보내지 않는다).
import { useState } from "react";
import { useTh, uid } from "@th/lib/store";
import { Empty, Field, Kpi, Modal, StoreSelect, useDefaultStore } from "@th/components/ui";
import { WonInput } from "@th/components/WonInput";
import { MENU_DANGER_BADGE, analyzeMenuMargin, findMenuCost, menuKey, menuUnitEconomics, type MenuMarginRow } from "@th/lib/menuMargin";
import type { MenuCostEntry, MenuSale, StoreId } from "@th/lib/types";

const won = (n: number) => Math.round(n).toLocaleString("ko-KR");

export function MenuMarginPanel({ sales, from, to }: { sales: MenuSale[]; from: string; to: string }) {
  const th = useTh();
  const [edit, setEdit] = useState<MenuMarginRow | "new" | null>(null);
  const costs = th.all<MenuCostEntry>("menucost").filter((c) => th.storeIds.includes(c.storeId));
  const a = analyzeMenuMargin({ sales, costs, storeIds: th.storeIds, from, to });
  const saleMenus = [...new Map(a.rows.filter((r) => r.qty > 0).map((r) => [r.key, r.menu])).values()];

  if (!th.can.staff) {
    return (
      <div className="th-card">
        <Empty>메뉴 원가·마진은 매출·원가 정보가 있어 매니저 이상 권한에서만 열립니다</Empty>
      </div>
    );
  }

  return (
    <div className="th-mm">
      <div className="th-grid c4 th-menukpis">
        <Kpi label="원가 등록 메뉴" value={won(a.registeredCount)} unit="개" sub={`판매 메뉴 ${a.rows.filter((r) => r.qty > 0).length}종 · 원가 미등록 ${a.missingCount}종`} />
        <Kpi
          label="평균 원가율" value={a.avgCostRate == null ? "—" : a.avgCostRate.toFixed(1)} unit={a.avgCostRate == null ? undefined : "%"}
          sub={`판매량 가중 · 기준 ${a.warnRate}%`} tone={a.avgCostRate != null && a.avgCostRate >= a.warnRate ? "neg" : undefined}
        />
        <Kpi label="월 총 공헌이익" value={won(a.totalContribution)} unit="원" sub="원가 등록 메뉴 · 개당 마진 × 판매 수량" />
        <Kpi
          label="많이 팔리는데 남는 게 없는 메뉴" value={won(a.dangerMenus.length)} unit="개"
          tone={a.dangerMenus.length ? "neg" : undefined}
          sub={`판매 상위 ${a.highVolumeCount}위 안 · 원가율 ${a.warnRate}% 이상`}
        />
      </div>

      {a.dangerMenus.length > 0 && (
        <div className="th-mm-danger" role="status">
          <div className="h">
            <b>{MENU_DANGER_BADGE} {a.dangerMenus.length}개</b>
            <span>많이 팔릴수록 손에 남는 게 적은 메뉴입니다. 원가를 다시 보거나 판매가·구성을 점검해 보세요.</span>
          </div>
          {a.dangerMenus.map((d) => (
            <div className="row" key={d.key}>
              <span className="nm">{d.menu}</span>
              <b className="rate">{d.costRate}%</b>
              <em>개당 마진 {won(d.marginPerUnit ?? 0)}원 · 판매 {won(d.qty)}개 · 기여 {won(d.contribution ?? 0)}원</em>
            </div>
          ))}
        </div>
      )}

      <div className="th-card th-mm-card">
        <div className="th-cardhead">
          <div>
            <h2>메뉴 원가·마진</h2>
            <div className="th-muted th-small">{from} — {to} 판매량 기준 · 원가율 = (식자재 + 포장재·부자재) ÷ 판매가</div>
          </div>
          <button type="button" className="th-btn sm pri" onClick={() => setEdit("new")}>메뉴 원가 등록</button>
        </div>

        {a.rows.length === 0 ? (
          <Empty>메뉴별 판매 기록도, 원가 기록도 없습니다. 메뉴 원가를 등록하고 기간을 고르면 원가율·마진이 계산됩니다.</Empty>
        ) : (
          <div className="th-mm-list">
            {a.rows.map((r) => (
              <div key={r.key} className={`th-mm-row${r.danger ? " danger" : ""}`}>
                <div className="top">
                  <span className="nm">{r.menu}</span>
                  {r.danger && <span className="th-mm-flag red">{MENU_DANGER_BADGE}</span>}
                  {!r.danger && r.lowMargin && <span className="th-mm-flag warn">원가율 기준 초과</span>}
                  {!r.hasCost && r.qty > 0 && <span className="th-mm-flag">원가 미등록</span>}
                  {r.salesRank != null && <span className="rank">판매 {r.salesRank}위 · {won(r.qty)}개</span>}
                </div>
                {r.hasCost ? (
                  <>
                    <div className="nums">
                      <div><span>판매가</span><b>{won(r.price ?? 0)}원</b></div>
                      <div><span>식자재 원가</span><b>{won(r.foodCost ?? 0)}원</b></div>
                      <div><span>포장재·부자재</span><b>{won(r.packagingCost ?? 0)}원</b></div>
                      <div><span>원가율</span><b className={r.lowMargin ? "th-neg" : ""}>{r.costRate == null ? "—" : `${r.costRate}%`}</b></div>
                      <div><span>개당 마진</span><b className={(r.marginPerUnit ?? 0) < 0 ? "th-neg" : ""}>{won(r.marginPerUnit ?? 0)}원</b></div>
                      <div><span>월 총 공헌이익</span><b>{r.qty ? `${won(r.contribution ?? 0)}원` : "판매 없음"}</b></div>
                    </div>
                    <div className="bar" role="img" aria-label={`${r.menu} 원가율 ${r.costRate ?? 0}%`}>
                      <i style={{ width: `${Math.max(r.costRate ? 1.5 : 0, Math.min(100, r.costRate ?? 0))}%` }} />
                    </div>
                  </>
                ) : (
                  <div className="th-muted th-small">판매 {won(r.qty)}개 · 매출 {won(r.salesAmount)}원 — 원가를 등록하면 원가율·개당 마진·월 총 공헌이익을 계산합니다.</div>
                )}
                <div className="acts">
                  <button type="button" className="th-btn sm ghost" onClick={() => setEdit(r)}>{r.hasCost ? "원가 수정" : "원가 입력"}</button>
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="th-small th-muted" style={{ marginTop: 10 }}>
          원가율 기준 {a.warnRate}%는 참고 기준입니다. 공헌이익은 판매가에서 식자재·포장재 원가만 뺀 값으로, 인건비·임대료·배달 수수료는 넣지 않았습니다.
        </p>
      </div>

      {edit && <MenuCostForm row={edit === "new" ? null : edit} saleMenus={saleMenus} onClose={() => setEdit(null)} />}
    </div>
  );
}

function MenuCostForm({ row, saleMenus, onClose }: { row: MenuMarginRow | null; saleMenus: string[]; onClose: () => void }) {
  const th = useTh();
  const def = useDefaultStore();
  const costs = th.all<MenuCostEntry>("menucost");
  const existing = row?.costId ? costs.find((c) => c.id === row.costId) ?? null : null;
  const [storeId, setStoreId] = useState<StoreId>(existing?.storeId ?? def);
  const [menu, setMenu] = useState(row?.menu ?? "");
  const [price, setPrice] = useState(row?.price ?? 0);
  const [foodCost, setFoodCost] = useState(row?.foodCost ?? 0);
  const [packagingCost, setPackagingCost] = useState(row?.packagingCost ?? 0);
  const [memo, setMemo] = useState(existing?.memo ?? "");
  const [busy, setBusy] = useState(false);

  const u = menuUnitEconomics({ price, foodCost, packagingCost });

  function pickMenu(v: string) {
    setMenu(v);
    if (!v.trim()) return;
    const hit = findMenuCost(costs, storeId, v);
    if (hit) {
      setPrice(hit.price); setFoodCost(hit.foodCost); setPackagingCost(hit.packagingCost ?? 0); setMemo(hit.memo ?? "");
    }
  }

  async function save() {
    const name = menu.trim();
    if (!name) return th.toast("메뉴 이름을 입력해 주세요.", true);
    if (!(price > 0)) return th.toast("판매가를 입력해 주세요.", true);
    if (busy) return;
    setBusy(true);
    try {
      const hit = findMenuCost(costs, storeId, name);
      const id = row?.costId && existing && existing.storeId === storeId && menuKey(existing.menu) === menuKey(name)
        ? existing.id
        : (hit?.id ?? uid("mc"));
      const rec: MenuCostEntry = {
        id, kind: "menucost", storeId, menu: name, price: Math.round(price), foodCost: Math.round(foodCost),
        packagingCost: Math.round(packagingCost), ...(memo.trim() ? { memo: memo.trim() } : {}),
      };
      const ok = await th.save(rec);
      if (!ok) return;
      if (row?.costId && row.costId !== id) await th.remove(row.costId);
      th.toast(`${name} 원가를 저장했습니다.`);
      onClose();
    } finally {
      setBusy(false);
    }
  }

  async function removeCost() {
    if (!row?.costId) return;
    if (!confirm(`${row.menu} 원가 기록을 삭제할까요?`)) return;
    setBusy(true);
    try {
      if (await th.remove(row.costId)) { th.toast("삭제했습니다."); onClose(); }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={row?.hasCost ? "메뉴 원가 수정" : "메뉴 원가 등록"} onClose={onClose}>
      <div className="th-form">
        {th.stores.length > 1 && <Field label="매장"><StoreSelect value={storeId} onChange={setStoreId} /></Field>}
        <Field label="메뉴 이름">
          <input className="th-input" list="th-mm-menus" value={menu} onChange={(e) => pickMenu(e.target.value)} placeholder="예: 구도로 통닭" />
          <datalist id="th-mm-menus">{saleMenus.map((m) => <option key={m} value={m} />)}</datalist>
        </Field>
        <Field label="판매가(원)"><WonInput className="th-input" value={price} onValueChange={(v) => setPrice(v)} aria-label="판매가" /></Field>
        <Field label="식자재 원가(1인분, 원)"><WonInput className="th-input" value={foodCost} onValueChange={(v) => setFoodCost(v)} aria-label="식자재 원가" /></Field>
        <Field label="포장재·부자재 원가(1개, 원)"><WonInput className="th-input" value={packagingCost} onValueChange={(v) => setPackagingCost(v)} aria-label="포장재 부자재 원가" /></Field>
        <Field label="메모" wide><input className="th-input" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 닭 1마리 기준" /></Field>
      </div>
      <div className="th-dlv-preview" role="status">
        <div><span>원가 합계</span><b>{won(u.totalCost)}원</b></div>
        <div><span>원가율</span><b className={u.costRate != null && u.costRate >= 45 ? "th-neg" : ""}>{u.costRate == null ? "—" : `${u.costRate}%`}</b></div>
        <div><span>개당 마진</span><b className={u.marginPerUnit < 0 ? "th-neg" : ""}>{won(u.marginPerUnit)}원</b></div>
        <div><span>마진율</span><b>{u.marginRate == null ? "—" : `${u.marginRate}%`}</b></div>
      </div>
      <p className="th-small th-muted" style={{ marginTop: 8 }}>메뉴 이름은 메뉴별 판매량(FirstPOS 상품별)의 이름과 같게 적어 주세요. 같은 매장·메뉴 이름은 1건으로 덮어씁니다.</p>
      <div className="th-actions" style={{ marginTop: 12, justifyContent: "space-between" }}>
        {row?.costId ? <button type="button" className="th-btn sm danger" disabled={busy} onClick={removeCost}>삭제</button> : <span />}
        <div className="th-actions">
          <button type="button" className="th-btn" onClick={onClose}>닫기</button>
          <button type="button" className="th-btn pri" disabled={busy} onClick={save}>{busy ? "저장 중…" : "저장"}</button>
        </div>
      </div>
    </Modal>
  );
}
