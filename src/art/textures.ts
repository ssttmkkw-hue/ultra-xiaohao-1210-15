// Procedural, hand-painted style texture library.
// Surface textures are RGBA DataTextures: RGB = albedo (sRGB), A = height (used for bump + blending).
// Cut-out atlases (leaves, plants) keep A = coverage.
import * as THREE from 'three';
import { fbm2, vnoise2, worley2, ridged2, Rng, clamp, lerp, smoothstep, hash2, WorleyResult } from '../core/noise';

type RGB = [number, number, number];
const hex = (h: number): RGB => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const mix3 = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul3 = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];

function finish(data: Uint8Array, size: number, opts: { srgb?: boolean; repeat?: boolean; aniso?: number; mip?: boolean } = {}): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = opts.repeat === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.generateMipmaps = opts.mip !== false;
  tex.minFilter = opts.mip !== false ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = opts.aniso ?? 4;
  tex.needsUpdate = true;
  return tex;
}

/** Build a tiling surface texture from a per-pixel function returning [r,g,b,height(0..1)]. */
function surface(size: number, fn: (u: number, v: number, x: number, y: number) => [number, number, number, number]): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = fn(x / size, y / size, x, y);
      const i = (y * size + x) * 4;
      data[i] = clamp(c[0], 0, 255);
      data[i + 1] = clamp(c[1], 0, 255);
      data[i + 2] = clamp(c[2], 0, 255);
      data[i + 3] = clamp(c[3] * 255, 0, 255);
    }
  }
  return finish(data, size);
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  return [c, ctx];
}

/** Draw something at all wrapped positions so strokes tile seamlessly. */
function wrapDraw(size: number, x: number, y: number, r: number, draw: (x: number, y: number) => void) {
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const px = x + ox * size, py = y + oy * size;
      if (px > -r && px < size + r && py > -r && py < size + r) draw(px, py);
    }
  }
}

const rgbCss = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

/** Convert a painted canvas into a surface texture; height from luminance mixed with supplied fn. */
function canvasSurface(c: HTMLCanvasElement, heightFn?: (u: number, v: number, lum: number) => number): THREE.DataTexture {
  const size = c.width;
  const img = c.getContext('2d')!.getImageData(0, 0, size, size).data;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const r = img[i * 4], g = img[i * 4 + 1], b = img[i * 4 + 2];
    const lum = (r * 0.3 + g * 0.6 + b * 0.1) / 255;
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    const x = i % size, y = (i / size) | 0;
    data[i * 4 + 3] = clamp((heightFn ? heightFn(x / size, y / size, lum) : lum) * 255, 0, 255);
  }
  return finish(data, size);
}

function canvasCutout(c: HTMLCanvasElement, repeat = false): THREE.DataTexture {
  const size = c.width;
  const img = c.getContext('2d')!.getImageData(0, 0, size, size).data;
  const data = new Uint8Array(size * size * 4);
  // un-premultiplied RGBA; bleed colour into transparent texels to avoid dark fringes in mips
  data.set(img);
  const filled = new Uint8Array(size * size);
  for (let i = 0; i < size * size; i++) filled[i] = data[i * 4 + 3] > 8 ? 1 : 0;
  for (let pass = 0; pass < 6; pass++) {
    const next = filled.slice();
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        if (filled[i]) continue;
        let r = 0, g = 0, b = 0, n = 0;
        for (let k = 0; k < 4; k++) {
          const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0), ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
          const j = ny * size + nx;
          if (filled[j]) { r += data[j * 4]; g += data[j * 4 + 1]; b += data[j * 4 + 2]; n++; }
        }
        if (n) { data[i * 4] = r / n; data[i * 4 + 1] = g / n; data[i * 4 + 2] = b / n; next[i] = 1; }
      }
    }
    filled.set(next);
  }
  for (let i = 0; i < size * size; i++) if (!filled[i]) { data[i * 4] = 96; data[i * 4 + 1] = 120; data[i * 4 + 2] = 60; }
  const tex = finish(data, size, { repeat });
  tex.anisotropy = 2;
  return tex;
}

// ---------------------------------------------------------------- surfaces

function texGrass(): THREE.DataTexture {
  const S = 512;
  const [c, g] = canvas(S);
  const rng = new Rng(11);
  g.fillStyle = '#577a3a';
  g.fillRect(0, 0, S, S);
  // soft blotches
  for (let i = 0; i < 260; i++) {
    const x = rng.range(0, S), y = rng.range(0, S), r = rng.range(18, 60);
    const colr = mix3(hex(0x48703a), hex(0x7d9648), rng.next());
    wrapDraw(S, x, y, r, (px, py) => {
      const gr = g.createRadialGradient(px, py, 0, px, py, r);
      gr.addColorStop(0, rgbCss(colr, 0.35));
      gr.addColorStop(1, rgbCss(colr, 0));
      g.fillStyle = gr;
      g.fillRect(px - r, py - r, r * 2, r * 2);
    });
  }
  // blade strokes, layered dark → light
  g.lineCap = 'round';
  for (let layer = 0; layer < 3; layer++) {
    const n = 5200;
    for (let i = 0; i < n; i++) {
      const x = rng.range(0, S), y = rng.range(0, S);
      const len = rng.range(5, 13), ang = -Math.PI / 2 + rng.gauss() * 0.7;
      const t = rng.next();
      const base = layer === 0 ? mix3(hex(0x3b6233), hex(0x4c7438), t) : layer === 1 ? mix3(hex(0x587f3c), hex(0x759445), t) : mix3(hex(0x849f4c), hex(0xa5b262), t);
      g.strokeStyle = rgbCss(base, layer === 2 ? 0.55 : 0.7);
      g.lineWidth = rng.range(1.2, 2.6);
      wrapDraw(S, x, y, 16, (px, py) => {
        g.beginPath();
        g.moveTo(px, py);
        g.quadraticCurveTo(px + Math.cos(ang) * len * 0.5 + rng.range(-2, 2), py + Math.sin(ang) * len * 0.5, px + Math.cos(ang) * len, py + Math.sin(ang) * len);
        g.stroke();
      });
    }
  }
  return canvasSurface(c, (u, v, lum) => lum * 1.4 - 0.1);
}

