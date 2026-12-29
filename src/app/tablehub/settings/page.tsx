"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { RESV_TEMPLATE } from "@th/lib/stores";
import { Seg } from "@th/components/ui";
import { WonInput } from "@th/components/WonInput";
import { useTh } from "@th/lib/store";
import { Empty, Field, PageHead } from "@th/components/ui";
import { STORES, storeName } from "@th/lib/stores";
import { DELIVERY_CHANNELS, type StoreId, type StoreSettings, type Template } from "@th/lib/types";
import { checkAddress } from "@th/lib/validate";
import { daysInMonth } from "@th/lib/finance";
import { POS_VENDOR_LABEL, type PosVendor } from "@th/lib/posVendors";
import { thAuditLog, thPlaceFromLink, thPlaceSearch, thPosInfo, thPosIssue, thPosRevoke, thSendReportTest, type Place, type PosInfo } from "@th/server/actions";
import type { AuditLogItem } from "@th/lib/audit";
import { AccountDeleteCard } from "@th/components/AccountDeleteCard";
import { AlimtalkPanel } from "@th/components/AlimtalkPanel";

type Tab = "매장 설정" | "매장 위치" | "포스 연동" | "카톡 알림톡";

export default function Settings() {
  const th = useTh();
  const locked = !th.can.settings;
  const templates = th.all<Template>("template");
  const [tab, setTab] = useState<Tab>("매장 설정");
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("tab"); if (t === "loc") setTab("매장 위치"); if (t === "pos") setTab("포스 연동"); if (t === "alimtalk") setTab("카톡 알림톡"); }, []);
  const mine = STORES.filter((s) => th.storeIds.includes(s.id));
  return (
    <>
      <PageHead eyebrow="A WORKSPACE THAT WORKS FOR YOU" title="설정·알림" lead="매장별 목표, 수수료율, 근태 기준, 알림을 정합니다.">
        {th.mode === "live" && th.can.members && <button className="th-btn" onClick={async () => { const r = await thSendReportTest(); th.toast(r.ok ? `아침 리포트 테스트: ${r.data}` : r.error, !r.ok); }}>아침 리포트 테스트 발송</button>}
      </PageHead>
      {locked && <div className="th-banner">설정은 대표 권한 계정에서만 바꿀 수 있습니다.</div>}
      {th.mode === "live" && !th.sms && <div className="th-banner">문자 발송 설정(솔라피 키·발신번호)이 없어 아침 리포트와 예약 확인 문자는 보내지지 않습니다. 운영 플랫폼 설정에서 등록해 주세요.</div>}
      <div style={{ marginBottom: 4 }}><Seg value={tab} options={["매장 설정", "매장 위치", "포스 연동", "카톡 알림톡"] as const} onChange={setTab} /></div>
      {tab === "매장 설정" && mine.map((s) => <StoreCard key={s.id} init={th.settings(s.id)} name={s.name} mark={s.mark} locked={locked} />)}
      {tab === "매장 위치" && mine.map((s) => <LocationCard key={s.id} init={th.settings(s.id)} name={s.name} mark={s.mark} locked={locked} />)}
      {tab === "포스 연동" && <PosPanel locked={locked} />}
      {tab === "카톡 알림톡" && <AlimtalkPanel />}
      {/* 저장된 가져오기 양식은 장부·매출 파일 가져오기 전용 — 대표 권한만 본다. */}
      {th.can.ledger && (
      <div className="th-card">
        <div className="th-cardhead"><h2>저장된 가져오기 양식</h2><span className="th-muted th-small">같은 머리글의 파일은 자동으로 인식합니다</span></div>
        {templates.length === 0 ? <Empty>파일을 한 번 가져오면 양식이 저장됩니다</Empty> : <div className="th-list">{templates.map((t) => <div className="th-row" key={t.id}><div className="grow">{t.name}<div className="th-muted th-small">{Object.keys(t.mapping).length}개 열 연결</div></div><button className="th-btn sm ghost danger" onClick={() => th.remove(t.id)}>삭제</button></div>)}</div>}
      </div>
      )}
      <div className="th-card">
        <h2>정기 알림</h2>
        <p className="th-muted" style={{ margin: "8px 0 0" }}>예약을 등록하면 고객에게 접수 문자, 대표 번호로 접수 알림을 바로 보냅니다(매장별로 끌 수 있음). 매일 08:00에 전날 실적(매장별 매출, 목표 달성률, 확인 필요 항목, 오늘 예약)을 아침 리포트 수신 번호로 문자로 보냅니다. 같은 시각에 내일 예약 고객에게 확인 문자를 보냅니다(매장별로 켠 경우). 수신 번호가 없거나 문자 설정이 없으면 보내지 않습니다.</p>
      </div>
      <div className="th-card">
        <div className="th-cardhead">
          <div><h2>구독·결제</h2><div className="th-muted th-small">30일 무료 체험과 매장 플랜(월 19,900원)을 관리합니다.</div></div>
          <Link className="th-btn sm" href="/tablehub/billing">구독·결제 보기</Link>
        </div>
        <p className="th-muted" style={{ margin: 0, lineHeight: 1.7 }}>체험 잔여일, 다음 결제일, 결제내역을 확인하고 카드 등록·구독 해지를 할 수 있습니다. 결제는 웹에서만 진행되며 앱 안에서는 안내하지 않습니다.</p>
      </div>
      {th.mode === "live" && th.can.settings && <AuditPanel />}
      {th.ready && <AccountDeleteCard />}
    </>
  );
}

