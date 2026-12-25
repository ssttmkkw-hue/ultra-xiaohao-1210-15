// Shared game context handed to props and actors (keeps modules decoupled from the Game class).
import * as THREE from 'three';
import type { Physics } from './physics';
import type { AudioSystem, Sfx } from '../audio/audio';
import type { Particles } from './fx';
import type { Player } from './player';
import type { CameraRig } from './camera';
import type { World } from '../world/world';

export type PickupKind = 'dew' | 'heart' | 'ore';

export interface Ctx {
  /** parent for dynamic objects */
  root: THREE.Group;
  physics: Physics;
  audio: AudioSystem;
  fx: Particles;
  player: Player;
  cam: CameraRig;
  world: World;
  time: number;
  /** freeze gameplay for a few frames (impact weight) */
  hitStop(sec: number): void;
  /** positional one-shot: attenuated and panned by distance from the camera focus */
  sfx(name: Sfx, pos?: THREE.Vector3 | null, volume?: number, pitch?: number): void;
  drop(kind: PickupKind, x: number, y: number, z: number, n?: number): void;
  /** random small loot (dew / the odd heart when wounded) */
  loot(x: number, y: number, z: number, chance: number): void;
  damagePlayer(amount: number, fromX: number, fromZ: number, knock?: number): boolean;
}

/** Sword arc test against a circular target. */
export function inArc(px: number, pz: number, fx: number, fz: number, reach: number, cosArc: number, tx: number, tz: number, tr: number): boolean {
  const dx = tx - px, dz = tz - pz;
  const d = Math.hypot(dx, dz);
  if (d - tr > reach) return false;
  if (d < 0.55 + tr) return true;
  return (dx * fx + dz * fz) / d > cosArc;
}
export interface Swing {
  x: number; z: number; fx: number; fz: number; reach: number; cosArc: number; id: number; power: number;
}
