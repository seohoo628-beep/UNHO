"use client";

import { useMemo, useState } from "react";
import { useTh, uid } from "@th/lib/store";
import { Empty, Field, Kpi, Modal, PageHead, Seg, StoreSelect, useDefaultStore } from "@th/components/ui";
import { ImportWizard } from "@th/components/ImportWizard";
import { PhotoHero, ReservationPhotoModal } from "@th/components/PhotoCapture";
import { storeName } from "@th/lib/stores";
import { addDays } from "@th/lib/finance";
import { maskName, maskPhone, parseReservationText, type ParsedResv } from "@th/lib/textparse";
import { customerHistory, noShowStats } from "@th/lib/reviews";
import type { Reservation, ResvStatus, StoreId, TableDef } from "@th/lib/types";
import { thAiText, thResvNotify } from "@th/server/actions";

const STATUSES: ResvStatus[] = ["확정", "방문 완료", "취소", "노쇼"];
type Tab = "예약" | "테이블 현황" | "고객 이력" | "노쇼 분석";

export default function Reservations() {
  const th = useTh();
  const [tab, setTab] = useState<Tab>("예약");
  const [date, setDate] = useState(th.today);
  const [modal, setModal] = useState<null | "add" | "paste" | "import" | "tables">(null);
  const [photo, setPhoto] = useState<{ file: File; key: number } | null>(null);
  const all = th.of<Reservation>("reservation");
  const day = all.filter((r) => r.date === date).sort((a, b) => a.time.localeCompare(b.time));
  const hist = useMemo(() => customerHistory(th.all<Reservation>("reservation")), [th]);
  const stats = noShowStats(all);
  const tables = th.of<TableDef>("table");
  const set = (r: Reservation, p: Partial<Reservation>) => th.save({ ...r, ...p });

  return (
    <>
      <PageHead eyebrow="EVERY GUEST MATTERS" title="예약·고객" lead="예약 알림을 붙여 넣거나 사진·캡처를 올리면 여러 건이 자동으로 등록됩니다. 노쇼 이력이 있는 번호는 바로 표시합니다.">
        <button className="th-btn" onClick={() => setModal("tables")}>테이블 설정</button>
        <button className="th-btn" onClick={() => setModal("import")}>예약 목록 파일</button>
        <button className="th-btn" onClick={() => setModal("add")}>직접 등록</button>
        <button className="th-btn pri" onClick={() => setModal("paste")}>알림 붙여넣기</button>
      </PageHead>
      <PhotoHero kind="reservation" onFile={(file) => setPhoto({ file, key: Date.now() })} />
      <button className="th-fab" onClick={() => setModal("add")} aria-label="예약 직접 등록">+ 예약</button>
      <div className="th-grid c4">
        <Kpi label={`${date.slice(5).replace("-", "/")} 예약`} value={String(day.filter((r) => r.status !== "취소").length)} unit="건" sub={`${day.filter((r) => r.status !== "취소").reduce((a, r) => a + r.party, 0)}명`} />
        <Kpi label="노쇼율" value={stats.rate.toFixed(1)} unit="%" sub={`처리된 예약 ${stats.total}건 중 ${stats.noshow}건`} />
        <Kpi label="재방문 고객" value={String([...hist.values()].filter((c) => c.visits >= 2).length)} unit="명" sub="연락처 기준 2회 이상 방문" />
        <Kpi label="내일 예약" value={String(all.filter((r) => r.date === addDays(th.today, 1) && r.status === "확정").length)} unit="건" sub="전날 확인 문자는 설정에서 켭니다" />
      </div>

      <div className="th-card">
        <div className="th-cardhead">
          <Seg value={tab} options={["예약", "테이블 현황", "고객 이력", "노쇼 분석"] as const} onChange={setTab} />
          {(tab === "예약" || tab === "테이블 현황") && <div className="th-actions"><button className="th-btn sm" onClick={() => setDate(addDays(date, -1))}>이전</button><input className="th-input" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} style={{ width: 150 }} /><button className="th-btn sm" onClick={() => setDate(addDays(date, 1))}>다음</button></div>}
        </div>

        {tab === "예약" && day.length > 0 && (
          <div className="th-mcards">
            {day.map((r) => {
              const h = hist.get((r.phone ?? "").replace(/\D/g, ""));
              return (
                <div className="th-mcard col" key={r.id}>
                  <div className="row">
                    <b className="time">{r.time}</b>
                    <div className="grow">
                      <div className="l1"><b>{maskName(r.name)} · {r.party}명</b>{h && h.noshows > 0 && <span className="th-tag bad">노쇼 {h.noshows}회</span>}{h && h.visits >= 2 && <span className="th-tag good">{h.visits}회 방문</span>}</div>
                      <div className="l2">{storeName(r.storeId)} · {r.channel}{maskPhone(r.phone) ? ` · ${maskPhone(r.phone)}` : ""}</div>
                      {[r.request, r.note].filter(Boolean).length > 0 && <div className="l2">{[r.request, r.note].filter(Boolean).join(" · ")}</div>}
                    </div>
                  </div>
                  <div className="ctl">
                    <select value={r.status} onChange={(e) => set(r, { status: e.target.value as ResvStatus })} aria-label="상태">{STATUSES.map((x) => <option key={x}>{x}</option>)}</select>
                    <select value={r.tableId ?? ""} onChange={(e) => set(r, { tableId: e.target.value || undefined })} aria-label="좌석"><option value="">좌석 미지정</option>{tables.filter((t) => t.storeId === r.storeId).map((t) => <option key={t.id} value={t.id}>{t.name} ({t.seats})</option>)}</select>
                    <button className="th-btn sm ghost" onClick={() => { const note = prompt("고객 메모 (알레르기·선호 좌석·기념일)", r.note ?? ""); if (note != null) set(r, { note: note || undefined }); }}>메모</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {tab === "예약" && (day.length === 0 ? <Empty>이 날짜에 예약이 없습니다</Empty> : (
          <div className="th-tablewrap th-desk"><table>
            <thead><tr><th>시간</th><th>예약자</th><th>매장</th><th>인원</th><th>좌석</th><th>채널</th><th>요청·메모</th><th>상태</th><th /></tr></thead>
            <tbody>{day.map((r) => {
              const h = hist.get((r.phone ?? "").replace(/\D/g, ""));
              return (
                <tr key={r.id}>
                  <td className="th-strong">{r.time}</td>
                  <td>{maskName(r.name)} <span className="th-muted th-small">{maskPhone(r.phone)}</span>{h && h.noshows > 0 && <span className="th-tag bad" style={{ marginLeft: 6 }}>노쇼 {h.noshows}회</span>}{h && h.visits >= 2 && <span className="th-tag good" style={{ marginLeft: 6 }}>{h.visits}회 방문</span>}</td>
                  <td>{storeName(r.storeId)}</td><td>{r.party}명</td>
                  <td><select value={r.tableId ?? ""} onChange={(e) => set(r, { tableId: e.target.value || undefined })} style={{ width: 96 }}><option value="">미지정</option>{tables.filter((t) => t.storeId === r.storeId).map((t) => <option key={t.id} value={t.id}>{t.name} ({t.seats})</option>)}</select></td>
                  <td>{r.channel}</td>
                  <td className="th-muted">{[r.request, r.note].filter(Boolean).join(" · ")}</td>
                  <td><select value={r.status} onChange={(e) => set(r, { status: e.target.value as ResvStatus })} style={{ width: 104 }}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></td>
                  <td className="num"><button className="th-btn sm ghost" onClick={() => { const note = prompt("고객 메모 (알레르기·선호 좌석·기념일)", r.note ?? ""); if (note != null) set(r, { note: note || undefined }); }}>메모</button><button className="th-btn sm ghost danger" onClick={() => confirm("예약을 삭제할까요?") && th.remove(r.id)}>삭제</button></td>
                </tr>
              );
            })}</tbody>
          </table></div>
        ))}

        {tab === "테이블 현황" && (tables.length === 0 ? <Empty>테이블 설정에서 매장 테이블을 먼저 등록해 주세요</Empty> : (
          <div className="th-tablewrap"><table>
            <thead><tr><th>매장</th><th>테이블</th><th>좌석</th><th>예약</th></tr></thead>
            <tbody>{tables.map((t) => {
              const rs = day.filter((r) => r.tableId === t.id && r.status !== "취소");
              return <tr key={t.id}><td>{storeName(t.storeId)}</td><td className="th-strong">{t.name}</td><td>{t.seats}석</td><td>{rs.length ? rs.map((r) => <span key={r.id} className={`th-tag ${r.party > t.seats ? "bad" : "dark"}`} style={{ marginRight: 6 }}>{r.time} {maskName(r.name)} {r.party}명{r.party > t.seats ? " · 좌석 초과" : ""}</span>) : <span className="th-muted">비어 있음</span>}</td></tr>;
            })}</tbody>
          </table>
          {day.some((r) => !r.tableId && r.status === "확정") && <p className="th-small th-neg" style={{ marginTop: 8 }}>테이블 미지정 예약 {day.filter((r) => !r.tableId && r.status === "확정").length}건</p>}
          </div>
        ))}

        {tab === "고객 이력" && (hist.size === 0 ? <Empty>연락처가 있는 예약이 쌓이면 표시됩니다</Empty> : (
          <div className="th-tablewrap"><table>
            <thead><tr><th>고객</th><th>연락처</th><th className="num">방문</th><th className="num">노쇼</th><th>마지막 방문</th><th>메모</th></tr></thead>
            <tbody>{[...hist.values()].sort((a, b) => b.visits - a.visits).slice(0, 200).map((c) => <tr key={c.phone}><td>{maskName(c.name)}</td><td>{maskPhone(c.phone)}</td><td className="num">{c.visits}</td><td className={`num ${c.noshows ? "th-neg" : ""}`}>{c.noshows}</td><td>{c.lastVisit}</td><td className="th-muted">{c.notes.join(" · ")}</td></tr>)}</tbody>
          </table><p className="th-small th-muted" style={{ marginTop: 8 }}>연락처는 예약 안내 목적으로만 쓰며 목록에서는 가려서 보여 줍니다.</p></div>
        ))}

        {tab === "노쇼 분석" && (stats.total === 0 ? <Empty>방문 완료·취소·노쇼로 처리한 예약이 쌓이면 표시됩니다</Empty> : (
          <div className="th-tablewrap"><table>
            <thead><tr><th>유입 채널</th><th className="num">처리 예약</th><th className="num">노쇼</th><th className="num">노쇼율</th></tr></thead>
            <tbody>{stats.byChannel.sort((a, b) => b.rate - a.rate).map((c) => <tr key={c.channel}><td>{c.channel}</td><td className="num">{c.total}</td><td className="num">{c.noshow}</td><td className={`num ${c.rate >= 10 ? "th-neg" : ""}`}>{c.rate}%</td></tr>)}</tbody>
          </table></div>
        ))}
      </div>

      {modal === "add" && <AddResv date={date} onClose={() => setModal(null)} />}
      {modal === "paste" && <PasteResv onClose={() => setModal(null)} />}
      {modal === "import" && <ImportWizard only={["reservation"]} onClose={() => setModal(null)} />}
      {modal === "tables" && <Tables onClose={() => setModal(null)} />}
      {photo && <ReservationPhotoModal key={photo.key} initialFile={photo.file} onClose={() => setPhoto(null)} onSaved={(dates) => { if (dates.length) setDate(dates[0]); }} />}
    </>
  );
}

/** 등록 직후 접수 문자(고객·대표)를 보내고, 화면에 띄울 결과 문구를 돌려준다. */
async function notifyResv(mode: string, ids: string[], done: string): Promise<string> {
  if (mode !== "live") return `${done} (체험 모드에서는 문자를 보내지 않습니다)`;
  const r = await thResvNotify(ids);
  if (!r.ok) return `${done} 접수 문자는 보내지 못했습니다: ${r.error}`;
  if (r.data.note) return `${done} ${r.data.note}`;
  if (!r.data.customer && !r.data.owner) return `${done} 보낼 번호가 없어 접수 문자는 보내지 않았습니다.`;
  return `${done} 접수 문자: 고객 ${r.data.customer}건 · 대표 ${r.data.owner}건`;
}

function AddResv({ date, onClose }: { date: string; onClose: () => void }) {
  const th = useTh();
  const [f, setF] = useState({ storeId: useDefaultStore(), date, time: "18:00", name: "", phone: "", party: "2", channel: "전화", request: "" });
  const hist = customerHistory(th.all<Reservation>("reservation")).get(f.phone.replace(/\D/g, ""));
  async function submit() {
    if (!f.name.trim()) return th.toast("예약자 이름을 입력해 주세요.", true);
    const id = uid("rs");
    if (!(await th.save({ id, kind: "reservation", storeId: f.storeId, date: f.date, time: f.time, name: f.name.trim(), phone: f.phone.replace(/\D/g, "") || undefined, party: Number(f.party) || 1, channel: f.channel, request: f.request || undefined, status: "확정" }))) return;
    onClose();
    th.toast(await notifyResv(th.mode, [id], "예약을 등록했습니다."));
  }
  return (
    <Modal title="예약 직접 등록" onClose={onClose}>
      <div className="th-form">
        <Field label="매장"><StoreSelect value={f.storeId} onChange={(storeId) => setF({ ...f, storeId })} /></Field>
        <Field label="날짜"><input className="th-input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="시간"><input className="th-input" type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></Field>
        <Field label="예약자"><input className="th-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="연락처(선택)"><input className="th-input" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="인원"><input className="th-input" inputMode="numeric" value={f.party} onChange={(e) => setF({ ...f, party: e.target.value })} /></Field>
        <Field label="유입 채널"><select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>{["전화", "방문", "캐치테이블", "네이버", "인스타그램", "기타"].map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="요청 사항" wide><input className="th-input" value={f.request} onChange={(e) => setF({ ...f, request: e.target.value })} /></Field>
      </div>
      {hist && hist.noshows > 0 && <p className="th-banner bad" style={{ marginTop: 12 }}>이 연락처는 노쇼 이력이 {hist.noshows}회 있습니다. 예약 확인 전화를 권합니다.</p>}
      {hist && hist.visits > 0 && <p className="th-banner" style={{ marginTop: 12 }}>{hist.visits}회 방문 고객입니다. 마지막 방문 {hist.lastVisit}{hist.notes.length ? ` · ${hist.notes.join(" · ")}` : ""}</p>}
      <div className="th-actions" style={{ marginTop: 14, justifyContent: "flex-end" }}><button className="th-btn pri" onClick={submit}>등록</button></div>
    </Modal>
  );
}

function PasteResv({ onClose }: { onClose: () => void }) {
  const th = useTh();
  const [storeId, setStoreId] = useState<StoreId>(useDefaultStore());
  const [text, setText] = useState("");
  const [rows, setRows] = useState<ParsedResv[]>([]);
  const [busy, setBusy] = useState(false);
  const hist = customerHistory(th.all<Reservation>("reservation"));
  async function read() {
    let out = parseReservationText(text, Number(th.today.slice(0, 4)));
    if (th.mode === "live" && th.ai) {
      setBusy(true);
      const r = await thAiText("resv", text, "");
      setBusy(false);
      if (r.ok && Array.isArray(r.data) && r.data.length) out = (r.data as ParsedResv[]).map((x) => ({ ...x, party: Number(x.party) || 0, phone: String(x.phone ?? "").replace(/\D/g, "") }));
    }
    if (!out.length) return th.toast("예약을 찾지 못했습니다. 예약자와 일시가 들어간 문구를 넣어 주세요.", true);
    setRows(out);
  }
  async function submit() {
    const valid = rows.filter((r) => r.name && r.date);
    const recs: Reservation[] = valid.map((r) => ({ id: uid("rs"), kind: "reservation", storeId, date: r.date, time: r.time, name: r.name, phone: r.phone || undefined, party: r.party || 1, channel: r.channel || "기타", request: r.request || undefined, status: "확정", resvNo: r.resvNo || undefined, dedupKey: r.resvNo ? `reservation:${storeId}:${r.resvNo}` : `reservation:${storeId}:${r.date}:${r.time}:${r.name}:${r.phone.slice(-4)}` }));
    const have = new Set(th.records.map((x) => x.dedupKey));
    const fresh = recs.filter((r) => !have.has(r.dedupKey));
    if (!fresh.length) return th.toast("이미 등록된 예약입니다.", true);
    if (!(await th.save(fresh))) return;
    onClose();
    th.toast(await notifyResv(th.mode, fresh.map((r) => r.id), `${fresh.length}건 등록 · 중복 ${recs.length - fresh.length}건 제외`));
  }
  return (
    <Modal title="예약 알림 붙여넣기" onClose={onClose}>
      <div className="th-form" style={{ marginBottom: 10 }}><Field label="매장"><StoreSelect value={storeId} onChange={setStoreId} /></Field></div>
      <textarea className="th-input" rows={7} placeholder={"캐치테이블·네이버 예약 알림(문자·알림톡·메일 본문)을 그대로 붙여 넣으세요. 여러 건은 한 줄씩 띄워 넣습니다."} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="th-actions" style={{ margin: "10px 0" }}><button className="th-btn" disabled={busy || !text.trim()} onClick={read}>{busy ? "읽는 중…" : "읽기"}</button></div>
      {rows.length > 0 && (
        <>
          <div className="th-tablewrap"><table><thead><tr><th>예약자</th><th>연락처</th><th>일시</th><th>인원</th><th>채널</th><th>요청</th><th /></tr></thead><tbody>
            {rows.map((r, i) => { const h = hist.get(r.phone); return (
              <tr key={i} className={!r.name || !r.date ? "th-unsure" : ""}>
                <td>{r.name || "확인 필요"}{h && h.noshows > 0 && <span className="th-tag bad" style={{ marginLeft: 6 }}>노쇼 {h.noshows}회</span>}</td><td>{maskPhone(r.phone)}</td><td>{r.date || "확인 필요"} {r.time}</td><td>{r.party || ""}</td><td>{r.channel}</td><td className="th-muted">{r.request}</td>
                <td><button className="th-btn sm ghost danger" onClick={() => setRows(rows.filter((_, k) => k !== i))}>제외</button></td>
              </tr>); })}
          </tbody></table></div>
          <div className="th-actions" style={{ marginTop: 12, justifyContent: "flex-end" }}><button className="th-btn pri" onClick={submit}>{rows.filter((r) => r.name && r.date).length}건 등록</button></div>
        </>
      )}
    </Modal>
  );
}

function Tables({ onClose }: { onClose: () => void }) {
  const th = useTh();
  const [f, setF] = useState({ storeId: useDefaultStore(), name: "", seats: "4" });
  const list = th.all<TableDef>("table");
  return (
    <Modal title="테이블 설정" onClose={onClose}>
      <div className="th-form" style={{ marginBottom: 12 }}>
        <Field label="매장"><StoreSelect value={f.storeId} onChange={(storeId) => setF({ ...f, storeId })} /></Field>
        <Field label="테이블 이름"><input className="th-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="좌석 수"><input className="th-input" inputMode="numeric" value={f.seats} onChange={(e) => setF({ ...f, seats: e.target.value })} /></Field>
        <button className="th-btn pri" onClick={async () => { if (!f.name.trim()) return; if (await th.save({ id: uid("tb"), kind: "table", storeId: f.storeId, name: f.name.trim(), seats: Number(f.seats) || 2 })) setF({ ...f, name: "" }); }}>추가</button>
      </div>
      {list.length === 0 ? <Empty>등록된 테이블이 없습니다</Empty> : <div className="th-list">{list.map((t) => <div className="th-row" key={t.id}><div className="grow">{storeName(t.storeId)} · <b>{t.name}</b> · {t.seats}석</div><button className="th-btn sm ghost danger" onClick={() => th.remove(t.id)}>삭제</button></div>)}</div>}
    </Modal>
  );
}
