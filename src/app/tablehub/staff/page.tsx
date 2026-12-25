"use client";

import { useState } from "react";
import { useTh, uid } from "@th/lib/store";
import { Empty, Field, Modal, PageHead, Seg, StoreSelect, download, useDefaultStore } from "@th/components/ui";
import { WonInput } from "@th/components/WonInput";
import { storeName } from "@th/lib/stores";
import { calcPay, docAlerts } from "@th/lib/payroll";
import { toCsv } from "@th/lib/importer";
import type { Attendance, Staff } from "@th/lib/types";

type Tab = "직원 명부" | "급여 참고 계산";

export default function StaffPage() {
  const th = useTh();
  const [tab, setTab] = useState<Tab>("직원 명부");
  const [month, setMonth] = useState(th.today.slice(0, 7));
  const [edit, setEdit] = useState<Staff | null | "new">(null);
  if (!th.can.staff) return <><PageHead eyebrow="PEOPLE" title="직원·급여" lead="급여와 서류 정보가 있어 매니저 이상 권한에서만 열립니다." /><div className="th-card"><Empty>매니저·대표 권한 전용 메뉴입니다</Empty></div></>;
  const staff = th.of<Staff>("staff");
  const alerts = docAlerts(staff, th.today);
  const pays = staff.filter((s) => s.active).map((s) => { const st = th.settings(s.storeId); return calcPay(s, th.all<Attendance>("attendance"), month, { minWage: st.minWage, fivePlus: st.fivePlus }); });

  function exportCsv() {
    download(`테이블허브_급여참고_${month}.csv`, toCsv([["이름", "매장", "급여 형태", "시급·월급", "근무일", "근무시간", "기본급", "주휴수당", "연장 가산", "야간 가산", "합계(참고)"],
      ...pays.map((p) => [p.name, storeName(staff.find((s) => s.id === p.staffId)!.storeId), p.wageType, p.wage, p.days, p.hours, p.base, p.weeklyHoliday, p.overtime, p.night, p.total])]));
  }

  return (
    <>
      <PageHead eyebrow="PEOPLE ARE THE HEART OF YOUR BUSINESS" title="직원·급여" lead="근태 기록이 급여 참고 계산으로 이어집니다. 실제 지급과 신고는 대표가 확인 후 진행합니다.">
        <button className="th-btn pri" onClick={() => setEdit("new")}>직원 등록</button>
      </PageHead>
      {tab === "직원 명부" && <button className="th-fab" onClick={() => setEdit("new")} aria-label="직원 등록">+ 직원</button>}
      {alerts.length > 0 && <div className="th-banner bad">서류 만료 임박: {alerts.map((a) => `${a.name} ${a.doc} ${a.daysLeft < 0 ? `${-a.daysLeft}일 지남` : `${a.daysLeft}일 남음`}`).join(" · ")}</div>}
      <div className="th-card">
        <div className="th-cardhead"><Seg value={tab} options={["직원 명부", "급여 참고 계산"] as const} onChange={setTab} />
          {tab === "급여 참고 계산" && <div className="th-actions"><input className="th-input" type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ width: 150 }} /><button className="th-btn sm" onClick={exportCsv}>CSV 내보내기</button></div>}
        </div>
        {tab === "직원 명부" && (staff.length === 0 ? <Empty>함께하는 직원을 등록해 주세요</Empty> : (
          <><div className="th-mcards">{staff.map((s) => { const below = s.wageType === "시급" && s.wage < th.settings(s.storeId).minWage; return (
            <div className="th-mcard" key={s.id}>
              <div className="grow">
                <div className="l1"><b>{s.name}</b><span className="th-muted th-small">{s.role}</span>{s.active ? <span className="th-tag good">재직</span> : <span className="th-tag">퇴사</span>}{below && <span className="th-tag bad">최저임금 미만</span>}</div>
                <div className="l2">{storeName(s.storeId)} · {s.wageType} {s.wage.toLocaleString("ko-KR")}원{s.hireDate ? ` · 입사 ${s.hireDate}` : ""}</div>
                {(s.healthCertExpiry || s.contractEnd) && <div className="l2">{s.healthCertExpiry ? `보건증 ${s.healthCertExpiry}` : ""}{s.healthCertExpiry && s.contractEnd ? " · " : ""}{s.contractEnd ? `계약 종료 ${s.contractEnd}` : ""}</div>}
              </div>
              <div className="side"><button className="th-btn sm ghost" onClick={() => setEdit(s)}>수정</button></div>
            </div>); })}</div>
          <div className="th-tablewrap th-desk"><table>
            <thead><tr><th>이름·직책</th><th>매장</th><th>급여</th><th>입사일</th><th>보건증 만료</th><th>계약 종료</th><th>상태</th><th /></tr></thead>
            <tbody>{staff.map((s) => { const below = s.wageType === "시급" && s.wage < th.settings(s.storeId).minWage; return (
              <tr key={s.id}><td className="th-strong">{s.name} <span className="th-muted th-small">{s.role}</span></td><td>{storeName(s.storeId)}</td>
                <td>{s.wageType} {s.wage.toLocaleString("ko-KR")}원{below && <span className="th-tag bad" style={{ marginLeft: 6 }}>최저임금 미만</span>}</td>
                <td>{s.hireDate ?? ""}</td><td>{s.healthCertExpiry ?? ""}</td><td>{s.contractEnd ?? ""}</td>
                <td>{s.active ? <span className="th-tag good">재직</span> : <span className="th-tag">퇴사</span>}</td>
                <td className="num"><button className="th-btn sm ghost" onClick={() => setEdit(s)}>수정</button><button className="th-btn sm ghost danger" onClick={() => confirm(`${s.name} 직원을 삭제할까요?`) && th.remove(s.id)}>삭제</button></td></tr>); })}</tbody>
          </table></div></>
        ))}
        {tab === "급여 참고 계산" && (pays.length === 0 ? <Empty>재직 중인 직원이 없습니다</Empty> : (
          <>
            <div className="th-mcards">{pays.map((p) => (
              <div className="th-mcard" key={p.staffId}>
                <div className="grow">
                  <div className="l1"><b>{p.name}</b>{p.belowMinWage && <span className="th-tag bad">최저임금 미만</span>}{p.missingOut > 0 && <span className="th-tag warn">퇴근 미기록 {p.missingOut}건</span>}</div>
                  <div className="l2">{p.wageType} {p.wage.toLocaleString("ko-KR")} · {p.days}일 · {p.hours}시간</div>
                  <div className="l2">기본 {p.base.toLocaleString("ko-KR")} · 주휴 {p.weeklyHoliday.toLocaleString("ko-KR")} · 연장·야간 {(p.overtime + p.night).toLocaleString("ko-KR")}</div>
                </div>
                <div className="side"><span className="th-small th-muted">합계(참고)</span><b>{p.total.toLocaleString("ko-KR")}</b></div>
              </div>
            ))}</div>
            <div className="th-tablewrap th-desk"><table>
              <thead><tr><th>이름</th><th>급여 형태</th><th className="num">근무일</th><th className="num">근무시간</th><th className="num">기본급</th><th className="num">주휴수당</th><th className="num">연장·야간</th><th className="num">합계(참고)</th></tr></thead>
              <tbody>{pays.map((p) => (
                <tr key={p.staffId}><td className="th-strong">{p.name}{p.belowMinWage && <span className="th-tag bad" style={{ marginLeft: 6 }}>최저임금 미만</span>}{p.missingOut > 0 && <span className="th-tag warn" style={{ marginLeft: 6 }}>퇴근 미기록 {p.missingOut}건</span>}</td>
                  <td>{p.wageType} {p.wage.toLocaleString("ko-KR")}</td><td className="num">{p.days}</td><td className="num">{p.hours}</td><td className="num">{p.base.toLocaleString("ko-KR")}</td><td className="num">{p.weeklyHoliday.toLocaleString("ko-KR")}</td><td className="num">{(p.overtime + p.night).toLocaleString("ko-KR")}</td><td className="num th-strong">{p.total.toLocaleString("ko-KR")}</td></tr>
              ))}</tbody>
            </table></div>
            <p className="th-small th-muted" style={{ marginTop: 10 }}>참고 계산입니다. 휴게시간은 4시간 이상 30분, 8시간 이상 1시간을 뺐고, 주휴수당은 주 15시간 이상 근무한 주에 (주 근무시간 ÷ 40) × 8시간 × 시급으로 계산했습니다. 개근 여부, 연장·야간·휴일 가산(상시 5인 이상 매장만 적용), 세금·4대보험 공제는 반영 전이므로 지급 전에 노무 기준을 확인해 주세요.</p>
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
  const [f, setF] = useState({ storeId: item?.storeId ?? def, name: item?.name ?? "", role: item?.role ?? "홀", phone: item?.phone ?? "", wageType: item?.wageType ?? "시급", wage: item?.wage ?? 0, hireDate: item?.hireDate ?? "", healthCertExpiry: item?.healthCertExpiry ?? "", contractEnd: item?.contractEnd ?? "", active: item?.active ?? true });
  const s = (k: "name" | "role" | "phone" | "hireDate" | "healthCertExpiry" | "contractEnd") => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function submit() {
    if (!f.name.trim() || !f.wage) return th.toast("이름과 급여를 입력해 주세요.", true);
    const rec: Staff = { id: item?.id ?? uid("st"), kind: "staff", storeId: f.storeId, name: f.name.trim(), role: f.role, phone: f.phone || undefined, wageType: f.wageType as Staff["wageType"], wage: f.wage, hireDate: f.hireDate || undefined, healthCertExpiry: f.healthCertExpiry || undefined, contractEnd: f.contractEnd || undefined, active: f.active };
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
        <Field label="입사일"><input className="th-input" type="date" value={f.hireDate} onChange={s("hireDate")} /></Field>
        <Field label="보건증 만료일"><input className="th-input" type="date" value={f.healthCertExpiry} onChange={s("healthCertExpiry")} /></Field>
        <Field label="근로계약 종료일"><input className="th-input" type="date" value={f.contractEnd} onChange={s("contractEnd")} /></Field>
        <Field label="상태"><select value={f.active ? "1" : "0"} onChange={(e) => setF({ ...f, active: e.target.value === "1" })}><option value="1">재직</option><option value="0">퇴사</option></select></Field>
      </div>
      <p className="th-small th-muted" style={{ marginTop: 10 }}>이름이 로그인 계정 이름과 같아야 출퇴근 기록이 이 직원의 급여 계산에 연결됩니다.</p>
      <div className="th-actions" style={{ marginTop: 10, justifyContent: "flex-end" }}><button className="th-btn pri" onClick={submit}>저장</button></div>
    </Modal>
  );
}
