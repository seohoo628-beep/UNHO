#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""테이블허브 POS 자동 동기화 — FirstPOS(퍼스트포스) 매출 엑셀 → POST /tablehub/api/pos/sync

매장/사무실 PC(한국 IP)에서만 asp.firstpos.co.kr 에 접속되므로 이 PC에서 돌린다.
  · 계정·비밀번호·토큰은 이 폴더의 `.env` 에서만 읽는다(코드·저장소에 적지 않는다).
  · 엑셀을 읽어 daily(일별) · monthly(월별 종합) · menu(메뉴별 판매) · hourly(시간대별 매출) 모드로 나눠 보낸다.
  · 같은 파일·같은 날을 다시 보내도 서버가 덮어쓰므로 중복이 생기지 않는다.

쓰는 법
  python sync_firstpos.py                 # inbox 폴더의 엑셀 처리 (+ FIRSTPOS_USE_BROWSER=1 이면 ASP 에서 내려받기)
  python sync_firstpos.py --from-file a.xlsx --dry-run   # 보내지 않고 읽은 결과만 확인
  python sync_firstpos.py --probe         # ASP 로그인 후 메뉴 링크를 probe/ 에 저장(보고서 주소 설정용)
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import sys
import time
import traceback
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ENV_FILE = ROOT / ".env"
INBOX = ROOT / "inbox"
DONE_DIR = INBOX / "done"
LOG_DIR = ROOT / "logs"
STATE_FILE = ROOT / "state.json"
SYNC_PATH = "/tablehub/api/pos/sync"

CHUNK = {"daily": 180, "monthly": 24, "menu": 500, "hourly": 500}  # 한 요청에 보내는 기록 수(서버 상한: 500 / 36 / 3000 / 2000)


# ── 설정(.env) ──────────────────────────────────────────────

def load_env(path: Path = ENV_FILE) -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, v = s.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def env(key: str, default: str = "") -> str:
    return (os.environ.get(key) or default).strip()


def env_bool(key: str, default: bool = False) -> bool:
    v = env(key)
    if not v:
        return default
    return v.lower() in ("1", "true", "yes", "y", "on")


# ── 로그 ────────────────────────────────────────────────────

class Logger:
    def __init__(self, quiet: bool = False):
        self.quiet = quiet
        LOG_DIR.mkdir(exist_ok=True)
        self.path = LOG_DIR / f"sync-{dt.date.today():%Y%m%d}.log"

    def __call__(self, msg: str) -> None:
        line = f"[{dt.datetime.now():%Y-%m-%d %H:%M:%S}] {msg}"
        if not self.quiet:
            print(line, flush=True)
        try:
            with self.path.open("a", encoding="utf-8") as f:
                f.write(line + "\n")
        except OSError:
            pass


# ── 엑셀 읽기 ───────────────────────────────────────────────

def read_grid(path: Path):
    try:
        from openpyxl import load_workbook
    except ImportError:  # pragma: no cover
        raise SystemExit("openpyxl 이 없습니다. 먼저 `pip install -r requirements.txt` 를 실행해 주세요.")
    wb = load_workbook(path, data_only=True)
    try:
        ws = wb[wb.sheetnames[0]]
        return [list(r) for r in ws.iter_rows(values_only=True)]
    finally:
        wb.close()


def hnorm(v) -> str:
    return re.sub(r"[^0-9a-z가-힣]", "", str("" if v is None else v)).lower()


def hwon(v) -> int:
    """'1,234,567원' · '(5,000)' · 1234.0 → 정수 원."""
    if v is None or v == "":
        return 0
    if isinstance(v, bool):
        return 0
    if isinstance(v, (int, float)):
        try:
            if v != v:  # NaN
                return 0
            return int(round(float(v)))
        except (OverflowError, ValueError):
            return 0
    s = str(v).strip()
    if not s:
        return 0
    neg = (s.startswith("(") and s.endswith(")")) or s[:1] in "-−▲△"
    digits = re.sub(r"[^0-9.]", "", s)
    try:
        n = float(digits)
    except ValueError:
        return 0
    return int(round(-n if neg else n))


DATE_RE = re.compile(r"(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?")
DATE_COMPACT_RE = re.compile(r"^(\d{4})(\d{2})(\d{2})$")
DATE_MD_RE = re.compile(r"^(\d{1,2})\s*[-./]\s*(\d{1,2})$")


def parse_date(v, base_year: int | None = None) -> str | None:
    """여러 날짜 표기 → 'YYYY-MM-DD'. 못 읽으면 None."""
    if v is None:
        return None
    if isinstance(v, dt.datetime):
        return v.date().isoformat()
    if isinstance(v, dt.date):
        return v.isoformat()
    s = str(v).strip()
    if not s:
        return None
    m = DATE_RE.search(s)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    else:
        m2 = DATE_COMPACT_RE.match(s)
        m3 = DATE_MD_RE.match(s)
        if m2:
            y, mo, d = int(m2.group(1)), int(m2.group(2)), int(m2.group(3))
        elif m3:
            y = base_year or dt.date.today().year
            mo, d = int(m3.group(1)), int(m3.group(2))
        else:
            return None
    try:
        return dt.date(y, mo, d).isoformat()
    except ValueError:
        return None


def parse_month(v) -> str | None:
    """'2026-01' · '2026.1' · '202601' · '2026년 12월' · 날짜 → 'YYYY-MM'."""
    if v is None:
        return None
    if isinstance(v, (dt.datetime, dt.date)):
        return f"{v.year:04d}-{v.month:02d}"
    s = str(v).strip()
    m = re.match(r"^(\d{4})\s*[-./년]\s*(\d{1,2})\s*월?$", s) or re.match(r"^(\d{4})(\d{2})$", s)
    if not m:
        d = parse_date(s)
        return d[:7] if d else None
    y, mo = int(m.group(1)), int(m.group(2))
    if not (2000 <= y <= 2100 and 1 <= mo <= 12):
        return None
    return f"{y:04d}-{mo:02d}"


def labels_of(grid, r: int) -> list[str]:
    """머리글 행 r 의 열 이름. 두 줄 머리글이면 아래 줄을 우선하고 비면 위 줄(그룹 이름)을 쓴다."""
    row = grid[r] if 0 <= r < len(grid) and grid[r] else []
    above = grid[r - 1] if 0 < r <= len(grid) and grid[r - 1] else []
    width = max(len(row), len(above))
    out = []
    for c in range(width):
        cur = hnorm(row[c]) if c < len(row) else ""
        up = hnorm(above[c]) if c < len(above) else ""
        out.append(cur or up)
    return out


def find_col(labels: list[str], wants: list[str], used: set[int] | None = None) -> int | None:
    for w in wants:
        ww = hnorm(w)
        for i, l in enumerate(labels):
            if l and l == ww and (not used or i not in used):
                return i
    for w in wants:
        ww = hnorm(w)
        if len(ww) < 2:
            continue
        for i, l in enumerate(labels):
            if l and (not used or i not in used) and (ww in l or l in ww) and abs(len(l) - len(ww)) <= 4:
                return i
    return None


def map_cols(labels: list[str], spec) -> dict[str, int]:
    used: set[int] = set()
    out: dict[str, int] = {}
    for key, wants in spec:
        idx = find_col(labels, wants, used)
        if idx is not None:
            out[key] = idx
            used.add(idx)
    return out


def cell(row: list, idx: int | None):
    if idx is None or idx >= len(row):
        return None
    return row[idx]


TOTAL_RE = re.compile(r"^(합계|총계|소계|총합계|total)", re.I)


