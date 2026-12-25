// FirstPOS '매출관리 → 월별종합' 엑셀 → 테이블허브 posmonth(월별 종합 매출) 레코드.
// 사용:
//   npx tsx scripts/import-firstpos-monthly.ts <엑셀.xlsx> --store daewoon
//   npx tsx scripts/import-firstpos-monthly.ts <엑셀.xlsx> --store daewoon --json out.json
//   npx tsx scripts/import-firstpos-monthly.ts <엑셀.xlsx> --store daewoon --post https://unho.vercel.app/tablehub/api/pos --key thp_daewoon_...
// --post 는 매장 포스 연동 키(설정 → 포스 연동)로 POST /tablehub/api/pos 에 { monthly: [...] } 를 보낸다.
// 같은 달을 다시 보내면 덮어쓴다(중복 없음). 일별 매출(tx)과는 섞이지 않는다.
import { readFileSync, writeFileSync } from "node:fs";
import * as XLSX from "xlsx";
import { buildPosMonthRecords, discountRate, parseFirstPosMonthly, payGap } from "../src/tablehub/lib/posMonth";
import type { Grid } from "../src/tablehub/lib/importer";
import type { StoreId } from "../src/tablehub/lib/types";

const STORES: StoreId[] = ["black", "daewoon", "saebyeok", "matignon"];

function arg(name: string, fallback = ""): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const won = (n: number) => Math.round(n).toLocaleString("ko-KR");

async function main() {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--") && /\.(xlsx|xls)$/i.test(a));
  if (!file) {
    console.error("사용법: npx tsx scripts/import-firstpos-monthly.ts <엑셀.xlsx> --store daewoon [--json out.json | --post <url> --key <연동키>]");
    process.exit(2);
  }
  const store = arg("store", "daewoon") as StoreId;
  if (!STORES.includes(store)) { console.error(`--store 는 ${STORES.join(" | ")} 중 하나여야 합니다.`); process.exit(2); }

  const wb = XLSX.read(readFileSync(file), { type: "buffer", cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const grid = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" }) as Grid;
  const parsed = parseFirstPosMonthly(grid);

  console.log(`[FirstPOS 월별종합] ${file} · ${parsed.months.length}개월 · 매장 ${store}`);
  for (const m of parsed.months) {
    console.log(`  ${m.month}  영업 ${String(m.businessDays).padStart(2)}일  실매출 ${won(m.net).padStart(12)}원  ${String(m.count).padStart(4)}건  객단가 ${won(m.avgTicket).padStart(7)}원  할인율 ${discountRate(m)}%${payGap(m) ? `  ※ 결제 차이 ${won(payGap(m))}원` : ""}`);
  }
  const t = parsed.totals;
  console.log(`  합계    영업 ${t.businessDays}일  총매출 ${won(t.gross)}원  할인 ${won(t.discount)}원  실매출 ${won(t.net)}원  ${t.count}건  객단가 ${won(t.avgTicket)}원`);
  if (parsed.warnings.length) console.log(`\n확인: \n- ${parsed.warnings.join("\n- ")}`);
  if (parsed.errors.length) { console.error(`\n오류: \n- ${parsed.errors.join("\n- ")}`); if (!parsed.months.length) process.exit(1); }

  const records = buildPosMonthRecords(store, parsed.months);
  const out = arg("json");
  if (out) { writeFileSync(out, JSON.stringify(records, null, 2) + "\n"); console.log(`\n저장할 레코드 ${records.length}개 → ${out}`); }

  const post = arg("post");
  if (post) {
    const key = arg("key") || process.env.TABLEHUB_POS_KEY || "";
    if (!key) { console.error("--post 에는 --key <매장 포스 연동 키> 가 필요합니다."); process.exit(2); }
    const res = await fetch(post, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "X-Pos-Vendor": "firstpos" }, body: JSON.stringify({ monthly: parsed.months }) });
    const body = await res.text();
    console.log(`\nPOST ${post} → HTTP ${res.status} ${body}`);
    if (!res.ok) process.exit(1);
  }
  if (!out && !post) console.log("\n(저장하려면 --json <파일> 또는 --post <주소> --key <연동키> 를 붙이세요. 아무것도 저장하지 않았습니다.)");
}

main().catch((e) => { console.error(e); process.exit(1); });
