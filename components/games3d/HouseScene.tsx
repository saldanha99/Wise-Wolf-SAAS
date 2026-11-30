// Cena 3D da Casa do Wolfie: 4 cômodos com paredes baixas (a câmera vê de
// cima), móveis low-poly feitos de formas simples e as coisas do A2.

import { memo, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { FURNITURE, ROOMS, THINGS, type HouseObject, type ObjectShape, type RoomId, type Spot, type ThingId, roomAt } from '../../lib/games3d/house';
import { Glow, Label, Player, WolfieBuddy, useLabelTexture, FpsGuard, type Box, type MoveInput } from './games3dWorld';
import type { Pos2 } from './games3dInput';
import type { Quality } from '../../lib/games3d/perf';

const WALL_H = 1.3;
const T = 0.2;

/** Segmentos de parede: [x0, z0, x1, z1] — com vãos de porta entre cômodos. */
function wallSegments(): Array<[number, number, number, number]> {
  const segs: Array<[number, number, number, number]> = [
    [-8, -6, 8, -6], [-8, 6, 8, 6], [-8, -6, -8, 6], [8, -6, 8, 6],
  ];
  const splitZ = (x: number, z0: number, z1: number, gaps: Array<[number, number]>) => {
    let cur = z0;
    for (const [g0, g1] of gaps) { segs.push([x, cur, x, g0]); cur = g1; }
    segs.push([x, cur, x, z1]);
  };
  const splitX = (z: number, x0: number, x1: number, gaps: Array<[number, number]>) => {
    let cur = x0;
    for (const [g0, g1] of gaps) { segs.push([cur, z, g0, z]); cur = g1; }
    segs.push([cur, z, x1, z]);
  };
  splitZ(0, -6, 6, [[-3.6, -2], [2, 3.6]]);
  splitX(0, -8, 8, [[-4.8, -3.2], [3.2, 4.8]]);
  return segs;
}

const FOOTPRINT: Partial<Record<ObjectShape, [number, number]>> = {
  sofa: [2.2, 0.9], tv: [1.4, 0.3], lamp: [0.4, 0.4], plant: [0.5, 0.5], table: [1.6, 1.0], chair: [0.5, 0.5],
  fridge: [0.9, 0.8], stove: [0.9, 0.7], bed: [1.6, 2.2], wardrobe: [1.4, 0.6], desk: [1.2, 0.6], teddy: [0.4, 0.4],
  bathtub: [1.8, 0.9], toilet: [0.5, 0.7], sink: [0.7, 0.5],
};

export function houseColliders(): Box[] {
  const boxes: Box[] = wallSegments().map(([x0, z0, x1, z1]) => [
    Math.min(x0, x1) - T / 2, Math.max(x0, x1) + T / 2, Math.min(z0, z1) - T / 2, Math.max(z0, z1) + T / 2,
  ]);
  for (const o of FURNITURE) {
    const fp = FOOTPRINT[o.shape];
    if (!fp) continue;
    const turned = Math.abs(Math.sin(o.rot ?? 0)) > 0.5;
    const [w, d] = turned ? [fp[1], fp[0]] : fp;
    boxes.push([o.pos[0] - w / 2, o.pos[0] + w / 2, o.pos[1] - d / 2, o.pos[1] + d / 2]);
  }
  return boxes;
}

/** Onde o nome do cômodo fica no chão (longe das paredes e dos móveis). */
const ROOM_LABEL_AT: Record<RoomId, [number, number]> = {
  living_room: [-4, 3.6], kitchen: [4, 1.3], bedroom: [-3.4, -2.3], bathroom: [4, -2.3],
};

export const HOUSE_BOUNDS: Box = [-7.7, 7.7, -5.7, 5.7];
export const HOUSE_START: [number, number] = [-3.5, 2.6];

function L({ color }: { color: string }) {
  return <meshLambertMaterial color={color} />;
}

/** Desenho de cada móvel (origem no chão, frente para +z). */
function Shape({ shape }: { shape: ObjectShape }) {
  switch (shape) {
    case 'sofa': return (<group>
      <mesh position={[0, 0.3, 0]}><boxGeometry args={[2.2, 0.4, 0.9]} /><L color="#2563eb" /></mesh>
      <mesh position={[0, 0.7, -0.35]}><boxGeometry args={[2.2, 0.5, 0.2]} /><L color="#1d4ed8" /></mesh>
      <mesh position={[1.0, 0.55, 0]}><boxGeometry args={[0.2, 0.3, 0.9]} /><L color="#1d4ed8" /></mesh>
      <mesh position={[-1.0, 0.55, 0]}><boxGeometry args={[0.2, 0.3, 0.9]} /><L color="#1d4ed8" /></mesh>
    </group>);
    case 'tv': return (<group>
      <mesh position={[0, 0.25, 0]}><boxGeometry args={[1.4, 0.5, 0.3]} /><L color="#78350f" /></mesh>
      <mesh position={[0, 0.95, 0]}><boxGeometry args={[1.3, 0.8, 0.08]} /><L color="#111827" /></mesh>
      <mesh position={[0, 0.95, 0.045]}><planeGeometry args={[1.18, 0.68]} /><meshBasicMaterial color="#38bdf8" /></mesh>
    </group>);
    case 'lamp': return (<group>
      <mesh position={[0, 0.5, 0]}><cylinderGeometry args={[0.04, 0.12, 1.0, 6]} /><L color="#6b7280" /></mesh>
      <mesh position={[0, 1.1, 0]}><coneGeometry args={[0.3, 0.35, 8, 1, true]} /><meshBasicMaterial color="#fde047" side={THREE.DoubleSide} /></mesh>
    </group>);
    case 'plant': return (<group>
      <mesh position={[0, 0.2, 0]}><cylinderGeometry args={[0.2, 0.15, 0.4, 8]} /><L color="#c2410c" /></mesh>
      <mesh position={[0, 0.7, 0]}><icosahedronGeometry args={[0.35, 0]} /><L color="#16a34a" /></mesh>
    </group>);
    case 'door': return (<group>
      <mesh position={[0, 0.95, 0]}><boxGeometry args={[1.0, 1.9, 0.1]} /><L color="#92400e" /></mesh>
      <mesh position={[0.35, 0.95, 0.07]}><sphereGeometry args={[0.06, 6, 6]} /><L color="#facc15" /></mesh>
    </group>);
    case 'window': return (<group>
      <mesh position={[0, 0.9, 0]}><boxGeometry args={[1.2, 0.8, 0.08]} /><L color="#f8fafc" /></mesh>
      <mesh position={[0, 0.9, 0.05]}><planeGeometry args={[1.0, 0.62]} /><meshBasicMaterial color="#93c5fd" /></mesh>
    </group>);
    case 'fridge': return (<group>
      <mesh position={[0, 0.9, 0]}><boxGeometry args={[0.9, 1.8, 0.8]} /><L color="#e5e7eb" /></mesh>
      <mesh position={[0.3, 1.1, 0.42]}><boxGeometry args={[0.06, 0.5, 0.04]} /><L color="#6b7280" /></mesh>
    </group>);
    case 'stove': return (<group>
      <mesh position={[0, 0.45, 0]}><boxGeometry args={[0.9, 0.9, 0.7]} /><L color="#f3f4f6" /></mesh>
      <mesh position={[0, 0.91, 0]}><boxGeometry args={[0.85, 0.02, 0.65]} /><L color="#111827" /></mesh>
      <mesh position={[0, 0.45, 0.36]}><planeGeometry args={[0.6, 0.4]} /><meshBasicMaterial color="#1f2937" /></mesh>
    </group>);
    case 'clock': return (<group>
      <mesh position={[0, 1.0, 0]} rotation-x={Math.PI / 2}><cylinderGeometry args={[0.3, 0.3, 0.06, 16]} /><L color="#ffffff" /></mesh>
      <mesh position={[0, 1.08, 0.04]}><boxGeometry args={[0.03, 0.18, 0.02]} /><meshBasicMaterial color="#111827" /></mesh>
      <mesh position={[0.06, 1.0, 0.04]}><boxGeometry args={[0.14, 0.03, 0.02]} /><meshBasicMaterial color="#111827" /></mesh>
    </group>);
    case 'table': return (<group>
      <mesh position={[0, 0.75, 0]}><boxGeometry args={[1.6, 0.08, 1.0]} /><L color="#b45309" /></mesh>
      {[[0.7, 0.42], [-0.7, 0.42], [0.7, -0.42], [-0.7, -0.42]].map(([x, z], i) => (
        <mesh key={i} position={[x, 0.36, z]}><boxGeometry args={[0.08, 0.72, 0.08]} /><L color="#92400e" /></mesh>
      ))}
    </group>);
    case 'chair': return (<group>
      <mesh position={[0, 0.45, 0]}><boxGeometry args={[0.5, 0.06, 0.5]} /><L color="#ef4444" /></mesh>
      <mesh position={[0, 0.8, -0.22]}><boxGeometry args={[0.5, 0.6, 0.06]} /><L color="#dc2626" /></mesh>
      {[[0.2, 0.2], [-0.2, 0.2], [0.2, -0.2], [-0.2, -0.2]].map(([x, z], i) => (
        <mesh key={i} position={[x, 0.22, z]}><boxGeometry args={[0.05, 0.44, 0.05]} /><L color="#991b1b" /></mesh>
      ))}
    </group>);
    case 'bed': return (<group>
      <mesh position={[0, 0.4, 0]}><boxGeometry args={[1.6, 0.2, 2.2]} /><L color="#a16207" /></mesh>
      <mesh position={[0, 0.56, 0.1]}><boxGeometry args={[1.5, 0.14, 1.9]} /><L color="#f472b6" /></mesh>
      <mesh position={[0, 0.66, -0.8]}><boxGeometry args={[1.0, 0.14, 0.4]} /><L color="#ffffff" /></mesh>
      <mesh position={[0, 0.7, -1.08]}><boxGeometry args={[1.6, 0.8, 0.1]} /><L color="#854d0e" /></mesh>
      {[[0.72, 1.02], [-0.72, 1.02], [0.72, -1.02], [-0.72, -1.02]].map(([x, z], i) => (
        <mesh key={i} position={[x, 0.15, z]}><boxGeometry args={[0.1, 0.3, 0.1]} /><L color="#713f12" /></mesh>
      ))}
    </group>);
    case 'wardrobe': return (<group>
      <mesh position={[0, 1.0, 0]}><boxGeometry args={[1.4, 2.0, 0.6]} /><L color="#a16207" /></mesh>
      <mesh position={[0, 1.0, 0.31]}><boxGeometry args={[0.02, 1.9, 0.02]} /><L color="#422006" /></mesh>
    </group>);
    case 'desk': return (<group>
      <mesh position={[0, 0.72, 0]}><boxGeometry args={[1.2, 0.06, 0.6]} /><L color="#0ea5e9" /></mesh>
      <mesh position={[0.5, 0.36, 0]}><boxGeometry args={[0.08, 0.72, 0.56]} /><L color="#0369a1" /></mesh>
      <mesh position={[-0.5, 0.36, 0]}><boxGeometry args={[0.08, 0.72, 0.56]} /><L color="#0369a1" /></mesh>
    </group>);
    case 'teddy': return (<group>
      <mesh position={[0, 0.22, 0]}><sphereGeometry args={[0.2, 10, 8]} /><L color="#b45309" /></mesh>
      <mesh position={[0, 0.5, 0]}><sphereGeometry args={[0.15, 10, 8]} /><L color="#b45309" /></mesh>
      <mesh position={[0.11, 0.62, 0]}><sphereGeometry args={[0.06, 6, 6]} /><L color="#92400e" /></mesh>
      <mesh position={[-0.11, 0.62, 0]}><sphereGeometry args={[0.06, 6, 6]} /><L color="#92400e" /></mesh>
    </group>);
    case 'bathtub': return (<group>
      <mesh position={[0, 0.3, 0]}><boxGeometry args={[1.8, 0.6, 0.9]} /><L color="#ffffff" /></mesh>
      <mesh position={[0, 0.58, 0]}><boxGeometry args={[1.6, 0.04, 0.7]} /><meshBasicMaterial color="#7dd3fc" /></mesh>
    </group>);
    case 'toilet': return (<group>
      <mesh position={[0, 0.22, 0.05]}><cylinderGeometry args={[0.22, 0.18, 0.44, 10]} /><L color="#ffffff" /></mesh>
      <mesh position={[0, 0.6, -0.25]}><boxGeometry args={[0.45, 0.5, 0.18]} /><L color="#f3f4f6" /></mesh>
    </group>);
    case 'sink': return (<group>
      <mesh position={[0, 0.4, 0]}><cylinderGeometry args={[0.08, 0.1, 0.8, 6]} /><L color="#e5e7eb" /></mesh>
      <mesh position={[0, 0.82, 0]}><boxGeometry args={[0.7, 0.1, 0.5]} /><L color="#ffffff" /></mesh>
      <mesh position={[0, 0.98, -0.18]}><boxGeometry args={[0.05, 0.22, 0.05]} /><L color="#9ca3af" /></mesh>
    </group>);
    case 'mirror': return (<group>
      <mesh position={[0, 0, 0]}><boxGeometry args={[0.7, 0.5, 0.05]} /><L color="#cbd5e1" /></mesh>
      <mesh position={[0, 0, 0.03]}><planeGeometry args={[0.6, 0.4]} /><meshBasicMaterial color="#e0f2fe" /></mesh>
    </group>);
    case 'towel': return (<group>
      <mesh position={[0, 0.95, 0]}><boxGeometry args={[0.7, 0.06, 0.06]} /><L color="#9ca3af" /></mesh>
      <mesh position={[0, 0.7, 0.04]}><boxGeometry args={[0.55, 0.5, 0.04]} /><L color="#f97316" /></mesh>
    </group>);
    default: return null;
  }
}

function Thing({ thing }: { thing: ThingId }) {
  switch (thing) {
    case 'ball': return <mesh position={[0, 0.18, 0]}><icosahedronGeometry args={[0.18, 1]} /><L color="#f97316" /></mesh>;
    case 'cat': return (<group>
      <mesh position={[0, 0.16, 0]}><boxGeometry args={[0.2, 0.2, 0.42]} /><L color="#fb923c" /></mesh>
      <mesh position={[0, 0.3, 0.22]}><boxGeometry args={[0.2, 0.18, 0.18]} /><L color="#fb923c" /></mesh>
      <mesh position={[0.06, 0.43, 0.22]}><coneGeometry args={[0.04, 0.09, 4]} /><L color="#c2410c" /></mesh>
      <mesh position={[-0.06, 0.43, 0.22]}><coneGeometry args={[0.04, 0.09, 4]} /><L color="#c2410c" /></mesh>
      <mesh position={[0, 0.25, -0.28]} rotation-x={-0.8}><cylinderGeometry args={[0.025, 0.025, 0.3, 4]} /><L color="#c2410c" /></mesh>
    </group>);
    case 'book': return <mesh position={[0, 0.05, 0]} rotation-y={0.3}><boxGeometry args={[0.36, 0.1, 0.26]} /><L color="#dc2626" /></mesh>;
    case 'cup': return (<group>
      <mesh position={[0, 0.09, 0]}><cylinderGeometry args={[0.09, 0.07, 0.18, 10]} /><L color="#ffffff" /></mesh>
      <mesh position={[0.1, 0.1, 0]}><torusGeometry args={[0.05, 0.015, 4, 8]} /><L color="#ffffff" /></mesh>
    </group>);
    case 'shoes': return (<group>
      <mesh position={[0.1, 0.06, 0]}><boxGeometry args={[0.14, 0.12, 0.32]} /><L color="#22c55e" /></mesh>
      <mesh position={[-0.1, 0.06, 0.04]}><boxGeometry args={[0.14, 0.12, 0.32]} /><L color="#22c55e" /></mesh>
    </group>);
  }
}

function FloorLabel({ text, position }: { text: string; position: [number, number, number] }) {
  const tex = useLabelTexture(text, { bg: 'rgba(255,255,255,0.75)', fg: '#334155' });
  return (
    <mesh position={position} rotation-x={-Math.PI / 2}>
      <planeGeometry args={[2.4, 0.9]} />
      <meshBasicMaterial map={tex} transparent depthWrite={false} />
    </mesh>
  );
}

const Furniture = memo(function Furniture({ onTapObject }: { onTapObject: (id: string, at: [number, number]) => void }) {
  return (
    <>
      {FURNITURE.map(o => (
        <group
          key={o.id}
          position={[o.pos[0], o.shape === 'mirror' ? 1.0 : 0, o.pos[1]]}
          rotation-y={o.rot ?? 0}
          onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onTapObject(o.id, o.pos); }}
        >
          <Shape shape={o.shape} />
        </group>
      ))}
    </>
  );
});

