F='file:///home/user/unho/.claude/skills/ppt-master/assets/fonts/Pretendard/'
scenes=[]  # (start,len,html)
def feat(items): return ''.join(f'<li style="--i:{i}">{t}</li>' for i,t in enumerate(items))
def prod(no,tag,name,head,items,img,cls='card',note=''):
    return f'''<div class="pl"><div class="{cls}"><img src="img/{img}"></div></div>
<div class="pr"><div class="no r" style="--d:.25s">{no}<span>{tag}</span></div><div class="nm r" style="--d:.4s">{name}</div><div class="hd r" style="--d:.6s">{head}</div><div class="bar r" style="--d:.75s"></div><ul>{feat(items)}</ul>{f'<div class="nt r" style="--d:1.9s">{note}</div>' if note else ''}</div>'''
def stat(n,l,i): return f'<div class="st r" style="--d:{0.5+i*0.25}s"><b>{n}</b><span>{l}</span></div>'
def ch(t,d,i): return f'<div class="ch r" style="--d:{0.5+i*0.12}s"><b>{t}</b><span>{d}</span></div>'
S=[
 (0,4.0,'intro','''<div class="ic"><img class="ilogo r" style="--d:.2s" src="../logo/judang_logo_horizontal.png"><div class="ibar r" style="--d:.5s"></div><div class="ititle r" style="--d:.65s">주당의비결 제품소개</div><div class="isub r" style="--d:.9s">튜브앰플 · 정제 · 젤리스틱</div></div>'''),
 (4.0,6.5,'p alt wide','''<div class="wt"><div class="k r" style="--d:.2s">BRAND IN NUMBERS</div><div class="h r" style="--d:.35s">숫자가 먼저 말합니다</div></div><div class="sts">'''+stat('200억+','커머스 누적 매출',0)+stat('2,529만','브랜디드 콘텐츠 누적 조회수',1)+stat('2,321건','네이버·쿠팡 누적 구매 리뷰',2)+stat('830만','파트너 크리에이터 합산 구독자',3)+'''</div><div class="fn r" style="--d:1.7s">조회수는 유튜브 PPL·브랜디드 콘텐츠 25건 합산 · 출처: 운호컴퍼니 회사소개서 2026.11</div>'''),
 (10.5,6.0,'p',prod('01','NEW','튜브앰플','숙취해소 인체적용시험 원료, 그대로',['정향꽃봉오리추출물 250mg','리포좀 글루타치온 100mg','자몽맛 · 10mL × 15포'],'amp1.png')),
 (16.5,6.5,'p alt','''<div class="pl"><div class="cut"><img src="img/amp2c.png"></div></div><div class="pr"><div class="no r" style="--d:.25s">01<span>NEW</span></div><div class="nm r" style="--d:.4s">튜브앰플</div><div class="hd r" style="--d:.6s">물 없이, 돌려 따서 한 포</div><div class="bar r" style="--d:.75s"></div><div class="mini">'''+stat('65.1%↓','혈중 아세트알데히드',1)+stat('2.5배+','제거 속도',2)+stat('55.3%↓','숙취 정도 점수',3)+'''</div><div class="fn2 r" style="--d:1.8s">원료 인체적용시험 결과 · 위약 대비 · 성인 남성 16명 · 250mg 단회 섭취 (J Med Food, 2018)</div></div>'''),
 (23.0,5.5,'p',prod('02','','정제','2022년 출시 스테디셀러',['1회분당 호박산 600mg','3.9g × 10포 개별 포장','가방·파우치에 넣는 휴대형'],'tab_box6.png')),
 (28.5,5.5,'p alt','''<div class="pl two"><div class="card"><img src="img/blister_f.png"></div><div class="card"><img src="img/blister_b.png"></div></div>
<div class="pr"><div class="no r" style="--d:.25s">02</div><div class="nm r" style="--d:.4s">정제</div><div class="hd r" style="--d:.6s">FIRST · NEXT · LAST</div><div class="bar r" style="--d:.75s"></div><ul>'''+feat(['2정씩 3단계 섭취 순서 표기','쿠팡 단일 제품 리뷰 1,006건','HACCP 인증 마크 표기'])+'''</ul></div>'''),
 (34.0,6.0,'p',prod('03','리뉴얼','젤리스틱','물 없이, 한 포씩',['복숭아맛 젤리스틱','정향꽃봉오리추출물 250mg / 1포','15g × 10포 · 2027년 1월 출시 예정'],'jelly_box.png','card tall')),
 (40.0,7.0,'p alt wide','''<div class="wt"><div class="k r" style="--d:.2s">DISTRIBUTION</div><div class="h r" style="--d:.35s">이미 돌아가고 있는 8개 판매 채널</div></div><div class="chs">'''+ch('편의점','세븐일레븐',0)+ch('군 유통','전 군 PX',1)+ch('약국·특판','약국 1,000여 곳 · 창고형 약국 도매',2)+ch('면세','인천공항 경복궁면세점',3)+ch('온라인','쿠팡 로켓 · 올리브영 온라인 · 카카오 선물하기',4)+ch('공동구매','유튜버·공구 셀러 네트워크',5)+ch('음주 현장','티오더 협업 주류 매장 300곳',6)+ch('해외','몽골 GS25 판매 · 태국 진출 준비',7)+'''</div>'''),
 (47.0,5.0,'end','''<div class="ic"><img class="elogo r" style="--d:.3s" src="../logo/judang_logo_horizontal.png"><div class="esub r" style="--d:.7s">SECRET OF JUDANG</div><div class="etag r" style="--d:1.0s">주당이 직접 만들었소. 한바탕 즐겨보시오.</div></div>'''),
]
body=''
for st,ln,cls,h in S:
    body+=f'<section class="s {cls}" style="--st:{st}s;--ln:{ln}s">{h}</section>\n'
