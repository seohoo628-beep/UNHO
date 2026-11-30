// 자막 이미지 생성: node sub_render.js <units.json> <출력폴더>
// units.json: [["흰 줄","노란 줄"], ...]  → sub_01.png ...
const {chromium}=require('playwright');const fs=require('fs');const path=require('path');
const F='file:///home/user/unho/.claude/skills/ppt-master/assets/fonts/Pretendard/Pretendard-ExtraBold.otf';
(async()=>{const units=JSON.parse(fs.readFileSync(process.argv[2]));const out=process.argv[3];
const b=await chromium.launch();const p=await b.newPage({viewport:{width:1080,height:1920}});
for(let i=0;i<units.length;i++){const [a,c]=units[i];const big=(c||'').length>13?68:82;
await p.setContent(`<style>@font-face{font-family:PB;src:url(${F})}body{margin:0;width:1080px;height:1920px;background:transparent;font-family:PB}
.g{position:absolute;left:0;right:0;bottom:0;height:900px;background:linear-gradient(180deg,rgba(0,0,0,0),rgba(0,0,0,.62))}
.w{position:absolute;left:40px;right:40px;top:1300px;text-align:center}
.a,.b{letter-spacing:-.02em;line-height:1.28;-webkit-text-stroke:10px rgba(0,0,0,.78);paint-order:stroke fill;text-shadow:0 6px 24px rgba(0,0,0,.5)}
.a{font-size:66px;color:#fff}.b{font-size:${big}px;color:#FFD970;margin-top:6px}</style>
<div class=g></div><div class=w><div class=a>${a||''}</div><div class=b>${c||''}</div></div>`);
await p.evaluate(()=>document.fonts.ready);await p.screenshot({path:path.join(out,`sub_${String(i+1).padStart(2,'0')}.png`),omitBackground:true});}
await b.close()})();
