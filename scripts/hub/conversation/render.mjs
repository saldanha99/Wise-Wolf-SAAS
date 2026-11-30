#!/usr/bin/env node
// Gerador dos materiais de CONVERSAÇÃO do Hub (30/11/2026, pedido do Vinícius via Chefe, msg 83f9ce8a).
// Conteúdo em materials/*.json (escrito pelo Claude), layout HTML/CSS por código, PDF A4 paisagem pelo Chromium
// (Playwright). Sem Gamma, sem API paga. Imagens do Codex em <imagesRoot>/<imagesDir>/<n>-<secao>.png|webp
// (sem a imagem, entra um fundo neutro marcado — só para rascunho).
//
// Uso: PLAYWRIGHT_DIR=<pasta com node_modules/playwright> node scripts/hub/conversation/render.mjs \
//        --out <pasta> --images <pasta das imagens> [--theme light|dark] [--only <id>] [--png]
// Tema claro é o padrão (30/11/2026, pedido do Vinícius); o escuro fica como alternativa (theme-dark.css).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
const OUT = path.resolve(args.out || 'out-conversation');
const IMAGES = path.resolve(args.images || '.');
const THEME = args.theme === 'dark' ? 'dark' : 'light';
const requireFrom = createRequire(path.join(process.env.PLAYWRIGHT_DIR || ROOT, 'package.json'));
const { chromium } = requireFrom('playwright');

const escRaw = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Número nunca fica sozinho na linha seguinte: "platform 3", "gate C4", "level 2", "$12" e horários.
const escNb = (s) => escRaw(String(s ?? '').replace(/\b(platform|gate|level|page|phase|card|Scene|at|in|for|from) (\$?[0-9A-Z][\w:.,$%]*)/g, '$1\u00a0$2'));
// "Wi-Fi" nunca quebra no hífen.
const esc = (s) => escNb(s).replace(/Wi-Fi/g, '<span style="white-space:nowrap">Wi-Fi</span>');
const fontFace = (name, file) => {
  const b64 = fs.readFileSync(path.join(ROOT, 'remotion/public/assets/hub/videos/fonts', file)).toString('base64');
  return `@font-face{font-family:'${name}';src:url(data:font/woff2;base64,${b64}) format('woff2');font-weight:100 900;font-display:block;}`;
};
const CSS = fontFace('Inter', 'Inter-Variable.woff2') + fontFace('Outfit', 'Outfit-Variable.woff2') + fs.readFileSync(path.join(HERE, `theme-${THEME}.css`), 'utf8');

// Imagens recomprimidas em JPEG (q 0,85, até 1600 px) pelo próprio Chromium: o PDF fica leve para mandar por WhatsApp.
const IMAGE_CACHE = new Map();
let encoderPage = null;
async function compressImage(file, fadeTo = null) {
  const cacheKey = `${file}|${fadeTo || ''}`;
  if (IMAGE_CACHE.has(cacheKey)) return IMAGE_CACHE.get(cacheKey);
  const ext = path.extname(file).slice(1).replace('jpg', 'jpeg');
  const src = `data:image/${ext};base64,${fs.readFileSync(file).toString('base64')}`;
  const out = await encoderPage.evaluate(async ([s, fade]) => {
    const img = new Image(); img.src = s; await img.decode();
    const scale = Math.min(1, 1600 / img.naturalWidth);
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
    if (fade) {
      // Esmaecimento da capa já nos pixels: no PDF, degradê transparente por cima da foto saía rosa em alguns leitores.
      // A capa cobre a página inteira (sem emenda): esquerda sólida para o texto, esmaecendo até ~60%.
      const g = x.createLinearGradient(0, 0, c.width * 0.62, 0);
      g.addColorStop(0, fade); g.addColorStop(0.55, fade); g.addColorStop(0.78, fade + 'b3'); g.addColorStop(0.95, fade + '00');
      x.fillStyle = g; x.fillRect(0, 0, c.width, c.height);
    }
    return c.toDataURL('image/jpeg', 0.86);
  }, [src, fadeTo]);
  IMAGE_CACHE.set(cacheKey, out);
  return out;
}
const IMAGE_KEYS = ['1-capa', '2-aquecimento', '4-info-gap', '5-role-play', '6-discussao'];
const RESOLVED = new Map();
async function resolveImages(m) {
  const dir = path.join(IMAGES, m.imagesDir || m.id);
  for (const key of IMAGE_KEYS) {
    const file = ['webp', 'png', 'jpg'].map((e) => path.join(dir, `${key}.${e}`)).find((f) => fs.existsSync(f));
    RESOLVED.set(`${m.id}:${key}`, file ? await compressImage(file) : null);
    if (key === '1-capa') RESOLVED.set(`${m.id}:capa-fade`, file && THEME === 'light' ? await compressImage(file, '#f5f6fa') : null);
  }
}
function imageFor(m, key) {
  const url = RESOLVED.get(`${m.id}:${key}`) || null;
  return url ? { url, missing: false } : { url: null, missing: true, key };
}
const imgBox = (img, style = '', cls = 'img') => img.url
  ? `<div class="${cls}" style="background-image:url('${img.url}');${style}"></div>`
  : `<div class="${cls} placeholder" style="${style}">imagem · ${esc(img.key)}</div>`;

