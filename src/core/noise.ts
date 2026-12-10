// Deterministic random + noise utilities shared by terrain, textures and asset generators.

export class Rng {
  private s: number;
  constructor(seed = 1) {
    this.s = seed >>> 0 || 1;
  }
  /** Save / restore the stream position (lets late additions draw numbers without reshuffling what follows). */
  get state(): number { return this.s; }
  set state(v: number) { this.s = v; }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  int(a: number, b: number): number {
    return Math.floor(this.range(a, b + 1));
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length) % arr.length];
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  gauss(): number {
    return (this.next() + this.next() + this.next() + this.next() - 2) * 0.866;
  }
  sign(): number {
    return this.next() < 0.5 ? -1 : 1;
  }
}

export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const remap = (x: number, a: number, b: number, c: number, d: number) => c + (d - c) * clamp((x - a) / (b - a));

export function hash2(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function hash3(x: number, y: number, z: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Value noise in [0,1]. `period` > 0 makes it tile on that lattice period. */
export function vnoise2(x: number, y: number, seed = 0, period = 0, periodY = period): number {
  let xi = Math.floor(x);
  let yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  let x1 = xi + 1;
  let y1 = yi + 1;
  if (period > 0) {
    xi = ((xi % period) + period) % period;
    yi = ((yi % periodY) + periodY) % periodY;
    x1 = ((x1 % period) + period) % period;
    y1 = ((y1 % periodY) + periodY) % periodY;
  }
  const u = fade(xf);
  const v = fade(yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(x1, yi, seed);
  const c = hash2(xi, y1, seed);
  const d = hash2(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function vnoise3(x: number, y: number, z: number, seed = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
  const h = (i: number, j: number, k: number) => hash3(xi + i, yi + j, zi + k, seed);
  const x00 = lerp(h(0, 0, 0), h(1, 0, 0), u);
  const x10 = lerp(h(0, 1, 0), h(1, 1, 0), u);
  const x01 = lerp(h(0, 0, 1), h(1, 0, 1), u);
  const x11 = lerp(h(0, 1, 1), h(1, 1, 1), u);
  return lerp(lerp(x00, x10, v), lerp(x01, x11, v), w);
}

/** Fractal value noise in [0,1]. */
export function fbm2(x: number, y: number, oct = 4, seed = 0, period = 0, lac = 2, gain = 0.5, periodY = period): number {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise2(x * f, y * f, seed + i * 17, period > 0 ? Math.round(period * f) : 0, period > 0 ? Math.round(periodY * f) : 0);
    n += a;
    a *= gain;
    f *= lac;
  }
  return s / n;
}

export function fbm3(x: number, y: number, z: number, oct = 4, seed = 0): number {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise3(x * f, y * f, z * f, seed + i * 17);
    n += a;
    a *= 0.5;
    f *= 2;
  }
  return s / n;
}

/** Ridged noise in [0,1] (sharp crests). */
export function ridged2(x: number, y: number, oct = 4, seed = 0, period = 0, periodY = period): number {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    const v = 1 - Math.abs(vnoise2(x * f, y * f, seed + i * 31, period > 0 ? Math.round(period * f) : 0, period > 0 ? Math.round(periodY * f) : 0) * 2 - 1);
    s += a * v * v;
    n += a;
    a *= 0.5;
    f *= 2;
  }
  return s / n;
}

export interface WorleyResult {
  f1: number;
  f2: number;
  id: number;
  cx: number;
  cy: number;
}

/** Cellular noise. Distances in lattice units. `period` > 0 tiles. `jitter` 0..1. */
export function worley2(x: number, y: number, seed = 0, period = 0, jitter = 1, out?: WorleyResult, periodY = period): WorleyResult {
  const xi = Math.floor(x), yi = Math.floor(y);
  let f1 = 1e9, f2 = 1e9, id = 0, bx = 0, by = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      let cx = xi + i, cy = yi + j;
      let hx = cx, hy = cy;
      if (period > 0) {
        hx = ((hx % period) + period) % period;
        hy = ((hy % periodY) + periodY) % periodY;
      }
      const px = cx + 0.5 + (hash2(hx, hy, seed) - 0.5) * jitter;
      const py = cy + 0.5 + (hash2(hx, hy, seed + 101) - 0.5) * jitter;
      const dx = px - x, dy = py - y;
      const d = dx * dx + dy * dy;
      if (d < f1) {
        f2 = f1;
        f1 = d;
        id = hash2(hx, hy, seed + 733);
        bx = px;
        by = py;
      } else if (d < f2) f2 = d;
    }
  }
  const r = out ?? ({} as WorleyResult);
  r.f1 = Math.sqrt(f1);
  r.f2 = Math.sqrt(f2);
  r.id = id;
  r.cx = bx;
  r.cy = by;
  return r;
}