# ── 월별 종합 (mode: monthly) ───────────────────────────────

MONTHLY_SPEC = [
    ("month", ["년-월", "년월", "귀속월", "월"]),
    ("businessDays", ["일수", "영업일수"]),
    ("grossSales", ["총매출"]),
    ("discount", ["총할인"]),
    ("netSales", ["실매출"]),
    ("receipts", ["영수건수"]),
    ("avgTicket", ["영수단가", "객단가"]),
    ("supply", ["가액", "공급가액"]),
    ("vat", ["부가세"]),
    ("payTotal", ["결제합계"]),
    ("cash", ["단순현금"]),
    ("cashReceipt", ["현금영수", "현금영수증"]),
    ("card", ["신용카드+현금IC", "신용카드현금IC", "신용카드"]),
    ("other", ["기타"]),
    ("hall", ["일반"]),
    ("delivery", ["배달"]),
    ("takeout", ["포장"]),
]


def parse_monthly(grid) -> list[dict] | None:
    for r in range(min(15, len(grid))):
        labels = labels_of(grid, r)
        has_net = "실매출" in labels or ("총매출" in labels and "총할인" in labels)
        has_month = any(l in ("년월", "귀속월", "월") or l.endswith("년월") for l in labels)
        if not (has_net and has_month):
            continue
        cols = map_cols(labels, MONTHLY_SPEC)
        if "month" not in cols or "netSales" not in cols:
            continue
        out: list[dict] = []
        seen: set[str] = set()
        for row in grid[r + 1:]:
            if not row or not any(str(c or "").strip() for c in row):
                continue
            first = next((str(c).strip() for c in row if str(c or "").strip()), "")
            if TOTAL_RE.match(first):
                continue
            month = parse_month(cell(row, cols.get("month")))
            if not month or month in seen:
                continue
            net = hwon(cell(row, cols.get("netSales")))
            if net <= 0:
                continue
            seen.add(month)
            discount = hwon(cell(row, cols.get("discount")))
            gross = hwon(cell(row, cols.get("grossSales"))) or net + discount
            out.append({
                "year": int(month[:4]), "month": month,
                "businessDays": hwon(cell(row, cols.get("businessDays"))),
                "grossSales": gross, "discount": discount, "netSales": net,
                "receipts": hwon(cell(row, cols.get("receipts"))),
                "supply": hwon(cell(row, cols.get("supply"))), "vat": hwon(cell(row, cols.get("vat"))),
                "payTotal": hwon(cell(row, cols.get("payTotal"))),
                "cash": hwon(cell(row, cols.get("cash"))), "cashReceipt": hwon(cell(row, cols.get("cashReceipt"))),
                "card": hwon(cell(row, cols.get("card"))), "other": hwon(cell(row, cols.get("other"))),
                "hall": hwon(cell(row, cols.get("hall"))), "takeout": hwon(cell(row, cols.get("takeout"))),
                "delivery": hwon(cell(row, cols.get("delivery"))),
            })
        if out:
            return out
    return None


# ── 일별 매출 (mode: daily) ─────────────────────────────────

DAILY_SPEC = [
    ("date", ["일자", "날짜", "거래일", "거래일자", "매출일자", "매출일", "일시", "영업일"]),
    ("netSales", ["실매출", "매출합계", "매출액", "순매출", "합계"]),
    ("grossSales", ["총매출"]),
    ("discount", ["총할인", "할인"]),
    ("receipts", ["영수건수", "건수"]),
    ("card", ["신용카드+현금IC", "신용카드현금IC", "신용카드", "카드"]),
    ("cash", ["단순현금", "현금"]),
    ("other", ["기타"]),
    ("hall", ["일반"]),
    ("takeout", ["포장"]),
    ("delivery", ["배달"]),
]


def parse_daily(grid, base_year: int | None) -> list[dict] | None:
    for r in range(min(15, len(grid))):
        labels = labels_of(grid, r)
        cols = map_cols(labels, DAILY_SPEC)
        if "date" not in cols or "netSales" not in cols:
            continue
        out: list[dict] = []
        seen: set[str] = set()
        for row in grid[r + 1:]:
            if not row or not any(str(c or "").strip() for c in row):
                continue
            first = next((str(c).strip() for c in row if str(c or "").strip()), "")
            if TOTAL_RE.match(first):
                continue
            date = parse_date(cell(row, cols["date"]), base_year)
            if not date or date in seen:
                continue
            discount = hwon(cell(row, cols.get("discount")))
            gross = hwon(cell(row, cols.get("grossSales")))
            net = hwon(cell(row, cols.get("netSales")))
            if net <= 0 and gross > 0:
                net = gross - discount
            if net <= 0:
                continue
            seen.add(date)
            rec = {
                "date": date, "netSales": net, "grossSales": gross or net + discount, "discount": discount,
                "receipts": hwon(cell(row, cols.get("receipts"))),
                "card": hwon(cell(row, cols.get("card"))),
                "cash": hwon(cell(row, cols.get("cash"))),
                "other": hwon(cell(row, cols.get("other"))),
            }
            if any(k in cols for k in ("hall", "takeout", "delivery")):
                rec["channel"] = {
                    "hall": hwon(cell(row, cols.get("hall"))),
                    "takeout": hwon(cell(row, cols.get("takeout"))),
                    "delivery": hwon(cell(row, cols.get("delivery"))),
                }
            out.append(rec)
        if out:
            return out
    return None


# ── 메뉴별 판매 (mode: menu) ────────────────────────────────

MENU_SPEC = [
    ("menuName", ["메뉴명", "메뉴", "상품명", "품목명", "제품명", "메뉴이름"]),
    ("qty", ["수량", "판매수량", "수량합계"]),
    ("sales", ["매출액", "판매금액", "매출금액", "금액", "매출"]),
    ("date", ["일자", "날짜", "거래일", "매출일자", "매출일"]),
]


def date_from_name(name: str) -> str | None:
    m = re.search(r"(\d{4})[-_.]?(\d{2})[-_.]?(\d{2})", name)
    if not m:
        return None
    try:
        return dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3))).isoformat()
    except ValueError:
        return None


def parse_menu(grid, default_date: str) -> list[dict] | None:
    for r in range(min(15, len(grid))):
        labels = labels_of(grid, r)
        cols = map_cols(labels, MENU_SPEC)
        if "menuName" not in cols or "qty" not in cols:
            continue
        merged: dict[tuple[str, str], dict] = {}
        for row in grid[r + 1:]:
            if not row or not any(str(c or "").strip() for c in row):
                continue
            menu = str(cell(row, cols["menuName"]) or "").strip().replace("\n", " ")[:80]
            if not menu or TOTAL_RE.match(menu):
                continue
            date = parse_date(cell(row, cols.get("date"))) or default_date
            qty = hwon(cell(row, cols["qty"]))
            sales = hwon(cell(row, cols.get("sales")))
            if qty <= 0:
                continue
            key = (date, menu)
            cur = merged.get(key)
            if cur:
                cur["qty"] += qty
                cur["sales"] += sales
            else:
                merged[key] = {"date": date, "menuName": menu, "qty": qty, "sales": sales}
        if merged:
            return [merged[k] for k in sorted(merged)]
    return None


# ── 시간대별 매출 (mode: hourly) ─────────────────────────────
# FirstPOS 당일매출상세현황(000183 · /sale/sale/day_detail010.do)의 영수증별 시각, 또는
# 모바일 시간대별 매출(mob_sale_time010.do) 표를 0~23시 합계로 묶는다.