function texDirt(): THREE.DataTexture {
  const S = 512, P = 8;
  const w: WorleyResult = {} as WorleyResult;
  const A = hex(0x8c6a49), B = hex(0xa98862), D = hex(0x5f4733);
  return surface(S, (u, v) => {
    const n = fbm2(u * P, v * P, 5, 3, P);
    const n2 = fbm2(u * P * 4, v * P * 4, 3, 9, P * 4);
    let c = mix3(D, A, 0.62 + smoothstep(0.2, 0.8, n) * 0.38);
    c = mix3(c, B, smoothstep(0.45, 0.85, n2) * 0.45);
    let h = n * 0.6 + n2 * 0.25;
    // damp patches + dusty highlights for a painted, uneven look
    const damp = smoothstep(0.52, 0.75, fbm2(u * 5 + 7, v * 5 + 3, 4, 77, 5));
    c = mix3(c, mul3(D, 1.05), damp * 0.4);
    worley2(u * 22, v * 22, 5, 22, 0.9, w);
    const grit = smoothstep(0.16, 0.05, w.f1) * (w.id > 0.5 ? 1 : 0);
    c = mix3(c, mul3(B, 1.06), grit * 0.5);
    h += grit * 0.3 - damp * 0.1;
    // small cracks / grain
    const gr = vnoise2(u * 190, v * 190, 21, 190);
    c = mul3(c, 0.9 + gr * 0.2);
    return [c[0], c[1], c[2], h];
  });
}

function texRock(): THREE.DataTexture {
  const S = 512, P = 6;
  const w: WorleyResult = {} as WorleyResult;
  const base = hex(0x8f897d), warm = hex(0xa59a84), cool = hex(0x6c727a), lichen = hex(0xb4b38a);
  return surface(S, (u, v) => {
    const warpx = fbm2(u * P, v * P, 3, 41, P) - 0.5;
    const warpy = fbm2(u * P + 3.7, v * P + 1.3, 3, 47, P) - 0.5;
    // strata bands (run along U, layered in V)
    const sv = v * 18 + warpx * 3.2;
    const band = Math.abs(((sv % 1) + 1) % 1 - 0.5) * 2;
    const strata = smoothstep(0.0, 0.25, band);
    const bandId = hash2(Math.floor(sv), 0, 77);
    // cracks
    worley2(u * 7 + warpx * 0.8, v * 7 + warpy * 0.8, 9, 7, 1, w);
    const crack = smoothstep(0.0, 0.07, w.f2 - w.f1);
    const n = fbm2(u * P * 2, v * P * 2, 5, 13, P * 2);
    const fine = vnoise2(u * 140, v * 140, 3, 140);
    let c = mix3(cool, base, smoothstep(0.3, 0.7, n));
    c = mix3(c, warm, bandId * 0.55);
    const lic = smoothstep(0.62, 0.75, fbm2(u * 10, v * 10, 3, 99, 10));
    c = mix3(c, lichen, lic * 0.35);
    c = mul3(c, (0.62 + 0.38 * strata) * (0.55 + 0.45 * crack) * (0.9 + fine * 0.2));
    const h = n * 0.45 + strata * 0.22 + crack * 0.3 + w.id * 0.08;
    return [c[0], c[1], c[2], h];
  });
}

function texSand(): THREE.DataTexture {
  const S = 256, P = 8;
  const w: WorleyResult = {} as WorleyResult;
  const a = hex(0xcdb98c), b = hex(0xb39c72);
  return surface(S, (u, v) => {
    const n = fbm2(u * P, v * P, 4, 5, P);
    const g = vnoise2(u * 128, v * 128, 2, 128);
    let c = mix3(b, a, n);
    c = mul3(c, 0.9 + g * 0.2);
    worley2(u * 20, v * 20, 15, 20, 0.9, w);
    const peb = w.id > 0.6 ? smoothstep(0.3 * w.id, 0.1, w.f1) : 0;
    if (peb > 0) c = mix3(c, mix3(hex(0x8d8a84), hex(0xd8d2c2), (w.id * 13) % 1), clamp(peb * 1.5));
    return [c[0], c[1], c[2], n * 0.5 + peb * 0.5];
  });
}

/** Rubble masonry: irregular stones with recessed mortar. */
function texCobble(): THREE.DataTexture {
  const S = 512;
  const w: WorleyResult = {} as WorleyResult;
  const tones: RGB[] = [hex(0x9a9486), hex(0x857f76), hex(0xa89c86), hex(0x7b8286), hex(0xb0a794)];
  const mortar = hex(0x5b5347);
  return surface(S, (u, v) => {
    const wx = fbm2(u * 6, v * 6, 2, 3, 6) - 0.5, wy = fbm2(u * 6 + 9, v * 6 + 4, 2, 5, 6) - 0.5;
    worley2(u * 9 + wx * 0.5, v * 14 + wy * 0.5, 23, 9, 0.75, w, 14);
    // tile manually: worley period differs per axis so wrap ourselves
    const cellId = w.id;
    const edge = w.f2 - w.f1;
    const stone = smoothstep(0.03, 0.16, edge);
    const tone = tones[Math.floor(cellId * tones.length) % tones.length];
    const n = fbm2(u * 24, v * 24, 4, 31, 24);
    const fine = vnoise2(u * 160, v * 160, 8, 160);
    let c = mul3(tone, 0.8 + n * 0.35 + (cellId - 0.5) * 0.18);
    c = mul3(c, 0.92 + fine * 0.16);
    c = mix3(mortar, c, stone);
    const bulge = smoothstep(0.0, 0.5, edge);
    return [c[0], c[1], c[2], stone * (0.45 + bulge * 0.4) + n * 0.15];
  });
}