function Walls() {
  const segs = useMemo(wallSegments, []);
  return (
    <>
      {segs.map(([x0, z0, x1, z1], i) => {
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 0.01) return null;
        const horizontal = Math.abs(z1 - z0) < 0.01;
        return (
          <mesh key={i} position={[(x0 + x1) / 2, WALL_H / 2, (z0 + z1) / 2]}>
            <boxGeometry args={horizontal ? [len + T, WALL_H, T] : [T, WALL_H, len + T]} />
            <meshLambertMaterial color="#fef3c7" />
          </mesh>
        );
      })}
    </>
  );
}

/** Avisa o jogo quando o jogador muda de cômodo (sem re-render a cada quadro). */
function RoomWatcher({ posRef, onRoom }: { posRef: MutableRefObject<Pos2>; onRoom: (r: RoomId) => void }) {
  const last = useRef<RoomId | null>(null);
  useFrame(() => {
    const r = roomAt(posRef.current.x, posRef.current.z);
    if (r && r !== last.current) { last.current = r; onRoom(r); }
  });
  return null;
}

export interface FloatingWord { key: string; text: string; position: [number, number, number]; good: boolean }

export interface HouseSceneProps {
  input: MutableRefObject<MoveInput>;
  posRef: MutableRefObject<Pos2>;
  color: string;
  things: Array<{ thing: ThingId; spot: Spot }>;
  hint: [number, number, number] | null;
  words: FloatingWord[];
  showRoomNames: boolean;
  paused: boolean;
  quality: Quality;
  onPerf: (d: 'downgrade' | 'suggest2d') => void;
  onSample?: (fps: number, calls: number) => void;
  onTapObject: (id: string, at: [number, number]) => void;
  onTapThing: (spotId: string) => void;
  onRoom: (r: RoomId) => void;
}

