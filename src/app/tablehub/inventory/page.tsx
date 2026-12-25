"use client";

import { useMemo, useState } from "react";
import { useTh, uid } from "@th/lib/store";
import { Empty, Field, Kpi, Modal, PageHead, Seg, StoreSelect, download, useDefaultStore } from "@th/components/ui";
import { ImportWizard } from "@th/components/ImportWizard";
import { IngredientPhotoModal, PhotoHero } from "@th/components/PhotoCapture";
import { WonInput } from "@th/components/WonInput";
import { STORES, storeName } from "@th/lib/stores";
import { addDays } from "@th/lib/finance";
import { expiringSoon, lossRate, menuCost, orderSuggestions, orderText, theoreticalUsage, unmatchedMenus } from "@th/lib/inventory";
import type { Ingredient, MenuSale, Recipe, RecipeLine, StockCount, StoreId } from "@th/lib/types";

type Tab = "재고" | "메뉴 원가" | "발주 제안" | "재고 실사";

export default function Inventory() {
  const th = useTh();
  const [tab, setTab] = useState<Tab>("재고");
  const [modal, setModal] = useState<null | "ing" | "recipe" | "import">(null);
  const [photo, setPhoto] = useState<{ file: File; key: number } | null>(null);
  const [edit, setEdit] = useState<Ingredient | null>(null);
  const [editRecipe, setEditRecipe] = useState<Recipe | null>(null);
  const ings = th.of<Ingredient>("ingredient");
  const recipes = th.of<Recipe>("recipe");
  const sales = th.of<MenuSale>("menusale");
  const week = sales.filter((s) => s.date > addDays(th.today, -7));
  const usage7 = useMemo(() => theoreticalUsage(week, th.all<Recipe>("recipe")), [week, th]);
  const orders = orderSuggestions(ings, usage7);
  const low = ings.filter((i) => i.stock < i.safety);
  const exp = expiringSoon(ings, th.today);
  const up = ings.filter((i) => i.prevPrice && i.unitPrice >= i.prevPrice * 1.1);
  const costs = recipes.map((r) => ({ r, c: menuCost(r, th.all<Ingredient>("ingredient")) })).sort((a, b) => b.c.rate - a.c.rate);
  const noRecipe = unmatchedMenus(week, th.all<Recipe>("recipe"));
  const counts = th.of<StockCount>("stockcount").sort((a, b) => b.date.localeCompare(a.date));

  // 실사: 마지막 실사 이후 판매분으로 이론 재고를 계산한다.
  const theoretical = (i: Ingredient) => {
    const last = counts.find((c) => c.ingredientId === i.id);
    const since = sales.filter((s) => s.storeId === i.storeId && (!last || s.date > last.date));
    return Math.round((i.stock - (theoreticalUsage(since, th.all<Recipe>("recipe")).get(i.id) ?? 0)) * 100) / 100;
  };
  const [counted, setCounted] = useState<Record<string, string>>({});
  async function saveCounts() {
    const recs = ings.filter((i) => counted[i.id] !== undefined && counted[i.id] !== "").flatMap((i) => {
      const c = Number(counted[i.id]);
      if (!Number.isFinite(c)) return [];
      return [{ id: uid("sc"), kind: "stockcount" as const, storeId: i.storeId, date: th.today, ingredientId: i.id, counted: c, theoretical: theoretical(i) }, { ...i, stock: c }];
    });
    if (!recs.length) return th.toast("실사 수량을 입력해 주세요.", true);
    if (await th.save(recs)) { setCounted({}); th.toast(`${recs.length / 2}개 품목 실사 반영`); }
  }

  return (
    <>
      <PageHead eyebrow="FRESH INGREDIENTS, BETTER MARGIN" title="식자재·원가" lead="사진·캡처로 식자재를 올리면 재고와 단가가 반영되고, 판매 수량으로 사용량과 메뉴 원가율을 계산합니다.">
        <button className="th-btn" onClick={() => setModal("import")}>메뉴 판매 파일</button>
        <button className="th-btn" onClick={() => { setEditRecipe(null); setModal("recipe"); }}>레시피 등록</button>
        <button className="th-btn pri" onClick={() => { setEdit(null); setModal("ing"); }}>식자재 등록</button>
      </PageHead>
      <PhotoHero kind="ingredient" onFile={(file) => setPhoto({ file, key: Date.now() })} />
      {tab !== "재고 실사" && <button className="th-fab" onClick={() => { setEdit(null); setModal("ing"); }} aria-label="식자재 등록">+ 식자재</button>}
      <div className="th-grid c4">
        <Kpi label="안전재고 미만" value={String(low.length)} unit="개" tone={low.length ? "neg" : undefined} sub={low.slice(0, 3).map((i) => i.name).join(", ") || "부족 품목 없음"} />
        <Kpi label="소비기한 3일 이내" value={String(exp.length)} unit="개" tone={exp.length ? "neg" : undefined} sub={exp.slice(0, 3).map((i) => i.name).join(", ") || "임박 품목 없음"} />
        <Kpi label="단가 10% 이상 인상" value={String(up.length)} unit="개" sub={up.slice(0, 2).map((i) => `${i.name} +${Math.round(((i.unitPrice - i.prevPrice!) / i.prevPrice!) * 100)}%`).join(", ") || "최근 인상 없음"} />
        <Kpi label="원가율 최고 메뉴" value={costs[0] ? costs[0].c.rate.toFixed(1) : "0"} unit="%" sub={costs[0]?.r.menu ?? "레시피를 등록해 주세요"} />
      </div>

      <div className="th-card">
        <div className="th-cardhead"><Seg value={tab} options={["재고", "메뉴 원가", "발주 제안", "재고 실사"] as const} onChange={setTab} /></div>

        {tab === "재고" && (ings.length === 0 ? <Empty>식자재를 등록해 주세요</Empty> : (
          <><div className="th-mcards">{ings.map((i) => (
            <div className="th-mcard" key={i.id}>
              <div className="grow">
                <div className="l1"><b>{i.name}</b>{i.stock < i.safety ? <span className="th-tag bad">재고 부족</span> : <span className="th-tag good">적정</span>}</div>
                <div className="l2">{storeName(i.storeId)} · {i.category}{i.vendor ? ` · ${i.vendor}` : ""}</div>
                <div className="l2">안전재고 {i.safety}{i.unit} · 단가 {i.unitPrice.toLocaleString("ko-KR")}원{i.expiry ? ` · 소비기한 ${i.expiry.slice(5)}` : ""}</div>
              </div>
              <div className="side"><b className={i.stock < i.safety ? "th-neg" : ""}>{i.stock}{i.unit}</b><button className="th-btn sm ghost" onClick={() => { setEdit(i); setModal("ing"); }}>수정</button></div>
            </div>
          ))}</div>
          <div className="th-tablewrap th-desk"><table>
            <thead><tr><th>품목</th><th>매장</th><th className="num">재고</th><th className="num">안전재고</th><th className="num">단가</th><th>거래처</th><th>소비기한</th><th>상태</th><th /></tr></thead>
            <tbody>{ings.map((i) => (
              <tr key={i.id}>
                <td className="th-strong">{i.name} <span className="th-muted th-small">{i.category}</span></td><td>{storeName(i.storeId)}</td>
                <td className="num">{i.stock}{i.unit}</td><td className="num th-muted">{i.safety}{i.unit}</td>
                <td className="num">{i.unitPrice.toLocaleString("ko-KR")}{i.prevPrice && i.prevPrice !== i.unitPrice ? <div className={`th-small ${i.unitPrice > i.prevPrice ? "th-neg" : "th-pos"}`}>직전 {i.prevPrice.toLocaleString("ko-KR")}</div> : null}</td>
                <td>{i.vendor}</td><td>{i.expiry ?? ""}</td>
                <td>{i.stock < i.safety ? <span className="th-tag bad">재고 부족</span> : <span className="th-tag good">적정</span>}</td>
                <td className="num"><button className="th-btn sm ghost" onClick={() => { setEdit(i); setModal("ing"); }}>수정</button><button className="th-btn sm ghost danger" onClick={() => confirm(`${i.name}을(를) 삭제할까요?`) && th.remove(i.id)}>삭제</button></td>
              </tr>
            ))}</tbody>
          </table></div></>
        ))}

        {tab === "메뉴 원가" && (
          <>
            {noRecipe.length > 0 && <p className="th-banner">최근 7일 판매 메뉴 중 레시피가 없는 메뉴: {noRecipe.slice(0, 8).join(", ")}{noRecipe.length > 8 ? ` 외 ${noRecipe.length - 8}개` : ""}. 레시피를 등록해야 원가와 사용량이 계산됩니다.</p>}
            {costs.length === 0 ? <Empty>레시피를 등록하면 메뉴별 원가율이 계산됩니다</Empty> : (
              <><div className="th-mcards">{costs.map(({ r, c }) => (
                <div className="th-mcard" key={r.id}>
                  <div className="grow">
                    <div className="l1"><b>{r.menu}</b>{c.missing > 0 && <span className="th-tag warn">재료 {c.missing}개 누락</span>}</div>
                    <div className="l2">{storeName(r.storeId)} · 판매가 {r.price.toLocaleString("ko-KR")} · 원가 {c.cost.toLocaleString("ko-KR")}</div>
                  </div>
                  <div className="side"><b className={c.rate > th.settings(r.storeId).costCap ? "th-neg" : ""}>{c.rate}%</b><button className="th-btn sm ghost" onClick={() => { setEditRecipe(r); setModal("recipe"); }}>수정</button></div>
                </div>
              ))}</div>
              <div className="th-tablewrap th-desk"><table>
                <thead><tr><th>메뉴</th><th>매장</th><th className="num">판매가</th><th className="num">원가</th><th className="num">원가율</th><th className="num">7일 판매</th><th /></tr></thead>
                <tbody>{costs.map(({ r, c }) => {
                  const cap = th.settings(r.storeId).costCap;
                  return (
                    <tr key={r.id}>
                      <td className="th-strong">{r.menu}{c.missing > 0 && <span className="th-tag warn" style={{ marginLeft: 6 }}>재료 {c.missing}개 누락</span>}</td><td>{storeName(r.storeId)}</td>
                      <td className="num">{r.price.toLocaleString("ko-KR")}</td><td className="num">{c.cost.toLocaleString("ko-KR")}</td>
                      <td className={`num th-strong ${c.rate > cap ? "th-neg" : ""}`}>{c.rate}%</td>
                      <td className="num">{week.filter((s) => s.storeId === r.storeId && s.menu.replace(/\s/g, "") === r.menu.replace(/\s/g, "")).reduce((a, s) => a + s.qty, 0)}</td>
                      <td className="num"><button className="th-btn sm ghost" onClick={() => { setEditRecipe(r); setModal("recipe"); }}>수정</button><button className="th-btn sm ghost danger" onClick={() => th.remove(r.id)}>삭제</button></td>
                    </tr>
                  );
                })}</tbody>
              </table></div></>
            )}
            <p className="th-small th-muted" style={{ marginTop: 8 }}>원가는 식자재의 최신 단가 × 레시피 사용량입니다. 원가율이 매장 설정의 상한을 넘으면 빨간색으로 표시합니다.</p>
          </>
        )}

        {tab === "발주 제안" && (Object.keys(orders).length === 0 ? <Empty>지금 발주가 필요한 품목이 없습니다</Empty> : Object.entries(orders).map(([vendor, lines]) => (
          <div key={vendor} style={{ marginBottom: 18 }}>
            <div className="th-cardhead"><h3>{vendor}</h3>
              <div className="th-actions">{[...new Set(lines.map((l) => ings.find((i) => i.id === l.ingredientId)!.storeId))].map((sid) => {
                const mine = lines.filter((l) => ings.find((i) => i.id === l.ingredientId)!.storeId === sid);
                const txt = orderText(storeName(sid), vendor, mine, th.today);
                return <span key={sid} className="th-actions"><button className="th-btn sm" onClick={() => navigator.clipboard.writeText(txt).then(() => th.toast("발주서를 복사했습니다."))}>{storeName(sid)} 발주서 복사</button><button className="th-btn sm" onClick={() => download(`발주서_${storeName(sid)}_${vendor}_${th.today}.txt`, txt, "text/plain;charset=utf-8")}>저장</button></span>;
              })}</div>
            </div>
            <div className="th-mcards">{lines.map((l) => (
              <div className="th-mcard" key={l.ingredientId}>
                <div className="grow">
                  <div className="l1"><b>{l.name}</b>{l.daysLeft != null && l.daysLeft <= 3 && <span className="th-tag bad">{l.daysLeft}일 남음</span>}</div>
                  <div className="l2">{storeName(ings.find((i) => i.id === l.ingredientId)!.storeId)} · 재고 {l.stock}{l.unit} / 안전 {l.safety}{l.unit}{l.dailyUse ? ` · 하루 ${l.dailyUse}` : ""}</div>
                </div>
                <div className="side"><span className="th-small th-muted">제안</span><b>{l.suggest}{l.unit}</b></div>
              </div>
            ))}</div>
            <div className="th-tablewrap th-desk"><table>
              <thead><tr><th>품목</th><th>매장</th><th className="num">재고</th><th className="num">안전재고</th><th className="num">하루 사용</th><th className="num">남은 일수</th><th className="num">제안 수량</th></tr></thead>
              <tbody>{lines.map((l) => <tr key={l.ingredientId}><td className="th-strong">{l.name}</td><td>{storeName(ings.find((i) => i.id === l.ingredientId)!.storeId)}</td><td className="num">{l.stock}{l.unit}</td><td className="num th-muted">{l.safety}{l.unit}</td><td className="num">{l.dailyUse || "-"}</td><td className={`num ${l.daysLeft != null && l.daysLeft <= 3 ? "th-neg" : ""}`}>{l.daysLeft ?? "-"}</td><td className="num th-strong">{l.suggest}{l.unit}</td></tr>)}</tbody>
            </table></div>
          </div>
        )))}
        {tab === "발주 제안" && <p className="th-small th-muted">안전재고 미만이거나, 최근 7일 평균 사용량으로 3일 안에 바닥나는 품목입니다. 제안 수량은 안전재고의 2배와 7일 사용량 중 큰 값까지 채우는 양입니다.</p>}

        {tab === "재고 실사" && (ings.length === 0 ? <Empty>식자재를 등록해 주세요</Empty> : (
          <>
            <div className="th-mcards">{ings.map((i) => { const last = counts.find((c) => c.ingredientId === i.id); return (
              <div className="th-mcard" key={i.id}>
                <div className="grow">
                  <div className="l1"><b>{i.name}</b></div>
                  <div className="l2">{storeName(i.storeId)} · 장부 {i.stock}{i.unit} · 이론 {theoretical(i)}{i.unit}</div>
                  {last && <div className={`l2 ${lossRate(last) >= 5 ? "th-neg" : ""}`}>최근 로스율 {lossRate(last)}% ({last.date.slice(5)})</div>}
                </div>
                <input className="th-input" style={{ width: 104, flex: "none" }} inputMode="decimal" placeholder={`수량(${i.unit})`} aria-label={`${i.name} 실사 수량`} value={counted[i.id] ?? ""} onChange={(e) => setCounted({ ...counted, [i.id]: e.target.value })} />
              </div>); })}</div>
            <div className="th-tablewrap th-desk"><table>
              <thead><tr><th>품목</th><th>매장</th><th className="num">장부 재고</th><th className="num">이론 재고</th><th>실사 수량</th><th className="num">최근 로스율</th></tr></thead>
              <tbody>{ings.map((i) => { const last = counts.find((c) => c.ingredientId === i.id); return (
                <tr key={i.id}><td className="th-strong">{i.name}</td><td>{storeName(i.storeId)}</td><td className="num">{i.stock}{i.unit}</td><td className="num">{theoretical(i)}{i.unit}</td>
                  <td><input className="th-input" style={{ width: 110 }} inputMode="decimal" placeholder="세어 본 수량" value={counted[i.id] ?? ""} onChange={(e) => setCounted({ ...counted, [i.id]: e.target.value })} /></td>
                  <td className={`num ${last && lossRate(last) >= 5 ? "th-neg" : ""}`}>{last ? `${lossRate(last)}% (${last.date.slice(5)})` : "-"}</td></tr>); })}</tbody>
            </table></div>
            <div className="th-actions" style={{ marginTop: 12, justifyContent: "space-between" }}><span className="th-small th-muted">이론 재고 = 장부 재고 − 마지막 실사 이후 판매 수량 × 레시피 사용량. 저장하면 장부 재고가 실사 수량으로 바뀝니다.</span><button className="th-btn pri" onClick={saveCounts}>실사 저장</button></div>
          </>
        ))}
      </div>

      {modal === "ing" && <IngForm item={edit} onClose={() => setModal(null)} />}
      {modal === "recipe" && <RecipeForm item={editRecipe} onClose={() => setModal(null)} />}
      {modal === "import" && <ImportWizard only={["menusale"]} onClose={() => setModal(null)} />}
      {photo && <IngredientPhotoModal key={photo.key} initialFile={photo.file} onClose={() => setPhoto(null)} />}
    </>
  );
}

