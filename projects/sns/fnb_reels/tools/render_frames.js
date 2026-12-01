// HTML(CSS 애니메이션)을 프레임 PNG로 굽는다. 사용: node render_frames.js <html> <출력폴더> <초> <fps>
const { chromium } = require('playwright');
(async () => {
  const [html, out, dur, fps] = process.argv.slice(2);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  await p.goto('file://' + html); await p.waitForLoadState('networkidle'); await p.evaluate(() => document.fonts.ready);
  const n = Math.round(dur * fps);
  for (let i = 0; i < n; i++) {
    await p.evaluate(t => { document.getAnimations().forEach(a => { a.pause(); a.currentTime = t; }); }, i * 1000 / fps);
    await p.screenshot({ path: `${out}/f${String(i).padStart(4, '0')}.png` });
  }
  await b.close();
})();
