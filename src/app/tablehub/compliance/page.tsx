"use client";

// 서류 만료 관리(/tablehub/compliance) — 보건증(직원별)·영업신고증·위생교육 수료증(매장별)의 만료일을 한곳에서 보고
// 정상 / D-30 임박 / D-7 긴급 / 만료 배지로 알려 준다. 매니저 이상만.
// · 보건증은 직원 명부(Staff.healthCertExpiry)와 이어진다 — 저장하면 직원 명부의 보건증 만료일도 함께 바뀐다.
// · 서류 사진·PDF를 올리면 증빙(photo)으로 보관하고, 서버 OCR(thReadComplianceDoc)로 발급일·만료일을 읽어 채운다.
import { useEffect, useState } from "react";
import { useTh } from "@th/lib/store";
import { Empty, Field, Modal, PageHead, Seg, StoreSelect, readFileDataUrl, shrinkImage, useDefaultStore } from "@th/components/ui";
import { storeName } from "@th/lib/stores";
import {
  COMPLIANCE_DOC_LABEL, COMPLIANCE_DOC_TYPES, buildComplianceItems, complianceAlertItems, complianceAlertLine, complianceCounts, complianceDdayText,
  complianceRecordId, suggestComplianceExpiry, type ComplianceItem, type ComplianceStatus,
} from "@th/lib/compliance";
import { thGetPhoto, thReadComplianceDoc, thSavePhoto } from "@th/server/actions";
import type { ComplianceDocType, ComplianceRecord, Staff, StoreId } from "@th/lib/types";

type Filter = "전체" | ComplianceDocType;
const FILTERS: readonly Filter[] = ["전체", ...COMPLIANCE_DOC_TYPES];
const SUMMARY: { status: ComplianceStatus; label: string }[] = [
  { status: "expired", label: "만료" },
  { status: "d7", label: "D-7 긴급" },
  { status: "d30", label: "D-30 임박" },
  { status: "ok", label: "정상" },
  { status: "none", label: "미등록" },
];

