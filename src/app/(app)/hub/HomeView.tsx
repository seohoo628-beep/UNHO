import Link from "next/link";
import DailyChecklist from "@/components/DailyChecklist";
import FolderCards from "@/components/FolderCards";
import GlobalRestoreButton from "@/components/GlobalRestoreButton";
import BrandSwitcher from "@/components/BrandSwitcher";
import HomeSyncButton from "./HomeSyncButton";
import HomeLiveRefresh from "./HomeLiveRefresh";
import type { FolderGroup } from "@/lib/folders";
import type {
  SmartItem, CustomDailyItem, WeeklyReport, MonthlyReport, DailyGroup,
} from "@/lib/dailyChecklist";
import {
  formatWon, type DuePartition, type HomeChannelSummary,
} from "@/lib/homeKpi";
import "./hub.css";

// 운호컴퍼니 홈의 화면(서버 컴포넌트) — 데이터 로딩(page.tsx)과 분리해
// 같은 화면을 미리보기·테스트에서도 그대로 띄울 수 있게 한다.

const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];

const QUICK_DESC: Record<string, string> = {
  "/ceo-todos": "대표 투두 정리",
  "/situation": "매출·현금·재고·결재",
  "/sales": "판매처·판매 현황",
  "/tablehub": "매장 운영 대시보드",
  "/todos": "업무투두",
  "/meetings": "미팅·회의 일지",
  "/thai-content": "태국 숏폼 채널",
  "/payables": "미지급금",
};

export function dateKo(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  const wd = WEEKDAY[new Date(d + "T12:00:00+09:00").getDay()];
  return `${y}년 ${m}월 ${day}일 ${wd}요일`;
}

