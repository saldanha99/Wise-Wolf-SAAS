// Peças comuns dos mundos 3D: jogador (andar por toque no chão, joystick ou
// WASD/setas), colisão simples por caixas, câmera que segue, Wolfie que
// acompanha, rótulos com texto (textura de canvas, sem fonte 3D) e medidor de FPS.
// Tudo low-poly com formas do próprio Three.js: nenhum arquivo 3D para baixar.

import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { fpsDecision, type Quality } from '../../lib/games3d/perf';

/** Caixa de colisão no chão: [xMin, xMax, zMin, zMax]. */
export type Box = [number, number, number, number];

export interface MoveInput {
  /** -1..1 do joystick ou teclado. */
  x: number;
  z: number;
  /** Destino do toque no chão (anda até lá). */
  target: THREE.Vector3 | null;
}

export const newMoveInput = (): MoveInput => ({ x: 0, z: 0, target: null });

const RADIUS = 0.35;

function hits(x: number, z: number, boxes: Box[]): boolean {
  for (const [x0, x1, z0, z1] of boxes) {
    if (x > x0 - RADIUS && x < x1 + RADIUS && z > z0 - RADIUS && z < z1 + RADIUS) return true;
  }
  return false;
}

/** Move com deslize nas paredes (eixo a eixo). Exportado para teste. */
export function slide(pos: { x: number; z: number }, dx: number, dz: number, boxes: Box[], bounds: Box) {
  const nx = Math.min(bounds[1], Math.max(bounds[0], pos.x + dx));
  if (!hits(nx, pos.z, boxes)) pos.x = nx;
  const nz = Math.min(bounds[3], Math.max(bounds[2], pos.z + dz));
  if (!hits(pos.x, nz, boxes)) pos.z = nz;
}

/** Teclado (WASD/setas) → MoveInput. */
export function useKeyboard(input: MutableRefObject<MoveInput>) {
  useEffect(() => {
    const down = new Set<string>();
    const apply = () => {
      const l = down.has('ArrowLeft') || down.has('a');
      const r = down.has('ArrowRight') || down.has('d');
      const u = down.has('ArrowUp') || down.has('w');
      const b = down.has('ArrowDown') || down.has('s');
      input.current.x = (r ? 1 : 0) - (l ? 1 : 0);
      input.current.z = (b ? 1 : 0) - (u ? 1 : 0);
      if (l || r || u || b) input.current.target = null;
    };
    const isTyping = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
    const kd = (e: KeyboardEvent) => { if (isTyping(e)) return; down.add(e.key.length === 1 ? e.key.toLowerCase() : e.key); apply(); };
    const ku = (e: KeyboardEvent) => { down.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); apply(); };
    const blur = () => { down.clear(); apply(); };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('blur', blur); };
  }, [input]);
}

interface PlayerProps {
  input: MutableRefObject<MoveInput>;
  boxes: Box[];
  bounds: Box;
  start: [number, number];
  color: string;
  /** Posição compartilhada (lida pelo jogo para cômodo/proximidade). */
  posRef: MutableRefObject<THREE.Vector3>;
  cameraOffset: [number, number, number];
  speed?: number;
  paused?: boolean;
}

/** Jogador + câmera que segue. */
export function Player({ input, boxes, bounds, start, color, posRef, cameraOffset, speed = 3.4, paused }: PlayerProps) {
  const group = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const { camera, size } = useThree();
  const look = useMemo(() => new THREE.Vector3(), []);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const pos = useMemo(() => ({ x: start[0], z: start[1] }), [start]);
  const heading = useRef(0);
  const walkT = useRef(0);

  useEffect(() => { posRef.current.set(start[0], 0, start[1]); }, [posRef, start]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    let dx = 0; let dz = 0;
    if (!paused) {
      const i = input.current;
      if (i.x || i.z) {
        const len = Math.hypot(i.x, i.z) || 1;
        dx = (i.x / Math.max(1, len)) * speed * dt;
        dz = (i.z / Math.max(1, len)) * speed * dt;
      } else if (i.target) {
        const tx = i.target.x - pos.x; const tz = i.target.z - pos.z;
        const dist = Math.hypot(tx, tz);
        if (dist < 0.15) i.target = null;
        else { const step = Math.min(dist, speed * dt); dx = (tx / dist) * step; dz = (tz / dist) * step; }
      }
    }
    const before = { x: pos.x, z: pos.z };
    if (dx || dz) slide(pos, dx, dz, boxes, bounds);
    const moved = Math.hypot(pos.x - before.x, pos.z - before.z);
    // destino inalcançável (parede): desiste
    if ((dx || dz) && moved < 1e-4 && input.current.target) input.current.target = null;
    if (moved > 1e-4) {
      heading.current = Math.atan2(pos.x - before.x, pos.z - before.z);
      walkT.current += dt * 10;
    }
    posRef.current.set(pos.x, 0, pos.z);
    if (group.current) {
      group.current.position.set(pos.x, 0, pos.z);
      const cur = group.current.rotation.y;
      let diff = heading.current - cur;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      group.current.rotation.y = cur + diff * Math.min(1, dt * 12);
    }
    if (body.current) body.current.position.y = moved > 1e-4 ? Math.abs(Math.sin(walkT.current)) * 0.08 : 0;

    // câmera: mais alta e afastada no retrato (tela estreita)
    const portrait = size.width < size.height ? 1.3 : 1;
    tmp.set(pos.x + cameraOffset[0], cameraOffset[1] * portrait, pos.z + cameraOffset[2] * portrait);
    camera.position.lerp(tmp, Math.min(1, dt * 4));
    look.set(pos.x, 0.6, pos.z - 0.5);
    camera.lookAt(look);
  });

  return (
    <group ref={group} position={[start[0], 0, start[1]]}>
      <mesh rotation-x={-Math.PI / 2} position-y={0.01}>
        <circleGeometry args={[0.42, 16]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.22} />
      </mesh>
      <group ref={body}>
        <Kid color={color} />
      </group>
    </group>
  );
}

