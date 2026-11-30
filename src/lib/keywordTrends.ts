/**
 * 급상승 키워드 — 네이버 키워드도구의 "최근 30일 검색수"를 매일 저장하고
 * 일주일 전 값과 비교해 오르는 키워드를 골라낸다.
 *
 * 네이버는 급상승 순위를 API 로 주지 않는다. 그래서 기준 키워드(keyword_seeds)와
 * 그 연관 키워드의 검색수를 하루 한 번 스냅샷(keyword_snapshots)으로 쌓는다.
 * 비교 기준선이 생기려면 최소 이틀, 주간 비교는 7일치가 필요하다.
 *
 * db 는 최소 계약만 요구한다(reviewSnapshots 와 같은 방식) — 규칙을 단위 테스트로 잠근다.
 */
import type { KeywordStat } from "@/lib/naver";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Db = { from(table: string): any };

export type Seed = { keyword: string; brand: string | null };
export type SnapRow = { keyword: string; captured_on: string; seed: string | null; total: number };
export type Rising = {
  keyword: string;
  seed: string | null;
  brand: string | null;
  now: number;
  prev: number;
  prevDate: string;
  diff: number;
  rate: number; // 0.25 = +25%
};

export const RELATED_PER_SEED = 40; // 기준 키워드 하나당 저장할 연관 키워드 수
export const MIN_VOLUME = 300; // 이보다 적게 검색되는 연관 키워드는 저장하지 않는다
export const RISE_RATE = 0.15; // 15% 이상 늘어야 급상승
export const RISE_DIFF = 300; // 그리고 300회 이상 늘어야 급상승(작은 키워드의 착시 제외)

export const todayKst = (now = new Date()) => new Date(now.getTime() + 9 * 3600000).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** 키워드도구 응답에서 저장할 것만 고른다 — 기준 키워드 자신 + 검색수 많은 연관 키워드. */
export function pickForSeed(seed: string, stats: KeywordStat[], limit = RELATED_PER_SEED): KeywordStat[] {
  const seen = new Set<string>();
  const uniq = stats.filter((s) => s.keyword && !seen.has(norm(s.keyword)) && seen.add(norm(s.keyword)));
  const self = uniq.filter((s) => norm(s.keyword) === norm(seed));
  const related = uniq
    .filter((s) => norm(s.keyword) !== norm(seed) && s.total >= MIN_VOLUME)
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
  return [...self, ...related];
}

/**
 * 급상승 계산. 키워드마다 가장 최근 값과, 그보다 7일 전에 가장 가까운 과거 값을 비교한다.
 * 7일 전 자료가 아직 없으면 가진 것 중 가장 오래된 값과 비교한다(쌓이는 첫 주에도 결과가 나오게).
 */
export function computeRising(
  rows: SnapRow[],
  brands: Map<string, string | null> = new Map(),
  { rate = RISE_RATE, diff = RISE_DIFF, windowDays = 7 } = {}
): Rising[] {
  const by = new Map<string, SnapRow[]>();
  for (const r of rows) (by.get(r.keyword) ?? by.set(r.keyword, []).get(r.keyword)!).push(r);
  const out: Rising[] = [];
  for (const [keyword, list] of by) {
    list.sort((a, b) => (a.captured_on < b.captured_on ? 1 : -1));
    const cur = list[0];
    const target = addDays(cur.captured_on, -windowDays);
    const older = list.slice(1);
    if (!older.length) continue;
    // target 이하 중 가장 최근, 없으면 가장 오래된 값
    const base = older.find((r) => r.captured_on <= target) ?? older[older.length - 1];
    if (base.total <= 0) continue;
    const d = cur.total - base.total;
    const rt = d / base.total;
    if (rt >= rate && d >= diff)
      out.push({
        keyword,
        seed: cur.seed,
        brand: cur.seed ? brands.get(cur.seed) ?? null : null,
        now: cur.total,
        prev: base.total,
        prevDate: base.captured_on,
        diff: d,
        rate: rt,
      });
  }
  return out.sort((a, b) => b.rate - a.rate);
}