html=f'''<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{{font-family:PB;src:url({F}Pretendard-Bold.otf)}}@font-face{{font-family:PS;src:url({F}Pretendard-SemiBold.otf)}}@font-face{{font-family:PM;src:url({F}Pretendard-Medium.otf)}}@font-face{{font-family:PR;src:url({F}Pretendard-Regular.otf)}}
*{{margin:0;padding:0;box-sizing:border-box}}
body{{width:1920px;height:1080px;overflow:hidden;background:#f3ecdd;font-family:PR,"Malgun Gothic",sans-serif;color:#17204a}}
.s{{position:absolute;inset:0;opacity:0;animation:show var(--ln) linear var(--st) both;background:radial-gradient(1400px 900px at 30% 45%,#fbf7ee 0%,#f1e9d9 65%,#e8decb 100%)}}
.s.alt{{background:radial-gradient(1400px 900px at 30% 45%,#1d2757 0%,#111838 60%,#0a0f26 100%);color:#f4ecdc}}
.s.intro,.s.end{{background:radial-gradient(1200px 800px at 50% 45%,#fbf7ee 0%,#f1e9d9 70%,#e6dbc6 100%)}}
@keyframes show{{0%{{opacity:0}}7%{{opacity:1}}92%{{opacity:1}}100%{{opacity:0}}}}
.s.end{{animation-name:showend}}
@keyframes showend{{0%{{opacity:0}}10%{{opacity:1}}68%{{opacity:1}}100%{{opacity:0}}}}
.r{{opacity:0;animation:rise .7s cubic-bezier(.2,.7,.2,1) calc(var(--st) + var(--d)) both}}
@keyframes rise{{from{{opacity:0;transform:translateY(36px)}}to{{opacity:1;transform:none}}}}
.ic{{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center}}
.ilogo{{width:560px}}.ibar{{width:120px;height:3px;background:#b98d45;margin:38px 0 34px}}
.ititle{{font-family:PB;font-size:92px;letter-spacing:-.02em}}.isub{{font-family:PM;font-size:38px;color:#8a6a2f;letter-spacing:.12em;margin-top:26px}}
.elogo{{width:860px}}.esub{{font-family:PM;font-size:34px;letter-spacing:.55em;margin-top:44px;color:#17204a}}.etag{{font-family:PM;font-size:36px;color:#8a6a2f;margin-top:34px}}
.pl{{position:absolute;left:110px;top:110px;width:860px;height:860px;display:flex;align-items:center;justify-content:center;gap:36px}}
.card{{width:820px;height:820px;border-radius:40px;overflow:hidden;box-shadow:0 50px 100px rgba(40,28,8,.28);animation:zoom var(--ln) linear var(--st) both}}
.alt .card{{box-shadow:0 50px 100px rgba(0,0,0,.55),0 0 0 2px rgba(212,170,95,.4)}}
.card img{{width:100%;height:100%;object-fit:cover}}
.card.tall{{width:640px}}
.two .card{{width:400px;height:540px;border-radius:30px}}
.cut{{width:860px;animation:zoom var(--ln) linear var(--st) both;filter:drop-shadow(0 40px 60px rgba(0,0,0,.5))}}.cut img{{width:100%}}
@keyframes zoom{{from{{transform:scale(1)}}to{{transform:scale(1.06)}}}}
.pr{{position:absolute;left:1070px;top:0;bottom:0;width:760px;display:flex;flex-direction:column;justify-content:center}}
.no{{font-family:PB;font-size:44px;color:#b98d45;letter-spacing:.08em;display:flex;align-items:center;gap:20px}}
.no span:not(:empty){{font-family:PS;font-size:24px;letter-spacing:.2em;color:#fff;background:#b3261e;padding:7px 16px 6px;border-radius:8px}}
.nm{{font-family:PB;font-size:118px;letter-spacing:-.03em;line-height:1.12;margin-top:10px}}
.hd{{font-family:PS;font-size:46px;margin-top:22px;color:#3a4478;word-break:keep-all;line-height:1.3}}.alt .hd{{color:#e2bf7e}}
.bar{{width:96px;height:3px;background:#b98d45;margin:40px 0 34px}}
ul{{list-style:none}}li{{font-family:PM;font-size:38px;line-height:1.3;padding:15px 0 15px 34px;position:relative;opacity:0;animation:rise .6s cubic-bezier(.2,.7,.2,1) calc(var(--st) + 1s + var(--i) * .28s) both}}
li{{word-break:keep-all}}

.wt{{position:absolute;left:120px;top:120px}}.wt .k{{font-family:PM;font-size:30px;letter-spacing:.4em;color:#e2bf7e}}.wt .h{{font-family:PB;font-size:80px;letter-spacing:-.02em;margin-top:18px}}
.sts{{position:absolute;left:120px;right:120px;top:400px;display:grid;grid-template-columns:repeat(4,1fr);gap:28px}}
.st{{border-top:3px solid #b98d45;padding-top:34px;display:flex;flex-direction:column}}
.st b{{font-family:PB;font-size:104px;letter-spacing:-.03em;color:#f0d49a;line-height:1}}.st span{{font-family:PM;font-size:32px;margin-top:22px;color:#dfe3f2;line-height:1.35}}
.fn{{position:absolute;left:120px;bottom:90px;font-family:PR;font-size:24px;color:#9aa3c7}}
.mini{{display:grid;grid-template-columns:repeat(3,1fr);gap:22px}}.mini .st b{{font-size:66px}}.mini .st span{{font-size:27px;margin-top:14px}}.mini .st{{padding-top:24px}}
.fn2{{font-family:PR;font-size:22px;color:#9aa3c7;margin-top:36px;line-height:1.5}}
.chs{{position:absolute;left:120px;right:120px;top:370px;display:grid;grid-template-columns:repeat(4,1fr);gap:26px}}
.ch{{background:rgba(255,255,255,.06);border:1px solid rgba(226,191,126,.35);border-radius:22px;padding:34px 30px;height:250px;display:flex;flex-direction:column}}
.ch b{{font-family:PB;font-size:46px;color:#f0d49a}}.ch span{{font-family:PM;font-size:29px;line-height:1.45;margin-top:18px;color:#e8ebf7;word-break:keep-all}}
li:before{{content:"";position:absolute;left:0;top:35px;width:12px;height:12px;border-radius:50%;background:#b98d45}}
</style></head><body>{body}</body></html>'''
open('intro.html','w',encoding='utf-8').write(html)