export function HouseScene(props: HouseSceneProps) {
  const colliders = useMemo(houseColliders, []);
  const { input } = props;
  return (
    <>
      <color attach="background" args={['#bae6fd']} />
      <hemisphereLight args={['#ffffff', '#a3a3a3', 1.1]} />
      <directionalLight position={[6, 12, 8]} intensity={1.2} />
      {/* grama em volta + chão de cada cômodo (toque = andar até lá) */}
      <mesh rotation-x={-Math.PI / 2} position-y={-0.02} onClick={e => { e.stopPropagation(); input.current.target = { x: e.point.x, z: e.point.z }; }}>
        <planeGeometry args={[40, 34]} />
        <meshLambertMaterial color="#86efac" />
      </mesh>
      {ROOMS.map(r => {
        const [x0, x1, z0, z1] = r.bounds;
        return (
          <mesh key={r.id} rotation-x={-Math.PI / 2} position={[(x0 + x1) / 2, 0, (z0 + z1) / 2]}
            onClick={e => { e.stopPropagation(); input.current.target = { x: e.point.x, z: e.point.z }; }}>
            <planeGeometry args={[x1 - x0, z1 - z0]} />
            <meshLambertMaterial color={r.floor} />
          </mesh>
        );
      })}
      {props.showRoomNames && ROOMS.map(r => (
        <FloorLabel key={`l-${r.id}`} text={r.en} position={[ROOM_LABEL_AT[r.id][0], 0.02, ROOM_LABEL_AT[r.id][1]]} />
      ))}
      <Walls />
      <Furniture onTapObject={props.onTapObject} />
      {props.things.map(({ thing, spot }) => (
        <group key={`${thing}-${spot.id}`} position={[spot.pos[0], spot.y, spot.pos[1]]}
          onClick={e => { e.stopPropagation(); props.onTapThing(spot.id); }}>
          <Thing thing={thing} />
          {/* área de toque maior que o objeto (dedo de criança) */}
          <mesh position={[0, 0.2, 0]} visible={false}><sphereGeometry args={[0.45, 6, 6]} /><meshBasicMaterial /></mesh>
        </group>
      ))}
      {props.hint && <Glow position={[props.hint[0], 0.04, props.hint[2]]} radius={1.1} />}
      {props.words.map(w => (
        <Label key={w.key} text={w.text} position={w.position} bg={w.good ? '#10b981' : '#ffffff'} fg={w.good ? '#ffffff' : '#1e293b'} scale={1.1} />
      ))}
      <Player input={input} boxes={colliders} bounds={HOUSE_BOUNDS} start={HOUSE_START} color={props.color} posRef={props.posRef} cameraOffset={[0, 8.5, 6.5]} paused={props.paused} />
      <WolfieBuddy posRef={props.posRef} boxes={colliders} bounds={HOUSE_BOUNDS} />
      <RoomWatcher posRef={props.posRef} onRoom={props.onRoom} />
      <FpsGuard quality={props.quality} onDecision={props.onPerf} onSample={props.onSample} />
    </>
  );
}

export const thingMeta = THINGS;
export type { HouseObject };
