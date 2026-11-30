const { chromium } = require('playwright'); const fs = require('fs');
const [dir, out] = process.argv.slice(2);
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 2000, height: 720 } });
  const imgs = [1,2,3,4,5,6,7,8].map((i) => 'data:image/png;base64,' + fs.readFileSync(`${dir}/pdf-p${i}.png`).toString('base64'));
  await p.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(4,1fr);gap:6px;background:#888">${imgs.map((s) => `<img src="${s}" style="width:100%">`).join('')}</body>`);
  await p.waitForTimeout(500); await p.screenshot({ path: out, fullPage: true }); await b.close(); })();
