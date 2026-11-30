H='<!doctype html><html lang="ko"><head><meta charset="utf-8"><link rel="stylesheet" href="base.css"></head><body>{}<div class="cta"><b>더 많은 자료</b>는 @choiunho_ 릴스에 댓글 \'진단\'을 남기시면 자료실 링크로 받아보실 수 있습니다. 매주 새 자료가 추가됩니다.</div><div class="foot"><span>최운호 · 매장 매출 진단</span><span>instagram.com/choiunho_</span></div></body></html>'
def top(k,t,s,meta=True): return f'<div class="top"><div><div class="k">{k}</div><h1>{t}</h1><div class="sub">{s}</div></div>'+('<div class="meta">매장명<i></i><br>작성일<i></i></div>' if meta else '')+'</div>'
def sec(n,t,d,body): return f'<div class="sec"><div class="sh"><span class="sn">{n}</span><span class="st">{t}</span></div><div class="sd">{d}</div>{body}</div>'
docs={}
# 02 메뉴판 정리 양식
rows=''.join('<tr>'+''.join('<td style="height:6.6mm"></td>' for _ in range(5))+'</tr>' for _ in range(9))
docs['02_메뉴판_정리_양식']=H.format(top('MENU WORKSHEET','메뉴판 정리 양식','메뉴를 늘리기 전에, 손님이 1분 안에 고르게 만듭니다.')+
 '<div class="how"><b>쓰는 법</b> 지난 한 달 판매 기록을 옆에 두고 ①부터 순서대로 채우세요. 30분이면 끝납니다.</div>'+
 sec('①','메뉴별 한 달 판매량','POS나 주문 기록에서 많이 팔린 순으로 적습니다. 남는 돈은 대략이어도 됩니다.',
  '<table><tr><th style="width:34%">메뉴</th><th>한 달 판매</th><th>가격</th><th>한 그릇 남는 돈</th><th>표시</th></tr>'+rows+'</table>')+
 sec('②','대표 메뉴 3개 고르기','판매량이 많고 남는 돈도 괜찮은 메뉴. 사장님이 제일 자신 있는 메뉴면 더 좋습니다.',
  ''.join(f'<div class="r"><span class="box"></span>대표 {i}&nbsp;&nbsp;<span style="display:inline-block;width:60mm;border-bottom:1px solid #b9bcc4"></span>&nbsp;&nbsp;이유: <span style="display:inline-block;width:62mm;border-bottom:1px solid #b9bcc4"></span></div>' for i in (1,2,3)))+
 sec('③','메뉴판 배치 원칙','배치를 바꿀 때 아래 순서를 지킵니다.',
  '<div class="r"><span class="box"></span><b>맨 위</b>: 대표 메뉴 3개를 크게, 사진은 이 셋에만</div><div class="r"><span class="box"></span><b>가운데</b>: 나머지 식사 메뉴를 작게, 비슷한 메뉴끼리 묶기</div><div class="r"><span class="box"></span><b>맨 아래</b>: 사이드·음료·주류</div><div class="r"><span class="box"></span>한 달 동안 거의 안 팔린 메뉴는 빼거나 아래로</div><div class="r"><span class="box"></span>처음 온 손님에게 보여 주고 1분 안에 주문을 정하는지 확인</div>'))
# 03 테이블 인원 집계표
days=['월','화','수','목','금','토','일']
trs=''.join(f'<tr><td style="font-weight:600">{d}</td>'+''.join('<td style="height:9.4mm"></td>' for _ in range(8))+'</tr>' for d in days)
docs['03_테이블_인원_집계표']=H.format(top('TABLE COUNT SHEET','테이블 인원 집계표','손님이 몇 명씩 오는지 알아야, 자리를 제대로 짤 수 있습니다.')+
 '<div class="how"><b>쓰는 법</b> 일주일 동안 손님 팀이 들어올 때마다 해당 칸에 바를 정(正)자로 표시하세요. 계산대 옆에 붙여 두면 직원도 함께 셀 수 있습니다.</div>'+
 sec('①','일주일 집계','점심과 저녁을 나눠서 셉니다.',
  '<table><tr><th rowspan="2" style="width:9%">요일</th><th colspan="4" style="text-align:center">점심 (팀 수)</th><th colspan="4" style="text-align:center">저녁 (팀 수)</th></tr><tr><th>1명</th><th>2명</th><th>3명</th><th>4명+</th><th>1명</th><th>2명</th><th>3명</th><th>4명+</th></tr>'+trs+
  '<tr><td style="font-weight:700">합계</td>'+''.join('<td style="height:8mm;background:#f6f3ec"></td>' for _ in range(8))+'</tr></table>')+
 sec('②','결과 읽기','합계에서 가장 많은 인원을 확인하고, 지금 테이블과 비교합니다.',
  '<div class="r">점심에 가장 많은 팀 인원: <span style="display:inline-block;width:22mm;border-bottom:1px solid #b9bcc4"></span>명&nbsp;&nbsp;&nbsp;저녁에 가장 많은 팀 인원: <span style="display:inline-block;width:22mm;border-bottom:1px solid #b9bcc4"></span>명</div><div class="r">지금 테이블: 2인석 <span style="display:inline-block;width:14mm;border-bottom:1px solid #b9bcc4"></span>개 · 4인석 <span style="display:inline-block;width:14mm;border-bottom:1px solid #b9bcc4"></span>개 · 기타 <span style="display:inline-block;width:14mm;border-bottom:1px solid #b9bcc4"></span>개</div><div class="r"><span class="box"></span>가장 많은 인원에 맞는 테이블이 가장 많은가</div><div class="r"><span class="box"></span>4인석은 붙이고 떼기 쉬운 2인석 두 개로 바꿀 수 있는가</div><div class="r"><span class="box"></span>바꾼 뒤 2주 동안 다시 세어 비교했는가</div>'))
