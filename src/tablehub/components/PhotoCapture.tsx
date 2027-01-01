"use client";

// 사진·캡처 자동 입력 공용 부품 — 예약·고객 / 식자재·원가 / 근무 스케줄 3곳이 같이 쓴다.
// 상단 히어로(카메라 촬영·앨범 선택) → 서버 인식(thReadPhoto) → 미리보기(수정·체크) → 1탭 일괄 등록.
import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { useTh, uid } from "@th/lib/store";
import { Field, Modal, StoreSelect, shrinkImage, useDefaultStore } from "@th/components/ui";
import { WonInput } from "@th/components/WonInput";
import { storeName } from "@th/lib/stores";
import { shiftHours } from "@th/lib/payroll";
import { customerHistory } from "@th/lib/reviews";
import {
  ING_CATEGORIES, PHOTO_CHANNELS, PHOTO_UNSURE_LABEL, applyPhotoIngredients, buildPhotoReservations, buildPhotoShifts,
  ingredientDupFlags, matchIngredient, matchStaff, reservationDupFlags, samplePhotoIngredients, samplePhotoReservations,
  samplePhotoShifts, shiftDupFlags,
  type PhotoIngredient, type PhotoKind, type PhotoReservation, type PhotoShiftRow,
} from "@th/lib/photoInput";
import type { Ingredient, Mode, Reservation, Shift, Staff, StoreId } from "@th/lib/types";
import { thReadPhoto, thResvNotify, type PhotoReadResult } from "@th/server/actions";

function CameraIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l1.1-1.8h6.4L16.3 6h1.2A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5z" /><circle cx="12" cy="12.4" r="3.4" /></svg>;
}
function AlbumIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><circle cx="9" cy="10" r="1.6" /><path d="m4.5 17 4.7-4.4 3.3 3 2.6-2.2 4.4 3.8" /></svg>;
}

const HERO: Record<PhotoKind, { title: string; desc: string; foot: string }> = {
  reservation: {
    title: "사진·캡처로 예약 입력",
    desc: "캐치테이블·네이버·카카오톡·메모장 캡처를 올리면 여러 예약의 날짜·시간·이름·인원·연락처를 한 번에 읽어 미리보기로 보여 드립니다.",
    foot: "저장 전 미리보기에서 한 번만 확인",
  },
  ingredient: {
    title: "사진·캡처로 식자재 입력",
    desc: "거래명세서·발주서·메모장·화이트보드 사진에서 품목·수량·단가·거래처를 한 번에 읽어 재고와 단가에 반영합니다.",
    foot: "기존 품목은 업데이트 · 새 품목은 신규 등록",
  },
  shift: {
    title: "사진·캡처로 근무표 입력",
    desc: "달력·엑셀·메모장·카카오톡 근무표 캡처에서 날짜·직원·출근·퇴근 시간을 한 번에 읽어 근무 스케줄에 넣습니다.",
    foot: "등록된 직원 이름과 자동으로 맞춰 드립니다",
  },
};

/** 각 화면 맨 위 히어로 카드 — 카메라 촬영·앨범(캡처) 선택을 고르면 바로 인식 미리보기가 열린다. */
export function PhotoHero({ kind, onFile }: { kind: PhotoKind; onFile: (f: File) => void }) {
  const c = HERO[kind];
  const pick = (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); };
  return (
    <section className="th-shot th-photohero" aria-label={c.title}>
      <div className="eyebrow">사진·캡처 자동 입력</div>
      <h2>{c.title}</h2>
      <p>{c.desc}</p>
      <div className="th-shotbtns">
        <label className="th-shotbtn pri">
          <input type="file" accept="image/*" capture="environment" onChange={pick} aria-label={`${c.title} 카메라로 촬영`} />
          <CameraIcon />카메라로 촬영
        </label>
        <label className="th-shotbtn">
          <input type="file" accept="image/*" onChange={pick} aria-label={`${c.title} 앨범·캡처에서 선택`} />
          <AlbumIcon />앨범·캡처에서 선택
        </label>
      </div>
      <div className="th-shotfoot">
        <span>{c.foot}</span>
      </div>
    </section>
  );
}

type PhotoLoad = { img: string; mode: "ai" | "demo" | "manual"; result?: PhotoReadResult; notice?: string };

