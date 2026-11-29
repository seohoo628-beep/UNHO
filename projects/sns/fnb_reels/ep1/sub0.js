const {chromium}=require('playwright');
const S=[['맛은 자신 있는데','손님이 없는 가게?'],['이유가 뭘까요?','전문가한테 물어봤어요!']];
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1080,height:1920}});
for(let i=0;i<S.length;i++){await p.setContent(`<style>@font-face{font-family:PB;src:url(file:///home/user/unho/.claude/skills/ppt-master/assets/fonts/Pretendard/Pretendard-ExtraBold.otf)}
body{margin:0;width:1080px;height:1920px;background:transparent;font-family:PB}
.g{position:absolute;left:0;right:0;bottom:0;height:900px;background:linear-gradient(180deg,rgba(0,0,0,0),rgba(0,0,0,.6))}
.w{position:absolute;left:40px;right:40px;top:1300px;text-align:center}
.a,.b{letter-spacing:-.02em;line-height:1.28;-webkit-text-stroke:10px rgba(0,0,0,.78);paint-order:stroke fill;text-shadow:0 6px 24px rgba(0,0,0,.5)}
.a{font-size:70px;color:#fff}.b{font-size:86px;color:#FFD970;margin-top:6px}</style>
<div class=g></div><div class=w><div class=a>${S[i][0]}</div><div class=b>${S[i][1]}</div></div>`);await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:`hsub${i+1}.png`,omitBackground:true});}
await b.close()})();