/** 장부 수정·삭제 감사 로그(대표 이상). 누가 언제 어떤 기록을 바꿨는지와 그 전 내용을 보여 준다. */
function AuditPanel() {
  const th = useTh();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<AuditLogItem[] | null>(null);
  async function load() {
    setBusy(true);
    const r = await thAuditLog(200);
    setBusy(false);
    if (!r.ok) return th.toast(r.error, true);
    setItems(r.data);
  }
  return (
    <div className="th-card">
      <div className="th-cardhead">
        <div><h2>장부 수정·삭제 이력</h2><div className="th-muted th-small">매출·지출 등 기록을 고치거나 지우면 누가·언제·무엇을 바꿨는지와 그 전 내용이 남습니다. 일반 직원은 장부 삭제가 막힙니다.</div></div>
        <button type="button" className="th-btn sm" disabled={busy} onClick={() => { setOpen((v) => !v); if (!open && items == null) void load(); }}>{busy ? "불러오는 중…" : open ? "닫기" : "이력 보기"}</button>
      </div>
      {open && (
        items == null ? <div className="th-empty">불러오는 중입니다…</div>
          : items.length === 0 ? <div className="th-empty">아직 수정·삭제 이력이 없습니다.</div>
          : (
            <div className="th-tablewrap">
              <table>
                <thead><tr><th>일시</th><th>매장</th><th>사람</th><th>동작</th><th>대상</th><th>바뀌기 전 내용</th><th>바뀐 뒤 내용</th></tr></thead>
                <tbody>
                  {items.map((a) => (
                    <tr key={a.id}>
                      <td>{new Date(a.at).toLocaleString("ko-KR", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}</td>
                      <td>{storeName(a.storeId as never)}</td>
                      <td className="th-strong">{a.who}</td>
                      <td><span className={`th-tag ${a.action === "delete" ? "bad" : "warn"}`}>{a.action === "delete" ? "삭제" : "수정"}</span></td>
                      <td className="th-muted">{a.targetKind === "tx" ? "장부" : a.targetKind}{a.targetId ? ` · ${a.targetId}` : ""}</td>
                      <td className="th-muted">{a.prevSummary}</td>
                      <td className="th-muted">{a.action === "delete" ? "—" : a.nextSummary ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
      )}
    </div>
  );
}

function StoreCard({ init, name, mark, locked }: { init: StoreSettings; name: string; mark: string; locked: boolean }) {
  const th = useTh();
  const [f, setF] = useState<StoreSettings>(init);
  const num = (k: "costCap" | "dropAlert") => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value === "" ? undefined : Number(e.target.value) } as StoreSettings);
  const split = f.targetHall != null || f.targetDelivery != null;
  // 월 목표를 적으면 그 값을 쓰고, 일 목표 합계는 이번 달 일수로 나눈 값으로 맞춰 둔다.
  const setMonthly = (n: number) => setF({ ...f, monthlyTarget: n > 0 ? n : undefined, targetHall: undefined, targetDelivery: undefined, dailyTarget: n > 0 ? Math.round(n / daysInMonth(th.today.slice(0, 7))) : f.dailyTarget });
  // 홀·배달 목표를 적으면 합계를 일 매출 목표로 쓰고, 월 목표는 비운다(일 목표 기준으로 전환).
  const setTarget = (k: "targetHall" | "targetDelivery", n: number) => {
    const next = { ...f, targetHall: split ? f.targetHall ?? 0 : f.dailyTarget || 0, targetDelivery: f.targetDelivery ?? 0, [k]: n };
    setF({ ...next, monthlyTarget: undefined, dailyTarget: (next.targetHall ?? 0) + (next.targetDelivery ?? 0) });
  };
  async function save() {
    // 위치·반경은 「매장 위치」 탭이 관리하므로 저장된 값을 그대로 둔다.
    const cur = th.settings(f.storeId);
    if (await th.save({ ...f, lat: cur.lat, lng: cur.lng, placeName: cur.placeName, address: cur.address, radiusM: cur.radiusM, qrRequired: cur.qrRequired, dailyTarget: f.dailyTarget || 0 })) th.toast(`${name} 설정을 저장했습니다.`);
  }
  return (
    <div className="th-card">
      <div className="th-cardhead"><div className="th-row" style={{ border: 0, padding: 0 }}><div className="th-mark">{mark}</div><h2>{name}</h2></div><span className={`th-tag ${init.lat != null ? "good" : "warn"}`}>{init.lat != null ? "위치 등록됨" : "위치 미등록"}</span></div>
      <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="th-form">
          <Field label="월 매출 목표(원)"><WonInput className="th-input" value={f.monthlyTarget || 0} onValueChange={setMonthly} /></Field>
          <Field label="일 매출 목표 — 홀·포장(원)"><WonInput className="th-input" value={split ? f.targetHall || 0 : f.dailyTarget || 0} onValueChange={(n) => setTarget("targetHall", n)} /></Field>
          <Field label="일 매출 목표 — 배달(원)"><WonInput className="th-input" value={f.targetDelivery || 0} onValueChange={(n) => setTarget("targetDelivery", n)} /></Field>
          <Field label="일 매출 목표 합계"><input className="th-input" readOnly tabIndex={-1} value={(f.dailyTarget || 0).toLocaleString("ko-KR")} /></Field>
          <Field label="원가율 상한(%)"><input className="th-input" inputMode="decimal" value={f.costCap ?? ""} onChange={num("costCap")} /></Field>
          <Field label="매출 하락 경고 기준(%)"><input className="th-input" inputMode="numeric" value={f.dropAlert ?? ""} onChange={num("dropAlert")} /></Field>
          {DELIVERY_CHANNELS.map((c) => <Field key={c} label={`${c} 수수료율(%)`}><input className="th-input" inputMode="decimal" value={f.feeRates[c] ?? ""} onChange={(e) => setF({ ...f, feeRates: { ...f.feeRates, [c]: e.target.value === "" ? undefined : Number(e.target.value) } })} /></Field>)}
        </div>
        <div className="th-form" style={{ marginTop: 10 }}>
          <Field label="최저임금 시급(원)"><WonInput className="th-input" value={f.minWage ?? 0} onValueChange={(minWage) => setF({ ...f, minWage })} /></Field>
          <Field label="상시 근로자"><select value={f.fivePlus ? "1" : "0"} onChange={(e) => setF({ ...f, fivePlus: e.target.value === "1" })}><option value="0">5인 미만 (가산수당 미적용)</option><option value="1">5인 이상 (연장·야간 가산)</option></select></Field>
          <Field label="아침 리포트 수신 번호(쉼표로 구분)"><input className="th-input" inputMode="tel" value={f.reportPhones ?? ""} onChange={(e) => setF({ ...f, reportPhones: e.target.value })} /></Field>
          <Field label="예약 전날 확인 문자"><select value={f.remindSms ? "1" : "0"} onChange={(e) => setF({ ...f, remindSms: e.target.value === "1" })}><option value="0">보내지 않음</option><option value="1">보냄</option></select></Field>
          <Field label="확인 문자 문구 ({매장} {이름} {시간} {인원})" wide><input className="th-input" value={f.remindTemplate ?? ""} placeholder="[{매장}] {이름}님, 내일 {시간} {인원}명 예약 확인 문자입니다. 변경·취소는 매장으로 연락 부탁드립니다." onChange={(e) => setF({ ...f, remindTemplate: e.target.value })} /></Field>
        </div>
        <div className="th-form" style={{ marginTop: 10 }}>
          <Field label="예약 등록 시 접수 문자"><select value={f.resvSms === false ? "0" : "1"} onChange={(e) => setF({ ...f, resvSms: e.target.value === "1" })}><option value="1">고객·대표에게 바로 보냄</option><option value="0">보내지 않음</option></select></Field>
          <Field label="예약·가입 신청 알림 받을 대표 번호(쉼표로 구분)"><input className="th-input" inputMode="tel" value={f.ownerPhones ?? ""} placeholder="비우면 아침 리포트 수신 번호로 보냅니다" onChange={(e) => setF({ ...f, ownerPhones: e.target.value })} /></Field>
          <Field label="접수 문자 문구 ({매장} {이름} {날짜} {시간} {인원})" wide><input className="th-input" value={f.resvTemplate ?? ""} placeholder={RESV_TEMPLATE} onChange={(e) => setF({ ...f, resvTemplate: e.target.value })} /></Field>
        </div>
        <div className="th-actions" style={{ marginTop: 12, justifyContent: "space-between" }}>
          <span className="th-small th-muted">최저임금 기본값은 2026년 시급 10,320원입니다. 해가 바뀌면 고시 금액으로 고쳐 주세요. 매장 위치와 출퇴근 반경은 「매장 위치」 탭에서 정합니다.</span>
          <button type="button" className="th-btn pri" onClick={save}>설정 저장</button>
        </div>
      </fieldset>
    </div>
  );
}

function LocationCard({ init, name, mark, locked }: { init: StoreSettings; name: string; mark: string; locked: boolean }) {
  const th = useTh();
  const [f, setF] = useState({ lat: init.lat, lng: init.lng, placeName: init.placeName ?? "", address: init.address ?? "", radiusM: init.radiusM, qrRequired: init.qrRequired });
  const [q, setQ] = useState(name);
  const [link, setLink] = useState("");
  const [found, setFound] = useState<Place[] | null>(null);
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const demo = th.mode !== "live";
  const has = f.lat != null && f.lng != null;

  async function search() {
    if (demo) return th.toast("체험 모드에서는 지도 검색을 쓰지 않습니다. 로그인 후 이용해 주세요.", true);
    setBusy(true);
    const r = await thPlaceSearch(q);
    setBusy(false);
    if (!r.ok) return th.toast(r.error, true);
    setFound(r.data.places); setSource(r.data.source);
  }
  async function fromLink() {
    if (demo) return th.toast("체험 모드에서는 링크 읽기를 쓰지 않습니다.", true);
    setBusy(true);
    const r = await thPlaceFromLink(link);
    setBusy(false);
    if (!r.ok) return th.toast(r.error, true);
    setF({ ...f, lat: r.data.lat, lng: r.data.lng }); th.toast("링크에서 위치를 읽었습니다. 지도를 확인하고 저장해 주세요.");
  }
  function here() {
    if (!navigator.geolocation) return th.toast("이 기기는 위치를 지원하지 않습니다.", true);
    navigator.geolocation.getCurrentPosition((p) => { setF({ ...f, lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6 }); th.toast("현재 위치를 넣었습니다. 지도를 확인하고 저장해 주세요."); }, () => th.toast("위치 권한이 필요합니다.", true), { enableHighAccuracy: true, timeout: 20000 });
  }
  async function save() {
    if (!has) return th.toast("위치를 먼저 정해 주세요.", true);
    if (f.address.trim() && !addr.ok) return th.toast(`주소를 확인해 주세요: ${addr.problems.join(" ")}`, true);
    const radiusM = Math.min(300, Math.max(30, f.radiusM || 100));
    if (await th.save({ ...th.settings(init.storeId), lat: f.lat, lng: f.lng, placeName: f.placeName || undefined, address: f.address || undefined, radiusM, qrRequired: f.qrRequired })) th.toast(`${name} 위치를 저장했습니다.`);
  }
  const addr = checkAddress(f.address);
  const numOr = (v: string) => (v === "" || Number.isNaN(Number(v)) ? undefined : Number(v));
  return (
    <div className="th-card">
      <div className="th-cardhead"><div className="th-row" style={{ border: 0, padding: 0 }}><div className="th-mark">{mark}</div><h2>{name}</h2></div><span className={`th-tag ${has ? "good" : "warn"}`}>{has ? "위치 등록됨" : "위치 미등록"}</span></div>
      <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="th-form">
          <Field label="상호 또는 주소로 검색" wide><input className="th-input" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); search(); } }} /></Field>
          <button type="button" className="th-btn pri" disabled={busy} onClick={search}>{busy ? "찾는 중…" : "지도에서 검색"}</button>
          <button type="button" className="th-btn" onClick={here}>현재 위치 사용</button>
        </div>
        {found && (found.length === 0 ? <p className="th-small th-muted" style={{ marginTop: 10 }}>검색 결과가 없습니다. 도로명 주소로 다시 찾거나 아래에 구글맵 링크를 붙여 넣어 주세요.</p> : (
          <div className="th-list" style={{ marginTop: 10 }}>
            {found.map((p, i) => <div className="th-row" key={i}><div className="grow"><span className="th-strong">{p.name}</span><div className="th-muted th-small">{p.address}</div></div><button type="button" className="th-btn sm" onClick={() => { setF({ ...f, lat: p.lat, lng: p.lng, placeName: p.name, address: p.address }); setFound(null); }}>이 위치로</button></div>)}
            <p className="th-small th-muted" style={{ margin: "6px 0 0" }}>{source === "google" ? "구글 지도 검색 결과입니다." : "구글 지도 키가 없어 공개 지도(오픈스트리트맵)로 검색했습니다. 상호가 안 나오면 도로명 주소나 구글맵 링크를 써 주세요."}</p>
          </div>
        ))}
        <div className="th-form" style={{ marginTop: 10 }}>
          <Field label="구글맵 링크 붙여넣기 (공유 링크 또는 주소창 주소)" wide><input className="th-input" value={link} placeholder="https://maps.app.goo.gl/…" onChange={(e) => setLink(e.target.value)} /></Field>
          <button type="button" className="th-btn" disabled={busy || !link.trim()} onClick={fromLink}>링크에서 위치 읽기</button>
          <a className="th-btn ghost" href={`https://www.google.com/maps/search/${encodeURIComponent(q)}`} target="_blank" rel="noreferrer">구글맵 열기</a>
        </div>
        {has && (
          <>
            <iframe title={`${name} 위치`} src={`https://www.google.com/maps?q=${f.lat},${f.lng}&z=17&hl=ko&output=embed`} loading="lazy" referrerPolicy="no-referrer-when-downgrade" style={{ width: "100%", height: 260, border: 0, borderRadius: 12, marginTop: 12 }} />
            <p className="th-small th-muted" style={{ marginTop: 6 }}>{f.placeName && <b>{f.placeName} · </b>}{f.address || "핀이 매장 출입구와 다르면 아래 좌표를 고치거나 매장에서 「현재 위치 사용」을 눌러 주세요."}</p>
          </>
        )}
        <div className="th-form" style={{ marginTop: 10 }}>
          <Field label="도로명 주소 (시·도 + 시·군·구 + 도로명 + 번호)" wide>
            <input className={`th-input${f.address.trim() && !addr.ok ? " th-unsure" : ""}`} value={f.address} placeholder="서울특별시 송파구 올림픽로 269" onChange={(e) => setF({ ...f, address: e.target.value })} />
            {f.address.trim() && !addr.ok && <span className="th-small" style={{ color: "var(--warn, #c77700)" }}>{addr.problems.join(" ")}</span>}
          </Field>
        </div>
        <div className="th-form" style={{ marginTop: 10 }}>
          <Field label="위도"><input className="th-input" inputMode="decimal" value={f.lat ?? ""} onChange={(e) => setF({ ...f, lat: numOr(e.target.value) })} /></Field>
          <Field label="경도"><input className="th-input" inputMode="decimal" value={f.lng ?? ""} onChange={(e) => setF({ ...f, lng: numOr(e.target.value) })} /></Field>
          <Field label="출퇴근 허용 반경(30~300m)"><input className="th-input" inputMode="numeric" value={f.radiusM ?? ""} onChange={(e) => setF({ ...f, radiusM: numOr(e.target.value) ?? 0 })} /></Field>
          <Field label="출퇴근 확인 방식"><select value={f.qrRequired ? "1" : "0"} onChange={(e) => setF({ ...f, qrRequired: e.target.value === "1" })}><option value="0">GPS (매장 반경 안에서 버튼)</option><option value="1">GPS + 매장 QR</option></select></Field>
        </div>
        <div className="th-actions" style={{ marginTop: 12, justifyContent: "space-between" }}>
          <span className="th-small th-muted">직원은 이 위치의 반경 안에서만 출퇴근을 기록할 수 있습니다. 건물 안에서는 GPS 오차가 있어 반경 100m 안팎을 권합니다.</span>
          <button type="button" className="th-btn pri" onClick={save}>위치 저장</button>
        </div>
      </fieldset>
    </div>
  );
}

