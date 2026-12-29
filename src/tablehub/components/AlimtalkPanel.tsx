"use client";

import { useEffect, useMemo, useState } from "react";
import { Field, Seg, StoreSelect, useDefaultStore } from "@th/components/ui";
import { useTh } from "@th/lib/store";
import { storeName } from "@th/lib/stores";
import type { AlimtalkContact, AlimtalkSettings, Attendance, ComplianceRecord, FixedCost, PosMonth, Shift, Staff, StoreId, Tx } from "@th/lib/types";
import {
  ALIMTALK_ITEMS, ALIMTALK_TIMES, alimtalkSettingsId, buildAlimtalkBriefing, maskAlimtalkPhone,
  normalizeAlimtalkSettings, parseAlimtalkPhones, validateAlimtalkSettings, type AlimtalkTime,
} from "@th/lib/alimtalk";
import { thAlimtalkDryRun } from "@th/server/actions";

const fmtPhone = (p: string) => {
  const d = p.replace(/\D/g, "");
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return d;
};

/**
 * 아침 카톡 알림톡 브리핑 설정·미리보기.
 * staff·guest 는 아무것도 그리지 않는다(매니저 이상 전용 — 서버도 hiddenKindsFor·needKind 로 막는다).
 */
export function AlimtalkPanel() {
  const th = useTh();
  if (!th.can.staff) {
    return (
      <div className="th-card">
        <h2>카톡 알림톡 브리핑</h2>
        <p className="th-muted" style={{ margin: "8px 0 0" }}>아침 카톡 알림톡 브리핑 설정은 매니저 이상 권한에서만 볼 수 있습니다.</p>
      </div>
    );
  }
  return <AlimtalkClient />;
}

