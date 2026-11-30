// Entrada do jogador (joystick, teclado, toque no chão) sem depender do Three.js:
// o modo leve (2D) e as telas dos jogos importam isto sem baixar o motor 3D.

import { useEffect, type MutableRefObject } from 'react';

export interface Pos2 { x: number; z: number }

export interface MoveInput {
  /** -1..1 do joystick ou teclado. */
  x: number;
  z: number;
  /** Destino do toque no chão (anda até lá). */
  target: Pos2 | null;
}

export const newMoveInput = (): MoveInput => ({ x: 0, z: 0, target: null });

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
