// Rasteriza páginas de um PDF com pdf.js dentro do Chromium (vê o que o leitor de PDF vê).
// Uso: node pdf2png.cjs <arquivo.pdf> <pasta-saida> [escala=1.6]
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path'); const http = require('http');
const [pdf, out, scale = '1.6'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const root = __dirname;
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const f = u === '/doc.pdf' ? pdf : path.join(root, u);
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.mjs') ? 'text/javascript' : f.endsWith('.pdf') ? 'application/pdf' : 'text/html' });
  fs.createReadStream(f).pipe(res);
}).listen(0, async () => {
  const port = server.address().port;
  fs.writeFileSync(path.join(root, 'viewer.html'), `<script type="module">
    import * as pdfjs from '/node_modules/pdfjs-dist/legacy/build/pdf.mjs';
    pdfjs.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs';
    window.render = async (n, s) => { const doc = await pdfjs.getDocument('/doc.pdf').promise; window.pages = doc.numPages;
      const p = await doc.getPage(n); const v = p.getViewport({ scale: s }); const c = document.createElement('canvas');
      c.width = v.width; c.height = v.height; await p.render({ canvasContext: c.getContext('2d'), viewport: v }).promise; return c.toDataURL('image/png'); };
    window.ready = true;</script>`);
  const b = await chromium.launch(); const pg = await b.newPage();
  await pg.goto(`http://127.0.0.1:${port}/viewer.html`); await pg.waitForFunction(() => window.ready);
  await pg.evaluate(() => window.render(1, 0.2));
  const n = await pg.evaluate(() => window.pages);
  for (let i = 1; i <= n; i += 1) {
    const d = await pg.evaluate(([i, s]) => window.render(i, s), [i, Number(scale)]);
    fs.writeFileSync(path.join(out, `pdf-p${i}.png`), Buffer.from(d.split(',')[1], 'base64'));
  }
  await b.close(); server.close(); console.log('pages', n);
});
