"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTh, uid } from "@th/lib/store";
import { Empty, Field, Modal, PageHead, Seg, StoreSelect, useDefaultStore } from "@th/components/ui";
import { storeName } from "@th/lib/stores";
import { addDays } from "@th/lib/finance";
import { wonText } from "@th/lib/kpiLabels";
import { calcPay, calcTaxAndInsurance, resolveTaxType, shiftHours, taxTypeLabel, weekStart } from "@th/lib/payroll";
import { attendanceMetrics, GPS_ISSUE_LABEL, GPS_ISSUE_OPTIONS, gpsVerdict, minutesText, validPoint } from "@th/lib/attendance";
import type { Attendance, GpsIssue, Shift, Staff, StoreId } from "@th/lib/types";
import { thPunch } from "@th/server/actions";

const hm = (iso?: string) => (iso ? new Date(new Date(iso).getTime() + 9 * 3600000).toISOString().slice(11, 16) : "");
type Tab = "출퇴근 기록" | "주휴·급여 집계" | "근무표";
type LocErr = "denied" | "unavailable" | "timeout" | "unsupported";

/** 브라우저 Geolocation 한 번 조회. 실패하면 코드별 사유를 돌려준다(위치를 지어내지 않는다). */
function locate(): Promise<{ pos: GeolocationPosition | null; err?: LocErr }> {
  return new Promise((res) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return res({ pos: null, err: "unsupported" });
    navigator.geolocation.getCurrentPosition(
      (pos) => res({ pos }),
      (e) => res({ pos: null, err: e.code === 1 ? "denied" : e.code === 3 ? "timeout" : "unavailable" }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  });
}

function AttendanceInner() {
  const th = useTh();
  const qs = useSearchParams();
  const qr = qs.get("qr") ?? "";
  const qsStore = qs.get("store") as StoreId | null;
  const def = useDefaultStore();
  const [storeId, setStoreId] = useState<StoreId>(qsStore && th.stores.includes(qsStore) ? qsStore : def);
  const [agree, setAgree] = useState(!!qr);
  const [busy, setBusy] = useState(false);
  const [near, setNear] = useState<{ dist: number; acc: number; ok: boolean; limit: number } | null>(null);
  const [pending, setPending] = useState<{ action: "in" | "out"; kind: GpsIssue; note: string; blocked?: "no_location" } | null>(null);
  const [tab, setTab] = useState<Tab>("출퇴근 기록");
  const [edit, setEdit] = useState<Attendance | null>(null);
  const [week, setWeek] = useState(weekStart(th.today));
  const st = th.settings(storeId);
  const recs = th.of<Attendance>("attendance").sort((a, b) => (b.inAt ?? "").localeCompare(a.inAt ?? ""));
  const shifts = th.of<Shift>("shift");
  const staff = th.of<Staff>("staff").filter((s) => s.active);
  const missing = recs.filter((r) => r.inAt && !r.outAt && r.date < th.today);
  const todayMine = recs.filter((r) => r.date === th.today && r.staffName === th.userName).sort((a, b) => (a.inAt ?? "").localeCompare(b.inAt ?? ""));
  const openMine = todayMine.find((r) => !r.outAt);
  const lastMine = todayMine[todayMine.length - 1];
  const tabs: Tab[] = th.can.staff ? ["출퇴근 기록", "주휴·급여 집계", "근무표"] : ["출퇴근 기록"];

  async function checkNear() {
    if (st.lat == null || st.lng == null) return th.toast("이 매장은 위치가 아직 등록되지 않았습니다. 대표에게 요청해 주세요.", true);
    setBusy(true);
    const { pos, err } = await locate();
    setBusy(false);
    const p = pos ? validPoint(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy) : null;
    if (!p) return th.toast(err === "denied" ? "위치 권한이 거부돼 있습니다. 휴대폰 브라우저 설정에서 위치 권한을 허용해 주세요." : "현재 위치를 확인하지 못했습니다. 휴대폰 위치 권한을 허용해 주세요.", true);
    const geo = gpsVerdict(st, p);
    setNear({ dist: geo.dist ?? 0, acc: geo.acc ?? 0, ok: geo.ok, limit: geo.limitM ?? (st.radiusM || 100) });
  }

  async function send(action: "in" | "out", payload: { lat?: number; lng?: number; accuracy?: number; qr?: string; gpsIssue?: GpsIssue; gpsNote?: string }) {
    setBusy(true);
    const r = await thPunch({ storeId, action, ...payload });
    setBusy(false);
    if (!r.ok) return th.toast(r.error, true);
    th.merge([r.data]);
    setPending(null);
    const t = hm(action === "in" ? r.data.inAt : r.data.outAt);
    const why = r.data.verify === "부분 검증" && r.data.gpsIssue ? ` · 사유: ${GPS_ISSUE_LABEL[r.data.gpsIssue]}` : "";
    th.toast(`${action === "in" ? "출근" : "퇴근"} 기록 완료 · ${t} · ${r.data.verify}${why}`);
  }

  /** 1탭 출퇴근: 위치를 한 번 확인하고, 매장 반경 안이면 바로 기록. 확인되지 않으면 사유를 받은 뒤 QR과 함께 기록한다. */
  async function punch(action: "in" | "out", reason?: { kind: GpsIssue; note: string }) {
    if (th.mode !== "live") return th.toast("체험 모드에서는 출퇴근을 기록하지 않습니다.", true);
    if (!agree) return th.toast("위치 확인 동의에 체크해 주세요.", true);
    setBusy(true);
    const { pos, err } = await locate();
    setBusy(false);
    const point = pos ? validPoint(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy) : null;
    const geo = gpsVerdict(st, point);
    if (point) setNear({ dist: geo.dist ?? 0, acc: geo.acc ?? 0, ok: geo.ok, limit: geo.limitM ?? (st.radiusM || 100) });
    if (geo.reason === "no_location") {
      if (!qr) { setPending({ action, kind: "unavailable", note: "", blocked: "no_location" }); return th.toast("이 매장은 위치가 등록되지 않아 매장 QR로만 체크할 수 있습니다.", true); }
      return send(action, { lat: point?.lat, lng: point?.lng, accuracy: point?.accuracy, qr });
    }
    if (!geo.ok) {
      const kind: GpsIssue = geo.reason === "outside" ? "outside" : (err ?? "unavailable");
      if (!reason) {
        setPending({ action, kind, note: "" });
        if (!qr) th.toast(geo.reason === "outside" ? "매장 반경 밖입니다. 매장 QR로 체크하거나 매장 가까이에서 다시 시도해 주세요." : "현재 위치를 확인할 수 없습니다. 위치 권한을 허용하거나 매장 QR로 체크해 주세요.", true);
        return;
      }
      if (!qr) { setPending({ action, kind: reason.kind, note: reason.note }); return th.toast("위치가 확인되지 않으면 매장 QR로만 체크할 수 있습니다. 매장 QR을 찍어 열어 주세요.", true); }
      return send(action, { lat: point?.lat, lng: point?.lng, accuracy: point?.accuracy, qr, gpsIssue: reason.kind, gpsNote: reason.note });
    }
    setPending(null);
    return send(action, { lat: point?.lat, lng: point?.lng, accuracy: point?.accuracy, qr: qr || undefined });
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
      <PageHead eyebrow="RIGHT HERE, RIGHT ON TIME" title="현장 근태" lead="매장에서 버튼 한 번으로 출퇴근을 기록합니다. GPS 반경 또는 매장 QR로 확인하고, 지각·조퇴·연장·휴게를 자동으로 계산해 급여·주휴수당으로 이어 줍니다.">
        {th.can.staff && <Link className="th-btn" href="/tablehub/attendance/qr">매장용 출근 QR·카드</Link>}
      </PageHead>

      <div className="th-card th-punchcard">
        <div className="th-cardhead">
          <h2>내 출퇴근 체크</h2>
          {qr ? <span className="th-tag good">매장 QR 인식됨</span> : <span className="th-tag">{st.qrRequired ? "이 매장은 QR 필수" : "GPS 자동 확인"}</span>}
        </div>
        <div className="th-punchrow">
          <button className="th-punch in" disabled={busy} onClick={() => punch("in")} aria-label="출근 기록">
            <span className="k">출근</span><span className="t">지금 매장 도착</span>
          </button>
          <button className="th-punch out" disabled={busy} onClick={() => punch("out")} aria-label="퇴근 기록">
            <span className="k">퇴근</span><span className="t">오늘 근무 마침</span>
          </button>
        </div>
        <div className="th-punchstat">
          {openMine ? (
            <><span className="th-tag good">근무 중</span><b>오늘 {hm(openMine.inAt)} 출근</b><span className="th-muted">퇴근 버튼을 누르면 오늘 근무가 닫힙니다.</span></>
          ) : lastMine ? (
            <><span className="th-tag">근무 종료</span><b>오늘 {hm(lastMine.inAt)} – {hm(lastMine.outAt)}</b><span className="th-muted">휴게 제외 {workedHoursText(lastMine, shifts)}시간 근무</span></>
          ) : (
            <><span className="th-tag">기록 없음</span><span className="th-muted">오늘은 아직 출근 기록이 없습니다. {th.mode === "live" ? "매장에서 출근 버튼을 눌러 주세요." : "체험 모드에서는 기록되지 않습니다."}</span></>
          )}
        </div>
        <div className="th-punchtools">
          <StoreSelect value={storeId} onChange={(v) => { setStoreId(v); setNear(null); setPending(null); }} />
          <button className="th-btn sm ghost" disabled={busy} onClick={checkNear}>매장과의 거리 확인</button>
        </div>
        {near && <p className="th-small" style={{ marginTop: 8 }}><span className={`th-tag ${near.ok ? "good" : "bad"}`}>{near.ok ? "반경 안" : "반경 밖"}</span> {storeName(storeId)}까지 약 {near.dist}m · 위치 오차 ±{near.acc}m · 허용 반경 {near.limit}m{near.ok ? "" : " · 매장 가까이에서 다시 확인해 주세요."}</p>}

        {pending && (
          <div className="th-issue">
            <p className="th-small">
              <b>{pending.blocked === "no_location" ? "이 매장은 위치가 등록되지 않았습니다." : GPS_ISSUE_LABEL[pending.kind]}</b>
              {qr ? " — GPS로 위치를 확인하지 못했습니다. 사유를 고르고 다시 누르면 「부분 검증」으로 기록됩니다." : " — 위치 없이 기록하려면 매장 QR(카운터 화면 QR·고정 QR 카드)을 휴대폰 카메라로 찍어 열어 주세요."}
            </p>
            <div className="th-form">
              <Field label="사유">
                <select value={pending.kind} onChange={(e) => setPending({ ...pending, kind: e.target.value as GpsIssue })}>
                  {GPS_ISSUE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
              <Field label="한 줄 메모 (선택)"><input className="th-input" maxLength={120} placeholder="예: 매장 안쪽이라 위치 오차" value={pending.note} onChange={(e) => setPending({ ...pending, note: e.target.value })} /></Field>
              {qr && <button className="th-btn pri" disabled={busy} onClick={() => punch(pending.action, { kind: pending.kind, note: pending.note })}>{pending.action === "in" ? "사유 저장하고 출근" : "사유 저장하고 퇴근"}</button>}
            </div>
          </div>
        )}

        <label className="th-small" style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 12 }}>
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          버튼을 누를 때 현재 위치와 정확도를 한 번 확인해 서버로 보내는 데 동의합니다. 좌표 원본은 저장하지 않고 매장과의 거리만 남깁니다.
        </label>
        <p className="th-small th-muted" style={{ marginTop: 8 }}>
          {st.lat == null ? "이 매장은 위치가 아직 등록되지 않아 QR로만 확인합니다. " : `매장 반경 ${st.radiusM}m 안이면 GPS만으로 기록됩니다. `}
          {st.qrRequired ? "이 매장은 QR 필수라 QR 없이 누르면 「부분 검증」으로 남습니다. " : "매장 QR(카운터 화면 QR·고정 QR 카드)을 찍어 열어도 됩니다. "}
          카운터 화면 QR은 30초마다 바뀌고, 인쇄용 고정 QR 카드는 재발급하면 예전 카드가 무효가 됩니다.
        </p>
      </div>

      {missing.length > 0 && <div className="th-banner bad">퇴근 미기록 {missing.length}건: {missing.slice(0, 4).map((m) => `${m.staffName} ${m.date.slice(5)}`).join(", ")}. {th.can.staff ? "기록에서 「수정」으로 퇴근 시각을 넣어 주세요." : "매니저에게 수정을 요청해 주세요."}</div>}

      <div className="th-card">
        <div className="th-cardhead"><Seg value={tab} options={tabs} onChange={setTab} />
          {tab === "근무표" && <div className="th-actions"><button className="th-btn sm" onClick={() => setWeek(addDays(week, -7))}>이전 주</button><span className="th-small th-muted">{week} 주</span><button className="th-btn sm" onClick={() => setWeek(addDays(week, 7))}>다음 주</button></div>}
        </div>
        {tab === "출퇴근 기록" && (recs.length === 0 ? <Empty>출퇴근 기록이 없습니다. 매장에서 출근 버튼을 눌러 주세요.</Empty> : (
          <><div className="th-mcards">{recs.slice(0, 200).map((r) => {
            const sh = shifts.find((x) => x.staffId === r.staffId && x.date === r.date);
            const m = attendanceMetrics(sh, r, r.date < th.today);
            const extra = metricsSummary(m);
            return (
              <div className="th-mcard" key={r.id}>
                <div className="grow">
                  <div className="l1"><b>{r.staffName}</b>{m.status === "정상" ? <span className="th-tag good">정상</span> : m.status === "스케줄 없음" ? <span className="th-tag">근무표 없음</span> : <span className="th-tag bad">{m.status}</span>}<span className={`th-tag ${r.verify === "검증됨" ? "good" : "warn"}`}>{r.verify}</span>{r.qrKind === "card" && <span className="th-tag">고정QR</span>}</div>
                  <div className="l2">{r.date.slice(5)} · {storeName(r.storeId)} · {hm(r.inAt)} – {hm(r.outAt) || <span className="th-neg">퇴근 미기록</span>}</div>
                  {extra && <div className="l2">{extra}</div>}
                  {r.gpsIssue && <div className="l2">GPS 미확인 사유: {GPS_ISSUE_LABEL[r.gpsIssue]}{r.gpsNote ? ` · ${r.gpsNote}` : ""}</div>}
                  {r.editedBy && <div className="l2">수정 {r.editedBy}</div>}
                </div>
                <div className="side"><b>{m.workedHours ? `${m.workedHours}시간` : ""}</b>{th.can.staff && <button className="th-btn sm ghost" onClick={() => setEdit(r)}>수정</button>}</div>
              </div>
            );
          })}</div>
          <div className="th-tablewrap th-desk"><table>
            <thead><tr><th>날짜</th><th>이름</th><th>매장</th><th>출근</th><th>퇴근</th><th className="num">근무</th><th>근무표 대비</th><th>자동 계산</th><th>검증</th><th /></tr></thead>
            <tbody>{recs.slice(0, 200).map((r) => {
              const sh = shifts.find((s) => s.staffId === r.staffId && s.date === r.date);
              const m = attendanceMetrics(sh, r, r.date < th.today);
              return (
                <tr key={r.id}>
                  <td>{r.date.slice(5)}</td><td className="th-strong">{r.staffName}</td><td>{storeName(r.storeId)}</td><td>{hm(r.inAt)}</td><td>{hm(r.outAt) || <span className="th-neg">미기록</span>}</td>
                  <td className="num">{m.workedHours ? `${m.workedHours}시간` : ""}</td>
                  <td>{m.status === "정상" ? <span className="th-tag good">정상</span> : m.status === "스케줄 없음" ? <span className="th-tag">근무표 없음</span> : <span className="th-tag bad">{m.status}</span>}</td>
                  <td className="th-small">{metricsSummary(m) || <span className="th-muted">—</span>}</td>
                  <td><span className={`th-tag ${r.verify === "검증됨" ? "good" : "warn"}`}>{r.verify}</span>{r.qrKind === "card" && <span className="th-tag"> 고정QR</span>}{r.gpsIssue && <span className="th-muted th-small"> {GPS_ISSUE_LABEL[r.gpsIssue]}</span>}{r.editedBy && <span className="th-muted th-small"> 수정 {r.editedBy}</span>}</td>
                  <td className="num">{th.can.staff && <button className="th-btn sm ghost" onClick={() => setEdit(r)}>수정</button>}</td>
                </tr>
              );
            })}</tbody>
          </table></div></>
        ))}
        {tab === "주휴·급여 집계" && (th.can.staff ? <PayrollPanel staff={staff} /> : <Empty>급여 합산은 매니저 이상 권한에서만 볼 수 있습니다</Empty>)}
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
          </table><p className="th-small th-muted" style={{ marginTop: 8 }}>칸을 눌러 근무 시간을 넣습니다. 근무표가 있으면 지각·조퇴·결근과 주휴수당 개근 여부를 자동으로 판정합니다.</p></div></>
        ))}
      </div>
      {edit && <EditAtt rec={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function workedHoursText(a: Attendance, shifts: Shift[]) {
  const sh = shifts.find((s) => s.staffId === a.staffId && s.date === a.date);
  return attendanceMetrics(sh, a, true).workedHours;
}
function metricsSummary(m: ReturnType<typeof attendanceMetrics>): string {
  const bits: string[] = [];
  if (m.lateMin) bits.push(`지각 ${minutesText(m.lateMin)}`);
  if (m.earlyMin) bits.push(`조퇴 ${minutesText(m.earlyMin)}`);
  if (m.overtimeMin) bits.push(`연장 +${minutesText(m.overtimeMin)}`);
  if (m.breakMin) bits.push(`휴게 ${minutesText(m.breakMin)}`);
  return bits.join(" · ");
}

/** 근태 → 주휴수당·급여 자동 집계. 시급제만 시간으로 계산하고 월급제(대표·정규직)는 기존 기준(월급)을 그대로 둔다. */
function PayrollPanel({ staff }: { staff: Staff[] }) {
  const th = useTh();
  const [month, setMonth] = useState(th.today.slice(0, 7));
  const records = th.all<Attendance>("attendance");
  const shifts = th.all<Shift>("shift");
  const list = staff.filter((s) => s.active);
  if (!list.length) return <Empty>직원·급여 메뉴에서 직원을 먼저 등록해 주세요</Empty>;
  const rows = list.map((s) => {
    const st = th.settings(s.storeId);
    const p = calcPay(s, records, month, { minWage: st.minWage, fivePlus: st.fivePlus, shifts, today: th.today });
    const tt = resolveTaxType(s);
    const tax = calcTaxAndInsurance(tt, p.total, month);
    return { s, p, tax, tt };
  });
  const hourly = rows.filter((r) => r.s.wageType === "시급");
  const sumNet = hourly.reduce((a, r) => a + r.tax.net, 0);
  const sumHoliday = hourly.reduce((a, r) => a + r.p.weeklyHoliday, 0);
  return (
    <div className="th-paypanel">
      <div className="th-paybar">
        <input className="th-input" type="month" aria-label="집계 월" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ width: 150 }} />
        <span className="th-small th-muted">월~일 주차별 <b>소정근로 15시간 이상 + 개근</b>이면 주휴수당을 자동 계산합니다. 일요일이 그 달에 있는 주가 그 달에 귀속됩니다.</span>
      </div>
      {hourly.length > 0 && (
        <div className="th-paysum">
          <div><span>시급제 주휴수당 합계</span><b>{wonText(sumHoliday)}</b></div>
          <div><span>시급제 예상 실지급 합계</span><b>{wonText(sumNet)}</b></div>
          <div><span>시급제 직원</span><b>{hourly.length}명</b></div>
          <div><span>월급제(대표 포함)</span><b>{rows.length - hourly.length}명 · 기존 기준</b></div>
        </div>
      )}
      <div className="th-mcards">{rows.map(({ s, p, tax, tt }) => (
        <div className="th-mcard col th-paycard" key={s.id}>
          <div className="row">
            <div className="grow">
              <div className="l1"><b>{s.name}</b><span className="th-tag">{s.wageType} {wonText(s.wage)}</span><span className="th-tag">{taxTypeLabel(tt, month)}</span>{p.lateCount > 0 && <span className="th-tag warn">지각 {p.lateCount}</span>}{p.earlyCount > 0 && <span className="th-tag warn">조퇴 {p.earlyCount}</span>}{p.overtimeHours > 0 && <span className="th-tag">연장 {p.overtimeHours}h</span>}{p.missingOut > 0 && <span className="th-tag warn">퇴근 미기록 {p.missingOut}</span>}</div>
              <div className="l2">{storeName(s.storeId)} · {p.days}일 · 실근무 {p.hours}시간</div>
            </div>
            {s.wageType === "시급" && <div className="side"><span className="th-small th-muted">예상 실지급</span><b>{wonText(tax.net)}</b></div>}
          </div>
          {s.wageType === "월급" ? (
            <p className="th-paydetail">월급제 — 기존 기준 유지: 월급 {wonText(s.wage)} 그대로 참고합니다(급여는 직원·급여 화면 기준).</p>
          ) : (
            <>
              <div className="th-paygrid">
                <div><span>기본급</span><b>{wonText(p.base)}</b><em>{p.hours}h</em></div>
                <div><span>주휴수당</span><b>{wonText(p.weeklyHoliday)}</b><em>{p.weeks.filter((w) => w.eligible).length}주</em></div>
                <div><span>연장·야간 가산</span><b>{wonText(p.overtime + p.night)}</b><em>5인↑</em></div>
                <div><span>세전 합계</span><b>{wonText(p.total)}</b><em>참고</em></div>
              </div>
              <div className="th-weeks">
                {p.weeks.map((ws) => (
                    <div className={`th-weekrow ${ws.eligible ? "ok" : ""}`} key={ws.weekStart}>
                      <span className="wk">{ws.weekStart.slice(5)}~{ws.weekEnd.slice(5)}</span>
                      <span className="hr">{ws.basis === "schedule" ? `소정 ${ws.regularHours}h` : ws.basis === "actual" ? `실근무 ${ws.regularHours}h` : "기록 없음"}{ws.absentDays > 0 ? ` · 결근 ${ws.absentDays}` : ws.lateCount ? ` · 지각 ${ws.lateCount}` : ""}</span>
                      <span className={`th-tag ${ws.eligible ? "good" : ws.basis === "none" ? "" : "bad"}`}>{ws.eligible ? "개근" : ws.basis === "none" ? "—" : !ws.over15 ? "15h 미만" : "결근"}</span>
                      <b>{wonText(ws.holidayPay)}</b>
                      {!ws.final && ws.basis !== "none" && <em className="th-small th-muted">진행 중</em>}
                    </div>
                ))}
              </div>
              <p className="th-paydetail">기본급 {p.hours}h × {wonText(s.wage)} · 주휴수당 합계 {wonText(p.weeklyHoliday)} · 세전 {wonText(p.total)} − 공제 {wonText(tax.employee)} = 예상 실지급 {wonText(tax.net)}{tt === "four_ins" ? " (소득세 별도)" : tt === "withholding_33" ? " (원천징수 후)" : " (공제 없음)"}</p>
            </>
          )}
        </div>
      ))}</div>
      <div className="th-tablewrap th-desk"><table>
        <thead><tr><th>이름</th><th>급여 형태</th><th className="num">실근무</th><th className="num">기본급</th><th className="num">주휴수당</th><th>주휴 판정</th><th className="num">세전 합계</th><th className="num">예상 실지급</th><th>지각·조퇴·연장</th></tr></thead>
        <tbody>{rows.map(({ s, p, tax }) => (
          <tr key={s.id}>
            <td className="th-strong">{s.name}<div className="th-muted th-small">{storeName(s.storeId)}</div></td>
            <td>{s.wageType} {wonText(s.wage)}{s.wageType === "월급" && <span className="th-tag" style={{ marginLeft: 6 }}>기존 기준</span>}</td>
            <td className="num">{s.wageType === "월급" ? "—" : `${p.hours}h`}</td>
            <td className="num">{s.wageType === "월급" ? `${wonText(p.base)} (월급)` : wonText(p.base)}</td>
            <td className="num">{s.wageType === "월급" ? "—" : wonText(p.weeklyHoliday)}</td>
            <td>{s.wageType === "월급" ? <span className="th-muted">—</span> : p.weeks.filter((w) => w.basis !== "none").map((w) => <span key={w.weekStart} className={`th-tag ${w.eligible ? "good" : "bad"}`} style={{ marginRight: 4 }}>{w.weekStart.slice(5)} {w.eligible ? "개근" : !w.over15 ? "15h<" : "결근"}</span>)}</td>
            <td className="num th-strong">{wonText(p.total)}</td>
            <td className="num">{s.wageType === "월급" ? <span className="th-muted">—</span> : wonText(tax.net)}</td>
            <td className="th-small">{s.wageType === "월급" ? "—" : `지각 ${p.lateCount} · 조퇴 ${p.earlyCount} · 연장 ${p.overtimeHours}h`}</td>
          </tr>
        ))}</tbody>
      </table></div>
      <p className="th-small th-muted" style={{ marginTop: 10 }}>
        참고 계산입니다. 휴게시간은 근무표에 적힌 값, 없으면 4시간 이상 30분·8시간 이상 1시간을 뺐습니다. 주휴수당은 월~일 주차별로 소정근로(근무표가 없으면 실근무) 15시간 이상이고 결근 없이 개근한 주에 (주 소정근로시간 ÷ 40) × 8시간 × 시급(최대 8시간분)으로 계산했습니다. 월급제·대표 인건비는 기존 기준(월급 그대로)을 유지합니다. 근무표에 적은 소정근로시간이 실제와 다르거나 주중 입·퇴사가 있으면 달라질 수 있으니 지급 전 노무 확인이 필요합니다.
      </p>
    </div>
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
