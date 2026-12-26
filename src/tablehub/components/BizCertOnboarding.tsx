"use client";

// 사업자등록증 사진·PDF 1장으로 매장(또는 프랜차이즈 본사) 정보를 읽어 등록하는 시트.
// AI 키가 없거나 인식이 실패하면 빈 칸을 예시로 채우지 않고 직접 입력 폴백을 안내한다.
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useTh } from "@th/lib/store";
import { Field, Modal, readFileDataUrl, shrinkImage } from "@th/components/ui";
import {
  ACCOUNT_TYPE_GUIDE, BIZ_CERT_LABELS, DEMO_BIZ_CERT, EMPTY_BIZ_CERT, bizCertProblems, bizVerifyBadge, expensePresetOf, fieldsFromSettings,
  formatBizNo, normalizeAccountType, settingsPatchFromFields, verifyBizStatus,
  type AccountType, type BizCertFieldKey, type BizCertFields, type BizCertRead, type BizStatusResult,
} from "@th/lib/bizcert";
import { registerStoreDef, storeDefFromSettings } from "@th/lib/stores";
import type { StoreId, StoreSettings } from "@th/lib/types";
import { thReadBizCert } from "@th/server/actions";

export interface BizCertOnboardingProps {
  mode: "create" | "profile";
  accountType?: AccountType;
  storeId?: StoreId; // profile 모드에서 확인할 매장
  onClose: () => void;
  onDone?: (result: { storeId: StoreId; created: boolean }) => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function ScanIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" /><path d="M7 12h10" /></svg>;
}

