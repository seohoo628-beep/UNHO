const {chromium}=require('playwright');
const caps=[['BANGKOK · TONIGHT','오늘 밤, 방콕'],['WITH GOOD PEOPLE','좋은 사람들과, 한 잔'],['THE NIGHT IS LONG','밤은 길고, 우리는 여유롭게']];
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1080,height:1920}});
for(let i=0;i<caps.length;i++){await p.setContent(`<style>@font-face{font-family:PT;src:url(file:///home/user/unho/.claude/skills/ppt-master/assets/fonts/Pretendard/Pretendard-SemiBold.otf)}@font-face{font-family:PM;src:url(file:///home/user/unho/.claude/skills/ppt-master/assets/fonts/Pretendard/Pretendard-Medium.otf)}
body{margin:0;width:1080px;height:1920px;background:transparent}
.g{position:absolute;left:0;right:0;bottom:0;height:820px;background:linear-gradient(180deg,rgba(5,8,22,0),rgba(5,8,22,.78))}
.e{position:absolute;left:0;right:0;top:1470px;text-align:center;font-family:PM;font-size:30px;letter-spacing:.5em;color:#e2bf7e}
.l{position:absolute;left:50%;top:1532px;width:90px;height:2px;margin-left:-45px;background:#e2bf7e}
.k{position:absolute;left:0;right:0;top:1562px;text-align:center;font-family:PT;font-size:76px;letter-spacing:-.01em;color:#fff;text-shadow:0 4px 30px rgba(0,0,0,.55)}</style>
<div class=g></div><div class=e>${caps[i][0]}</div><div class=l></div><div class=k>${caps[i][1]}</div>`);await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:`cap${i+1}.png`,omitBackground:true});}
await b.close()})();