const ICONS = {
  chat: '<path d="M4 5h16v10H9l-5 4z"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  book: '<path d="M4 6h7v12H4zM13 6h7v12h-7z"/>',
  swap: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
  people: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c0-3.5 3-6 6-6s6 2.5 6 6M15 14.5c3 0 6 2 6 5"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/>',
  note: '<path d="M5 4h10l4 4v12H5z"/><path d="M9 12h6M9 16h4"/>',
  check: '<path d="M5 12l4 4 10-10"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
};
// Cor do ícone escrita no próprio elemento (no PDF, gradiente com variável CSS perdia a cor em alguns leitores).
const orb = (name, size = '', c1 = THEME === 'light' ? '#ff6b6b' : '#ff3d63', c2 = THEME === 'light' ? '#d7263d' : '#8b6bff') => `<span class="orb ${size}" style="--c1:${c1};--c2:${c2};--orb-bg:radial-gradient(circle at 32% 26%, #ffffff 0, ${c1} 45%, ${c2} 100%);background:radial-gradient(circle at 32% 26%, #ffffff 0, ${c1} 45%, ${c2} 100%)"><svg viewBox="0 0 24 24">${ICONS[name]}</svg></span>`;
const CYAN = THEME === 'light' ? ['#6ea0ff', '#1b2a7a'] : ['#3fe0ff', '#3a6bff'];
const rail = (n, label, level) => `<aside class="rail"><div class="num">${String(n).padStart(2, '0')}</div><div class="lbl">${esc(label)}</div><div class="lvl">${esc(level)}</div></aside>`;
const foot = (m, n) => `<div class="foot"><span>Conversation · ${esc(m.level)} · ${esc(m.niche.en)}</span><span>${esc(m.title)} · ${n}/8</span></div>`;
const tnote = (pt) => pt ? `<div class="tnote">${orb('note', 'sm', '#ff7a93', '#ff3d63')}<b>Nota do professor</b>${esc(pt)}</div>` : '';
const head = (icon, kicker, title, instr, colors = []) => `<div class="head"><div style="display:flex;align-items:center;gap:4mm">${orb(icon, 'lg', ...colors)}<div><div class="kicker">${esc(kicker)}</div><h2>${esc(title)}</h2></div></div>${instr ? `<p class="instr">${esc(instr)}</p>` : ''}</div>`;
const page = (m, n, label, inner) => `<section class="page lvl-${m.level}">${rail(n, label, m.level)}<div class="body">${inner}${foot(m, n)}</div></section>`;

function cover(m) {
  const fadeUrl = RESOLVED.get(`${m.id}:capa-fade`);
  const img = fadeUrl ? { url: fadeUrl, missing: false } : imageFor(m, '1-capa');
  // Posição da foto da capa por material (B2: pessoas mais à direita, longe do título).
  const art = img.url ? `<div class="art" style="background-image:url('${img.url}');${m.coverPosition ? `background-position:${m.coverPosition};` : ''}"></div>` : `<div class="art img placeholder">imagem · 1-capa</div>`;
  return `<section class="page cover">${art}${fadeUrl ? '' : '<div class="fade"></div>'}<div class="ring"></div>
  <div class="content">
    <div class="lvl"><b>${esc(m.level)}</b><span>Conversation · ${esc(m.niche.en)}</span></div>
    <h1>${esc(m.title)}</h1>
    <p class="sub">${esc(m.subtitle)}</p>
    <div class="meta card">
      <div class="tag">By the end of this lesson</div>
      <ul class="cando">${m.cando.map((c) => `<li>${orb('check', 'sm', ...CYAN)}<span>${esc(c)}</span></li>`).join('')}</ul>
      <div class="row"><span class="chip hot">${m.duration} min</span><span class="chip">Pair work</span><span class="chip">Role-play</span><span class="chip">Discussion</span></div>
    </div>
  </div></section>`;
}

