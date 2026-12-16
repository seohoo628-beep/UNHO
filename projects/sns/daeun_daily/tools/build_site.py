"""대운목장 & 구도로통닭 홈페이지 생성기.

사용: python3 -I tools/build_site.py
결과: site/index.html (아티팩트·미리보기용, 이미지 상대경로)
      ../../../../public/daeun-home/index.html (운영 배포용, 이미지 /daeun-home/img/)
메뉴·가격은 네이버 플레이스 기준(대운목장 신사본점 1059786655, 구도로통닭 마포도화점 3437337849).
메뉴 사진은 site/img/m/NN.jpg (네이버 플레이스 메뉴 사진, 4:3 640x480).
"""
import html
import os
import shutil

ROOT = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(ROOT, "..", "site")
PUBLIC = os.path.abspath(os.path.join(ROOT, "../../../../public/daeun-home"))

TEL = "02-6052-5424"
NAVER = "https://m.place.naver.com/place/1059786655/home"
NAVER_BOOK = "https://m.place.naver.com/place/1059786655/booking"
MAP = "https://map.naver.com/p/entry/place/1059786655"

# (사진번호, 이름, 가격, 설명)
DAEUN = {
    "고기": [
        (1, "상위 1% 미박 생삼겹살", "19,000", "국내산 프리미엄 선별돈, 껍질째 두툼하게"),
        (27, "상위 1% 구름목살", "19,000", "겉은 바싹, 속은 구름처럼 부드럽게"),
        (28, "1++ No.9 한우 차돌박이", "22,000", "한우 최고 등급, 불판에 올리면 바로"),
        (29, "1++ No.9 한우 등심 200g", "69,000", "마블링 가득한 넘버나인 등심"),
        (31, "국내산 오돌뼈 볶음", "15,000", "오독하게 씹히는 매콤한 술안주"),
    ],
    "찌개·식사": [
        (30, "애호박전골", "28,000", "여럿이 나눠 먹는 얼큰한 전골"),
        (32, "얼큰 애호박찌개", "15,000", ""),
        (33, "차돌된장찌개", "11,000", "차돌을 넉넉히 넣은 된장찌개"),
        (36, "후식 애호박찌개", "15,000", ""),
        (35, "후식 된장술밥", "9,000", "고기 뒤에 꼭 찾는 마무리"),
        (2, "대운 들기름 갓비빔국수", "8,000", "고소한 들기름과 알싸한 갓"),
        (34, "동치미 열무국수", "8,000", "시원한 동치미 국물"),
        (24, "대운 스페셜 볶음밥", "6,000", "남은 불판에 볶아 먹는 볶음밥"),
        (37, "새우막장비빔밥", "6,000", ""),
        (38, "해장군만두", "8,000", ""),
    ],
}
GUDORO = {
    "통닭": [
        (0, "오리지널통닭", "22,900", "촉촉한 가슴살, 찹쌀 품은 닭과 철판 누룽지"),
        (3, "양념통닭", "24,900", "통닭의 근본, 아는 그 맛"),
        (4, "왕갈비통닭", "24,900", "갈비인가 통닭인가, 왕갈비 양념"),
        (5, "매콤양념통닭", "24,900", "맵콤달달 양념을 한 스푼 더"),
        (6, "통마늘후추통닭", "24,900", "알싸하고 달달한 페퍼소스"),
        (7, "고추불닭", "24,900", "맵싹하고 중독적인 고추불닭 소스"),
        (11, "달콤마늘통닭", "24,900", "다진 마늘 듬뿍, 고소하고 달콤하게"),
        (12, "콘크런치통닭", "25,900", "고소한 콘과 통닭"),
        (13, "매콤바질통닭", "25,900", ""),
        (14, "머쉬룸크림통닭", "25,900", "크리미한 머쉬룸 소스"),
        (15, "로제크림통닭", "25,900", "로제소스에 푹 빠진 통닭"),
        (8, "치즈폭탄통닭", "26,900", "100% 자연산 치즈를 아끼지 않고"),
        (9, "양념반치즈닭", "26,900", "양념 반, 치즈 반"),
        (10, "매콤반치즈닭", "26,900", "매콤 반, 치즈 반"),
    ],
    "순살구이": [
        (16, "닭다리순살 소금구이", "20,900", "100% 닭다리살, 담백하고 짭조름하게"),
        (17, "닭다리순살 왕갈비구이", "21,900", "100% 닭다리살, 왕갈비 양념"),
        (18, "닭다리순살 고추불닭구이", "22,900", "100% 닭다리살, 숯불향 매콤 구이"),
    ],
    "안주·피자": [
        (23, "골뱅이 듬뿍 쫄면", "25,900", ""),
        (39, "辛무뼈닭발 & 주먹밥", "20,900", ""),
        (44, "왕새우떡강정 양념 中", "20,900", "왕새우와 쫀득한 떡, 12마리"),
        (45, "왕새우떡강정 후라이드 中", "20,900", "특제 소스에 찍어 먹는 12마리"),
        (19, "고르곤졸라 페스츄리 피자", "17,500", ""),
        (20, "불고기 페스츄리 피자", "17,500", ""),
        (21, "추억의떡볶이", "7,500", "어릴 때 먹던 그 떡볶이"),
        (22, "부산국제시장떡볶이", "7,500", "통가래떡에 꾸덕한 소스"),
    ],
    "탕": [
        (40, "해물짬뽕탕", "18,900", ""),
        (41, "해물누룽지탕", "19,900", ""),
        (42, "모듬 어묵탕", "17,900", "찬 바람 부는 날 소주 친구"),
        (43, "빨간 어묵탕", "17,900", ""),
    ],
}
GALLERY = [("p5", "생고기 한 판"), ("e21", "불판 위 삼겹과 김치"), ("p2", "치즈 통닭"), ("e12", "생고기와 구운 김치"),
           ("p4", "생고기"), ("e23", "잘 구운 생고기"), ("p3", "김치와 함께 굽는 삼겹"), ("p1", "구도로통닭 생맥주")]