# 04 추천 멘트 모음
ments=[('주문받을 때','"[대표 메뉴] 드시는 분들은 [사이드]도 같이 많이 드세요."'),('주문받을 때','"처음 오셨으면 [대표 메뉴]부터 드셔 보세요. 저희 집에서 제일 잘 나가요."'),
 ('음료·주류','"식사랑 같이 [음료/주류] 한 잔 드릴까요?"'),('음료·주류','"[메뉴]에는 [주류]가 잘 어울려요."'),
 ('양이 애매할 때','"두 분이시면 [메뉴] 하나에 [사이드] 하나 추가하시면 딱 맞아요."'),('양이 애매할 때','"[메뉴]는 양이 좀 적은 편이라, [공깃밥/사리] 추가하시는 분이 많아요."'),
 ('식사 중간','"[사이드] 하나 더 드릴까요? 지금 막 새로 했어요."'),('마무리','"후식으로 [디저트/음료] 있는데 드셔 보세요."'),
 ('계산할 때','"다음에 오시면 [신메뉴/계절 메뉴]도 한번 드셔 보세요."'),('계산할 때','"리뷰 남겨 주시면 다음 방문 때 [서비스] 드려요."')]
items=''.join(f'<div class="r"><span class="box"></span><b style="color:#9a7b3c;display:inline-block;width:27mm">{a}</b>{b}</div>' for a,b in ments)
docs['04_추천_멘트_모음']=H.format(top('UPSELL SCRIPT','추천 한마디 멘트 모음','손님을 늘리기 전에, 온 손님에게 한 접시 더.')+
 '<div class="how"><b>쓰는 법</b> [ ] 안을 우리 가게 메뉴로 바꿔 직원 모두가 같은 문장을 쓰게 하세요. 강요가 아니라 고민을 덜어 주는 추천입니다. 한 번에 한 문장만 씁니다.</div>'+
 sec('①','상황별 멘트 10개','쓸 문장에 체크하고 [ ]를 채우세요.',items)+
 sec('②','우리 가게 확정 멘트','직원 교육용으로 2~3개만 골라 적어 두세요.','<div class="line"></div><div class="line"></div><div class="line"></div>')+
 sec('③','지킬 것','추천이 부담이 되지 않게 합니다.','<div class="r"><span class="box"></span>손님이 거절하면 다시 권하지 않는다</div><div class="r"><span class="box"></span>가격을 함께 말한다</div><div class="r"><span class="box"></span>2주 동안 추가 주문 수를 세어 효과를 본다</div>'))
# 05 리뷰 답글 AI 요청문
docs['05_리뷰_답글_AI_요청문']=H.format(top('REVIEW REPLY PROMPTS','리뷰 답글 AI 요청문','10분이면 밀린 답글을 끝냅니다. 한 군데만 직접 고치세요.',False)+
 '<div class="how"><b>쓰는 법</b> ChatGPT·Claude 같은 AI 채팅에 아래 문장을 붙여넣고, [ ] 안을 채운 뒤 리뷰 원문을 붙이세요. 나온 답글은 그대로 올리지 말고 손님 이름이나 메뉴 한 군데를 직접 고칩니다.</div>'+
 sec('①','칭찬 리뷰','고마움 + 메뉴 언급 + 다음 방문 이유.',
  '<div class="q">우리 가게는 [가게 이름]이고 [업종/대표 메뉴]를 팔아.\n아래 리뷰에 사장님 답글을 써줘. 조건:\n- 3문장, 존댓말, [우리 가게 말투: 정 많은/깔끔한]\n- 손님이 말한 메뉴를 한 번 언급\n- 다음에 와서 먹어볼 메뉴 하나 추천\n- 이모지와 과장 없이\n리뷰: <b>[리뷰 원문 붙여넣기]</b></div>')+
 sec('②','불만 리뷰','변명 대신 사과 + 실제 조치 + 다시 와 달라는 부탁.',
  '<div class="q">아래 불만 리뷰에 사장님 답글을 써줘. 조건:\n- 4문장 이내, 존댓말\n- 첫 문장은 변명 없이 사과\n- 우리가 실제로 바꾼 조치: <b>[예: 포장 용기 교체, 대기 안내 개선]</b>\n- 손님 탓으로 들리는 말, 할인 약속은 넣지 마\n리뷰: <b>[리뷰 원문 붙여넣기]</b></div>')+
 sec('③','한 번에 여러 개','밀린 답글을 몰아서 처리할 때.',
  '<div class="q">아래 리뷰 [N]개에 각각 사장님 답글을 써줘. 리뷰마다 다른 문장으로,\n각 2~3문장, 존댓말, 손님이 말한 메뉴를 한 번씩 언급해줘.\n[리뷰 1]\n[리뷰 2]\n[리뷰 3]</div>')+
 sec('④','올리기 전 확인','사람이 쓴 답글로 보이게.','<div class="r"><span class="box"></span>손님 이름이나 메뉴를 한 군데 직접 고쳤다</div><div class="r"><span class="box"></span>모든 답글이 같은 문장으로 시작하지 않는다</div><div class="r"><span class="box"></span>불만 리뷰에 적은 조치를 실제로 했다</div>'))
for k,v in docs.items(): open(k+'.html','w',encoding='utf-8').write(v)
print(list(docs))
