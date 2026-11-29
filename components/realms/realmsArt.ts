// Desenho do mundo no canvas, todo procedural (arte original, sem imagens de terceiros).
import { LANTERN_COLORS, MAP, MAP_H, MAP_W, SPOTS, TILE, WISPLINGS, type Avatar, type NpcDef, type WisplingId } from '../../lib/realms/data';
import { flag, flowerAt, ready, type GameState } from '../../lib/realms/state';

type Ctx = CanvasRenderingContext2D;

const GRASS = ['#a7d987', '#9fd27e', '#acdc8c'];

function rect(ctx: Ctx, x: number, y: number, w: number, h: number, c: string) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); }
function circle(ctx: Ctx, x: number, y: number, r: number, c: string) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, c: string) { ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); }

/** Chão (camada de baixo). */
export function drawGround(ctx: Ctx, s: GameState | null, x0: number, y0: number, x1: number, y1: number, t: number) {
  for (let y = Math.max(0, y0); y <= Math.min(MAP_H - 1, y1); y++) {
    for (let x = Math.max(0, x0); x <= Math.min(MAP_W - 1, x1); x++) {
      const ch = MAP[y][x];
      const px = x * TILE, py = y * TILE;
      rect(ctx, px, py, TILE, TILE, GRASS[(x * 3 + y * 5) % 3]);
      if (ch === '#') { rect(ctx, px, py, TILE, TILE, '#e9d5a1'); circle(ctx, px + 8 + ((x * 7) % 14), py + 10 + ((y * 5) % 12), 2, '#d6bf84'); }
      if (ch === '~') {
        rect(ctx, px, py, TILE, TILE, '#5fb8e6');
        const w = Math.sin(t / 600 + x + y) * 3;
        rect(ctx, px + 6, py + 12 + w, 12, 2, '#b6e3f7');
      }
      if (ch === '=') { rect(ctx, px, py, TILE, TILE, '#5fb8e6'); rect(ctx, px, py + 2, TILE, TILE - 4, '#a16207'); for (let k = 0; k < 4; k++) rect(ctx, px + k * 8 + 1, py + 2, 2, TILE - 4, '#854d0e'); }
      if (ch === 'X') {
        rect(ctx, px, py, TILE, TILE, '#5fb8e6');
        const awake = !!s && flag(s, 'bridgeAwake') === 1;
        ctx.globalAlpha = awake ? 0.95 : 0.35 + 0.1 * Math.sin(t / 400);
        rect(ctx, px, py + 3, TILE, TILE - 6, awake ? '#a5f3fc' : '#c4b5fd');
        ctx.globalAlpha = 1;
      }
      if (ch === ',' && (!s || ready(s, `${x},${y}`, Date.now()))) {
        const f = flowerAt(x, y);
        const c = f === 'red flower' ? '#f43f5e' : f === 'yellow flower' ? '#facc15' : '#60a5fa';
        [[8, 10], [20, 8], [14, 20], [24, 22]].forEach(([dx, dy]) => circle(ctx, px + dx, py + dy, 3.2, c));
      }
    }
  }
}

