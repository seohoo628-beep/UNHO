// 매출 분석에 올린 POS 엑셀 한 장을 보고 월별 종합인지 일자별 매출인지 머리글로 알아낸다(순수 함수).
//  · 월별 종합(년-월 + 실매출) → posmonth 기록
//  · 일자별 매출(일자·영업일 + 실매출 + 건수) → 장부 「매출」 tx 기록
import type { Grid } from "./importer";
import { isPosMonthGrid, parseFirstPosMonthly, type PosMonthParse } from "./posMonth";
import { isPosDailyGrid, parseFirstPosDaily, type PosDailyParse } from "./posDaily";

export type PosExcelParse =
  | { kind: "monthly"; parsed: PosMonthParse }
  | { kind: "daily"; parsed: PosDailyParse }
  | { kind: "unknown"; errors: string[] };

export const POS_EXCEL_UNKNOWN_ERROR =
  "FirstPOS 「월별종합」(년-월 · 실매출)도, 「일자별 매출」(일자 · 실매출 · 건수)도 아닙니다. 머리글 행을 확인해 주세요.";

/** 엑셀 표 → 종류(monthly | daily | unknown)와 파싱 결과. */
export function parsePosExcel(grid: Grid, opts: { baseYear?: number } = {}): PosExcelParse {
  if (isPosMonthGrid(grid)) return { kind: "monthly", parsed: parseFirstPosMonthly(grid) };
  if (isPosDailyGrid(grid)) return { kind: "daily", parsed: parseFirstPosDaily(grid, opts) };
  return { kind: "unknown", errors: [POS_EXCEL_UNKNOWN_ERROR] };
}
