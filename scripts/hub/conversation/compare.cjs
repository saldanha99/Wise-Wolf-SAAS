// Compara o print da tela (pX.png) com a página do PDF rasterizada (pdf-pX.png): diferença média por pixel.
// Uso: node compare.cjs <pasta-prints> <id> <pasta-pdf-raster>
const { chromium } = require('playwright'); const fs = require('fs');
const [dir, id, rdir] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch(); const p = await b.newPage(); const out = [];
  for (let i = 1; fs.existsSync(`${dir}/${id}-p${i}.png`); i += 1) {
    const a = 'data:image/png;base64,' + fs.readFileSync(`${dir}/${id}-p${i}.png`).toString('base64');
    const c = 'data:image/png;base64,' + fs.readFileSync(`${rdir}/pdf-p${i}.png`).toString('base64');
    const d = await p.evaluate(async ([a, c]) => {
      const load = async (s) => { const im = new Image(); im.src = s; await im.decode(); return im; };
      const [A, C] = [await load(a), await load(c)]; const W = 600, H = 424;
      const px = (im) => { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d'); x.drawImage(im, 0, 0, W, H); return x.getImageData(0, 0, W, H).data; };
      const [pa, pc] = [px(A), px(C)]; let sum = 0, bad = 0;
      for (let k = 0; k < pa.length; k += 4) { const e = (Math.abs(pa[k] - pc[k]) + Math.abs(pa[k + 1] - pc[k + 1]) + Math.abs(pa[k + 2] - pc[k + 2])) / 3; sum += e; if (e > 60) bad += 1; }
      return { mean: +(sum / (W * H)).toFixed(2), badPct: +(100 * bad / (W * H)).toFixed(2) };
    }, [a, c]);
    out.push({ page: i, ...d, ok: d.mean < 6 && d.badPct < 2 });
  }
  console.log(JSON.stringify(out)); await b.close();
})();
