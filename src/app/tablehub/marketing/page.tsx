"use client";

import { useState } from "react";
import Link from "next/link";
import { useTh, uid } from "@th/lib/store";
import { Empty, Field, Kpi, Modal, PageHead, Seg, StoreSelect, useDefaultStore } from "@th/components/ui";
import { ImportWizard } from "@th/components/ImportWizard";
import { storeName } from "@th/lib/stores";
import { parseReviewText, reviewStats } from "@th/lib/reviews";
import type { Content, Review, StoreId } from "@th/lib/types";
import { thAiText } from "@th/server/actions";

type Tab = "리뷰" | "콘텐츠";

export default function Marketing() {
  const th = useTh();
  const [tab, setTab] = useState<Tab>("리뷰");
  const [modal, setModal] = useState<null | "paste" | "import" | "content">(null);
  const [busy, setBusy] = useState("");
  const reviews = th.of<Review>("review").sort((a, b) => b.date.localeCompare(a.date));
  const stats = reviewStats(reviews);
  const contents = th.of<Content>("content").sort((a, b) => b.planDate.localeCompare(a.planDate));
  const needAi = () => { if (th.mode !== "live") { th.toast("체험 모드에서는 AI 초안을 만들지 않습니다.", true); return true; } if (!th.ai) { th.toast("AI 키가 설정되지 않았습니다. 운영 플랫폼 설정에서 AI 키를 넣어 주세요.", true); return true; } return false; };

  async function reply(r: Review) {
    if (needAi()) return;
    setBusy(r.id);
    const res = await thAiText("reply", r.body, storeName(r.storeId));
    setBusy("");
    if (!res.ok) return th.toast(res.error, true);
    await th.save({ ...r, reply: (res.data as { reply?: string }).reply ?? "" });
  }

  return (
    <>
      <PageHead eyebrow="TELL YOUR STORE'S STORY" title="마케팅·리뷰" lead="리뷰를 한곳에 모아 답글 초안을 만들고, 게시글 초안을 준비합니다. 실제 게시는 각 채널에서 합니다.">
        <Link className="th-btn" href="/tablehub/marketing/checklist">마케팅 체크리스트</Link>
        <button className="th-btn" onClick={() => setModal("import")}>리뷰 파일</button>
        <button className="th-btn" onClick={() => setModal("paste")}>리뷰 붙여넣기</button>
        <button className="th-btn pri" onClick={() => setModal("content")}>콘텐츠 초안</button>
      </PageHead>
      <div className="th-grid c4">
        <Kpi label="평균 별점" value={stats.avg ? stats.avg.toFixed(2) : "-"} sub={`리뷰 ${stats.count}건`} />
        <Kpi label="별점 2점 이하" value={String(stats.low.length)} unit="건" tone={stats.low.length ? "neg" : undefined} sub="먼저 답글을 다는 것을 권합니다" />
        <Kpi label="자주 나온 칭찬" value={stats.pos[0]?.[0] ?? "-"} sub={stats.pos.slice(0, 4).map(([w, n]) => `${w} ${n}`).join(" · ") || "자료 없음"} />
        <Kpi label="자주 나온 불만" value={stats.neg[0]?.[0] ?? "-"} sub={stats.neg.slice(0, 4).map(([w, n]) => `${w} ${n}`).join(" · ") || "자료 없음"} />
      </div>
      <div className="th-card">
        <div className="th-cardhead"><Seg value={tab} options={["리뷰", "콘텐츠"] as const} onChange={setTab} />{tab === "리뷰" && stats.byMonth.length > 0 && <span className="th-small th-muted">월별 평균 {stats.byMonth.slice(-4).map((m) => `${m.month.slice(5)}월 ${m.avg}`).join(" · ")}</span>}</div>
        {tab === "리뷰" && (reviews.length === 0 ? <Empty>리뷰를 붙여 넣거나 파일로 가져와 주세요</Empty> : (
          <div className="th-list">{reviews.slice(0, 100).map((r) => (
            <div className="th-row" key={r.id} style={{ alignItems: "flex-start" }}>
              <span className={`th-tag ${r.rating && r.rating <= 2 ? "bad" : r.rating >= 4 ? "good" : ""}`}>{r.rating ? `${r.rating}점` : "별점 없음"}</span>
              <div className="grow">
                <div>{r.body}</div>
                <div className="th-muted th-small">{storeName(r.storeId)} · {r.channel} · {r.date}</div>
                {r.reply && <div className="th-banner" style={{ margin: "8px 0 0" }}><span className="grow" style={{ flex: 1 }}>{r.reply}</span><button className="th-btn sm" onClick={() => navigator.clipboard.writeText(r.reply!).then(() => th.toast("답글을 복사했습니다."))}>복사</button></div>}
              </div>
              <button className="th-btn sm" disabled={busy === r.id} onClick={() => reply(r)}>{busy === r.id ? "작성 중…" : r.reply ? "다시 쓰기" : "답글 초안"}</button>
              <button className="th-btn sm ghost danger" onClick={() => th.remove(r.id)}>삭제</button>
            </div>
          ))}</div>
        ))}
        {tab === "콘텐츠" && (contents.length === 0 ? <Empty>콘텐츠 초안을 만들어 보세요</Empty> : (
          <div className="th-list">{contents.map((c) => (
            <div className="th-row" key={c.id} style={{ alignItems: "flex-start" }}>
              <span className="th-tag dark">{c.channel}</span>
              <div className="grow"><b>{c.title}</b><div style={{ whiteSpace: "pre-wrap" }}>{c.body}</div><div className="th-muted th-small">{storeName(c.storeId)} · 계획일 {c.planDate}</div></div>
              <select value={c.status} style={{ width: 110 }} onChange={(e) => th.save({ ...c, status: e.target.value as Content["status"] })}>{["초안", "발행 계획", "발행 완료"].map((s) => <option key={s}>{s}</option>)}</select>
              <button className="th-btn sm" onClick={() => navigator.clipboard.writeText(`${c.title}\n\n${c.body}`).then(() => th.toast("복사했습니다."))}>복사</button>
              <button className="th-btn sm ghost danger" onClick={() => th.remove(c.id)}>삭제</button>
            </div>
          ))}</div>
        ))}
      </div>
      {modal === "paste" && <PasteReviews onClose={() => setModal(null)} />}
      {modal === "import" && <ImportWizard only={["review"]} onClose={() => setModal(null)} />}
      {modal === "content" && <ContentForm needAi={needAi} onClose={() => setModal(null)} />}
    </>
  );
}

