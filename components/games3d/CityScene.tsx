// Cena 3D da Missão na Cidade: praça com ruas, prédios com placa em inglês,
// árvores instanciadas (1 draw call), moradores e a seta para o próximo alvo.

import { memo, useLayoutEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CITY_HALF, NPCS, PLACES, TALK_RADIUS, type Place } from '../../lib/games3d/city';
import { Kid, Label, Marker, Player, useLabelTexture, FpsGuard, type Box, type MoveInput } from './games3dWorld';
import type { Pos2 } from './games3dInput';
import type { Quality } from '../../lib/games3d/perf';

export const CITY_BOUNDS: Box = [-CITY_HALF + 1, CITY_HALF - 1, -CITY_HALF + 1, CITY_HALF - 1];
export const CITY_START: [number, number] = [0, 16];

export function cityColliders(): Box[] {
  const boxes: Box[] = PLACES.filter(p => p.size[0] > 0).map(p => [
    p.pos[0] - p.size[0] / 2, p.pos[0] + p.size[0] / 2, p.pos[1] - p.size[1] / 2, p.pos[1] + p.size[1] / 2,
  ]);
  boxes.push([-0.9, 0.9, 2.1, 3.9]); // fonte do parque
  return boxes;
}

/** Árvores fixas (fora das ruas e dos prédios). */
const TREES: Array<[number, number]> = [
  [-19, -19], [-19, -5], [-19, 9], [-19, 19], [19, -19], [19, -5], [19, 9], [19, 19], [-5, 19], [5, 19],
  [-4, 1], [4, 1], [-5, 6], [5, 7], [-17, 14], [17, 15], [-6, -19], [6, -19],
];

const Trees = memo(function Trees() {
  const trunks = useRef<THREE.InstancedMesh>(null);
  const tops = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    TREES.forEach(([x, z], i) => {
      m.makeTranslation(x, 0.5, z); trunks.current?.setMatrixAt(i, m);
      m.makeTranslation(x, 1.7, z); tops.current?.setMatrixAt(i, m);
    });
    if (trunks.current) trunks.current.instanceMatrix.needsUpdate = true;
    if (tops.current) tops.current.instanceMatrix.needsUpdate = true;
  }, []);
  return (
    <>
      <instancedMesh ref={trunks} args={[undefined, undefined, TREES.length]}>
        <cylinderGeometry args={[0.15, 0.2, 1, 6]} />
        <meshLambertMaterial color="#92400e" />
      </instancedMesh>
      <instancedMesh ref={tops} args={[undefined, undefined, TREES.length]}>
        <coneGeometry args={[0.9, 1.8, 7]} />
        <meshLambertMaterial color="#15803d" />
      </instancedMesh>
    </>
  );
});

function Sign({ text, position, rotation = 0 }: { text: string; position: [number, number, number]; rotation?: number }) {
  const tex = useLabelTexture(text.toUpperCase(), { bg: '#1e293b', fg: '#ffffff', width: 320, height: 96 });
  return (
    <mesh position={position} rotation-y={rotation}>
      <planeGeometry args={[3, 0.9]} />
      <meshBasicMaterial map={tex} />
    </mesh>
  );
}

function Building({ place }: { place: Place }) {
  const [w, d] = place.size;
  const h = 3;
  // frente voltada para a praça (centro)
  const faceZ = Math.abs(place.pos[1]) >= Math.abs(place.pos[0]);
  const sign = faceZ ? Math.sign(-place.pos[1]) : Math.sign(-place.pos[0]);
  const front: [number, number, number] = faceZ ? [0, 0, (d / 2 + 0.02) * sign] : [(w / 2 + 0.02) * sign, 0, 0];
  const rot = faceZ ? (sign > 0 ? 0 : Math.PI) : (sign > 0 ? Math.PI / 2 : -Math.PI / 2);
  return (
    <group position={[place.pos[0], 0, place.pos[1]]}>
      <mesh position={[0, h / 2, 0]}><boxGeometry args={[w, h, d]} /><meshLambertMaterial color={place.color} /></mesh>
      <mesh position={[0, h + 0.6, 0]} rotation-y={Math.PI / 4}><coneGeometry args={[Math.max(w, d) * 0.75, 1.2, 4]} /><meshLambertMaterial color={place.roof} /></mesh>
      <group position={front} rotation-y={rot}>
        <mesh position={[0, 0.8, 0]}><planeGeometry args={[1.1, 1.6]} /><meshLambertMaterial color="#78350f" /></mesh>
        <Sign text={place.en} position={[0, 2.3, 0.01]} />
      </group>
    </group>
  );
}