function AlimtalkClient() {
  const th = useTh();
  const [storeId, setStoreId] = useState<StoreId>(useDefaultStore());
  const saved = th.all<AlimtalkSettings>("alimtalk").find((s) => s.id === alimtalkSettingsId(storeId));
  const savedKey = saved ? JSON.stringify(normalizeAlimtalkSettings(storeId, saved)) : "";
  const [f, setF] = useState<AlimtalkSettings>(() => normalizeAlimtalkSettings(storeId, saved ?? null));
  const [phoneInput, setPhoneInput] = useState("");
  const [role, setRole] = useState("대표");
  const [busy, setBusy] = useState(false);
  const [payload, setPayload] = useState<{ text: string; json: string } | null>(null);

  // 매장을 바꾸거나 저장이 끝나면 그 매장의 저장값으로 폼을 맞춘다.
  useEffect(() => {
    const rec = th.all<AlimtalkSettings>("alimtalk").find((x) => x.id === alimtalkSettingsId(storeId));
    setF(normalizeAlimtalkSettings(storeId, rec ?? null));
    setPhoneInput(""); setPayload(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId, th.ready, savedKey]);

  const briefing = useMemo(() => {
    if (!th.today) return null;
    return buildAlimtalkBriefing({
      today: th.today,
      stores: [{ storeId, items: f.items }],
      txs: th.all<Tx>("tx"), fixed: th.all<FixedCost>("fixed"), staff: th.all<Staff>("staff"),
      attendance: th.all<Attendance>("attendance"), shifts: th.all<Shift>("shift"),
      compliance: th.all<ComplianceRecord>("compliance"), posMonths: th.all<PosMonth>("posmonth"),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId, f.items, th.records, th.today]);

  const reportPhones = parseAlimtalkPhones(th.settings(storeId).reportPhones ?? "");

  function mergePhones(list: AlimtalkContact[]) {
    const next = [...f.phones];
    for (const c of list) if (!next.some((x) => x.phone === c.phone)) next.push(c);
    setF({ ...f, phones: next });
  }
  function addPhone() {
    const nums = parseAlimtalkPhones(phoneInput);
    if (!nums.length) return th.toast("번호를 확인해 주세요. 숫자 9자리 이상이어야 합니다.", true);
    mergePhones(nums.map((phone) => ({ label: role, phone })));
    setPhoneInput("");
  }
  function removePhone(phone: string) {
    setF({ ...f, phones: f.phones.filter((x) => x.phone !== phone) });
  }
  async function save() {
    const rec = normalizeAlimtalkSettings(storeId, f);
    const problem = validateAlimtalkSettings(rec);
    if (problem) return th.toast(problem, true);
    if (await th.save(rec)) th.toast(`${storeName(storeId)} 알림톡 설정을 저장했습니다.`);
  }
  async function showPayload() {
    setBusy(true);
    const r = await thAlimtalkDryRun(storeId);
    setBusy(false);
    if (!r.ok) return th.toast(r.error, true);
    setPayload({ text: r.data.text, json: JSON.stringify(r.data.payload, null, 2) });
  }

  const live = th.mode === "live";
  const recipients = f.phones.length
    ? f.phones.map((p) => `${p.label} ${maskAlimtalkPhone(p.phone)}`).join(", ")
    : "수신 번호 미입력";

  return (
    <>
      {!live && <div className="th-banner">체험 모드입니다. 설정은 이 화면에서만 바뀌고 실제 알림톡은 발송되지 않습니다.</div>}
      <div className="th-card">
        <div className="th-cardhead">
          <div>
            <h2>아침 카톡 알림톡 브리핑</h2>
            <div className="th-muted th-small">매일 정한 시각에 어제 매출·남은 돈, 급한 서류, 주휴수당, 마감 미제출 매장을 카톡 알림톡 한 통으로 보냅니다.</div>
          </div>
          <StoreSelect value={storeId} onChange={setStoreId} />
        </div>
        <div className="th-alim-topform">
          <Field label="아침 브리핑 수신">
            <select value={f.enabled ? "1" : "0"} onChange={(e) => setF({ ...f, enabled: e.target.value === "1" })}>
              <option value="0">꺼짐 — 보내지 않음</option>
              <option value="1">켜짐 — 매일 보냄</option>
            </select>
          </Field>
          <Field label="발송 시각 (한국 시간)">
            <Seg<AlimtalkTime> value={f.time} options={ALIMTALK_TIMES} onChange={(time) => setF({ ...f, time })} />
          </Field>
        </div>
        <div style={{ marginTop: 14 }}>
          <div className="th-small th-muted" style={{ marginBottom: 6 }}>수신 번호 (대표 본인·매니저 추가 가능 — 기본 미입력)</div>
          {f.phones.length > 0 ? (
            <div className="th-alim-phones">
              {f.phones.map((c) => (
                <span key={c.phone} className="th-alim-chip">
                  <em>{c.label}</em>{fmtPhone(c.phone)}
                  <button type="button" aria-label={`${c.label} 번호 삭제`} onClick={() => removePhone(c.phone)}>×</button>
                </span>
              ))}
            </div>
          ) : <div className="th-alim-nophones">받을 번호가 없습니다. 아래에서 번호를 넣어 주세요.</div>}
          <div className="th-alim-addrow">
            <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="받는 사람">
              <option value="대표">대표</option>
              <option value="매니저">매니저</option>
            </select>
            <input className="th-input" inputMode="tel" value={phoneInput} placeholder="010-0000-0000 (쉼표로 여러 개)" onChange={(e) => setPhoneInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addPhone(); } }} />
            <button type="button" className="th-btn" onClick={addPhone}>번호 추가</button>
          </div>
          {reportPhones.length > 0 && (
            <button type="button" className="th-btn sm ghost" style={{ marginTop: 6 }} onClick={() => mergePhones(reportPhones.map((phone, i) => ({ label: i === 0 ? "대표" : "매니저", phone })))}>
              아침 리포트 수신 번호에서 불러오기 ({reportPhones.length}개)
            </button>
          )}
        </div>
        <div style={{ marginTop: 16 }}>
          <div className="th-small th-muted" style={{ marginBottom: 6 }}>포함 항목</div>
          <div className="th-alim-items">
            {ALIMTALK_ITEMS.map((it) => (
              <label key={it.key} className="th-alim-item">
                <input type="checkbox" checked={f.items[it.key]} onChange={(e) => setF({ ...f, items: { ...f.items, [it.key]: e.target.checked } })} />
                <span><b>{it.label}</b><em>{it.desc}</em></span>
              </label>
            ))}
          </div>
        </div>
        <div className="th-actions" style={{ marginTop: 14, justifyContent: "space-between" }}>
          <span className="th-small th-muted">같은 번호를 여러 매장에 넣으면 한 통으로 묶어 보냅니다. 값이 없는 항목은 「기록 없음」으로 표시합니다.</span>
          <button type="button" className="th-btn pri" onClick={save}>설정 저장</button>
        </div>
      </div>

      {/* 미리보기에는 어제 매출·남은 돈(장부)이 들어가므로 대표 권한만 보여 준다(2026-12-29 장부 대표 권한 전용). */}
      {!th.can.ledger ? (
        <div className="th-card">
          <h2>카톡 알림톡 미리보기</h2>
          <p className="th-muted" style={{ marginTop: 8 }}>매출·남은 돈이 들어가는 알림톡 미리보기와 발송 페이로드는 대표 권한만 볼 수 있습니다.</p>
        </div>
      ) : (
      <div className="th-card">
        <div className="th-cardhead">
          <div>
            <h2>카톡 알림톡 미리보기</h2>
            <div className="th-muted th-small">{storeName(storeId)} · 매일 {f.time} · {recipients}</div>
          </div>
          <span className={`th-tag ${f.enabled ? "good" : ""}`}>{f.enabled ? "수신 켜짐" : "수신 꺼짐"}</span>
        </div>
        {!briefing ? <div className="th-empty">불러오는 중입니다…</div> : (
          <div className="th-alim-phone" role="img" aria-label="카카오톡 알림톡 미리보기">
            <div className="th-alim-chathead"><span className="th-alim-badge">알림톡</span><b>테이블허브</b></div>
            <div className="th-alim-bubble">
              <div className="th-alim-bubblehead">[테이블허브] {briefing.dateLabel} 아침 브리핑</div>
              {briefing.sections.map((sec) => (
                <div key={sec.key} className="th-alim-sec">
                  <div className="th-alim-sect">{sec.title}</div>
                  {sec.lines.map((l, i) => <div key={i} className="th-alim-line">· {l}</div>)}
                </div>
              ))}
            </div>
            <p className="th-alim-meta">실제 매장 기록으로 조립한 미리보기입니다. {f.enabled ? (f.phones.length ? `매일 ${f.time}에 위 번호로 보냅니다.` : "수신 번호를 넣어야 발송됩니다.") : "수신을 켜면 이 문구로 보냅니다."} 기록이 없는 항목은 숫자를 만들지 않고 「기록 없음」·「—」로 표시합니다.</p>
          </div>
        )}
        {live && (
          <div className="th-actions" style={{ marginTop: 12, alignItems: "flex-start", flexDirection: "column" }}>
            <button type="button" className="th-btn sm" disabled={busy} onClick={showPayload}>{busy ? "만드는 중…" : "발송 페이로드 보기 (dry-run · 실제 발송 안 함)"}</button>
            {payload && (
              <>
                <div className="th-small th-muted">알림톡 발송 키(ALIMTALK_API_KEY)가 없으면 위 JSON 은 발송되지 않고 로그로만 남습니다. 저장한 설정 기준으로 조립했습니다.</div>
                <pre className="th-alim-pre">{payload.json}</pre>
              </>
            )}
          </div>
        )}
      </div>
      )}

      <div className="th-card">
        <h2>발송·심사 안내</h2>
        <p className="th-muted" style={{ margin: "8px 0 0", lineHeight: 1.7 }}>
          카카오 알림톡은 카카오 비즈니스 채널 인증과 승인된 템플릿이 있어야 발송됩니다. 지금은 발송 키가 없으면 실제로 보내지 않고 미리보기(payload)만 남깁니다.
          단가·채널 인증·템플릿 심사 절차는 저장소의 <code>docs/tablehub-alimtalk-checklist.md</code> 에 정리했습니다.
        </p>
      </div>
    </>
  );
}