/** 사진을 줄여 data URL 로 만들고, 실제 모드면 서버 인식(thReadPhoto)을 부른다. 체험 모드는 예시 결과를 쓴다. */
async function readPhotoFile(kind: PhotoKind, file: File, live: boolean, ai: boolean): Promise<PhotoLoad> {
  const img = await shrinkImage(file);
  if (!live) return { img, mode: "demo", notice: "체험 화면에서는 자동 인식을 하지 않습니다. 예시 결과를 확인해 보세요." };
  if (!ai) return { img, mode: "manual", notice: "AI 키가 없어 자동 인식을 할 수 없습니다. 아래에서 직접 입력해 주세요." };
  const r = await thReadPhoto(kind, img);
  if (!r.ok) throw new Error(r.error);
  return { img, mode: "ai", result: r.data };
}

function PhotoDrop({ img, busy, label, sub, onFile }: { img: string; busy: boolean; label: string; sub: string; onFile: (f: File) => void }) {
  const repick = (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); };
  return (
    <div className="th-shotdrop">
      {img ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={img} alt="사진·캡처" />
      ) : <span className="pdf">사진<br />없음</span>}
      <div className="grow">
        <b>{busy ? "사진을 읽고 있습니다…" : label}</b>
        <span>{busy ? "날짜·이름·품목·시간을 찾는 중" : sub}</span>
      </div>
      <div className="acts">
        <label className="th-btn sm"><input type="file" accept="image/*" capture="environment" onChange={repick} />다시 촬영</label>
        <label className="th-btn sm"><input type="file" accept="image/*" onChange={repick} />다른 사진</label>
      </div>
    </div>
  );
}

function UnsureBanner({ unsure }: { unsure: string[] }) {
  if (!unsure.length) return null;
  return <p className="th-banner" style={{ marginTop: 10 }}>흐리거나 추정한 칸이 있습니다: {unsure.map((u) => PHOTO_UNSURE_LABEL[u] ?? u).join(", ")}. 노란 칸을 확인해 주세요.</p>;
}

const unCls = (unsure: string[], key: string) => (unsure.includes(key) ? " unsure" : "");

/** 저장(서버 액션) 요청이 응답 없이 끊겨도 버튼이 「반영 중…」에 갇히지 않게 안내 문구를 만든다. */
function saveFailedText(e: unknown): string {
  const m = String((e as { message?: unknown })?.message ?? "").trim();
  return `저장하지 못했습니다${m ? `: ${m}` : ""}. 연결을 확인하고 다시 시도해 주세요.`;
}

/** 등록 직후 접수 문자(고객·대표)를 보내고 화면에 띄울 결과 문구를 돌려준다(예약 알림 붙여넣기와 같은 흐름). */
async function notifyReservation(mode: Mode, ids: string[], done: string): Promise<string> {
  if (mode !== "live") return `${done} (체험 모드에서는 문자를 보내지 않습니다)`;
  const r = await thResvNotify(ids);
  if (!r.ok) return `${done} 접수 문자는 보내지 못했습니다: ${r.error}`;
  if (r.data.note) return `${done} ${r.data.note}`;
  if (!r.data.customer && !r.data.owner) return `${done} 보낼 번호가 없어 접수 문자는 보내지 않았습니다.`;
  return `${done} 접수 문자: 고객 ${r.data.customer}건 · 대표 ${r.data.owner}건`;
}

// ── 예약·고객 ────────────────────────────────────────────────
type ResvRow = PhotoReservation & { on: boolean };