function IngForm({ item, onClose }: { item: Ingredient | null; onClose: () => void }) {
  const th = useTh();
  const def = useDefaultStore();
  const [f, setF] = useState({ storeId: item?.storeId ?? def, name: item?.name ?? "", category: item?.category ?? "육류", unit: item?.unit ?? "kg", stock: String(item?.stock ?? ""), safety: String(item?.safety ?? ""), unitPrice: item?.unitPrice ?? 0, vendor: item?.vendor ?? "", expiry: item?.expiry ?? "" });
  async function submit() {
    if (!f.name.trim()) return th.toast("품목 이름을 입력해 주세요.", true);
    const price = f.unitPrice;
    const rec: Ingredient = { ...(item ?? { id: uid("ing"), kind: "ingredient" }), storeId: f.storeId, name: f.name.trim(), category: f.category, unit: f.unit, stock: Number(f.stock) || 0, safety: Number(f.safety) || 0, unitPrice: price, prevPrice: item && item.unitPrice !== price ? item.unitPrice : item?.prevPrice, vendor: f.vendor || undefined, expiry: f.expiry || undefined } as Ingredient;
    if (await th.save(rec)) { th.toast("저장했습니다."); onClose(); }
  }
  const s = (k: "name" | "unit" | "vendor" | "stock" | "safety" | "expiry") => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title={item ? "식자재 수정" : "식자재 등록"} onClose={onClose}>
      <div className="th-form">
        <Field label="매장"><StoreSelect value={f.storeId} onChange={(storeId) => setF({ ...f, storeId })} /></Field>
        <Field label="품목"><input className="th-input" value={f.name} onChange={s("name")} /></Field>
        <Field label="분류"><select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{["육류", "수산", "채소", "곡물", "유제품", "면류", "소스·양념", "주류", "음료", "소모품", "기타"].map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="단위"><input className="th-input" value={f.unit} onChange={s("unit")} /></Field>
        <Field label="현재 재고"><input className="th-input" inputMode="decimal" value={f.stock} onChange={s("stock")} /></Field>
        <Field label="안전재고"><input className="th-input" inputMode="decimal" value={f.safety} onChange={s("safety")} /></Field>
        <Field label="단가(단위당, 원)"><WonInput className="th-input" value={f.unitPrice} onValueChange={(unitPrice) => setF({ ...f, unitPrice })} /></Field>
        <Field label="거래처"><input className="th-input" value={f.vendor} onChange={s("vendor")} /></Field>
        <Field label="소비기한"><input className="th-input" type="date" value={f.expiry} onChange={s("expiry")} /></Field>
      </div>
      <div className="th-actions" style={{ marginTop: 14, justifyContent: "flex-end" }}><button className="th-btn pri" onClick={submit}>저장</button></div>
    </Modal>
  );
}

