"""네이버 블로그 글에서 매장 사진을 모아 소재 폴더를 만든다.

사용: python3 -I tools/collect.py <출력폴더> [글 수 상한]
환경 변수: DD_QUERIES="검색어1|검색어2", DD_KEYS="제목에 있어야 할 단어1|단어2"
출력: <출력폴더>/img/*.jpg, <출력폴더>/sources.json (file 필드는 img/... 상대경로, 출처 글 URL 포함)
"""
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from html import unescape

from PIL import Image

QUERIES = os.environ["DD_QUERIES"].split("|") if os.environ.get("DD_QUERIES") else [
    "구도로통닭 대운목장", "대운목장 구도로통닭", "대운목장 신사", "대운목장 고기", "구도로통닭"]
KEYS = tuple(os.environ["DD_KEYS"].split("|")) if os.environ.get("DD_KEYS") else ("구도로", "대운목장")
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36"}


def get(url, ref=None, timeout=20):
    h = dict(UA)
    if ref:
        h["Referer"] = ref
    with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=timeout) as r:
        return r.read()


def search(q):
    url = "https://search.naver.com/search.naver?ssc=tab.blog.all&query=" + urllib.parse.quote(q)
    html = get(url).decode("utf-8", "ignore")
    return sorted(set(re.findall(r"blog\.naver\.com/([A-Za-z0-9_-]+)/(\d{9,})", html)))


def post(bid, no):
    url = f"https://blog.naver.com/PostView.naver?blogId={bid}&logNo={no}"
    html = get(url).decode("utf-8", "ignore")
    m = re.search(r"<title>([^<]*)", html)
    title = unescape(m.group(1)).replace(" : 네이버 블로그", "").strip() if m else ""
    imgs = []
    for u in re.findall(r'https://(?:postfiles|blogfiles)\.pstatic\.net/[^"\'?\s]+', html):
        if u not in imgs and not u.lower().endswith((".gif", ".png")):
            imgs.append(u)
    return url, title, imgs


def main():
    out = sys.argv[1]
    limit = int(sys.argv[2]) if len(sys.argv) > 2 else 30
    os.makedirs(os.path.join(out, "img"), exist_ok=True)
    meta_path = os.path.join(out, "sources.json")
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {"posts": [], "images": []}
    seen = {p["url"] for p in meta["posts"]}
    cand = []
    for q in QUERIES:
        try:
            cand += [c for c in search(q) if c not in cand]
        except Exception as e:
            print("검색 실패", q, e)
        time.sleep(1)
    n_post = 0
    for bid, no in cand:
        if n_post >= limit:
            break
        try:
            url, title, imgs = post(bid, no)
        except Exception as e:
            print("글 실패", bid, no, e)
            continue
        if url in seen or not any(k in title for k in KEYS):
            continue
        seen.add(url)
        n_post += 1
        meta["posts"].append({"url": url, "title": title, "n": len(imgs)})
        for i, u in enumerate(imgs):
            name = f"img/{bid}_{no}_{i:02d}.jpg"
            path = os.path.join(out, name)
            try:
                data = get(u + "?type=w966", ref=url)
                open(path, "wb").write(data)
                with Image.open(path) as im:
                    w, h = im.size
                if w < 500 or h < 500:
                    os.remove(path)
                    continue
                meta["images"].append({"file": name, "post": url, "title": title, "w": w, "h": h,
                                       "portrait": h > w})
            except Exception:
                if os.path.exists(path):
                    os.remove(path)
        json.dump(meta, open(meta_path, "w"), ensure_ascii=False, indent=1)
        print(f"{n_post:>3} {title[:40]} 이미지 누적 {len(meta['images'])}")
        time.sleep(0.5)
    print(f"완료: 글 {len(meta['posts'])}, 이미지 {len(meta['images'])}, 세로 {sum(i['portrait'] for i in meta['images'])}")


if __name__ == "__main__":
    main()