/** Objetos altos (árvores, casas, lanternas) — desenhados por linha para sobrepor personagens. */
export function drawObjectsRow(ctx: Ctx, s: GameState | null, y: number, x0: number, x1: number, t: number) {
  if (y < 0 || y >= MAP_H) return;
  for (let x = Math.max(0, x0); x <= Math.min(MAP_W - 1, x1); x++) {
    const ch = MAP[y][x];
    const px = x * TILE, py = y * TILE;
    switch (ch) {
      case 'T': ellipse(ctx, px + 16, py + 28, 12, 4, '#00000022'); rect(ctx, px + 13, py + 16, 6, 12, '#7c4a1e'); circle(ctx, px + 16, py + 10, 14, '#3f9b5a'); circle(ctx, px + 10, py + 6, 7, '#57b56f'); break;
      case 'S': ellipse(ctx, px + 16, py + 28, 13, 4, '#00000022'); rect(ctx, px + 13, py + 14, 6, 14, '#6b3f1d'); circle(ctx, px + 16, py + 8, 15, '#f9a8d4'); circle(ctx, px + 9, py + 4, 8, '#fbcfe8'); circle(ctx, px + 23, py + 10, 7, '#f472b6'); break;
      case 'A': {
        rect(ctx, px + 13, py + 16, 6, 12, '#7c4a1e'); circle(ctx, px + 16, py + 9, 14, '#4aa564');
        if (!s || ready(s, `${x},${y}`, Date.now())) [[9, 8], [21, 6], [16, 14]].forEach(([dx, dy]) => circle(ctx, px + dx, py + dy, 3.5, '#ef4444'));
        break;
      }
      case 'b': circle(ctx, px + 16, py + 20, 11, '#2f855a'); if (!s || ready(s, `${x},${y}`, Date.now())) [[11, 16], [20, 18], [15, 24]].forEach(([dx, dy]) => circle(ctx, px + dx, py + dy, 3, '#6366f1')); break;
      case 'R': rect(ctx, px, py + 6, TILE, TILE - 6, '#c2410c'); rect(ctx, px, py + 6, TILE, 4, '#9a3412'); rect(ctx, px, py + 18, TILE, 2, '#9a3412'); break;
      case 'H': rect(ctx, px, py, TILE, TILE, '#fef3c7'); rect(ctx, px, py, 2, TILE, '#d6b88a'); if ((x + y) % 3 === 0) { rect(ctx, px + 8, py + 8, 14, 12, '#7dd3fc'); rect(ctx, px + 14, py + 8, 2, 12, '#fef3c7'); } break;
      case 'D': rect(ctx, px, py, TILE, TILE, '#fef3c7'); rect(ctx, px + 7, py + 6, 18, 26, '#92400e'); circle(ctx, px + 21, py + 20, 2, '#fde68a'); break;
      case 'F': rect(ctx, px, py + 12, TILE, 4, '#a16207'); rect(ctx, px + 4, py + 6, 4, 22, '#854d0e'); rect(ctx, px + 22, py + 6, 4, 22, '#854d0e'); break;
      case 'W': circle(ctx, px + 16, py + 18, 13, '#94a3b8'); circle(ctx, px + 16, py + 18, 8, '#1e3a8a'); rect(ctx, px + 4, py, 3, 14, '#78350f'); rect(ctx, px + 25, py, 3, 14, '#78350f'); rect(ctx, px + 2, py, 28, 4, '#b45309'); break;
      case 'B': rect(ctx, px + 2, py + 12, 28, 6, '#a16207'); rect(ctx, px + 4, py + 18, 3, 8, '#78350f'); rect(ctx, px + 25, py + 18, 3, 8, '#78350f'); break;
      case 'r': ellipse(ctx, px + 16, py + 20, 15, 11, '#78716c'); ellipse(ctx, px + 12, py + 15, 6, 4, '#a8a29e'); break;
      case 'c': rect(ctx, px + 2, py + 6, 28, 22, '#d97706'); rect(ctx, px + 2, py + 4, 28, 4, '#92400e'); circle(ctx, px + 12, py + 22, 4, '#fff'); circle(ctx, px + 12, py + 17, 2.5, '#fff'); break;
      case 'k': rect(ctx, px + 1, py + 10, 30, 8, '#b45309'); rect(ctx, px + 3, py + 18, 4, 10, '#78350f'); rect(ctx, px + 25, py + 18, 4, 10, '#78350f'); circle(ctx, px + 10, py + 8, 3, '#94a3b8'); break;
      case 's': {
        rect(ctx, px + 6, py + 20, 20, 8, '#a8a29e');
        const on = !!s && s.done.includes('coop');
        ctx.globalAlpha = on ? 1 : 0.6;
        ctx.fillStyle = on ? '#67e8f9' : '#c4b5fd';
        ctx.beginPath(); ctx.moveTo(px + 16, py - 6 + Math.sin(t / 500) * 2); ctx.lineTo(px + 24, py + 10); ctx.lineTo(px + 16, py + 22); ctx.lineTo(px + 8, py + 10); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1;
        break;
      }
      case '1': case '2': case '3': case '4': {
        const key = (`lantern${ch}`) as keyof typeof LANTERN_COLORS;
        const lit = !!s && flag(s, `lit_${key}`) === 1;
        rect(ctx, px + 14, py + 8, 4, 22, '#57534e');
        if (lit) { ctx.globalAlpha = 0.35 + 0.1 * Math.sin(t / 300); circle(ctx, px + 16, py + 6, 16, LANTERN_COLORS[key].color); ctx.globalAlpha = 1; }
        rect(ctx, px + 8, py - 2, 16, 14, lit ? LANTERN_COLORS[key].color : '#e7e5e4');
        rect(ctx, px + 8, py - 2, 16, 3, LANTERN_COLORS[key].color);
        break;
      }
      default: break;
    }
  }
  void SPOTS;
}