const POS_SAMPLE = `{
  "sales": [
    {
      "receiptNo": "20261209-0001",
      "date": "2026-12-09",
      "time": "18:32",
      "amount": 86000,
      "channel": "홀",
      "pay": "카드",
      "items": [
        { "menu": "한우 채끝 스테이크", "qty": 1, "amount": 62000 },
        { "menu": "하우스 와인", "qty": 2, "amount": 24000 }
      ]
    }
  ]
}`;

// 업체별 진행 순서. 업체 API는 계약·승인이 필요해 확인된 내용만 적고, 그 전까지는 파일(CSV) 방식으로 받는다.
const POS_GUIDE: Record<PosVendor, string> = {
  okpos: "업체(또는 대리점)에 외부 매출 전송 지원 여부를 문의하고, 그 전까지는 백오피스 매출 내역을 CSV로 받아 보냅니다.",
  posbank: "업체에 매출 데이터 외부 연동 지원 여부를 문의하고, 그 전까지는 매출 내역 CSV를 보냅니다.",
  tossplace: "토스플레이스 관리 화면의 매출 내보내기 파일을 보냅니다. 개발자 연동 제공 여부는 업체 확인 후 JSON 전송으로 바꿉니다.",
  torder: "티오더 관리자 화면의 주문 내역 파일을 보냅니다. 주문 번호가 영수증 번호로 쓰입니다.",
  payhere: "페이히어 관리 화면의 매출 내보내기 파일을 보냅니다. 업체 연동이 열리면 JSON 전송으로 바꿉니다.",
  etc: "중계 프로그램은 위 JSON 규격으로 보냅니다.",
};