export async function readSeeds(db: Db): Promise<Seed[]> {
  const { data, error } = await db.from("keyword_seeds").select("keyword, brand").eq("active", true).order("created_at");
  if (error) throw error;
  return (data ?? []) as Seed[];
}

/** 오늘 스냅샷 저장. 같은 키워드가 여러 기준 키워드에 걸리면 먼저 나온 쪽으로 한 번만 쓴다. */
export async function storeKeywordSnapshots(
  db: Db,
  picked: { seed: string; stats: KeywordStat[] }[],
  today = todayKst()
): Promise<number> {
  const seen = new Set<string>();
  const rows = picked.flatMap(({ seed, stats }) =>
    stats
      .filter((s) => !seen.has(s.keyword) && seen.add(s.keyword))
      .map((s) => ({ keyword: s.keyword, captured_on: today, seed, pc: s.pc, mobile: s.mobile, total: s.total, comp: s.comp || null }))
  );
  if (!rows.length) return 0;
  const { error } = await db.from("keyword_snapshots").upsert(rows, { onConflict: "keyword,captured_on" });
  if (error) throw error;
  return rows.length;
}

/** 최근 days 일치 스냅샷. 급상승 계산과 화면이 같은 자료를 쓴다. */
export async function readRecentSnapshots(db: Db, days = 15, today = todayKst()): Promise<SnapRow[]> {
  const { data, error } = await db
    .from("keyword_snapshots")
    .select("keyword, captured_on, seed, total")
    .gte("captured_on", addDays(today, -days))
    .order("captured_on", { ascending: false })
    .limit(20000);
  if (error) throw error;
  return (data ?? []) as SnapRow[];
}

/**
 * 수집 한 바퀴 — 기준 키워드를 읽고, 키워드도구를 부르고, 저장한다.
 * 기준 키워드 하나가 실패해도 나머지는 계속 돈다. fetchStats 를 받아 테스트에서 가짜로 바꾼다.
 */
export async function captureKeywordTrends(
  db: Db,
  fetchStats: (keywords: string[]) => Promise<KeywordStat[]>,
  today = todayKst()
): Promise<{ seeds: number; stored: number; failed: string[]; error?: string }> {
  const seeds = await readSeeds(db);
  const picked: { seed: string; stats: KeywordStat[] }[] = [];
  const failed: string[] = [];
  let firstError = "";
  for (const s of seeds) {
    try {
      picked.push({ seed: s.keyword, stats: pickForSeed(s.keyword, await fetchStats([s.keyword])) });
    } catch (e) {
      failed.push(s.keyword);
      if (!firstError) firstError = e instanceof Error ? e.message : "키워드도구 호출 실패";
    }
  }
  const stored = await storeKeywordSnapshots(db, picked, today);
  return { seeds: seeds.length, stored, failed, ...(firstError ? { error: firstError } : {}) };
}

const n = (v: number) => v.toLocaleString("ko-KR");

/** 슬랙·알림에 보낼 글. 급상승이 없으면 빈 문자열(조용히 넘어간다). */
export function risingMessage(list: Rising[], today = todayKst(), limit = 10): string {
  if (!list.length) return "";
  const lines = list
    .slice(0, limit)
    .map((r, i) => `${i + 1}. ${r.keyword}${r.brand ? ` (${r.brand})` : ""} — 월 ${n(r.now)}회, ${r.prevDate.slice(5).replace("-", "/")} 대비 +${Math.round(r.rate * 100)}% (+${n(r.diff)})`);
  const more = list.length > limit ? `\n외 ${list.length - limit}개는 플랫폼 '급상승 키워드'에서 확인` : "";
  return `[급상승 키워드 ${today.slice(5).replace("-", "/")}] ${list.length}개\n${lines.join("\n")}${more}`;
}

/** 슬랙 웹후크 전송. 주소는 환경 변수에서만 읽고 어디에도 남기지 않는다. 없으면 건너뛴다. */
export async function postSlack(text: string): Promise<boolean> {
  const raw = process.env.SLACK_WEBHOOK_URL ?? "";
  const i = raw.lastIndexOf("https://");
  if (!text || i < 0) return false;
  try {
    const res = await fetch(raw.slice(i).trim(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}