function texPlaster(): THREE.DataTexture {
  const S = 256, P = 4;
  const a = hex(0xeadfc6), b = hex(0xd6c5a4), stain = hex(0xb9a888);
  return surface(S, (u, v) => {
    const n = fbm2(u * P, v * P, 5, 7, P);
    const tro = fbm2(u * 3, v * 22, 3, 17, 3, 2, 0.5, 22);
    const fine = vnoise2(u * 90, v * 90, 4, 90);
    let c = mix3(b, a, smoothstep(0.3, 0.7, n));
    c = mix3(c, stain, smoothstep(0.6, 0.9, fbm2(u * 5 + 2, v * 5, 4, 55, 5)) * 0.45);
    c = mul3(c, 0.93 + fine * 0.1 + (tro - 0.5) * 0.08);
    return [c[0], c[1], c[2], n * 0.4 + tro * 0.3 + fine * 0.3];
  });
}

/** Wood grain running along V. Neutral warm brown; tinted per use by vertex colour. */
function texWood(): THREE.DataTexture {
  const S = 512;
  const a = hex(0xb08a60), b = hex(0x7a5a3c), d = hex(0x4a3526);
  return surface(S, (u, v) => {
    const wv = fbm2(u * 4, v * 2, 3, 3, 4, 2, 0.5, 2) - 0.5;
    // knots
    const k = worley2(u * 3, v * 2, 61, 3, 1, undefined, 2);
    const knot = k.id > 0.7 ? smoothstep(0.22, 0.02, k.f1) : 0;
    const gx = u * 26 + wv * 2.2 + knot * Math.sin(k.f1 * 60) * 0.6;
    const line = Math.abs(((gx % 1) + 1) % 1 - 0.5) * 2;
    const grain = fbm2(u * 60, v * 3, 3, 19, 60, 2, 0.5, 3);
    const fine = vnoise2(u * 200, v * 14, 6, 200, 14);
    let c = mix3(b, a, smoothstep(0.15, 0.85, line * 0.6 + grain * 0.5));
    c = mix3(c, d, smoothstep(0.82, 1.0, 1 - line) * 0.7 + knot * 0.6);
    c = mul3(c, 0.88 + fine * 0.2);
    const h = line * 0.5 + grain * 0.3 + fine * 0.2 - knot * 0.2;
    return [c[0], c[1], c[2], h];
  });
}

/** Tree bark: deep vertical furrows. V is up the trunk. */
function texBark(): THREE.DataTexture {
  const S = 512;
  const a = hex(0x8a7460), b = hex(0x54443a), moss = hex(0x6f7f45);
  const w: WorleyResult = {} as WorleyResult;
  return surface(S, (u, v) => {
    const wp = fbm2(u * 5, v * 3, 3, 3, 5, 2, 0.5, 3) - 0.5;
    worley2(u * 12 + wp * 1.4, v * 3.0, 77, 12, 0.9, w, 3);
    const ridge = smoothstep(0.02, 0.32, w.f2 - w.f1);
    const r2 = ridged2(u * 16 + wp * 2, v * 3, 3, 9, 16, 3);
    const fine = vnoise2(u * 150, v * 60, 6, 150, 60);
    let c = mix3(b, a, ridge * 0.75 + r2 * 0.25);
    c = mul3(c, 0.82 + fine * 0.3 + (w.id - 0.5) * 0.15);
    const m = smoothstep(0.6, 0.8, fbm2(u * 6, v * 6, 3, 44, 6));
    c = mix3(c, moss, m * 0.35 * ridge);
    return [c[0], c[1], c[2], ridge * 0.7 + r2 * 0.2 + fine * 0.1];
  });
}

/** Woven cloth: fine weave + soft dye variation. Light neutral, tint by vertex color. */
function texCloth(): THREE.DataTexture {
  const S = 256;
  return surface(S, (u, v, x, y) => {
    const wx = Math.sin(x * Math.PI * 0.5) * 0.5 + 0.5, wy = Math.sin(y * Math.PI * 0.5) * 0.5 + 0.5;
    const weave = ((x >> 1) + (y >> 1)) % 2 === 0 ? wx : wy;
    const n = fbm2(u * 6, v * 6, 4, 2, 6);
    const l = 205 + weave * 26 + (n - 0.5) * 40;
    return [l, l * 0.985, l * 0.96, weave * 0.6 + n * 0.4];
  });
}

/** Hammered / worn metal. */
function texMetal(): THREE.DataTexture {
  const S = 256;
  const w: WorleyResult = {} as WorleyResult;
  return surface(S, (u, v) => {
    worley2(u * 14, v * 14, 3, 14, 1, w);
    const n = fbm2(u * 8, v * 8, 4, 5, 8);
    const dent = smoothstep(0.0, 0.5, w.f1);
    const l = 150 + dent * 50 + (n - 0.5) * 60;
    return [l, l, l * 1.02, dent * 0.6 + n * 0.4];
  });
}

