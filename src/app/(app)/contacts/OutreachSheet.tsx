"use client";

import { useEffect, useRef, useState } from "react";
import type { Contact } from "./ContactsClient";
import {
  CHANNELS,
  CHANNEL_LABEL,
  GREETING_TEMPLATES,
  IMPORTANCES,
  IMPORTANCE_LABEL,
  MY_CARD_URL,
  RECONTACT_PRESETS,
  RECORD_PRESETS,
  addDays,
  birthdayLabel,
  buildGreeting,
  buildMailtoHref,
  buildSmsHref,
  buildTelHref,
  dueLabel,
  formatDateKo,
  isValidEmail,
  mailSubject,
  pickPhone,
  suggestTemplate,
  withCardLink,
  type ContactChannel,
  type ContactStatus,
  type GreetingTemplateId,
  type Importance,
  type MatchHint,
  type OutreachMeta,
} from "@/lib/contactsOutreach";

export type OutreachSaveInput = {
  channel: ContactChannel;
  note: string;
  nextContactAt: string | null;
  recontactDays?: number | null;
};

type Props = {
  contact: Contact;
  meta: OutreachMeta;
  status: ContactStatus;
  lastNote: string;
  today: string;
  migrationReady: boolean;
  hint?: MatchHint;
  onClose: () => void;
  onRecord: (input: OutreachSaveInput) => Promise<{ ok: boolean; error?: string }>;
  onMetaChange: (patch: Partial<OutreachMeta>) => Promise<{ ok: boolean; error?: string }> | void;
};

const STATUS_COLOR: Record<string, string> = {
  overdue: "#b3261e",
  today: "#c2410c",
  thisWeek: "#15803d",
  upcoming: "#5b6470",
  none: "#5b6470",
};

