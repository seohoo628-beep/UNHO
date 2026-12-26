"use client";

// 근로계약서 자동 작성 · 급여명세서 발행·교부 · 세무사 전달용 월말 CSV(2026-12-26).
// 권한: 직원(staff)·게스트는 이 화면 자체를 열지 못하고(아래 가드), 서버도 직원 명부(kind="staff")를
// 내려 주지 않는다(hiddenKindsFor) → 계약서·급여명세서 목록·타인 급여 열람·다운로드가 원천 차단된다.
// 저장: 새 테이블·마이그레이션 없이 기존 직원 명부(Staff JSON)의 선택 필드만 쓴다.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useTh } from "@th/lib/store";
import { Empty, Field, PageHead, Seg, StoreSelect, download, useDefaultStore } from "@th/components/ui";
import { WonInput } from "@th/components/WonInput";
import { SignaturePad } from "@th/components/SignaturePad";
import { storeName } from "@th/lib/stores";
import { EMPLOYMENT_TYPES, WORK_DAY_LABELS, type Attendance, type EmploymentType, type Staff, type StoreId } from "@th/lib/types";
import { payrollYearInfo } from "@th/lib/payroll";
import {
  TAX_EXPORT_HEADERS, buildContractDoc, buildPayslip, buildTaxExportRows, contractShareText, employmentTypeOf,
  hrDocAccess, monthRange, payslipShareText, scheduleOf, taxExportCsv, taxExportFilename,
  type ContractDoc, type PayslipDoc,
} from "@th/lib/hrDocs";

type Tab = "근로계약서" | "급여명세서" | "세무 엑셀";
const TABS: Tab[] = ["근로계약서", "급여명세서", "세무 엑셀"];
const won = (n: number) => Math.round(n).toLocaleString("ko-KR");
const when = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
};
const warnCls = (w: string) => (/최저임금 미만|퇴근 기록|입력되지/.test(w) ? "th-banner bad" : "th-banner");

export default function StaffContractsPage() {
  const th = useTh();
  // 클라이언트 권한 가드 — 직원(staff) 계정에는 이 화면의 내용을 전혀 그리지 않는다.
  if (!th.can.staff) {
    return (
      <>
        <PageHead eyebrow="HR · CONTRACTS & PAYSLIPS" title="근로계약서·급여명세서" lead={hrDocAccess(th.role).message} />
        <div className="th-card"><Empty>매니저·대표 권한 전용 메뉴입니다</Empty></div>
      </>
    );
  }
  return <ContractsClient />;
}

