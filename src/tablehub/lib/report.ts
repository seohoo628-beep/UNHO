// 아침 리포트 문구(순수 함수).
import type { Reservation, StoreSettings, Tx } from "./types";
import { detectAlerts, man, summarize, targetStatus } from "./finance";
import { STORES, mergeSettings } from "./stores";
import { missingCloses } from "./close";

export function morningReport(i: { txs: Tx[]; settings: StoreSettings[]; reservations: Reservation[]; yesterday: string; today: string }): string {
  const names = Object.fromEntries(STORES.map((s) => [s.id, s.name]));
  const lines: string[] = [`[테이블허브] ${i.yesterday.slice(5).replace("-", "/")} 실적`];
  let total = 0;
  for (const s of STORES) {
    const sum = summarize({ txs: i.txs, fixed: [], from: i.yesterday, to: i.yesterday, storeIds: [s.id] });
    total += sum.sales;
    const st = mergeSettings(s.id, i.settings.find((x) => x.storeId === s.id));
    const tg = st?.dailyTarget ? targetStatus(i.txs, s.id, i.yesterday, st.dailyTarget) : null;
    lines.push(`${s.name} ${man(sum.sales)}원${tg ? ` (목표 ${tg.rate}%)` : ""}`);
  }
  lines.push(`합계 ${man(total)}원`);
  const alerts = detectAlerts(i.txs, i.settings, i.yesterday, names);
  if (alerts.length) lines.push("", "확인 필요", ...alerts.slice(0, 5).map((a) => `- ${a.text}`));
  const miss = missingCloses(i.txs, STORES.map((s) => s.id), i.today, 3);
  if (miss.length) lines.push("", "매출 미입력", ...miss.map((m) => `- ${names[m.storeId]}: ${m.dates.map((d) => d.slice(5).replace("-", "/")).join(", ")}`));
  const resv = i.reservations.filter((r) => r.date === i.today && r.status === "확정");
  lines.push("", `오늘 예약 ${resv.length}건 · ${resv.reduce((a, r) => a + (r.party || 0), 0)}명`);
  return lines.join("\n");
}
