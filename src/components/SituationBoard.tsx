import Link from "next/link";
import { krw, mdtSalesState, situationNotes, type Situation, type SituationPnl } from "@/lib/situation";

// 대표 통합 상황판 — 돈·재고·업무·AI·고객을 한 화면에. 숫자는 각 메뉴로 바로 연결된다.
// 라이트 톤(.lt) — /situation · /ceo-todos(compact) 안에서 쓰며, 색은 light.css 의 .lt-* 클래스를 따른다.

export { krw };

type Tone = "owner" | "warn" | "ok" | "accent" | "muted";

function Tile({ href, label, value, sub, tone }: { href: string; label: string; value: string; sub?: string; tone?: Tone }) {
  return (
    <Link href={href} className="lt-tile">
      <div className="lt-tile-lbl">{label}</div>
      <div className={`lt-tile-val${tone ? ` is-${tone}` : ""}`}>{value}</div>
      {sub && <div className="lt-tile-sub">{sub}</div>}
    </Link>
  );
}

const NA = "데이터 없음";
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

function pnlLabel(p: SituationPnl): string {
  if (p.source === "sheet") return `P&L · ${p.label}${p.stale ? " (미갱신)" : ""}`;
  return `P&L · ${p.label} (미갱신)`;
}

function pnlSub(p: SituationPnl): string {
  const op = p.opProfit != null ? `영업이익 ${krw(p.opProfit)}` : null;
  if (p.stale) {
    const why = p.source === "sheet" ? `${p.missingMonths.join("·") || "이번 달"} 입력 전` : "스냅샷 기준일 오래됨";
    return [why, op].filter(Boolean).join(" · ");
  }
  const ratio = p.margin != null ? `이익률 ${p.margin}%` : null;
  return [op, ratio, p.source === "snapshot" ? "스냅샷" : "시트 실시간"].filter(Boolean).join(" · ");
}

function channelSub(s: Situation): string {
  const ch = s.channel;
  if (!ch) return "채널 매출을 읽지 못했습니다";
  if (!ch.hasData || ch.monthRevenue == null) return "이번 달 수집분 없음 · 채널 매출 연동에서 확인";
  const active = ch.channels.filter((c) => c.hasRows).map((c) => `${c.label} ${won(c.monthRevenue)}`);
  const idle = ch.channels.filter((c) => !c.hasRows).map((c) => c.label);
  const y = ch.yesterdayRevenue != null ? `어제 ${won(ch.yesterdayRevenue)}` : null;
  return [active.join(" · "), y, idle.length ? `${idle.join("·")} 미집계` : null].filter(Boolean).join(" · ");
}