function OpenPlace({ place }: { place: Place }) {
  if (place.id === 'park') {
    return (
      <group position={[place.pos[0], 0, place.pos[1]]}>
        <mesh rotation-x={-Math.PI / 2} position-y={0.01}><circleGeometry args={[5, 24]} /><meshLambertMaterial color="#4ade80" /></mesh>
        <mesh position={[0, 0.3, -1]}><cylinderGeometry args={[0.9, 1, 0.6, 12]} /><meshLambertMaterial color="#cbd5e1" /></mesh>
        <mesh position={[0, 0.62, -1]}><cylinderGeometry args={[0.75, 0.75, 0.05, 12]} /><meshBasicMaterial color="#38bdf8" /></mesh>
        <mesh position={[0, 1.0, -1]}><cylinderGeometry args={[0.08, 0.12, 0.8, 6]} /><meshLambertMaterial color="#94a3b8" /></mesh>
        <mesh position={[2.2, 0.06, 1.6]}><boxGeometry args={[1.6, 0.06, 1.2]} /><meshLambertMaterial color="#f87171" /></mesh>
        <Label text="park" position={[0, 2.4, -1]} bg="#166534" fg="#ffffff" />
      </group>
    );
  }
  if (place.id === 'bus_stop') {
    return (
      <group position={[place.pos[0], 0, place.pos[1]]}>
        <mesh position={[-1.2, 1.1, 0]}><boxGeometry args={[0.1, 2.2, 0.1]} /><meshLambertMaterial color="#1e3a8a" /></mesh>
        <mesh position={[1.2, 1.1, 0]}><boxGeometry args={[0.1, 2.2, 0.1]} /><meshLambertMaterial color="#1e3a8a" /></mesh>
        <mesh position={[0, 2.25, 0]}><boxGeometry args={[2.8, 0.1, 1.2]} /><meshLambertMaterial color="#60a5fa" /></mesh>
        <mesh position={[0, 0.45, -0.3]}><boxGeometry args={[2.2, 0.1, 0.5]} /><meshLambertMaterial color="#e5e7eb" /></mesh>
        <Label text="bus stop" position={[0, 3, 0]} bg="#1e3a8a" fg="#ffffff" />
      </group>
    );
  }
  // banca de frutas
  return (
    <group position={[place.pos[0], 0, place.pos[1]]}>
      <mesh position={[0, 0.5, 0]}><boxGeometry args={[2.6, 1, 1.2]} /><meshLambertMaterial color="#a16207" /></mesh>
      <mesh position={[0, 2.2, 0]}><boxGeometry args={[3, 0.1, 1.6]} /><meshLambertMaterial color="#16a34a" /></mesh>
      {[-1.1, 1.1].map(x => <mesh key={x} position={[x, 1.6, 0.6]}><boxGeometry args={[0.08, 1.2, 0.08]} /><meshLambertMaterial color="#713f12" /></mesh>)}
      {[[-0.8, '#ef4444'], [-0.25, '#facc15'], [0.3, '#f97316'], [0.85, '#22c55e']].map(([x, c]) => (
        <mesh key={String(x)} position={[x as number, 1.1, 0.1]}><sphereGeometry args={[0.22, 8, 6]} /><meshLambertMaterial color={c as string} /></mesh>
      ))}
      <Label text="fruit stand" position={[0, 3, 0]} bg="#c2410c" fg="#ffffff" />
    </group>
  );
}

function NpcFigure({ npcId, position, facing, onTap }: { npcId: string; position: [number, number]; facing: number; onTap: () => void }) {
  const npc = NPCS[npcId];
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => { if (g.current) g.current.position.y = Math.sin(clock.elapsedTime * 2 + position[0]) * 0.03; });
  return (
    <group position={[position[0], 0, position[1]]} rotation-y={facing} onClick={e => { e.stopPropagation(); onTap(); }}>
      <group ref={g}><Kid color={npc.shirt} skin={npc.skin} hair={npc.hair} /></group>
      <mesh position={[0, 0.8, 0]} visible={false}><cylinderGeometry args={[0.7, 0.7, 1.8, 6]} /><meshBasicMaterial /></mesh>
    </group>
  );
}

