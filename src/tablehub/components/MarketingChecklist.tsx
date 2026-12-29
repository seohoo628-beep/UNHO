"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTh, uid } from "@th/lib/store";
import { Empty, Field, Modal, PageHead, Seg, StoreSelect, useDefaultStore } from "@th/components/ui";
import { storeName } from "@th/lib/stores";
import {
  MARKETING_CATEGORIES, MARKETING_STATUSES, MARKETING_STATUS_TONE,
  filterMarketingChannels, latestChecked, nextMarketingSort, seedMarketingChannels,
  setMarketingStatus, summarizeMarketingByCategory, summarizeMarketingChannels, toggleMarketingDone,
} from "@th/lib/marketingChecklist";
import type { MarketingCategory, MarketingChannel, MarketingStatus, StoreId } from "@th/lib/types";

type CategoryFilter = MarketingCategory | "전체";
type StatusFilter = MarketingStatus | "전체";

const CATEGORY_OPTIONS: { v: CategoryFilter; l: string }[] = [
  { v: "전체", l: "전체" },
  ...MARKETING_CATEGORIES.map((c) => ({ v: c as CategoryFilter, l: c })),
];

/**
 * 마케팅 채널 체크리스트 (2026-12-29 대표 지시).
 * 매장별로 국내·글로벌·SNS·콘텐츠·결제·매장오프라인·상시 운영·품질 루틴 채널·항목의 현황을 한 화면에서 체크·관리한다.
 * 처음 연 매장에 채널 기록이 없으면 기본 시드(대운목장은 실제 등록 상태, 다른 매장은 미등록)를 자동으로 채운다.
 */
