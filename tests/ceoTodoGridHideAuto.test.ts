// 2026-12-28 대표 지시 검증:
//  1) '자동기획 콘텐츠 승인'(AI 자동발행) 비활성화 — 메뉴·진입 링크 제거, 직접 접속 안내, 크론 없음, DB 보존.
//  2) CEO 투두 — 모바일 3열 콤팩트 카드 격자(한 줄에 3개), 상세 모달/시트로 기능 이동.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { AUTO_CONTENT_PUBLISH_DISABLED } from "../src/lib/featureFlags";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

test("자동기획 콘텐츠 승인 비활성화: 플래그 ON · /approvals 직접 접속은 라이트톤 '사용 중지된 기능입니다'", () => {
  assert.equal(AUTO_CONTENT_PUBLISH_DISABLED, true);
  const page = src("../src/app/(app)/approvals/page.tsx");
  assert.ok(page.includes("AUTO_CONTENT_PUBLISH_DISABLED"));
  assert.ok(page.includes("사용 중지된 기능입니다"));
  assert.ok(page.includes('href="/hub"'));
  assert.ok(page.includes('import "../light.css"'));
  assert.ok(page.includes('className="lt"'));
  // DB 데이터(ai_outputs 등)는 삭제하지 않는다 — page/actions 에 delete/drop 없음
  const actions = src("../src/app/(app)/approvals/actions.ts");
  assert.ok(!/\.delete\(\)/.test(page), "승인 화면에서 DB 삭제 금지");
  assert.ok(!/DROP\s+TABLE/i.test(page + actions), "DROP TABLE 금지");
  // 다시 켜면 원래 승인 화면 코드가 그대로 동작한다(보존)
  assert.ok(page.includes("자동기획 콘텐츠 승인"));
  assert.ok(page.includes("ApprovalCard"));
});

test("자동기획 승인 진입 링크 제거: 홈·대시보드·체크리스트·메뉴 어디에도 /approvals 링크 없음", () => {
  const files = walk(new URL("../src", import.meta.url).pathname).filter(
    (f) => !f.includes("/(app)/approvals/") && !f.endsWith("lightChrome.ts") && !f.endsWith("featureFlags.ts")
  );
  const offenders: string[] = [];
  for (const f of files) {
    const body = readFileSync(f, "utf8");
    // 코드에서 링크·href 로 쓰이는 경우만(주석 제외)
    const code = body.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    if (/(href\s*=\s*["'{`]+|\bhref:\s*["'])\/approvals/.test(code)) offenders.push(f);
  }
  assert.deepEqual(offenders, [], "/approvals 진입 링크가 남아 있음");

  const hub = src("../src/app/(app)/hub/HomeView.tsx");
  assert.ok(!hub.includes("승인 대기"));
  assert.ok(!hub.includes("/approvals"));
  const hubPage = src("../src/app/(app)/hub/page.tsx");
  assert.ok(!hubPage.includes("sm_appr"));
  assert.ok(!hubPage.includes("/approvals"));
  assert.ok(!src("../src/app/(app)/dashboard/page.tsx").includes('href="/approvals"'));
  assert.ok(!src("../src/lib/dailyChecklist.ts").includes("ceo_approvals"));
  assert.ok(!src("../src/lib/folders.ts").includes("/approvals"));
});

test("자동기획 자동발행 크론·실행 차단: vercel.json 크론에 마케터/자동기획 없음 · API·액션 가드", () => {
  const vercel = JSON.parse(src("../vercel.json")) as { crons?: { path: string }[] };
  const paths = (vercel.crons ?? []).map((c) => c.path);
  assert.ok(!paths.some((p) => /marketer|approvals|auto-?plan|auto-?publish/i.test(p)), paths.join(","));
  const cron = src("../src/app/api/cron/marketer/route.ts");
  assert.ok(cron.includes("AUTO_CONTENT_PUBLISH_DISABLED"));
  const api = src("../src/app/api/agents/marketer/route.ts");
  assert.ok(api.includes("AUTO_CONTENT_PUBLISH_DISABLED") && api.includes("410"));
  const runApi = src("../src/app/api/agents/run/route.ts");
  assert.ok(runApi.includes('agent === "marketer" && AUTO_CONTENT_PUBLISH_DISABLED'));
  const actions = src("../src/app/(app)/approvals/actions.ts");
  assert.ok(actions.includes("AUTO_CONTENT_PUBLISH_DISABLED"));
  // MD·디자이너 승인(별도 /planning)은 계속 동작해야 한다
  assert.ok(actions.includes("export async function approveOutput"));
  assert.ok(actions.includes("export async function rejectOutput"));
});

test("CEO 투두 3열 카드: 모바일 repeat(3, minmax(0,1fr)) · 데스크톱 4~5열 · line-clamp · 라이트 톤 유지", () => {
  const css = src("../src/app/(app)/light.css");
  assert.ok(css.includes(".ceo-cards"));
  assert.ok(/\.ceo-cards\s*\{[^}]*repeat\(5,\s*minmax\(0,\s*1fr\)\)/.test(css), "데스크톱 5열");
  assert.ok(/@media\s*\(max-width:\s*1100px\)\s*\{\s*\.ceo-cards\s*\{[^}]*repeat\(4,\s*minmax\(0,\s*1fr\)\)/.test(css), "중간 4열");
  assert.ok(/@media\s*\(max-width:\s*820px\)\s*\{[\s\S]*?\.ceo-cards\s*\{[^}]*repeat\(3,\s*minmax\(0,\s*1fr\)\)/.test(css), "모바일 3열");
  assert.ok(css.includes("-webkit-line-clamp: 3"));
  // 기존 라이트 토큰 유지
  for (const v of ["#f6f3ee", "#fffdfa", "#8a6a3b"]) assert.ok(css.includes(v), v);

  const cli = src("../src/app/(app)/ceo-todos/CeoTodosClient.tsx");
  assert.ok(cli.includes('className="ceo-cards"'));
  assert.ok(cli.includes('className="card ceo-card"'));
  assert.ok(cli.includes("ceo-card-title"));
  assert.ok(cli.includes("ceo-card-foot"));
  assert.ok(cli.includes('role="dialog"'), "카드 탭 상세 모달");
  assert.ok(cli.includes("ceo-sheet"));
  assert.ok(cli.includes("ceo-sheet-ck"));
  // 기능 보존: 상세 시트에 체크리스트·수정·삭제·고정·이동·리마인드·기록·링크·파일
  for (const k of ["<CardChecklist", "setModal(detail)", "remove(detail.id)", "togglePin(detail.id)", "moveTop(detail.id)", "move(detail.id, \"up\")", "move(detail.id, \"down\")", "moveToReminder(detail.id)", "setHistTodo(detail)", "detail.link", "detail.files"]) {
    assert.ok(cli.includes(k), `상세 시트 기능 유지: ${k}`);
  }
  // 카드 탭 열기 + 체크박스는 카드에서 바로 토글
  assert.ok(cli.includes("onClick={() => setDetailId(i.id)}"));
  assert.ok(cli.includes("onChange={() => toggle(i.id)}"));
  // 예전처럼 카드 안에 체크리스트 입력창을 항상 펼쳐 두지 않는다
  const cardBlock = cli.slice(cli.indexOf('className="ceo-cards"'), cli.indexOf("완료 섹션"));
  assert.ok(!cardBlock.includes("<CardChecklist"), "콤팩트 카드에는 체크리스트 없음");
});