function RecipeForm({ item, onClose }: { item: Recipe | null; onClose: () => void }) {
  const th = useTh();
  const def = useDefaultStore();
  const [storeId, setStoreId] = useState<StoreId>(item?.storeId ?? def);
  const [menu, setMenu] = useState(item?.menu ?? "");
  const [price, setPrice] = useState(item?.price ?? 0);
  const [lines, setLines] = useState<RecipeLine[]>(item?.lines ?? []);
  const ings = th.all<Ingredient>("ingredient").filter((i) => i.storeId === storeId);
  const draft: Recipe = { id: "x", kind: "recipe", storeId, menu, price, lines };
  const c = menuCost(draft, ings);
  async function submit() {
    if (!menu.trim() || !price) return th.toast("메뉴 이름과 판매가를 입력해 주세요.", true);
    if (await th.save({ ...draft, id: item?.id ?? uid("rc"), menu: menu.trim(), lines: lines.filter((l) => l.ingredientId && l.qty > 0) })) { th.toast("저장했습니다."); onClose(); }
  }
  return (
    <Modal title={item ? "레시피 수정" : "레시피 등록"} onClose={onClose}>
      <div className="th-form">
        <Field label="매장"><select value={storeId} onChange={(e) => { setStoreId(e.target.value as StoreId); setLines([]); }}>{STORES.filter((s) => th.stores.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="메뉴 이름(판매 파일의 이름과 같게)"><input className="th-input" value={menu} onChange={(e) => setMenu(e.target.value)} /></Field>
        <Field label="판매가(원)"><WonInput className="th-input" value={price} onValueChange={setPrice} /></Field>
      </div>
      <div className="th-cardhead" style={{ marginTop: 14 }}><h3>재료</h3><button className="th-btn sm" disabled={!ings.length} onClick={() => setLines([...lines, { ingredientId: ings[0].id, qty: 0 }])}>재료 추가</button></div>
      {!ings.length && <p className="th-small th-muted">이 매장에 등록된 식자재가 없습니다. 식자재를 먼저 등록해 주세요.</p>}
      {lines.map((l, i) => { const g = ings.find((x) => x.id === l.ingredientId); return (
        <div className="th-row" key={i}>
          <select value={l.ingredientId} onChange={(e) => setLines(lines.map((x, k) => (k === i ? { ...x, ingredientId: e.target.value } : x)))}>{ings.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.unit})</option>)}</select>
          <input className="th-input" style={{ width: 110 }} inputMode="decimal" placeholder="1인분 사용량" value={l.qty || ""} onChange={(e) => setLines(lines.map((x, k) => (k === i ? { ...x, qty: Number(e.target.value) || 0 } : x)))} />
          <span className="th-muted th-small" style={{ width: 90 }}>{g ? `${Math.round(g.unitPrice * l.qty).toLocaleString("ko-KR")}원` : ""}</span>
          <button className="th-btn sm ghost danger" onClick={() => setLines(lines.filter((_, k) => k !== i))}>삭제</button>
        </div>); })}
      <p style={{ marginTop: 12 }}>원가 <b>{c.cost.toLocaleString("ko-KR")}원</b> · 원가율 <b className={c.rate > th.settings(storeId).costCap ? "th-neg" : ""}>{c.rate}%</b></p>
      <div className="th-actions" style={{ marginTop: 8, justifyContent: "flex-end" }}><button className="th-btn pri" onClick={submit}>저장</button></div>
    </Modal>
  );
}