export default function SituationBoard({ s, compact = false }: { s: Situation; compact?: boolean }) {
  const p = s.pnl;
  const c = s.cash;
  const ch = s.channel;
  const mdt = s.sales;
  const mdtState = mdt ? mdtSalesState(mdt) : null;
  const net7 = c ? c.recv7 - c.pay7 : 0;
  const notes = situationNotes(s);

  return (
    <section className={`lt-sit${compact ? " is-compact" : ""}`} aria-label="대표 상황판">
      {compact && (
        <div className="lt-sit-head">
          <h2>대표 상황판</h2>
          <Link href="/situation" className="lt-link">전체 보기 ›</Link>
        </div>
      )}

      {s.ai?.report && (
        <Link href="/agent-routines#review" className="lt-report">
          <b>AI 경영지원 · 대표 일일 보고</b>
          <span>{s.ai.report}</span>
        </Link>
      )}

      <div className="lt-tiles">
        <Tile
          href="/channel-sales"
          label={ch ? `온라인 매출 · ${Number(ch.month.slice(5, 7))}월` : "온라인 채널 매출"}
          value={ch ? (ch.monthRevenue != null ? won(ch.monthRevenue) : "미집계") : NA}
          sub={channelSub(s)}
          tone={ch?.monthRevenue ? "accent" : "muted"}
        />
        <Tile
          href="/pnl"
          label={p ? pnlLabel(p) : "P&L"}
          value={p ? (p.revenue != null ? krw(p.revenue) : NA) : NA}
          sub={p ? pnlSub(p) : "P&L 시트를 읽지 못했습니다"}
          tone={p ? (p.stale ? "warn" : "accent") : "muted"}
        />
        <Tile
          href="/receivables"
          label="받을 돈 · 7일 내"
          value={c ? krw(c.recv7) : NA}
          sub={c ? `연체 ${c.recvOverdueN}건 ${krw(c.recvOverdue)} · 전체 ${krw(c.recvOpen)}` : undefined}
          tone={c && c.recvOverdue > 0 ? "owner" : undefined}
        />
        <Tile
          href="/payables"
          label="줄 돈 · 7일 내"
          value={c ? krw(c.pay7) : NA}
          sub={c ? `7일 순현금 ${krw(net7)}${c.payOverdue > 0 ? ` · 기한 경과 미지급 ${krw(c.payOverdue)}(${c.payOverdueN}건)` : ""}` : undefined}
          tone={c && c.payOverdue > 0 ? "owner" : c && net7 < 0 ? "owner" : undefined}
        />
        <Tile
          href="/inventory"
          label="재고 위험"
          value={s.stock ? `${s.stock.total}품목` : NA}
          sub={s.stock?.risky.length ? s.stock.risky.slice(0, 2).map((r) => `${r.item} ${r.days}일`).join(" · ") : s.stock ? "리드타임 안쪽 품목 없음" : undefined}
          tone={s.stock?.total ? "owner" : "ok"}
        />
        <Tile
          href="/sales"
          label="영업현황 · 판매 기록"
          value={mdtState === "none" ? "기록 전" : mdt ? won(mdt.total) : NA}
          sub={
            mdtState === "none"
              ? `판매처 ${mdt?.accounts ?? 0}곳 등록 · 판매 기록 아직 없음`
              : mdtState === "has" && mdt
                ? `이번 달 ${mdt.salesCount}건 · ${mdt.byLine.slice(0, 3).map((x) => `${x.line} ${krw(x.revenue)}`).join(" · ")}`
                : "이번 달 판매 기록 없음"
          }
          tone={mdtState === "has" ? "accent" : "muted"}
        />
        <Tile
          href="/sales"
          label="무당티 유통기한"
          value={s.expiry ? `${s.expiry.soon}로트` : NA}
          sub="90일 이내 임박"
          tone={s.expiry?.soon ? "warn" : undefined}
        />
        <Tile href="/e-approval" label="결재 대기" value={s.approvals === null ? NA : `${s.approvals}건`} tone={s.approvals ? "warn" : undefined} />
        <Tile
          href="/todos"
          label="업무"
          value={s.todos ? `지연 ${s.todos.overdue}` : NA}
          sub={s.todos ? `오늘 마감 ${s.todos.dueToday}건` : undefined}
          tone={s.todos?.overdue ? "owner" : undefined}
        />
        <Tile
          href="/agent-routines#review"
          label="AI 결과 검토"
          value={s.ai ? `${s.ai.review}건` : NA}
          sub={s.ai ? (s.ai.failed ? `실패 ${s.ai.failed}건` : "실패 없음") : "0100 마이그레이션 필요"}
          tone={s.ai?.failed ? "owner" : s.ai?.review ? "warn" : undefined}
        />
        <Tile
          href="/data-import"
          label="CS 미처리"
          value={s.cs ? `${s.cs.open}건` : NA}
          sub={s.cs ? `배송 지연·반품 7일 ${s.cs.delayed}건` : "데이터 입력 필요"}
          tone={s.cs?.open ? "warn" : undefined}
        />
      </div>

      {!compact && s.stock && s.stock.risky.length > 0 && (
        <div className="lt-card">
          <div className="lt-card-h">발주가 필요한 품목 (재고 일수 &lt; 리드타임+안전여유)</div>
          {s.stock.risky.map((r) => (
            <div key={r.item} className="lt-risk-row">
              {r.item} · 재고 <b>{r.days}일</b> / 필요 {r.need}일
            </div>
          ))}
        </div>
      )}

      {notes.length > 0 && (
        <div className="lt-basis">
          <b>숫자 기준</b>
          <ul>
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