function ContractsClient() {
  const th = useTh();
  const [tab, setTab] = useState<Tab>("근로계약서");
  const [month, setMonth] = useState(th.today.slice(0, 7) || "2026-12");
  const [pickedId, setPickedId] = useState("");
  const staffList = th.of<Staff>("staff"); // 현재 매장 범위의 직원만
  // 처음 열었을 때 재직 직원 한 명을 골라 둔다. 저장(th.save) 후 기록 순서가 바뀌어도 선택이 튀지 않게 id를 고정한다.
  useEffect(() => {
    if (!pickedId && staffList.length) setPickedId((staffList.find((s) => s.active) ?? staffList[0]).id);
  }, [pickedId, staffList]);
  const picked = staffList.find((s) => s.id === pickedId) ?? staffList.find((s) => s.active) ?? staffList[0];

  return (
    <>
      <PageHead eyebrow="HR · CONTRACTS & PAYSLIPS" title="근로계약서·급여명세서" lead="직원 정보로 근로계약서와 급여명세서를 자동으로 만들고, 교부 완료를 기록합니다.">
        <Link href="/tablehub/staff" className="th-btn sm ghost">직원·급여</Link>
      </PageHead>
      <div className="th-banner th-noprint">새 근로계약서·급여명세서는 <b>매니저 이상</b>만 열고 내보낼 수 있습니다. 직원 계정에는 직원 명부 자체가 전달되지 않습니다.</div>
      <div className="th-card">
        <div className="th-cardhead th-noprint">
          <Seg value={tab} options={TABS} onChange={setTab} />
          {tab === "급여명세서" && (
            <label className="th-inline-field"><span>귀속월</span><input className="th-input" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
          )}
        </div>
        {tab !== "세무 엑셀" && (staffList.length === 0 ? (
          <Empty>함께하는 직원을 먼저 등록해 주세요. <Link href="/tablehub/staff" style={{ textDecoration: "underline" }}>직원 등록으로 이동</Link></Empty>
        ) : (
          <div className="th-staffchips th-noprint" role="tablist" aria-label="직원 선택">
            {staffList.map((s) => (
              <button key={s.id} type="button" role="tab" aria-selected={picked?.id === s.id} className={`th-staffchip${picked?.id === s.id ? " on" : ""}`} onClick={() => setPickedId(s.id)}>
                {s.name}{!s.active ? " (퇴사)" : ""}
                {tab === "급여명세서" && s.payslips?.[month]?.issuedAt ? <i>교부</i> : null}
              </button>
            ))}
          </div>
        ))}
        {tab === "근로계약서" && picked && <ContractView key={picked.id} staff={picked} />}
        {tab === "급여명세서" && picked && <PayslipView key={`${picked.id}|${month}`} staff={picked} month={month} />}
        {tab === "세무 엑셀" && <TaxExportView month={month} setMonth={setMonth} />}
      </div>
    </>
  );
}

