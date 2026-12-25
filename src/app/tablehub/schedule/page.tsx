"use client";

import { useMemo, useState } from "react";
import { useTh, uid } from "@th/lib/store";
import { Empty, Modal, PageHead, Seg } from "@th/components/ui";
import { PhotoHero, ShiftPhotoModal } from "@th/components/PhotoCapture";
import { STORES, storeName } from "@th/lib/stores";
import { addDays } from "@th/lib/finance";
import { shiftHours, weekStart } from "@th/lib/payroll";
import { copyWeek, dayStats, monthGrid, staffingSuggestion, weekDays } from "@th/lib/schedule";
import { weekdaySales } from "@th/lib/insight";
import type { Shift, Staff, Tx } from "@th/lib/types";

const DOW = ["월", "화", "수", "목", "금", "토", "일"];
const TONES = 6;
const shiftMonth = (m: string, n: number) => { const [y, mo] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };
type View = "주간" | "월간";

export default function Schedule() {
  const th = useTh();
  const [view, setView] = useState<View>("주간");
  const [week, setWeek] = useState(weekStart(th.today));
  const [month, setMonth] = useState(th.today.slice(0, 7));
  const [day, setDay] = useState<string | null>(null);
  const [photo, setPhoto] = useState<{ file: File; key: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const canEdit = th.mode === "demo" || th.can.staff;
  const staff = th.of<Staff>("staff").filter((s) => s.active);
  const shifts = th.of<Shift>("shift").filter((s) => staff.some((x) => x.id === s.staffId));
  const tone = useMemo(() => new Map(th.all<Staff>("staff").map((s, i) => [s.id, i % TONES])), [th]);
  const nameOf = (id: string) => staff.find((s) => s.id === id)?.name ?? "?";
  const many = th.storeIds.length > 1;
  const of = (d: string) => shifts.filter((s) => s.date === d).sort((a, b) => a.start.localeCompare(b.start) || nameOf(a.staffId).localeCompare(nameOf(b.staffId)));
  const days = weekDays(week);

  // 권장 인원: 매장별로 최근 8주 요일 평균 매출 비중대로 이번 주 배정 인원을 다시 나눈 뒤 합친다.
  const txs = th.all<Tx>("tx");
  const suggest = useMemo(() => {
    const total = Array(7).fill(0) as number[]; let any = false;
    for (const sid of th.storeIds) {
      const avg = weekdaySales(txs, [sid], addDays(th.today, -56), addDays(th.today, -1)).map((d) => d.avg);
      const cur = days.map((d) => new Set(shifts.filter((s) => s.storeId === sid && s.date === d).map((s) => s.staffId)).size);
      const sg = staffingSuggestion(avg, cur);
      if (sg) { any = true; sg.forEach((v, i) => { total[i] += v; }); } else cur.forEach((v, i) => { total[i] += v; });
    }
    return any ? total : null;
  }, [txs, shifts, th.storeIds, th.today, week]); // eslint-disable-line react-hooks/exhaustive-deps

  async function copyPrev() {
    const add = copyWeek(shifts, addDays(week, -7), week, () => uid("sh"));
    if (!add.length) return th.toast("복사할 지난주 근무가 없거나 이미 모두 들어 있습니다.", true);
    setBusy(true);
    if (await th.save(add)) th.toast(`지난주 근무 ${add.length}건을 복사했습니다.`);
    setBusy(false);
  }

  const chip = (s: Shift, compact = false) => (
    <span key={s.id} className={`th-schip t${tone.get(s.staffId) ?? 0}`}>
      <b>{nameOf(s.staffId)}</b>{!compact && <em>{s.start}–{s.end}</em>}
    </span>
  );
  const label = view === "주간" ? `${days[0].slice(5).replace("-", "/")} – ${days[6].slice(5).replace("-", "/")}` : `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`;
  const move = (n: number) => (view === "주간" ? setWeek(addDays(week, 7 * n)) : setMonth(shiftMonth(month, n)));
  const weekHours = days.reduce((a, d) => a + dayStats(shifts, d).hours, 0);

  return (
    <>
      <PageHead eyebrow="WORK SCHEDULE" title="근무 스케줄" lead="누가 언제 일하는지 달력으로 봅니다. 사진·캡처로 근무표를 올리거나 날짜를 눌러 그날 근무를 넣고 고칩니다.">
        <Seg value={view} options={["주간", "월간"] as const} onChange={setView} />
        <button className="th-btn" onClick={() => window.print()}>인쇄</button>
      </PageHead>
      {canEdit && <PhotoHero kind="shift" onFile={(file) => setPhoto({ file, key: Date.now() })} />}

      <div className="th-card th-sched">
        <div className="th-cardhead">
          <div className="th-actions" style={{ margin: 0 }}>
            <button className="th-btn sm" onClick={() => move(-1)} aria-label="이전">‹</button>
            <h2 style={{ minWidth: 128, textAlign: "center" }}>{label}</h2>
            <button className="th-btn sm" onClick={() => move(1)} aria-label="다음">›</button>
            <button className="th-btn sm ghost" onClick={() => { setWeek(weekStart(th.today)); setMonth(th.today.slice(0, 7)); }}>오늘</button>
          </div>
          {view === "주간" && <div className="th-actions" style={{ margin: 0 }}><span className="th-muted th-small">주 합계 {Math.round(weekHours * 10) / 10}시간</span>{canEdit && <button className="th-btn sm" disabled={busy} onClick={copyPrev}>지난주 복사</button>}</div>}
        </div>

        {staff.length === 0 ? <Empty>{canEdit ? "직원·급여 메뉴에서 직원을 먼저 등록해 주세요" : "등록된 직원이 없습니다"}</Empty> : view === "주간" ? (
          <div className="th-week">
            {days.map((d, i) => {
              const list = of(d), st = dayStats(shifts, d);
              const sg = suggest?.[i];
              return (
                <button key={d} className={`th-wday ${d === th.today ? "today" : ""} ${i >= 5 ? "we" : ""}`} onClick={() => setDay(d)} aria-label={`${d} 근무 ${st.count}명`}>
                  <span className="hd"><b>{DOW[i]}</b><i>{Number(d.slice(8))}</i><em>{st.count ? `${st.count}명 · ${st.hours}h` : "근무 없음"}</em></span>
                  {sg != null && sg !== st.count && <span className={`sg ${sg > st.count ? "up" : "down"}`}>권장 {sg}명 ({sg > st.count ? "+" : ""}{sg - st.count})</span>}
                  <span className="list">{list.map((s) => chip(s))}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="th-month">
            <div className="dow">{DOW.map((d) => <span key={d}>{d}</span>)}</div>
            {monthGrid(month).map((w) => (
              <div className="row" key={w[0]}>
                {w.map((d, i) => {
                  const list = of(d);
                  return (
                    <button key={d} className={`cell ${d.startsWith(month) ? "" : "out"} ${d === th.today ? "today" : ""} ${i >= 5 ? "we" : ""}`} onClick={() => setDay(d)} aria-label={`${d} 근무 ${list.length}명`}>
                      <span className="n">{Number(d.slice(8))}{list.length > 0 && <em>{new Set(list.map((s) => s.staffId)).size}명</em>}</span>
                      <span className="list">{list.slice(0, 3).map((s) => chip(s, true))}{list.length > 3 && <span className="more">+{list.length - 3}</span>}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}
        {view === "주간" && suggest && <p className="th-small th-muted th-noprint" style={{ marginTop: 10 }}>권장 인원은 이번 주에 배정한 총인원을 최근 8주 요일별 평균 매출 비중대로 다시 나눈 값입니다. 인원을 늘리거나 줄이라는 뜻이 아니라 요일 간 배분 제안입니다.</p>}
      </div>

      {day && <DayModal date={day} staff={staff} shifts={of(day)} canEdit={canEdit} many={many} onClose={() => setDay(null)} />}
      {photo && canEdit && <ShiftPhotoModal key={photo.key} initialFile={photo.file} onClose={() => setPhoto(null)} onSaved={(date) => { setWeek(weekStart(date)); setView("주간"); }} />}
    </>
  );
}

function DayModal({ date, staff, shifts, canEdit, many, onClose }: { date: string; staff: Staff[]; shifts: Shift[]; canEdit: boolean; many: boolean; onClose: () => void }) {
  const th = useTh();
  const init = () => Object.fromEntries(staff.map((s) => { const x = shifts.find((h) => h.staffId === s.id); return [s.id, { on: !!x, start: x?.start ?? "", end: x?.end ?? "" }]; }));
  const [v, setV] = useState<Record<string, { on: boolean; start: string; end: string }>>(init);
  const [busy, setBusy] = useState(false);
  // 처음 켤 때는 그 직원의 가장 최근 근무 시간을 채운다.
  const lastOf = (id: string) => th.all<Shift>("shift").filter((s) => s.staffId === id).sort((a, b) => b.date.localeCompare(a.date))[0];
  const toggle = (id: string) => setV((p) => { const c = p[id]; if (c.on) return { ...p, [id]: { ...c, on: false } }; const l = lastOf(id); return { ...p, [id]: { on: true, start: c.start || l?.start || "10:00", end: c.end || l?.end || "22:00" } }; });
  async function submit() {
    const save: Shift[] = [], gone: string[] = [];
    for (const s of staff) {
      const c = v[s.id], cur = shifts.find((h) => h.staffId === s.id);
      if (c.on) {
        if (!/^\d{2}:\d{2}$/.test(c.start) || !/^\d{2}:\d{2}$/.test(c.end)) return th.toast(`${s.name}의 근무 시간을 확인해 주세요.`, true);
        if (!cur || cur.start !== c.start || cur.end !== c.end) save.push({ id: cur?.id ?? uid("sh"), kind: "shift", storeId: s.storeId, staffId: s.id, date, start: c.start, end: c.end });
      } else if (cur) gone.push(cur.id);
    }
    if (!save.length && !gone.length) return onClose();
    setBusy(true);
    const ok = (save.length ? await th.save(save) : true) && (gone.length ? await th.remove(gone) : true);
    setBusy(false);
    if (ok) { th.toast("근무를 저장했습니다."); onClose(); }
  }
  const d = new Date(date + "T00:00:00Z");
  const groups = STORES.filter((s) => staff.some((x) => x.storeId === s.id));
  return (
    <Modal title={`${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일 (${DOW[(d.getUTCDay() + 6) % 7]}) 근무`} onClose={onClose}>
      {groups.map((g) => (
        <div key={g.id} className="th-dayedit">
          {many && <div className="th-eyebrow" style={{ margin: "10px 0 4px" }}>{storeName(g.id)}</div>}
          {staff.filter((s) => s.storeId === g.id).map((s) => {
            const c = v[s.id];
            return (
              <div key={s.id} className={`row ${c.on ? "on" : ""}`}>
                <label><input type="checkbox" checked={c.on} disabled={!canEdit} onChange={() => toggle(s.id)} /><b>{s.name}</b><span className="th-muted th-small">{s.role}</span></label>
                {c.on && (
                  <span className="t">
                    <input className="th-input" type="time" value={c.start} disabled={!canEdit} aria-label={`${s.name} 시작`} onChange={(e) => setV({ ...v, [s.id]: { ...c, start: e.target.value } })} />
                    <input className="th-input" type="time" value={c.end} disabled={!canEdit} aria-label={`${s.name} 종료`} onChange={(e) => setV({ ...v, [s.id]: { ...c, end: e.target.value } })} />
                    <em>{/^\d{2}:\d{2}$/.test(c.start) && /^\d{2}:\d{2}$/.test(c.end) ? `${shiftHours(c)}h` : ""}</em>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      ))}
      {canEdit ? <div className="th-actions" style={{ marginTop: 14, justifyContent: "flex-end" }}><button className="th-btn pri" disabled={busy} onClick={submit}>저장</button></div> : <p className="th-small th-muted" style={{ marginTop: 10 }}>근무 스케줄은 매니저 이상 권한에서 고칩니다.</p>}
    </Modal>
  );
}