/** Weathered ancient masonry – paler, teal-shifted, with soft pitting. */
function texRuin(): THREE.DataTexture {
  const S = 512, P = 6;
  const w: WorleyResult = {} as WorleyResult;
  const a = hex(0xa3a898), b = hex(0x7f8a84), c0 = hex(0xbdb9a2), dark = hex(0x4f5a58);
  return surface(S, (u, v) => {
    const n = fbm2(u * P, v * P, 5, 71, P);
    const n2 = fbm2(u * P * 3, v * P * 3, 4, 73, P * 3);
    worley2(u * 22, v * 22, 12, 22, 1, w);
    const pit = smoothstep(0.25, 0.05, w.f1) * (w.id > 0.55 ? 1 : 0);
    worley2(u * 5 + n * 0.6, v * 5 + n2 * 0.6, 19, 5, 1, w);
    const crack = smoothstep(0.0, 0.035, w.f2 - w.f1);
    const fine = vnoise2(u * 170, v * 170, 2, 170);
    let c = mix3(b, a, smoothstep(0.3, 0.7, n));
    c = mix3(c, c0, smoothstep(0.55, 0.85, n2) * 0.5);
    c = mix3(c, dark, pit * 0.55 + (1 - crack) * 0.6);
    c = mul3(c, 0.9 + fine * 0.18);
    return [c[0], c[1], c[2], n * 0.4 + n2 * 0.2 + crack * 0.3 - pit * 0.3 + 0.1];
  });
}

/** Thatch / straw – strokes flowing down V. */
function texThatch(): THREE.DataTexture {
  const S = 512;
  const [c, g] = canvas(S);
  const rng = new Rng(5);
  g.fillStyle = '#8c7a45';
  g.fillRect(0, 0, S, S);
  g.lineCap = 'round';
  for (let i = 0; i < 9000; i++) {
    const x = rng.range(0, S), y = rng.range(0, S), len = rng.range(18, 60);
    const t = rng.next();
    const colr = t < 0.3 ? mix3(hex(0x5f5230), hex(0x7a6a3c), rng.next()) : mix3(hex(0x9a8a50), hex(0xcdbb78), rng.next());
    g.strokeStyle = rgbCss(colr, 0.8);
    g.lineWidth = rng.range(1, 2.4);
    const dx = rng.range(-5, 5);
    wrapDraw(S, x, y, 64, (px, py) => {
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(px + dx, py + len);
      g.stroke();
    });
  }
  return canvasSurface(c);
}

// ---------------------------------------------------------------- shader helper textures

/** RGBA tiling noise: R,G = two fbm fields, B = worley, A = high freq. Linear. */
function texNoise(): THREE.DataTexture {
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  const w: WorleyResult = {} as WorleyResult;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S, i = (y * S + x) * 4;
      data[i] = fbm2(u * 4, v * 4, 5, 1, 4) * 255;
      data[i + 1] = fbm2(u * 8, v * 8, 4, 2, 8) * 255;
      worley2(u * 8, v * 8, 4, 8, 1, w);
      data[i + 2] = clamp(w.f1) * 255;
      data[i + 3] = vnoise2(u * 64, v * 64, 5, 64) * 255;
    }
  }
  const t = finish(data, S, { srgb: false });
  t.anisotropy = 1;
  return t;
}

/** Tiling water normal map (RG = slope, B = height) from layered noise. Linear. */
function texWaterNormal(): THREE.DataTexture {
  const S = 256, P = 6;
  const H = new Float32Array(S * S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      const r = ridged2(u * P, v * P, 3, 8, P);
      H[y * S + x] = fbm2(u * P, v * P, 4, 3, P) * 0.6 + (1 - r) * 0.4;
    }
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const xm = (x + S - 1) % S, xp = (x + 1) % S, ym = (y + S - 1) % S, yp = (y + 1) % S;
      const dx = (H[y * S + xp] - H[y * S + xm]) * 6, dy = (H[yp * S + x] - H[ym * S + x]) * 6;
      const i = (y * S + x) * 4;
      data[i] = clamp(dx * 0.5 + 0.5) * 255;
      data[i + 1] = clamp(dy * 0.5 + 0.5) * 255;
      data[i + 2] = H[y * S + x] * 255;
      data[i + 3] = 255;
    }
  return finish(data, S, { srgb: false });
}

/** Tiling caustics pattern (R). */
function texCaustics(): THREE.DataTexture {
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  const w: WorleyResult = {} as WorleyResult;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      const wx = (fbm2(u * 4, v * 4, 2, 5, 4) - 0.5) * 0.7, wy = (fbm2(u * 4 + 5, v * 4 + 2, 2, 6, 4) - 0.5) * 0.7;
      worley2(u * 6 + wx, v * 6 + wy, 2, 6, 1, w);
      const a = Math.pow(clamp(1 - (w.f2 - w.f1) * 2.2), 5);
      worley2(u * 10 + wy, v * 10 + wx, 7, 10, 1, w);
      const b = Math.pow(clamp(1 - (w.f2 - w.f1) * 2.4), 6);
      const i = (y * S + x) * 4;
      data[i] = clamp(a * 0.8 + b * 0.5) * 255;
      data[i + 1] = data[i];
      data[i + 2] = data[i];
      data[i + 3] = 255;
    }
  return finish(data, S, { srgb: false });
}

// ---------------------------------------------------------------- cut-out atlases