function ContractView({ staff }: { staff: Staff }) {
  const th = useTh();
  const sched = scheduleOf(staff);
  const [f, setF] = useState(() => ({
    employmentType: employmentTypeOf(staff),
    wageType: staff.wageType,
    wage: staff.wage,
    workDays: sched.workDays,
    workStart: sched.workStart,
    workEnd: sched.workEnd,
    breakMin: sched.breakMin,
    hireDate: staff.hireDate ?? "",
    contractEnd: staff.contractEnd ?? "",
    payDay: staff.payDay ?? 10,
    mealAllowance: staff.mealAllowance ?? 0,
    bankAccount: staff.bankAccount ?? "",
    memo: staff.memo ?? "",
  }));
  const [signature, setSignature] = useState<string | null>(staff.contractSignature ?? null);
  const [signOpen, setSignOpen] = useState(false);

  const settings = th.settings(staff.storeId);
  const draft: Staff = {
    ...staff,
    employmentType: f.employmentType,
    wageType: f.wageType,
    wage: f.wage,
    workDays: f.workDays,
    workStart: f.workStart,
    workEnd: f.workEnd,
    breakMin: f.breakMin,
    hireDate: f.hireDate || undefined,
    contractEnd: f.contractEnd || undefined,
    payDay: f.payDay || 10,
    mealAllowance: f.mealAllowance || 0,
    bankAccount: f.bankAccount.trim() || undefined,
    memo: f.memo.trim() || undefined,
    contractSignature: signature ?? undefined,
  };
  const doc = buildContractDoc({ staff: draft, settings, storeName: storeName(staff.storeId), today: th.today });
  const wh = doc.weeklyHoliday;
  const copyText = (text: string, okMsg: string) => navigator.clipboard.writeText(text).then(() => th.toast(okMsg), () => th.toast("복사하지 못했습니다.", true));

  async function persist(patch: Partial<Staff> = {}): Promise<boolean> {
    const now = new Date().toISOString();
    const next: Staff = { ...draft, contractSignedAt: signature ? (staff.contractSignedAt ?? now) : undefined, ...patch };
    return th.save(next);
  }
  async function save() { if (await persist()) th.toast("근로조건을 저장했습니다."); }
  async function markIssued() {
    const now = new Date().toISOString();
    const patch: Partial<Staff> = { contractIssuedAt: now, contractIssuedBy: th.userName };
    if (signature && !staff.contractSignedAt) patch.contractSignedAt = now;
    if (await persist(patch)) th.toast("근로계약서를 교부 완료로 기록했습니다.");
  }
  function toggleDay(d: string) {
    setF((x) => ({ ...x, workDays: x.workDays.includes(d) ? x.workDays.filter((v) => v !== d) : WORK_DAY_LABELS.filter((v) => x.workDays.includes(v) || v === d) }));
  }

  return (
    <div className="th-docwrap">
      <div className="th-card th-noprint" style={{ marginTop: 12 }}>
        <div className="th-cardhead">
          <h2>{staff.name} 근로조건</h2>
          <span className="th-small th-muted">{staff.role} · {storeName(staff.storeId)}</span>
        </div>
        <div className="th-form">
          <Field label="고용형태">
            <select value={f.employmentType} onChange={(e) => setF({ ...f, employmentType: e.target.value as EmploymentType })}>
              {EMPLOYMENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          <Field label="급여 형태">
            <select value={f.wageType} onChange={(e) => setF({ ...f, wageType: e.target.value as Staff["wageType"] })}><option>시급</option><option>월급</option></select>
          </Field>
          <Field label={f.wageType === "시급" ? "시급(원)" : "월급(원)"}>
            <WonInput className="th-input" value={f.wage} onValueChange={(wage) => setF({ ...f, wage })} />
          </Field>
          <Field label="입사일">
            <input className="th-input" type="date" value={f.hireDate} onChange={(e) => setF({ ...f, hireDate: e.target.value })} />
          </Field>
          <Field label="계약 종료일 (비우면 기간의 정함 없음)">
            <input className="th-input" type="date" value={f.contractEnd} onChange={(e) => setF({ ...f, contractEnd: e.target.value })} />
          </Field>
          <Field label="매월 지급일">
            <input className="th-input" type="number" min={1} max={31} value={f.payDay} onChange={(e) => setF({ ...f, payDay: Number(e.target.value) || 10 })} />
          </Field>
          <Field label="근무 시작">
            <input className="th-input" type="time" value={f.workStart} onChange={(e) => setF({ ...f, workStart: e.target.value })} />
          </Field>
          <Field label="근무 종료">
            <input className="th-input" type="time" value={f.workEnd} onChange={(e) => setF({ ...f, workEnd: e.target.value })} />
          </Field>
          <Field label="휴게시간(분)">
            <input className="th-input" type="number" min={0} max={480} step={10} value={f.breakMin} onChange={(e) => setF({ ...f, breakMin: Math.max(0, Number(e.target.value) || 0) })} />
          </Field>
          <Field label="비과세 식대(월, 원)">
            <WonInput className="th-input" value={f.mealAllowance} onValueChange={(mealAllowance) => setF({ ...f, mealAllowance })} placeholder="0" />
          </Field>
          <Field label="급여 계좌">
            <input className="th-input" value={f.bankAccount} onChange={(e) => setF({ ...f, bankAccount: e.target.value })} placeholder="예: ○○은행 110-000-000000" />
          </Field>
          <Field label="메모 (세무 전달)">
            <input className="th-input" value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} />
          </Field>
          <div className="th-field" style={{ gridColumn: "1 / -1" }}>
            <span>근무 요일</span>
            <div className="th-daypick">
              {WORK_DAY_LABELS.map((d) => (
                <button key={d} type="button" className={f.workDays.includes(d) ? "on" : ""} aria-pressed={f.workDays.includes(d)} onClick={() => toggleDay(d)}>{d}</button>
              ))}
            </div>
          </div>
        </div>
        <div className="th-paycalc">
          <span>주 소정근로 <b>{doc.schedule.weeklyHours}시간</b> (하루 {doc.schedule.dailyHours}시간 · 휴게 {doc.schedule.breakMin}분)</span>
          <span>주휴수당 <b>{wh.eligible ? `주 ${won(wh.weekly)}원` : "대상 아님"}</b>{wh.eligible ? ` (월 환산 ${won(wh.monthly)}원)` : ""}{f.wageType === "월급" ? " · 월급제는 월급 포함 여부 약정 확인" : ""}</span>
          <span>시급 환산 <b>{won(doc.hourlyEquivalent)}원</b></span>
        </div>
        <div className={`th-minwage ${doc.minWage.below ? "bad" : "good"}`}>
          <b>{doc.minWage.below ? "최저임금 미만" : "최저임금 확인"}</b> — {doc.minWage.message}
          <i>{doc.minWage.source}</i>
        </div>
        {doc.warnings.filter((w) => !w.startsWith("최저임금")).map((w) => <div key={w} className="th-banner" style={{ marginTop: 8, marginBottom: 0 }}>{w}</div>)}
        <div className="th-actions" style={{ marginTop: 12 }}>
          <button className="th-btn pri" onClick={save}>저장</button>
          <button className="th-btn" onClick={() => setSignOpen((v) => !v)}>{doc.signature ? "서명 다시 하기" : "서명 받기"}</button>
          <button className="th-btn" onClick={() => window.print()}>인쇄/PDF 저장</button>
          <button className="th-btn" onClick={() => copyText(contractShareText(doc), "카톡 공유 문구를 복사했습니다.")}>카톡 문구 복사</button>
          <button className="th-btn gold" onClick={markIssued}>{doc.issuedAt ? "교부 완료 다시 기록" : "교부 완료"}</button>
        </div>
        <div className="th-issuebar">
          {doc.issuedAt ? <span className="th-tag good">교부 완료 {when(doc.issuedAt)}{doc.issuedBy ? ` · ${doc.issuedBy}` : ""}</span> : <span className="th-tag">교부 전</span>}
          {doc.signedAt ? <span className="th-tag good">근로자 서명 {when(doc.signedAt)}</span> : <span className="th-tag">서명 전</span>}
          <span className="th-small th-muted">「교부 완료」를 누르면 지금 근로조건 그대로 저장하고 교부 일시를 남깁니다.</span>
        </div>
        {signOpen && <SignaturePad value={signature ?? undefined} onChange={(v) => setSignature(v)} />}
      </div>
      <ContractPaper doc={doc} />
    </div>
  );
}

