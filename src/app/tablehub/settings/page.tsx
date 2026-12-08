"use client";

import { useState } from "react";
import { useTh } from "@th/lib/store";
import { Empty, Field, PageHead } from "@th/components/ui";
import { STORES } from "@th/lib/stores";
import { DELIVERY_CHANNELS, type StoreSettings, type Template } from "@th/lib/types";
import { thSendReportTest } from "@th/server/actions";

export default function Settings() {
  const th = useTh();
  const locked = th.mode === "live" && th.role !== "master";
  const templates = th.all<Template>("template");
  return (
    <>
      <PageHead eyebrow="A WORKSPACE THAT WORKS FOR YOU" title="설정·알림" lead="매장별 목표, 수수료율, 근태 기준, 알림을 정합니다.">
        {th.mode === "live" && th.role === "master" && <button className="th-btn" onClick={async () => { const r = await thSendReportTest(); th.toast(r.ok ? `아침 리포트 테스트: ${r.data}` : r.error, !r.ok); }}>아침 리포트 테스트 발송</button>}
      </PageHead>
      {locked && <div className="th-banner">설정은 대표(마스터) 계정에서만 바꿀 수 있습니다.</div>}
      {th.mode === "live" && !th.sms && <div className="th-banner">문자 발송 설정(솔라피 키·발신번호)이 없어 아침 리포트와 예약 확인 문자는 보내지지 않습니다. 운영 플랫폼 설정에서 등록해 주세요.</div>}
      {STORES.filter((s) => th.storeIds.includes(s.id)).map((s) => <StoreCard key={s.id} init={th.settings(s.id)} name={s.name} mark={s.mark} locked={locked} />)}
      <div className="th-card">
        <div className="th-cardhead"><h2>저장된 가져오기 양식</h2><span className="th-muted th-small">같은 머리글의 파일은 자동으로 인식합니다</span></div>
        {templates.length === 0 ? <Empty>파일을 한 번 가져오면 양식이 저장됩니다</Empty> : <div className="th-list">{templates.map((t) => <div className="th-row" key={t.id}><div className="grow">{t.name}<div className="th-muted th-small">{Object.keys(t.mapping).length}개 열 연결</div></div><button className="th-btn sm ghost danger" onClick={() => th.remove(t.id)}>삭제</button></div>)}</div>}
      </div>
      <div className="th-card">
        <h2>정기 알림</h2>
        <p className="th-muted" style={{ margin: "8px 0 0" }}>매일 08:00에 전날 실적(매장별 매출, 목표 달성률, 확인 필요 항목, 오늘 예약)을 아침 리포트 수신 번호로 문자로 보냅니다. 같은 시각에 내일 예약 고객에게 확인 문자를 보냅니다(매장별로 켠 경우). 수신 번호가 없거나 문자 설정이 없으면 보내지 않습니다.</p>
      </div>
    </>
  );
}

