// Collision + ground queries: heightfield terrain, wade-able water, walkable decks (bridge / pier),
// static colliders in a spatial grid and a few dynamic ones (push blocks, gates, NPCs).
import * as THREE from 'three';
import type { Collider } from '../world/types';
import { heightAt, slopeAt, waterSurfaceAt, pathAt, pavedAt, forestAt, isPlateau, WATER, WATER_UP } from '../world/layout';
import type { Surface } from '../audio/audio';

export interface Deck {
  x: number; z: number; hw: number; hd: number; rot: number;
  /** height at local coordinates (lx along the deck's local X, lz along local Z) */
  height: (lx: number, lz: number) => number;
  surface: Surface;
}
export interface DynCollider {
  c: Collider;
  enabled: boolean;
  owner?: unknown;
}

const CELL = 4;
const key = (i: number, j: number) => (i + 512) * 2048 + (j + 512);
export const WADE_DEPTH = 0.62;
export const BOUNDS = 56;

export class Physics {
  private grid = new Map<number, Collider[]>();
  dynamics: DynCollider[] = [];
  decks: Deck[] = [];
  /** gameplay gates: return true to forbid standing at (x, z) */
  blockers: Array<(x: number, z: number) => boolean> = [];
  /** extra circular regions with their own footstep surface (ruin paving, plaza stone...) */
  surfaces: Array<{ x: number; z: number; r: number; s: Surface }> = [];

  addStatic(c: Collider) {
    const r = c.kind === 'circle' ? c.r : Math.hypot(c.hw, c.hd);
    for (let i = Math.floor((c.x - r) / CELL); i <= Math.floor((c.x + r) / CELL); i++)
      for (let j = Math.floor((c.z - r) / CELL); j <= Math.floor((c.z + r) / CELL); j++) {
        const k = key(i, j);
        let l = this.grid.get(k);
        if (!l) this.grid.set(k, (l = []));
        l.push(c);
      }
  }
  addStatics(list: Collider[], m?: THREE.Matrix4) {
    for (const c of list) this.addStatic(m ? transformCollider(c, m) : c);
  }
  addDynamic(c: Collider, owner?: unknown): DynCollider {
    const d = { c, enabled: true, owner };
    this.dynamics.push(d);
    return d;
  }
  removeDynamic(d: DynCollider) {
    const i = this.dynamics.indexOf(d);
    if (i >= 0) this.dynamics.splice(i, 1);
  }