function ContractPaper({ doc }: { doc: ContractDoc }) {
  return (
    <article className="th-doc" aria-label="근로계약서 미리보기">
      <div className="th-doc-top"><span>표준 근로계약서</span><span className="th-doc-emp">{doc.employmentType}</span></div>
      <h2 className="th-doc-title">근로계약서</h2>
      <p className="th-doc-lead">{doc.employer.name || "사용자"}와(과) {doc.employee.name}은(는) 다음과 같이 근로계약을 체결하고 성실히 준수한다.</p>
      <table className="th-doc-kv"><tbody>
        <tr><th>사용자</th><td>{doc.employer.name || "________"} · 대표자 {doc.employer.ceo || "________"}<br />사업자등록번호 {doc.employer.bizNo || "________"} · {doc.employer.address || "주소 ________"}</td></tr>
        <tr><th>근로자</th><td>{doc.employee.name} ({doc.employee.role || "직책 미정"}){doc.employee.phone ? ` · ${doc.employee.phone}` : " · 연락처 ________"}<br />생년월일 ________ · 주소 ________</td></tr>
        <tr><th>고용형태</th><td>{doc.employmentType}</td></tr>
        <tr><th>계약기간</th><td>{doc.contractPeriod.start || "________"} ~ {doc.contractPeriod.openEnded ? "기간의 정함 없음" : doc.contractPeriod.end || "________"}</td></tr>
      </tbody></table>
      <h3>제1조 (근무 장소 및 업무)</h3>
      <p>① 취업의 장소: {doc.workplace || "________"}<br />② 종사해야 할 업무: {doc.job || "________"}</p>
      <h3>제2조 (소정근로시간 및 휴게시간)</h3>
      <p>① 근무일: {doc.schedule.workDays.join(", ")} (주 {doc.schedule.workDays.length}일)<br />
        ② 소정근로시간: {doc.schedule.workStart} ~ {doc.schedule.workEnd} (하루 {doc.schedule.dailyHours}시간, 주 {doc.schedule.weeklyHours}시간)<br />
        ③ 휴게시간: 1일 {doc.schedule.breakMin}분<br />
        ④ 연장·야간·휴일근로는 「근로기준법」에 따라 당사자 합의하에 한다.</p>
      <h3>제3조 (임금)</h3>
      {doc.wageType === "시급" ? (
        <p>① 임금 형태: 시급제 — 시간급 {won(doc.wage)}원<br />
          ② 계산 방법: 기본급 = 근로시간 × 시간급. 주 15시간 이상 근무한 주에는 주휴수당 = (주 근무시간 ÷ 40) × 8시간 × 시간급을 별도 지급한다.{doc.weeklyHoliday.eligible ? ` (주 ${won(doc.weeklyHoliday.weekly)}원, 월 환산 ${won(doc.weeklyHoliday.monthly)}원)` : " (주 15시간 미만으로 주휴수당 대상 아님)"}<br /></p>
      ) : (
        <p>① 임금 형태: 월급제 — 월급 {won(doc.wage)}원 (시급 환산 {won(doc.hourlyEquivalent)}원 · 월 유급 {doc.monthlyPaidHours}시간 기준)<br />
          ② 계산 방법: 월급제로 하며 주휴수당 포함 여부는 급여 약정에 따른다.<br /></p>
      )}
      <p>③ 지급일: 매월 {doc.payDay}일<br />
        ④ 지급 방법: {doc.paymentMethod}<br />
        {doc.mealAllowance > 0 ? <>⑤ 비과세 식대: 월 {won(doc.mealAllowance)}원 (소득·4대보험 비과세)<br /></> : null}
        ※ {doc.minWage.year}년 최저임금 시간급 {won(doc.minWage.minWage)}원 이상{doc.minWage.below ? " 미달 — 지급 전에 시급·급여를 조정해야 한다." : " 확인."}</p>
      <h3>제4조 (휴일)</h3>
      <p>{doc.holidays}</p>
      <h3>제5조 (연차유급휴가)</h3>
      <p>{doc.annualLeave}</p>
      <h3>제6조 (사회보험·세금)</h3>
      <p>{doc.socialInsurance}</p>
      <h3>제7조 (기타)</h3>
      <p>① 이 계약에 정하지 않은 사항은 「근로기준법」 및 관련 법령에 따른다.<br />② 이 계약서는 2부를 작성하여 사용자와 근로자가 각 1부씩 보관한다.</p>
      <p className="th-doc-date">{doc.contractPeriod.start ? `작성일 ${doc.contractPeriod.start}` : "작성일 ________"}</p>
      <div className="th-doc-signrow">
        <div className="th-doc-signbox"><span>사용자(사업주)</span><b>{doc.employer.name || "________"}</b><i>대표자 {doc.employer.ceo || "________"} (서명 또는 인)</i></div>
        <div className="th-doc-signbox"><span>근로자</span><b>{doc.employee.name}</b>{doc.signature ? <img src={doc.signature} alt="근로자 서명" className="th-doc-signimg" /> : <i>(서명 또는 인)</i>}</div>
      </div>
      <div className="th-doc-foot">
        <span>교부: {doc.issuedAt ? `${when(doc.issuedAt)}${doc.issuedBy ? ` · ${doc.issuedBy}` : ""}` : "미완료"}{doc.signedAt ? ` · 서명 ${when(doc.signedAt)}` : ""}</span>
        <span>고용노동부 표준근로계약서의 필수 기재사항(임금·소정근로시간·휴게시간·휴일·연차유급휴가·취업 장소·업무·계약기간)을 기준으로 작성했습니다.</span>
      </div>
    </article>
  );
}