export function ReservationPhotoModal({ initialFile, onClose, onSaved }: { initialFile: File; onClose: () => void; onSaved?: (dates: string[]) => void }) {
  const th = useTh();
  const [storeId, setStoreId] = useState<StoreId>(useDefaultStore());
  const [img, setImg] = useState("");
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [unsure, setUnsure] = useState<string[]>([]);
  const [rows, setRows] = useState<ResvRow[]>([]);
  const all = th.all<Reservation>("reservation");
  const hist = useMemo(() => customerHistory(all), [all]);
  const dup = useMemo(() => reservationDupFlags(rows, all, storeId), [rows, all, storeId]);

  function setItems(items: PhotoReservation[]) {
    const flags = reservationDupFlags(items, all, storeId);
    setRows(items.map((r, i) => ({ ...r, on: !flags[i] && !!r.name && !!r.date })));
  }

  async function load(file: File) {
    setBusy(true); setNotice(""); setUnsure([]);
    try {
      const res = await readPhotoFile("reservation", file, th.mode === "live", th.ai);
      setImg(res.img);
      if (res.mode === "demo") { setNotice(res.notice ?? ""); setItems(samplePhotoReservations(th.today)); setBusy(false); return; }
      if (res.mode === "manual") { setNotice(res.notice ?? ""); setRows([]); setBusy(false); return; }
      const items = (res.result?.items ?? []) as PhotoReservation[];
      setUnsure(res.result?.unsure ?? []);
      setItems(items);
      setBusy(false);
      if (items.length) th.toast(`예약 ${items.length}건을 읽었습니다. 확인 후 등록하세요.`);
      else th.toast("예약을 찾지 못했습니다. 다른 캡처로 다시 시도해 주세요.", true);
    } catch (e) { setBusy(false); th.toast((e as Error).message, true); }
  }
  useEffect(() => { void load(initialFile); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [initialFile]);

  const upd = (i: number, p: Partial<ResvRow>) => setRows(rows.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const addBlank = () => setRows([...rows, { date: th.today, time: "18:00", name: "", party: 2, phone: "", channel: "전화", request: "", resvNo: "", on: true }]);
  const picked = rows.filter((r) => r.on && r.name.trim() && r.date);
  const channelList = (c: string) => ((PHOTO_CHANNELS as readonly string[]).includes(c) ? [...PHOTO_CHANNELS] : [c, ...PHOTO_CHANNELS]);

  async function submit() {
    if (saving) return;
    if (!picked.length) return th.toast("등록할 예약을 확인하거나 체크해 주세요.", true);
    setSaving(true);
    try {
      const { fresh, dup: skipped } = buildPhotoReservations(storeId, rows, all, () => uid("rs"));
      if (!fresh.length) return th.toast("이미 등록된 예약입니다.", true);
      const ok = await th.save(fresh);
      if (!ok) return;
      const dates = [...new Set(fresh.map((r) => r.date))].sort();
      onClose();
      onSaved?.(dates);
      // 예약은 이미 저장됐다. 접수 문자 알림이 실패해도 「저장하지 못했습니다」로 안내하지 않는다.
      const done = `${fresh.length}건 등록${skipped ? ` · 중복 ${skipped}건 제외` : ""}`;
      let msg = done;
      try { msg = await notifyReservation(th.mode, fresh.map((r) => r.id), done); }
      catch (e) { msg = `${done} (접수 문자는 보내지 못했습니다: ${(e as Error)?.message ?? "오류"})`; }
      th.toast(msg);
    } catch (e) {
      // 서버 액션이 거절·타임아웃되면 여기서 풀어 준다 — saving 이 true 로 남으면 다시 찍어도 버튼이 잠긴다.
      th.toast(saveFailedText(e), true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="사진·캡처로 예약 입력" onClose={onClose}>
      <div className="th-form" style={{ marginBottom: 10 }}><Field label="매장"><StoreSelect value={storeId} onChange={setStoreId} /></Field></div>
      <PhotoDrop img={img} busy={busy} label={rows.length ? `예약 ${rows.length}건을 읽었습니다` : "예약 사진·캡처"} sub="다른 사진으로 바꾸려면 오른쪽 버튼을 누르세요." onFile={load} />
      {busy ? <div className="th-shotbusy">사진에서 예약을 읽고 있습니다… 잠시만요</div> : (
        <>
          {notice && <p className="th-banner" style={{ marginTop: 10 }}>{notice}</p>}
          <UnsureBanner unsure={unsure} />
          {rows.length === 0 ? (
            <div className="th-actions" style={{ marginTop: 12 }}>
              <span className="th-small th-muted">읽은 예약이 없습니다. 다른 캡처로 다시 시도하거나 직접 추가해 주세요.</span>
              <button className="th-btn sm" onClick={addBlank}>빈 줄 추가</button>
            </div>
          ) : (
            <>
              <div className="th-photolist">
                {rows.map((r, i) => {
                  const h = hist.get(r.phone);
                  return (
                    <div className={`th-photorow${r.on ? "" : " off"}`} key={i}>
                      <div className="hd">
                        <label className="th-photock"><input type="checkbox" checked={r.on} onChange={(e) => upd(i, { on: e.target.checked })} aria-label={`${r.name || "예약"} 포함`} /><b>{r.name || "이름 없음"}</b></label>
                        {dup[i] && <span className="th-tag bad">중복 의심</span>}
                        {!r.date && <span className="th-tag warn">날짜 확인</span>}
                        {!r.time && <span className="th-tag warn">시간 확인</span>}
                        {h && h.noshows > 0 && <span className="th-tag bad">노쇼 {h.noshows}회</span>}
                        {h && h.visits >= 2 && <span className="th-tag good">{h.visits}회 방문</span>}
                      </div>
                      <div className="th-shotgrid">
                        <label className={`th-pf${unCls(unsure, "date")}`}><span>날짜</span><input type="date" value={r.date} onChange={(e) => upd(i, { date: e.target.value })} /></label>
                        <label className={`th-pf${unCls(unsure, "time")}`}><span>시간</span><input type="time" value={r.time} onChange={(e) => upd(i, { time: e.target.value })} /></label>
                        <label className={`th-pf${unCls(unsure, "name")}`}><span>예약자</span><input value={r.name} onChange={(e) => upd(i, { name: e.target.value })} /></label>
                        <label className={`th-pf${unCls(unsure, "party")}`}><span>인원</span><input inputMode="numeric" value={r.party || ""} onChange={(e) => upd(i, { party: Number(e.target.value.replace(/\D/g, "")) || 0 })} /></label>
                        <label className={`th-pf${unCls(unsure, "phone")}`}><span>연락처(선택)</span><input inputMode="tel" value={r.phone} placeholder="없음" onChange={(e) => upd(i, { phone: e.target.value.replace(/\D/g, "").slice(0, 11) })} /></label>
                        <label className={`th-pf${unCls(unsure, "channel")}`}><span>유입 채널</span><select value={r.channel} onChange={(e) => upd(i, { channel: e.target.value })}>{channelList(r.channel).map((c) => <option key={c}>{c}</option>)}</select></label>
                        <label className={`th-pf wide${unCls(unsure, "request")}`}><span>요청·메모</span><input value={r.request} onChange={(e) => upd(i, { request: e.target.value })} /></label>
                      </div>
                    </div>
                  );
                })}
              </div>
              <button className="th-shotsave" disabled={saving || !picked.length} onClick={submit}>{saving ? "등록 중…" : `체크한 ${picked.length}건 등록하기`}</button>
              <p className="th-small th-muted" style={{ margin: "8px 0 0" }}>체크한 예약을 {storeName(storeId)}에 확정으로 등록합니다. 중복 의심 줄은 체크해도 이미 등록된 예약이면 빠지고, 실제 모드에서는 확정 예약에 접수 문자를 보냅니다.</p>
            </>
          )}
        </>
      )}
    </Modal>
  );
}

// ── 식자재·원가 ──────────────────────────────────────────────
type IngRow = PhotoIngredient & { on: boolean; matchId: string };

export function IngredientPhotoModal({ initialFile, onClose }: { initialFile: File; onClose: () => void }) {
  const th = useTh();
  const [storeId, setStoreId] = useState<StoreId>(useDefaultStore());
  const [img, setImg] = useState("");
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [unsure, setUnsure] = useState<string[]>([]);
  const [rows, setRows] = useState<IngRow[]>([]);
  const allIngs = th.all<Ingredient>("ingredient");
  const ings = useMemo(() => allIngs.filter((i) => i.storeId === storeId), [allIngs, storeId]);
  const dup = useMemo(() => ingredientDupFlags(rows), [rows]);

  function setItems(items: PhotoIngredient[], sid: StoreId) {
    const list = allIngs.filter((i) => i.storeId === sid);
    setRows(items.map((it) => ({ ...it, on: true, matchId: matchIngredient(list, it.name)?.id ?? "" })));
  }

  async function load(file: File) {
    setBusy(true); setNotice(""); setUnsure([]);
    try {
      const res = await readPhotoFile("ingredient", file, th.mode === "live", th.ai);
      setImg(res.img);
      if (res.mode === "demo") { setNotice(res.notice ?? ""); setItems(samplePhotoIngredients(th.today), storeId); setBusy(false); return; }
      if (res.mode === "manual") { setNotice(res.notice ?? ""); setRows([]); setBusy(false); return; }
      const items = (res.result?.items ?? []) as PhotoIngredient[];
      setUnsure(res.result?.unsure ?? []);
      setItems(items, storeId);
      setBusy(false);
      if (items.length) th.toast(`식자재 ${items.length}개 품목을 읽었습니다. 확인 후 반영하세요.`);
      else th.toast("식자재 품목을 찾지 못했습니다. 다른 사진으로 다시 시도해 주세요.", true);
    } catch (e) { setBusy(false); th.toast((e as Error).message, true); }
  }
  useEffect(() => { void load(initialFile); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [initialFile]);

  function changeStore(next: StoreId) {
    setStoreId(next);
    const list = allIngs.filter((i) => i.storeId === next);
    setRows(rows.map((r) => ({ ...r, matchId: matchIngredient(list, r.name)?.id ?? "" })));
  }
  const upd = (i: number, p: Partial<IngRow>) => setRows(rows.map((x, k) => (k === i ? { ...x, ...p } : x)));
  // 이름을 고치면 기존 품목을 다시 찾는다(사람이 고른 저장 방식은 건드리지 않는다).
  function updName(i: number, name: string) {
    setRows(rows.map((r, k) => {
      if (k !== i) return r;
      const prevAuto = matchIngredient(ings, r.name)?.id ?? "";
      if (r.matchId && r.matchId !== prevAuto) return { ...r, name };
      return { ...r, name, matchId: matchIngredient(ings, name)?.id ?? "" };
    }));
  }
  const addBlank = () => setRows([...rows, { name: "", unit: "개", qty: 1, unitPrice: 0, vendor: "", expiry: "", category: "기타", on: true, matchId: "" }]);
  const picked = rows.filter((r) => r.on && r.name.trim());
  const pickedTotal = picked.reduce((a, r) => a + Math.round((r.qty || 0) * (r.unitPrice || 0)), 0);

  async function submit() {
    if (saving) return;
    if (!picked.length) return th.toast("반영할 품목을 확인하거나 체크해 주세요.", true);
    const before = new Set(allIngs.map((i) => i.id));
    const records = applyPhotoIngredients(allIngs, storeId, picked.map((r) => ({ name: r.name, unit: r.unit, qty: r.qty, unitPrice: r.unitPrice, vendor: r.vendor, expiry: r.expiry, category: r.category, matchId: r.matchId || undefined })), () => uid("ing"));
    if (!records.length) return th.toast("반영할 품목을 확인해 주세요.", true);
    setSaving(true);
    try {
      const ok = await th.save(records);
      if (!ok) return;
      const created = records.filter((r) => !before.has(r.id)).length;
      onClose();
      th.toast(`식자재 ${records.length}개 반영 · 신규 ${created}개 · 업데이트 ${records.length - created}개`);
    } catch (e) {
      // 서버 액션이 거절·타임아웃되면 여기서 풀어 준다 — saving 이 true 로 남으면 다시 찍어도 버튼이 잠긴다.
      th.toast(saveFailedText(e), true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="사진·캡처로 식자재 입력" onClose={onClose}>
      <div className="th-form" style={{ marginBottom: 10 }}><Field label="매장"><StoreSelect value={storeId} onChange={changeStore} /></Field></div>
      <PhotoDrop img={img} busy={busy} label={rows.length ? `식자재 ${rows.length}개 품목을 읽었습니다` : "식자재 사진·캡처"} sub="다른 사진으로 바꾸려면 오른쪽 버튼을 누르세요." onFile={load} />
      {busy ? <div className="th-shotbusy">사진에서 식자재 품목을 읽고 있습니다… 잠시만요</div> : (
        <>
          {notice && <p className="th-banner" style={{ marginTop: 10 }}>{notice}</p>}
          <UnsureBanner unsure={unsure} />
          {rows.length === 0 ? (
            <div className="th-actions" style={{ marginTop: 12 }}>
              <span className="th-small th-muted">읽은 품목이 없습니다. 다른 사진으로 다시 시도하거나 직접 추가해 주세요.</span>
              <button className="th-btn sm" onClick={addBlank}>빈 줄 추가</button>
            </div>
          ) : (
            <>
              <div className="th-photolist">
                {rows.map((r, i) => {
                  const g = r.matchId ? ings.find((x) => x.id === r.matchId) : undefined;
                  const unit = r.unit || g?.unit || "개";
                  const after = Math.round(((g?.stock ?? 0) + (r.qty || 0)) * 1000) / 1000;
                  return (
                    <div className={`th-photorow${r.on ? "" : " off"}`} key={i}>
                      <div className="hd">
                        <label className="th-photock"><input type="checkbox" checked={r.on} onChange={(e) => upd(i, { on: e.target.checked })} aria-label={`${r.name || "품목"} 포함`} /><b>{r.name || "품목 이름 없음"}</b></label>
                        {g ? <span className="th-tag good">기존 품목</span> : <span className="th-tag dark">신규 등록</span>}
                        {dup[i] && <span className="th-tag bad">중복 의심</span>}
                        {!r.qty && <span className="th-tag warn">수량 확인</span>}
                      </div>
                      <div className="th-shotgrid">
                        <label className={`th-pf${unCls(unsure, "name")}`}><span>품목</span><input value={r.name} onChange={(e) => updName(i, e.target.value)} /></label>
                        <label className={`th-pf${unCls(unsure, "category")}`}><span>분류</span><select value={r.category} onChange={(e) => upd(i, { category: e.target.value })}>{ING_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
                        <label className={`th-pf${unCls(unsure, "qty")}`}><span>수량</span><input inputMode="decimal" value={r.qty || ""} onChange={(e) => upd(i, { qty: Number(e.target.value.replace(/[^0-9.]/g, "")) || 0 })} /></label>
                        <label className={`th-pf${unCls(unsure, "unit")}`}><span>단위</span><input value={r.unit} onChange={(e) => upd(i, { unit: e.target.value })} /></label>
                        <label className={`th-pf${unCls(unsure, "unitPrice")}`}><span>단가(원)</span><WonInput value={r.unitPrice} onValueChange={(unitPrice) => upd(i, { unitPrice })} /></label>
                        <label className={`th-pf${unCls(unsure, "expiry")}`}><span>소비기한</span><input type="date" value={r.expiry} onChange={(e) => upd(i, { expiry: e.target.value })} /></label>
                        <label className={`th-pf wide${unCls(unsure, "vendor")}`}><span>거래처</span><input value={r.vendor} onChange={(e) => upd(i, { vendor: e.target.value })} /></label>
                        <label className="th-pf wide"><span>저장 방식 · 기존 품목 업데이트 / 신규 등록</span>
                          <select value={r.matchId} onChange={(e) => upd(i, { matchId: e.target.value })}>
                            <option value="">신규 품목으로 등록</option>
                            {ings.map((x) => <option key={x.id} value={x.id}>기존 품목 업데이트 · {x.name} (재고 {x.stock}{x.unit} · 단가 {x.unitPrice.toLocaleString("ko-KR")})</option>)}
                          </select>
                        </label>
                      </div>
                      <p className="th-photohint">{g ? `저장하면 재고 ${g.stock}${g.unit} + ${r.qty}${unit} = ${after}${unit} · 단가는 ${r.unitPrice ? r.unitPrice.toLocaleString("ko-KR") : g.unitPrice.toLocaleString("ko-KR")}원으로 바뀝니다.` : "새 품목으로 등록됩니다(재고 = 수량, 안전재고 0)."}</p>
                    </div>
                  );
                })}
              </div>
              <div className="th-photototal"><span>체크한 {picked.length}개 품목 · 금액 합계(수량×단가)</span><b>{pickedTotal.toLocaleString("ko-KR")}원</b></div>
              <button className="th-shotsave" disabled={saving || !picked.length} onClick={submit}>{saving ? "반영 중…" : `체크한 ${picked.length}개 반영하기`}</button>
              <p className="th-small th-muted" style={{ margin: "8px 0 0" }}>기존 품목은 재고를 더하고 단가를 갱신하며, 새 품목은 {storeName(storeId)}의 식자재로 등록됩니다. 저장 전에 수량·단가를 꼭 확인해 주세요.</p>
            </>
          )}
        </>
      )}
    </Modal>
  );
}

// ── 근무 스케줄 ──────────────────────────────────────────────
type ShiftRow = PhotoShiftRow & { on: boolean; staffId: string };

export function ShiftPhotoModal({ initialFile, onClose, onSaved }: { initialFile: File; onClose: () => void; onSaved?: (date: string) => void }) {
  const th = useTh();
  const staffAll = useMemo(() => th.all<Staff>("staff").filter((s) => s.active), [th]);
  const shiftsAll = th.all<Shift>("shift");
  const manyStores = useMemo(() => new Set(staffAll.map((s) => s.storeId)).size > 1, [staffAll]);
  const [img, setImg] = useState("");
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [unsure, setUnsure] = useState<string[]>([]);
  const [rows, setRows] = useState<ShiftRow[]>([]);
  const flags = useMemo(() => shiftDupFlags(rows, rows.map((r) => r.staffId || undefined), shiftsAll), [rows, shiftsAll]);

  function setItems(items: PhotoShiftRow[]) {
    const list: ShiftRow[] = items.map((it) => ({ ...it, on: true, staffId: matchStaff(staffAll, it.staffName)?.id ?? "" }));
    const f = shiftDupFlags(list, list.map((r) => r.staffId || undefined), shiftsAll);
    setRows(list.map((r, i) => ({ ...r, on: !f[i].existing && !f[i].dup && !!r.staffId && !!r.date && !!r.start && !!r.end })));
  }

  async function load(file: File) {
    setBusy(true); setNotice(""); setUnsure([]);
    try {
      const res = await readPhotoFile("shift", file, th.mode === "live", th.ai);
      setImg(res.img);
      if (res.mode === "demo") { setNotice(res.notice ?? ""); setItems(samplePhotoShifts(th.today)); setBusy(false); return; }
      if (res.mode === "manual") { setNotice(res.notice ?? ""); setRows([]); setBusy(false); return; }
      const items = (res.result?.items ?? []) as PhotoShiftRow[];
      setUnsure(res.result?.unsure ?? []);
      setItems(items);
      setBusy(false);
      if (items.length) th.toast(`근무 ${items.length}건을 읽었습니다. 확인 후 저장하세요.`);
      else th.toast("근무표에서 근무를 찾지 못했습니다. 다른 캡처로 다시 시도해 주세요.", true);
    } catch (e) { setBusy(false); th.toast((e as Error).message, true); }
  }
  useEffect(() => { void load(initialFile); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [initialFile]);

  const upd = (i: number, p: Partial<ShiftRow>) => setRows(rows.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const addBlank = () => setRows([...rows, { date: th.today, staffName: "", start: "10:00", end: "18:00", breakMin: 0, on: true, staffId: "" }]);
  const valid = (r: ShiftRow) => !!(r.staffId && r.date && /^\d{2}:\d{2}$/.test(r.start) && /^\d{2}:\d{2}$/.test(r.end));
  const picked = rows.filter((r) => r.on && valid(r));
  const blocked = rows.filter((r) => r.on && !valid(r)).length;

  async function submit() {
    if (saving) return;
    if (!picked.length) return th.toast("저장할 근무를 확인해 주세요. 직원이 매칭되지 않은 줄은 직원을 골라 주세요.", true);
    if (blocked) return th.toast(`체크한 줄 중 ${blocked}건은 직원·날짜·시간이 비어 저장할 수 없습니다.`, true);
    setSaving(true);
    try {
      const { save, overwrite } = buildPhotoShifts(picked.map((r) => ({ date: r.date, staffName: r.staffName, start: r.start, end: r.end, breakMin: r.breakMin, staffId: r.staffId })), staffAll, shiftsAll, () => uid("sh"));
      if (!save.length) return th.toast("저장할 근무를 확인해 주세요.", true);
      const ok = await th.save(save);
      if (!ok) return;
      const first = [...save].sort((a, b) => a.date.localeCompare(b.date))[0]?.date;
      onClose();
      if (first) onSaved?.(first);
      th.toast(`근무 ${save.length}건 저장${overwrite ? ` · 기존 ${overwrite}건 덮어씀` : ""}`);
    } catch (e) {
      // 서버 액션이 거절·타임아웃되면 여기서 풀어 준다 — saving 이 true 로 남으면 다시 찍어도 버튼이 잠긴다.
      th.toast(saveFailedText(e), true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="사진·캡처로 근무표 입력" onClose={onClose}>
      {staffAll.length === 0 && <p className="th-banner">등록된 직원이 없습니다. 직원·급여 메뉴에서 직원을 먼저 등록해 주세요.</p>}
      <PhotoDrop img={img} busy={busy} label={rows.length ? `근무 ${rows.length}건을 읽었습니다` : "근무표 사진·캡처"} sub="다른 사진으로 바꾸려면 오른쪽 버튼을 누르세요." onFile={load} />
      {busy ? <div className="th-shotbusy">사진에서 근무표를 읽고 있습니다… 잠시만요</div> : (
        <>
          {notice && <p className="th-banner" style={{ marginTop: 10 }}>{notice}</p>}
          <UnsureBanner unsure={unsure} />
          {rows.length === 0 ? (
            <div className="th-actions" style={{ marginTop: 12 }}>
              <span className="th-small th-muted">읽은 근무가 없습니다. 다른 캡처로 다시 시도하거나 직접 추가해 주세요.</span>
              <button className="th-btn sm" onClick={addBlank}>빈 줄 추가</button>
            </div>
          ) : (
            <>
              <div className="th-photolist">
                {rows.map((r, i) => (
                  <div className={`th-photorow${r.on ? "" : " off"}`} key={i}>
                    <div className="hd">
                      <label className="th-photock"><input type="checkbox" checked={r.on} onChange={(e) => upd(i, { on: e.target.checked })} aria-label={`${r.staffName || "근무"} 포함`} /><b>{r.staffName || "이름 없음"}</b></label>
                      {!r.staffId && <span className="th-tag bad">직원 미매칭</span>}
                      {flags[i].existing && <span className="th-tag warn">기존 근무 있음 · 체크 시 덮어쓰기</span>}
                      {flags[i].dup && <span className="th-tag bad">중복 의심</span>}
                      {(!r.start || !r.end) && <span className="th-tag warn">시간 확인</span>}
                    </div>
                    <div className="th-shotgrid">
                      <label className={`th-pf${unCls(unsure, "date")}`}><span>날짜</span><input type="date" value={r.date} onChange={(e) => upd(i, { date: e.target.value })} /></label>
                      <label className={`th-pf${unCls(unsure, "staffName")}`}><span>직원</span>
                        <select value={r.staffId} onChange={(e) => upd(i, { staffId: e.target.value, on: e.target.value ? true : r.on })}>
                          <option value="">직원을 골라 주세요</option>
                          {staffAll.map((s) => <option key={s.id} value={s.id}>{s.name}{manyStores ? ` · ${storeName(s.storeId)}` : ""}</option>)}
                        </select>
                      </label>
                      <label className={`th-pf${unCls(unsure, "start")}`}><span>시작</span><input type="time" value={r.start} onChange={(e) => upd(i, { start: e.target.value })} /></label>
                      <label className={`th-pf${unCls(unsure, "end")}`}><span>종료</span><input type="time" value={r.end} onChange={(e) => upd(i, { end: e.target.value })} /></label>
                      <label className={`th-pf${unCls(unsure, "breakMin")}`}><span>휴게(분)</span><input inputMode="numeric" placeholder="0" value={r.breakMin || ""} onChange={(e) => upd(i, { breakMin: Number(e.target.value.replace(/\D/g, "")) || 0 })} /></label>
                      <div className="th-pf"><span>근무 시간</span><b className="th-pfval">{/^\d{2}:\d{2}$/.test(r.start) && /^\d{2}:\d{2}$/.test(r.end) ? `${shiftHours(r)}시간` : "-"}</b></div>
                    </div>
                  </div>
                ))}
              </div>
              <button className="th-shotsave" disabled={saving || !picked.length} onClick={submit}>{saving ? "저장 중…" : `체크한 ${picked.length}건 저장하기`}</button>
              <p className="th-small th-muted" style={{ margin: "8px 0 0" }}>체크한 근무를 근무 스케줄에 넣습니다. 같은 직원·날짜에 이미 근무가 있으면 체크할 때 덮어씁니다. 직원 미매칭 줄은 직원을 골라 주세요.</p>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
