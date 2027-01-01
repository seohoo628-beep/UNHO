# -*- coding: utf-8 -*-
"""sync_firstpos.py 메뉴별 판매(menu) 날짜별 변환 단위 테스트.

실행:  python -m unittest discover -s scripts/firstpos-sync -p "test_*.py"
배경: 상품별(000029) 표는 행에 날짜가 없는 '기간 합계'다. 예전에는 7일 조회 결과를
무조건 오늘 날짜로 채워 보내, 날짜마다 7일 합계가 하루 실적으로 저장됐다(최근 7일 7~8배 과대).
"""
import datetime as dt
import importlib.util
import unittest
from pathlib import Path

_MOD_PATH = Path(__file__).resolve().parent / "sync_firstpos.py"
_spec = importlib.util.spec_from_file_location("sync_firstpos", _MOD_PATH)
sync = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(sync)


def row(name, qty, sales, **extra):
    r = {"PROD_NM": name, "TOT_SALE_QTY": qty, "DCM_SALE_AMT": sales}
    r.update(extra)
    return r


class ConvertMenuDateTest(unittest.TestCase):
    def test_rows_without_date_use_queried_day_not_today(self):
        """날짜 컬럼이 없는 행은 조회한 그 날(default_date)로 채운다 — 오늘 날짜가 아니다."""
        out = sync._convert_ibsheet_menu([row("생삼겹150g", 71, 12393000)], default_date="2026-12-28")
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]["date"], "2026-12-28")
        self.assertEqual(out[0]["menuName"], "생삼겹150g")
        self.assertEqual(out[0]["qty"], 71)
        self.assertEqual(out[0]["sales"], 12393000)

    def test_rows_with_sale_date_keep_their_own_date(self):
        out = sync._convert_ibsheet_menu([row("참이슬", 4, 24000, SALE_DATE="20261227")], default_date="2026-12-28")
        self.assertEqual([x["date"] for x in out], ["2026-12-27"])

    def test_same_menu_twice_in_a_day_is_summed(self):
        out = sync._convert_ibsheet_menu(
            [row("참이슬", 4, 24000), row("참이슬", 2, 12000), row("합계", 6, 36000)],
            default_date="2026-12-28",
        )
        self.assertEqual(out, [{"date": "2026-12-28", "menuName": "참이슬", "qty": 6, "sales": 36000}])

    def test_zero_qty_and_zero_sales_row_is_dropped(self):
        out = sync._convert_ibsheet_menu([row("빈메뉴", 0, 0)], default_date="2026-12-28")
        self.assertEqual(out, [])


class MenuByDayTest(unittest.TestCase):
    def test_menu_days_oldest_to_today_inclusive(self):
        days = sync.menu_days(dt.date(2027, 1, 1), 2)
        self.assertEqual(days, ["2026-12-30", "2026-12-31", "2027-01-01"])
        self.assertEqual(sync.menu_days(dt.date(2027, 1, 1), 0), ["2027-01-01"])

    def test_each_day_gets_its_own_record(self):
        """같은 메뉴가 날마다 따로 저장된다 — 하루치가 다른 날로 섞이지 않는다."""
        per_day = [
            ("2026-12-30", [row("참이슬", 40, 240000), row("카스", 20, 115000)]),
            ("2026-12-31", [row("참이슬", 30, 180000)]),
        ]
        out = sync.convert_menu_by_day(per_day)
        self.assertEqual([(r["date"], r["menuName"], r["qty"]) for r in out], [
            ("2026-12-30", "참이슬", 40),
            ("2026-12-30", "카스", 20),
            ("2026-12-31", "참이슬", 30),
        ])
        # 7일 합계를 오늘 하루로 몰아넣지 않는다: 날짜별 합 = 그날 조회값 그대로
        self.assertEqual(sum(r["sales"] for r in out if r["date"] == "2026-12-30"), 355000)
        self.assertEqual(sum(r["sales"] for r in out if r["date"] == "2026-12-31"), 180000)

    def test_rows_with_own_date_are_merged_across_chunks(self):
        per_day = [
            ("2026-12-30", [row("참이슬", 10, 60000, SALE_DATE="20261230")]),
            ("2026-12-31", [row("참이슬", 5, 30000, SALE_DATE="20261230")]),
        ]
        out = sync.convert_menu_by_day(per_day)
        self.assertEqual(len(out), 1)
        self.assertEqual((out[0]["date"], out[0]["qty"], out[0]["sales"]), ("2026-12-30", 15, 90000))

    def test_empty_day_produces_no_record(self):
        out = sync.convert_menu_by_day([("2026-12-30", []), ("2026-12-31", [row("참이슬", 1, 6000)])])
        self.assertEqual([r["date"] for r in out], ["2026-12-31"])


class UnfilteredGuardTest(unittest.TestCase):
    def test_identical_days_mean_date_filter_did_not_apply(self):
        same = [row("참이슬", 40, 240000), row("카스", 20, 115000)]
        per_day = [("2026-12-30", sync._convert_ibsheet_menu(same, default_date="2026-12-30")),
                   ("2026-12-31", sync._convert_ibsheet_menu(same, default_date="2026-12-31"))]
        self.assertTrue(sync.menu_days_look_unfiltered(per_day))

    def test_different_days_pass(self):
        per_day = [
            ("2026-12-30", sync._convert_ibsheet_menu([row("참이슬", 40, 240000)], default_date="2026-12-30")),
            ("2026-12-31", sync._convert_ibsheet_menu([row("참이슬", 30, 180000)], default_date="2026-12-31")),
        ]
        self.assertFalse(sync.menu_days_look_unfiltered(per_day))

    def test_single_day_or_empty_days_are_not_flagged(self):
        one = sync._convert_ibsheet_menu([row("참이슬", 40, 240000)], default_date="2026-12-31")
        self.assertFalse(sync.menu_days_look_unfiltered([("2026-12-31", one)]))
        # 판매가 0인 날(빈 목록)은 표본이 아니므로, 나머지 하루만으로는 의심하지 않는다
        self.assertFalse(sync.menu_days_look_unfiltered([("2026-12-30", []), ("2026-12-31", one)]))
        # 쉬는 날 사이에 같은 값이 둘이면 의심한다
        self.assertTrue(sync.menu_days_look_unfiltered([
            ("2026-12-29", one), ("2026-12-30", []), ("2026-12-31", one),
        ]))


if __name__ == "__main__":
    unittest.main()