function PayslipView({ staff, month }: { staff: Staff; month: string }) {
  const th = useTh();
  const attendance = th.all<Attendance>("attendance");
  const settings = th.settings(staff.storeId);
  const existing = staff.payslips?.[month];
  const [incomeTax, setIncomeTax] = useState(existing?.incomeTax ?? 0);
  const [localTax, setLocalTax] = useState(existing?.localTax ?? 0);
  const draft: Staff = { ...staff, payslips: { ...(staff.payslips ?? {}), [month]: { ...(existing ?? {}), incomeTax, localTax } } };
  const doc = buildPayslip({ staff: draft, month, attendance, settings, storeName: storeName(staff.storeId) });
  const isFour = doc.taxType === "four_ins";
  const copyText = (text: string, okMsg: string) => navigator.clipboard.writeText(text).then(() => th.toast(okMsg), () => th.toast("복사하지 못했습니다.", true));

  async function persistIssue(issue: { issuedAt?: string; issuedBy?: string }): Promise<boolean> {
    const next: Staff = { ...staff, payslips: { ...(staff.payslips ?? {}), [month]: { ...(staff.payslips?.[month] ?? {}), incomeTax, localTax, ...issue } } };
    return th.save(next);
  }
  async function saveTax() { if (await persistIssue({})) th.toast("세액을 반영해 저장했습니다."); }
  async function markIssued() {
    const now = new Date().toISOString();
    const ok = await persistIssue({ issuedAt: existing?.issuedAt ?? now, issuedBy: th.userName });
    if (ok) th.toast("급여명세서를 교부 완료로 기록했습니다.");
  }

  return (
    <div className="th-docwrap">
      <div className="th-card th-noprint" style={{ marginTop: 12 }}>
        <div className="th-cardhead">
          <h2>{staff.name} · {monthRange(month).label} 급여명세서</h2>
          <span className="th-small th-muted">{doc.taxTypeName}</span>
        </div>
        {doc.warnings.map((w) => <div key={w} className={warnCls(w)} style={{ marginBottom: 8 }}>{w}</div>)}
        {isFour && (
          <>
            <div className="th-form">
              <Field label="근로소득세 (간이세액표, 원)">
                <WonInput className="th-input" value={incomeTax} onValueChange={setIncomeTax} placeholder="0" />
              </Field>
              <Field label="지방소득세 (원)">
                <WonInput className="th-input" value={localTax} onValueChange={setLocalTax} placeholder="0" />
              </Field>
            </div>
            <p className="th-small th-muted" style={{ marginTop: 6 }}>4대보험 직원의 근로소득세·지방소득세는 근로소득 간이세액표에서 확인해 입력하세요. 입력하면 공제합계·실수령액에 바로 반영됩니다.</p>
          </>
        )}
        <div className="th-actions" style={{ marginTop: 12 }}>
          {isFour && <button className="th-btn" onClick={saveTax}>세액 반영 저장</button>}
          <button className="th-btn" onClick={() => window.print()}>인쇄/PDF 저장</button>
          <button className="th-btn" onClick={() => copyText(payslipShareText(doc), "카톡 공유 문구를 복사했습니다.")}>카톡 문구 복사</button>
          <button className="th-btn gold" onClick={markIssued}>{doc.issuedAt ? "교부 완료 다시 기록" : "교부 완료"}</button>
        </div>
        <div className="th-issuebar">
          {doc.issuedAt ? <span className="th-tag good">교부 완료 {when(doc.issuedAt)}{doc.issuedBy ? ` · ${doc.issuedBy}` : ""}</span> : <span className="th-tag">교부 전</span>}
          <span className="th-small th-muted">세전 {won(doc.taxableGross)} · 비과세 {won(doc.nonTaxable)} · 공제 {won(doc.deductionTotal)} · 실수령 {won(doc.netPay)}</span>
        </div>
      </div>
      <PayslipPaper doc={doc} />
    </div>
  );
}