/** Personagem do aluno (chibi), olhando para `dir`. */
export function drawHero(ctx: Ctx, a: Avatar, cx: number, cy: number, step: number, dir: 'up' | 'down' | 'left' | 'right') {
  const bob = Math.sin(step) * 1.5;
  ellipse(ctx, cx, cy + 14, 10, 3.5, '#00000030');
  // corpo
  rect(ctx, cx - 8, cy - 2 + bob, 16, 14, a.outfit);
  rect(ctx, cx - 6, cy + 11, 5, 4, '#334155'); rect(ctx, cx + 1, cy + 11, 5, 4, '#334155');
  if (a.cls === 'mage') { ctx.fillStyle = '#ffffff55'; ctx.fillRect(cx - 8, cy + 4 + bob, 16, 3); }
  if (a.accessory === 'scarf') rect(ctx, cx - 8, cy - 3 + bob, 16, 4, '#f43f5e');
  // cabeça
  circle(ctx, cx, cy - 11 + bob, 10, a.skin);
  // cabelo
  ctx.fillStyle = a.hairColor;
  ctx.beginPath(); ctx.arc(cx, cy - 13 + bob, 10.5, Math.PI, 0); ctx.fill();
  if (a.hair === 'long') { rect(ctx, cx - 11, cy - 13 + bob, 4, 14, a.hairColor); rect(ctx, cx + 7, cy - 13 + bob, 4, 14, a.hairColor); }
  if (a.hair === 'twin tails') { circle(ctx, cx - 12, cy - 8 + bob, 4.5, a.hairColor); circle(ctx, cx + 12, cy - 8 + bob, 4.5, a.hairColor); }
  if (a.hair === 'spiky') { ctx.beginPath(); for (let k = -2; k <= 2; k++) { ctx.moveTo(cx + k * 4 - 3, cy - 18 + bob); ctx.lineTo(cx + k * 4, cy - 26 + bob); ctx.lineTo(cx + k * 4 + 3, cy - 18 + bob); } ctx.fill(); }
  // rosto
  if (dir !== 'up') {
    const ox = dir === 'left' ? -3 : dir === 'right' ? 3 : 0;
    circle(ctx, cx - 3.5 + ox, cy - 10 + bob, 2.2, a.eyes); circle(ctx, cx + 3.5 + ox, cy - 10 + bob, 2.2, a.eyes);
    circle(ctx, cx - 3 + ox, cy - 10.8 + bob, 0.8, '#fff'); circle(ctx, cx + 4 + ox, cy - 10.8 + bob, 0.8, '#fff');
    circle(ctx, cx - 6 + ox, cy - 7 + bob, 1.5, '#fda4af'); circle(ctx, cx + 6 + ox, cy - 7 + bob, 1.5, '#fda4af');
  }
  if (a.accessory === 'hat') { rect(ctx, cx - 12, cy - 20 + bob, 24, 3, '#1d4ed8'); rect(ctx, cx - 7, cy - 27 + bob, 14, 8, '#2563eb'); }
  if (a.accessory === 'flower') { circle(ctx, cx + 7, cy - 19 + bob, 3.5, '#f472b6'); circle(ctx, cx + 7, cy - 19 + bob, 1.4, '#fde047'); }
  if (a.accessory === 'glasses' && dir !== 'up') { ctx.strokeStyle = '#111827'; ctx.lineWidth = 1.2; ctx.strokeRect(cx - 6.5, cy - 12 + bob, 5, 4); ctx.strokeRect(cx + 1.5, cy - 12 + bob, 5, 4); }
}

