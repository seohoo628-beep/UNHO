// 사용: node render.js [snap]  — snap이면 지정 시점 스틸만, 아니면 30fps 전체 프레임
const { chromium } = require('playwright'); const path=require('path'); const fs=require('fs');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1080,height:1920},deviceScaleFactor:1});
p.on('pageerror',e=>console.log('pageerror',e.message));
await p.goto('file://'+path.resolve(__dirname,'index.html'),{waitUntil:'load',timeout:30000});
await p.evaluate(()=>document.fonts.ready.then(()=>1));await p.waitForTimeout(500);
const snap=process.argv[2]==='snap'; const out=path.resolve(__dirname,snap?'snaps':'frames'); fs.mkdirSync(out,{recursive:true});
const times= snap? [1.0,5.3,8.2,13.9,18.7,20.2,22.8,25.5,29]: [...Array(900).keys()].map(i=>i/30);
let cur=0;
for(let i=0;i<times.length;i++){
 while(cur+0.1<times[i]){cur+=0.1;await p.evaluate(t=>{window.tl.seek(t,false);return 1},cur);}
 cur=times[i];await p.evaluate(t=>{window.tl.seek(t,false);return window.syncLive(t)},cur);
 await p.screenshot({path:`${out}/${String(i).padStart(4,'0')}.jpg`,type:'jpeg',quality:92,timeout:20000});
 if(i%100===0)console.log('frame',i);}
await b.close();})().catch(e=>{console.log('X',e.message.slice(0,200));process.exit(1)});