function PayslipPaper({ doc }: { doc: PayslipDoc }) {
  return (
    <article className="th-doc" aria-label="급여명세서 미리보기">
      <div className="th-doc-top"><span>임금명세서 · 근로기준법 제48조</span><span className="th-doc-emp">{doc.monthLabel}</span></div>
      <h2 className="th-doc-title">급여명세서</h2>
      <table className="th-doc-kv"><tbody>
        <tr><th>사용자</th><td>{doc.employer.name || "________"}{doc.employer.ceo ? ` · 대표자 ${doc.employer.ceo}` : ""}{doc.employer.bizNo ? ` · ${doc.employer.bizNo}` : ""}</td></tr>
        <tr><th>근로자</th><td>{doc.employee.name} ({doc.employee.role || "—"}) · {doc.employee.employmentType}{doc.employee.hireDate ? ` · 입사 ${doc.employee.hireDate}` : ""}</td></tr>
        <tr><th>귀속 기간</th><td>{doc.period.from} ~ {doc.period.to}</td></tr>
        <tr><th>지급일</th><td>{doc.paymentDate}</td></tr>
        <tr><th>근무</th><td>{doc.work.days}일 · {doc.work.hours}시간 · {doc.work.wageType} {won(doc.work.wage)}원 · 세금·보험 {doc.taxTypeName}</td></tr>
      </tbody></table>
      <table className="th-doc-money">
        <thead><tr><th>지급 항목</th><th>계산 방법</th><th className="num">금액(원)</th></tr></thead>
        <tbody>
          {doc.earnings.map((l) => (
            <tr key={l.label}><td>{l.label}</td><td className="m">{l.note ?? ""}</td><td className="num">{won(l.amount)}</td></tr>
          ))}
          <tr className="tot"><td colSpan={2}>지급총액</td><td className="num">{won(doc.earningsTotal)}</td></tr>
        </tbody>
      </table>
      {doc.deductions.length > 0 && (
        <table className="th-doc-money">
          <thead><tr><th>공제 항목</th><th>계산 방법</th><th className="num">금액(원)</th></tr></thead>
          <tbody>
            {doc.deductions.map((l) => (
              <tr key={l.label}><td>{l.label}</td><td className="m">{l.note ?? ""}</td><td className="num">{l.amount ? `−${won(l.amount)}` : "0"}</td></tr>
            ))}
            <tr className="tot"><td colSpan={2}>공제합계</td><td className="num">−{won(doc.deductionTotal)}</td></tr>
          </tbody>
        </table>
      )}
      <div className="th-doc-net"><span>실수령액</span><b>{won(doc.netPay)}원</b></div>
      <div className="th-doc-foot">
        <span>적용 요율: {doc.rateNote}</span>
        <span>교부: {doc.issuedAt ? `${when(doc.issuedAt)}${doc.issuedBy ? ` · ${doc.issuedBy}` : ""}` : "미완료"}</span>
        <span>4대보험·원천징수는 위 요율 기준 참고 계산이며, 근로소득세·지방소득세는 근로소득 간이세액표에 따라 별도 확인·원천징수합니다.</span>
      </div>
    </article>
  );
}

