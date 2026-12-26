"use client";

import { useState } from "react";
import Link from "next/link";
import { useTh, uid } from "@th/lib/store";
import { Empty, Field, Modal, PageHead, Seg, StoreSelect, download, useDefaultStore } from "@th/components/ui";
import { WonInput } from "@th/components/WonInput";
import { storeName } from "@th/lib/stores";
import { calcPay, calcTaxAndInsurance, docAlerts, resolveTaxType, taxTypeLabel, withholdingRateFor, TAX_TYPE_OPTIONS } from "@th/lib/payroll";
import { toCsv } from "@th/lib/importer";
import { signedWonText, wonText } from "@th/lib/kpiLabels";
import type { Attendance, Shift, Staff, TaxType } from "@th/lib/types";

type Tab = "직원 명부" | "급여 참고 계산";
type TaxMode = "4대보험 적용" | "적용 전";

const taxTagCls = (t: TaxType) => (t === "four_ins" ? "good" : t === "withholding_33" ? "warn" : "");

export default function StaffPage() {
  const th = useTh();
  const [tab, setTab] = useState<Tab>("직원 명부");
  const [month, setMonth] = useState(th.today.slice(0, 7));
  const [taxMode, setTaxMode] = useState<TaxMode>("4대보험 적용");
  const [edit, setEdit] = useState<Staff | null | "new">(null);
  if (!th.can.staff) return <><PageHead eyebrow="PEOPLE" title="직원·급여" lead="급여와 서류 정보가 있어 매니저 이상 권한에서만 열립니다." /><div className="th-card"><Empty>매니저·대표 권한 전용 메뉴입니다</Empty></div></>;
  const staff = th.of<Staff>("staff");
  const alerts = docAlerts(staff, th.today);
  const applyTax = taxMode === "4대보험 적용";
  // 급여 참고 계산의 기준 월(YYYY-MM)에 사업소득 원천징수율이 붙는다: 2026년 3.3%, 2027-01-01부터 2.2%.
  const wht = withholdingRateFor(month);
  const todayMonth = th.today.slice(0, 7);
  const shifts = th.all<Shift>("shift");
  const pays = staff.filter((s) => s.active).map((s) => {
    const st = th.settings(s.storeId);
    // 근무표가 있으면 주차별(월~일) 소정근로 15시간 이상 + 개근을 판정해 주휴수당을 계산한다(월급제·대표는 기존 기준 유지).
    const p = calcPay(s, th.all<Attendance>("attendance"), month, { minWage: st.minWage, fivePlus: st.fivePlus, shifts, today: th.today });
    const taxType = resolveTaxType(s);
    return { ...p, taxType, tax: calcTaxAndInsurance(taxType, p.total, month) };
  });
  const sum = pays.reduce((a, p) => ({ gross: a.gross + p.total, employee: a.employee + p.tax.employee, employer: a.employer + p.tax.employer, totalCost: a.totalCost + p.tax.totalCost }), { gross: 0, employee: 0, employer: 0, totalCost: 0 });

  function exportCsv() {
    download(`테이블허브_급여참고_${month}.csv`, toCsv([["이름", "매장", "세금·보험 유형", "급여 형태", "시급·월급", "근무일", "근무시간", "기본급", "주휴수당", "주휴 대상 주", "지각 횟수", "조퇴 횟수", "연장(근무표 초과) 시간", "연장 가산", "야간 가산", "세전 합계", "국민연금(근로자)", "건강보험(근로자)", "장기요양(근로자)", "고용보험(근로자)", `${withholdingRateFor(month).label} 원천징수`, "근로자 공제 합계", "국민연금(사업주)", "건강보험(사업주)", "장기요양(사업주)", "고용보험(사업주)", "산재보험(사업주)", "사업주 부담 합계", "예상 실수령(소득세 별도)", "실질 인건비 합계"],
      ...pays.map((p) => [p.name, storeName(staff.find((s) => s.id === p.staffId)!.storeId), taxTypeLabel(p.taxType, month), p.wageType, p.wage, p.days, p.hours, p.base, p.weeklyHoliday, p.weeks.filter((w) => w.eligible).length, p.lateCount, p.earlyCount, p.overtimeHours, p.overtime, p.night, p.total,
        p.tax.pension, p.tax.health, p.tax.longTermCare, p.tax.employment, p.taxType === "withholding_33" ? p.tax.employee : 0, p.tax.employee,
        p.tax.employerPension, p.tax.employerHealth, p.tax.employerLongTermCare, p.tax.employerEmployment, p.tax.industrialAccident, p.tax.employer, p.tax.net, p.tax.totalCost])]));
  }

  return (
    <>
      <PageHead eyebrow="PEOPLE ARE THE HEART OF YOUR BUSINESS" title="직원·급여" lead="근태 기록이 급여 참고 계산으로 이어집니다. 실제 지급과 신고는 대표가 확인 후 진행합니다.">
        <Link href="/tablehub/staff/contracts" className="th-btn sm">근로계약서·급여명세서</Link>
        <button className="th-btn pri" onClick={() => setEdit("new")}>직원 등록</button>
      </PageHead>
      {tab === "직원 명부" && <button className="th-fab" onClick={() => setEdit("new")} aria-label="직원 등록">+ 직원</button>}
      {alerts.length > 0 && <div className="th-banner bad">서류 만료 임박: {alerts.map((a) => `${a.name} ${a.doc} ${a.daysLeft < 0 ? `${-a.daysLeft}일 지남` : `${a.daysLeft}일 남음`}`).join(" · ")}</div>}
      <div className="th-card">
        <div className="th-cardhead"><Seg value={tab} options={["직원 명부", "급여 참고 계산"] as const} onChange={setTab} />
          {tab === "급여 참고 계산" && <div className="th-actions"><input className="th-input" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ width: 150 }} /><Link href="/tablehub/staff/contracts" className="th-btn sm">급여명세서 발행</Link><button className="th-btn sm" onClick={exportCsv}>CSV 내보내기</button></div>}
        </div>
        {tab === "직원 명부" && (staff.length === 0 ? <Empty>함께하는 직원을 등록해 주세요</Empty> : (
          <><div className="th-mcards">{staff.map((s) => { const below = s.wageType === "시급" && s.wage < th.settings(s.storeId).minWage; const tt = resolveTaxType(s); return (
            <div className="th-mcard" key={s.id}>
              <div className="grow">
                <div className="l1"><b>{s.name}</b><span className="th-muted th-small">{s.role}</span><span className={`th-tag ${taxTagCls(tt)}`}>{taxTypeLabel(tt, todayMonth)}</span>{s.active ? <span className="th-tag good">재직</span> : <span className="th-tag">퇴사</span>}{below && <span className="th-tag bad">최저임금 미만</span>}</div>
                <div className="l2">{storeName(s.storeId)} · {s.wageType} {s.wage.toLocaleString("ko-KR")}원{s.hireDate ? ` · 입사 ${s.hireDate}` : ""}</div>
                {(s.healthCertExpiry || s.contractEnd) && <div className="l2">{s.healthCertExpiry ? `보건증 ${s.healthCertExpiry}` : ""}{s.healthCertExpiry && s.contractEnd ? " · " : ""}{s.contractEnd ? `계약 종료 ${s.contractEnd}` : ""}</div>}
              </div>
              <div className="side"><button className="th-btn sm ghost" onClick={() => setEdit(s)}>수정</button></div>
            </div>); })}</div>
          <div className="th-tablewrap th-desk"><table>
            <thead><tr><th>이름·직책</th><th>매장</th><th>세금·보험</th><th>급여</th><th>입사일</th><th>보건증 만료</th><th>계약 종료</th><th>상태</th><th /></tr></thead>
            <tbody>{staff.map((s) => { const below = s.wageType === "시급" && s.wage < th.settings(s.storeId).minWage; const tt = resolveTaxType(s); return (
              <tr key={s.id}><td className="th-strong">{s.name} <span className="th-muted th-small">{s.role}</span></td><td>{storeName(s.storeId)}</td>
                <td><span className={`th-tag ${taxTagCls(tt)}`}>{taxTypeLabel(tt, todayMonth)}</span></td>
                <td>{s.wageType} {s.wage.toLocaleString("ko-KR")}원{below && <span className="th-tag bad" style={{ marginLeft: 6 }}>최저임금 미만</span>}</td>
                <td>{s.hireDate ?? ""}</td><td>{s.healthCertExpiry ?? ""}</td><td>{s.contractEnd ?? ""}</td>
                <td>{s.active ? <span className="th-tag good">재직</span> : <span className="th-tag">퇴사</span>}</td>
                <td className="num"><button className="th-btn sm ghost" onClick={() => setEdit(s)}>수정</button><button className="th-btn sm ghost danger" onClick={() => confirm(`${s.name} 직원을 삭제할까요?`) && th.remove(s.id)}>삭제</button></td></tr>); })}</tbody>
          </table></div></>
        ))}
        {tab === "급여 참고 계산" && (pays.length === 0 ? <Empty>재직 중인 직원이 없습니다</Empty> : (
          <>
            <div className="th-paybar">
              <Seg value={taxMode} options={["4대보험 적용", "적용 전"] as const} onChange={setTaxMode} />
              <span className="th-small th-muted">직원별 <b>4대보험 · 사업소득 원천징수 · 미적용</b>은 <b>직원 수정</b>에서 바꿉니다. 이 달 사업소득 원천징수율 <b>{wht.label}</b>({wht.note})</span>
            </div>
            {applyTax && (
              <div className="th-paysum">
                <div><span>세전 합계</span><b>{wonText(sum.gross)}</b></div>
                <div><span>근로자 공제</span><b>{signedWonText(-sum.employee)}</b></div>
                <div><span>사업주 부담</span><b>{wonText(sum.employer)}</b></div>
                <div><span>실질 인건비 합계</span><b>{wonText(sum.totalCost)}</b></div>
              </div>
            )}
            <div className="th-mcards">{pays.map((p) => {
              const isFour = p.taxType === "four_ins";
              const isFree = p.taxType === "withholding_33";
              return (
                <div className="th-mcard col th-paycard" key={p.staffId}>
                  <div className="row">
                    <div className="grow">
                      <div className="l1"><b>{p.name}</b><span className={`th-tag ${taxTagCls(p.taxType)}`}>{taxTypeLabel(p.taxType, month)}</span>{p.belowMinWage && <span className="th-tag bad">최저임금 미만</span>}{p.missingOut > 0 && <span className="th-tag warn">퇴근 미기록 {p.missingOut}건</span>}</div>
                      <div className="l2">{p.wageType} {wonText(p.wage)} · {p.days}일 · {p.hours}시간</div>
                      <div className="l2">기본 {wonText(p.base)} · 주휴 {wonText(p.weeklyHoliday)} · 연장·야간 {wonText(p.overtime + p.night)}</div>
                      {p.wageType === "시급" && <div className="l2">주휴 {p.weeks.filter((w) => w.eligible).length}주 개근{p.lateCount || p.earlyCount || p.overtimeHours ? ` · 지각 ${p.lateCount} · 조퇴 ${p.earlyCount} · 연장 ${p.overtimeHours}h` : ""}</div>}
                    </div>
                    <div className="side"><span className="th-small th-muted">세전 합계</span><b>{wonText(p.total)}</b></div>
                  </div>
                  {applyTax ? (
                    <div className="th-paybox">
                      <div className="th-taxgrid">
                        <div className="k"><span>{isFour ? "근로자 4대보험 공제" : isFree ? `${withholdingRateFor(month).label} 원천징수` : "근로자 공제"}</span><b>{signedWonText(-p.tax.employee)}</b></div>
                        <div className="k emph"><span>예상 실수령</span><b>{wonText(p.tax.net)}</b><i>{isFour ? "소득세 별도" : isFree ? "원천징수 후" : "공제 없음"}</i></div>
                        <div className="k"><span>사업주 부담(4대보험+산재)</span><b>{wonText(p.tax.employer)}</b></div>
                        <div className="k"><span>실질 인건비 합계</span><b>{wonText(p.tax.totalCost)}</b></div>
                      </div>
                      <div className="th-paydetail">
                        {isFour && <>국민 {wonText(p.tax.pension)} · 건강 {wonText(p.tax.health)} · 장기요양 {wonText(p.tax.longTermCare)} · 고용 {wonText(p.tax.employment)} · 사업주 산재 {wonText(p.tax.industrialAccident)}</>}
                        {isFree && <>소득세 {wonText(p.tax.withholdingIncomeTax)} · 지방소득세 {wonText(p.tax.withholdingLocalTax)} · 사업주 부담 없음</>}
                        {p.taxType === "none" && <>세금·보험을 적용하지 않습니다.</>}
                      </div>
                    </div>
                  ) : <div className="th-paydetail">4대보험 적용 전 — 세전 합계만 표시합니다.</div>}
                </div>
              );
            })}</div>
            <div className="th-tablewrap th-desk"><table>
              <thead><tr><th>이름</th><th>유형</th><th>급여 형태</th><th className="num">근무일</th><th className="num">근무시간</th><th className="num">기본급</th><th className="num">주휴수당</th><th className="num">연장·야간</th><th className="num">세전 합계</th>{applyTax && <><th className="num">근로자 공제</th><th className="num">예상 실수령</th><th className="num">사업주 부담</th><th className="num">실질 인건비</th></>}</tr></thead>
              <tbody>{pays.map((p) => (
                <tr key={p.staffId}><td className="th-strong">{p.name}{p.belowMinWage && <span className="th-tag bad" style={{ marginLeft: 6 }}>최저임금 미만</span>}{p.missingOut > 0 && <span className="th-tag warn" style={{ marginLeft: 6 }}>퇴근 미기록 {p.missingOut}건</span>}</td>
                  <td><span className={`th-tag ${taxTagCls(p.taxType)}`}>{taxTypeLabel(p.taxType, month)}</span></td>
                  <td>{p.wageType} {wonText(p.wage)}</td><td className="num">{p.days}</td><td className="num">{p.hours}</td><td className="num">{wonText(p.base)}</td><td className="num">{wonText(p.weeklyHoliday)}</td><td className="num">{wonText(p.overtime + p.night)}</td><td className="num th-strong">{wonText(p.total)}</td>
                  {applyTax && <><td className="num">{signedWonText(-p.tax.employee)}</td><td className="num th-strong">{wonText(p.tax.net)}</td><td className="num">{wonText(p.tax.employer)}</td><td className="num th-strong">{wonText(p.tax.totalCost)}</td></>}
                </tr>
              ))}</tbody>
            </table></div>
            <p className="th-small th-muted" style={{ marginTop: 10 }}>참고 계산입니다. 휴게시간은 근무표에 적힌 값, 없으면 4시간 이상 30분·8시간 이상 1시간을 뺐습니다. 주휴수당은 월~일 주차별로 소정근로(근무표가 없으면 실근무) 15시간 이상이고 <b>결근 없이 개근</b>한 주에 (주 소정근로시간 ÷ 40) × 8시간 × 시급(최대 8시간분)으로 계산했습니다(일요일이 그 달에 있는 주가 그 달 귀속, 월급제·대표는 월급 그대로). 연장·야간·휴일 가산(상시 5인 이상 매장만 적용)과 근로소득 소득세·지방소득세는 반영하지 않았습니다(소득세는 근로소득 간이세액표에 따른 부양가족 수·공제에 따라 달라져 <b>간이세액 별도 확인</b>).</p>
            <p className="th-small th-muted" style={{ marginTop: 6 }}>2026년 법정 요율 기준 참고 계산입니다. 사업소득 원천징수는 귀속 월에 따라 자동으로 바뀝니다(2026년 3.3% → 2027년 1월부터 2.2%). 이 달 적용: {wht.label} ({wht.note}). 실제 고지액은 보수월액·비과세(식대 20만 등)·부양가족 소득세·산재업종요율에 따라 달라지므로 지급 전 세무사/노무 확인이 필요합니다.</p>
            <details className="th-rates">
              <summary>2026년 적용 요율·근거 보기</summary>
              <div className="th-tablewrap"><table>
                <thead><tr><th>항목</th><th>2026년 요율</th><th>근로자</th><th>사업주</th><th>적용 기준·근거</th></tr></thead>
                <tbody>
                  <tr><td>국민연금</td><td>9.5%</td><td>4.75%</td><td>4.75%</td><td className="wrap">기준소득월액 2026.1~6월 40만~637만원 · 2026.7~12월 41만~659만원(1,000원 미만 절사) · 국민연금법 부칙(법률 제20903호) · 국민연금공단</td></tr>
                  <tr><td>건강보험</td><td>7.19%</td><td>3.595%</td><td>3.595%</td><td className="wrap">보수월액 기준, 월 보험료 상한 노사 합산 9,183,480원 · 하한 20,160원 · 보건복지부 2025.8.28. 결정 · 국민건강보험법 시행령 제44조</td></tr>
                  <tr><td>장기요양보험</td><td>0.9448%</td><td>50%</td><td>50%</td><td className="wrap">건강보험료 × 0.9448% ÷ 7.19% · 보건복지부 2025.11.4. 결정 · 노인장기요양보험법 시행령 제4조</td></tr>
                  <tr><td>고용보험</td><td>실업급여 1.8%<br />+ 고용안정·직능 0.25%</td><td>0.9%</td><td>1.15%</td><td className="wrap">고용안정·직업능력개발 0.25%는 상시 150명 미만 사업주만 · 고용산재보험료징수법 시행령 제12조</td></tr>
                  <tr><td>산재보험</td><td>0.86%</td><td>—</td><td>0.86%</td><td className="wrap">도소매·음식·숙박업 0.8% + 출퇴근재해 0.06% · 고용노동부고시 제2025-91호(2026년도 업종요율), 실제 요율은 사업장 업종·재해실적에 따라 다름</td></tr>
                  <tr><td>사업소득 원천징수</td><td>3.3% (2026년)<br />2.2% (2027.1.1~)</td><td>원천징수</td><td>0원</td><td className="wrap">소득세 + 지방소득세(소득세의 10%), 각각 10원 미만 절사 · 2026년 소득세 3% + 지방소득세 0.3% = 3.3% · 2027-01-01부터 소득세 2% + 지방소득세 0.2% = 2.2% · 소득세법 제129조 · 지방세법 제103조의13</td></tr>
                  <tr><td>절사·소득세</td><td>10원 미만 절사</td><td>—</td><td>—</td><td className="wrap">4대보험료는 10원 미만 절사(4대사회보험 정보연계센터 2026년 모의계산 기준, 국고금관리법 제47조). 근로소득 소득세·지방소득세는 근로소득 간이세액표에 따라 별도 확인</td></tr>
                </tbody>
              </table></div>
            </details>
          </>
        ))}
      </div>
      {edit && <StaffForm item={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function StaffForm({ item, onClose }: { item: Staff | null; onClose: () => void }) {
  const th = useTh();
  const def = useDefaultStore();
  const [f, setF] = useState({ storeId: item?.storeId ?? def, name: item?.name ?? "", role: item?.role ?? "홀", phone: item?.phone ?? "", wageType: item?.wageType ?? "시급", wage: item?.wage ?? 0, taxType: (item?.taxType ?? "four_ins") as TaxType, hireDate: item?.hireDate ?? "", healthCertExpiry: item?.healthCertExpiry ?? "", contractEnd: item?.contractEnd ?? "", active: item?.active ?? true });
  const s = (k: "name" | "role" | "phone" | "hireDate" | "healthCertExpiry" | "contractEnd") => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function submit() {
    if (!f.name.trim() || !f.wage) return th.toast("이름과 급여를 입력해 주세요.", true);
    const rec: Staff = { id: item?.id ?? uid("st"), kind: "staff", storeId: f.storeId, name: f.name.trim(), role: f.role, phone: f.phone || undefined, wageType: f.wageType as Staff["wageType"], wage: f.wage, taxType: f.taxType, hireDate: f.hireDate || undefined, healthCertExpiry: f.healthCertExpiry || undefined, contractEnd: f.contractEnd || undefined, active: f.active };
    if (await th.save(rec)) { th.toast("저장했습니다."); onClose(); }
  }
  return (
    <Modal title={item ? "직원 수정" : "직원 등록"} onClose={onClose}>
      <div className="th-form">
        <Field label="매장"><StoreSelect value={f.storeId} onChange={(storeId) => setF({ ...f, storeId })} /></Field>
        <Field label="이름(로그인 계정 이름과 같게)"><input className="th-input" value={f.name} onChange={s("name")} /></Field>
        <Field label="직책"><input className="th-input" value={f.role} onChange={s("role")} /></Field>
        <Field label="연락처"><input className="th-input" inputMode="tel" value={f.phone} onChange={s("phone")} /></Field>
        <Field label="급여 형태"><select value={f.wageType} onChange={(e) => setF({ ...f, wageType: e.target.value as Staff["wageType"] })}><option>시급</option><option>월급</option></select></Field>
        <Field label={f.wageType === "시급" ? "시급(원)" : "월급(원)"}><WonInput className="th-input" value={f.wage} onValueChange={(wage) => setF({ ...f, wage })} /></Field>
        <Field label="세금·보험 유형"><select value={f.taxType} onChange={(e) => setF({ ...f, taxType: e.target.value as TaxType })}>{TAX_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>
        <Field label="입사일"><input className="th-input" type="date" value={f.hireDate} onChange={s("hireDate")} /></Field>
        <Field label="보건증 만료일"><input className="th-input" type="date" value={f.healthCertExpiry} onChange={s("healthCertExpiry")} /></Field>
        <Field label="근로계약 종료일"><input className="th-input" type="date" value={f.contractEnd} onChange={s("contractEnd")} /></Field>
        <Field label="상태"><select value={f.active ? "1" : "0"} onChange={(e) => setF({ ...f, active: e.target.value === "1" })}><option value="1">재직</option><option value="0">퇴사</option></select></Field>
      </div>
      <p className="th-small th-muted" style={{ marginTop: 10 }}>이름이 로그인 계정 이름과 같아야 출퇴근 기록이 이 직원의 급여 계산에 연결됩니다.</p>
      <p className="th-small th-muted" style={{ marginTop: 4 }}><b>4대보험</b>: 근로자 공제와 사업주 부담(4대보험+산재)을 함께 계산합니다. <b>사업소득 원천징수</b>: 프리랜서 원천징수(2026년 소득세 3%+지방소득세 0.3%=3.3%, 2027년 1월부터 2%+0.2%=2.2%)만 반영하고 사업주 부담은 0원입니다. <b>미적용</b>: 공제·부담 없이 세전만 표시합니다(주 15시간 미만 등).</p>
      <div className="th-actions" style={{ marginTop: 10, justifyContent: "flex-end" }}><button className="th-btn pri" onClick={submit}>저장</button></div>
    </Modal>
  );
}
