#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""테이블허브 POS 자동 동기화 — FirstPOS(퍼스트포스) 매출 엑셀 → POST /tablehub/api/pos/sync

매장/사무실 PC(한국 IP)에서만 asp.firstpos.co.kr 에 접속되므로 이 PC에서 돌린다.
  · 계정·비밀번호·토큰은 이 폴더의 `.env` 에서만 읽는다(코드·저장소에 적지 않는다).
  · 엑셀을 읽어 daily(일별) · monthly(월별 종합) · menu(메뉴별 판매) 모드로 나눠 보낸다.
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

CHUNK = {"daily": 180, "monthly": 24, "menu": 500}  # 한 요청에 보내는 기록 수(서버 상한: 500 / 36 / 3000)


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


def reports_of(grid, default_date: str, base_year: int | None) -> list[tuple[str, list[dict]]]:
    """표 머리글을 보고 월별 → 메뉴별 → 일별 순으로 판별한다."""
    monthly = parse_monthly(grid)
    if monthly:
        return [("monthly", monthly)]
    menu = parse_menu(grid, default_date)
    if menu:
        return [("menu", menu)]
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


def post_records(mode: str, records: list[dict], token: str, store: str, log: Logger) -> dict:
    url = sync_url()
    saved = failed = 0
    errors: list[str] = []
    for i in range(0, len(records), CHUNK.get(mode, 200)):
        chunk = records[i:i + CHUNK.get(mode, 200)]
        body: dict = {"mode": mode, "records": chunk}
        if store:
            body["store"] = store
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


def _grab_excel(page, dest: Path, hint: str, log: Logger) -> Path | None:
    """화면의 '엑셀' 버튼·링크를 눌러 내려받는 파일을 저장한다. 없으면 현재 주소를 직접 받아 본다."""
    cands = page.locator("a, button, input[type=button], input[type=submit]")
    try:
        n = cands.count()
    except Exception:
        n = 0
    for i in range(min(n, 300)):
        el = cands.nth(i)
        try:
            if not el.is_visible():
                continue
            label = " ".join(str(x) for x in [el.inner_text(timeout=300), el.get_attribute("value"), el.get_attribute("title"), el.get_attribute("onclick")] if x)
        except Exception:
            continue
        if re.search(r"엑셀|excel|xlsx|다운로드", label, re.I):
            try:
                with page.expect_download(timeout=30000) as info:
                    el.click()
                dl = info.value
                name = re.sub(r'[\\/:*?"<>|]', "_", dl.suggested_filename or "firstpos.xlsx")
                path = dest / (name if name.lower().endswith((".xlsx", ".xls")) else f"{hint}_{name}.xlsx")
                dl.save_as(str(path))
                log(f"  엑셀 내려받음: {path.name}")
                return path
            except Exception as e:
                log(f"  '{label[:24]}' 클릭으로 다운로드되지 않음: {e}")
                continue
    # 버튼이 없으면 현재 주소가 파일 주소일 때 직접 받는다.
    try:
        resp = page.context.request.get(page.url, timeout=60000)
        body = resp.body()
        if body[:2] == b"PK":
            path = dest / f"{hint}_{dt.date.today():%Y%m%d}.xlsx"
            path.write_bytes(body)
            log(f"  주소에서 직접 내려받음: {path.name}")
            return path
    except Exception:
        pass
    return None


def browser_download(log: Logger) -> list[Path]:
    """FIRSTPOS_USE_BROWSER=1 이면 ASP 에 로그인해 일·월·메뉴 보고서를 inbox 로 내려받는다."""
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        log("Playwright 가 없어 브라우저 자동 다운로드를 건너뜁니다(inbox 폴더의 엑셀만 전송). 필요하면 README 참고.")
        return []
    targets = [("daily", env("FIRSTPOS_DAILY_URL")), ("monthly", env("FIRSTPOS_MONTHLY_URL")), ("menu", env("FIRSTPOS_MENU_URL"))]
    targets = [(m, u) for m, u in targets if u]
    if not targets:
        log("FIRSTPOS_DAILY_URL · FIRSTPOS_MONTHLY_URL · FIRSTPOS_MENU_URL 이 비어 있어 브라우저 다운로드를 건너뜁니다. `--probe` 로 주소를 확인할 수 있습니다.")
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
                for mode, tpl in targets:
                    url = _expand_url(tpl, from_day, to_day)
                    try:
                        page.goto(url, wait_until="domcontentloaded", timeout=60000)
                        page.wait_for_timeout(1500)
                        path = _grab_excel(page, INBOX, f"{mode}_{to_day}", log)
                        if path:
                            got.append(path)
                        else:
                            log(f"  [{mode}] 엑셀 파일을 찾지 못했습니다: {url}")
                    except Exception as e:
                        log(f"  [{mode}] {url} 열기 실패: {e}")
        finally:
            browser.close()
    return got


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
