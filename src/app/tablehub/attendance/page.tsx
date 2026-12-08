"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTh, uid } from "@th/lib/store";
import { Empty, Field, Modal, PageHead, Seg, StoreSelect, useDefaultStore } from "@th/components/ui";
import { STORE_IDS, storeName } from "@th/lib/stores";
import { addDays } from "@th/lib/finance";
import { judge, shiftHours, weekStart, workedHours } from "@th/lib/payroll";
import type { Attendance, Shift, Staff, StoreId } from "@th/lib/types";
import { thPunch } from "@th/server/actions";
import { distanceM } from "@th/lib/distance";

const hm = (iso?: string) => (iso ? new Date(new Date(iso).getTime() + 9 * 3600000).toISOString().slice(11, 16) : "");
type Tab = "출퇴근 기록" | "근무표";

function AttendanceInner() {
  const th = useTh();
  const qs = useSearchParams();
  const qr = qs.get("qr") ?? "";
  const qsStore = qs.get("store") as StoreId | null;
  const def = useDefaultStore();
  const [storeId, setStoreId] = useState<StoreId>(qsStore && STORE_IDS.includes(qsStore) ? qsStore : def);
  const [agree, setAgree] = useState(!!qr);
  const [busy, setBusy] = useState(false);
  const [near, setNear] = useState<{ dist: number; acc: number; ok: boolean } | null>(null);
  const [tab, setTab] = useState<Tab>("출퇴근 기록");
  const [edit, setEdit] = useState<Attendance | null>(null);
  const [week, setWeek] = useState(weekStart(th.today));
  const st = th.settings(storeId);
  const recs = th.of<Attendance>("attendance").sort((a, b) => (b.inAt ?? "").localeCompare(a.inAt ?? ""));
  const shifts = th.of<Shift>("shift");
  const staff = th.of<Staff>("staff").filter((s) => s.active);
  const missing = recs.filter((r) => r.inAt && !r.outAt && r.date < th.today);

  function locate(): Promise<GeolocationPosition | null> {
    return new Promise((res) => {
      if (!navigator.geolocation) return res(null);
      navigator.geolocation.getCurrentPosition((p) => res(p), () => res(null), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    });
  }
  async function checkNear() {
    if (st.lat == null || st.lng == null) return th.toast("이 매장은 위치가 아직 등록되지 않았습니다. 대표에게 요청해 주세요.", true);
    setBusy(true);
    const pos = await locate();
    setBusy(false);
    if (!pos) return th.toast("현재 위치를 확인하지 못했습니다. 휴대폰 위치 권한을 허용해 주세요.", true);
    const dist = distanceM(st.lat, st.lng, pos.coords.latitude, pos.coords.longitude);
    const acc = Math.round(pos.coords.accuracy);
    setNear({ dist, acc, ok: dist <= (st.radiusM || 100) + Math.min(acc, 50) });
  }
  async function punch(action: "in" | "out") {
    if (th.mode !== "live") return th.toast("체험 모드에서는 출퇴근을 기록하지 않습니다.", true);
    if (!agree) return th.toast("위치 확인 동의에 체크해 주세요.", true);
    setBusy(true);
    const pos = await locate();
    const r = await thPunch({ storeId, action, lat: pos?.coords.latitude, lng: pos?.coords.longitude, accuracy: pos?.coords.accuracy, qr: qr || undefined });
    setBusy(false);
    if (!r.ok) return th.toast(r.error, true);
    th.merge([r.data]);
    th.toast(`${action === "in" ? "출근" : "퇴근"} 기록 완료 · ${hm(action === "in" ? r.data.inAt : r.data.outAt)} · ${r.data.verify}`);
  }

  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  async function addShift(staffId: string, date: string) {
    const v = prompt("근무 시간 (예: 17:00-23:00). 비우면 삭제합니다.", "17:00-23:00");
    if (v == null) return;
    const cur = shifts.find((s) => s.staffId === staffId && s.date === date);
    const m = v.match(/(\d{1,2}:\d{2})\s*[-~]\s*(\d{1,2}:\d{2})/);
    if (!m) { if (cur) await th.remove(cur.id); return; }
    const s = th.all<Staff>("staff").find((x) => x.id === staffId)!;
    await th.save({ id: cur?.id ?? uid("sh"), kind: "shift", storeId: s.storeId, staffId, date, start: m[1].padStart(5, "0"), end: m[2].padStart(5, "0") });
  }

  return (
    <>
      <PageHead eyebrow="RIGHT HERE, RIGHT ON TIME" title="현장 근태" lead="매장 근처에서 버튼을 누르면 GPS로 위치를 확인하고 서버 시간으로 기록합니다.">
        <Link className="th-btn" href="/tablehub/attendance/qr">매장용 출근 QR 화면</Link>
      </PageHead>

      <div className="th-card">
        <div className="th-cardhead"><h2>내 출퇴근 기록하기</h2>{qr ? <span className="th-tag good">매장 QR 인식됨</span> : <span className="th-tag">{st.qrRequired ? "이 매장은 QR 필수" : "GPS 확인"}</span>}</div>
        <div className="th-form">
          <Field label="근무 매장"><StoreSelect value={storeId} onChange={(v) => { setStoreId(v); setNear(null); }} /></Field>
          <button className="th-btn pri" disabled={busy} onClick={() => punch("in")}>{busy ? "확인 중…" : "출근"}</button>
          <button className="th-btn" disabled={busy} onClick={() => punch("out")}>퇴근</button>
          <button className="th-btn ghost" disabled={busy} onClick={checkNear}>매장과의 거리 확인</button>
        </div>
        {near && <p className="th-small" style={{ marginTop: 10 }}><span className={`th-tag ${near.ok ? "good" : "bad"}`}>{near.ok ? "반경 안" : "반경 밖"}</span> {storeName(storeId)}까지 약 {near.dist}m · 위치 오차 ±{near.acc}m · 허용 반경 {st.radiusM}m{!near.ok && " · 매장 가까이에서 다시 확인해 주세요."}</p>}
        <label className="th-small" style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 12 }}>
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          버튼을 누를 때 현재 위치와 정확도를 한 번 확인해 서버로 보내는 데 동의합니다. 좌표 원본은 저장하지 않고 매장과의 거리만 남깁니다.
        </label>
        <p className="th-small th-muted" style={{ marginTop: 8 }}>
          {st.lat == null ? "이 매장은 위치가 아직 등록되지 않아 QR로만 확인합니다. " : `매장 반경 ${st.radiusM}m 안에서만 기록됩니다. `}
          {st.qrRequired ? "QR 없이 GPS만으로 누르면 「부분 검증」으로 남고 매니저 확인 대상이 됩니다." : "GPS만으로 출퇴근할 수 있고, 매장 QR을 찍어도 됩니다."}
          {" "}QR은 30초마다 바뀌므로 캡처본으로는 출근할 수 없습니다.
        </p>
      </div>

      {missing.length > 0 && <div className="th-banner bad">퇴근 미기록 {missing.length}건: {missing.slice(0, 4).map((m) => `${m.staffName} ${m.date.slice(5)}`).join(", ")}. {th.can.staff ? "기록에서 「수정」으로 퇴근 시각을 넣어 주세요." : "매니저에게 수정을 요청해 주세요."}</div>}

      <div className="th-card">
        <div className="th-cardhead"><Seg value={tab} options={["출퇴근 기록", "근무표"] as const} onChange={setTab} />
          {tab === "근무표" && <div className="th-actions"><button className="th-btn sm" onClick={() => setWeek(addDays(week, -7))}>이전 주</button><span className="th-small th-muted">{week} 주</span><button className="th-btn sm" onClick={() => setWeek(addDays(week, 7))}>다음 주</button></div>}
        </div>
        {tab === "출퇴근 기록" && (recs.length === 0 ? <Empty>출퇴근 기록이 없습니다. 매장에서 출근 버튼을 눌러 주세요.</Empty> : (
          <><div className="th-mcards">{recs.slice(0, 200).map((r) => {
            const sh = shifts.find((x) => x.staffId === r.staffId && x.date === r.date);
            const j = judge(sh, r, r.date < th.today);
            return (
              <div className="th-mcard" key={r.id}>
                <div className="grow">
                  <div className="l1"><b>{r.staffName}</b>{j === "정상" ? <span className="th-tag good">정상</span> : j === "스케줄 없음" ? <span className="th-tag">근무표 없음</span> : <span className="th-tag bad">{j}</span>}<span className={`th-tag ${r.verify === "검증됨" ? "good" : "warn"}`}>{r.verify}</span></div>
                  <div className="l2">{r.date.slice(5)} · {storeName(r.storeId)} · {hm(r.inAt)} – {hm(r.outAt) || <span className="th-neg">퇴근 미기록</span>}</div>
                  {r.editedBy && <div className="l2">수정 {r.editedBy}</div>}
                </div>
                <div className="side"><b>{workedHours(r) ? `${workedHours(r)}시간` : ""}</b>{th.can.staff && <button className="th-btn sm ghost" onClick={() => setEdit(r)}>수정</button>}</div>
              </div>
            );
          })}</div>
          <div className="th-tablewrap th-desk"><table>
            <thead><tr><th>날짜</th><th>이름</th><th>매장</th><th>출근</th><th>퇴근</th><th className="num">근무</th><th>근무표 대비</th><th>검증</th><th /></tr></thead>
            <tbody>{recs.slice(0, 200).map((r) => {
              const sh = shifts.find((s) => s.staffId === r.staffId && s.date === r.date);
              const j = judge(sh, r, r.date < th.today);
              return (
                <tr key={r.id}>
                  <td>{r.date.slice(5)}</td><td className="th-strong">{r.staffName}</td><td>{storeName(r.storeId)}</td><td>{hm(r.inAt)}</td><td>{hm(r.outAt) || <span className="th-neg">미기록</span>}</td>
                  <td className="num">{workedHours(r) ? `${workedHours(r)}시간` : ""}</td>
                  <td>{j === "정상" ? <span className="th-tag good">정상</span> : j === "스케줄 없음" ? <span className="th-tag">근무표 없음</span> : <span className="th-tag bad">{j}</span>}</td>
                  <td><span className={`th-tag ${r.verify === "검증됨" ? "good" : "warn"}`}>{r.verify}</span>{r.editedBy && <span className="th-muted th-small"> 수정 {r.editedBy}</span>}</td>
                  <td className="num">{th.can.staff && <button className="th-btn sm ghost" onClick={() => setEdit(r)}>수정</button>}</td>
                </tr>
              );
            })}</tbody>
          </table></div></>
        ))}
        {tab === "근무표" && (staff.length === 0 ? <Empty>{th.can.staff ? "직원·급여 메뉴에서 직원을 먼저 등록해 주세요" : "근무표는 매니저 이상 권한에서 관리합니다"}</Empty> : (
          <><div className="th-mcards">{staff.map((s) => {
            const mine = days.map((d) => shifts.find((x) => x.staffId === s.id && x.date === d));
            const total = mine.reduce((a, x) => a + (x ? shiftHours(x) : 0), 0);
            return (
              <div className="th-mcard col" key={s.id}>
                <div className="row"><div className="grow"><div className="l1"><b>{s.name}</b></div><div className="l2">{storeName(s.storeId)}</div></div><div className="side"><b className={total > 40 ? "th-neg" : ""}>{total}시간</b></div></div>
                <div className="th-shiftgrid">{mine.map((x, i) => (
                  <button key={i} className={`th-shiftcell ${x ? "on" : ""}`} onClick={() => addShift(s.id, days[i])} aria-label={`${s.name} ${days[i]} 근무`}>
                    <span>{"일월화수목금토"[new Date(days[i] + "T00:00:00Z").getUTCDay()]} {days[i].slice(8)}</span><b>{x ? `${x.start}-${x.end}` : "+"}</b>
                  </button>
                ))}</div>
              </div>
            );
          })}<p className="th-small th-muted" style={{ marginTop: 8 }}>칸을 눌러 근무 시간을 넣습니다.</p></div>
          <div className="th-tablewrap th-desk"><table>
            <thead><tr><th>직원</th>{days.map((d) => <th key={d}>{d.slice(5)} {"일월화수목금토"[new Date(d + "T00:00:00Z").getUTCDay()]}</th>)}<th className="num">주 합계</th></tr></thead>
            <tbody>{staff.map((s) => {
              const mine = days.map((d) => shifts.find((x) => x.staffId === s.id && x.date === d));
              const total = mine.reduce((a, x) => a + (x ? shiftHours(x) : 0), 0);
              return <tr key={s.id}><td className="th-strong">{s.name}<div className="th-muted th-small">{storeName(s.storeId)}</div></td>
                {mine.map((x, i) => <td key={i}><button className="th-btn sm ghost" style={{ padding: "0 4px" }} onClick={() => addShift(s.id, days[i])}>{x ? `${x.start}-${x.end}` : "+"}</button></td>)}
                <td className={`num ${total > 40 ? "th-neg" : ""}`}>{total}시간</td></tr>;
            })}</tbody>
          </table><p className="th-small th-muted" style={{ marginTop: 8 }}>칸을 눌러 근무 시간을 넣습니다. 근무표가 있으면 지각·조퇴·결근을 자동으로 표시합니다.</p></div></>
        ))}
      </div>
      {edit && <EditAtt rec={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function EditAtt({ rec, onClose }: { rec: Attendance; onClose: () => void }) {
  const th = useTh();
  const [inT, setInT] = useState(hm(rec.inAt));
  const [outT, setOutT] = useState(hm(rec.outAt));
  const iso = (t: string, base: string, nextDay = false) => (t ? new Date(`${nextDay ? addDays(base, 1) : base}T${t}:00+09:00`).toISOString() : undefined);
  async function submit() {
    const inAt = iso(inT, rec.date);
    const outAt = iso(outT, rec.date, !!outT && outT < inT);
    if (await th.save({ ...rec, inAt, outAt, verify: "수동", editedBy: th.userName })) { th.toast("수정했습니다. 수정 이력이 남습니다."); onClose(); }
  }
  return (
    <Modal title={`${rec.staffName} · ${rec.date} 근태 수정`} onClose={onClose}>
      <div className="th-form">
        <Field label="출근"><input className="th-input" type="time" value={inT} onChange={(e) => setInT(e.target.value)} /></Field>
        <Field label="퇴근"><input className="th-input" type="time" value={outT} onChange={(e) => setOutT(e.target.value)} /></Field>
        <button className="th-btn pri" onClick={submit}>저장</button>
      </div>
      <p className="th-small th-muted" style={{ marginTop: 10 }}>수정한 기록은 검증 상태가 「수동」으로 바뀌고 수정한 사람이 표시됩니다.</p>
    </Modal>
  );
}

export default function Page() { return <Suspense fallback={null}><AttendanceInner /></Suspense>; }
