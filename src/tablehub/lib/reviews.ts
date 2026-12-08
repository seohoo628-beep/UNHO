// 리뷰·예약 통계(순수 함수).
import type { Reservation, Review } from "./types";

const POS = ["맛있", "친절", "깔끔", "신선", "분위기", "가성비", "푸짐", "재방문", "빠르", "만족", "최고", "부드럽"];
const NEG = ["불친절", "늦", "식었", "짜", "싱겁", "비싸", "더럽", "위생", "머리카락", "누락", "차갑", "질기", "시끄", "대기", "실망", "별로"];

export interface ReviewStats { count: number; avg: number; low: Review[]; pos: [string, number][]; neg: [string, number][]; byMonth: { month: string; avg: number; count: number }[] }
export function reviewStats(reviews: Review[]): ReviewStats {
  const rated = reviews.filter((r) => r.rating > 0);
  const avg = rated.length ? Math.round((rated.reduce((a, r) => a + r.rating, 0) / rated.length) * 100) / 100 : 0;
  const tally = (words: string[]) => words.map((w) => [w, reviews.filter((r) => r.body.includes(w)).length] as [string, number]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const months = new Map<string, number[]>();
  for (const r of rated) { const m = (r.date || "").slice(0, 7); if (m) months.set(m, [...(months.get(m) ?? []), r.rating]); }
  return {
    count: reviews.length, avg,
    low: reviews.filter((r) => r.rating > 0 && r.rating <= 2).sort((a, b) => (a.date < b.date ? 1 : -1)),
    pos: tally(POS), neg: tally(NEG),
    byMonth: [...months.entries()].sort().map(([month, v]) => ({ month, count: v.length, avg: Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 })),
  };
}

/** 붙여넣은 리뷰 여러 건을 나눈다. "★★★★☆" 또는 "별점 4" 표기를 읽는다. */
export function parseReviewText(text: string): { rating: number; body: string }[] {
  return text.replace(/\r/g, "").split(/\n\s*\n+/).map((b) => b.trim()).filter(Boolean).map((b) => {
    const stars = (b.match(/★/g) ?? []).length;
    const num = b.match(/(?:별점|평점)\s*[:：]?\s*(\d(?:\.\d)?)/)?.[1] ?? b.match(/^(\d(?:\.\d)?)\s*점/)?.[1];
    const rating = stars || (num ? Math.round(Number(num)) : 0);
    const body = b.replace(/[★☆]+/g, "").replace(/(?:별점|평점)\s*[:：]?\s*\d(?:\.\d)?\s*점?/g, "").replace(/^\d(?:\.\d)?\s*점/, "").trim();
    return { rating: Math.min(5, rating), body };
  }).filter((r) => r.body);
}

export interface NoShowStat { total: number; noshow: number; rate: number; byChannel: { channel: string; total: number; noshow: number; rate: number }[] }
export function noShowStats(resv: Reservation[]): NoShowStat {
  const done = resv.filter((r) => r.status !== "확정");
  const rate = (n: number, t: number) => (t ? Math.round((n / t) * 1000) / 10 : 0);
  const ch = new Map<string, { total: number; noshow: number }>();
  for (const r of done) { const c = ch.get(r.channel) ?? { total: 0, noshow: 0 }; c.total++; if (r.status === "노쇼") c.noshow++; ch.set(r.channel, c); }
  const noshow = done.filter((r) => r.status === "노쇼").length;
  return { total: done.length, noshow, rate: rate(noshow, done.length), byChannel: [...ch.entries()].map(([channel, v]) => ({ channel, ...v, rate: rate(v.noshow, v.total) })) };
}

export interface CustomerHistory { phone: string; name: string; visits: number; noshows: number; lastVisit: string; notes: string[] }
/** 연락처 기준 고객 이력. */
export function customerHistory(resv: Reservation[]): Map<string, CustomerHistory> {
  const out = new Map<string, CustomerHistory>();
  for (const r of resv) {
    const p = (r.phone ?? "").replace(/\D/g, "");
    if (p.length < 8) continue;
    const c = out.get(p) ?? { phone: p, name: r.name, visits: 0, noshows: 0, lastVisit: "", notes: [] };
    if (r.status === "방문 완료") { c.visits++; if (r.date > c.lastVisit) c.lastVisit = r.date; }
    if (r.status === "노쇼") c.noshows++;
    if (r.note && !c.notes.includes(r.note)) c.notes.push(r.note);
    out.set(p, c);
  }
  return out;
}
