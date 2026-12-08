"use client";

import { useEffect, useRef, useState } from "react";
import { useTh, uid } from "@th/lib/store";
import { Empty, Field, Modal, PageHead, Seg, StoreSelect, shrinkImage, useDefaultStore } from "@th/components/ui";
import { STORES, storeName } from "@th/lib/stores";
import { addDays } from "@th/lib/finance";
import { canComplete, completion, itemsToGenerate } from "@th/lib/checklist";
import type { CheckItem, CheckTemplate } from "@th/lib/types";
import { thGetPhoto, thSavePhoto } from "@th/server/actions";

type Filter = "전체" | "미완료" | "완료";
const DAYS = ["일", "월", "화", "수", "목", "금", "토"];

export default function Checklist() {
  const th = useTh();
  const [date, setDate] = useState(th.today);
  const [filter, setFilter] = useState<Filter>("전체");
  const [modal, setModal] = useState<null | "add" | "tpl">(null);
  const [photo, setPhoto] = useState("");
  const templates = th.all<CheckTemplate>("checkTemplate");
  const allItems = th.all<CheckItem>("checkItem");
  const generated = useRef("");

  // 오늘 날짜를 열면 반복 템플릿에서 오늘 항목을 만든다(이미 있으면 건너뜀).
  useEffect(() => {
    if (!th.ready || date !== th.today || generated.current === date) return;
    generated.current = date;
    const fresh = itemsToGenerate(templates, allItems, date);
    if (fresh.length) th.save(fresh);
  }, [th, date, templates, allItems]);

  const items = th.of<CheckItem>("checkItem").filter((c) => c.date === date);
  const shown = items.filter((c) => filter === "전체" || (filter === "완료" ? c.done : !c.done)).sort((a, b) => Number(a.done) - Number(b.done) || Number(!!b.priority) - Number(!!a.priority));

  async function toggle(c: CheckItem) {
    if (!c.done && !canComplete(c)) return th.toast("사진 필수 항목입니다. 사진을 먼저 올려 주세요.", true);
    await th.save({ ...c, done: !c.done, doneBy: !c.done ? th.userName : undefined });
  }
  async function attach(c: CheckItem, file?: File) {
    if (!file) return;
    try {
      const url = await shrinkImage(file, 1000, 0.65);
      let ref = url;
      if (th.mode === "live") { const r = await thSavePhoto(c.storeId, url); if (!r.ok) return th.toast(r.error, true); ref = r.data; }
      await th.save({ ...c, photo: ref });
      th.toast("사진을 올렸습니다.");
    } catch (e) { th.toast((e as Error).message, true); }
  }
  async function view(c: CheckItem) {
    if (!c.photo) return;
    if (c.photo.startsWith("data:")) return setPhoto(c.photo);
    const r = await thGetPhoto(c.photo);
    if (r.ok) setPhoto(r.data); else th.toast(r.error, true);
  }

  return (
    <>
      <PageHead eyebrow="THE DETAILS MAKE THE DIFFERENCE" title="업무 체크리스트" lead="반복 루틴은 요일마다 자동으로 만들어지고, 사진 필수 항목은 사진 없이 완료되지 않습니다.">
        <button className="th-btn" onClick={() => setModal("tpl")}>반복 루틴 관리</button>
        <button className="th-btn pri" onClick={() => setModal("add")}>업무 등록</button>
      </PageHead>

      <div className="th-grid c4">
        {STORES.filter((s) => th.storeIds.includes(s.id)).map((s) => { const c = completion(items.filter((i) => i.storeId === s.id)); return (
          <div className="th-card th-kpi" key={s.id}><div className="lbl">{s.name}</div><div className="val">{c.rate}<small>%</small></div><div className={`th-bar${c.rate === 100 && c.total ? " good" : ""}`} style={{ marginTop: 6 }}><i style={{ width: `${c.rate}%` }} /></div><div className="sub">{c.done} / {c.total} 완료</div></div>); })}
      </div>

      <div className="th-card">
        <div className="th-cardhead"><Seg value={filter} options={["전체", "미완료", "완료"] as const} onChange={setFilter} />
          <div className="th-actions"><button className="th-btn sm" onClick={() => setDate(addDays(date, -1))}>이전</button><input className="th-input" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} style={{ width: 150 }} /><button className="th-btn sm" onClick={() => setDate(addDays(date, 1))}>다음</button></div>
        </div>
        {shown.length === 0 ? <Empty>이 날짜에 해당하는 업무가 없습니다</Empty> : (
          <div className="th-list">{shown.map((c) => (
            <div className="th-row" key={c.id}>
              <input type="checkbox" className="th-check" checked={c.done} onChange={() => toggle(c)} aria-label={`${c.title} 완료`} />
              <div className="grow"><span style={{ textDecoration: c.done ? "line-through" : "none", color: c.done ? "var(--sub)" : undefined }}>{c.title}</span><div className="th-muted th-small">{storeName(c.storeId)}{c.doneBy ? ` · ${c.doneBy} 완료` : ""}</div></div>
              {c.priority && !c.done && <span className="th-tag warn">우선 확인</span>}
              {c.photoRequired && !c.photo && <span className="th-tag bad">사진 필수</span>}
              {c.photo ? <button className="th-btn sm" onClick={() => view(c)}>사진 보기</button> : <label className="th-btn sm">사진<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => attach(c, e.target.files?.[0])} /></label>}
              <button className="th-btn sm ghost danger" onClick={() => th.remove(c.id)}>삭제</button>
            </div>
          ))}</div>
        )}
      </div>

      {modal === "add" && <AddItem date={date} onClose={() => setModal(null)} />}
      {modal === "tpl" && <Templates onClose={() => setModal(null)} />}
      {photo && <Modal title="증빙 사진" onClose={() => setPhoto("")}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={photo} alt="증빙 사진" style={{ maxWidth: "100%", borderRadius: 10 }} /></Modal>}
    </>
  );
}

