// Extrai o texto de cada página (pdf.js), com posição e tamanho da fonte, para reconstruir a estrutura.
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path'); const http = require('http');
const [pdf, out] = process.argv.slice(2); const root = __dirname;
const server = http.createServer((req, res) => { const u = decodeURIComponent(req.url.split('?')[0]); const f = u === '/doc.pdf' ? pdf : path.join(root, u);
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.pdf') ? 'application/pdf' : 'text/html' }); fs.createReadStream(f).pipe(res); }).listen(0, async () => {
  fs.writeFileSync(path.join(root, 'viewer-t.html'), `<script type="module">import * as pdfjs from '/node_modules/pdfjs-dist/legacy/build/pdf.mjs';
    pdfjs.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs';
    window.extract = async () => { const doc = await pdfjs.getDocument('/doc.pdf').promise; const pages = [];
      for (let n = 1; n <= doc.numPages; n++) { const p = await doc.getPage(n); const v = p.getViewport({ scale: 1 }); const tc = await p.getTextContent();
        pages.push({ n, w: v.width, h: v.height, items: tc.items.filter((i) => i.str.trim()).map((i) => ({ s: i.str, x: +i.transform[4].toFixed(1), y: +(v.height - i.transform[5]).toFixed(1), size: +Math.hypot(i.transform[0], i.transform[1]).toFixed(1), font: tc.styles[i.fontName]?.fontFamily || i.fontName })) }); }
      return pages; }; window.ready = true;</script>`);
  const b = await chromium.launch(); const pg = await b.newPage(); await pg.goto(`http://127.0.0.1:${server.address().port}/viewer-t.html`); await pg.waitForFunction(() => window.ready);
  const pages = await pg.evaluate(() => window.extract()); fs.writeFileSync(out, JSON.stringify(pages)); await b.close(); server.close();
  console.log('pages', pages.length, 'items', pages.reduce((s, p) => s + p.items.length, 0)); });