export function shortSync(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("month")}.${get("day")} ${get("hour")}:${get("minute")}`;
}

export function dueLabel(due: string, today: string): string {
  const dd = Math.round((new Date(due + "T00:00:00+09:00").getTime() - new Date(today + "T00:00:00+09:00").getTime()) / 86400000);
  if (dd < 0) return `${-dd}일 지남`;
  if (dd === 0) return "오늘";
  return `D-${dd}`;
}

function KpiCard({
  label, value, note, href, none,
}: {
  label: string;
  value: string | null;
  note: string;
  href?: string;
  none?: boolean;
}) {
  const inner = (
    <>
      <div className="uh-kpi-top">
        <span className="lbl">{label}</span>
        {href && <span className="uh-kpi-go" aria-hidden="true">›</span>}
      </div>
      <div className={`val${value == null || none ? " none" : ""}`}>{value ?? "—"}</div>
      <div className="sub">{note}</div>
    </>
  );
  return href ? <Link href={href} className="uh-kpi">{inner}</Link> : <div className="uh-kpi">{inner}</div>;
}

export type HomeViewProps = {
  userName: string;
  isCeo: boolean;
  isFinance: boolean;
  today: string;
  channel: HomeChannelSummary;
  pendingApprovals: number;
  counts: Record<string, number>;
  due: DuePartition;
  quickTabs: { href: string; label: string }[];
  channelLink?: string;
  groups: FolderGroup[];
  menuCount: number;
  pref: {
    favFolders: string[];
    hiddenFolders: string[];
    folderOrder: string[];
    folderGroupsMap: Record<string, string>;
  };
  checklist: {
    initialDone: Record<string, boolean>;
    smartItems: SmartItem[];
    streak: number;
    customItems: CustomDailyItem[];
    todayDow: number;
    hiddenDailyKeys: string[];
    weekly: WeeklyReport | null;
    monthly: MonthlyReport | null;
    eveningNudge: boolean;
    members: string[];
    baseGroups: DailyGroup[];
    doneToday: number;
    totalToday: number;
  };
  /** 1분마다 자동 새로고침(미리보기에서는 끈다). */
  live?: boolean;
};

export default function HomeView(p: HomeViewProps) {
  const { userName, isCeo, isFinance, today, channel, pendingApprovals, counts, due, quickTabs, channelLink, groups, menuCount, pref, checklist } = p;
  const nowMonth = Number(today.slice(5, 7));
  const syncAt = shortSync(channel.lastSyncedAt);
  const revenueNote = channel.hasData
    ? `최근 동기화 ${syncAt ?? "—"}`
    : channel.connectedCount > 0 ? "연동됨 · 첫 동기화 대기" : "채널 API 미연동";
  const won = (n: number) => formatWon(n) ?? "—";
  const topCount = due.top.length;
  const topText = topCount === 0
    ? ""
    : due.dueSoon >= topCount
      ? (due.dueSoon === topCount ? ` 이번 주 마감 ${due.dueSoon}건` : ` 이번 주 마감 ${due.dueSoon}건 중 Top ${topCount}`)
      : ` 이번 주 마감 ${due.dueSoon}건 · 최근 지연 Top ${topCount - due.dueSoon}`;

  return (
    <div className="uh">
      {p.live !== false && <HomeLiveRefresh />}

      <div className="uh-brand-row">
        <BrandSwitcher />
        <span className="uh-date">{dateKo(today)}</span>
      </div>

      <header className="uh-intro">
        <div className="uh-intro-txt">
          <div className="uh-eyebrow">{isCeo ? "대표 대시보드" : "운영 대시보드"} · 운호컴퍼니</div>
          <h1>{isCeo ? `${userName} 대표님` : `${userName}님`}</h1>
          <p>
            {dateKo(today)}
            {" · "}승인 대기 {pendingApprovals}건
            {" · "}{due.dueSoon > 0 ? `이번 주 마감 ${due.dueSoon}건` : "이번 주 마감 없음"}
          </p>
        </div>
        <div className="uh-actions">
          <Link href={pendingApprovals ? "/approvals" : "/todos"} className="uh-btn dark">
            {pendingApprovals ? `승인 ${pendingApprovals}건 처리` : "오늘 할 일 보기"}
          </Link>
        </div>
      </header>

      <section className="uh-kpis" aria-label="핵심 지표">
        <KpiCard
          label="오늘 매출"
          value={formatWon(channel.todayRevenue)}
          note={revenueNote}
          href={channelLink}
        />
        <KpiCard
          label="이번 달 누적 매출"
          value={formatWon(channel.monthRevenue)}
          note={`${nowMonth}월 1일~오늘`}
          href={channelLink}
        />
        <KpiCard
          label="신규 주문 (출고 대기)"
          value={channel.todayOrders == null ? null : `${channel.todayOrders.toLocaleString("ko-KR")}건`}
          note="오늘 결제 기준 · 취소 제외"
        />
        <KpiCard
          label="승인 대기"
          value={`${pendingApprovals.toLocaleString("ko-KR")}건`}
          note={pendingApprovals ? "검토 후 승인·반려" : "대기 없음"}
          href="/approvals"
        />
      </section>

      <div className="uh-grid2">
        <section className="uh-card uh-ch-card" aria-label="채널별 실적">
          <div className="uh-card-head">
            <div>
              <h2 className="uh-h2">채널별 실적</h2>
              <p className="uh-sub">이번 달 누적 · 오늘</p>
            </div>
            {isFinance && <HomeSyncButton />}
          </div>

          {channel.connectedCount === 0 && (
            <div className="uh-notice">
              <b>아직 연동된 판매 채널이 없습니다.</b>
              <span>스마트스토어·카페24·쿠팡 API를 연결하면 매출과 주문이 여기에 자동으로 쌓입니다.</span>
              {isFinance && <Link className="uh-btn sm dark" href="/channel-sales">채널 연동 설정</Link>}
            </div>
          )}

          <ul className="uh-ch-list">
            {channel.channels.map((c) => (
              <li key={c.key} className="uh-ch">
                <div className="uh-ch-info">
                  <span className="uh-ch-mark" aria-hidden="true">{c.label.slice(0, 1)}</span>
                  <div className="uh-ch-txt">
                    <b>{c.label}</b>
                    <span
                      className={`uh-pill${c.state === "connected" ? " good" : c.state === "error" ? " bad" : ""}`}
                      title={c.lastMessage ?? undefined}
                    >
                      {c.stateLabel}
                    </span>
                  </div>
                </div>
                <div className="uh-ch-nums">
                  <b>{c.monthRevenue != null ? won(c.monthRevenue) : "—"}</b>
                  <span>
                    {c.todayRevenue != null
                      ? `오늘 ${won(c.todayRevenue)}`
                      : c.linked ? "오늘 —" : "미연동"}
                  </span>
                </div>
              </li>
            ))}
          </ul>

          <p className="uh-card-foot">
            매일 06:50 자동 동기화 · 결제 금액(취소·반품 제외, VAT 포함) · 주문자 정보는 저장하지 않습니다.
          </p>
          {isFinance && <Link href="/channel-sales" className="uh-link">채널 매출 연동 자세히 보기 ›</Link>}
        </section>

        <section className="uh-card uh-task-card" aria-label="오늘 처리할 일">
          <div className="uh-card-head">
            <div>
              <h2 className="uh-h2">오늘 처리할 일</h2>
              <p className="uh-sub">{topText.trim() || "오늘·이번 주 마감"}</p>
            </div>
          </div>

          {due.top.length === 0 ? (
            <p className="uh-empty">오늘·이번 주 마감 항목이 없습니다.</p>
          ) : (
            <ol className="uh-task-list">
              {due.top.map((d, i) => {
                const late = d.due < today;
                return (
                  <li key={d.href + d.id}>
                    <Link href={d.href} className="uh-task">
                      <span className="uh-task-idx">{i + 1}</span>
                      <span className="uh-task-txt">
                        <b>{d.text}</b>
                        <small>{d.kind} · {d.due.slice(5).replace("-", ".")}</small>
                      </span>
                      <span className={`uh-pill${late ? " bad" : " warn"}`}>{dueLabel(d.due, today)}</span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          )}

          <div className="uh-approval-row">
            <div>
              <b>승인 대기 {pendingApprovals}건</b>
              <span>콘텐츠 검토 후 승인·반려 · 이번 주 마감 {due.dueSoon}건</span>
            </div>
            <Link href="/approvals" className="uh-link">승인 처리 ›</Link>
          </div>

          <details className="uh-archive">
            <summary>
              <span>오래된 지연 보관함</span>
              <b>{due.archivedCount}건</b>
              <small>30일 이상 지남 · 홈에서 접음</small>
            </summary>
            <div className="uh-archive-body">
              <p>30일 넘게 지난 지연 항목 {due.archivedCount}건은 홈 기본 화면에서 접어 두었습니다. 그 밖의 지연·예정 항목도 업무투두에서 확인하세요.</p>
              <Link href="/todos" className="uh-link">업무투두 열기 ›</Link>
            </div>
          </details>
        </section>
      </div>

      <section className="uh-quick-wrap" aria-label="빠른 이동">
        <div className="uh-sec-head">
          <h2 className="uh-h2">빠른 이동</h2>
        </div>
        <div className="uh-quick">
          {quickTabs.map((t) => (
            <Link key={t.href} href={t.href} className="uh-quick-card">
              <span className="uh-quick-lbl">{t.label}</span>
              <span className="uh-quick-desc">{QUICK_DESC[t.href] ?? ""}</span>
              {counts[t.href] ? <span className="uh-quick-n">{counts[t.href]}</span> : null}
            </Link>
          ))}
        </div>
      </section>

      <details className="uh-fold">
        <summary>
          <span>오늘 체크리스트</span>
          <small>{isCeo ? "대표 데일리 루틴" : "오늘의 루틴"} · {checklist.doneToday}/{checklist.totalToday} 완료</small>
        </summary>
        <div className="uh-fold-body">
          <DailyChecklist
            today={today}
            initialDone={checklist.initialDone}
            smartItems={checklist.smartItems}
            streak={checklist.streak}
            customItems={checklist.customItems}
            todayDow={checklist.todayDow}
            hiddenDailyKeys={checklist.hiddenDailyKeys}
            weekly={checklist.weekly}
            monthly={checklist.monthly}
            eveningNudge={checklist.eveningNudge}
            members={checklist.members}
            currentUserName={userName}
            baseGroups={checklist.baseGroups}
            title="오늘 체크리스트"
          />
        </div>
      </details>

      <details className="uh-fold">
        <summary>
          <span>전체 메뉴</span>
          <small>폴더 {menuCount}개</small>
        </summary>
        <div className="uh-fold-body">
          {isCeo && <div className="uh-fold-tools"><GlobalRestoreButton /></div>}
          <FolderCards
            groups={groups}
            counts={counts}
            pendingCount={pendingApprovals}
            initialFav={pref.favFolders}
            initialHidden={pref.hiddenFolders}
            initialOrder={pref.folderOrder}
            initialGroups={pref.folderGroupsMap}
          />
        </div>
      </details>

      <p className="uh-foot">운호컴퍼니 운영 플랫폼 · 채널 매출은 연동된 채널만 집계합니다</p>
    </div>
  );
}