  deckAt(x: number, z: number): { deck: Deck; y: number } | null {
    for (const d of this.decks) {
      const dx = x - d.x, dz = z - d.z;
      const c = Math.cos(d.rot), s = Math.sin(d.rot);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) <= d.hw && Math.abs(lz) <= d.hd) return { deck: d, y: d.height(lx, lz) };
    }
    return null;
  }
  groundY(x: number, z: number): number {
    const d = this.deckAt(x, z);
    return d ? d.y : heightAt(x, z);
  }
  /** depth of water the feet are in (0 on decks / dry land) */
  wadeDepth(x: number, z: number): number {
    if (this.deckAt(x, z)) return 0;
    const s = waterSurfaceAt(x, z);
    return s === null ? 0 : Math.max(0, s - heightAt(x, z));
  }
  surfaceAt(x: number, z: number): Surface {
    const d = this.deckAt(x, z);
    if (d) return d.deck.surface;
    if (this.wadeDepth(x, z) > 0.04) return 'water';
    for (const s of this.surfaces) if (Math.hypot(x - s.x, z - s.z) < s.r) return s.s;
    const h = heightAt(x, z);
    if (pavedAt(x, z) > 0.55) return 'stone';
    if (pathAt(x, z) > 0.45) return 'dirt';
    if (h < (isPlateau(x, z) ? WATER_UP : WATER) + 0.4) return 'sand';
    if (forestAt(x, z) > 0.5) return 'leaves';
    return 'grass';
  }
  walkable(x: number, z: number, radius = 0): boolean {
    if (Math.abs(x) > BOUNDS || Math.abs(z) > BOUNDS) return false;
    for (const b of this.blockers) if (b(x, z)) return false;
    if (this.deckAt(x, z)) return true;
    if (slopeAt(x, z) > 0.95) return false;
    const s = waterSurfaceAt(x, z);
    if (s !== null && s - heightAt(x, z) > WADE_DEPTH) return false;
    void radius;
    return true;
  }

  private pushOut(pos: THREE.Vector3, r: number, c: Collider): boolean {
    if (c.kind === 'circle') {
      const dx = pos.x - c.x, dz = pos.z - c.z;
      const d = Math.hypot(dx, dz), min = r + c.r;
      if (d >= min) return false;
      if (d < 1e-5) { pos.x += min; return true; }
      pos.x = c.x + (dx / d) * min;
      pos.z = c.z + (dz / d) * min;
      return true;
    }
    const cs = Math.cos(c.rot), sn = Math.sin(c.rot);
    const dx = pos.x - c.x, dz = pos.z - c.z;
    let lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
    const qx = Math.max(-c.hw, Math.min(c.hw, lx)), qz = Math.max(-c.hd, Math.min(c.hd, lz));
    let ex = lx - qx, ez = lz - qz;
    const d = Math.hypot(ex, ez);
    if (d >= r) return false;
    if (d < 1e-5) {
      // centre is inside the box: push out through the nearest face
      const px = c.hw - Math.abs(lx), pz = c.hd - Math.abs(lz);
      if (px < pz) lx = Math.sign(lx || 1) * (c.hw + r); else lz = Math.sign(lz || 1) * (c.hd + r);
    } else {
      ex /= d; ez /= d;
      lx = qx + ex * r; lz = qz + ez * r;
    }
    pos.x = c.x + lx * cs + lz * sn;
    pos.z = c.z - lx * sn + lz * cs;
    return true;
  }

  /** Push a circle out of all colliders. Returns the dynamic collider it touched (for pushing blocks). */
  resolve(pos: THREE.Vector3, r: number, ignore?: DynCollider): DynCollider | null {
    let touched: DynCollider | null = null;
    for (let iter = 0; iter < 3; iter++) {
      let any = false;
      const i0 = Math.floor((pos.x - r) / CELL), i1 = Math.floor((pos.x + r) / CELL), j0 = Math.floor((pos.z - r) / CELL), j1 = Math.floor((pos.z + r) / CELL);
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const l = this.grid.get(key(i, j));
          if (l) for (const c of l) any = this.pushOut(pos, r, c) || any;
        }
      for (const d of this.dynamics) {
        if (!d.enabled || d === ignore) continue;
        if (this.pushOut(pos, r, d.c)) { any = true; touched = d; }
      }
      if (!any) break;
    }
    return touched;
  }

  /** Move with terrain rules + collider resolution. Returns touched dynamic collider. */
  move(pos: THREE.Vector3, r: number, dx: number, dz: number, ignore?: DynCollider): DynCollider | null {
    const ox = pos.x, oz = pos.z;
    const tryStep = (sx: number, sz: number) => {
      if (this.walkable(pos.x + sx, pos.z + sz)) { pos.x += sx; pos.z += sz; return true; }
      return false;
    };
    if (!tryStep(dx, dz)) {
      // slide along whichever axis is free
      if (!tryStep(dx, 0)) tryStep(0, dz);
    }
    const t = this.resolve(pos, r, ignore);
    if (!this.walkable(pos.x, pos.z)) { pos.x = ox; pos.z = oz; }
    return t;
  }

  /** True if a circle at this spot overlaps any collider. */
  blocked(x: number, z: number, r: number, ignore?: DynCollider): boolean {
    const p = new THREE.Vector3(x, 0, z);
    this.resolve(p, r, ignore);
    return Math.hypot(p.x - x, p.z - z) > 1e-3 || !this.walkable(x, z);
  }
}

export function transformCollider(c: Collider, m: THREE.Matrix4): Collider {
  const p = new THREE.Vector3(c.x, 0, c.z).applyMatrix4(m);
  const e = m.elements;
  const sx = Math.hypot(e[0], e[2]);
  const ry = Math.atan2(e[8], e[10]) ; // rotation about Y
  if (c.kind === 'circle') return { kind: 'circle', x: p.x, z: p.z, r: c.r * sx };
  return { kind: 'box', x: p.x, z: p.z, hw: c.hw * sx, hd: c.hd * sx, rot: c.rot + ry };
}