export function MarketingChecklist() {
  const th = useTh();
  const defaultStore = useDefaultStore();
  const [storeId, setStoreId] = useState<StoreId>(defaultStore);
  const [category, setCategory] = useState<CategoryFilter>("전체");
  const [status, setStatus] = useState<StatusFilter>("전체");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<MarketingChannel | null>(null);
  const seeded = useRef<Set<string>>(new Set());

  // 상단 매장 선택(scope)이 바뀌면 이 화면의 매장도 따라간다.
  useEffect(() => { setStoreId(defaultStore); }, [defaultStore]);

  const channels = th.all<MarketingChannel>("mktChannel").filter((c) => c.storeId === storeId);

  // 이 매장에 채널 기록이 하나도 없으면 기본 시드 55개를 채운다(같은 매장은 한 번만).
  useEffect(() => {
    if (!th.ready || !th.today || !th.stores.includes(storeId)) return;
    if (channels.length > 0 || seeded.current.has(storeId)) return;
    seeded.current.add(storeId);
    void th.save(seedMarketingChannels(storeId, th.today));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [th.ready, th.today, storeId, channels.length]);

  const summary = summarizeMarketingChannels(channels);
  const byCategory = summarizeMarketingByCategory(channels);
  const categoryScoped = category === "전체" ? channels : channels.filter((c) => c.category === category);
  const statusCounts = summarizeMarketingChannels(categoryScoped).byStatus;
  const shown = filterMarketingChannels(channels, category, status);
  const lastChecked = latestChecked(channels);
  const nextSort = nextMarketingSort(channels);

  async function toggle(c: MarketingChannel) {
    await th.save(toggleMarketingDone(c, th.today));
  }

  async function changeStatus(c: MarketingChannel, next: MarketingStatus) {
    const updated = setMarketingStatus(c, next, th.today);
    if (updated === c) return;
    await th.save(updated);
  }

  return (
    <>
      <PageHead
        eyebrow="EVERY CHANNEL, ONE CHECKLIST"
        title="마케팅 체크리스트"
        lead="등록해야 할 마케팅 채널을 국내·글로벌·SNS·콘텐츠·매장 오프라인·상시 운영 루틴까지 한곳에서 보고, 등록 현황을 체크·기록합니다. 체크와 메모는 자동 저장됩니다."
      >
        <Link className="th-btn" href="/tablehub/marketing">리뷰·콘텐츠</Link>
        <button className="th-btn pri" onClick={() => setCreating(true)}>+ 채널 추가</button>
      </PageHead>

      <div className="th-card" style={{ marginBottom: 14 }}>
        <div className="th-cardhead">
          <label className="th-field" style={{ width: 220, maxWidth: "100%" }}>
            매장
            <StoreSelect value={storeId} onChange={setStoreId} />
          </label>
          <span className="th-small th-muted">{lastChecked ? `최종 점검 ${lastChecked}` : "점검 기록 없음"}</span>
        </div>
        <div className="th-cardhead" style={{ marginBottom: 6 }}>
          <h2 style={{ margin: 0 }}>등록 현황 · {storeName(storeId)}</h2>
          <span className="th-small th-muted">전체 {summary.done} / {summary.total} 완료 · {summary.pct}%</span>
        </div>
        <div
          className={`th-bar${summary.total && summary.done === summary.total ? " good" : ""}`}
          style={{ height: 12 }}
          role="progressbar"
          aria-label="마케팅 채널 등록 완료율"
          aria-valuemin={0}
          aria-valuemax={summary.total}
          aria-valuenow={summary.done}
        >
          <i style={{ width: `${summary.pct}%` }} />
        </div>
        <div className="th-actions" style={{ marginTop: 10, justifyContent: "space-between" }}>
          <b style={{ fontSize: 22 }}>{summary.done}<span className="th-muted" style={{ fontSize: 14, fontWeight: 500 }}> / {summary.total} 완료</span></b>
          <div className="th-actions" style={{ gap: 6 }}>
            {MARKETING_STATUSES.map((s) => (
              <span key={s} className={`th-tag ${MARKETING_STATUS_TONE[s]}`}>{s} {summary.byStatus[s]}</span>
            ))}
          </div>
        </div>
        <div className="th-grid" style={{ marginTop: 14, gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
          {MARKETING_CATEGORIES.map((cat) => {
            const x = byCategory[cat];
            return (
              <div key={cat} style={{ minWidth: 0 }}>
                <div className="th-small th-muted">{cat}</div>
                <div style={{ fontWeight: 700, fontSize: 17, margin: "2px 0 5px" }}>
                  {x.done}<span className="th-muted" style={{ fontSize: 12.5, fontWeight: 500 }}> / {x.total} · {x.pct}%</span>
                </div>
                <div className={`th-bar${x.total && x.done === x.total ? " good" : ""}`}><i style={{ width: `${x.pct}%` }} /></div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="th-card">
        <div className="th-cardhead">
          <Seg value={category} options={CATEGORY_OPTIONS} onChange={(v) => { setCategory(v); setStatus("전체"); }} />
          <span className="th-small th-muted">표시 {shown.length}개</span>
        </div>
        <div className="th-actions" style={{ marginBottom: 8 }}>
          <Seg
            value={status}
            options={[
              { v: "전체" as StatusFilter, l: `전체 ${categoryScoped.length}` },
              ...MARKETING_STATUSES.map((s) => ({ v: s as StatusFilter, l: `${s} ${statusCounts[s]}` })),
            ]}
            onChange={setStatus}
          />
        </div>
        {shown.length === 0 ? (
          <Empty>{channels.length === 0 ? "기본 채널을 불러오는 중입니다…" : "조건에 맞는 채널이 없습니다."}</Empty>
        ) : (
          <div className="th-list">
            {shown.map((c) => (
              <div className="th-row" key={c.id} style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                <input
                  type="checkbox"
                  className="th-check"
                  checked={c.status === "등록완료"}
                  onChange={() => toggle(c)}
                  aria-label={`${c.name} 등록완료`}
                />
                <div className="grow" style={{ minWidth: 200 }}>
                  <div className="th-actions" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                    <b>{c.name}</b>
                    <span className="th-tag">{c.category}</span>
                    {c.region && <span className="th-tag">{c.region}</span>}
                    <span className={`th-tag ${MARKETING_STATUS_TONE[c.status]}`}>{c.status}</span>
                  </div>
                  <div className="th-muted th-small" style={{ marginTop: 4 }}>
                    {[c.memo, c.owner ? `담당 ${c.owner}` : "", c.lastChecked ? `최종 점검 ${c.lastChecked}` : "점검 기록 없음"]
                      .filter(Boolean).join(" · ")}
                  </div>
                  {c.url && (
                    <div className="th-small" style={{ marginTop: 2 }}>
                      <a href={c.url} target="_blank" rel="noreferrer" style={{ textDecoration: "underline", wordBreak: "break-all" }}>{c.url}</a>
                    </div>
                  )}
                </div>
                <select
                  aria-label={`${c.name} 상태`}
                  value={c.status}
                  style={{ width: 108, flex: "none" }}
                  onChange={(e) => changeStatus(c, e.target.value as MarketingStatus)}
                >
                  {MARKETING_STATUSES.map((s) => <option key={s}>{s}</option>)}
                </select>
                <button className="th-btn sm" onClick={() => setEditing(c)}>수정</button>
              </div>
            ))}
          </div>
        )}
      </div>

      {(creating || editing) && (
        <ChannelModal
          key={editing ? editing.id : "new"}
          storeId={storeId}
          channel={editing}
          defaultCategory={category === "전체" ? "국내" : category}
          nextSort={nextSort}
          onClose={() => { setCreating(false); setEditing(null); }}
        />
      )}
    </>
  );
}

function ChannelModal({ storeId, channel, defaultCategory, nextSort, onClose }: {
  storeId: StoreId;
  channel: MarketingChannel | null;
  defaultCategory: MarketingCategory;
  nextSort: number;
  onClose: () => void;
}) {
  const th = useTh();
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({
    name: channel?.name ?? "",
    category: channel?.category ?? defaultCategory,
    region: channel?.region ?? "",
    status: channel?.status ?? ("미등록" as MarketingStatus),
    url: channel?.url ?? "",
    owner: channel?.owner ?? "",
    memo: channel?.memo ?? "",
    lastChecked: channel?.lastChecked ?? th.today,
  });

  async function submit() {
    if (!f.name.trim()) return th.toast("채널명을 입력해 주세요.", true);
    setBusy(true);
    const fields = {
      name: f.name.trim(),
      category: f.category,
      status: f.status,
      region: f.region.trim() || undefined,
      url: f.url.trim() || undefined,
      owner: f.owner.trim() || undefined,
      memo: f.memo.trim() || undefined,
      lastChecked: f.lastChecked || undefined,
    };
    const next: MarketingChannel = channel
      ? { ...channel, ...fields }
      : { id: uid("mkt"), kind: "mktChannel", storeId, sort: nextSort, ...fields };
    const ok = await th.save(next);
    setBusy(false);
    if (ok) {
      th.toast(channel ? "채널 정보를 저장했습니다." : "채널을 추가했습니다.");
      onClose();
    }
  }

  async function remove() {
    if (!channel) return;
    if (!window.confirm(`「${channel.name}」 채널을 삭제할까요?`)) return;
    setBusy(true);
    const ok = await th.remove(channel.id);
    setBusy(false);
    if (ok) {
      th.toast("채널을 삭제했습니다.");
      onClose();
    }
  }

  return (
    <Modal title={channel ? "채널 수정" : "채널 추가"} onClose={onClose}>
      <div className="th-form">
        <Field label="채널명" wide>
          <input className="th-input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="예: 네이버 스마트플레이스" />
        </Field>
        <Field label="구분">
          <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as MarketingCategory })}>
            {MARKETING_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="권역·주기">
          <input className="th-input" value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })} placeholder="예: 네이버 · 영문권 · 주 1회" />
        </Field>
        <Field label="상태">
          <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as MarketingStatus })}>
            {MARKETING_STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="최종 점검일">
          <input className="th-input" type="date" value={f.lastChecked} onChange={(e) => setF({ ...f, lastChecked: e.target.value })} />
        </Field>
        <Field label="등록·관리 URL" wide>
          <input className="th-input" type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://" />
        </Field>
        <Field label="담당자">
          <input className="th-input" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })} placeholder="예: 대표 · 매니저" />
        </Field>
        <Field label="메모" wide>
          <textarea className="th-input" rows={3} value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} placeholder="예: place 1059786655 · 2단계 인증 필요" />
        </Field>
      </div>
      <div className="th-actions" style={{ marginTop: 14, justifyContent: "space-between" }}>
        {channel ? <button className="th-btn ghost danger" disabled={busy} onClick={remove}>삭제</button> : <span />}
        <div className="th-actions">
          <button className="th-btn" onClick={onClose}>취소</button>
          <button className="th-btn pri" disabled={busy} onClick={submit}>{busy ? "저장 중…" : channel ? "저장" : "추가"}</button>
        </div>
      </div>
    </Modal>
  );
}