/** Criança low-poly (corpo, cabeça, braços, mochila). */
export function Kid({ color, skin = '#f1c27d', hair = '#3b2412' }: { color: string; skin?: string; hair?: string }) {
  return (
    <group>
      <mesh position={[0, 0.55, 0]}>
        <cylinderGeometry args={[0.24, 0.3, 0.7, 8]} />
        <meshLambertMaterial color={color} />
      </mesh>
      <mesh position={[0, 1.08, 0]}>
        <sphereGeometry args={[0.26, 12, 10]} />
        <meshLambertMaterial color={skin} />
      </mesh>
      <mesh position={[0, 1.2, -0.04]} scale={[1, 0.6, 1]}>
        <sphereGeometry args={[0.27, 12, 8]} />
        <meshLambertMaterial color={hair} />
      </mesh>
      <mesh position={[0, 0.62, -0.3]}>
        <boxGeometry args={[0.34, 0.4, 0.16]} />
        <meshLambertMaterial color="#fbbf24" />
      </mesh>
      <mesh position={[0.09, 1.1, 0.23]}><sphereGeometry args={[0.035, 6, 6]} /><meshBasicMaterial color="#111827" /></mesh>
      <mesh position={[-0.09, 1.1, 0.23]}><sphereGeometry args={[0.035, 6, 6]} /><meshBasicMaterial color="#111827" /></mesh>
    </group>
  );
}

/** Wolfie low-poly que acompanha o jogador com atraso. */
export function WolfieBuddy({ posRef, boxes, bounds }: { posRef: MutableRefObject<THREE.Vector3>; boxes: Box[]; bounds: Box }) {
  const g = useRef<THREE.Group>(null);
  const tail = useRef<THREE.Mesh>(null);
  const pos = useMemo(() => ({ x: 0, z: 0, init: false }), []);
  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const p = posRef.current;
    if (!pos.init) { pos.x = p.x + 0.9; pos.z = p.z + 0.6; pos.init = true; }
    const tx = p.x + 0.9 - pos.x; const tz = p.z + 0.6 - pos.z;
    const d = Math.hypot(tx, tz);
    if (d > 0.4) {
      const step = Math.min(d - 0.4, 3.2 * dt);
      slide(pos, (tx / d) * step, (tz / d) * step, boxes, bounds);
      if (g.current) g.current.rotation.y = Math.atan2(tx, tz);
    }
    if (g.current) g.current.position.set(pos.x, 0, pos.z);
    if (tail.current) tail.current.rotation.z = Math.sin(clock.elapsedTime * 8) * 0.4;
  });
  const grey = '#9ca3af'; const dark = '#4b5563';
  return (
    <group ref={g}>
      <mesh position={[0, 0.38, 0]}><boxGeometry args={[0.38, 0.34, 0.7]} /><meshLambertMaterial color={grey} /></mesh>
      <mesh position={[0, 0.7, 0.36]}><boxGeometry args={[0.36, 0.32, 0.32]} /><meshLambertMaterial color={grey} /></mesh>
      <mesh position={[0, 0.64, 0.58]}><boxGeometry args={[0.18, 0.14, 0.18]} /><meshLambertMaterial color="#e5e7eb" /></mesh>
      <mesh position={[0, 0.68, 0.68]}><boxGeometry args={[0.07, 0.06, 0.04]} /><meshBasicMaterial color="#111827" /></mesh>
      <mesh position={[0.11, 0.93, 0.34]}><coneGeometry args={[0.07, 0.18, 4]} /><meshLambertMaterial color={dark} /></mesh>
      <mesh position={[-0.11, 0.93, 0.34]}><coneGeometry args={[0.07, 0.18, 4]} /><meshLambertMaterial color={dark} /></mesh>
      <mesh position={[0.08, 0.76, 0.52]}><sphereGeometry args={[0.03, 6, 6]} /><meshBasicMaterial color="#0f172a" /></mesh>
      <mesh position={[-0.08, 0.76, 0.52]}><sphereGeometry args={[0.03, 6, 6]} /><meshBasicMaterial color="#0f172a" /></mesh>
      <mesh position={[0, 0.5, 0.25]}><boxGeometry args={[0.4, 0.08, 0.12]} /><meshLambertMaterial color="#dc2626" /></mesh>
      <mesh ref={tail} position={[0, 0.5, -0.42]} rotation-x={-0.9}><coneGeometry args={[0.08, 0.4, 5]} /><meshLambertMaterial color={dark} /></mesh>
      {[[0.12, 0.25], [-0.12, 0.25], [0.12, -0.25], [-0.12, -0.25]].map(([x, z], i) => (
        <mesh key={i} position={[x, 0.11, z]}><boxGeometry args={[0.09, 0.22, 0.09]} /><meshLambertMaterial color={dark} /></mesh>
      ))}
    </group>
  );
}