/** Lobo: WISE (guia) ou Elder Rowan. */
export function drawWolf(ctx: Ctx, cx: number, cy: number, fur: string, step: number, scarf: string, elder = false) {
  const bob = Math.sin(step) * 1.2;
  ellipse(ctx, cx, cy + 13, 11, 3.5, '#00000030');
  ctx.fillStyle = fur; ctx.beginPath(); ctx.moveTo(cx + 10, cy + 4); ctx.quadraticCurveTo(cx + 22, cy - 2, cx + 18, cy - 10); ctx.quadraticCurveTo(cx + 16, cy + 2, cx + 8, cy + 6); ctx.fill();
  ellipse(ctx, cx, cy + 4 + bob, 11, 9, fur);
  ellipse(ctx, cx, cy + 7 + bob, 6, 5, '#f8fafc');
  rect(ctx, cx - 9, cy - 3 + bob, 18, 4, scarf);
  ctx.fillStyle = fur;
  ctx.beginPath(); ctx.moveTo(cx - 10, cy - 12 + bob); ctx.lineTo(cx - 7, cy - 24 + bob); ctx.lineTo(cx - 2, cy - 14 + bob); ctx.fill();
  ctx.beginPath(); ctx.moveTo(cx + 10, cy - 12 + bob); ctx.lineTo(cx + 7, cy - 24 + bob); ctx.lineTo(cx + 2, cy - 14 + bob); ctx.fill();
  circle(ctx, cx, cy - 10 + bob, 10, fur);
  ellipse(ctx, cx, cy - 6 + bob, 6, 4.5, '#f8fafc');
  circle(ctx, cx - 4, cy - 12 + bob, 1.8, '#0f172a'); circle(ctx, cx + 4, cy - 12 + bob, 1.8, '#0f172a');
  circle(ctx, cx, cy - 7 + bob, 1.6, '#0f172a');
  if (elder) { rect(ctx, cx - 9, cy - 20 + bob, 18, 3, '#7c3aed'); ctx.strokeStyle = '#e5e7eb'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx - 3, cy - 3 + bob); ctx.lineTo(cx, cy + 4 + bob); ctx.lineTo(cx + 3, cy - 3 + bob); ctx.stroke(); }
  else { ctx.fillStyle = '#5eead4'; ctx.beginPath(); ctx.moveTo(cx, cy - 2 + bob); ctx.lineTo(cx + 3, cy + 2 + bob); ctx.lineTo(cx, cy + 6 + bob); ctx.lineTo(cx - 3, cy + 2 + bob); ctx.fill(); }
}

export function drawWispling(ctx: Ctx, id: WisplingId, cx: number, cy: number, t: number, scarf: string) {
  const f = Math.sin(t / 250) * 2;
  const c = WISPLINGS[id].color;
  ellipse(ctx, cx, cy + 10, 7, 2.5, '#00000025');
  if (id === 'lumi') {
    ctx.globalAlpha = 0.35; circle(ctx, cx, cy - 2 + f, 12, '#fef08a'); ctx.globalAlpha = 1;
    ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(cx - 7, cy - 6 + f); ctx.lineTo(cx - 5, cy - 14 + f); ctx.lineTo(cx - 1, cy - 8 + f); ctx.moveTo(cx + 7, cy - 6 + f); ctx.lineTo(cx + 5, cy - 14 + f); ctx.lineTo(cx + 1, cy - 8 + f); ctx.fill();
    circle(ctx, cx, cy - 2 + f, 7, c); circle(ctx, cx + 8, cy + 2 + f, 3, '#fff7c2');
  } else if (id === 'pebble') {
    ellipse(ctx, cx, cy + 2, 9, 6, '#78716c'); ellipse(ctx, cx, cy, 7, 5, c); circle(ctx, cx + 8, cy + 1, 3.5, '#d6d3d1');
  } else {
    rect(ctx, cx - 4, cy - 14 + f, 3, 8, '#22c55e'); rect(ctx, cx + 1, cy - 14 + f, 3, 8, '#16a34a');
    circle(ctx, cx, cy - 2 + f, 7, c); circle(ctx, cx - 2, cy - 15 + f, 3, '#bbf7d0');
  }
  circle(ctx, cx - 2.5, cy - 3 + f, 1.2, '#0f172a'); circle(ctx, cx + 2.5, cy - 3 + f, 1.2, '#0f172a');
  rect(ctx, cx - 5, cy + 3 + f, 10, 2, scarf);
}