function TaxExportView({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const th = useTh();
  const def = useDefaultStore();
  const [storeId, setStoreId] = useState<StoreId>(def);
  const staffList = th.all<Staff>("staff").filter((s) => s.storeId === storeId);
  const attendance = th.all<Attendance>("attendance");
  const rows = buildTaxExportRows({ staffList, month, attendance, settingsOf: (id) => th.settings(id as StoreId) });
  const sum = rows.reduce((a, r) => ({ gross: a.gross + r.grossPay, nonTax: a.nonTax + r.nonTaxable, deduct: a.deduct + r.deductionTotal, net: a.net + r.netPay, employer: a.employer + r.employerBurden }), { gross: 0, nonTax: 0, deduct: 0, net: 0, employer: 0 });
  const info = payrollYearInfo(month);

  function dl() {
    if (!rows.length) return th.toast("내보낼 재직 직원이 없습니다.", true);
    download(taxExportFilename(storeName(storeId), month), taxExportCsv(rows));
    th.toast(`${rows.length}명 세무 전달용 CSV를 내려받았습니다(UTF-8 BOM).`);
  }

  return (
    <div style={{ marginTop: 12 }}>
      <div className="th-taxctl">
        <label className="th-inline-field"><span>매장</span><StoreSelect value={storeId} onChange={setStoreId} /></label>
        <label className="th-inline-field"><span>귀속월</span><input className="th-input" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
        <button className="th-btn pri" onClick={dl}>세무사 전달용 엑셀(CSV) 다운로드</button>
      </div>
      <p className="th-small th-muted" style={{ marginTop: 8 }}>UTF-8 BOM CSV — 엑셀에서 바로 열립니다. 열: {TAX_EXPORT_HEADERS.join(" · ")}</p>
      <div className="th-paysum" style={{ marginTop: 10 }}>
        <div><span>대상</span><b>{rows.length}명</b></div>
        <div><span>지급총액</span><b>{won(sum.gross)}</b></div>
        <div><span>공제합계</span><b>−{won(sum.deduct)}</b></div>
        <div><span>실수령액</span><b>{won(sum.net)}</b></div>
      </div>
      <div className="th-small th-muted" style={{ marginTop: 6 }}>비과세 식대 {won(sum.nonTax)}원 · 사업주 부담금 합계 <b>{won(sum.employer)}</b>원 · {info.note}</div>
      {rows.length === 0 ? <Empty>이 매장에 내보낼 재직 직원이 없습니다.</Empty> : (
        <>
          <div className="th-tablewrap th-desk" style={{ marginTop: 10 }}>
            <table>
              <thead><tr>{TAX_EXPORT_HEADERS.map((h) => <th key={h} className={h === "세금·보험" || h === "이름" || h === "고용형태" || h === "계좌" || h === "메모" ? "" : "num"}>{h}</th>)}</tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.name}>
                  <td className="th-strong">{r.name}</td><td>{r.employmentType}</td><td>{r.taxTypeName}</td>
                  <td className="num">{won(r.grossPay)}</td><td className="num">{won(r.nonTaxable)}</td>
                  <td className="num">{won(r.pension)}</td><td className="num">{won(r.health)}</td><td className="num">{won(r.longTermCare)}</td><td className="num">{won(r.employment)}</td>
                  <td className="num">{won(r.incomeTax)}</td><td className="num">{won(r.localTax)}</td>
                  <td className="num th-strong">{won(r.deductionTotal)}</td><td className="num th-strong">{won(r.netPay)}</td>
                  <td className="num">{won(r.employerBurden)}</td><td>{r.account}</td><td>{r.memo}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="th-mcards" style={{ marginTop: 8 }}>
            {rows.map((r) => (
              <div className="th-mcard" key={r.name}>
                <div className="grow">
                  <div className="l1"><b>{r.name}</b><span className="th-tag">{r.employmentType}</span><span className="th-tag">{r.taxTypeName}</span></div>
                  <div className="l2">지급 {won(r.grossPay)} · 공제 −{won(r.deductionTotal)} · 사업주부담 {won(r.employerBurden)}</div>
                  <div className="l2">국민 {won(r.pension)} · 건강 {won(r.health)} · 장기요양 {won(r.longTermCare)} · 고용 {won(r.employment)} · 소득세 {won(r.incomeTax)} · 지방세 {won(r.localTax)}</div>
                  {r.account ? <div className="l2">계좌 {r.account}</div> : null}
                </div>
                <div className="side"><span className="th-small th-muted">실수령</span><b>{won(r.netPay)}</b></div>
              </div>
            ))}
          </div>
        </>
      )}
      <p className="th-small th-muted" style={{ marginTop: 10 }}>4대보험 직원의 근로소득세·지방소득세는 근로소득 간이세액표로 확인해 급여명세서에 입력한 값만 반영됩니다. 실제 신고 금액은 세무사 확인 후 확정하세요.</p>
    </div>
  );
}