export default function CompliancePage() {
  const th = useTh();
  const [filter, setFilter] = useState<Filter>("전체");
  const [edit, setEdit] = useState<ComplianceItem | "new" | null>(null);

  const records = th.all<ComplianceRecord>("compliance").filter((r) => th.storeIds.includes(r.storeId));
  const staff = th.all<Staff>("staff").filter((s) => th.storeIds.includes(s.storeId));
  const items = th.today ? buildComplianceItems({ stores: th.storeIds, storeNames: storeName, staff, records, today: th.today }) : [];
  const counts = complianceCounts(items);
  const alerts = complianceAlertItems(items);
  const list = filter === "전체" ? items : items.filter((i) => i.docType === filter);

  if (!th.can.staff) {
    return (
      <>
        <PageHead eyebrow="LICENSE & HEALTH" title="서류 만료 관리" lead="보건증·영업신고증·위생교육 수료증의 만료일을 관리합니다." />
        <div className="th-card"><Empty>매니저·대표 권한 전용 메뉴입니다</Empty></div>
      </>
    );
  }

  return (
    <>
      <PageHead eyebrow="LICENSE & HEALTH" title="서류 만료 관리" lead="보건증·영업신고증·위생교육 수료증의 만료일을 한곳에서 보고, D-30·D-7·만료를 배지로 미리 알려 드립니다.">
        <button type="button" className="th-btn pri" onClick={() => setEdit("new")}>서류 등록</button>
      </PageHead>

      <div className="th-cmp-sum" role="list" aria-label="서류 만료 현황">
        {SUMMARY.map((s) => (
          <div key={s.status} role="listitem" className={`th-cmp-sumitem st-${s.status}${counts[s.status] ? " on" : ""}`}>
            <span className="k">{s.label}</span>
            <b className="v">{counts[s.status]}</b>
          </div>
        ))}
      </div>

      {alerts.length > 0 && (
        <div className="th-cmp-warn" role="status">
          <b>갱신이 필요한 서류 {alerts.length}건</b>
          <span>{complianceAlertLine(alerts)}</span>
        </div>
      )}

      <div className="th-cmp-bar">
        <Seg value={filter} options={FILTERS} onChange={setFilter} />
        <span className="th-small th-muted">D-30 이하 서류는 홈 화면 맨 위에 배지로 뜹니다</span>
      </div>

      <div className="th-card">
        <div className="th-cardhead">
          <div>
            <h2>등록 서류</h2>
            <div className="th-muted th-small">{filter === "전체" ? "전체" : COMPLIANCE_DOC_LABEL[filter]} · {list.length}건 · 급한 순</div>
          </div>
          <button type="button" className="th-btn sm" onClick={() => setEdit("new")}>서류 등록</button>
        </div>
        {list.length === 0 ? (
          <Empty>
            {filter === "전체" ? "등록된 서류가 없습니다. 「서류 등록」으로 보건증·영업신고증·위생교육 수료증을 올려 주세요." : `${COMPLIANCE_DOC_LABEL[filter]} 서류가 없습니다.`}
          </Empty>
        ) : (
          <div className="th-cmp-list">
            {list.map((it) => (
              <div key={`${it.id}-${it.record ? "r" : "d"}`} className={`th-cmp-row st-${it.state.status}`}>
                <div className="main">
                  <div className="l1">
                    <b>{it.name}</b>
                    <span className="th-tag">{it.docType}</span>
                  </div>
                  <div className="l2">
                    {it.docType === "보건증" ? `${storeName(it.storeId)} · 직원 보건증` : storeName(it.storeId)}
                    {" · "}만료일 {it.expiryDate ?? "없음"}
                    {it.state.daysLeft != null ? ` · ${complianceDdayText(it.state)}` : ""}
                    {it.photoId ? " · 증빙 있음" : ""}
                  </div>
                  {(it.issuedDate || it.memo) && (
                    <div className="l2">{[it.issuedDate ? `발급일 ${it.issuedDate}` : "", it.memo].filter(Boolean).join(" · ")}</div>
                  )}
                </div>
                <div className="side">
                  <span className={`th-cmp-badge st-${it.state.status}`}>{it.state.label}</span>
                  <button type="button" className="th-btn sm ghost" onClick={() => setEdit(it)}>{it.record ? "수정" : "등록"}</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <p className="th-small th-muted" style={{ marginTop: 12 }}>
        보건증(건강진단결과서)과 위생교육 수료증은 발급일·수료일부터 1년을 만료일로 자동 제안합니다. 실제 유효기간·교육 주기는 관할 보건소·교육기관 안내를 확인해 주세요.
        영업신고증은 유효기간이 없어 만료일을 비워 둘 수 있습니다. 사진에서 읽은 날짜는 저장 전에 꼭 확인해 주세요.
      </p>

      {edit && <ComplianceForm item={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function ComplianceForm({ item, onClose }: { item: ComplianceItem | null; onClose: () => void }) {
  const th = useTh();
  const def = useDefaultStore();
  const [storeId, setStoreId] = useState<StoreId>(item?.storeId ?? def);
  const [docType, setDocType] = useState<ComplianceDocType>(item?.docType ?? "보건증");
  const [staffId, setStaffId] = useState<string>(item?.staffId ?? "");
  const [issuedDate, setIssuedDate] = useState(item?.issuedDate ?? "");
  const [expiryDate, setExpiryDate] = useState(item?.expiryDate ?? "");
  const [memo, setMemo] = useState(item?.memo ?? "");
  const [photoId, setPhotoId] = useState<string | null>(item?.photoId ?? null);
  const [photoUrl, setPhotoUrl] = useState("");
  const [source, setSource] = useState<ComplianceRecord["source"]>("manual");
  const [touchedExpiry, setTouchedExpiry] = useState(!!item?.expiryDate);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);

  const allStaff = th.all<Staff>("staff");
  const staffList = allStaff.filter((s) => s.storeId === storeId && s.active);

  useEffect(() => {
    if (docType !== "보건증") return;
    if (!staffList.some((s) => s.id === staffId)) setStaffId(staffList[0]?.id ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeId, docType]);

  useEffect(() => {
    let alive = true;
    if (item?.photoId) thGetPhoto(item.photoId).then((r) => { if (alive && r.ok) setPhotoUrl(r.data); });
    return () => { alive = false; };
  }, [item?.photoId]);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      const url = isPdf ? await readFileDataUrl(file) : await shrinkImage(file, 1100, 0.62);
      if (th.mode === "live") {
        const up = await thSavePhoto(storeId, url);
        if (!up.ok) { th.toast(up.error, true); return; }
        setPhotoId(up.data);
      }
      setPhotoUrl(url);
      if (th.mode === "live") {
        setReading(true);
        const r = await thReadComplianceDoc(url);
        setReading(false);
        if (r.ok) {
          const t = r.data.docType;
          if (t) setDocType(t);
          if (r.data.issuedDate) {
            setIssuedDate(r.data.issuedDate);
            if (!r.data.expiryDate && t !== "영업신고증") {
              setExpiryDate(suggestComplianceExpiry(t || docType, r.data.issuedDate));
              setTouchedExpiry(false);
            }
          }
          if (r.data.expiryDate) { setExpiryDate(r.data.expiryDate); setTouchedExpiry(true); }
          setSource("ocr");
          th.toast("사진에서 서류 정보를 읽었습니다. 확인 후 저장해 주세요.");
        } else {
          th.toast(`자동 판독: ${r.error}`, true);
        }
      } else {
        th.toast("체험 모드에서는 증빙이 저장되지 않습니다(미리보기만).");
      }
    } catch (err) {
      th.toast((err as Error).message || "파일을 읽지 못했습니다.", true);
    } finally {
      setBusy(false);
      setReading(false);
    }
  }

  async function save() {
    if (docType === "보건증" && !staffId) return th.toast("보건증 대상 직원을 선택해 주세요. 직원이 없다면 직원·급여에서 먼저 등록해 주세요.", true);
    if (!expiryDate && docType !== "영업신고증") return th.toast("만료일을 입력해 주세요.", true);
    if (busy || reading) return;
    setBusy(true);
    try {
      const staff = docType === "보건증" ? allStaff.find((s) => s.id === staffId) : undefined;
      const rec: ComplianceRecord = {
        id: complianceRecordId(storeId, docType, docType === "보건증" ? staffId : null),
        kind: "compliance", storeId, docType,
        ...(docType === "보건증" ? { staffId, staffName: staff?.name ?? item?.staffName ?? undefined } : {}),
        ...(issuedDate ? { issuedDate } : {}),
        ...(expiryDate ? { expiryDate } : {}),
        ...(photoId ? { photoId } : {}),
        ...(memo.trim() ? { memo: memo.trim() } : {}),
        source,
      };
      const oldId = item?.record?.id;
      const ok = await th.save(rec);
      if (!ok) return;
      if (oldId && oldId !== rec.id) await th.remove(oldId);
      if (docType === "보건증" && staff) await th.save({ ...staff, healthCertExpiry: expiryDate || undefined });
      th.toast(docType === "보건증" ? "보건증을 저장했습니다. 직원 명부의 보건증 만료일도 함께 바뀝니다." : "서류를 저장했습니다.");
      onClose();
    } finally {
      setBusy(false);
    }
  }

  async function removeRecord() {
    const rec = item?.record;
    if (!rec) return;
    if (!confirm(`${COMPLIANCE_DOC_LABEL[rec.docType]} 기록을 삭제할까요?`)) return;
    setBusy(true);
    try {
      const ok = await th.remove(rec.id);
      if (!ok) return;
      if (rec.docType === "보건증" && rec.staffId) {
        const s = allStaff.find((x) => x.id === rec.staffId);
        if (s && s.healthCertExpiry && s.healthCertExpiry === rec.expiryDate) await th.save({ ...s, healthCertExpiry: undefined });
      }
      th.toast("삭제했습니다.");
      onClose();
    } finally {
      setBusy(false);
    }
  }

  const hint = docType === "보건증"
    ? `발급일 + 1년을 만료일로 제안합니다${issuedDate ? ` (${suggestComplianceExpiry(docType, issuedDate) || "날짜 확인"})` : ""}.`
    : docType === "위생교육"
      ? `수료일 + 1년을 만료일로 제안합니다${issuedDate ? ` (${suggestComplianceExpiry(docType, issuedDate) || "날짜 확인"})` : ""}.`
      : "영업신고증은 유효기간이 없어 만료일을 비워 두어도 됩니다.";

  return (
    <Modal title={item?.record ? "서류 수정" : "서류 등록"} onClose={onClose}>
      <div className="th-form">
        <Field label="매장"><StoreSelect value={storeId} onChange={(v) => setStoreId(v)} /></Field>
        <Field label="서류 종류">
          <select value={docType} onChange={(e) => setDocType(e.target.value as ComplianceDocType)}>
            {COMPLIANCE_DOC_TYPES.map((t) => <option key={t} value={t}>{COMPLIANCE_DOC_LABEL[t]}</option>)}
          </select>
        </Field>
        {docType === "보건증" && (
          <Field label="직원">
            {staffList.length ? (
              <select value={staffId} onChange={(e) => setStaffId(e.target.value)}>
                {staffList.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.role})</option>)}
              </select>
            ) : (
              <div className="th-small th-muted">이 매장에 재직 중인 직원이 없습니다. 직원·급여 메뉴에서 먼저 등록해 주세요.</div>
            )}
          </Field>
        )}
        <Field label={docType === "위생교육" ? "수료일(발급일)" : "발급일"}>
          <input
            className="th-input" type="date" value={issuedDate}
            onChange={(e) => { setIssuedDate(e.target.value); if (!touchedExpiry) setExpiryDate(suggestComplianceExpiry(docType, e.target.value)); }}
          />
        </Field>
        <Field label="만료일">
          <input className="th-input" type="date" value={expiryDate} onChange={(e) => { setExpiryDate(e.target.value); setTouchedExpiry(true); }} />
        </Field>
        <div className="th-small th-muted th-cmp-hint">{hint}</div>
        <div className="th-cmp-upload">
          <label className="th-field">증빙 사진·PDF
            <input type="file" accept="image/*,application/pdf" className="th-input" disabled={busy || reading} onChange={onFile} />
          </label>
          {reading && <div className="th-small th-muted">사진에서 서류 정보를 읽는 중…</div>}
          {photoUrl && (photoUrl.startsWith("data:application/pdf")
            ? <div className="th-small th-muted">PDF 첨부됨</div>
            : <img className="th-cmp-photo" src={photoUrl} alt="증빙 미리보기" />)}
          <div className="th-small th-muted">사진·PDF는 증빙으로 보관합니다. 사진은 발급일·만료일을 자동으로 읽어 보며, 읽은 값은 저장 전에 확인해 주세요.</div>
        </div>
        <Field label="메모" wide><input className="th-input" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 2026년 하반기 위생교육" /></Field>
      </div>
      <div className="th-actions" style={{ marginTop: 12, justifyContent: "space-between" }}>
        {item?.record ? <button type="button" className="th-btn sm danger" disabled={busy} onClick={removeRecord}>삭제</button> : <span />}
        <div className="th-actions">
          <button type="button" className="th-btn" onClick={onClose}>닫기</button>
          <button type="button" className="th-btn pri" disabled={busy || reading} onClick={save}>{busy ? "저장 중…" : "저장"}</button>
        </div>
      </div>
    </Modal>
  );
}
