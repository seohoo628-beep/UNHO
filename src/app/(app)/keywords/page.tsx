import { redirect } from "next/navigation";
import { requireAppUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { adConfigured, getNaverKeys } from "@/lib/naver";
import { RISE_DIFF, RISE_RATE, computeRising, readRecentSnapshots, readSeeds, type Seed, type SnapRow } from "@/lib/keywordTrends";
import { KeywordControls } from "./KeywordsClient";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const n = (v: number) => v.toLocaleString("ko-KR");
const md = (d: string) => d.slice(5).replace("-", "/");

// 급상승 키워드. 네이버 키워드도구의 최근 30일 검색수를 매일 저장해 일주일 전과 비교한다.
export default async function KeywordsPage() {
  const user = await requireAppUser();
  if (user.role !== "owner" && user.role !== "staff") redirect("/hub");
  const db = createSupabaseServerClient();

  let seeds: Seed[] = [];
  let rows: SnapRow[] = [];
  let missing = false;
  try {
    [seeds, rows] = await Promise.all([readSeeds(db), readRecentSnapshots(db)]);
  } catch {
    missing = true;
  }
  const keysReady = adConfigured(await getNaverKeys());
  const brandOf = new Map(seeds.map((s) => [s.keyword, s.brand]));
  const rising = computeRising(rows, brandOf);
  const days = [...new Set(rows.map((r) => r.captured_on))].sort();
  const latest = days[days.length - 1];
  const today = rows.filter((r) => r.captured_on === latest).sort((a, b) => b.total - a.total);
  const brands = [...new Set(seeds.map((s) => s.brand).filter(Boolean))] as string[];

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>급상승 키워드</h1>
          <p>
            기준 키워드와 연관 키워드의 네이버 월간 검색수를 매일 07:40에 저장하고, 일주일 전보다 {Math.round(RISE_RATE * 100)}%·{n(RISE_DIFF)}회 이상
            늘어난 키워드를 알립니다.
          </p>
        </div>
      </div>

      {missing && (
        <div className="card" style={{ borderLeft: "4px solid var(--warn)", marginBottom: 14 }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>DB 준비 필요</div>
          <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
            Supabase SQL Editor에서 <span className="mono">supabase/migrations/0109_keyword_trends.sql</span>을 실행하세요.
          </p>
        </div>
      )}
      {!keysReady && (
        <div className="card" style={{ borderLeft: "4px solid var(--warn)", marginBottom: 14 }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>네이버 검색광고 API 키 필요</div>
          <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>설정 화면의 시장조사 키에서 API 키·Secret·Customer ID를 저장하면 수집이 시작됩니다.</p>
        </div>
      )}

      {!missing && <KeywordControls seeds={seeds} brands={brands} />}

      <div className="card" style={{ marginBottom: 14 }}>
        <div style={{ fontWeight: 600, marginBottom: 8 }}>
          급상승 {rising.length}개 {latest ? <span className="muted" style={{ fontWeight: 400 }}>· {md(latest)} 기준</span> : null}
        </div>
        {days.length < 2 ? (
          <p className="muted" style={{ fontSize: 13, margin: 0 }}>
            비교하려면 이틀치 기록이 필요합니다. 현재 {days.length}일치가 쌓였습니다. 일주일이 지나면 주간 비교로 바뀝니다.
          </p>
        ) : rising.length === 0 ? (
          <p className="muted" style={{ fontSize: 13, margin: 0 }}>기준을 넘은 키워드가 없습니다. ({days.length}일치 기록 비교)</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="tbl">
              <thead>
                <tr>
                  <th>키워드</th>
                  <th>브랜드</th>
                  <th style={{ textAlign: "right" }}>월 검색수</th>
                  <th style={{ textAlign: "right" }}>이전</th>
                  <th style={{ textAlign: "right" }}>증가</th>
                  <th style={{ textAlign: "right" }}>증가율</th>
                </tr>
              </thead>
              <tbody>
                {rising.slice(0, 50).map((r) => (
                  <tr key={r.keyword}>
                    <td>
                      <a href={`https://search.naver.com/search.naver?query=${encodeURIComponent(r.keyword)}`} target="_blank" rel="noreferrer">
                        {r.keyword}
                      </a>
                    </td>
                    <td className="muted">{r.brand ?? "-"}</td>
                    <td style={{ textAlign: "right" }}>{n(r.now)}</td>
                    <td style={{ textAlign: "right" }} className="muted">
                      {n(r.prev)} ({md(r.prevDate)})
                    </td>
                    <td style={{ textAlign: "right" }}>+{n(r.diff)}</td>
                    <td style={{ textAlign: "right", fontWeight: 600 }}>+{Math.round(r.rate * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div style={{ fontWeight: 600, marginBottom: 8 }}>
          저장된 키워드 {today.length}개 {latest ? <span className="muted" style={{ fontWeight: 400 }}>· {md(latest)} 수집, 검색수 많은 순</span> : null}
        </div>
        {today.length === 0 ? (
          <p className="muted" style={{ fontSize: 13, margin: 0 }}>아직 수집한 기록이 없습니다. 위의 ‘지금 수집’을 누르거나 내일 아침 자동 수집을 기다리세요.</p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table className="tbl">
              <thead>
                <tr>
                  <th>키워드</th>
                  <th>기준 키워드</th>
                  <th style={{ textAlign: "right" }}>월 검색수</th>
                </tr>
              </thead>
              <tbody>
                {today.slice(0, 100).map((r) => (
                  <tr key={r.keyword}>
                    <td>{r.keyword}</td>
                    <td className="muted">{r.seed ?? "-"}</td>
                    <td style={{ textAlign: "right" }}>{n(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