e = html.escape


def cards(group, brand):
    out = []
    for cat, items in group.items():
        for n, name, price, desc in items:
            d = f'<p>{e(desc)}</p>' if desc else ""
            out.append(
                f'<article class="mc" data-brand="{brand}" data-cat="{e(cat)}">'
                f'<div class="mc-ph"><img src="img/m/{n:02d}.jpg" alt="{e(name)}" loading="lazy" width="640" height="480"></div>'
                f'<div class="mc-t"><h4>{e(name)}</h4>{d}<b>{price}<small>원</small></b></div></article>')
    return "\n".join(out)


def chips(group, brand):
    b = [f'<button type="button" class="chip" data-brand="{brand}" data-cat="all" aria-pressed="true">전체</button>']
    for cat in group:
        b.append(f'<button type="button" class="chip" data-brand="{brand}" data-cat="{e(cat)}" aria-pressed="false">{e(cat)}</button>')
    return "".join(b)


CSS = r"""
:root{color-scheme:dark;--wine:#5a0f15;--wine2:#3a090d;--ink0:#120607;--ink1:#1b0a0c;--line:rgba(255,236,214,.12);--cream:#f6ecdf;--soft:rgba(246,236,223,.68);--mute:rgba(246,236,223,.48);--yel:#f4c23c;--yel2:#ffd970;--r:18px;--gut:max(20px,5vw)}
*{box-sizing:border-box;min-width:0}
html{scroll-behavior:smooth;scroll-padding-top:76px;-webkit-text-size-adjust:100%}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{animation:none!important;transition:none!important}}
body{margin:0;background:var(--ink0);color:var(--cream);font:16px/1.65 "Pretendard","Noto Sans KR",system-ui,sans-serif;letter-spacing:-.01em;overflow-x:clip;-webkit-font-smoothing:antialiased}
h1,h2,h3,h4{margin:0;font-weight:800;line-height:1.15;letter-spacing:-.035em;word-break:keep-all}
p{margin:0;word-break:keep-all}
img{display:block;width:100%;height:100%;object-fit:cover}
a{color:inherit;text-decoration:none}
button{font:inherit;color:inherit}
.wrap{max-width:1200px;margin:0 auto;padding-inline:var(--gut)}
.eyebrow{display:inline-flex;align-items:center;gap:10px;font-size:13px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:var(--yel)}
.eyebrow::before{content:"";width:22px;height:1px;background:currentColor}
.h2{font-size:clamp(30px,4.4vw,52px);margin-top:14px}
.lead{color:var(--soft);font-size:clamp(15px,1.4vw,18px);max-width:36em;margin-top:16px}
section{padding-block:clamp(72px,10vw,132px)}

/* header */
.hd{position:sticky;top:0;z-index:30;background:rgba(18,6,7,.82);backdrop-filter:saturate(1.4) blur(14px);-webkit-backdrop-filter:saturate(1.4) blur(14px);border-bottom:1px solid var(--line);padding-top:env(safe-area-inset-top,0px)}
.hd .wrap{display:flex;align-items:center;justify-content:space-between;gap:20px;height:64px}
.logo{display:flex;align-items:center;gap:8px;font-weight:900;font-size:18px;letter-spacing:-.04em;white-space:nowrap}
.logo i{font-style:normal;color:var(--yel);font-weight:500;font-size:20px}
.nav{display:flex;gap:28px;font-size:15px;font-weight:500;color:var(--soft)}
.nav a:hover{color:var(--cream)}
.hd-cta{display:inline-flex;align-items:center;gap:8px;height:40px;padding:0 18px;border-radius:999px;background:var(--yel);color:#241006;font-weight:800;font-size:14px;white-space:nowrap}
.hd-cta svg{width:16px;height:16px}

/* hero */
.hero{position:relative;padding:0;min-height:min(calc(100svh - 64px),940px);display:flex;align-items:flex-end;overflow:hidden;isolation:isolate}
.hero-bg{position:absolute;inset:0;z-index:-2;object-position:50% 0%}
@keyframes kb{to{transform:scale(1)}}
.hero::before{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,rgba(18,6,7,.2) 0%,rgba(18,6,7,0) 22%,rgba(18,6,7,0) 46%,rgba(18,6,7,.82) 72%,var(--ink0) 100%),radial-gradient(120% 80% at 0% 100%,rgba(58,9,13,.85),transparent 60%)}
.hero .wrap{width:100%;padding-bottom:clamp(44px,5vw,72px)}
.hero h1{font-size:clamp(40px,4.4vw,68px);font-weight:900;letter-spacing:-.05em;line-height:1.04;text-shadow:0 4px 30px rgba(0,0,0,.4)}
.hero h1 em{font-style:normal;color:var(--yel)}
.hero .lead{color:rgba(246,236,223,.86);margin-top:22px}
.badge{display:inline-flex;align-items:center;gap:8px;padding:7px 14px 7px 8px;border-radius:999px;background:rgba(18,6,7,.55);border:1px solid rgba(244,194,60,.45);font-size:13px;font-weight:700;margin-bottom:22px;backdrop-filter:blur(6px)}
.badge b{background:var(--yel);color:#241006;border-radius:999px;padding:2px 9px;font-size:12px}
.ctas{display:flex;flex-wrap:wrap;gap:12px;margin-top:32px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:54px;padding:0 26px;border-radius:999px;font-weight:800;font-size:16px;border:1.5px solid rgba(246,236,223,.55);transition:background .2s,border-color .2s}
.btn:hover{border-color:var(--cream)}
.btn.y{background:var(--yel);border-color:var(--yel);color:#241006}
.btn.y:hover{background:var(--yel2)}
.btn svg{width:18px;height:18px}
a:focus-visible,button:focus-visible{outline:2px solid var(--yel);outline-offset:3px;border-radius:8px}

/* facts */
.facts{padding:0;border-block:1px solid var(--line);background:var(--ink1)}
.facts .wrap{display:grid;grid-template-columns:repeat(4,1fr)}
.fact{padding:26px 0 26px 24px;border-left:1px solid var(--line)}
.fact:first-child{border-left:0;padding-left:0}
.fact small{display:block;font-size:12px;color:var(--mute);letter-spacing:.1em;font-weight:600}
.fact strong{display:block;font-size:clamp(17px,1.8vw,21px);font-weight:800;margin-top:4px;letter-spacing:-.03em}

/* concept */
.duo{display:grid;grid-template-columns:1fr auto 1fr;gap:0;align-items:stretch;margin-top:48px}
.panel{position:relative;border-radius:var(--r);overflow:hidden;min-height:440px;display:flex;align-items:flex-end;isolation:isolate}
.panel img{position:absolute;inset:0;z-index:-2;transition:transform .6s}
.panel:hover img{transform:scale(1.04)}
.panel::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,transparent 35%,rgba(18,6,7,.92))}
.panel .t{padding:28px}
.panel small{font-size:13px;font-weight:700;color:var(--yel);letter-spacing:.1em}
.panel h3{font-size:clamp(26px,2.8vw,34px);margin:6px 0 8px}
.panel p{color:var(--soft);font-size:15px}
.amp{align-self:center;width:84px;height:84px;margin:0 -42px;z-index:2;border-radius:50%;background:var(--yel);color:#241006;display:grid;place-items:center;font-size:44px;font-weight:300;box-shadow:0 0 0 10px var(--ink0)}

/* sets */
.sets{background:linear-gradient(180deg,var(--ink0),var(--wine2) 60%,var(--ink0))}
.set-grid{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:48px}
.set{background:rgba(18,6,7,.55);border:1px solid var(--line);border-radius:22px;overflow:hidden;display:flex;flex-direction:column}
.set .ph{aspect-ratio:4/3}
.set .t{padding:26px 28px 28px;display:flex;flex-direction:column;gap:10px;flex:1}
.set .tag{align-self:flex-start;font-size:12px;font-weight:800;color:#241006;background:var(--yel);padding:4px 10px;border-radius:999px}
.set h3{font-size:30px}
.set ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px}
.set li{font-size:13px;color:var(--soft);border:1px solid var(--line);border-radius:999px;padding:4px 10px}
.set .pr{display:flex;align-items:baseline;justify-content:space-between;margin-top:auto;padding-top:14px;border-top:1px solid var(--line)}
.set .pr b{font-size:34px;font-weight:900;color:var(--yel);letter-spacing:-.04em}
.set .pr b small{font-size:16px;margin-left:2px}
.set .pr a{font-size:14px;font-weight:700;color:var(--soft);border-bottom:1px solid var(--mute)}

/* menu */
.menu-hd{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;flex-wrap:wrap}
.seg{display:inline-flex;padding:5px;border-radius:999px;background:var(--ink1);border:1px solid var(--line)}
.seg button{border:0;background:none;height:44px;padding:0 22px;border-radius:999px;font-weight:800;font-size:15px;color:var(--soft);cursor:pointer}
.seg button[aria-selected=true]{background:var(--cream);color:var(--ink0)}
.chips{position:sticky;top:64px;z-index:5;display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:14px var(--gut);margin:28px calc(var(--gut)*-1) 0;background:linear-gradient(var(--ink0) 70%,transparent)}
.chips::-webkit-scrollbar{display:none}
.chip{flex:none;height:38px;padding:0 16px;border-radius:999px;border:1px solid var(--line);background:var(--ink1);font-size:14px;font-weight:600;color:var(--soft);cursor:pointer}
.chip[aria-pressed=true]{background:var(--yel);border-color:var(--yel);color:#241006;font-weight:800}
.mgrid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:20px;margin-top:12px}
.mc{background:var(--ink1);border:1px solid var(--line);border-radius:16px;overflow:hidden;display:flex;flex-direction:column}
.mc[hidden]{display:none}
.mc-ph{aspect-ratio:4/3;background:#22100f;overflow:hidden}
.mc-ph img{transition:transform .5s}
.mc:hover .mc-ph img{transform:scale(1.05)}
.mc-t{padding:14px 16px 16px;display:flex;flex-direction:column;gap:4px;flex:1}
.mc h4{font-size:16px;font-weight:700;letter-spacing:-.03em}
.mc p{font-size:13px;color:var(--mute);line-height:1.5}
.mc b{margin-top:auto;padding-top:8px;font-size:18px;font-weight:800;color:var(--yel);letter-spacing:-.02em}
.mc b small{font-size:13px;font-weight:600;margin-left:1px}
.mnote{margin-top:24px;font-size:13px;color:var(--mute)}
.pane[hidden]{display:none}

/* chicken */
.chk .wrap{display:grid;grid-template-columns:1fr 1fr;gap:clamp(32px,6vw,88px);align-items:center}
.chk .ph{border-radius:24px;overflow:hidden;aspect-ratio:4/5;position:relative}
.stamp{position:absolute;left:20px;top:20px;display:flex;gap:8px}
.stamp span{font-weight:900;font-size:15px;color:var(--yel);border:2px solid var(--yel);background:rgba(18,6,7,.6);padding:6px 12px;border-radius:10px;backdrop-filter:blur(4px)}
.chk h2 em{font-style:normal;color:var(--yel)}
.steps{list-style:none;margin:36px 0 0;padding:0;display:grid;gap:0;border-top:1px solid var(--line)}
.steps li{display:grid;grid-template-columns:56px 1fr;gap:12px;padding:20px 0;border-bottom:1px solid var(--line)}
.steps li span{font-size:13px;font-weight:800;color:var(--yel);padding-top:3px}
.steps li b{display:block;font-size:18px;font-weight:800;letter-spacing:-.03em}
.steps li p{color:var(--soft);font-size:15px;margin-top:2px}

/* gallery */
.gal{display:flex;gap:14px;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;padding:0 var(--gut);margin:40px calc(var(--gut)*-1) 0}
.gal::-webkit-scrollbar{display:none}
.gal figure{flex:none;margin:0;width:clamp(230px,24vw,300px);aspect-ratio:3/4;border-radius:16px;overflow:hidden;scroll-snap-align:start}

/* visit */
.visit{background:var(--ink1);border-top:1px solid var(--line)}
.visit .wrap{display:grid;grid-template-columns:1.05fr .95fr;gap:clamp(32px,6vw,80px);align-items:start}
.info{margin:32px 0 0;display:grid;border-top:1px solid var(--line)}
.info div{display:grid;grid-template-columns:96px 1fr;gap:16px;padding:18px 0;border-bottom:1px solid var(--line)}
.info dt{color:var(--mute);font-size:14px;font-weight:600;padding-top:2px}
.info dd{margin:0;font-size:17px;font-weight:600}
.info dd a{border-bottom:1px solid var(--mute)}
.visit .ctas{margin-top:28px}
.visit .ph{border-radius:24px;overflow:hidden;aspect-ratio:4/5}

footer{padding:36px 0 40px;border-top:1px solid var(--line);font-size:13px;color:var(--mute)}
footer .wrap{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}
footer b{color:var(--cream);font-weight:800}

/* mobile bar */
.mbar{display:none}

@media(max-width:1024px){.mgrid{grid-template-columns:repeat(3,minmax(0,1fr))}.facts .wrap{grid-template-columns:repeat(2,1fr)}.fact:nth-child(3){border-left:0;padding-left:0}.fact:nth-child(n+3){border-top:1px solid var(--line)}}
@media(max-width:860px){
 .nav{display:none}
 .duo{grid-template-columns:1fr;gap:0}.duo .panel:first-child .t{padding-bottom:56px}.duo .panel:last-child .t{padding-top:56px}.amp{margin:-36px auto;width:72px;height:72px;font-size:36px}.panel{min-height:340px}
 .set-grid{grid-template-columns:1fr}
 .chk .wrap,.visit .wrap{grid-template-columns:1fr}.chk .ph{aspect-ratio:4/3}.visit .ph{aspect-ratio:16/10;order:-1}
}
@media(max-width:640px){
 :root{--gut:20px}
 section{padding-block:68px}
 .hd .wrap{height:58px}.logo{font-size:17px}.hd-cta{height:36px;padding:0 14px;font-size:13px}
 html{scroll-padding-top:66px}
 .hero{display:block;min-height:0}
 .hero-bg{position:relative;inset:auto;height:auto;aspect-ratio:1305/780;object-position:50% 50%;animation:none;transform:none}
 .hero::before{background:linear-gradient(180deg,rgba(18,6,7,0) 0%,rgba(18,6,7,0) 46%,var(--ink0) 100%);bottom:auto;aspect-ratio:1305/780;height:auto}
 .hero .wrap{margin-top:-28px;padding-bottom:44px}
 .hero h1{font-size:clamp(36px,10.4vw,46px)}
 .badge{margin-bottom:16px}
 .ctas{flex-direction:column}.ctas .btn{width:100%}
 .hero .ctas .btn:nth-child(n+3){display:none}
 .facts .wrap{grid-template-columns:1fr 1fr}
 .fact{padding:18px 0 18px 16px}.fact strong{font-size:16px}
 .panel{min-height:300px}.panel .t{padding:22px}
 .set .t{padding:22px}.set h3{font-size:26px}.set .pr b{font-size:28px}
 .seg{width:100%}.seg button{flex:1;padding:0 10px}
 .chips{top:58px}
 .mgrid{grid-template-columns:1fr 1fr;gap:12px}
 .mc{border-radius:14px}.mc-t{padding:11px 12px 13px}.mc h4{font-size:14.5px}.mc p{display:none}.mc b{font-size:16px;padding-top:6px}
 .steps li{grid-template-columns:44px 1fr}
 .info div{grid-template-columns:76px 1fr;gap:12px}.info dd{font-size:16px}
 .mbar{display:grid;grid-template-columns:1.25fr 1fr 1fr;gap:8px;position:fixed;inset:auto 0 0;z-index:40;padding:10px 12px calc(10px + env(safe-area-inset-bottom,0px));background:rgba(18,6,7,.9);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-top:1px solid var(--line)}
 .mbar a{display:flex;align-items:center;justify-content:center;gap:6px;height:50px;border-radius:14px;border:1px solid rgba(246,236,223,.22);font-weight:800;font-size:15px}
 .mbar a.y{background:var(--yel);border-color:var(--yel);color:#241006}
 .mbar svg{width:17px;height:17px}
 footer{padding-bottom:calc(100px + env(safe-area-inset-bottom,0px))}
}
"""

