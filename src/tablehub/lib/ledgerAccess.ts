// 장부(회계) 접근 규칙 — 화면(가드·메뉴·탭바)과 단위 테스트가 함께 쓰는 순수 함수.
// 2026-12-29 대표 지시: "테이블허브 장부는 대표 권한만 볼 수 있게 수정".
// 2026-12-31 대표 지시: 대표가 「장부 권한」을 따로 켜 준 매니저(ledgerGrant)는 그 계정에 배정된 매장의 장부를 본다.
// - 대표 role 은 owner(매장 대표) · master(플랫폼 대표/마스터) 두 가지다.
// - 장부 권한을 받지 않은 매니저(manager) · 직원(staff) · 게스트(guest)는 장부 화면·메뉴·데이터(서버 thBootstrap/thSave 등)에 접근하지 못한다.
// - 로그인 전 체험 모드(demo)는 예시(샘플) 데이터로만 동작하므로 실제 장부가 아니다 → 화면 체험은 허용한다.
import { canOf, type Role } from "./types";

export const LEDGER_DENIED_MSG = "대표 권한만 열람할 수 있습니다.";
export const LEDGER_DENIED_SUB = "장부·손익·매출 분석은 대표(원장) 권한 계정만 열람·수정할 수 있습니다. 대표 계정으로 로그인해 주세요.";

/** 장부로 묶여 대표 권한만 여는 화면 경로. */
export const LEDGER_ROUTES = ["/tablehub/ledger", "/tablehub/pnl", "/tablehub/report", "/tablehub/analysis"] as const;

/** 이 역할이 장부(회계)를 볼 수 있는지 — owner·master, 또는 장부 권한을 따로 받은 매니저. */
export function roleCanViewLedger(role: Role | string | null | undefined, ledgerGrant?: boolean): boolean {
  return !!canOf((role || "guest") as Role, ledgerGrant).ledger;
}

/** 화면 기준 장부 허용 여부. 체험 모드(demo)는 예시 데이터라 허용한다. */
export function canViewLedger(role: Role | string | null | undefined, mode?: string | null, ledgerGrant?: boolean): boolean {
  if (mode === "demo") return true;
  return roleCanViewLedger(role, ledgerGrant);
}

/** 경로가 장부 전용 화면(/tablehub/ledger · /pnl · /report · /analysis)인지. 하위 경로 포함. */
export function isLedgerRoute(path: string): boolean {
  const p = String(path || "").split("?")[0];
  return LEDGER_ROUTES.some((r) => p === r || p.startsWith(`${r}/`));
}