function warmup(m) {
  const w = m.warmup;
  const map = m.teacher.timing.map((t, i) => `<div style="display:grid;grid-template-columns:10mm 1fr;gap:2mm;align-items:center;font-size:9.4pt;padding:.9mm 0;${i ? 'border-top:1px solid var(--line, rgba(255,255,255,.08))' : ''}"><b style="font-family:var(--display);color:var(--red, var(--accent-2))">${t.min}′</b><span>${esc(lessonStepEn(t.step))}</span></div>`).join('');
  return page(m, 2, 'Warm-up', `
    ${head('spark', 'Get talking', w.title, w.instruction)}
    <div class="grid" style="grid-template-columns:1.3fr 1fr;flex:1;min-height:0">
      <div class="card" style="display:flex;flex-direction:column;gap:4mm"><div style="flex:1;min-height:0"><ol class="q">${w.questions.map((q) => `<li>${esc(q)}</li>`).join('')}</ol></div>
        <div><div class="kicker" style="color:var(--muted);margin-bottom:1.8mm">Keep it going</div>${w.followups.map((f) => `<span class="chip hot">${esc(f)}</span>`).join('')}</div></div>
      <div style="display:flex;flex-direction:column;gap:4.2mm;min-height:0">
        ${imgBox(imageFor(m, '2-aquecimento'), 'flex:1;min-height:40mm', 'img')}
        <div class="card"><h3>${orb('clock', 'sm', ...CYAN)}Lesson map</h3>${map}</div>
      </div>
    </div>
    ${tnote(w.teacher_pt)}`);
}
// O mapa da aula para o aluno sai em inglês (as notas em PT ficam na página do professor).
const STEP_EN = [/warm/i, 'Warm-up', /language|frases/i, 'Useful language', /information gap/i, 'Information gap', /role-play/i, 'Role-play', /discuss/i, 'Discussion', /wrap/i, 'Wrap-up'];
function lessonStepEn(pt) { for (let i = 0; i < STEP_EN.length; i += 2) if (STEP_EN[i].test(pt)) return STEP_EN[i + 1]; return pt; }