export function BizCertOnboarding({ mode, accountType, storeId, onClose, onDone }: BizCertOnboardingProps) {
  const th = useTh();
  const type = normalizeAccountType(accountType);
  const guide = ACCOUNT_TYPE_GUIDE[type];
  const initialStore = mode === "profile" && storeId ? th.settings(storeId) : null;
  const initialFields: BizCertFields = initialStore
    ? { ...fieldsFromSettings(initialStore), name: initialStore.storeName || initialStore.placeName || "" }
    : { ...EMPTY_BIZ_CERT };
  const [f, setF] = useState<BizCertFields>(() => initialFields);
  const [brandName, setBrandName] = useState(initialStore?.brandName ?? "");
  const [email, setEmail] = useState("");
  const [img, setImg] = useState("");
  const [pdfName, setPdfName] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(th.mode === "live" ? "" : "체험용 예시 값입니다. 실제 인식은 로그인 후 동작합니다.");
  const [unsure, setUnsure] = useState<BizCertFieldKey[]>([]);
  const [bizStatus, setBizStatus] = useState<BizStatusResult | null>(null);
  const startPreset = useMemo(() => expensePresetOf(initialStore?.bizType, initialStore?.bizItem), [initialStore?.bizType, initialStore?.bizItem]);
  const [presetKey, setPresetKey] = useState(startPreset.key);
  const [presetLabel, setPresetLabel] = useState(initialStore?.categoryPresetLabel || startPreset.label);
  const [categories, setCategories] = useState<string[]>(initialStore?.expenseCategories?.length ? [...initialStore.expenseCategories] : [...startPreset.categories]);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let alive = true;
    verifyBizStatus(f.bizNo).then((r) => { if (alive) setBizStatus(r); }).catch(() => undefined);
    return () => { alive = false; };
  }, [f.bizNo]);

  function applyPreset(bizType: string, bizItem: string) {
    const p = expensePresetOf(bizType, bizItem);
    setPresetKey(p.key);
    setPresetLabel(p.label);
    setCategories([...p.categories]);
  }

  function update(p: Partial<BizCertFields>) {
    const next = { ...f, ...p };
    setF(next);
    if ("bizType" in p || "bizItem" in p) applyPreset(next.bizType, next.bizItem);
    setError("");
  }

  function applyRead(raw: BizCertRead) {
    const next = { name: raw.name, bizNo: raw.bizNo, ceo: raw.ceo, address: raw.address, bizType: raw.bizType, bizItem: raw.bizItem, openDate: raw.openDate };
    setF(next);
    setEmail(raw.email);
    setUnsure(raw.unsure);
    applyPreset(next.bizType, next.bizItem);
    if (guide.needsBrandName && !brandName.trim()) setBrandName(raw.name.replace(/\(주\)|주식회사|㈜/g, "").trim().slice(0, 40));
  }

  function fillDemo() {
    const d = DEMO_BIZ_CERT;
    applyRead({ ...d, email: "", unsure: [] });
    if (guide.needsBrandName) setBrandName("대운목장");
    setNotice("체험 화면용 예시 값입니다. 실제로 읽은 값이 아닙니다.");
    setError("");
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(""); setUnsure([]);
    try {
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      if (isPdf && file.size > 3 * 1024 * 1024) throw new Error("PDF는 3MB 이하로 올려 주세요.");
      const url = isPdf ? await readFileDataUrl(file) : await shrinkImage(file);
      if (isPdf) { setImg(""); setPdfName(file.name); } else { setImg(url); setPdfName(""); }
      setBusy(true);
      if (th.mode !== "live") {
        await sleep(450);
        const d = DEMO_BIZ_CERT;
        applyRead({ ...d, email: "", unsure: [] });
        if (guide.needsBrandName) setBrandName("대운목장");
        setNotice("체험 화면에서는 예시 값으로 채웁니다. 실제 인식은 로그인 후 동작합니다.");
        setBusy(false);
        return;
      }
      if (!th.ai) {
        setBusy(false);
        setNotice("AI 키가 없어 자동으로 읽지 못했습니다. 아래에서 직접 입력해 주세요.");
        return;
      }
      const r = await thReadBizCert(url);
      setBusy(false);
      if (!r.ok) {
        setNotice(r.error.includes("직접 입력") ? r.error : `자동으로 읽지 못했습니다: ${r.error} 아래에서 직접 입력해 주세요.`);
        return;
      }
      applyRead(r.data);
      setNotice("사업자등록증에서 읽은 값입니다. 흐린 칸은 확인 후 고쳐 주세요.");
    } catch (err) {
      setBusy(false);
      setError((err as Error).message);
    }
  }

  function toggleCategory(name: string) {
    setCategories((prev) => (prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]));
  }

  async function submit() {
    if (saving) return;
    const clean: BizCertFields = {
      name: f.name.trim(), bizNo: formatBizNo(f.bizNo), ceo: f.ceo.trim(), address: f.address.trim(),
      bizType: f.bizType.trim(), bizItem: f.bizItem.trim(), openDate: f.openDate.trim(),
    };
    const problems = bizCertProblems(clean);
    if (problems.length) { setError(problems.join(" ")); return; }
    const picked = [...new Set(categories.map((x) => x.trim()).filter(Boolean))];
    if (!picked.length) { setError("지출 카테고리를 하나 이상 골라 주세요."); return; }
    setSaving(true);
    setError("");

    if (mode === "profile" && storeId) {
      const cur = th.settings(storeId);
      const next: StoreSettings = {
        ...cur,
        ...settingsPatchFromFields(clean),
        storeName: cur.customStore ? clean.name : cur.storeName,
        categoryPreset: presetKey,
        categoryPresetLabel: presetLabel,
        expenseCategories: picked,
        onboardedAt: new Date().toISOString(),
      };
      const ok = await th.save(next);
      setSaving(false);
      if (!ok) return;
      if (next.customStore) registerStoreDef(storeDefFromSettings(next));
      th.toast(`${clean.name} 매장 정보를 저장했습니다.`);
      onClose();
      onDone?.({ storeId, created: false });
      return;
    }

    const r = await th.createStore({
      ...clean,
      email,
      expenseCategories: picked,
      categoryPreset: presetKey,
      categoryPresetLabel: presetLabel,
      accountType: type,
      brandName: guide.needsBrandName ? (brandName.trim() || clean.name) : undefined,
    });
    setSaving(false);
    if (!r.ok) { setError(r.error); return; }
    th.toast(type === "franchise_hq" ? `${brandName.trim() || clean.name} 본사를 등록했습니다.` : `${clean.name} 매장을 등록했습니다.`);
    onClose();
    onDone?.({ storeId: r.storeId, created: true });
  }

  const un = (key: BizCertFieldKey) => (unsure.includes(key) ? " th-unsure" : "");
  const verifyBadge = bizVerifyBadge(bizStatus);
  const submitLabel = saving ? "등록 중…" : mode === "profile" ? "매장 정보 저장" : type === "franchise_hq" ? "본사 등록 완료" : "3초 매장 등록 완료";

  return (
    <Modal title={mode === "profile" ? "사업자등록증으로 매장 확인" : guide.sheetTitle} onClose={onClose}>
      <div className="th-bc">
        <p className="th-bc-lead">
          {mode === "profile"
            ? "사업자등록증에서 상호·사업자등록번호·주소를 읽어 이 매장의 정보를 채웁니다. 읽은 값은 저장 전에 직접 고칠 수 있습니다."
            : guide.description}
        </p>
        {th.mode !== "live" && (
          <div className="th-bc-demo">
            <span>{notice}</span>
            <button type="button" className="th-btn sm" onClick={fillDemo}>예시 값 채우기</button>
          </div>
        )}
        {th.mode === "live" && !th.ai && (
          <p className="th-banner th-bc-note">AI 키가 설정되지 않아 자동 인식을 쓸 수 없습니다. 사업자등록증을 보면서 아래에 직접 입력해 주세요.</p>
        )}

        <div className={`th-bc-drop${busy ? " busy" : ""}`}>
          {busy && <span className="th-bc-scanline" aria-hidden="true" />}
          <div className="th-bc-prev">
            {img ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={img} alt="사업자등록증 미리보기" />
            ) : pdfName ? <span className="pdf">PDF</span> : <span className="ico"><ScanIcon /></span>}
          </div>
          <div className="grow">
            <b>{busy ? "사업자등록증을 읽고 있습니다…" : pdfName || (img ? "사업자등록증을 올렸습니다" : guide.uploadTitle)}</b>
            <span>{busy ? "상호·사업자등록번호·주소·업태·개업일을 찾는 중" : pdfName ? pdfName : "사진 한 장 또는 PDF. 읽은 값을 확인한 뒤 저장합니다."}</span>
          </div>
          <div className="acts">
            <button type="button" className="th-btn sm pri" disabled={busy} onClick={() => fileRef.current?.click()}>{img || pdfName ? "다시 올리기" : "사진·PDF 올리기"}</button>
            <input ref={fileRef} type="file" accept="image/*,application/pdf" hidden aria-label={guide.uploadTitle} onChange={onFile} />
          </div>
        </div>

        {th.mode === "live" && notice && <p className="th-banner th-bc-note">{notice}</p>}
        {unsure.length > 0 && <p className="th-banner th-bc-note">흐리거나 추정한 칸: {unsure.map((k) => BIZ_CERT_LABELS[k]).join(", ")}. 노란 칸을 확인해 주세요.</p>}

        <div className="th-bc-form">
          {guide.needsBrandName && (
            <Field label="브랜드명 (비우면 상호명 사용)" wide>
              <input className="th-input" value={brandName} placeholder="예: 한옥식당" maxLength={60} onChange={(e) => setBrandName(e.target.value)} />
            </Field>
          )}
          <Field label="상호명" wide>
            <input className={`th-input${un("name")}`} value={f.name} placeholder="사업자등록증의 상호·법인명" maxLength={60} onChange={(e) => update({ name: e.target.value })} />
          </Field>
          <Field label="사업자등록번호">
            <input className={`th-input${un("bizNo")}`} value={f.bizNo} inputMode="numeric" placeholder="000-00-00000" maxLength={14} onChange={(e) => update({ bizNo: formatBizNo(e.target.value) })} />
          </Field>
          <Field label="대표자명">
            <input className={`th-input${un("ceo")}`} value={f.ceo} placeholder="대표자 성명" maxLength={40} onChange={(e) => update({ ceo: e.target.value })} />
          </Field>
          <Field label="사업장 주소" wide>
            <input className={`th-input${un("address")}`} value={f.address} placeholder="도로명 주소" maxLength={200} onChange={(e) => update({ address: e.target.value })} />
          </Field>
          <Field label="업태">
            <input className={`th-input${un("bizType")}`} value={f.bizType} placeholder="예: 음식점업" maxLength={80} onChange={(e) => update({ bizType: e.target.value })} />
          </Field>
          <Field label="종목">
            <input className={`th-input${un("bizItem")}`} value={f.bizItem} placeholder="예: 한식·육류" maxLength={80} onChange={(e) => update({ bizItem: e.target.value })} />
          </Field>
          <Field label="개업일">
            <input className={`th-input${un("openDate")}`} type="date" value={f.openDate} onChange={(e) => update({ openDate: e.target.value })} />
          </Field>
        </div>

        <div className="th-bc-preset">
          <div className="th-bc-presethead"><b>기본 지출 카테고리</b><span className="th-tag">{presetLabel}</span></div>
          <div className="th-bc-chips">
            {categories.map((c) => (
              <button type="button" key={c} className={`th-bc-chip${categories.includes(c) ? " on" : ""}`} aria-pressed="true" onClick={() => toggleCategory(c)}>{c}</button>
            ))}
            {expensePresetOf(f.bizType, f.bizItem).categories.filter((c) => !categories.includes(c)).map((c) => (
              <button type="button" key={c} className="th-bc-chip" aria-pressed="false" onClick={() => toggleCategory(c)}>{c}</button>
            ))}
          </div>
          <p>업태·종목에 맞춰 자동으로 골랐습니다. 저장하면 장부에서 지출을 적을 때 이 항목들이 먼저 나옵니다.</p>
        </div>

        <div className="th-bc-verify" role="status">
          <div className="hd"><b>국세청 사업자 상태 검증</b><span className={`th-tag ${bizStatus?.status === "invalid" ? "bad" : ""}`}>{verifyBadge}</span></div>
          <p>{bizStatus?.message ?? "사업자등록번호 10자리를 확인해 주세요."}</p>
        </div>

        {error && <p className="th-banner bad th-bc-error" role="alert">{error}</p>}
        <div className="th-bc-foot">
          <span>저장 전에 상호·사업자등록번호·주소를 한 번만 확인해 주세요.</span>
          <button type="button" className="th-btn pri th-bc-submit" disabled={saving || busy} onClick={submit}>{submitLabel}</button>
        </div>
      </div>
    </Modal>
  );
}