/** Textura com texto (placas, nomes dos cômodos, palavras). */
export function useLabelTexture(text: string, opts: { bg?: string; fg?: string; width?: number; height?: number } = {}) {
  const { bg = '#ffffff', fg = '#1e293b', width = 256, height = 96 } = opts;
  const tex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = bg;
    const r = 18;
    ctx.beginPath();
    ctx.moveTo(r, 0); ctx.arcTo(width, 0, width, height, r); ctx.arcTo(width, height, 0, height, r);
    ctx.arcTo(0, height, 0, 0, r); ctx.arcTo(0, 0, width, 0, r); ctx.closePath(); ctx.fill();
    ctx.fillStyle = fg;
    let size = Math.floor(height * 0.55);
    ctx.font = `800 ${size}px system-ui, -apple-system, Segoe UI, sans-serif`;
    while (ctx.measureText(text).width > width - 24 && size > 12) { size -= 2; ctx.font = `800 ${size}px system-ui, sans-serif`; }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, width / 2, height / 2 + 2);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 2;
    return t;
  }, [text, bg, fg, width, height]);
  useEffect(() => () => tex.dispose(), [tex]);
  return tex;
}

/** Placa que sempre olha para a câmera. */
export function Label({ text, position, scale = 1, bg, fg }: { text: string; position: [number, number, number]; scale?: number; bg?: string; fg?: string }) {
  const tex = useLabelTexture(text, { bg, fg });
  return (
    <sprite position={position} scale={[1.6 * scale, 0.6 * scale, 1]}>
      <spriteMaterial map={tex} depthTest={false} transparent />
    </sprite>
  );
}

/** Mede o FPS em janelas de 2 s e avisa o jogo para baixar a qualidade ou sugerir 2D. */
export function FpsGuard({ quality, onDecision, onSample }: { quality: Quality; onDecision: (d: 'downgrade' | 'suggest2d') => void; onSample?: (fps: number, calls: number) => void }) {
  const samples = useRef<number[]>([]);
  const acc = useRef({ frames: 0, time: 0 });
  const decided = useRef<string | null>(null);
  const { gl } = useThree();
  useEffect(() => { samples.current = []; decided.current = null; }, [quality]);
  useFrame((_, dt) => {
    acc.current.frames++;
    acc.current.time += dt;
    if (acc.current.time >= 2) {
      const fps = acc.current.frames / acc.current.time;
      acc.current = { frames: 0, time: 0 };
      samples.current = [...samples.current.slice(-5), fps];
      onSample?.(Math.round(fps), gl.info.render.calls);
      const d = fpsDecision(samples.current, quality);
      if (d !== 'ok' && decided.current !== `${quality}:${d}`) { decided.current = `${quality}:${d}`; onDecision(d); }
    }
  });
  return null;
}

/** Brilho pulsante em volta do alvo (dica). */
export function Glow({ position, radius = 0.8 }: { position: [number, number, number]; radius?: number }) {
  const m = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!m.current) return;
    const s = 1 + Math.sin(clock.elapsedTime * 5) * 0.15;
    m.current.scale.set(s, s, s);
    (m.current.material as THREE.MeshBasicMaterial).opacity = 0.35 + Math.sin(clock.elapsedTime * 5) * 0.15;
  });
  return (
    <mesh ref={m} position={position} rotation-x={-Math.PI / 2}>
      <ringGeometry args={[radius * 0.7, radius, 24]} />
      <meshBasicMaterial color="#facc15" transparent opacity={0.4} depthWrite={false} />
    </mesh>
  );
}

/** Marcador que pula sobre o alvo da missão. */
export function Marker({ position, color = '#facc15' }: { position: [number, number, number]; color?: string }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!g.current) return;
    g.current.position.y = position[1] + Math.sin(clock.elapsedTime * 3) * 0.15;
    g.current.rotation.y = clock.elapsedTime * 1.5;
  });
  return (
    <group ref={g} position={position}>
      <mesh rotation-x={Math.PI}><coneGeometry args={[0.22, 0.45, 4]} /><meshBasicMaterial color={color} /></mesh>
    </group>
  );
}