/** 포스(POS) 연동: 매장별 연동 키를 발급하고, 포스 업체·중계 프로그램이 매출을 보낼 주소와 형식을 보여 준다. */
function PosPanel({ locked }: { locked: boolean }) {
  const th = useTh();
  const [info, setInfo] = useState<PosInfo[] | null>(null);
  const [shown, setShown] = useState<{ storeId: StoreId; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const live = th.mode === "live";
  const url = typeof window === "undefined" ? "/tablehub/api/pos" : `${window.location.origin}/tablehub/api/pos`;
  const syncUrl = typeof window === "undefined" ? "/tablehub/api/pos/sync" : `${window.location.origin}/tablehub/api/pos/sync`;
  async function load() { const r = await thPosInfo(); if (r.ok) setInfo(r.data); }
  useEffect(() => { if (live && !locked) void load(); }, [live, locked]);
  const copy = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => th.toast(`${what} 복사했습니다.`), () => th.toast("복사하지 못했습니다.", true));
  async function issue(storeId: StoreId, again: boolean) {
    if (again && !confirm("새 키를 발급하면 지금 쓰는 키는 바로 끊깁니다. 포스 쪽 설정도 새 키로 바꿔야 합니다. 계속할까요?")) return;
    setBusy(true);
    const r = await thPosIssue(storeId);
    setBusy(false);
    if (!r.ok) return th.toast(r.error, true);
    setShown({ storeId, key: r.data }); void load();
  }
  async function revoke(storeId: StoreId) {
    if (!confirm("연동을 끊을까요? 이 매장의 포스 매출이 더 이상 들어오지 않습니다. 이미 들어온 매출은 그대로 남습니다.")) return;
    setBusy(true);
    const r = await thPosRevoke(storeId);
    setBusy(false);
    if (!r.ok) return th.toast(r.error, true);
    if (shown?.storeId === storeId) setShown(null);
    void load();
  }
  const mine = STORES.filter((s) => th.storeIds.includes(s.id));
  return (
    <>
      <div className="th-card">
        <div className="th-cardhead"><h2>포스 매출 자동 수신</h2><span className="th-muted th-small">매장별 연동 키로 구분합니다</span></div>
        <p className="th-muted" style={{ margin: "0 0 10px", lineHeight: 1.7 }}>포스 업체나 중계 프로그램이 결제 내역을 아래 주소로 보내면 장부의 「매출」로 바로 들어갑니다. 같은 영수증 번호를 다시 보내면 덮어쓰므로 중복되지 않고, 취소 건은 <code>canceled: true</code> 로 보내면 지워집니다. 메뉴 줄(items)을 함께 보내면 식자재 사용량과 메뉴 원가 계산에도 쓰입니다.</p>
        {!live ? <div className="th-banner">체험 모드에서는 키를 발급할 수 없습니다. 대표 계정으로 로그인해 주세요.</div> : locked ? <div className="th-banner">포스 연동은 대표 권한 계정에서만 설정할 수 있습니다.</div> : (
          <div className="th-list">
            {mine.map((s) => { const k = info?.find((x) => x.storeId === s.id); return (
              <div className="th-row" key={s.id} style={{ flexWrap: "wrap" }}>
                <div className="grow">
                  <span className="th-strong">{s.name}</span> {k?.issued ? <span className="th-tag good">키 발급됨 ···{k.hint}</span> : <span className="th-tag">미연동</span>}
                  <div className="th-muted th-small">{k?.issued ? (k.lastAt ? `최근 수신 ${new Date(k.lastAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })} · ${k.lastCount ?? 0}건 · 누적 ${k.total ?? 0}건${k.vendor ? ` · ${POS_VENDOR_LABEL[k.vendor as PosVendor] ?? k.vendor}` : ""}${k.lastFormat ? ` · ${k.lastFormat.toUpperCase()}` : ""}` : "아직 들어온 매출이 없습니다") : "키를 발급해 포스 업체에 전달합니다"}</div>
                  {k?.lastErrors?.length ? <div className="th-small" style={{ color: "var(--warn, #c77700)" }}>최근 수신 오류: {k.lastErrors.join(" / ")}</div> : null}
                </div>
                <span className="th-actions">
                  <button className="th-btn sm" disabled={busy || !info} onClick={() => issue(s.id, !!k?.issued)}>{k?.issued ? "키 재발급" : "키 발급"}</button>
                  {k?.issued && <button className="th-btn sm ghost danger" disabled={busy} onClick={() => revoke(s.id)}>연동 끊기</button>}
                </span>
              </div>); })}
          </div>
        )}
        {shown && (
          <div className="th-banner" style={{ marginTop: 12 }}>
            <b>{storeName(shown.storeId)} 연동 키</b> — 지금 한 번만 보입니다. 복사해 포스 업체에 전달하고, 다른 곳에는 공유하지 마세요.
            <div style={{ margin: "8px 0", wordBreak: "break-all", fontFamily: "ui-monospace, monospace", fontSize: 13 }}>{shown.key}</div>
            <span className="th-actions"><button className="th-btn sm" onClick={() => copy(shown.key, "연동 키를")}>키 복사</button><button className="th-btn sm ghost" onClick={() => setShown(null)}>가리기</button></span>
          </div>
        )}
      </div>
      <div className="th-card" id="pos-auto">
        <div className="th-cardhead"><h2>POS 자동 연동 안내 (실시간 API 수신)</h2><button className="th-btn sm" onClick={() => copy(syncUrl, "자동 동기화 주소를")}>주소 복사</button></div>
        <div className="th-list">
          <div className="th-row"><div className="grow"><span className="th-strong">자동 동기화 주소</span><div className="th-muted th-small" style={{ wordBreak: "break-all" }}>POST {syncUrl}</div></div></div>
          <div className="th-row"><div className="grow"><span className="th-strong">인증</span><div className="th-muted th-small">Authorization: Bearer &lt;매장 연동 키&gt; · 서버 환경변수 <code>TABLEHUB_POS_SYNC_TOKEN_&lt;매장&gt;</code> 도 쓸 수 있습니다(토큰은 코드·저장소에 적지 않음)</div></div></div>
          <div className="th-row"><div className="grow"><span className="th-strong">보내는 형식</span><div className="th-muted th-small"><code>{`{ "mode": "daily" | "monthly" | "menu" | "hourly", "records": [ ... ] }`}</code> — daily: date·netSales·grossSales·discount·receipts·card·cash·other·channel / monthly: year·month·netSales… / menu: date·menuName·qty·sales / hourly: date·hour(0~23)·netSales·count</div></div></div>
          <div className="th-row"><div className="grow"><span className="th-strong">같은 날 다시 보내기</span><div className="th-muted th-small">daily 는 <code>firstpos-daily-YYYY-MM-DD</code>, monthly 는 <code>posmonth-&lt;매장&gt;-YYYY-MM</code>, menu 는 날짜·메뉴마다, hourly 는 <code>firstpos-hourly-&lt;매장&gt;-YYYY-MM-DD-HH</code> 고정 키로 덮어써 중복이 생기지 않습니다.</div></div></div>
          <div className="th-row"><div className="grow"><span className="th-strong">PC 예약 작업 (설치 3단계)</span><div className="th-muted th-small">저장소 <code>scripts/firstpos-sync</code> 폴더를 매장·사무실 PC에 복사 → <code>.env</code> 에 FirstPOS 비밀번호와 이 매장 연동 키를 입력 → <code>install_windows_task.bat</code> 더블클릭(매일 23:30·02:00 자동 실행)</div></div></div>
        </div>
        <p className="th-small th-muted" style={{ margin: "10px 0 0" }}>자동으로 들어온 매출은 <Link href="/tablehub/analysis?tab=posmonth" className="th-strong">매출 분석 → 이번 달 마감</Link> · <Link href="/tablehub/analysis?tab=hourly" className="th-strong">시간대별</Link> 에서 확인합니다. 일별 매출(daily)은 장부 「매출」의 그 날 기록으로 들어가므로 같은 날 수기 마감 입력을 함께 쓰지 마세요.</p>
      </div>
      <div className="th-card">
        <div className="th-cardhead"><h2>포스 업체 전달용 연동 규격</h2><button className="th-btn sm" onClick={() => copy(`[테이블허브 포스 매출 수신 규격]\n주소: POST ${url}\n인증: Authorization: Bearer <연동 키>\n형식: Content-Type: application/json\n한 번에 최대 500건, 같은 receiptNo 는 덮어씀, 취소는 canceled: true\n\n${POS_SAMPLE}`, "규격을")}>규격 복사</button></div>
        <div className="th-list">
          <div className="th-row"><div className="grow"><span className="th-strong">주소</span><div className="th-muted th-small" style={{ wordBreak: "break-all" }}>POST {url}</div></div><button className="th-btn sm" onClick={() => copy(url, "주소를")}>복사</button></div>
          <div className="th-row"><div className="grow"><span className="th-strong">인증</span><div className="th-muted th-small">헤더 Authorization: Bearer &lt;연동 키&gt; · Content-Type: application/json</div></div></div>
          <div className="th-row"><div className="grow"><span className="th-strong">필수 값</span><div className="th-muted th-small">receiptNo(영수증 번호) · date(YYYY-MM-DD) · amount(부가세 포함 결제 금액, 원)</div></div></div>
          <div className="th-row"><div className="grow"><span className="th-strong">선택 값</span><div className="th-muted th-small">time(HH:mm) · channel(홀·포장·배민 등, 없으면 홀) · pay(카드·현금) · items(메뉴·수량·금액) · canceled(true 면 취소)</div></div></div>
        </div>
        <pre style={{ margin: "12px 0 0", padding: 12, borderRadius: 10, background: "var(--soft)", fontSize: 12, overflowX: "auto", lineHeight: 1.55 }}>{POS_SAMPLE}</pre>
        <div className="th-cardhead" style={{ marginTop: 16 }}><h3>CSV로 보내기 (업체 API가 없을 때)</h3></div>
        <p className="th-small th-muted" style={{ margin: "4px 0 0", lineHeight: 1.7 }}>포스 백오피스에서 내려받은 일마감·영수증별 CSV를 같은 주소로 <code>Content-Type: text/csv</code> 로 보내면 열을 자동으로 맞춰 매출로 넣습니다. 영수증 번호 열이 있으면 같은 영수증은 덮어쓰고, 메뉴별 줄은 영수증 한 건으로 합칩니다. 어떤 포스인지 <code>X-Pos-Vendor</code> 헤더(okpos·posbank·tossplace·torder·payhere)로 알려 주면 위 목록에 표시됩니다. 매장 PC 예약 작업에서 매일 마감 뒤 한 번 보내는 방식을 권합니다.</p>
        <pre style={{ margin: "8px 0 0", padding: 12, borderRadius: 10, background: "var(--soft)", fontSize: 12, overflowX: "auto", lineHeight: 1.55 }}>{`curl -X POST ${url} \\\n  -H "Authorization: Bearer <연동 키>" \\\n  -H "Content-Type: text/csv" -H "X-Pos-Vendor: okpos" \\\n  --data-binary @매출_2026-12-24.csv`}</pre>
        <div className="th-list" style={{ marginTop: 10 }}>
          {(["okpos", "posbank", "tossplace", "torder", "payhere"] as PosVendor[]).map((v) => <div className="th-row" key={v}><div className="grow"><span className="th-strong">{POS_VENDOR_LABEL[v]}</span><div className="th-muted th-small">{POS_GUIDE[v]}</div></div></div>)}
        </div>
        <p className="th-small th-muted" style={{ marginTop: 10 }}>포스 업체가 외부 전송(웹훅·API)을 지원하지 않으면 지금처럼 「매입·매출 → 파일 가져오기」로 포스 매출 파일을 올리면 됩니다. 파일로 올린 날짜와 연동으로 들어온 날짜가 겹치면 매출이 두 번 잡히니 한 가지 방식만 써 주세요.</p>
      </div>
    </>
  );
}