PHONE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>'
PIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/></svg>'
CAL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>'
LIST = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>'

BODY = f"""
<header class="hd"><div class="wrap">
<a class="logo" href="#top" aria-label="대운목장 &amp; 구도로통닭 처음으로">대운목장 <i>&amp;</i> 구도로통닭</a>
<nav class="nav" aria-label="주요 메뉴"><a href="#concept">콘셉트</a><a href="#sets">세트</a><a href="#menu">메뉴</a><a href="#chicken">구도로통닭</a><a href="#visit">오시는 길</a></nav>
<a class="hd-cta" href="tel:{TEL}">{PHONE}<span>전화 예약</span></a>
</div></header>

<main>
<section class="hero" id="top">
<img class="hero-bg" src="img/sign.jpg" alt="밤에 불이 켜진 구도로통닭 &amp; 대운목장 콜라보 간판과 매장 입구" fetchpriority="high">
<div class="wrap">
<span class="badge"><b>Collaboration</b>신사본점 · 논현로152길 7</span>
<h1>1차는 고기,<br>2차는 <em>안 튀긴 통닭.</em></h1>
<p class="lead">상위 1% 생삼겹과 1++ 한우 차돌을 불판에서 굽고, 250도 오븐에 두 번 구운 구도로통닭으로 마무리합니다. 자리 옮길 필요 없이 한 테이블에서.</p>
<div class="ctas"><a class="btn y" href="tel:{TEL}">{PHONE}전화 예약 {TEL}</a><a class="btn" href="{NAVER_BOOK}" target="_blank" rel="noopener">{CAL}네이버 예약</a><a class="btn" href="#menu">{LIST}메뉴 보기</a></div>
</div>
</section>

<div class="facts"><div class="wrap">
<div class="fact"><small>OPEN</small><strong>매일 17:00 – 03:00</strong></div>
<div class="fact"><small>HOLIDAY</small><strong>연중무휴</strong></div>
<div class="fact"><small>SEATS</small><strong>90석 · 단체 모임</strong></div>
<div class="fact"><small>LOCATION</small><strong>신사 · 논현로152길 7</strong></div>
</div></div>

<section id="concept"><div class="wrap">
<span class="eyebrow">Concept</span>
<h2 class="h2">한 테이블, 두 가게</h2>
<p class="lead">고기 굽는 집과 통닭 굽는 집이 한 매장에 있습니다. 1차가 끝나도 일어날 필요가 없습니다.</p>
<div class="duo">
<div class="panel"><img src="img/m/28.jpg" alt="1++ 한우 차돌박이" loading="lazy"><div class="t"><small>1차 · 대운목장</small><h3>불판 위에서 시작</h3><p>상위 1% 미박 생삼겹, 구름목살, 1++ No.9 한우 차돌을 김치와 함께.</p></div></div>
<div class="amp" aria-hidden="true">&amp;</div>
<div class="panel"><img src="img/m/08.jpg" alt="치즈폭탄통닭" loading="lazy"><div class="t"><small>2차 · 구도로통닭</small><h3>안 튀긴 통닭으로 마무리</h3><p>밀가루 없이, 튀기지 않고 250도 오븐에서 두 번 굽습니다.</p></div></div>
</div>
</div></section>

<section class="sets" id="sets"><div class="wrap">
<span class="eyebrow">Set Menu</span>
<h2 class="h2">고르기 어려우면 한 판으로</h2>
<div class="set-grid">
<article class="set"><div class="ph"><img src="img/m/set25.jpg" alt="럭키한판 세트" loading="lazy"></div><div class="t"><span class="tag">2~3인</span><h3>럭키한판</h3><ul><li>삼겹 150g</li><li>목살 150g</li><li>등심 150g</li><li>차돌 120g</li></ul><div class="pr"><b>109,000<small>원</small></b><a href="tel:{TEL}">예약하기</a></div></div></article>
<article class="set"><div class="ph"><img src="img/m/set26.jpg" alt="대운한판 세트" loading="lazy"></div><div class="t"><span class="tag">4~5인</span><h3>대운한판</h3><ul><li>삼겹 300g</li><li>목살 300g</li><li>등심 200g</li><li>차돌 240g</li></ul><div class="pr"><b>179,000<small>원</small></b><a href="tel:{TEL}">예약하기</a></div></div></article>
</div>
</div></section>

<section id="menu"><div class="wrap">
<div class="menu-hd"><div><span class="eyebrow">Menu</span><h2 class="h2">메뉴</h2></div>
<div class="seg" role="tablist" aria-label="가게 선택"><button type="button" role="tab" aria-selected="true" data-pane="daeun">대운목장</button><button type="button" role="tab" aria-selected="false" data-pane="gudoro">구도로통닭</button></div></div>
<div class="pane" id="pane-daeun">
<div class="chips" role="group" aria-label="대운목장 분류">{chips(DAEUN, "daeun")}</div>
<div class="mgrid">{cards(DAEUN, "daeun")}</div>
</div>
<div class="pane" id="pane-gudoro">
<div class="chips" role="group" aria-label="구도로통닭 분류">{chips(GUDORO, "gudoro")}</div>
<div class="mgrid">{cards(GUDORO, "gudoro")}</div>
</div>
<p class="mnote">메뉴·가격·사진은 네이버 플레이스 기준이며 매장 사정에 따라 바뀔 수 있습니다.</p>
</div></section>

<section class="chk" id="chicken"><div class="wrap">
<div class="ph"><img src="img/p2.jpg" alt="치즈를 올린 구도로통닭 철판 통닭" loading="lazy"><div class="stamp"><span>밀가루 NO</span><span>튀김 NO</span></div></div>
<div>
<span class="eyebrow">Gudoro Tongdak</span>
<h2 class="h2">건강한데,<br><em>부드럽고 맛있다.</em></h2>
<p class="lead">튀김옷을 입히지 않고 기름에 튀기지 않았습니다. 겉은 고소하고 속살은 결대로 부드럽게 찢어집니다. 고기 먹은 뒤에도 부담 없이 들어가는 통닭.</p>
<ol class="steps">
<li><span>01</span><div><b>250도 전기오븐에서 두 번</b><p>한 번 굽고, 한 번 더 구워 기름은 빼고 육즙은 남깁니다.</p></div></li>
<li><span>02</span><div><b>밀가루도 튀김옷도 없이</b><p>겉은 바삭하게, 가슴살까지 촉촉하게.</p></div></li>
<li><span>03</span><div><b>철판 위에 소스와 치즈</b><p>양념, 마늘, 크림, 100% 자연산 치즈까지 14가지.</p></div></li>
</ol>
</div>
</div></section>

<section style="padding-top:0"><div class="wrap">
<span class="eyebrow">Gallery</span>
<h2 class="h2">오늘 테이블 위</h2>
<div class="gal" tabindex="0" aria-label="매장 사진">{"".join(f'<figure><img src="img/{f}.jpg" alt="{e(a)}" loading="lazy"></figure>' for f, a in GALLERY)}</div>
</div></section>

<section class="visit" id="visit"><div class="wrap">
<div>
<span class="eyebrow">Visit</span>
<h2 class="h2">연중무휴,<br>새벽 3시까지</h2>
<dl class="info">
<div><dt>매장</dt><dd>대운목장 &amp; 구도로통닭 신사본점</dd></div>
<div><dt>주소</dt><dd>서울 강남구 논현로152길 7</dd></div>
<div><dt>영업</dt><dd>매일 오후 5시 – 새벽 3시 · 연중무휴</dd></div>
<div><dt>좌석</dt><dd>90석 · 단체 모임 가능</dd></div>
<div><dt>예약</dt><dd><a href="tel:{TEL}">{TEL}</a></dd></div>
</dl>
<div class="ctas"><a class="btn y" href="{MAP}" target="_blank" rel="noopener">{PIN}네이버 지도로 길찾기</a><a class="btn" href="{NAVER}" target="_blank" rel="noopener">네이버 플레이스</a></div>
</div>
<div class="ph"><img src="img/e13.jpg" alt="생맥주 잔을 부딪치는 손님들" loading="lazy"></div>
</div></section>
</main>

<footer><div class="wrap"><span><b>대운목장 &amp; 구도로통닭</b> 신사본점 · 서울 강남구 논현로152길 7 · {TEL}</span><span>굽는 건 대운목장, 마무리는 구도로통닭</span></div></footer>

<nav class="mbar" aria-label="빠른 연결"><a class="y" href="tel:{TEL}">{PHONE}전화 예약</a><a href="{NAVER_BOOK}" target="_blank" rel="noopener">{CAL}예약</a><a href="#menu">{LIST}메뉴</a></nav>

<script>
(()=>{{
const seg=[...document.querySelectorAll('.seg button')];
const show=k=>{{seg.forEach(b=>b.setAttribute('aria-selected',b.dataset.pane===k));document.querySelectorAll('.pane').forEach(p=>p.hidden=p.id!=='pane-'+k)}};
seg.forEach(b=>b.onclick=()=>show(b.dataset.pane));show('daeun');
document.querySelectorAll('.chip').forEach(c=>c.onclick=()=>{{
 const br=c.dataset.brand,cat=c.dataset.cat;
 document.querySelectorAll('.chip[data-brand="'+br+'"]').forEach(x=>x.setAttribute('aria-pressed',x===c));
 document.querySelectorAll('.mc[data-brand="'+br+'"]').forEach(m=>m.hidden=!(cat==='all'||m.dataset.cat===cat));
}});
}})();
</script>
"""

FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">'
DESC = "1차는 고기, 2차는 밀가루·튀김 없이 250도 오븐에 두 번 구운 통닭. 대운목장 & 구도로통닭 신사본점. 매일 오후 5시~새벽 3시, 연중무휴, 90석."

artifact = f"""<title>대운목장 &amp; 구도로통닭</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="claude:search" content="대운목장과 구도로통닭 콜라보 매장 신사본점 홈페이지. 밤 간판 사진 첫 화면, 세트·메뉴 사진 카드, 모바일 하단 예약 바.">
<meta name="claude:viewport-fit-sides" content="cover">
{FONTS}
<style>{CSS}</style>
{BODY}"""

prod = f"""<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>대운목장 &amp; 구도로통닭 신사본점</title>
<meta name="description" content="{DESC}">
<meta name="theme-color" content="#120607">
<meta property="og:title" content="대운목장 &amp; 구도로통닭 신사본점">
<meta property="og:description" content="1차는 고기, 2차는 안 튀긴 통닭. 서울 강남구 논현로152길 7 · {TEL}">
<meta property="og:image" content="/daeun-home/img/sign.jpg">
<meta property="og:type" content="website">
<link rel="preconnect" href="https://cdn.jsdelivr.net">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<script type="application/ld+json">{{"@context":"https://schema.org","@type":"Restaurant","name":"대운목장 & 구도로통닭 신사본점","telephone":"{TEL}","address":{{"@type":"PostalAddress","streetAddress":"논현로152길 7","addressLocality":"강남구","addressRegion":"서울","addressCountry":"KR"}},"openingHours":"Mo-Su 17:00-03:00","servesCuisine":["고기구이","통닭"],"image":"/daeun-home/img/sign.jpg"}}</script>
<style>{CSS.replace('"Pretendard"','"Pretendard Variable","Pretendard"')}</style>
</head>
<body>
{BODY.replace('src="img/', 'src="/daeun-home/img/')}
</body>
</html>
"""

open(os.path.join(SITE, "index.html"), "w").write(artifact)
os.makedirs(PUBLIC, exist_ok=True)
open(os.path.join(PUBLIC, "index.html"), "w").write(prod)
dst = os.path.join(PUBLIC, "img")
if os.path.exists(dst):
    shutil.rmtree(dst)
shutil.copytree(os.path.join(SITE, "img"), dst)
print("ok", os.path.join(SITE, "index.html"), PUBLIC)