function PasteReviews({ onClose }: { onClose: () => void }) {
  const th = useTh();
  const [storeId, setStoreId] = useState<StoreId>(useDefaultStore());
  const [channel, setChannel] = useState("네이버");
  const [text, setText] = useState("");
  const rows = parseReviewText(text);
  async function submit() {
    const recs: Review[] = rows.map((r) => ({ id: uid("rv"), kind: "review", storeId, date: th.today, channel, rating: r.rating, body: r.body, dedupKey: `review:${storeId}:${r.body.replace(/\s/g, "").slice(0, 40)}` }));
    const have = new Set(th.records.map((x) => x.dedupKey));
    const fresh = recs.filter((r) => !have.has(r.dedupKey));
    if (!fresh.length) return th.toast("이미 등록된 리뷰입니다.", true);
    if (await th.save(fresh)) { th.toast(`${fresh.length}건 등록 · 중복 ${recs.length - fresh.length}건 제외`); onClose(); }
  }
  return (
    <Modal title="리뷰 붙여넣기" onClose={onClose}>
      <div className="th-form" style={{ marginBottom: 10 }}>
        <Field label="매장"><StoreSelect value={storeId} onChange={setStoreId} /></Field>
        <Field label="채널"><select value={channel} onChange={(e) => setChannel(e.target.value)}>{["네이버", "배민", "쿠팡이츠", "요기요", "Google", "캐치테이블", "기타"].map((c) => <option key={c}>{c}</option>)}</select></Field>
      </div>
      <textarea className="th-input" rows={8} placeholder={"리뷰를 붙여 넣으세요. 리뷰 사이는 한 줄을 띄웁니다.\n별점은 ★★★★☆ 또는 「별점 4」처럼 적으면 읽습니다."} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="th-actions" style={{ marginTop: 12, justifyContent: "space-between" }}><span className="th-small th-muted">{rows.length}건 인식 · 별점 있는 리뷰 {rows.filter((r) => r.rating).length}건</span><button className="th-btn pri" disabled={!rows.length} onClick={submit}>{rows.length}건 등록</button></div>
    </Modal>
  );
}

function ContentForm({ onClose, needAi }: { onClose: () => void; needAi: () => boolean }) {
  const th = useTh();
  const [f, setF] = useState({ storeId: useDefaultStore(), channel: "Instagram", topic: "", title: "", body: "", planDate: th.today });
  const [busy, setBusy] = useState(false);
  async function draft() {
    if (needAi()) return;
    if (!f.topic.trim()) return th.toast("소재를 입력해 주세요.", true);
    setBusy(true);
    const r = await thAiText("content", f.topic, `매장: ${storeName(f.storeId)} / 채널: ${f.channel}`);
    setBusy(false);
    if (!r.ok) return th.toast(r.error, true);
    const d = r.data as { title?: string; body?: string; hashtags?: string };
    setF({ ...f, title: d.title ?? "", body: [d.body, d.hashtags].filter(Boolean).join("\n\n") });
  }
  return (
    <Modal title="콘텐츠 초안" onClose={onClose}>
      <div className="th-form">
        <Field label="매장"><StoreSelect value={f.storeId} onChange={(storeId) => setF({ ...f, storeId })} /></Field>
        <Field label="채널"><select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>{["Instagram", "네이버 스마트플레이스", "당근", "카카오 채널", "블로그"].map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="계획일"><input className="th-input" type="date" value={f.planDate} onChange={(e) => setF({ ...f, planDate: e.target.value })} /></Field>
        <Field label="소재 (메뉴·시즌·이벤트 등 사실만)" wide><input className="th-input" value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} placeholder="예: 12월 겨울 코스 출시, 한우 채끝과 트러플 파스타" /></Field>
      </div>
      <div className="th-actions" style={{ margin: "10px 0" }}><button className="th-btn" disabled={busy} onClick={draft}>{busy ? "작성 중…" : "AI 초안 만들기"}</button></div>
      <div className="th-form">
        <Field label="제목" wide><input className="th-input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="본문" wide><textarea className="th-input" rows={7} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
      </div>
      <div className="th-actions" style={{ marginTop: 12, justifyContent: "flex-end" }}><button className="th-btn pri" onClick={async () => { if (!f.title.trim()) return th.toast("제목을 입력해 주세요.", true); if (await th.save({ id: uid("cn"), kind: "content", storeId: f.storeId, channel: f.channel, title: f.title.trim(), body: f.body, planDate: f.planDate, status: "초안" })) onClose(); }}>저장</button></div>
    </Modal>
  );
}