function AddItem({ date, onClose }: { date: string; onClose: () => void }) {
  const th = useTh();
  const [f, setF] = useState({ storeId: useDefaultStore(), title: "", priority: false, photoRequired: false });
  return (
    <Modal title="업무 등록" onClose={onClose}>
      <div className="th-form">
        <Field label="매장"><StoreSelect value={f.storeId} onChange={(storeId) => setF({ ...f, storeId })} /></Field>
        <Field label="업무" wide><input className="th-input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
      </div>
      <div className="th-actions" style={{ marginTop: 10 }}>
        <label className="th-small"><input type="checkbox" checked={f.priority} onChange={(e) => setF({ ...f, priority: e.target.checked })} /> 우선 확인</label>
        <label className="th-small"><input type="checkbox" checked={f.photoRequired} onChange={(e) => setF({ ...f, photoRequired: e.target.checked })} /> 사진 필수</label>
        <button className="th-btn pri" style={{ marginLeft: "auto" }} onClick={async () => { if (!f.title.trim()) return; if (await th.save({ id: uid("ci"), kind: "checkItem", storeId: f.storeId, date, title: f.title.trim(), done: false, priority: f.priority, photoRequired: f.photoRequired })) onClose(); }}>등록</button>
      </div>
    </Modal>
  );
}

function Templates({ onClose }: { onClose: () => void }) {
  const th = useTh();
  const [f, setF] = useState({ storeId: useDefaultStore(), title: "", phase: "오픈" as CheckTemplate["phase"], days: [0, 1, 2, 3, 4, 5, 6], priority: false, photoRequired: false });
  const list = th.all<CheckTemplate>("checkTemplate");
  return (
    <Modal title="반복 루틴 관리" onClose={onClose}>
      <div className="th-form">
        <Field label="매장"><StoreSelect value={f.storeId} onChange={(storeId) => setF({ ...f, storeId })} /></Field>
        <Field label="구분"><select value={f.phase} onChange={(e) => setF({ ...f, phase: e.target.value as CheckTemplate["phase"] })}>{["오픈", "마감", "주간", "월간"].map((p) => <option key={p}>{p}</option>)}</select></Field>
        <Field label="업무" wide><input className="th-input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
      </div>
      <div className="th-actions" style={{ marginTop: 10 }}>
        <div className="th-seg">{DAYS.map((d, i) => <button key={d} className={f.days.includes(i) ? "on" : ""} onClick={() => setF({ ...f, days: f.days.includes(i) ? f.days.filter((x) => x !== i) : [...f.days, i] })}>{d}</button>)}</div>
        <label className="th-small"><input type="checkbox" checked={f.priority} onChange={(e) => setF({ ...f, priority: e.target.checked })} /> 우선 확인</label>
        <label className="th-small"><input type="checkbox" checked={f.photoRequired} onChange={(e) => setF({ ...f, photoRequired: e.target.checked })} /> 사진 필수</label>
        <button className="th-btn pri" style={{ marginLeft: "auto" }} onClick={async () => { if (!f.title.trim() || !f.days.length) return th.toast("업무와 요일을 지정해 주세요.", true); if (await th.save({ id: uid("ct"), kind: "checkTemplate", storeId: f.storeId, title: f.title.trim(), phase: f.phase, days: f.days, priority: f.priority, photoRequired: f.photoRequired })) setF({ ...f, title: "" }); }}>추가</button>
      </div>
      <div className="th-list" style={{ marginTop: 14 }}>
        {list.length === 0 ? <Empty>등록된 반복 루틴이 없습니다</Empty> : list.map((t) => (
          <div className="th-row" key={t.id}><div className="grow">[{t.phase}] {t.title}<div className="th-muted th-small">{storeName(t.storeId)} · {t.days.length === 7 ? "매일" : t.days.slice().sort().map((d) => DAYS[d]).join("·")}{t.photoRequired ? " · 사진 필수" : ""}</div></div><button className="th-btn sm ghost danger" onClick={() => th.remove(t.id)}>삭제</button></div>
        ))}
      </div>
    </Modal>
  );
}
