"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  createContact,
  updateContact,
  deleteContact,
  bulkAddContacts,
  importContacts,
  enrichContactFromPhone,
  recordOutreach,
  saveOutreachMeta,
  type ImportedContact,
} from "./actions";
import OutreachSheet, { type OutreachSaveInput } from "./OutreachSheet";
import RevisionHistoryModal from "@/components/RevisionHistoryModal";
import BulkSmsButton from "@/components/BulkSmsButton";
import FolderHistoryButton from "@/components/FolderHistoryButton";
import {
  CHANNELS,
  CHANNEL_LABEL,
  IMPORTANCE_LABEL,
  SYNC_NOTICE_TEXT,
  birthdayLabel,
  buildKpis,
  classifyContact,
  dueLabel,
  formatDateKo,
  latestNoteFor,
  loadOutreachStore,
  mergeStores,
  metaOf,
  recordOutreachInStore,
  saveOutreachStore,
  setMetaInStore,
  sortLogs,
  splitQueue,
  type ContactChannel,
  type ContactStatus,
  type MatchHint,
  type OutreachLog,
  type OutreachMeta,
  type OutreachStore,
  type QueuedContact,
} from "@/lib/contactsOutreach";

export type Contact = {
  id: string;
  name: string;
  category: string;
  job: string;
  title: string;
  company: string;
  agency: string;
  groupWork: string;
  contact: string;
  contact2: string;
  email: string;
  birthday: string;
  birthYear: number | null;
  hometown: string;
  education: string;
  address: string;
  whereMet: string;
  marital: string;
  hasChildren: boolean;
  childrenNames: string;
  note: string;
};

const CATEGORIES = ["기업인", "연예인", "인플루언서", "전문직", "투자관련", "운동선수", "정치인", "F&B", "엔터&제작사", "직장인", "ss", "기타"] as const;
const CAT_COLOR: Record<string, string> = {
  기업인: "#2563eb",
  연예인: "#db2777",
  인플루언서: "#f59e0b",
  전문직: "#0d9488",
  투자관련: "#7c3aed",
  운동선수: "#16a34a",
  정치인: "#334155",
  "F&B": "#ea580c",
  "엔터&제작사": "#c026d3",
  직장인: "#0891b2",
  ss: "#9333ea",
  기타: "#64748b",
};
const MARITAL = ["", "미혼", "기혼", "기타"];
const TITLES = ["대표", "임원", "직원"];
const JOB_SUGGESTIONS = ["거래처", "배우", "가수", "방송인", "개그맨", "운동선수", "유튜버", "인플루언서", "의사", "변호사", "회계사", "투자자", "기타"];

// ── 휴대폰 연락처 가져오기 ──
// 1) 지원 기기(안드로이드 크롬 등)는 Contact Picker API로 연락처를 직접 골라 가져온다.
// 2) 미지원(iOS 등)은 .vcf 파일을 선택하면 파싱해서 가져온다.
const vcUnesc = (s: string) => (s || "").replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");
// .vcf 텍스트(여러 명 포함 가능) → 연락처 배열
function parseVcf(text: string): ImportedContact[] {
  const out: ImportedContact[] = [];
  const cards = text.split(/BEGIN:VCARD/i).slice(1);
  for (const card of cards) {
    // 접힌 줄(다음 줄이 공백/탭으로 시작) 펼치기
    const raw = card.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "");
    const lines = raw.split(/\r?\n/);
    let fn = "", n = "", org = "", email = "";
    const tels: string[] = [];
    for (const line of lines) {
      const idx = line.indexOf(":");
      if (idx < 0) continue;
      const head = line.slice(0, idx).toUpperCase();
      const val = vcUnesc(line.slice(idx + 1).trim());
      const key = head.split(";")[0];
      if (key === "FN") fn = val;
      else if (key === "N") n = val.split(";").filter(Boolean).join(" ").trim();
      else if (key === "ORG") org = val.split(";").filter(Boolean).join(" ").trim();
      else if (key === "TEL") { if (val) tels.push(val); }
      else if (key === "EMAIL") { if (!email) email = val; }
    }
    const name = (fn || n).trim();
    if (!name && tels.length === 0) continue;
    out.push({ name, contact: tels[0], contact2: tels[1], email: email || undefined, company: org || undefined });
  }
  return out;
}