const GROUP_ICON = ['chat', 'arrow', 'clock', 'bulb', 'spark'];
const GROUP_COLORS = [[], CYAN, ['#ffcf6b', '#ff7a3d'], ['#8b6bff', '#3a6bff'], ['#ff7a93', '#8b6bff']];
function phrases(m) {
  const p = m.phrases;
  return page(m, 3, 'Useful language', `
    ${head('book', 'Say it naturally', p.title, 'These phrases unlock the conversation. Use them in every activity and check (✓) the ones you use.')}
    <div class="grid" style="grid-template-columns:repeat(3,1fr);align-content:start">
      ${p.groups.map((g, i) => `<div class="card ${i === p.groups.length - 1 ? 'hot' : ''}"><h3>${orb(GROUP_ICON[i % 5], 'sm', ...GROUP_COLORS[i % 5])}${esc(g.title)}</h3><ul class="ph">${g.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`).join('')}
      <div class="card" style="display:flex;flex-direction:column;justify-content:center;gap:2mm"><h3>${orb('target', 'sm', ...CYAN)}Your challenge</h3><p style="color:var(--soft)">Use at least <b style="color:inherit;font-weight:800">five</b> of these phrases today. Your partner counts!</p><div style="display:flex;gap:2mm;margin-top:1mm">${[1, 2, 3, 4, 5].map(() => '<span class="scale"><span></span></span>').join('')}</div></div>
    </div>
    ${p.dialogue ? `<div class="card" style="flex:1;min-height:0;display:grid;grid-template-columns:52mm 1fr;gap:5mm;align-items:center">
      <div><h3>${orb('people', 'sm', '#ffcf6b', '#ff3d63')}Mini-dialogue</h3><p style="color:var(--soft);font-size:9.6pt">${esc(p.dialogue_hint || 'Read it in pairs. Then swap roles and change the details.')}</p></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:2mm 5mm">${p.dialogue.map(([who, line]) => `<div style="display:grid;grid-template-columns:7mm 1fr;gap:2mm;align-items:start"><span class="badge ${who === 'B' ? 'b' : ''}" style="margin:0"><i>${esc(who)}</i></span><span style="font-size:10.2pt;padding-top:.6mm">${esc(line)}</span></div>`).join('')}</div>
    </div>` : ''}
    ${tnote(p.teacher_pt)}`);
}

/** Larguras iguais nas tabelas A e B (e no gabarito): as colunas alinham entre os cartões. */
const colgroup = (ig) => (ig.colWidths ? `<colgroup>${ig.colWidths.map((w) => `<col style="width:${w}%">`).join('')}</colgroup>` : '');
/** Célula curta (horário, preço, duração) nunca quebra; texto longo pode quebrar. */
const cellClass = (v) => (String(v).length <= 17 ? 'nw' : '');
function gapTable(ig, who) {
  const known = new Set(ig.a_knows.map(([r, c]) => `${r}:${c}`));
  const has = (r, c) => (who === 'A' ? known.has(`${r}:${c}`) : !known.has(`${r}:${c}`));
  return `<table class="tt fixed">${colgroup(ig)}<thead><tr>${ig.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${ig.rows.map((row, r) => `<tr><td class="k">${esc(row.dest)}</td>${row.cells.map((v, c) => has(r, c) ? `<td class="${cellClass(v)}">${esc(v)}</td>` : '<td class="blank">·</td>').join('')}</tr>`).join('')}</tbody></table>`;
}
function infogap(m) {
  const ig = m.infogap;
  const card = (who) => `<div class="card cut"><div class="badge ${who === 'B' ? 'b' : ''}"><i>${who}</i>Student ${who}</div>${gapTable(ig, who)}</div>`;
  return page(m, 4, 'Information gap', `
    ${head('swap', 'Pair work', ig.title, ig.instruction, CYAN)}
    <div class="grid" style="grid-template-columns:1fr 1fr;align-items:stretch">${card('A')}${card('B')}</div>
    <div class="grid" style="grid-template-columns:1.25fr 1fr;flex:1;min-height:0">
      <div class="card hot" style="display:flex;flex-direction:column;gap:2mm;justify-content:space-between"><h3>${orb('chat', 'sm')}Ask like this</h3><div>${ig.model.map((q) => `<span class="chip">${esc(q)}</span>`).join('')}</div>${ig.answers ? `<div class="kicker" style="color:var(--muted);margin-top:1mm">Answer like this</div><div>${ig.answers.map((q) => `<span class="chip hot">${esc(q)}</span>`).join('')}</div>` : ''}
        ${ig.decision ? `<div style="display:flex;gap:2.4mm;align-items:center">${orb('target', 'sm', ...CYAN)}<b style="font-size:10.6pt">${esc(ig.decision)}</b></div>` : `<div style="display:flex;gap:2.4mm;align-items:center">${orb('check', 'sm', ...CYAN)}<b style="font-size:10.6pt">${esc(ig.finish || 'Finished? Compare your tables. Then ask your partner one more question.')}</b></div>`}</div>
      ${imgBox(imageFor(m, '4-info-gap'), 'min-height:30mm', 'img')}
    </div>
    ${tnote(ig.teacher_pt)}`);
}

function roleplay(m) {
  const rp = m.roleplay;
  const cards = rp.scenes.flatMap((s) => s.cards.map((c, ci) => ({ s, c, letter: String.fromCharCode(65 + ci) })));
  const cardHtml = ({ s, c, letter }) => `<div class="card cut role" style="display:flex;flex-direction:column"><div class="badge ${letter === 'B' || letter === 'D' ? 'b' : ''}"><i>${letter}</i>${esc(c.role)}</div>${rp.scenes.length > 1 ? `<div class="scene">${esc(s.title)}</div>` : ''}<ul class="ph">${c.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>${c.say ? `<div style="margin-top:auto;padding-top:2mm"><div class="kicker" style="color:var(--muted);font-size:6.6pt;margin-bottom:1.2mm">Say it like this</div><span class="say"><span>${esc(c.say)}</span></span></div>` : `<div style="margin-top:auto;padding-top:2mm"><div class="kicker" style="color:var(--muted);font-size:6.6pt">Plan your first sentence</div><div class="write" style="height:5.5mm"></div></div>`}</div>`;
  return page(m, 5, 'Role-play', `
    ${head('people', rp.scenes.length === 1 ? rp.scenes[0].title : 'Two scenes', rp.title, rp.instruction, ['#ffcf6b', '#ff3d63'])}
    <div class="grid" style="grid-template-columns:92mm 1fr;flex:1;min-height:0">
      <div style="display:flex;flex-direction:column;gap:4.2mm;min-height:0">
        ${imgBox(imageFor(m, '5-role-play'), 'flex:1;min-height:45mm', 'img')}
        ${rp.flow ? `<div class="card"><h3>${orb('arrow', 'sm', ...CYAN)}How the conversation goes</h3><ol class="q" style="height:auto;gap:1.8mm">${rp.flow.map((f) => `<li style="font-size:9.8pt;grid-template-columns:7mm 1fr;gap:2.4mm">${esc(f)}</li>`).join('')}</ol></div>` : ''}
      </div>
      <div class="grid" style="grid-template-columns:1fr 1fr;grid-auto-rows:1fr;min-height:0">${cards.map(cardHtml).join('')}</div>
    </div>
    ${tnote(rp.teacher_pt)}`);
}

function discussion(m) {
  const d = m.discussion;
  const scale = /1 = /.test(d.instruction);
  return page(m, 6, 'Discussion', `
    ${head('chat', 'Share your opinion', d.title, d.instruction, ['#8b6bff', '#3a6bff'])}
    <div class="grid" style="grid-template-columns:1.5fr 1fr;flex:1;min-height:0">
      <div style="display:flex;flex-direction:column;gap:3mm;min-height:0">
        <div style="flex:1;display:grid;grid-auto-rows:1fr;gap:3mm">${d.statements.map((s, i) => `<div class="card stmt"><span class="badge" style="margin:0"><i>${i + 1}</i></span><q>${esc(s)}</q>${scale ? `<div class="scale">${[1, 2, 3, 4, 5].map((n) => `<span>${n}</span>`).join('')}</div>` : '<div class="agree"><span>Agree</span><span>Not sure</span><span>Disagree</span></div>'}</div>`).join('')}</div>
        <div class="card hot"><h3>${orb('bulb', 'sm', '#ffcf6b', '#ff7a3d')}Your story</h3><p style="font-size:10.8pt">${esc(d.story)}</p></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:4.2mm;min-height:0">
        ${imgBox(imageFor(m, '6-discussao'), 'flex:1;min-height:35mm', 'img')}
        <div class="card"><h3>${orb('arrow', 'sm', ...CYAN)}Keep it going</h3>${d.followups.map((f) => `<span class="chip hot">${esc(f)}</span>`).join('')}</div>
      </div>
    </div>
    ${tnote(d.teacher_pt)}`);
}

function wrap(m) {
  const w = m.wrap;
  const rate = ['How much did I speak?', 'How confident did I feel?', 'How many useful phrases did I use?'];
  return page(m, 7, 'Wrap-up', `
    ${head('target', 'Final challenge', w.title, w.challenge, CYAN)}
    <div class="grid" style="grid-template-columns:1.25fr 1fr;flex:1;min-height:0">
      <div style="display:flex;flex-direction:column;gap:4.2mm;min-height:0">
        ${imgBox(imageFor(m, '1-capa'), 'flex:1;min-height:40mm;background-position:right 30%', 'img')}
        <div class="card hot"><h3>${orb('spark', 'sm', '#ffcf6b', '#ff3d63')}Your mission in 3 steps</h3><ol class="q" style="height:auto;gap:2mm">${(w.steps || []).map((x) => `<li style="font-size:10.8pt">${esc(x)}</li>`).join('')}</ol></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:4.2mm">
        <div class="card"><h3>${orb('check', 'sm', ...CYAN)}${esc(w.selfcheck)}</h3><ul class="check">${m.cando.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>
        <div class="card" style="flex:1;display:flex;flex-direction:column;justify-content:space-evenly"><h3>${orb('chat', 'sm', '#8b6bff', '#3a6bff')}Rate today's conversation</h3>${rate.map((r) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:3mm;margin-bottom:2mm"><span style="font-size:9.8pt">${esc(r)}</span><div class="scale">${[1, 2, 3, 4, 5].map((n) => `<span>${n}</span>`).join('')}</div></div>`).join('')}</div>
        <div class="card"><div class="kicker" style="color:var(--soft)">My best new phrase today</div><div class="write"></div><div class="kicker" style="color:var(--soft);margin-top:2.4mm">One thing I want to practice more</div><div class="write"></div></div>
      </div>
    </div>`);
}

// Devolutiva oral: o que o professor observa enquanto circula (nada de correção de gramática no quadro).
const FEEDBACK_PT = [
  'Manteve a conversa sem travar?',
  'Fez perguntas de acompanhamento ao colega?',
  'Usou as frases úteis da página 3?',
  'Elogie 2 frases boas e reformule 1 erro em voz alta.',
];
function teacher(m) {
  const t = m.teacher; const ig = m.infogap;
  return page(m, 8, 'Teacher', `
    ${head('note', 'Para o professor', 'Notas do professor', `${m.situation_pt} · nível ${m.level} · ${m.duration} minutos`, ['#ff7a93', '#ff3d63'])}
    <div class="grid" style="grid-template-columns:0.85fr 1.35fr;flex:1;min-height:0">
      <div style="display:flex;flex-direction:column;gap:4.2mm">
        <div class="card"><h3>${orb('clock', 'sm', ...CYAN)}Roteiro da aula</h3><table class="tt"><tbody>${t.timing.map((s) => `<tr><td class="k nw" style="width:11mm;color:var(--red, var(--accent-2))">${s.min}′</td><td>${esc(s.step)}</td></tr>`).join('')}</tbody></table></div>
        <div class="card hot"><h3>${orb('bulb', 'sm', '#ffcf6b', '#ff7a3d')}Para ir além</h3><p style="font-size:9.8pt">${esc(t.extension_pt)}</p></div>
        <div class="card" style="flex:1"><h3>${orb('check', 'sm', ...CYAN)}Feedback rápido da fala</h3><ul class="ph" style="gap:1.2mm">${FEEDBACK_PT.map((f) => `<li>${esc(f)}</li>`).join('')}</ul></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:4.2mm">
        <div class="card"><h3>${orb('chat', 'sm')}Fique de ouvido: erros comuns na fala</h3><table class="tt"><thead><tr><th>Evite</th><th>Diga</th><th>Por quê</th></tr></thead><tbody>${t.errors.map((e) => `<tr><td style="color:var(--red, #ff9aad);text-decoration:line-through">${esc(e.wrong)}</td><td class="k">${esc(e.right)}</td><td style="font-size:8.8pt;color:var(--soft)">${esc(e.why_pt)}</td></tr>`).join('')}</tbody></table></div>
        <div class="card" style="flex:1;display:flex;flex-direction:column"><h3>${orb('swap', 'sm', ...CYAN)}${esc(t.answer_key_pt)}</h3><table class="tt fixed" style="flex:1">${colgroup(ig)}<thead><tr>${ig.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${ig.rows.map((r) => `<tr><td class="k">${esc(r.dest)}</td>${r.cells.map((v) => `<td class="${cellClass(v)}">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      </div>
    </div>`);
}

/** Conferências de conteúdo antes do PDF (material neutro, gabarito consistente). */
export function validateMaterial(m) {
  const errors = [];
  const banned = /wise ?wolf|wolfie|gamma|cambridge|toefl|ielts|pearson|oxford|excel|powerpoint|whatsapp|instagram|facebook|tiktok|youtube|netflix|spotify|google|iphone|android|uber|airbnb|starbucks|zoom|@|https?:\/\/|www\./i;
  const text = JSON.stringify({ ...m, imagesDir: undefined, id: undefined });
  if (banned.test(text)) errors.push(`marca, exame, editora ou contato no texto: ${text.match(banned)[0]}`);
  const ig = m.infogap;
  const cells = ig.rows.length * (ig.columns.length - 1);
  if (ig.rows.some((r) => r.cells.length !== ig.columns.length - 1)) errors.push('linha da tabela com número de colunas errado');
  const keys = new Set(ig.a_knows.map(([r, c]) => `${r}:${c}`));
  if (keys.size !== ig.a_knows.length) errors.push('célula repetida em a_knows');
  if (ig.a_knows.some(([r, c]) => r >= ig.rows.length || c >= ig.columns.length - 1)) errors.push('a_knows fora da tabela');
  if (keys.size * 2 !== cells) errors.push(`o aluno A precisa ter exatamente metade das células (${keys.size} de ${cells})`);
  ig.rows.forEach((_, r) => { const a = [...keys].filter((k) => k.startsWith(`${r}:`)).length; if (a === 0 || a === ig.columns.length - 1) errors.push(`linha ${r} toda de um aluno só`); });
  if (m.teacher.timing.reduce((s, t) => s + t.min, 0) !== m.duration) errors.push('tempos do roteiro não somam a duração');
  if (/\b(colour|centre|favourite|organise|realise|programme|travelling|cancelled)\b/i.test(text)) errors.push('grafia britânica');
  return errors;
}

async function main() {
  // --materials <pasta>: um lote (ex.: materials/a1). Sem a opção, a pasta materials/ (pilotos).
  const MATERIALS = args.materials ? path.resolve(args.materials) : path.join(HERE, 'materials');
  const files = fs.readdirSync(MATERIALS).filter((f) => f.endsWith('.json')).sort();
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  encoderPage = await browser.newPage();
  const report = [];
  for (const f of files) {
    const m = JSON.parse(fs.readFileSync(path.join(MATERIALS, f), 'utf8'));
    if (args.only && m.id !== args.only) continue;
    const problems = validateMaterial(m);
    await resolveImages(m);
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(m.title)} — ${esc(m.level)}</title><style>${CSS}</style></head><body>${[cover(m), warmup(m), phrases(m), infogap(m), roleplay(m), discussion(m), wrap(m), teacher(m)].join('')}</body></html>`;
    const htmlPath = path.join(OUT, `${m.id}.html`);
    fs.writeFileSync(htmlPath, html);
    const pg = await browser.newPage({ viewport: { width: 1123, height: 794 }, deviceScaleFactor: 2 });
    // Checagens e prints no MESMO modo do PDF (impressão): a quebra de linha pode mudar entre tela e impressão.
    await pg.emulateMedia({ media: 'print' });
    await pg.goto(`file://${htmlPath}`, { waitUntil: 'load' });
    await pg.evaluate(() => document.fonts.ready);
    // Nada pode vazar da página nem sair da área do conteúdo.
    const overflow = await pg.evaluate(() => [...document.querySelectorAll('.page')].flatMap((p, i) => {
      const pr = p.getBoundingClientRect();
      return [...p.querySelectorAll('.card, .tnote, h2, .instr, .foot, .head, .img')].filter((el) => {
        const r = el.getBoundingClientRect();
        const scroll = el.matches('.card, .tnote') && el.scrollHeight > el.clientHeight + 2;
        return r.bottom > pr.bottom - 2 || r.right > pr.right + 1 || scroll;
      }).map((el) => `página ${i + 1}: ${el.className || el.tagName} ("${(el.textContent || '').trim().slice(0, 40)}")`);
    }));
    const overlap = await pg.evaluate(() => [...document.querySelectorAll('.page')].flatMap((p, i) => {
      const note = p.querySelector('.tnote'); if (!note) return [];
      const top = note.getBoundingClientRect().top;
      return [...p.querySelectorAll('.card, .img')].filter((el) => !note.contains(el) && el.getBoundingClientRect().bottom > top + 1)
        .map((el) => `página ${i + 1}: bloco sobre a nota ("${(el.textContent || '').trim().slice(0, 40)}")`);
    }));
    overflow.push(...overlap);
    // Esquadro: texto que não pode quebrar, cartões da mesma linha alinhados, nada vazado e sem buraco vazio.
    const layout = await pg.evaluate(() => {
      const out = []; const mm = 96 / 25.4;
      [...document.querySelectorAll('.page')].forEach((p, i) => {
        const tag = (el) => `página ${i + 1}: ${(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 36)}`;
        // 1) nada marcado como "uma linha" pode quebrar nem estourar a caixa
        p.querySelectorAll('th, td.nw, .chip, .badge, .kicker, .card h3, .scene, .foot span, .agree span').forEach((el) => {
          // linhas reais do texto: só nós de texto, agrupados pelo centro vertical
          const rects = [];
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!n.textContent.trim() || n.parentElement.closest('i, .orb')) continue;
            const rg = document.createRange(); rg.selectNodeContents(n);
            rects.push(...[...rg.getClientRects()].filter((r) => r.width > 0.5));
          }
          const centers = [];
          rects.forEach((r) => { const c = (r.top + r.bottom) / 2; if (!centers.some((x) => Math.abs(x - c) < r.height * 0.5)) centers.push(c); });
          const lines = centers.length;
          if (lines > 1) out.push(`${tag(el)} → quebrou em ${lines} linhas`);
          if (el.matches('th, td') ? el.scrollWidth > el.clientWidth + 1 : el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible') out.push(`${tag(el)} → texto passa da coluna`);
          const box = el.closest('.card, .tnote, .head') || p;
          if (el.getBoundingClientRect().right > box.getBoundingClientRect().right + 1) out.push(`${tag(el)} → passou da borda do cartão`);
        });
        // 2) blocos lado a lado na mesma grade: mesma altura, topo e base
        p.querySelectorAll('.grid').forEach((g) => {
          const kids = [...g.children].filter((k) => k.offsetParent !== null);
          const rows = new Map();
          kids.forEach((k) => { const r = k.getBoundingClientRect(); const key = Math.round(r.top / 3); (rows.get(key) || rows.set(key, []).get(key)).push(r); });
          rows.forEach((rs) => { if (rs.length < 2) return; const b = rs.map((r) => r.bottom); if (Math.max(...b) - Math.min(...b) > 2) out.push(`página ${i + 1}: blocos da mesma linha com alturas diferentes (${rs.length} blocos, ${(Math.max(...b) - Math.min(...b)).toFixed(0)} px)`); });
        });
        // 2b) colunas lado a lado: o último bloco de cada coluna termina na mesma altura (sem buraco embaixo)
        p.querySelectorAll('.grid').forEach((g) => {
          const cols = [...g.children].filter((k) => !k.matches('.card, .img') && k.children.length);
          if (cols.length < 1) return;
          const ends = [...g.children].map((k) => (k.matches('.card, .img') ? k : k.lastElementChild)).filter(Boolean).map((e) => e.getBoundingClientRect().bottom);
          if (ends.length > 1 && Math.max(...ends) - Math.min(...ends) > 3 * mm) out.push(`página ${i + 1}: colunas terminam em alturas diferentes (${((Math.max(...ends) - Math.min(...ends)) / mm).toFixed(0)} mm)`);
        });
        // 3) cartão com buraco vazio (mais de 35% e mais de 18 mm sem nada)
        p.querySelectorAll('.card').forEach((c) => {
          const cr = c.getBoundingClientRect(); if (cr.height < 30 * mm) return;
          const kids = [...c.querySelectorAll('*')].filter((k) => k.children.length === 0 || k.matches('li, .write, td'));
          let maxGap = 0; const ys = kids.map((k) => k.getBoundingClientRect()).filter((r) => r.height > 0).map((r) => [r.top, r.bottom]).sort((a, b) => a[0] - b[0]);
          let cursor = cr.top + 4 * mm; ys.forEach(([t, bt]) => { maxGap = Math.max(maxGap, t - cursor); cursor = Math.max(cursor, bt); }); maxGap = Math.max(maxGap, cr.bottom - 4 * mm - cursor);
          if (maxGap > Math.max(14 * mm, cr.height * 0.25)) out.push(`${tag(c)} → buraco vazio de ${(maxGap / mm).toFixed(0)} mm`);
        });
        // 4) nenhuma transformação 3D (no PDF ela distorce)
        p.querySelectorAll('*').forEach((el) => { const t = getComputedStyle(el).transform; if (t && t !== 'none' && !el.closest('.rail')) out.push(`${tag(el)} → transformação ${t.slice(0, 20)}`); });
      });
      return [...new Set(out)];
    });
    overflow.push(...layout);
    const missing = ['1-capa', '2-aquecimento', '4-info-gap', '5-role-play', '6-discussao'].filter((k) => imageFor(m, k).missing);
    await pg.pdf({ path: path.join(OUT, `${m.id}.pdf`), format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true });
    if (args.png) {
      const n = await pg.evaluate(() => document.querySelectorAll('.page').length);
      for (let i = 0; i < n; i += 1) {
        const el = (await pg.$$('.page'))[i];
        await el.screenshot({ path: path.join(OUT, `${m.id}-p${i + 1}.png`) });
      }
    }
    await pg.close();
    report.push({ id: m.id, problems, overflow, missingImages: missing });
  }
  await browser.close();
  console.log(JSON.stringify(report, null, 1));
  if (report.some((r) => r.problems.length || r.overflow.length)) process.exitCode = 2;
}
main().catch((e) => { console.error(e); process.exit(1); });