/** Seta no chão, em volta do jogador, apontando para o alvo. */
function Compass({ posRef, target }: { posRef: MutableRefObject<Pos2>; target: [number, number] | null }) {
  const g = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!g.current) return;
    if (!target) { g.current.visible = false; return; }
    const p = posRef.current;
    const dx = target[0] - p.x; const dz = target[1] - p.z;
    const dist = Math.hypot(dx, dz);
    g.current.visible = dist > TALK_RADIUS + 1.5;
    g.current.position.set(p.x, 0.05, p.z);
    g.current.rotation.y = Math.atan2(dx, dz);
  });
  return (
    <group ref={g}>
      <mesh position={[0, 0, 1.4]} rotation-x={Math.PI / 2}>
        <coneGeometry args={[0.5, 1.1, 3]} />
        <meshBasicMaterial color="#facc15" />
      </mesh>
    </group>
  );
}

/** Avisa quando o jogador chega perto do morador da vez. */
function Proximity({ posRef, target, onNear }: { posRef: MutableRefObject<Pos2>; target: [number, number] | null; onNear: () => void }) {
  const fired = useRef<string | null>(null);
  useFrame(() => {
    if (!target) return;
    const key = `${target[0]},${target[1]}`;
    const p = posRef.current;
    const near = Math.hypot(target[0] - p.x, target[1] - p.z) < TALK_RADIUS;
    if (near && fired.current !== key) { fired.current = key; onNear(); }
    if (!near && fired.current === key) fired.current = null;
  });
  return null;
}

export interface CitySceneProps {
  input: MutableRefObject<MoveInput>;
  posRef: MutableRefObject<Pos2>;
  color: string;
  /** Moradores presentes nesta missão e onde. */
  npcs: Array<{ npcId: string; place: Place }>;
  targetNpc: string | null;
  paused: boolean;
  quality: Quality;
  onPerf: (d: 'downgrade' | 'suggest2d') => void;
  onSample?: (fps: number, calls: number) => void;
  onTapNpc: (npcId: string) => void;
  onNearTarget: () => void;
}

export function CityScene(props: CitySceneProps) {
  const colliders = useMemo(cityColliders, []);
  const target = props.npcs.find(n => n.npcId === props.targetNpc);
  const targetPos: [number, number] | null = target ? target.place.npcPos : null;
  return (
    <>
      <color attach="background" args={['#bfdbfe']} />
      <fog attach="fog" args={['#bfdbfe', 28, 60]} />
      <hemisphereLight args={['#ffffff', '#94a3b8', 1.1]} />
      <directionalLight position={[10, 18, 6]} intensity={1.1} />
      <mesh rotation-x={-Math.PI / 2} position-y={-0.01} onClick={e => { e.stopPropagation(); props.input.current.target = { x: e.point.x, z: e.point.z }; }}>
        <planeGeometry args={[CITY_HALF * 2 + 20, CITY_HALF * 2 + 20]} />
        <meshLambertMaterial color="#bbf7d0" />
      </mesh>
      {/* ruas em cruz + anel */}
      {[[0, 0, 4, CITY_HALF * 2], [0, 0, CITY_HALF * 2, 4], [0, -7, CITY_HALF * 2, 2.6], [0, 9, CITY_HALF * 2, 2.6]].map(([x, z, w, d], i) => (
        <mesh key={i} rotation-x={-Math.PI / 2} position={[x, 0.005, z]} onClick={e => { e.stopPropagation(); props.input.current.target = { x: e.point.x, z: e.point.z }; }}>
          <planeGeometry args={[w, d]} />
          <meshLambertMaterial color="#cbd5e1" />
        </mesh>
      ))}
      {PLACES.map(p => (p.size[0] > 0 ? <Building key={p.id} place={p} /> : <OpenPlace key={p.id} place={p} />))}
      <Trees />
      {props.npcs.map(({ npcId, place }) => {
        const [nx, nz] = place.npcPos;
        return <NpcFigure key={npcId} npcId={npcId} position={[nx, nz]} facing={Math.atan2(0 - nx, 4 - nz)} onTap={() => props.onTapNpc(npcId)} />;
      })}
      {targetPos && <Marker position={[targetPos[0], 2.1, targetPos[1]]} />}
      <Compass posRef={props.posRef} target={targetPos} />
      <Proximity posRef={props.posRef} target={props.paused ? null : targetPos} onNear={props.onNearTarget} />
      <Player input={props.input} boxes={colliders} bounds={CITY_BOUNDS} start={CITY_START} color={props.color} posRef={props.posRef} cameraOffset={[0, 15, 11]} speed={4.6} paused={props.paused} />
      <FpsGuard quality={props.quality} onDecision={props.onPerf} onSample={props.onSample} />
    </>
  );
}
