const { chromium } = require('playwright'); const fs = require('fs');
const [src, out, x, y, w, h] = process.argv.slice(2);
(async () => { const b = await chromium.launch(); const p = await b.newPage();
  const s = 'data:image/png;base64,' + fs.readFileSync(src).toString('base64');
  const d = await p.evaluate(async ([s, x, y, w, h]) => { const i = new Image(); i.src = s; await i.decode(); const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(i, x, y, w, h, 0, 0, w, h); return c.toDataURL('image/png'); }, [s, +x, +y, +w, +h]);
  fs.writeFileSync(out, Buffer.from(d.split(',')[1], 'base64')); await b.close(); })();