HOURLY_SPEC = [
    ("date", ["일자", "날짜", "거래일", "매출일자", "매출일"]),
    ("hour", ["시간대", "시간", "시각", "시간별", "타임"]),
    ("grossSales", ["총매출"]),
    ("netSales", ["실매출", "매출액", "매출합계", "매출", "합계"]),
    ("discount", ["총할인", "할인"]),
    ("count", ["영수건수", "건수", "수량"]),
]


def _hour_of(v) -> int | None:
    """'18' · '18시' · '18:32' · '1832' · '오후 6시' → 0~23. 못 읽으면 None."""
    if v is None or v == "" or isinstance(v, bool):
        return None
    s = str(v).strip()
    if not s:
        return None
    m = re.match(r"^(오전|오후)?\s*(\d{1,2})\s*(?:[:시]|$)", s)
    if m:
        h = int(m.group(2))
        if m.group(1) == "오후" and h < 12:
            h += 12
        if m.group(1) == "오전" and h == 12:
            h = 0
        return h if 0 <= h <= 23 else None
    if re.fullmatch(r"\d{3,4}(\.0)?", s):
        h = int(float(s)) // 100
        return h if 0 <= h <= 23 else None
    return None


def _has_hour_label(labels: list[str]) -> bool:
    for l in labels:
        if l and ("시간" in l or l in ("시각", "시", "타임", "hour", "hourly")):
            return True
    return False


def parse_hourly(grid, default_date: str, base_year: int | None) -> list[dict] | None:
    """시간대별 매출 엑셀(시간대·매출액·건수 …) → [{date, hour, netSales, count}] 시간대 합계."""
    for r in range(min(15, len(grid))):
        labels = labels_of(grid, r)
        if not _has_hour_label(labels):
            continue
        cols = map_cols(labels, HOURLY_SPEC)
        if "hour" not in cols or ("netSales" not in cols and "grossSales" not in cols):
            continue
        merged: dict[tuple[str, int], dict] = {}
        for row in grid[r + 1:]:
            if not row or not any(str(c or "").strip() for c in row):
                continue
            first = next((str(c).strip() for c in row if str(c or "").strip()), "")
            if TOTAL_RE.match(first):
                continue
            hour = _hour_of(cell(row, cols.get("hour")))
            if hour is None:
                continue
            date = parse_date(cell(row, cols.get("date")), base_year) or default_date
            net = hwon(cell(row, cols.get("netSales")))
            disc = hwon(cell(row, cols.get("discount")))
            gross = hwon(cell(row, cols.get("grossSales")))
            if net <= 0 and gross > 0:
                net = gross - disc
            cnt = hwon(cell(row, cols.get("count")))
            if net <= 0 and cnt <= 0:
                continue
            key = (date, hour)
            cur = merged.get(key)
            if cur is None:
                cur = {"date": date, "hour": hour, "netSales": 0, "count": 0}
                merged[key] = cur
            cur["netSales"] += net
            cur["count"] += cnt
            if gross > 0:
                cur["grossSales"] = cur.get("grossSales", 0) + gross
            if disc:
                cur["discount"] = cur.get("discount", 0) + disc
        if merged:
            return [merged[k] for k in sorted(merged)]
    return None


def reports_of(grid, default_date: str, base_year: int | None) -> list[tuple[str, list[dict]]]:
    """표 머리글을 보고 월별 → 메뉴별 → 시간대별 → 일별 순으로 판별한다."""
    monthly = parse_monthly(grid)
    if monthly:
        return [("monthly", monthly)]
    menu = parse_menu(grid, default_date)
    if menu:
        return [("menu", menu)]
    hourly = parse_hourly(grid, default_date, base_year)
    if hourly:
        return [("hourly", hourly)]
    daily = parse_daily(grid, base_year)
    if daily:
        return [("daily", daily)]
    return []


# ── 테이블허브 API 전송 ─────────────────────────────────────

def http_post_json(url: str, token: str, body: dict):
    data = json.dumps(body, ensure_ascii=False).encode("utf-8")
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json; charset=utf-8",
        "X-Pos-Vendor": "firstpos",
        "User-Agent": "tablehub-firstpos-sync/1.0",
    }
    try:
        import requests  # 있으면 requests
        r = requests.post(url, data=data, headers=headers, timeout=90)
        return r.status_code, r.text
    except ImportError:
        req = urllib.request.Request(url, data=data, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=90) as res:
                return res.status, res.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode("utf-8", "replace")


def sync_url() -> str:
    full = env("TABLEHUB_SYNC_URL")
    if full:
        return full
    base = env("TABLEHUB_API_URL", "https://unho.vercel.app").rstrip("/")
    return base + SYNC_PATH


def post_records(mode: str, records: list[dict], token: str, store: str, log: Logger, extra: dict | None = None) -> dict:
    url = sync_url()
    saved = failed = 0
    errors: list[str] = []
    for i in range(0, len(records), CHUNK.get(mode, 200)):
        chunk = records[i:i + CHUNK.get(mode, 200)]
        body: dict = {"mode": mode, "records": chunk}
        if store:
            body["store"] = store
        if i == 0 and extra:
            # extra(menu 의 dates)는 첫 요청에만 싣는다 — 서버는 dates 를 받으면 그 날짜의 기존 줄을 지우고 새로 쓴다.
            body.update(extra)
        status, text = http_post_json(url, token, body)
        try:
            res = json.loads(text)
        except ValueError:
            res = {"ok": False, "error": text[:300]}
        saved += int(res.get("saved") or 0)
        failed += int(res.get("failed") or 0)
        errors.extend(res.get("errors") or [])
        brief = {k: res.get(k) for k in ("ok", "mode", "store", "saved", "failed") if k in res}
        log(f"[{mode}] {len(chunk)}건 전송 → HTTP {status} {json.dumps(brief, ensure_ascii=False)}")
        if not res.get("ok") and res.get("error"):
            log(f"  오류: {res['error']}")
        if status >= 400 and not res.get("saved"):
            errors.append(str(res.get("error") or f"HTTP {status}"))
    for e in errors[:10]:
        log(f"  · {e}")
    return {"saved": saved, "failed": failed, "errors": errors, "ok": failed == 0 and not any("HTTP" in e for e in errors)}


# ── FirstPOS ASP 브라우저 자동 다운로드(선택) ───────────────

def _first_visible(page, selectors: list[str]):
    for sel in selectors:
        try:
            loc = page.locator(sel)
            if loc.count() > 0 and loc.first.is_visible():
                return loc.first
        except Exception:
            continue
    return None


def _asp_login(page, log: Logger) -> bool:
    asp = env("FIRSTPOS_ASP_URL", "https://asp.firstpos.co.kr")
    login_id = env("FIRSTPOS_LOGIN_ID")
    login_pw = env("FIRSTPOS_LOGIN_PW")
    if not login_id or not login_pw:
        log("FIRSTPOS_LOGIN_ID · FIRSTPOS_LOGIN_PW 가 비어 있어 로그인하지 못했습니다.")
        return False
    page.goto(asp, wait_until="domcontentloaded", timeout=60000)
    page.wait_for_timeout(1500)
    id_box = _first_visible(page, [
        'input[name*="id" i]', 'input[id*="id" i]', 'input[name*="user" i]', 'input[id*="user" i]',
        'input[placeholder*="아이디"]', 'input[type="text"]',
    ])
    pw_box = _first_visible(page, ['input[type="password"]'])
    if not id_box or not pw_box:
        log("로그인 입력 칸을 찾지 못했습니다. FIRSTPOS_ASP_URL 이 로그인 화면인지 확인해 주세요.")
        return False
    id_box.fill(login_id)
    pw_box.fill(login_pw)
    try:
        pw_box.press("Enter")
    except Exception:
        pass
    page.wait_for_timeout(2000)
    # 로그인 버튼을 못 찾았거나 Enter 가 먹지 않으면 버튼 클릭
    if page.locator('input[type="password"]').count() > 0 and page.locator('input[type="password"]').first.is_visible():
        btn = _first_visible(page, ['button:has-text("로그인")', 'input[type="submit"]', 'a:has-text("로그인")', 'button[type="submit"]'])
        if btn:
            try:
                btn.click()
                page.wait_for_timeout(2000)
            except Exception:
                pass
    page.wait_for_load_state("load", timeout=30000)
    page.wait_for_timeout(800)
    if page.locator('input[type="password"]').count() > 0 and page.locator('input[type="password"]').first.is_visible():
        log("로그인 실패 — 아이디·비밀번호를 확인해 주세요.")
        return False
    log(f"FirstPOS ASP 로그인 완료: {page.url}")
    return True