export default function OutreachSheet({
  contact,
  meta,
  status,
  lastNote,
  today,
  migrationReady,
  hint,
  onClose,
  onRecord,
  onMetaChange,
}: Props) {
  const phone = pickPhone(contact);
  const email = contact.email.trim();
  const hasEmail = isValidEmail(email);

  const [isIOS, setIsIOS] = useState(false);
  const [templateId, setTemplateId] = useState<GreetingTemplateId>(() => suggestTemplate(status));
  const [includeCard, setIncludeCard] = useState(false);
  const [body, setBody] = useState(() =>
    withCardLink(buildGreeting(suggestTemplate(status), contact, lastNote), false)
  );
  const [copied, setCopied] = useState(false);
  const [channel, setChannel] = useState<ContactChannel>(() =>
    phone ? "sms" : hasEmail ? "email" : "meet"
  );
  const [note, setNote] = useState("");
  const [customRecordDate, setCustomRecordDate] = useState(() => addDays(today, 30));
  const [customCycleOpen, setCustomCycleOpen] = useState(false);
  const [customCycleDate, setCustomCycleDate] = useState(() => meta.nextContactAt ?? addDays(today, 30));
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [metaMsg, setMetaMsg] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const noteRef = useRef<HTMLInputElement>(null);
  const cardBoxRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const ua = navigator.userAgent || "";
      const iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      setIsIOS(iOS);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const telHref = buildTelHref(phone);
  const smsHref = buildSmsHref(phone, body, isIOS);
  const mailHref = buildMailtoHref(email, mailSubject(templateId, contact), body);

  const jobLine = Array.from(new Set([contact.title, contact.company, contact.job].filter(Boolean))).join(" · ");
  const statusText = dueLabel(status);
  const bdayText = birthdayLabel(status);

  const presetsActive = (d: number) =>
    meta.recontactDays === d && meta.nextContactAt === addDays(meta.lastContactedAt ?? today, d);
  const anyPresetActive = RECONTACT_PRESETS.some((d) => presetsActive(d));
  const customCycleActive = !!meta.nextContactAt && !anyPresetActive;

  function pickTemplate(id: GreetingTemplateId) {
    setTemplateId(id);
    setBody(withCardLink(buildGreeting(id, contact, lastNote), includeCard));
    setCopied(false);
  }

  function toggleCardLink(next: boolean) {
    setIncludeCard(next);
    setBody((b) => withCardLink(b, next));
  }

  async function copyBody() {
    setErr(null);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(body);
      } else {
        throw new Error("clipboard unavailable");
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      const ta = textRef.current;
      if (ta) {
        ta.focus();
        ta.select();
        try {
          document.execCommand("copy");
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
          return;
        } catch {
          /* ignore */
        }
      }
      setErr("문구를 복사하지 못했습니다. 본문을 길게 눌러 직접 복사해 주세요.");
    }
  }

  async function changeMeta(patch: Partial<OutreachMeta>) {
    setMetaMsg(null);
    setBusy("meta");
    try {
      const r = await onMetaChange(patch);
      if (r && !r.ok) setMetaMsg(r.error ?? "설정을 저장하지 못했습니다.");
      else setMetaMsg("저장됨");
    } finally {
      setBusy(null);
    }
  }

  async function recordWithDays(days: number) {
    setErr(null);
    setBusy(`days-${days}`);
    try {
      const r = await onRecord({
        channel,
        note,
        nextContactAt: addDays(today, days),
        recontactDays: days,
      });
      if (!r.ok) setErr(r.error ?? "연락 기록을 저장하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  async function recordWithCustomDate() {
    setErr(null);
    if (!customRecordDate) {
      setErr("다음 연락일을 골라 주세요.");
      return;
    }
    setBusy("custom-date");
    try {
      const r = await onRecord({
        channel,
        note,
        nextContactAt: customRecordDate,
      });
      if (!r.ok) setErr(r.error ?? "연락 기록을 저장하지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  const yearSuffix = (d: string) => (d.slice(0, 4) === today.slice(0, 4) ? "" : ` ${d.slice(0, 4)}년`);
  const lastText = meta.lastContactedAt
    ? `${formatDateKo(meta.lastContactedAt)}${yearSuffix(meta.lastContactedAt)}`
    : "기록 없음";
  const nextText = status.dueDate
    ? `${formatDateKo(status.dueDate)}${yearSuffix(status.dueDate)}`
    : "아직 예약 전";

  return (
    <div className="co-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="co-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="co-sheet-title"
      >
        <div className="co-sheet-head">
          <div style={{ minWidth: 0 }}>
            <div className="co-sheet-title" id="co-sheet-title">
              <span>{contact.name}</span>
              {meta.importance !== "normal" && (
                <span className={`co-imp co-imp-${meta.importance}`}>{IMPORTANCE_LABEL[meta.importance]}</span>
              )}
              <span
                className="co-status"
                style={{ color: STATUS_COLOR[status.bucket], borderColor: STATUS_COLOR[status.bucket] }}
              >
                {statusText}
              </span>
              {bdayText && <span className="co-bday">{bdayText}</span>}
            </div>
            {(jobLine || contact.category) && (
              <div className="co-sheet-sub muted">
                {[jobLine, contact.category].filter(Boolean).join(" · ")}
              </div>
            )}
          </div>
          <button type="button" className="btn sm" onClick={onClose} aria-label="닫기">
            닫기
          </button>
        </div>

        <div className="co-sheet-body">
          <div className="co-info-grid">
            <div>
              <span className="co-k">연락처</span>
              <span>{contact.contact || contact.contact2 || "없음"}</span>
            </div>
            <div>
              <span className="co-k">이메일</span>
              <span>{contact.email || "없음"}</span>
            </div>
            <div>
              <span className="co-k">최근 연락</span>
              <span>{lastText}</span>
            </div>
            <div>
              <span className="co-k">다음 연락</span>
              <span>{nextText}</span>
            </div>
            {contact.birthday && (
              <div>
                <span className="co-k">생일</span>
                <span>{contact.birthday}</span>
              </div>
            )}
            {contact.whereMet && (
              <div>
                <span className="co-k">만난 곳</span>
                <span>{contact.whereMet}</span>
              </div>
            )}
            {contact.note && (
              <div style={{ gridColumn: "1 / -1" }}>
                <span className="co-k">메모</span>
                <span style={{ whiteSpace: "pre-wrap" }}>{contact.note}</span>
              </div>
            )}
          </div>

          {(hint?.cards.length || hint?.leads.length) ? (
            <div className="co-hints">
              {hint?.cards.length ? (
                <a href="/business-cards" className="co-hint">
                  명함 {hint.cards.length}장 · {hint.cards[0].label}
                </a>
              ) : null}
              {hint?.leads.length ? (
                <a href="/crm" className="co-hint">
                  B2B 리드 {hint.leads.length}건 · {hint.leads[0].label}
                </a>
              ) : null}
            </div>
          ) : null}

          {/* 관계 설정: 중요도 · 재연락 주기 */}
          <section className="co-section">
            <div className="co-section-title">관계 설정</div>
            <div className="co-row">
              <span className="co-k">중요도</span>
              <div className="co-chips">
                {IMPORTANCES.map((v: Importance) => (
                  <button
                    key={v}
                    type="button"
                    className={`co-chip${meta.importance === v ? " on" : ""}`}
                    disabled={busy === "meta"}
                    onClick={() => changeMeta({ importance: v })}
                  >
                    {IMPORTANCE_LABEL[v]}
                  </button>
                ))}
              </div>
            </div>
            <div className="co-row">
              <span className="co-k">재연락 주기</span>
              <div className="co-chips">
                {RECONTACT_PRESETS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={`co-chip${presetsActive(d) ? " on" : ""}`}
                    disabled={busy === "meta"}
                    onClick={() =>
                      changeMeta({
                        recontactDays: d,
                        nextContactAt: addDays(meta.lastContactedAt ?? today, d),
                      })
                    }
                  >
                    {d}일
                  </button>
                ))}
                <button
                  type="button"
                  className={`co-chip${customCycleActive ? " on" : ""}`}
                  disabled={busy === "meta"}
                  onClick={() => setCustomCycleOpen((v) => !v)}
                >
                  직접
                </button>
              </div>
            </div>
            {customCycleOpen && (
              <div className="co-row co-custom">
                <span className="co-k">다음 연락일</span>
                <input
                  type="date"
                  value={customCycleDate}
                  min={today}
                  onChange={(e) => setCustomCycleDate(e.target.value)}
                  aria-label="다음 연락일 직접 지정"
                />
                <button
                  type="button"
                  className="btn sm"
                  disabled={busy === "meta" || !customCycleDate}
                  onClick={async () => {
                    await changeMeta({ nextContactAt: customCycleDate });
                    setCustomCycleOpen(false);
                  }}
                >
                  적용
                </button>
              </div>
            )}
            {metaMsg && <div className="co-meta-msg">{metaMsg}</div>}
          </section>

          {/* 맞춤 인사 문구 */}
          <section className="co-section">
            <div className="co-section-title">맞춤 문구</div>
            <div className="co-tpls" role="tablist" aria-label="문구 템플릿">
              {GREETING_TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={templateId === t.id}
                  className={`co-tpl${templateId === t.id ? " on" : ""}`}
                  title={t.caption}
                  onClick={() => pickTemplate(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <textarea
              ref={textRef}
              className="co-textarea"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={6}
              aria-label="맞춤 문구"
            />
            <div className="co-row co-row-between">
              <label className="co-check">
                <input
                  ref={cardBoxRef}
                  type="checkbox"
                  checked={includeCard}
                  onChange={(e) => toggleCardLink(e.target.checked)}
                />
                <span>내 명함 링크 포함</span>
                <span className="co-muted-small">{MY_CARD_URL.replace("https://", "")}</span>
              </label>
              <button type="button" className="btn sm" onClick={copyBody}>
                {copied ? "복사됨" : "문구 복사"}
              </button>
            </div>
          </section>

          {/* 1탭 연락 */}
          <section className="co-section">
            <div className="co-section-title">1탭 연락</div>
            <div className="co-contact-btns">
              {smsHref ? (
                <a
                  href={smsHref}
                  className="btn primary co-contact-btn"
                  data-channel="sms"
                  onClick={() => setChannel("sms")}
                >
                  문자 보내기
                </a>
              ) : (
                <span className="btn co-contact-btn disabled" aria-disabled="true">
                  문자 보내기
                </span>
              )}
              {telHref ? (
                <a
                  href={telHref}
                  className="btn co-contact-btn"
                  data-channel="call"
                  onClick={() => setChannel("call")}
                >
                  전화 걸기
                </a>
              ) : (
                <span className="btn co-contact-btn disabled" aria-disabled="true">
                  전화 걸기
                </span>
              )}
              {mailHref ? (
                <a
                  href={mailHref}
                  className="btn co-contact-btn"
                  data-channel="email"
                  onClick={() => setChannel("email")}
                >
                  이메일
                </a>
              ) : (
                <span className="btn co-contact-btn disabled" aria-disabled="true">
                  이메일
                </span>
              )}
            </div>
            <div className="co-muted-small">
              {phone
                ? "문자·전화는 휴대폰 기본 앱이 열리고, 위 문구가 그대로 채워집니다. 앱에서 실제로 보낼지 한 번 더 확인하세요."
                : "연락처가 없어 문자·전화를 열 수 없습니다. 인맥 정보를 수정해 번호를 넣어 주세요."}
            </div>
          </section>

          {/* 연락 완료 기록 */}
          <section className="co-section co-record">
            <div className="co-section-title">연락 완료 기록</div>
            <div className="co-row">
              <span className="co-k">채널</span>
              <div className="co-chips">
                {CHANNELS.map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    className={`co-chip${channel === ch ? " on" : ""}`}
                    aria-pressed={channel === ch}
                    onClick={() => setChannel(ch)}
                  >
                    {CHANNEL_LABEL[ch]}
                  </button>
                ))}
              </div>
            </div>
            <div className="co-row">
              <span className="co-k">한 줄 메모</span>
              <input
                ref={noteRef}
                type="text"
                className="co-note-input"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="예: 안부 문자, 다음 주 미팅 논의"
                aria-label="한 줄 메모"
              />
            </div>
            <div className="co-record-btns">
              {RECORD_PRESETS.map((d) => (
                <button
                  key={d}
                  type="button"
                  className="btn co-record-btn"
                  disabled={busy !== null}
                  onClick={() => recordWithDays(d)}
                >
                  {busy === `days-${d}` ? "저장 중…" : `연락 완료 · ${d}일 뒤`}
                </button>
              ))}
            </div>
            <div className="co-row co-custom">
              <span className="co-k">날짜 직접</span>
              <input
                type="date"
                value={customRecordDate}
                min={today}
                onChange={(e) => setCustomRecordDate(e.target.value)}
                aria-label="다음 연락일 직접 선택"
              />
              <button
                type="button"
                className="btn sm"
                disabled={busy !== null || !customRecordDate}
                onClick={recordWithCustomDate}
              >
                {busy === "custom-date" ? "저장 중…" : "이 날짜로 기록"}
              </button>
            </div>
            {err && <div className="co-err">{err}</div>}
            <div className="co-muted-small" style={{ marginTop: 4 }}>
              기록하면 타임라인에 남고, 오늘 연락 큐에서 빠지며, 다음 연락일이 자동으로 잡힙니다.
              {migrationReady ? " 서버에 동기화됩니다." : " 지금은 이 기기에 임시 저장됩니다."}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