function leafShape(g: CanvasRenderingContext2D, x: number, y: number, len: number, wid: number, ang: number, fill: RGB, vein: RGB, lobed = 0) {
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  const gr = g.createLinearGradient(0, -wid, 0, wid);
  gr.addColorStop(0, rgbCss(mul3(fill, 1.1)));
  gr.addColorStop(0.5, rgbCss(fill));
  gr.addColorStop(1, rgbCss(mul3(fill, 0.8)));
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(0, 0);
  if (lobed > 0) {
    // oak-ish wavy outline
    const n = 4;
    for (let i = 1; i <= n; i++) {
      const t = i / n, px = t * len;
      const w = wid * Math.sin(t * Math.PI) ** 0.7;
      g.quadraticCurveTo(px - len / n * 0.5, -w * (1 + lobed), px, -w * (i === n ? 0 : 0.72));
    }
    for (let i = n - 1; i >= 0; i--) {
      const t = i / n, px = t * len;
      const w = wid * Math.sin(t * Math.PI) ** 0.7;
      g.quadraticCurveTo(px + len / n * 0.5, w * (1 + lobed), px, w * (i === 0 ? 0 : 0.72));
    }
  } else {
    g.bezierCurveTo(len * 0.25, -wid * 1.25, len * 0.75, -wid * 0.9, len, 0);
    g.bezierCurveTo(len * 0.75, wid * 0.9, len * 0.25, wid * 1.25, 0, 0);
  }
  g.closePath();
  g.fill();
  g.strokeStyle = rgbCss(vein, 0.55);
  g.lineWidth = Math.max(1, wid * 0.09);
  g.beginPath();
  g.moveTo(len * 0.04, 0);
  g.lineTo(len * 0.94, 0);
  g.stroke();
  g.restore();
}

/**
 * Foliage atlas 2x2 (each cell 512):
 *  [0,0] broadleaf clump A   [1,0] broadleaf clump B (denser, smaller leaves)
 *  [0,1] conifer needle spray [1,1] hanging strand (willow / vines)
 * Colours are light, neutral greens – species tint comes from vertex colours.
 */
function texLeafAtlas(): THREE.DataTexture {
  const S = 1024, C = 512;
  const [c, g] = canvas(S);
  const rng = new Rng(3);
  g.clearRect(0, 0, S, S);
  const light = hex(0xf6f6ec), mid = hex(0xd9dccb), dark = hex(0xa9af98), vein = hex(0x7d846e);

  const clump = (ox: number, oy: number, nLeaves: number, lenA: number, lenB: number, lob: number) => {
    const cx = ox + C / 2, cy = oy + C / 2;
    // twigs
    g.strokeStyle = 'rgba(120,104,88,0.9)';
    g.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rng.range(-0.3, 0.3), r = rng.range(90, 170);
      g.lineWidth = rng.range(3, 6);
      g.beginPath();
      g.moveTo(cx, cy);
      g.quadraticCurveTo(cx + Math.cos(a + 0.3) * r * 0.5, cy + Math.sin(a + 0.3) * r * 0.5, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      g.stroke();
    }
    // leaves back to front: dark inside first then light outer
    const leaves: Array<{ x: number; y: number; a: number; l: number; t: number }> = [];
    for (let i = 0; i < nLeaves; i++) {
      const a = rng.range(0, Math.PI * 2);
      const r = Math.sqrt(rng.next()) * 178;
      const l = rng.range(lenA, lenB);
      leaves.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, a: a + rng.range(-0.9, 0.9), l, t: rng.next() });
    }
    leaves.sort((p, q) => p.t - q.t);
    for (const lf of leaves) {
      const fill = lf.t < 0.35 ? mix3(dark, mid, lf.t / 0.35) : mix3(mid, light, (lf.t - 0.35) / 0.65);
      // keep inside the cell
      const ex = lf.x + Math.cos(lf.a) * lf.l, ey = lf.y + Math.sin(lf.a) * lf.l;
      if (Math.hypot(ex - cx, ey - cy) > C / 2 - 10) continue;
      leafShape(g, lf.x, lf.y, lf.l, lf.l * rng.range(0.24, 0.34), lf.a, fill, vein, lob);
    }
  };
  clump(0, 0, 70, 70, 105, 0.0);
  clump(C, 0, 120, 46, 72, 0.35);

  // conifer spray: central twig with rows of needles, fan-shaped
  {
    const ox = 0, oy = C;
    const spray = (bx: number, by: number, ang: number, len: number) => {
      g.save();
      g.translate(bx, by);
      g.rotate(ang);
      g.strokeStyle = 'rgba(120,104,88,1)';
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(len, 0);
      g.stroke();
      for (let i = 0; i < len; i += 3.2) {
        const t = i / len;
        const nl = (1 - t * 0.7) * 40 * rng.range(0.8, 1.15);
        for (const s of [-1, 1]) {
          const colr = mix3(dark, light, rng.next() * 0.9);
          g.strokeStyle = rgbCss(colr, 1);
          g.lineWidth = rng.range(3.0, 4.6);
          g.beginPath();
          g.moveTo(i, 0);
          g.lineTo(i + nl * 0.55, s * nl);
          g.stroke();
        }
      }
      g.restore();
    };
    const bx = ox + C / 2, by = oy + C - 16;
    spray(bx, by, -Math.PI / 2, 470);
    for (let i = 0; i < 4; i++) {
      const t = 0.2 + (i / 4) * 0.5;
      for (const s of [-1, 1]) spray(bx, by - t * 470, -Math.PI / 2 + s * rng.range(0.45, 0.6), (1 - t) * 200 + 40);
    }
  }
  // hanging strand: a drooping stem with paired leaves (V runs downward)
  {
    const ox = C, oy = C;
    for (let sIdx = 0; sIdx < 3; sIdx++) {
      const x0 = ox + 110 + sIdx * 145 + rng.range(-20, 20);
      let px = x0, py = oy + 8;
      const segs = 30;
      for (let i = 0; i < segs; i++) {
        const t = i / segs;
        const nx = x0 + Math.sin(t * 5 + sIdx * 2) * 22, ny = oy + 8 + (t + 1 / segs) * (C - 40) * rng.range(0.97, 1.0) * (0.86 + sIdx * 0.06);
        g.strokeStyle = 'rgba(150,154,130,1)';
        g.lineWidth = 3.5;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(nx, ny);
        g.stroke();
        for (const s of [-1, 1]) {
          const fill = mix3(dark, light, rng.next());
          leafShape(g, nx, ny, rng.range(34, 52), rng.range(8, 12), Math.PI / 2 + s * rng.range(0.5, 1.0), fill, vein);
        }
        px = nx; py = ny;
      }
    }
  }
  return canvasCutout(c);
}