def _expand_url(tpl: str, from_day: str, to_day: str) -> str:
    return (tpl.replace("{from}", from_day.replace("-", ""))
               .replace("{to}", to_day.replace("-", ""))
               .replace("{from_dash}", from_day).replace("{to_dash}", to_day)
               .replace("{month}", to_day[:7].replace("-", ""))
               .replace("{year}", to_day[:4]))


MENU_CODE_MAP = {
    "daily": "000199",    # 매출관리 > 매출현황 > 일자별 (/sale/day/day_jump010.do)
    "monthly": "000213",  # 매출관리 > 매출현황 > 월별 (/sale/month/month_jump010.do)
    "menu": "000029",     # 매출관리 > 매출현황 > 상품별 (/sale/sale/prod010.do)
    "hourly": "000183",   # 매출관리 > 매출현황 > 당일매출상세현황 (/sale/sale/day_detail010.do) — 영수증별 시각
}


def _clean_url(u: str) -> str:
    return (u or "").lstrip("= ").strip()


def _grab_excel_in_frames(page, dest: Path, hint: str, log: Logger) -> Path | None:
    """모든 frame(MainFrm 및 하위 iframe)을 돌며 '조회' 후 '엑셀' 버튼을 찾아 내려받는다."""
    frames = [f for f in page.frames if f.url and f.url != "about:blank"]
    # 1) 조회 버튼 먼저 클릭 (데이터가 없으면 엑셀이 비어 있을 수 있음)
    for fr in frames:
        try:
            btns = fr.locator("a, button, input[type=button], input[type=submit]")
            cnt = min(btns.count(), 200)
            for i in range(cnt):
                el = btns.nth(i)
                try:
                    if not el.is_visible():
                        continue
                    label = " ".join(str(x) for x in [
                        el.inner_text(timeout=200), el.get_attribute("value"),
                        el.get_attribute("title"), el.get_attribute("onclick"),
                    ] if x)
                except Exception:
                    continue
                if re.search(r"^(조회|검색)$|fnSearch|doSearch|btnSearch", label.strip(), re.I):
                    log(f"  [조회 클릭] frame={fr.name or fr.url[:40]} · {label.strip()[:30]}")
                    try:
                        el.click(timeout=5000)
                        page.wait_for_timeout(2000)
                    except Exception:
                        pass
                    break
        except Exception:
            continue

    # 2) 엑셀 다운로드 버튼 탐색·클릭
    frames = [f for f in page.frames if f.url and f.url != "about:blank"]
    for fr in frames:
        try:
            cands = fr.locator("a, button, input[type=button], input[type=submit], img")
            n = min(cands.count(), 400)
        except Exception:
            continue
        for i in range(n):
            el = cands.nth(i)
            try:
                if not el.is_visible():
                    continue
                label = " ".join(str(x) for x in [
                    el.inner_text(timeout=200), el.get_attribute("value"),
                    el.get_attribute("title"), el.get_attribute("alt"),
                    el.get_attribute("onclick"), el.get_attribute("src"),
                ] if x)
            except Exception:
                continue
            if re.search(r"엑셀|excel|xlsx|xls|다운로드|btnExcel|fnExcel|doExcel", label, re.I):
                try:
                    with page.expect_download(timeout=30000) as info:
                        el.click(timeout=8000)
                    dl = info.value
                    name = re.sub(r'[\\/:*?"<>|]', "_", dl.suggested_filename or "firstpos.xlsx")
                    path = dest / (name if name.lower().endswith((".xlsx", ".xls")) else f"{hint}_{name}.xlsx")
                    dl.save_as(str(path))
                    log(f"  엑셀 내려받음: {path.name} (frame={fr.name or 'top'})")
                    return path
                except Exception as e:
                    log(f"  '{label.strip()[:30]}' 클릭으로 다운로드 실패: {e}")
                    continue
    return None


def _save_diag(page, mode: str, log: Logger) -> None:
    """다운로드 실패 시 진단용 PNG/HTML을 probe/ 폴더에 저장한다."""
    outdir = ROOT / "probe"
    outdir.mkdir(exist_ok=True)
    try:
        page.screenshot(path=str(outdir / f"{mode}.png"), full_page=False)
    except Exception:
        pass
    try:
        parts = []
        for idx, fr in enumerate(page.frames):
            try:
                parts.append(f"<!-- FRAME {idx}: name={fr.name!r} url={fr.url!r} -->\n" + fr.content()[:150000])
            except Exception:
                continue
        (outdir / f"{mode}.html").write_text("\n\n".join(parts), encoding="utf-8")
        log(f"  진단 저장 완료: probe/{mode}.png · probe/{mode}.html (frames={len(parts)})")
    except Exception as e:
        log(f"  진단 저장 실패: {e}")