export function drawNpc(ctx: Ctx, n: NpcDef, t: number) {
  const cx = n.pos.x * TILE + 16, cy = n.pos.y * TILE + 14;
  const l = n.look;
  if (l.kind === 'wolf') { drawWolf(ctx, cx, cy, l.body, t / 400, '#7c3aed', true); return; }
  ellipse(ctx, cx, cy + 14, 10, 3.5, '#00000030');
  if (l.kind === 'bear') {
    circle(ctx, cx - 8, cy - 19, 4, l.body); circle(ctx, cx + 8, cy - 19, 4, l.body);
    ellipse(ctx, cx, cy + 4, 11, 10, l.body); circle(ctx, cx, cy - 11, 10, l.body); rect(ctx, cx - 7, cy - 2, 14, 12, '#fff7ed');
    rect(ctx, cx - 8, cy - 24, 16, 6, '#fff'); circle(ctx, cx - 4, cy - 12, 1.6, '#111'); circle(ctx, cx + 4, cy - 12, 1.6, '#111'); ellipse(ctx, cx, cy - 7, 4, 3, '#fde3c8');
    return;
  }
  if (l.kind === 'hedgehog') {
    ctx.fillStyle = '#57534e'; ctx.beginPath(); for (let k = 0; k < 7; k++) { const a = Math.PI + (k / 6) * Math.PI; ctx.moveTo(cx, cy - 6); ctx.lineTo(cx + Math.cos(a) * 17, cy - 6 + Math.sin(a) * 17); ctx.lineTo(cx + Math.cos(a + 0.3) * 10, cy - 6 + Math.sin(a + 0.3) * 10); } ctx.fill();
    ellipse(ctx, cx, cy + 3, 11, 10, l.body); circle(ctx, cx, cy - 6, 8, '#fde3c8'); circle(ctx, cx - 3, cy - 7, 1.5, '#111'); circle(ctx, cx + 3, cy - 7, 1.5, '#111'); rect(ctx, cx - 8, cy + 2, 16, 4, '#16a34a');
    return;
  }
  const sleeping = n.id === 'taro';
  rect(ctx, cx - 8, cy - 2, 16, 14, l.body);
  circle(ctx, cx, cy - 11, 10, l.skin ?? '#fcd9b6');
  ctx.fillStyle = l.hair ?? '#111827'; ctx.beginPath(); ctx.arc(cx, cy - 13, 10.5, Math.PI, 0); ctx.fill();
  if (sleeping) { ctx.strokeStyle = '#111'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(cx - 6, cy - 10); ctx.lineTo(cx - 2, cy - 10); ctx.moveTo(cx + 2, cy - 10); ctx.lineTo(cx + 6, cy - 10); ctx.stroke(); ctx.fillStyle = '#1e3a8a'; ctx.font = 'bold 11px sans-serif'; ctx.fillText('z', cx + 10, cy - 22 + Math.sin(t / 400) * 3); ctx.fillText('Z', cx + 15, cy - 30 + Math.sin(t / 400) * 3); }
  else { circle(ctx, cx - 3.5, cy - 10, 2, '#1e293b'); circle(ctx, cx + 3.5, cy - 10, 2, '#1e293b'); }
  if (l.hat) { rect(ctx, cx - 12, cy - 20, 24, 3, l.hat); rect(ctx, cx - 7, cy - 27, 14, 8, l.hat); }
  if (l.bag) { rect(ctx, cx + 7, cy + 1, 7, 8, l.bag); }
  if (n.doing === 'reading a book') rect(ctx, cx - 7, cy + 2, 14, 7, '#dc2626');
  if (n.doing === 'painting a picture') { rect(ctx, cx + 10, cy - 14, 12, 16, '#fff'); circle(ctx, cx + 15, cy - 8, 3, '#60a5fa'); circle(ctx, cx + 18, cy - 4, 2, '#f59e0b'); }
  if (n.doing === 'fishing') { ctx.strokeStyle = '#78350f'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx + 6, cy); ctx.lineTo(cx + 26, cy - 18); ctx.stroke(); ctx.strokeStyle = '#e5e7eb'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx + 26, cy - 18); ctx.lineTo(cx + 30, cy + 6 + Math.sin(t / 300) * 2); ctx.stroke(); }
}

/** Seta/brilho no alvo do objetivo. */
export function drawMarker(ctx: Ctx, x: number, y: number, t: number) {
  const px = x * TILE + 16, py = y * TILE - 22 + Math.sin(t / 250) * 4;
  ctx.fillStyle = '#facc15'; ctx.strokeStyle = '#a16207'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(px - 7, py - 8); ctx.lineTo(px + 7, py - 8); ctx.lineTo(px, py + 2); ctx.closePath(); ctx.fill(); ctx.stroke();
}