function StoreCard({ init, name, mark, locked }: { init: StoreSettings; name: string; mark: string; locked: boolean }) {
  const th = useTh();
  const [f, setF] = useState<StoreSettings>(init);
  const num = (k: keyof StoreSettings) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value === "" ? undefined : Number(e.target.value) } as StoreSettings);
  function here() {
    if (!navigator.geolocation) return th.toast("이 기기는 위치를 지원하지 않습니다.", true);
    navigator.geolocation.getCurrentPosition((p) => { setF({ ...f, lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6 }); th.toast("현재 위치를 입력했습니다. 저장을 눌러 주세요."); }, () => th.toast("위치 권한이 필요합니다.", true), { enableHighAccuracy: true, timeout: 20000 });
  }
  async function save() {
    const radiusM = Math.min(300, Math.max(30, f.radiusM || 100));
    if (await th.save({ ...f, radiusM, dailyTarget: f.dailyTarget || 0 })) th.toast(`${name} 설정을 저장했습니다.`);
  }
  return (
    <div className="th-card">
      <div className="th-cardhead"><div className="th-row" style={{ border: 0, padding: 0 }}><div className="th-mark">{mark}</div><h2>{name}</h2></div><span className={`th-tag ${f.lat != null ? "good" : "warn"}`}>{f.lat != null ? "좌표 설정됨" : "좌표 미설정"}</span></div>
      <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="th-form">
          <Field label="일 매출 목표(원)"><input className="th-input" inputMode="numeric" value={f.dailyTarget || ""} onChange={num("dailyTarget")} /></Field>
          <Field label="원가율 상한(%)"><input className="th-input" inputMode="decimal" value={f.costCap ?? ""} onChange={num("costCap")} /></Field>
          <Field label="매출 하락 경고 기준(%)"><input className="th-input" inputMode="numeric" value={f.dropAlert ?? ""} onChange={num("dropAlert")} /></Field>
          {DELIVERY_CHANNELS.map((c) => <Field key={c} label={`${c} 수수료율(%)`}><input className="th-input" inputMode="decimal" value={f.feeRates[c] ?? ""} onChange={(e) => setF({ ...f, feeRates: { ...f.feeRates, [c]: e.target.value === "" ? undefined : Number(e.target.value) } })} /></Field>)}
        </div>
        <div className="th-form" style={{ marginTop: 10 }}>
          <Field label="위도"><input className="th-input" inputMode="decimal" value={f.lat ?? ""} onChange={num("lat")} /></Field>
          <Field label="경도"><input className="th-input" inputMode="decimal" value={f.lng ?? ""} onChange={num("lng")} /></Field>
          <Field label="근태 허용 반경(30~300m)"><input className="th-input" inputMode="numeric" value={f.radiusM ?? ""} onChange={num("radiusM")} /></Field>
          <Field label="출근 QR"><select value={f.qrRequired ? "1" : "0"} onChange={(e) => setF({ ...f, qrRequired: e.target.value === "1" })}><option value="0">선택 (GPS 또는 QR)</option><option value="1">필수 (QR + GPS)</option></select></Field>
          <button type="button" className="th-btn" onClick={here}>현재 위치 입력</button>
        </div>
        <div className="th-form" style={{ marginTop: 10 }}>
          <Field label="최저임금 시급(원)"><input className="th-input" inputMode="numeric" value={f.minWage ?? ""} onChange={num("minWage")} /></Field>
          <Field label="상시 근로자"><select value={f.fivePlus ? "1" : "0"} onChange={(e) => setF({ ...f, fivePlus: e.target.value === "1" })}><option value="0">5인 미만 (가산수당 미적용)</option><option value="1">5인 이상 (연장·야간 가산)</option></select></Field>
          <Field label="아침 리포트 수신 번호(쉼표로 구분)"><input className="th-input" inputMode="tel" value={f.reportPhones ?? ""} onChange={(e) => setF({ ...f, reportPhones: e.target.value })} /></Field>
          <Field label="예약 전날 확인 문자"><select value={f.remindSms ? "1" : "0"} onChange={(e) => setF({ ...f, remindSms: e.target.value === "1" })}><option value="0">보내지 않음</option><option value="1">보냄</option></select></Field>
          <Field label="확인 문자 문구 ({매장} {이름} {시간} {인원})" wide><input className="th-input" value={f.remindTemplate ?? ""} placeholder="[{매장}] {이름}님, 내일 {시간} {인원}명 예약 확인 문자입니다. 변경·취소는 매장으로 연락 부탁드립니다." onChange={(e) => setF({ ...f, remindTemplate: e.target.value })} /></Field>
        </div>
        <div className="th-actions" style={{ marginTop: 12, justifyContent: "space-between" }}>
          <span className="th-small th-muted">최저임금 기본값은 2026년 시급 10,320원입니다. 해가 바뀌면 고시 금액으로 고쳐 주세요. 좌표는 매장 출입구에서 「현재 위치 입력」으로 넣는 것이 가장 정확합니다.</span>
          <button type="button" className="th-btn pri" onClick={save}>설정 저장</button>
        </div>
      </fieldset>
    </div>
  );
}