def browser_download(log: Logger) -> list[Path]:
    """FIRSTPOS_USE_BROWSER=1 이면 ASP 에 로그인해 MainPageLoad()로 일·월·메뉴 보고서를 연 뒤 inbox 로 내려받는다."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        log("Playwright 가 없어 브라우저 자동 다운로드를 건너뜁니다(inbox 폴더의 엑셀만 전송). 필요하면 README 참고.")
        return []
    targets = [
        ("daily", _clean_url(env("FIRSTPOS_DAILY_URL"))),
        ("monthly", _clean_url(env("FIRSTPOS_MONTHLY_URL"))),
        ("menu", _clean_url(env("FIRSTPOS_MENU_URL"))),
    ]
    targets = [(m, u) for m, u in targets if u or m in MENU_CODE_MAP]
    if not targets:
        log("보고서 대상이 비어 있어 브라우저 다운로드를 건너뜁니다.")
        return []
    INBOX.mkdir(exist_ok=True)
    got: list[Path] = []
    to_day = (dt.date.today() - dt.timedelta(days=1)).isoformat()
    days_back = int(env("FIRSTPOS_DAYS_BACK", "1") or "1")
    from_day = (dt.date.today() - dt.timedelta(days=max(1, days_back))).isoformat()
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=env_bool("FIRSTPOS_HEADLESS", True))
        ctx = browser.new_context(locale="ko-KR", accept_downloads=True)
        page = ctx.new_page()
        page.on("dialog", lambda d: d.accept())
        try:
            if _asp_login(page, log):
                home_url = page.url
                has_loader = False
                try:
                    has_loader = bool(page.evaluate("typeof MainPageLoad === 'function'"))
                except Exception:
                    has_loader = False
                log(f"  MainPageLoad 지원 여부: {has_loader} (home={home_url})")
                for mode, tpl in targets:
                    code = MENU_CODE_MAP.get(mode)
                    try:
                        if has_loader and code:
                            if page.url != home_url:
                                page.goto(home_url, wait_until="domcontentloaded", timeout=60000)
                                page.wait_for_timeout(1200)
                            log(f"  [{mode}] MainPageLoad('{code}') 실행")
                            page.evaluate(f"MainPageLoad('{code}')")
                            page.wait_for_timeout(3500)
                        elif tpl:
                            url = _expand_url(tpl, from_day, to_day)
                            log(f"  [{mode}] 직접 이동: {url}")
                            page.goto(url, wait_until="domcontentloaded", timeout=60000)
                            page.wait_for_timeout(2500)
                        path = _grab_excel_in_frames(page, INBOX, f"{mode}_{to_day}", log)
                        if path:
                            got.append(path)
                        else:
                            log(f"  [{mode}] 엑셀 버튼을 찾지 못했습니다 (진단 파일 저장)")
                            _save_diag(page, mode, log)
                    except Exception as e:
                        log(f"  [{mode}] 실패: {e}")
                        _save_diag(page, mode, log)
        finally:
            browser.close()
    return got



def _read_ibsheet_rows(fr, log: Logger, mode: str = "", d_from_ov: str = "", d_to_ov: str = "") -> list[dict]:
    """FirstPOS IBSheet(mySheet1)에서 조회 후 행 배열을 JSON으로 직접 추출한다."""
    if mode in ("menu", "daily", "hourly"):
        try:
            if d_from_ov and d_to_ov:
                d_from, d_to = d_from_ov, d_to_ov
            else:
                # menu(상품별 000029)는 행에 날짜가 없어 여러 날을 한 번에 조회하면 기간 합계를 날짜 하나로 몰아넣게 된다.
                # 그래서 menu 는 override 없이 부를 때도 '오늘 하루'만 조회한다(날짜별 반복은 browser_sync_direct 가 한다).
                days_back = 29 if mode == "daily" else 0
                d_from = (dt.date.today() - dt.timedelta(days=max(0, days_back))).isoformat()
                d_to = dt.date.today().isoformat()
            fr.evaluate(f"""() => {{
              const d1 = document.getElementById('date1_1');
              const d2 = document.getElementById('date1_2');
              if (d1) d1.value = '{d_from}';
              if (d2) d2.value = '{d_to}';
              const ps = document.getElementById('page_size');
              if (ps && ps.options && ps.options.length > 0) ps.selectedIndex = ps.options.length - 1;
            }}""")
            log(f"  [{mode}] 조회 기간 설정: {d_from} ~ {d_to}")
        except Exception as e:
            log(f"  [{mode}] 기간 설정 경고: {e}")
    try:
        if fr.evaluate("typeof fnSearch === 'function'"):
            fr.evaluate("fnSearch()")
        elif fr.evaluate("typeof doAction === 'function'"):
            fr.evaluate("doAction('search', 1)")
        else:
            btn = fr.locator("input.btnMainSearch02").first
            if btn.count():
                btn.click(timeout=5000)
    except Exception as e:
        log(f"  조회 실행 경고: {e}")

    # 최대 15초 대기 (데이터가 채워지길 기다림)
    for _ in range(30):
        try:
            cnt = int(fr.evaluate("typeof mySheet1 !== 'undefined' && mySheet1.RowCount ? mySheet1.RowCount() : 0"))
            if cnt > 0:
                break
        except Exception:
            pass
        time.sleep(0.5)

    js = """() => {
      if (typeof mySheet1 === 'undefined' || !mySheet1.GetDataFirstRow) return [];
      const first = mySheet1.GetDataFirstRow();
      const last = mySheet1.GetDataLastRow();
      const cols = [];
      const lastCol = mySheet1.LastCol ? mySheet1.LastCol() : 0;
      for (let c = 0; c <= lastCol; c++) {
        try {
          const sn = mySheet1.ColSaveName(c);
          if (sn) cols.push(sn);
        } catch (e) {}
      }
      const out = [];
      for (let r = first; r <= last; r++) {
        const obj = {};
        let any = false;
        for (const sn of cols) {
          try {
            const v = mySheet1.GetCellValue(r, sn);
            if (v !== '' && v !== null && v !== undefined) any = true;
            obj[sn] = v;
          } catch (e) {}
        }
        if (any) out.push(obj);
      }
      return out;
    }"""
    try:
        rows = fr.evaluate(js) or []
        log(f"  IBSheet mySheet1 추출: {len(rows)}행")
        return rows
    except Exception as e:
        log(f"  IBSheet 추출 실패: {e}")
        return []


def _to_int(v) -> int:
    try:
        return int(round(float(str(v or "0").replace(",", "").strip())))
    except Exception:
        return 0


def _norm_date(v) -> str:
    s = re.sub(r"\D", "", str(v or ""))
    if len(s) >= 8:
        return f"{s[:4]}-{s[4:6]}-{s[6:8]}"
    return ""


def _norm_month(v) -> str:
    s = re.sub(r"\D", "", str(v or ""))
    if len(s) >= 6:
        return f"{s[:4]}-{s[4:6]}"
    return ""


def _convert_ibsheet_daily(rows: list[dict]) -> list[dict]:
    out, seen = [], set()
    for r in rows:
        d = _norm_date(r.get("SALE_DATE"))
        if not d or d in seen:
            continue
        net = _to_int(r.get("DCM_SALE_AMT"))
        if net <= 0:
            continue
        seen.add(d)
        disc = _to_int(r.get("TOT_DC_AMT"))
        gross = _to_int(r.get("TOT_SALE_AMT")) or (net + disc)
        card = _to_int(r.get("CRD_CARD_AMT"))
        cash = _to_int(r.get("CASH_AMT2")) + _to_int(r.get("CASH_BILL_AMT"))
        other = sum(_to_int(r.get(k)) for k in ("WES_AMT","TK_GFT_AMT","TK_FOD_AMT","CST_POINT_AMT","JCD_CARD_AMT","ETC_APPR_AMT"))
        out.append({
            "date": d, "netSales": net, "grossSales": gross, "discount": disc,
            "receipts": _to_int(r.get("TOT_SALE_CNT")),
            "card": card, "cash": cash, "other": other,
        })
    return out


def _convert_ibsheet_monthly(rows: list[dict]) -> list[dict]:
    out, seen = [], set()
    for r in rows:
        m = _norm_month(r.get("SALE_MM"))
        if not m or m in seen:
            continue
        net = _to_int(r.get("DCM_SALE_AMT"))
        if net <= 0:
            continue
        seen.add(m)
        disc = _to_int(r.get("TOT_DC_AMT"))
        gross = _to_int(r.get("TOT_SALE_AMT")) or (net + disc)
        vat = _to_int(r.get("VAT_AMT"))
        supply = net - vat if vat > 0 else 0
        out.append({
            "year": int(m[:4]), "month": m,
            "businessDays": _to_int(r.get("SALE_DATE_CNT")),
            "grossSales": gross, "discount": disc, "netSales": net,
            "receipts": _to_int(r.get("TOT_SALE_CNT")),
            "supply": supply, "vat": vat,
            "card": _to_int(r.get("CRD_CARD_AMT")),
            "cash": _to_int(r.get("CASH_AMT2")),
            "cashReceipt": _to_int(r.get("CASH_BILL_AMT")),
            "other": sum(_to_int(r.get(k)) for k in ("WES_AMT","TK_GFT_AMT","TK_FOD_AMT","CST_POINT_AMT","JCD_CARD_AMT","ETC_APPR_AMT")),
            "hall": _to_int(r.get("GEN_DCM_SALE_AMT")),
            "takeout": _to_int(r.get("PKG_DCM_SALE_AMT")),
            "delivery": _to_int(r.get("DLV_DCM_SALE_AMT")),
        })
    return out



def _convert_ibsheet_menu(rows: list[dict], default_date: str = "") -> list[dict]:
    """FirstPOS 상품별(000029) IBSheet 행을 menu 레코드로 변환한다.

    상품별 표는 '기간 합계'라 행마다 날짜가 없다 → 조회한 그 하루(default_date)를 날짜로 쓴다.
    (예전에는 무조건 오늘 날짜로 채워, 7일 조회 결과가 하루 실적처럼 저장돼 '최근 7일'이 7~8배 과대했다.)
    """
    fallback = default_date or dt.date.today().isoformat()
    out = []
    agg: dict[tuple[str, str], list[int]] = {}
    for r in rows:
        name = ""
        for k in ("PROD_NM", "ITEM_NM", "MENU_NM", "GOODS_NM", "PLU_NM", "PRD_NM"):
            v = str(r.get(k) or "").strip()
            if v:
                name = v
                break
        if not name or TOTAL_RE.match(name):
            continue
        d = ""
        for k in ("SALE_DATE", "BUSI_DATE", "STD_DATE"):
            d = _norm_date(r.get(k))
            if d:
                break
        if not d:
            d = fallback
        qty = 0
        for k in ("TOT_SALE_QTY", "SALE_QTY", "QTY", "SELL_QTY", "PROD_QTY"):
            if k in r and r.get(k) not in (None, ""):
                qty = _to_int(r.get(k))
                break
        sales = 0
        for k in ("DCM_SALE_AMT", "TOT_SALE_AMT", "SALE_AMT", "NET_SALE_AMT"):
            if k in r and r.get(k) not in (None, ""):
                sales = _to_int(r.get(k))
                break
        if qty == 0 and sales == 0:
            continue
        key = (d, name)
        if key not in agg:
            agg[key] = [0, 0]
        agg[key][0] += qty
        agg[key][1] += sales
    for (d, name), (q, s) in agg.items():
        out.append({"date": d, "menuName": name, "qty": q, "sales": s})
    return out


def menu_days(today: dt.date, days_back: int) -> list[str]:
    """menu 동기화가 하루씩 조회할 날짜 목록 — 오래된 날 → 오늘 순서(오늘 포함 days_back+1 일)."""
    n = max(0, int(days_back))
    return [(today - dt.timedelta(days=i)).isoformat() for i in range(n, -1, -1)]


def convert_menu_by_day(per_day: list[tuple[str, list[dict]]]) -> list[dict]:
    """하루씩 조회한 상품별(000029) 행 묶음 [(날짜, 행들)] → (날짜, 메뉴) 단위 menu 레코드."""
    agg: dict[tuple[str, str], dict] = {}
    for day, rows in per_day:
        for rec in _convert_ibsheet_menu(rows, default_date=day):
            key = (rec["date"], rec["menuName"])
            cur = agg.get(key)
            if cur:
                cur["qty"] += rec["qty"]
                cur["sales"] += rec["sales"]
            else:
                agg[key] = dict(rec)
    return [agg[k] for k in sorted(agg)]


def menu_days_look_unfiltered(per_day: list[tuple[str, list[dict]]]) -> bool:
    """날짜별 조회 결과가 서로 똑같으면 날짜 필터가 먹지 않은 것(기간 합계가 날마다 반복) → 저장하면 안 된다.

    같은 기간 합계를 날마다 복제해 넣으면 '최근 7일' 합계가 다시 7배로 부풀려진다.
    판매가 있는 날이 둘 이상인데 (메뉴, 수량, 매출)이 전부 같을 때만 의심한다.
    """
    sigs = [tuple(sorted((r["menuName"], r["qty"], r["sales"]) for r in recs)) for _, recs in per_day if recs]
    return len(sigs) >= 2 and len(set(sigs)) == 1


# ── 시간대별 매출 (mode: hourly) — IBSheet · 모바일 표 ───────────

HOURLY_TIME_KEYS = ("SALE_TIME", "SALE_TM", "APPR_TIME", "APPR_TM", "PAY_TIME", "SALE_HM", "SALE_HH", "TIME")
HOURLY_DATE_KEYS = ("SALE_DATE", "SALE_DT", "BUSI_DATE", "STD_DATE", "SALE_YMD")
HOURLY_NET_KEYS = ("DCM_SALE_AMT", "NET_SALE_AMT", "SALE_AMT", "TOT_SALE_AMT")
HOURLY_CNT_KEYS = ("TOT_SALE_CNT", "SALE_CNT", "CNT", "COUNT")
_MOBILE_HOURLY_URL = "https://asp.firstpos.co.kr/mobile/sale/mob_sale_time010.do"
_NUM_RE = re.compile(r"-?\d[\d,]*(?:\.\d+)?")


def _convert_ibsheet_hourly(rows: list[dict], default_date: str = "") -> list[dict]:
    """FirstPOS 당일매출상세현황(000183)의 영수증별 행 → 날짜·시간대(0~23시) 매출 합계."""
    agg: dict[tuple[str, int], dict] = {}
    for r in rows:
        if not isinstance(r, dict):
            continue
        date = ""
        for k in HOURLY_DATE_KEYS:
            date = _norm_date(r.get(k))
            if date:
                break
        date = date or default_date
        if not date:
            continue
        hour = None
        for k in HOURLY_TIME_KEYS:
            hour = _hour_of(r.get(k))
            if hour is not None:
                break
        if hour is None:
            continue
        net = 0
        for k in HOURLY_NET_KEYS:
            if k in r and str(r.get(k) or "").strip() != "":
                net = _to_int(r.get(k))
                break
        cnt = 0
        for k in HOURLY_CNT_KEYS:
            if k in r and str(r.get(k) or "").strip() != "":
                cnt = _to_int(r.get(k))
                break
        if cnt <= 0 and net > 0:
            cnt = 1  # 영수증 한 줄 = 1건
        if net <= 0 and cnt <= 0:
            continue
        disc = _to_int(r.get("TOT_DC_AMT"))
        gross = _to_int(r.get("TOT_SALE_AMT")) or (net + disc if net else 0)
        key = (date, hour)
        cur = agg.get(key)
        if cur is None:
            cur = {"date": date, "hour": hour, "netSales": 0, "grossSales": 0, "discount": 0, "count": 0}
            agg[key] = cur
        cur["netSales"] += net
        cur["grossSales"] += gross
        cur["discount"] += disc
        cur["count"] += cnt
    return [agg[k] for k in sorted(agg) if agg[k]["netSales"] > 0 or agg[k]["count"] > 0]


def _hourly_from_table_rows(rows: list[list[str]], date: str) -> list[dict]:
    """모바일 시간대별 매출 표(행별 셀 문자열) → hourly 레코드. 첫 칸이 시각인 줄만 읽는다."""
    out: list[dict] = []
    seen: set[int] = set()
    for cells in rows:
        if not cells:
            continue
        hour = _hour_of(cells[0])
        if hour is None or hour in seen:
            continue
        nums = []
        for c in cells[1:]:
            m = _NUM_RE.search(str(c or ""))
            if m:
                try:
                    nums.append(int(round(float(m.group(0).replace(",", "")))))
                except ValueError:
                    pass
        if not nums:
            continue
        seen.add(hour)
        amount = max(nums)
        others = [n for n in nums if n != amount]
        cnt = others[0] if others else 0
        out.append({"date": date, "hour": hour, "netSales": amount, "count": cnt})
    return out


def _read_mobile_hourly(page, log: Logger, date: str) -> list[dict]:
    """000183 IBSheet 를 못 읽을 때 모바일 시간대별 매출(mob_sale_time010.do) 표를 읽는다."""
    url = _clean_url(env("FIRSTPOS_HOURLY_URL")) or _MOBILE_HOURLY_URL
    js = """() => {
      const out = [];
      for (const t of document.querySelectorAll('table')) {
        const rows = [];
        for (const tr of t.querySelectorAll('tr')) {
          const cells = [...tr.querySelectorAll('th,td')].map(td => (td.innerText || '').trim().replace(/\\s+/g, ' '));
          if (cells.some(c => c)) rows.push(cells);
        }
        if (rows.length) out.push(rows);
      }
      return out;
    }"""
    try:
        log(f"  [hourly] 모바일 시간대별 매출 페이지 시도: {url}")
        page.goto(url, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_timeout(2500)
        best: list[dict] = []
        for fr in page.frames:
            try:
                tables = fr.evaluate(js) or []
            except Exception:
                continue
            for rows in tables:
                recs = _hourly_from_table_rows(rows, date)
                if len(recs) > len(best):
                    best = recs
        if best:
            log(f"  [hourly] 모바일 표에서 {len(best)}개 시간대 추출")
        else:
            log("  [hourly] 모바일 표에서 시간대별 숫자를 찾지 못했습니다")
            _save_diag(page, "hourly", log)
        return best
    except Exception as e:
        log(f"  [hourly] 모바일 페이지 오류: {e}")
        return []


def browser_sync_direct(token: str, store: str, log: Logger) -> tuple[int, int]:
    """IBSheet mySheet1에서 일별·월별·메뉴별·시간대별 매출을 직접 읽어 테이블허브 API로 전송한다."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        log("Playwright 가 없어 직접 동기화를 건너뜁니다.")
        return (0, 0)
    ok_cnt = fail_cnt = 0
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=env_bool("FIRSTPOS_HEADLESS", True))
        ctx = browser.new_context(locale="ko-KR", accept_downloads=True)
        page = ctx.new_page()
        page.on("dialog", lambda d: d.accept())
        try:
            if not _asp_login(page, log):
                return (0, 1)
            home_url = page.url
            has_loader = bool(page.evaluate("typeof MainPageLoad === 'function'"))
            log(f"  MainPageLoad={has_loader}")
            for mode, code, expect_url in [
                ("daily", "000199", "day_total010"),
                ("monthly", "000213", "month_total010"),
                ("menu", "000029", "prod011"),
                ("hourly", "000183", "day_detail010"),
            ]:
                try:
                    if page.url != home_url:
                        page.goto(home_url, wait_until="domcontentloaded", timeout=60000)
                        page.wait_for_timeout(1200)
                    log(f"  [{mode}] MainPageLoad('{code}')")
                    page.evaluate(f"MainPageLoad('{code}')")
                    page.wait_for_timeout(2000)
                    fr = None
                    for _ in range(40):
                        for cand in page.frames:
                            if expect_url in (cand.url or ""):
                                fr = cand
                                break
                        if fr:
                            break
                        page.wait_for_timeout(500)
                    if not fr:
                        log(f"  [{mode}] {expect_url} 프레임을 찾지 못했습니다")
                        fail_cnt += 1
                        continue
                    page.wait_for_timeout(1500)
                    records: list[dict] = []
                    rows: list[dict] = []
                    if mode == "hourly":
                        # 000183 당일매출상세현황은 하루 단위 → 최근 N일을 하루씩 조회해 시간대(0~23)로 묶는다.
                        # 날짜 입력이 먹지 않아 같은 날만 반복돼도 (날짜·시간) 키로 한 번만 더한 것이 남는다.
                        days_total = int(env("FIRSTPOS_HOURLY_DAYS_BACK", "14") or "14")
                        today_d = dt.date.today()
                        seen_keys: set[tuple[str, int]] = set()
                        for i in range(max(0, days_total)):
                            day = (today_d - dt.timedelta(days=i)).isoformat()
                            chunk_rows = _read_ibsheet_rows(fr, log, mode, day, day)
                            rows.extend(chunk_rows)
                            for rec in _convert_ibsheet_hourly(chunk_rows, default_date=day):
                                k = (rec["date"], rec["hour"])
                                if k not in seen_keys:
                                    seen_keys.add(k)
                                    records.append(rec)
                            page.wait_for_timeout(400)
                        if not records:
                            records = _read_mobile_hourly(page, log, today_d.isoformat())
                        records.sort(key=lambda r: (r["date"], r["hour"]))
                    elif mode == "menu":
                        # 상품별(000029)은 행에 날짜가 없고 한 번 조회하면 그 기간 '합계'만 준다.
                        # → 하루씩 날짜를 바꿔 조회해 그 날짜로 저장한다(7일 합계가 하루 실적이 되던 버그 수정).
                        days_back = int(env("FIRSTPOS_MENU_DAYS_BACK", "7") or "7")
                        today_d = dt.date.today()
                        per_day: list[tuple[str, list[dict]]] = []
                        day_list = menu_days(today_d, days_back)
                        for day in day_list:
                            per_day.append((day, _convert_ibsheet_menu(_read_ibsheet_rows(fr, log, mode, day, day), default_date=day)))
                            page.wait_for_timeout(400)
                        if menu_days_look_unfiltered(per_day):
                            log("  [menu] 날짜별 조회 결과가 모두 같습니다 — 날짜 필터가 먹지 않은 것(기간 합계 반복)으로 보여 저장하지 않습니다.")
                            _save_diag(page, mode, log)
                            fail_cnt += 1
                            continue
                        records = convert_menu_by_day(per_day)
                        rows = [r for _, day_rows in per_day for r in day_rows]
                        menu_dates = day_list  # 매출 0인 날도 서버가 옛 기록을 지우도록 날짜를 함께 보낸다
                    elif mode == "daily":
                        # FirstPOS 일자별(000199)은 date_period1=31 제한이 있어 30일씩 3구간(총 90일) 백필
                        days_total = int(env("FIRSTPOS_DAILY_DAYS_BACK", "90") or "90")
                        today_d = dt.date.today()
                        all_rows: list[dict] = []
                        end_d = today_d
                        while (today_d - end_d).days < days_total:
                            start_d = max(today_d - dt.timedelta(days=days_total - 1), end_d - dt.timedelta(days=29))
                            chunk_rows = _read_ibsheet_rows(fr, log, mode, start_d.isoformat(), end_d.isoformat())
                            all_rows.extend(chunk_rows)
                            page.wait_for_timeout(800)
                            end_d = start_d - dt.timedelta(days=1)
                        rows = all_rows
                        records = _convert_ibsheet_daily(rows)
                    else:
                        rows = _read_ibsheet_rows(fr, log, mode)
                        if mode == "monthly":
                            records = _convert_ibsheet_monthly(rows)
                        else:
                            records = _convert_ibsheet_menu(rows)
                    if not records:
                        cols_seen = sorted({k for r in rows[:5] for k in r.keys()})
                        log(f"  [{mode}] 변환된 유효 행이 0건 (추출행={len(rows)}, 컬럼={cols_seen})")
                        _save_diag(page, mode, log)
                        continue
                    res = post_records(mode, records, token, store, log, {"dates": menu_dates} if mode == "menu" else None)
                    log(f"  [{mode}] 전송 완료: {len(records)}건 -> {res}")
                    ok_cnt += 1
                except Exception as e:
                    log(f"  [{mode}] 직접 동기화 실패: {e}")
                    fail_cnt += 1
        finally:
            browser.close()
    return (ok_cnt, fail_cnt)