/**
 * Plant atlas 4x4 (each cell 256). Row/col indices via PLANT_UV.
 * r0: fern frond, grass tuft, reed/cattail, ivy leaf
 * r1: daisy, bluebell, poppy, pink blossom
 * r2: lily pad, lily flower, clover patch, mushroom cap (top)
 * r3: petal, fallen leaf (autumn), fallen leaf (green), butterfly wing
 */
function texPlantAtlas(): THREE.DataTexture {
  const S = 1024, C = 256;
  const [c, g] = canvas(S);
  const rng = new Rng(7);
  g.clearRect(0, 0, S, S);
  const cell = (cx: number, cy: number, fn: () => void) => {
    g.save();
    g.beginPath();
    g.rect(cx * C + 2, cy * C + 2, C - 4, C - 4);
    g.clip();
    g.translate(cx * C, cy * C);
    fn();
    g.restore();
  };
  const light = hex(0xe0ecb0), mid = hex(0xb4cf80), dark = hex(0x7fa258), vein = hex(0x688a48);

  // fern frond (base at bottom centre, tip up)
  cell(0, 0, () => {
    g.strokeStyle = rgbCss(dark);
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(128, 250);
    g.quadraticCurveTo(122, 120, 128, 10);
    g.stroke();
    for (let i = 0; i < 26; i++) {
      const t = i / 26, y = 244 - t * 232;
      const len = Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI) * 104 + 8;
      for (const s of [-1, 1]) {
        const fill = mix3(dark, light, rng.next() * 0.8 + t * 0.2);
        leafShape(g, 128 + s * 2, y, len, 9, s > 0 ? -0.42 : Math.PI + 0.42, fill, vein);
      }
    }
  });
  // grass tuft – several blades fanning from bottom centre
  cell(1, 0, () => {
    for (let i = 0; i < 21; i++) {
      const k = (i * 7) % 21;
      const a = -Math.PI / 2 + (k - 10) * 0.075 + rng.range(-0.06, 0.06);
      const len = rng.range(120, 240) * (1 - Math.abs(k - 10) * 0.025);
      const fill = mix3(dark, light, rng.next());
      const bx = 128 + (k - 10) * 6.5;
      const tx = bx + Math.cos(a) * len + rng.range(-14, 14), ty = 254 + Math.sin(a) * len;
      const gr = g.createLinearGradient(bx, 254, tx, ty);
      gr.addColorStop(0, rgbCss(mul3(fill, 0.6)));
      gr.addColorStop(1, rgbCss(mul3(fill, 1.06)));
      g.fillStyle = gr;
      const hw = rng.range(8, 13);
      g.beginPath();
      g.moveTo(bx - hw, 256);
      g.quadraticCurveTo(bx + Math.cos(a) * len * 0.5 - hw, 254 + Math.sin(a) * len * 0.5, tx, ty);
      g.quadraticCurveTo(bx + Math.cos(a) * len * 0.5 + hw, 254 + Math.sin(a) * len * 0.5, bx + hw, 256);
      g.fill();
    }
  });
  // reed with cattail
  cell(2, 0, () => {
    for (let i = 0; i < 5; i++) {
      const bx = 78 + i * 26, lean = rng.range(-18, 18), top = rng.range(18, 80);
      const fill = mix3(dark, mid, rng.next());
      g.fillStyle = rgbCss(fill);
      g.beginPath();
      g.moveTo(bx - 6, 254);
      g.quadraticCurveTo(bx - 3 + lean * 0.4, 130, bx + lean, top);
      g.quadraticCurveTo(bx + 4 + lean * 0.4, 130, bx + 6, 254);
      g.fill();
      if (i % 2 === 1) {
        g.fillStyle = '#6a4630';
        g.beginPath();
        g.ellipse(bx + lean, top + 34, 8, 30, lean * 0.004, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
  // ivy leaf (stem at bottom)
  cell(3, 0, () => {
    const gr = g.createRadialGradient(128, 150, 10, 128, 140, 120);
    gr.addColorStop(0, rgbCss(light));
    gr.addColorStop(1, rgbCss(dark));
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(128, 236);
    g.bezierCurveTo(60, 250, 8, 190, 30, 120);
    g.bezierCurveTo(50, 130, 60, 110, 62, 70);
    g.bezierCurveTo(90, 80, 110, 50, 128, 14);
    g.bezierCurveTo(146, 50, 166, 80, 194, 70);
    g.bezierCurveTo(196, 110, 206, 130, 226, 120);
    g.bezierCurveTo(248, 190, 196, 250, 128, 236);
    g.fill();
    g.strokeStyle = rgbCss(vein, 0.7);
    g.lineWidth = 4;
    for (const [tx, ty] of [[128, 30], [60, 110], [196, 110], [50, 190], [206, 190]]) {
      g.beginPath();
      g.moveTo(128, 230);
      g.lineTo(tx, ty);
      g.stroke();
    }
  });
  // flowers (top-down)
  const flower = (cx: number, cy: number, petals: number, pc: RGB, pc2: RGB, centre: RGB, pl: number, pw: number, round = false) => {
    cell(cx, cy, () => {
      g.translate(128, 128);
      for (let ring = 0; ring < 2; ring++) {
        for (let i = 0; i < petals; i++) {
          const a = (i / petals) * Math.PI * 2 + ring * (Math.PI / petals) + rng.range(-0.06, 0.06);
          g.save();
          g.rotate(a);
          const L = pl * (ring === 0 ? 1 : 0.78) * rng.range(0.92, 1.05);
          const gr = g.createLinearGradient(0, 0, L, 0);
          gr.addColorStop(0, rgbCss(mul3(pc2, 0.85)));
          gr.addColorStop(0.45, rgbCss(ring === 0 ? pc : mix3(pc, [255, 255, 255], 0.2)));
          gr.addColorStop(1, rgbCss(mix3(pc, [255, 255, 255], 0.35)));
          g.fillStyle = gr;
          g.beginPath();
          g.moveTo(8, 0);
          if (round) {
            g.bezierCurveTo(L * 0.2, -pw * 1.5, L * 1.02, -pw * 1.3, L, 0);
            g.bezierCurveTo(L * 1.02, pw * 1.3, L * 0.2, pw * 1.5, 8, 0);
          } else {
            g.bezierCurveTo(L * 0.3, -pw, L * 0.8, -pw, L, 0);
            g.bezierCurveTo(L * 0.8, pw, L * 0.3, pw, 8, 0);
          }
          g.fill();
          g.restore();
        }
      }
      const gr = g.createRadialGradient(-4, -4, 2, 0, 0, 26);
      gr.addColorStop(0, rgbCss(mix3(centre, [255, 255, 255], 0.35)));
      gr.addColorStop(1, rgbCss(mul3(centre, 0.8)));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(0, 0, 24, 0, Math.PI * 2);
      g.fill();
    });
  };
  flower(0, 1, 11, hex(0xfdfaf0), hex(0xe8e0c0), hex(0xf2b83a), 112, 17);
  flower(1, 1, 6, hex(0x8fa8ee), hex(0x5a6fc4), hex(0xf4e9a8), 104, 30, true);
  flower(2, 1, 5, hex(0xe8553c), hex(0xa82f24), hex(0x3a2a24), 110, 46, true);
  flower(3, 1, 5, hex(0xf6bfd0), hex(0xdc7f9c), hex(0xf7e08a), 106, 40, true);
  // lily pad
  cell(0, 2, () => {
    const gr = g.createRadialGradient(118, 118, 10, 128, 128, 122);
    gr.addColorStop(0, '#a9cf6c');
    gr.addColorStop(0.7, '#6fa24a');
    gr.addColorStop(1, '#4f8540');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(128, 128);
    g.arc(128, 128, 120, 0.22, Math.PI * 2 - 0.22);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(60,110,50,0.55)';
    g.lineWidth = 3;
    for (let i = 0; i < 13; i++) {
      const a = 0.4 + (i / 13) * (Math.PI * 2 - 0.8);
      g.beginPath();
      g.moveTo(128, 128);
      g.lineTo(128 + Math.cos(a) * 112, 128 + Math.sin(a) * 112);
      g.stroke();
    }
  });
  flower(1, 2, 9, hex(0xfff2f6), hex(0xf2a8c4), hex(0xf6d04a), 112, 26);
  // clover patch
  cell(2, 2, () => {
    for (let i = 0; i < 9; i++) {
      const x = rng.range(50, 206), y = rng.range(50, 206), r = rng.range(20, 30);
      const fill = mix3(dark, light, rng.next());
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + i;
        g.fillStyle = rgbCss(fill);
        g.beginPath();
        g.arc(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.62, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = rgbCss(mix3(fill, [255, 255, 255], 0.4), 0.7);
        g.lineWidth = 2.5;
        g.beginPath();
        g.arc(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.3, a - 1, a + 1);
        g.stroke();
      }
    }
  });
  // mushroom cap top (white – tinted by vertex colour, with pale spots baked lighter)
  cell(3, 2, () => {
    const gr = g.createRadialGradient(112, 112, 8, 128, 128, 124);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(0.8, '#e6e0d8');
    gr.addColorStop(1, '#b9b0a6');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(128, 128, 122, 0, Math.PI * 2);
    g.fill();
  });
  // petal
  cell(0, 3, () => {
    const gr = g.createLinearGradient(40, 128, 216, 128);
    gr.addColorStop(0, '#f6c3d2');
    gr.addColorStop(1, '#fff3f6');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(30, 128);
    g.bezierCurveTo(70, 30, 200, 40, 226, 128);
    g.bezierCurveTo(200, 216, 70, 226, 30, 128);
    g.fill();
  });
  // fallen leaves
  cell(1, 3, () => leafShape(g, 22, 128, 212, 62, 0, hex(0xd9a44a), hex(0x8a5a2a), 0.3));
  cell(2, 3, () => leafShape(g, 22, 128, 212, 58, 0, hex(0xb9d07a), hex(0x6a8a45)));
  // butterfly wing pair half (white – tinted), body on the left edge
  cell(3, 3, () => {
    const gr = g.createRadialGradient(40, 128, 10, 110, 110, 190);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(0.75, '#f0f0f0');
    gr.addColorStop(1, '#55504a');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(8, 128);
    g.bezierCurveTo(40, 10, 210, -10, 240, 70);
    g.bezierCurveTo(250, 120, 160, 140, 110, 136);
    g.bezierCurveTo(180, 160, 190, 230, 130, 244);
    g.bezierCurveTo(70, 250, 20, 190, 8, 128);
    g.fill();
    g.fillStyle = 'rgba(70,60,56,0.5)';
    for (const [x, y, r] of [[190, 62, 14], [150, 196, 11], [120, 70, 8]]) {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  });
  return canvasCutout(c);
}

export const PLANT = {
  fern: [0, 0], tuft: [1, 0], reed: [2, 0], ivy: [3, 0],
  daisy: [0, 1], bluebell: [1, 1], poppy: [2, 1], blossom: [3, 1],
  lilypad: [0, 2], lily: [1, 2], clover: [2, 2], cap: [3, 2],
  petal: [0, 3], leafAutumn: [1, 3], leafGreen: [2, 3], wing: [3, 3],
} as const;

/** UV rect [u0,v0,u1,v1] for a plant atlas cell (DataTexture rows are top-down in canvas order → flipY=false). */
export function plantUV(name: keyof typeof PLANT): [number, number, number, number] {
  const [cx, cy] = PLANT[name];
  const e = 0.004;
  return [cx / 4 + e, (cy + 1) / 4 - e, (cx + 1) / 4 - e, cy / 4 + e];
}
/** UV rect for leaf atlas cells: 0 broadleaf A, 1 broadleaf B, 2 conifer spray, 3 strand. */
export function leafUV(i: number): [number, number, number, number] {
  const cx = i % 2, cy = (i / 2) | 0;
  const e = 0.004;
  return [cx / 2 + e, (cy + 1) / 2 - e, (cx + 1) / 2 - e, cy / 2 + e];
}

/** Soft round particle sprite + streak. */
function texParticle(): THREE.Texture {
  const S = 128;
  const [c, g] = canvas(S);
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Puffy smoke / mist sprite. */
function texSmoke(): THREE.Texture {
  const S = 128;
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = x / S - 0.5, v = y / S - 0.5;
      const d = Math.sqrt(u * u + v * v) * 2;
      const n = fbm2(x / 22, y / 22, 4, 12);
      const a = clamp((1 - d) * 1.6 - (1 - n) * 0.9);
      const i = (y * S + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = a * a * 255;
    }
  const t = finish(data, S, { repeat: false });
  return t;
}

/** Original rune glyphs, 4 across (white on transparent). Index: 0 forest, 1 water, 2 stone, 3 heart-spring. */
function texRunes(): THREE.Texture {
  const C = 128, S = C * 4;
  const [c, g] = canvas(S);
  g.clearRect(0, 0, S, S);
  g.strokeStyle = '#fff';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const glyph = (i: number, fn: () => void) => {
    for (let row = 0; row < 4; row++) {
      g.save();
      g.translate(i * C + C / 2, row * C + C / 2);
      g.lineWidth = 9;
      fn();
      g.restore();
    }
  };
  // forest: a sprouting branch inside a diamond
  glyph(0, () => {
    g.beginPath(); g.moveTo(0, 44); g.lineTo(0, -40); g.stroke();
    g.beginPath(); g.moveTo(0, 6); g.lineTo(-26, -18); g.moveTo(0, -10); g.lineTo(24, -32); g.moveTo(0, 24); g.lineTo(26, 2); g.stroke();
    g.beginPath(); g.arc(0, 0, 52, Math.PI * 0.65, Math.PI * 2.35); g.stroke();
  });
  // water: three flowing waves and a drop
  glyph(1, () => {
    for (let k = 0; k < 2; k++) {
      g.beginPath();
      g.moveTo(-44, 10 + k * 24);
      g.bezierCurveTo(-22, -12 + k * 24, -8, 32 + k * 24, 12, 10 + k * 24);
      g.bezierCurveTo(24, -2 + k * 24, 34, 4 + k * 24, 44, 10 + k * 24);
      g.stroke();
    }
    g.beginPath(); g.moveTo(0, -48); g.bezierCurveTo(-22, -22, -14, -6, 0, -6); g.bezierCurveTo(14, -6, 22, -22, 0, -48); g.stroke();
  });
  // stone: stacked angular spiral
  glyph(2, () => {
    g.beginPath();
    g.moveTo(-40, 40); g.lineTo(40, 40); g.lineTo(40, -40); g.lineTo(-40, -40); g.lineTo(-40, 14); g.lineTo(14, 14); g.lineTo(14, -14); g.lineTo(-14, -14);
    g.stroke();
  });
  // heartspring: circle with rising rays
  glyph(3, () => {
    g.beginPath(); g.arc(0, 12, 26, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(0, -24); g.lineTo(0, -50); g.moveTo(-30, -12); g.lineTo(-44, -34); g.moveTo(30, -12); g.lineTo(44, -34); g.stroke();
    g.beginPath(); g.moveTo(-46, 46); g.lineTo(46, 46); g.stroke();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface TexLib {
  grass: THREE.Texture; dirt: THREE.Texture; rock: THREE.Texture; sand: THREE.Texture;
  cobble: THREE.Texture; plaster: THREE.Texture; wood: THREE.Texture; bark: THREE.Texture;
  cloth: THREE.Texture; metal: THREE.Texture; ruin: THREE.Texture; thatch: THREE.Texture;
  noise: THREE.Texture; waterN: THREE.Texture; caustics: THREE.Texture;
  leaves: THREE.Texture; plants: THREE.Texture; particle: THREE.Texture; smoke: THREE.Texture; runes: THREE.Texture;
}

let lib: TexLib | null = null;
export function textures(): TexLib {
  if (lib) return lib;
  lib = {
    grass: texGrass(), dirt: texDirt(), rock: texRock(), sand: texSand(),
    cobble: texCobble(), plaster: texPlaster(), wood: texWood(), bark: texBark(),
    cloth: texCloth(), metal: texMetal(), ruin: texRuin(), thatch: texThatch(),
    noise: texNoise(), waterN: texWaterNormal(), caustics: texCaustics(),
    leaves: texLeafAtlas(), plants: texPlantAtlas(), particle: texParticle(), smoke: texSmoke(), runes: texRunes(),
  };
  return lib;
}