function Fields({ c }: { c?: Contact }) {
  return (
    <>
      <div className="row">
        <label className="field" style={{ marginBottom: 0 }}>
          <span>이름 *</span>
          <input name="name" required defaultValue={c?.name ?? ""} />
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>직업군</span>
          <select name="category" defaultValue={c?.category ?? ""}>
            <option value="">(선택)</option>
            {CATEGORIES.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </label>
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>직업</span>
          <input name="job" list="job-suggestions" placeholder="선택 또는 입력" defaultValue={c?.job ?? ""} />
          <datalist id="job-suggestions">
            {JOB_SUGGESTIONS.map((j) => <option key={j} value={j} />)}
          </datalist>
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>직책</span>
          <input name="title" list="title-suggestions" placeholder="대표/임원/직원 또는 직접 입력" defaultValue={c?.title ?? ""} />
          <datalist id="title-suggestions">
            {TITLES.map((t) => <option key={t} value={t} />)}
          </datalist>
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>회사명</span>
          <input name="company" defaultValue={c?.company ?? ""} />
        </label>
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>소속사</span>
          <input name="agency" defaultValue={c?.agency ?? ""} />
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>그룹명·대표작</span>
          <input name="group_work" placeholder="예) 슈퍼주니어 / 제빵왕 김탁구" defaultValue={c?.groupWork ?? ""} />
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>출생연도</span>
          <input name="birth_year" type="number" placeholder="예) 1988" defaultValue={c?.birthYear ?? ""} />
        </label>
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>연락처</span>
          <input name="contact" placeholder="010-0000-0000" defaultValue={c?.contact ?? ""} />
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>연락처2</span>
          <input name="contact2" placeholder="추가 번호" defaultValue={c?.contact2 ?? ""} />
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>이메일</span>
          <input name="email" type="email" defaultValue={c?.email ?? ""} />
        </label>
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>생일</span>
          <input name="birthday" placeholder="예) 1988-03-14 / 3/14 / 음력 8/15" defaultValue={c?.birthday ?? ""} />
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>고향</span>
          <input name="hometown" defaultValue={c?.hometown ?? ""} />
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>학력</span>
          <input name="education" defaultValue={c?.education ?? ""} />
        </label>
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>집주소</span>
          <input name="address" defaultValue={c?.address ?? ""} />
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>만난 곳/관계</span>
          <input name="where_met" defaultValue={c?.whereMet ?? ""} />
        </label>
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>결혼 유무</span>
          <select name="marital" defaultValue={c?.marital ?? ""}>
            {MARITAL.map((m) => <option key={m} value={m}>{m || "(선택)"}</option>)}
          </select>
        </label>
        <label className="field" style={{ marginBottom: 0, alignSelf: "end" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input type="checkbox" name="has_children" defaultChecked={c?.hasChildren ?? false} /> 자녀 있음
          </span>
        </label>
        <label className="field" style={{ marginBottom: 0 }}>
          <span>자녀 이름</span>
          <input name="children_names" placeholder="예) 지후, 서아" defaultValue={c?.childrenNames ?? ""} />
        </label>
      </div>
      <label className="field" style={{ marginTop: 10 }}>
        <span>메모</span>
        <textarea name="note" rows={2} placeholder="특이사항·선호·근황 등" defaultValue={c?.note ?? ""} />
      </label>
    </>
  );
}

function AddForm() {
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  function submit(fd: FormData) {
    setErr(null);
    start(async () => {
      const r = await createContact(fd);
      if (!r.ok) return setErr(r.error ?? "저장 실패");
      formRef.current?.reset();
      setOpen(false);
    });
  }

  if (!open) return <button className="btn primary" onClick={() => setOpen(true)}>+ 인맥 추가</button>;
  return (
    <form ref={formRef} action={submit} className="card co-inline-form" style={{ padding: 14, marginBottom: 16 }}>
      <Fields />
      {err && <div style={{ color: "var(--owner)", fontSize: 12, marginTop: 8 }}>{err}</div>}
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button className="btn primary" disabled={pending}>{pending ? "저장 중…" : "저장"}</button>
        <button type="button" className="btn" onClick={() => setOpen(false)} disabled={pending}>취소</button>
      </div>
    </form>
  );
}

function BulkForm() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit() {
    setMsg(null);
    start(async () => {
      const r = await bulkAddContacts(text);
      if (!r.ok) return setMsg("저장 실패: " + (r.error ?? "실패"));
      setMsg(`${r.added ?? 0}명 추가 · ${r.updated ?? 0}명 갱신`);
      setText("");
    });
  }

  if (!open) return <button className="btn" onClick={() => setOpen(true)}>명단 붙여넣기</button>;
  return (
    <div className="card co-inline-form" style={{ padding: 14, marginBottom: 16 }}>
      <div style={{ fontWeight: 700, marginBottom: 6 }}>명단 붙여넣기 일괄 추가</div>
      <p className="muted" style={{ fontSize: 12.5, marginTop: 0, marginBottom: 8 }}>
        한 줄에 한 명. 형식: <b>이름, 직업군, 직업, 회사, 연락처</b> (직업군·뒤 항목은 생략 가능).<br />
        예) <code>홍길동, 기업인, 대표, 운호컴퍼니, 010-0000-0000</code> · 또는 이름만 <code>홍길동</code><br />
        이미 있는 이름이면 중복 없이 빈 항목만 채우고 직업군을 갱신합니다.
      </p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={10}
        placeholder={"김보성, 연예인, 배우\n핏블리, 인플루언서\n홍길동, 기업인, 대표, 운호컴퍼니, 010-1234-5678"}
        style={{ width: "100%", fontSize: 13, fontFamily: "inherit" }}
      />
      {msg && <div style={{ fontSize: 13, marginTop: 8 }}>{msg}</div>}
      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button className="btn primary" onClick={submit} disabled={pending || !text.trim()}>{pending ? "처리 중…" : "일괄 추가"}</button>
        <button className="btn" onClick={() => setOpen(false)} disabled={pending}>닫기</button>
      </div>
    </div>
  );
}

function Row({ c, onOutreach }: { c: Contact; onOutreach?: () => void }) {
  const [editing, setEditing] = useState(false);
  const [hist, setHist] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(fd: FormData) {
    setErr(null);
    start(async () => {
      const r = await updateContact(c.id, fd);
      if (!r.ok) return setErr(r.error ?? "저장 실패");
      setEditing(false);
    });
  }
  function remove() {
    if (!confirm(`${c.name} 님을 삭제할까요?`)) return;
    start(async () => {
      await deleteContact(c.id);
    });
  }

  const jobLine = [c.job, c.title, c.company].filter(Boolean).join(" · ");
  const family = [
    c.marital,
    c.hasChildren ? `자녀 있음${c.childrenNames ? ` (${c.childrenNames})` : ""}` : c.marital ? "자녀 없음" : "",
  ].filter(Boolean).join(" · ");
  const catColor = CAT_COLOR[c.category] ?? "#64748b";
  const tel = (c.contact || "").replace(/[^0-9+]/g, "");
  const [kakaoHint, setKakaoHint] = useState(false);
  const [pickMsg, setPickMsg] = useState<string | null>(null);
  const copyForKakao = () => {
    if (c.contact) { try { navigator.clipboard.writeText(c.contact); } catch { /* ignore */ } }
    setKakaoHint(true);
    setTimeout(() => setKakaoHint(false), 6000);
  };

  // 이 사람 카드에 휴대폰 주소록에서 번호/이메일을 골라 채워 넣기(Contact Picker API).
  const pickFromPhone = async () => {
    setPickMsg(null);
    const nav = navigator as any;
    if (!nav.contacts || !nav.contacts.select) {
      setPickMsg("이 기기의 브라우저는 폰 연락처 직접 선택을 지원하지 않습니다. (안드로이드 크롬에서 지원)");
      return;
    }
    try {
      const props = ["name", "tel", "email"];
      const supported = (await nav.contacts.getProperties?.()) ?? props;
      const chosen = await nav.contacts.select(props.filter((p) => supported.includes(p)), { multiple: false });
      const one = chosen?.[0];
      if (!one) return; // 취소
      const picked = {
        contact: (one.tel && one.tel[0]) || undefined,
        contact2: (one.tel && one.tel[1]) || undefined,
        email: (one.email && one.email[0]) || undefined,
      };
      if (!picked.contact && !picked.email) { setPickMsg("선택한 연락처에 번호·이메일이 없습니다."); return; }
      start(async () => {
        const r = await enrichContactFromPhone(c.id, picked);
        if (!r.ok) { setPickMsg("실패: " + (r.error ?? "실패")); return; }
        setPickMsg((r.filled && r.filled.length) ? `${r.filled.join("·")} 채움` : "이미 채워져 있습니다");
      });
    } catch {
      setPickMsg("연락처 선택이 취소되었거나 실패했습니다.");
    }
  };

  return (
    <div className="card" style={{ padding: 14, borderLeft: c.category ? `4px solid ${catColor}` : undefined }}>
      {hist && (
        <RevisionHistoryModal
          entity="contacts"
          recordId={c.id}
          title={c.name}
          preview={(s) => `${s?.name ?? ""}${s?.company ? ` · ${s.company}` : ""}${s?.contact ? ` · ${s.contact}` : ""}${s?.category ? ` [${s.category}]` : ""}`}
          onClose={() => setHist(false)}
        />
      )}
      {!editing ? (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
          <div style={{ minWidth: 200, flex: 1 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              {c.category && <span className="badge" style={{ background: catColor, color: "#fff" }}>{c.category}</span>}
              <span style={{ fontWeight: 700, fontSize: 15 }}>{c.name}</span>
              {c.birthYear ? <span className="muted" style={{ fontSize: 12 }}>{c.birthYear}년생</span> : null}
              {jobLine && <span className="muted" style={{ fontSize: 12.5 }}>{jobLine}</span>}
            </div>
            {(c.agency || c.groupWork) && (
              <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                {[c.groupWork, c.agency].filter(Boolean).join(" · ")}
              </div>
            )}
            <div className="muted" style={{ fontSize: 12.5, marginTop: 3, display: "flex", gap: 12, flexWrap: "wrap" }}>
              {c.contact && <span>연락처 {c.contact}</span>}
              {c.contact2 && <span>연락처2 {c.contact2}</span>}
              {c.email && <span>이메일 {c.email}</span>}
              {(c.birthday || c.birthYear) && <span>생일 {c.birthday || `${c.birthYear}년생`}</span>}
              {c.hometown && <span>고향 {c.hometown}</span>}
              {c.whereMet && <span>만난 곳 {c.whereMet}</span>}
            </div>
            {c.education && <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>학력 {c.education}</div>}
            {c.address && <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>주소 {c.address}</div>}
            {family && <div style={{ fontSize: 13, marginTop: 4 }}>가족 {family}</div>}
            {c.note && <div style={{ fontSize: 13, marginTop: 5, whiteSpace: "pre-wrap" }}>메모 {c.note}</div>}
            {c.contact && (
              <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                {onOutreach && (
                  <button type="button" className="btn sm primary" onClick={onOutreach}>연락 문구</button>
                )}
                <a href={`tel:${tel}`} className="btn sm">전화</a>
                <a href={`sms:${tel}`} className="btn sm">문자</a>
                <a href="kakaotalk://" onClick={copyForKakao} className="btn sm" title="번호 복사 후 카카오톡 열기" style={{ background: "#fee500", borderColor: "#fee500", color: "#3c1e1e", textDecoration: "none" }}>카톡</a>
              </div>
            )}
            {kakaoHint && (
              <div style={{ fontSize: 12, marginTop: 6, color: "#92400e", background: "#fef3c7", border: "1px solid #fbbf24", borderRadius: 6, padding: "6px 8px" }}>
                번호 복사됨 — 카톡이 자동으로 안 열리면 직접 카카오톡을 열고 검색창에 붙여넣어 대화하세요. (카카오 정책상 대화창 바로 열기는 불가)
              </div>
            )}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
            <button className="btn sm primary" onClick={pickFromPhone} disabled={pending} title="휴대폰 주소록에서 이 사람 번호를 골라 채우기" style={{ whiteSpace: "nowrap" }}>
              {pending ? "가져오는 중…" : "연락처 가져오기"}
            </button>
            <div style={{ display: "flex", gap: 6 }}>
              <button className="btn sm" onClick={() => setEditing(true)}>수정</button>
              <button className="btn sm" onClick={() => setHist(true)} title="버전 기록·복원">기록</button>
              <button className="btn sm" onClick={remove} disabled={pending} style={{ color: "var(--owner)" }}>삭제</button>
            </div>
            {pickMsg && <span style={{ fontSize: 11.5, color: "var(--ink-2)", textAlign: "right", maxWidth: 200 }}>{pickMsg}</span>}
          </div>
        </div>
      ) : (
        <form action={submit}>
          <Fields c={c} />
          {err && <div style={{ color: "var(--owner)", fontSize: 12, marginTop: 8 }}>{err}</div>}
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <button className="btn primary" disabled={pending}>{pending ? "저장 중…" : "수정 저장"}</button>
            <button type="button" className="btn" onClick={() => setEditing(false)} disabled={pending}>취소</button>
          </div>
        </form>
      )}
    </div>
  );
}

function ImportForm() {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const run = (list: ImportedContact[]) => {
    if (!list.length) { setMsg("가져올 연락처가 없습니다."); return; }
    start(async () => {
      const r = await importContacts(list);
      if (!r.ok) { setMsg("실패: " + (r.error ?? "실패")); return; }
      setMsg(`${r.added ?? 0}명 추가 · 중복 ${r.skipped ?? 0}명 건너뜀`);
    });
  };

  // 1) Contact Picker API (안드로이드 크롬 등). 지원되면 연락처를 바로 고를 수 있다.
  const pickFromPhone = async () => {
    setMsg(null);
    const nav = navigator as any;
    if (!nav.contacts || !nav.contacts.select) { fileRef.current?.click(); return; }
    setBusy(true);
    try {
      const props = ["name", "tel", "email"];
      const supported = (await nav.contacts.getProperties?.()) ?? props;
      const selected = await nav.contacts.select(props.filter((p) => supported.includes(p)), { multiple: true });
      const list: ImportedContact[] = (selected ?? []).map((c: any) => ({
        name: (c.name && c.name[0]) || "",
        contact: (c.tel && c.tel[0]) || undefined,
        contact2: (c.tel && c.tel[1]) || undefined,
        email: (c.email && c.email[0]) || undefined,
      }));
      setBusy(false);
      run(list);
    } catch {
      setBusy(false);
      setMsg("연락처 직접 선택이 지원되지 않습니다. 연락처 파일(.vcf)로 가져오기를 눌러 주세요.");
    }
  };

  const onFile = async (file: File) => {
    setMsg(null); setBusy(true);
    try {
      const text = await file.text();
      const list = parseVcf(text);
      setBusy(false);
      run(list);
    } catch {
      setBusy(false);
      setMsg("파일을 읽지 못했습니다.");
    }
  };

  const canPick = typeof navigator !== "undefined" && (navigator as any).contacts?.select;

  return (
    <div style={{ display: "inline-flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
      <input ref={fileRef} type="file" accept=".vcf,text/vcard,text/x-vcard" style={{ display: "none" }}
        onChange={(e) => { if (e.target.files?.[0]) onFile(e.target.files[0]); e.target.value = ""; }} />
      <div style={{ display: "flex", gap: 6 }}>
        <button className="btn" onClick={pickFromPhone} disabled={busy || pending} title="휴대폰 연락처를 골라서 인적자산으로 가져오기">
          {busy || pending ? "가져오는 중…" : "연락처 가져오기"}
        </button>
        {!canPick && (
          <button className="btn" onClick={() => fileRef.current?.click()} disabled={busy || pending} title="연락처(.vcf) 파일로 가져오기">파일(.vcf)</button>
        )}
      </div>
      {msg && <span style={{ fontSize: 12, color: "var(--ink-2)" }}>{msg}</span>}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// 오늘 연락 큐 카드 · 연락 기록 타임라인
// ─────────────────────────────────────────────────────────────

function OutreachCard({
  q,
  hint,
  lastLog,
  onClick,
}: {
  q: QueuedContact<Contact>;
  hint?: MatchHint;
  lastLog?: OutreachLog;
  onClick: () => void;
}) {
  const c = q.contact;
  const meta = q.meta;
  const status = q.status;
  const catColor = CAT_COLOR[c.category] ?? "#64748b";
  const jobLine = Array.from(new Set([c.title, c.company, c.job].filter(Boolean))).join(" · ");
  const bday = birthdayLabel(status);
  const lastText = meta.lastContactedAt ? `최근 연락 ${meta.lastContactedAt}` : "연락 기록 없음";
  const nextText = status.dueDate ? `다음 연락 ${status.dueDate}` : "다음 연락 미정";

  return (
    <button
      type="button"
      className={`co-card co-card-${status.bucket}`}
      style={{ borderLeftColor: catColor }}
      data-contact-id={c.id}
      data-bucket={status.bucket}
      onClick={onClick}
    >
      <span className="co-card-top">
        <span className="co-card-name">
          {c.name}
          {meta.importance !== "normal" && (
            <span className={`co-imp co-imp-${meta.importance}`}>{IMPORTANCE_LABEL[meta.importance]}</span>
          )}
          {c.category && <span className="co-cat" style={{ color: catColor }}>{c.category}</span>}
        </span>
        <span className={`co-status co-status-${status.bucket}`}>{dueLabel(status)}</span>
      </span>
      {jobLine && <span className="co-card-job">{jobLine}</span>}
      <span className="co-card-meta">{lastText} · {nextText}</span>
      {(bday || hint?.cards.length || hint?.leads.length || lastLog?.note) && (
        <span className="co-card-chips">
          {bday && <span className="co-bday">{bday}</span>}
          {hint?.cards.length ? <span className="co-mini">명함 {hint.cards.length}</span> : null}
          {hint?.leads.length ? <span className="co-mini">B2B 리드 {hint.leads.length}</span> : null}
          {lastLog?.note ? <span className="co-mini co-mini-note">직전 메모: {lastLog.note}</span> : null}
        </span>
      )}
      <span className="co-card-cta">연락 문구 만들기</span>
    </button>
  );
}

// ─────────────────────────────────────────────────────────────
// 메인
// ─────────────────────────────────────────────────────────────

type Tab = "today" | "week" | "birthday" | "all" | "records";

export default function ContactsClient({
  items,
  dbReady,
  migrationReady,
  initialOutreach,
  hints,
  today,
}: {
  items: Contact[];
  dbReady: boolean;
  migrationReady: boolean;
  initialOutreach: OutreachStore;
  hints: Record<string, MatchHint>;
  today: string;
}) {
  const [tab, setTab] = useState<Tab>("today");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("전체");
  const [store, setStore] = useState<OutreachStore>(() => initialOutreach);
  const storeRef = useRef(store);
  storeRef.current = store;
  const [sheetId, setSheetId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [recordChannel, setRecordChannel] = useState<"all" | ContactChannel>("all");

  // 이 기기에 임시 저장해 둔 연락 기록(localStorage)을 불러와 합친다.
  useEffect(() => {
    const local = loadOutreachStore();
    const hasLocal = Object.keys(local.meta).length > 0 || local.logs.length > 0;
    if (!hasLocal) return;
    setStore((prev) => {
      const merged = mergeStores(prev, local, { overlayMetaOnlyIfMissing: migrationReady });
      storeRef.current = merged;
      return merged;
    });
  }, [migrationReady]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const metaMap = store.meta;

  const statusById = useMemo(() => {
    const m: Record<string, ContactStatus> = {};
    for (const c of items) m[c.id] = classifyContact(c, metaOf(metaMap, c.id), today);
    return m;
  }, [items, metaMap, today]);

  const queue = useMemo(() => splitQueue(items, metaMap, today), [items, metaMap, today]);
  const kpis = useMemo(() => buildKpis(items, metaMap, store.logs, today), [items, metaMap, store.logs, today]);

  const contactById = useMemo(() => {
    const m = new Map<string, Contact>();
    for (const c of items) m.set(c.id, c);
    return m;
  }, [items]);

  const latestLogByContact = useMemo(() => {
    const m: Record<string, OutreachLog> = {};
    for (const l of store.logs) if (!m[l.contactId]) m[l.contactId] = l;
    return m;
  }, [store.logs]);

  const sheetContact = sheetId ? contactById.get(sheetId) ?? null : null;

  const filteredAll = useMemo(() => {
    const s = q.trim().toLowerCase();
    return items.filter((c) => {
      if (cat !== "전체" && (c.category || "기타") !== cat) return false;
      if (!s) return true;
      return [c.name, c.job, c.title, c.company, c.contact, c.whereMet, c.childrenNames, c.note]
        .filter(Boolean).join(" ").toLowerCase().includes(s);
    });
  }, [items, q, cat]);

  const catCounts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of items) {
      const k = c.category || "기타";
      m[k] = (m[k] ?? 0) + 1;
    }
    return m;
  }, [items]);

  const logsByChannel = useMemo(() => {
    const m: Record<string, number> = {};
    for (const l of store.logs) m[l.channel] = (m[l.channel] ?? 0) + 1;
    return m;
  }, [store.logs]);

  const filteredLogs = useMemo(
    () => store.logs.filter((l) => recordChannel === "all" || l.channel === recordChannel),
    [store.logs, recordChannel]
  );

  const logGroups = useMemo(() => {
    const g: { month: string; logs: OutreachLog[] }[] = [];
    for (const l of filteredLogs) {
      const k = l.contactedAt.slice(0, 7);
      const last = g[g.length - 1];
      if (last && last.month === k) last.logs.push(l);
      else g.push({ month: k, logs: [l] });
    }
    return g;
  }, [filteredLogs]);

  // ── 저장 ──
  async function persistMeta(contactId: string, patch: Partial<OutreachMeta>): Promise<{ ok: boolean; error?: string }> {
    const cur = storeRef.current;
    const next = setMetaInStore(cur, contactId, patch);

    if (!migrationReady) {
      storeRef.current = next;
      setStore(next);
      saveOutreachStore(next);
      return { ok: true };
    }
    const r = await saveOutreachMeta(contactId, {
      importance: patch.importance,
      recontactDays: patch.recontactDays,
      nextContactAt: patch.nextContactAt,
    });
    if (!r.ok) {
      // 서버 저장이 막히면(마이그레이션 누락 등) 이 기기에 임시 저장하고 정직하게 알린다.
      storeRef.current = next;
      setStore(next);
      saveOutreachStore(next);
      return { ok: false, error: `서버 저장에 실패해 이 기기에 임시 저장했습니다. (${r.error ?? "알 수 없는 오류"})` };
    }
    storeRef.current = next;
    setStore(next);
    return { ok: true };
  }

  async function persistRecord(contact: Contact, input: OutreachSaveInput): Promise<{ ok: boolean; error?: string }> {
    const cur = storeRef.current;
    const built = recordOutreachInStore(cur, {
      contactId: contact.id,
      channel: input.channel,
      note: input.note,
      contactedAt: today,
      nextContactAt: input.nextContactAt,
      recontactDays: input.recontactDays,
    });
    const nextMsg = input.nextContactAt
      ? `연락 기록 저장 · 다음 연락일 ${formatDateKo(input.nextContactAt)}${input.nextContactAt.slice(0, 4) === today.slice(0, 4) ? "" : ` ${input.nextContactAt.slice(0, 4)}년`}`
      : "연락 기록을 저장했습니다.";

    if (!migrationReady) {
      storeRef.current = built.store;
      setStore(built.store);
      saveOutreachStore(built.store);
      setToast(nextMsg);
      setSheetId(null);
      return { ok: true };
    }

    const r = await recordOutreach({
      contactId: contact.id,
      channel: input.channel,
      note: input.note,
      contactedAt: today,
      nextContactAt: input.nextContactAt ?? null,
      recontactDays: input.recontactDays,
    });
    if (!r.ok) {
      storeRef.current = built.store;
      setStore(built.store);
      saveOutreachStore(built.store);
      return { ok: false, error: `서버 저장에 실패해 이 기기에 임시 저장했습니다. (${r.error ?? "알 수 없는 오류"})` };
    }
    let nextStore = built.store;
    if (r.log) {
      const serverLog = r.log;
      nextStore = { ...built.store, logs: sortLogs(built.store.logs.map((l) => (l.id === built.log.id ? serverLog : l))) };
    }
    storeRef.current = nextStore;
    setStore(nextStore);
    setToast(r.error ? `${nextMsg} ${r.error}` : nextMsg);
    setSheetId(null);
    return { ok: true };
  }

  const todayCount = queue.overdue.length + queue.today.length;

  return (
    <div className="co-page">
      <div className="page-head">
        <div>
          <h1>인적자산</h1>
          <p>오늘 연락할 사람을 자동으로 골라 주고, 맞춤 문구·1탭 연락·기록·다음 예약까지 한 번에 끝냅니다.</p>
        </div>
        <div className="co-head-links">
          <a className="btn sm" href="/business-cards">명함 인식</a>
          <a className="btn sm" href="/crm">B2B CRM</a>
        </div>
      </div>

      {!dbReady && (
        <div className="card" style={{ padding: 14, marginBottom: 14 }}>
          <div className="empty">테이블이 아직 준비되지 않았습니다. 마이그레이션(0059/0060)을 적용해 주세요.</div>
        </div>
      )}

      {dbReady && !migrationReady && (
        <div className="co-sync" role="status">
          <span className="co-sync-badge">임시 저장</span>
          <span>
            <b>동기화 안내:</b> DB 마이그레이션 적용 전에는 이 기기에 임시 저장됩니다. 연락 기록·중요도·재연락 주기가 이 브라우저에만 남습니다.
          </span>
        </div>
      )}

      <div className="co-kpis">
        <button type="button" className="co-kpi co-kpi-overdue" onClick={() => setTab("today")}>
          <span className="co-kpi-label">지연</span>
          <span className="co-kpi-n">{kpis.overdue}<small>명</small></span>
          <span className="co-kpi-sub">연락일이 지났어요</span>
        </button>
        <button type="button" className="co-kpi co-kpi-today" onClick={() => setTab("today")}>
          <span className="co-kpi-label">오늘 연락</span>
          <span className="co-kpi-n">{kpis.today}<small>명</small></span>
          <span className="co-kpi-sub">오늘이 연락일이에요</span>
        </button>
        <button type="button" className="co-kpi co-kpi-birthday" onClick={() => setTab("birthday")}>
          <span className="co-kpi-label">생일 D-7</span>
          <span className="co-kpi-n">{kpis.birthday7}<small>명</small></span>
          <span className="co-kpi-sub">7일 안에 생일</span>
        </button>
        <button type="button" className="co-kpi co-kpi-done" onClick={() => setTab("records")}>
          <span className="co-kpi-label">이번 주 완료</span>
          <span className="co-kpi-n">{kpis.completedThisWeek}<small>명</small></span>
          <span className="co-kpi-sub">이번 주 연락한 사람</span>
        </button>
      </div>

      <div className="co-tabs" role="tablist" aria-label="인맥 연락 보기">
        <button role="tab" aria-selected={tab === "today"} className={`co-tab${tab === "today" ? " on" : ""}`} onClick={() => setTab("today")}>
          오늘 연락 <b>{todayCount}</b>
        </button>
        <button role="tab" aria-selected={tab === "week"} className={`co-tab${tab === "week" ? " on" : ""}`} onClick={() => setTab("week")}>
          이번 주 <b>{queue.thisWeek.length}</b>
        </button>
        <button role="tab" aria-selected={tab === "birthday"} className={`co-tab${tab === "birthday" ? " on" : ""}`} onClick={() => setTab("birthday")}>
          생일 D-7 <b>{queue.birthday.length}</b>
        </button>
        <button role="tab" aria-selected={tab === "all"} className={`co-tab${tab === "all" ? " on" : ""}`} onClick={() => setTab("all")}>
          전체 인맥 <b>{items.length}</b>
        </button>
        <button role="tab" aria-selected={tab === "records"} className={`co-tab${tab === "records" ? " on" : ""}`} onClick={() => setTab("records")}>
          연락 기록 <b>{store.logs.length}</b>
        </button>
      </div>

      {/* ── 오늘 연락 큐 ── */}
      {tab === "today" && (
        <div className="co-tabpanel" role="tabpanel">
          {todayCount === 0 ? (
            <div className="card">
              <div className="empty">
                {items.length === 0
                  ? "등록된 인맥이 없습니다. “+ 인맥 추가” 또는 “명단 붙여넣기”로 시작하세요."
                  : "오늘 연락할 사람이 없습니다. 전체 인맥에서 사람을 열어 재연락 주기(14/30/60/90일)를 정하면 여기에 자동으로 올라옵니다."}
              </div>
              {items.length > 0 && (
                <div style={{ textAlign: "center", marginTop: 10 }}>
                  <button type="button" className="btn sm" onClick={() => setTab("all")}>전체 인맥 보기</button>
                </div>
              )}
            </div>
          ) : (
            <>
              {queue.overdue.length > 0 && (
                <section className="co-group">
                  <div className="co-group-head co-group-overdue">
                    <span>지연됨 <b>{queue.overdue.length}명</b></span>
                    <small>약속한 연락일이 지난 사람 · 오래 지연된 순</small>
                  </div>
                  <div className="co-cards">
                    {queue.overdue.map((x) => (
                      <OutreachCard
                        key={x.contact.id}
                        q={x}
                        hint={hints[x.contact.id]}
                        lastLog={latestLogByContact[x.contact.id]}
                        onClick={() => setSheetId(x.contact.id)}
                      />
                    ))}
                  </div>
                </section>
              )}
              {queue.today.length > 0 && (
                <section className="co-group">
                  <div className="co-group-head co-group-today">
                    <span>오늘 연락 <b>{queue.today.length}명</b></span>
                    <small>오늘이 연락 예정일인 사람</small>
                  </div>
                  <div className="co-cards">
                    {queue.today.map((x) => (
                      <OutreachCard
                        key={x.contact.id}
                        q={x}
                        hint={hints[x.contact.id]}
                        lastLog={latestLogByContact[x.contact.id]}
                        onClick={() => setSheetId(x.contact.id)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* ── 이번 주 ── */}
      {tab === "week" && (
        <div className="co-tabpanel" role="tabpanel">
          {queue.thisWeek.length === 0 && queue.upcoming.length === 0 ? (
            <div className="card"><div className="empty">이번 주에 예정된 연락이 없습니다.</div></div>
          ) : (
            <>
              {queue.thisWeek.length > 0 && (
                <section className="co-group">
                  <div className="co-group-head co-group-week">
                    <span>이번 주 <b>{queue.thisWeek.length}명</b></span>
                    <small>7일 안에 연락할 사람</small>
                  </div>
                  <div className="co-cards">
                    {queue.thisWeek.map((x) => (
                      <OutreachCard
                        key={x.contact.id}
                        q={x}
                        hint={hints[x.contact.id]}
                        lastLog={latestLogByContact[x.contact.id]}
                        onClick={() => setSheetId(x.contact.id)}
                      />
                    ))}
                  </div>
                </section>
              )}
              {queue.upcoming.length > 0 && (
                <section className="co-group">
                  <div className="co-group-head co-group-upcoming">
                    <span>그 이후 예정 <b>{queue.upcoming.length}명</b></span>
                    <small>8일 뒤 이후</small>
                  </div>
                  <div className="co-cards">
                    {queue.upcoming.map((x) => (
                      <OutreachCard
                        key={x.contact.id}
                        q={x}
                        hint={hints[x.contact.id]}
                        lastLog={latestLogByContact[x.contact.id]}
                        onClick={() => setSheetId(x.contact.id)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* ── 생일 D-7 ── */}
      {tab === "birthday" && (
        <div className="co-tabpanel" role="tabpanel">
          {queue.birthday.length === 0 ? (
            <div className="card"><div className="empty">7일 안에 생일인 인맥이 없습니다. (음력 생일은 자동 계산에서 제외됩니다)</div></div>
          ) : (
            <section className="co-group">
              <div className="co-group-head co-group-birthday">
                <span>생일 D-7 <b>{queue.birthday.length}명</b></span>
                <small>오늘부터 7일 안 — 생일 축하 문구를 바로 보내세요</small>
              </div>
              <div className="co-cards">
                {queue.birthday.map((x) => (
                  <OutreachCard
                    key={x.contact.id}
                    q={x}
                    hint={hints[x.contact.id]}
                    lastLog={latestLogByContact[x.contact.id]}
                    onClick={() => setSheetId(x.contact.id)}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* ── 전체 인맥 ── */}
      {tab === "all" && (
        <div className="co-tabpanel" role="tabpanel">
          <div className="co-actions">
            <AddForm />
            <BulkForm />
            <ImportForm />
            <BulkSmsButton items={items} />
            <FolderHistoryButton entity="contacts" label="인적자산" />
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
            {["전체", ...CATEGORIES].map((t) => {
              const n = t === "전체" ? items.length : catCounts[t] ?? 0;
              return (
                <button key={t} className={`btn sm${cat === t ? " primary" : ""}`} onClick={() => setCat(t)}>
                  {t} {n > 0 && <span style={{ opacity: 0.7 }}>({n})</span>}
                </button>
              );
            })}
          </div>

          <div style={{ marginBottom: 14, maxWidth: 360 }}>
            <input placeholder="이름·회사·연락처 검색" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: "100%" }} aria-label="인맥 검색" />
          </div>

          {filteredAll.length === 0 ? (
            <div className="card"><div className="empty">{q || cat !== "전체" ? "해당 결과가 없습니다." : "등록된 인맥이 없습니다. “+ 인맥 추가” 또는 “명단 붙여넣기”로 시작하세요."}</div></div>
          ) : (
            <>
              <div className="muted" style={{ fontSize: 12.5, marginBottom: 8 }}>총 {filteredAll.length}명</div>
              <div className="co-all-list">
                {filteredAll.map((c) => (
                  <Row key={c.id} c={c} onOutreach={() => setSheetId(c.id)} />
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* ── 연락 기록 타임라인 ── */}
      {tab === "records" && (
        <div className="co-tabpanel" role="tabpanel">
          <div className="co-chips co-record-filters">
            <button type="button" className={`co-chip${recordChannel === "all" ? " on" : ""}`} onClick={() => setRecordChannel("all")}>
              전체 {store.logs.length}
            </button>
            {CHANNELS.map((ch) => (
              <button
                key={ch}
                type="button"
                className={`co-chip${recordChannel === ch ? " on" : ""}`}
                onClick={() => setRecordChannel(ch)}
              >
                {CHANNEL_LABEL[ch]} {logsByChannel[ch] ?? 0}
              </button>
            ))}
          </div>
          {store.logs.length === 0 ? (
            <div className="card"><div className="empty">아직 연락 기록이 없습니다. 오늘 연락 큐에서 사람을 골라 연락을 마치면 여기에 쌓입니다.</div></div>
          ) : filteredLogs.length === 0 ? (
            <div className="card"><div className="empty">이 채널로 기록한 연락이 없습니다.</div></div>
          ) : (
            <div className="co-timeline">
              {logGroups.map((g) => (
                <div key={g.month} className="co-month">
                  <div className="co-month-head">{g.month.slice(0, 4)}년 {Number(g.month.slice(5, 7))}월</div>
                  {g.logs.map((l) => {
                    const c = contactById.get(l.contactId);
                    return (
                      <div className="co-log" key={l.id} data-channel={l.channel}>
                        <div className="co-log-date">{formatDateKo(l.contactedAt)}</div>
                        <div className="co-log-main">
                          <div className="co-log-top">
                            {c ? (
                              <button type="button" className="co-log-name" onClick={() => setSheetId(c.id)}>{c.name}</button>
                            ) : (
                              <span className="co-log-name">(삭제된 인맥)</span>
                            )}
                            <span className={`co-chan co-chan-${l.channel}`}>{CHANNEL_LABEL[l.channel]}</span>
                            {l.nextContactAt && <span className="co-log-next">다음 연락 {l.nextContactAt}</span>}
                          </div>
                          {l.note && <div className="co-log-note">{l.note}</div>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="co-principle">
        <span className="co-principle-title">인맥 원칙</span>
        <span>기버(Giver) — 먼저 퍼줄 것.</span>
        <span className="co-principle-strong">돈 문제는 절대 만들지 말 것.</span>
      </div>

      {sheetContact && (
        <OutreachSheet
          contact={sheetContact}
          meta={metaOf(metaMap, sheetContact.id)}
          status={statusById[sheetContact.id]}
          lastNote={latestNoteFor(store.logs, sheetContact.id)}
          today={today}
          migrationReady={migrationReady}
          hint={hints[sheetContact.id]}
          onClose={() => setSheetId(null)}
          onRecord={(input) => persistRecord(sheetContact, input)}
          onMetaChange={(patch) => persistMeta(sheetContact.id, patch)}
        />
      )}

      {toast && (
        <div className="co-toast" role="status">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="알림 닫기">닫기</button>
        </div>
      )}
    </div>
  );
}