def run_probe(log: Logger) -> int:
    """로그인 후 첫 화면의 링크·주소를 probe/ 에 저장한다(보고서 주소를 .env 에 적을 때 쓴다)."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        log("Playwright 가 없습니다. `pip install playwright` 후 `python -m playwright install chromium` 을 실행해 주세요.")
        return 1
    outdir = ROOT / "probe"
    outdir.mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=env_bool("FIRSTPOS_HEADLESS", True))
        ctx = browser.new_context(locale="ko-KR", accept_downloads=True)
        page = ctx.new_page()
        page.on("dialog", lambda d: d.accept())
        try:
            if not _asp_login(page, log):
                return 1
            pages = [(page.url, page.content())]
            links: list[str] = []
            for a in page.locator("a").all()[:2000]:
                try:
                    t = (a.inner_text() or "").strip().replace("\n", " ")[:80]
                    h = a.get_attribute("href") or ""
                    if h:
                        links.append(f"{t}\t{h}")
                except Exception:
                    continue
            (outdir / "asp-home.html").write_text(pages[0][1], encoding="utf-8")
            (outdir / "links.txt").write_text("\n".join(links), encoding="utf-8")
            (outdir / "url.txt").write_text(page.url, encoding="utf-8")
            log(f"현재 주소 {page.url} · 링크 {len(links)}개 → {outdir}")
            for l in links[:40]:
                log("  " + l)
            return 0
        finally:
            browser.close()


# ── main ────────────────────────────────────────────────────

def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for b in iter(lambda: f.read(65536), b""):
            h.update(b)
    return h.hexdigest()


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="FirstPOS → 테이블허브 POS 자동 동기화")
    ap.add_argument("--from-file", help="내려받아 둔 FirstPOS 엑셀 1개를 읽어 전송")
    ap.add_argument("--dir", help="이 폴더의 *.xlsx 를 모두 읽어 전송")
    ap.add_argument("--dry-run", action="store_true", help="API 로 보내지 않고 읽은 기록 요약만 출력")
    ap.add_argument("--probe", action="store_true", help="FirstPOS ASP 로그인 후 링크를 probe/ 에 저장")
    ap.add_argument("--browser", action="store_true", help=".env 설정과 무관하게 브라우저 자동 다운로드 실행")
    ap.add_argument("--date", help="날짜 열이 없는 메뉴 파일에 붙일 날짜(YYYY-MM-DD)")
    ap.add_argument("--year", type=int, help="연도가 없는 일별 표에 붙일 기준 연도")
    ap.add_argument("--token", help="토큰을 .env 대신 이 인자로(쓰지 않는 것을 권장 — 명령 기록에 남을 수 있음)")
    args = ap.parse_args(argv)

    load_env()
    log = Logger()

    if args.probe:
        return run_probe(log)

    token = (args.token or env("TABLEHUB_POS_SYNC_TOKEN")).strip()
    store = env("TABLEHUB_STORE")
    base_year = args.year or dt.date.today().year

    # 1) 처리할 엑셀 모으기
    files: list[Path] = []
    explicit = False
    if args.from_file:
        f = Path(args.from_file).expanduser()
        if not f.exists():
            log(f"파일이 없습니다: {f}")
            return 2
        files = [f]
        explicit = True
    elif args.dir:
        d = Path(args.dir).expanduser()
        files = sorted(p for p in d.glob("*.xlsx") if p.is_file())
        explicit = True
    else:
        INBOX.mkdir(exist_ok=True)
        if env_bool("FIRSTPOS_USE_BROWSER", False) or args.browser:
            if not args.dry_run and not token:
                log("TABLEHUB_POS_SYNC_TOKEN 이 비어 있습니다. 설정 → 포스 연동에서 키를 발급해 .env 에 적어 주세요.")
                return 2
            try:
                ok_d, fail_d = browser_sync_direct(token, store, log)
                log(f"IBSheet 직접 자동 동기화 완료: 성공 {ok_d}개 모드 · 실패 {fail_d}개 모드")
                if ok_d > 0:
                    return 0 if fail_d == 0 else 1
            except Exception as e:
                log(f"IBSheet 직접 동기화 오류: {e}")
            try:
                browser_download(log)
            except Exception as e:
                log(f"브라우저 자동 다운로드 오류: {e}")
        files = sorted(p for p in INBOX.glob("*.xlsx") if p.is_file())

    if not files:
        log("처리할 FirstPOS 엑셀이 없습니다. (inbox 폴더가 비어 있고 브라우저 다운로드도 꺼져 있음)")
        return 0

    if not args.dry_run and not token:
        log("TABLEHUB_POS_SYNC_TOKEN 이 비어 있습니다. 설정 → 포스 연동에서 매장 연동 키를 발급해 .env 에 적어 주세요.")
        return 2
    if not args.dry_run:
        log(f"대상: {sync_url()}" + (f" · 매장 {store}" if store else ""))

    # 2) 파일마다 판별 → 전송
    results = []
    any_error = False
    for path in files:
        try:
            grid = read_grid(path)
        except Exception as e:
            log(f"[{path.name}] 엑셀을 읽지 못했습니다: {e}")
            any_error = True
            continue
        default_date = args.date or date_from_name(path.name) or (dt.date.today() - dt.timedelta(days=1)).isoformat()
        reports = reports_of(grid, default_date, base_year)
        if not reports:
            log(f"[{path.name}] POS 매출 표를 알아보지 못했습니다(머리글 확인 필요). 기본 날짜 {default_date}")
            any_error = True
            continue
        file_ok = True
        for mode, records in reports:
            log(f"[{path.name}] {mode} {len(records)}건 판별" + (f" · 예: {json.dumps(records[0], ensure_ascii=False)[:160]}" if records else ""))
            if args.dry_run:
                print(json.dumps({"mode": mode, "count": len(records), "records": records}, ensure_ascii=False, indent=2)[:4000])
                results.append({"file": path.name, "mode": mode, "count": len(records), "dryRun": True})
                continue
            r = post_records(mode, records, token, store, log)
            results.append({"file": path.name, "mode": mode, "count": len(records), **r})
            if r["failed"]:
                file_ok = False
        if not args.dry_run and file_ok and not explicit:
            DONE_DIR.mkdir(parents=True, exist_ok=True)
            dest = DONE_DIR / f"{dt.date.today():%Y%m%d}-{path.name}"
            try:
                shutil.move(str(path), str(dest))
                log(f"  처리 완료 → {dest.relative_to(ROOT)} 로 이동")
            except OSError as e:
                log(f"  파일 이동 실패: {e}")
        any_error = any_error or not file_ok

    # 3) 상태 저장
    state = {"lastRunAt": dt.datetime.now().isoformat(timespec="seconds"), "dryRun": args.dry_run, "results": results}
    try:
        prev = json.loads(STATE_FILE.read_text(encoding="utf-8")) if STATE_FILE.exists() else {}
    except ValueError:
        prev = {}
    if not any_error:
        prev["lastSuccessAt"] = state["lastRunAt"]
    prev.update(state)
    try:
        STATE_FILE.write_text(json.dumps(prev, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except OSError:
        pass

    total_saved = sum(int(r.get("saved") or 0) for r in results)
    log(f"끝 — 파일 {len(files)}개 · 저장 {total_saved}건" + ("" if not any_error else " · 실패 있음(state.json 확인)"))
    return 1 if any_error else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except SystemExit:
        raise
    except Exception:
        Logger()("예기치 않은 오류:\n" + traceback.format_exc())
        sys.exit(1)
