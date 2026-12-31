// Character construction: skeleton, sculpted + skinned body parts, face/hair/cloth textures.
// Everything is authored in bind pose (character space, metres, facing +Z, character's left = +X).
import * as THREE from 'three';
import { blob, lathe, tube, softBox, shade, wobble, xform, prep, ColorFn } from '../core/geo';
import { Rng, clamp, lerp, smoothstep, fbm2, vnoise2, worley2, WorleyResult } from '../core/noise';
import { surfMat } from '../art/materials';
import { textures } from '../art/textures';
import { PAL } from '../art/style';

// ---------------------------------------------------------------- skeleton

export const B = {
  root: 0, hips: 1, spine: 2, chest: 3, neck: 4, head: 5,
  armL: 6, foreL: 7, handL: 8, armR: 9, foreR: 10, handR: 11,
  thighL: 12, shinL: 13, footL: 14, thighR: 15, shinR: 16, footR: 17,
  sword: 18, hipSword: 19, buckler: 20, satchel: 21, hair: 22, hood: 23, prop: 24,
} as const;
export const NB = 25;
const PARENT = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 3, 9, 10, 1, 12, 13, 1, 15, 16, 11, 1, 3, 1, 5, 3, 11];

export type VillagerKind = 'elder' | 'baker' | 'smith' | 'child' | 'fisher' | 'herbalist' | 'merchant' | 'keeper' | 'kitemaker';
export type HairStyle = 'tousled' | 'short' | 'bun' | 'bald' | 'braid' | 'bob';
export type Hat = 'none' | 'toque' | 'straw' | 'bandana' | 'kerchief';
export type Prop = 'none' | 'cane' | 'basket' | 'hammer' | 'rod' | 'pin';

export interface Look {
  hero: boolean;
  kind: VillagerKind | 'hero';
  scale: number;
  girth: number; // torso width multiplier
  belly: number; // extra roundness at the waist
  headR: number;
  skin: number;
  hair: number;
  hairStyle: HairStyle;
  hat: Hat;
  beard: number | null;
  mustache: boolean;
  tunic: number;
  quilted: boolean;
  hemY: number; // skirt / robe hem height
  sleeves: number;
  legs: number;
  boots: number;
  apron: number | null;
  scarf: number | null;
  prop: Prop;
  eye: string; // iris css colour
  seed: number;
}

export interface Dims {
  hipY: number; thighLen: number; shinLen: number; ankleH: number; toeLen: number; heelLen: number;
  chestY: number; headC: THREE.Vector3; headR: number; shoulderX: number;
}

export interface CapeDef {
  mesh: THREE.Mesh;
  cols: number;
  rows: number;
  rest: Float32Array; // chest-local
  hang: Float32Array; // 0 at shoulders → 1 at hem
  theta: Float32Array;
}

export interface Body {
  group: THREE.Group;
  bones: THREE.Bone[];
  bind: THREE.Vector3[]; // bind positions (bone-local)
  meshes: THREE.SkinnedMesh[];
  flashMats: THREE.MeshStandardMaterial[];
  faceMat: THREE.MeshStandardMaterial | null;
  dims: Dims;
  cape: CapeDef | null;
  clothDyn: THREE.MeshStandardMaterial;
  scarfAnchor: THREE.Object3D | null;
  scarfColor: THREE.Color;
  swordTip: THREE.Object3D;
  swordBase: THREE.Object3D;
  handR: THREE.Object3D;
  tris: number;
}

// ---------------------------------------------------------------- small textures

function dataTex(size: number, fn: (u: number, v: number, x: number, y: number) => [number, number, number, number]): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const c = fn(x / size, y / size, x, y);
      const i = (y * size + x) * 4;
      data[i] = clamp(c[0], 0, 255); data[i + 1] = clamp(c[1], 0, 255); data[i + 2] = clamp(c[2], 0, 255); data[i + 3] = clamp(c[3] * 255, 0, 255);
    }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

let _tex: { quilt: THREE.Texture; leather: THREE.Texture; hair: THREE.Texture } | null = null;
function charTextures() {
  if (_tex) return _tex;
  const w: WorleyResult = {} as WorleyResult;
  const quilt = dataTex(256, (u, v, x, y) => {
    const N = 2;
    const a = (u + v) * N, b = (u - v) * N;
    const fa = a - Math.floor(a), fb = b - Math.floor(b);
    const d = Math.min(fa, 1 - fa, fb, 1 - fb);
    const puff = smoothstep(0.0, 0.34, d);
    const seam = smoothstep(0.05, 0.015, d);
    const stitch = d < 0.022 && ((x + y) >> 2) % 3 !== 0 ? 1 : 0;
    const weave = Math.sin(x * 1.57) * Math.sin(y * 1.57) * 3;
    const n = fbm2(u * 6, v * 6, 3, 4, 6);
    const l = 206 + puff * 30 - seam * 26 + (n - 0.5) * 18 + weave;
    return stitch ? [232, 224, 200, 0.42] : [l, l, l * 0.99, 0.3 + puff * 0.7];
  });
  const leather = dataTex(256, (u, v) => {
    worley2(u * 34, v * 34, 5, 34, 1, w);
    const peb = smoothstep(0.0, 0.5, w.f2 - w.f1);
    const n = fbm2(u * 5, v * 5, 4, 8, 5);
    const crease = smoothstep(0.08, 0.0, Math.abs(fbm2(u * 7 + 3, v * 7, 3, 12, 7) - 0.5));
    const l = 205 + peb * 34 + (n - 0.5) * 50 - crease * 50;
    return [l, l * 0.985, l * 0.96, peb * 0.5 + n * 0.3 - crease * 0.3 + 0.2];
  });
  const hair = dataTex(256, (u, v) => {
    const s = fbm2(u * 28, v * 2, 3, 3, 28, 2, 0.5, 2);
    const f = vnoise2(u * 90, v * 5, 7, 90, 5);
    const l = 178 + (s - 0.5) * 120 + (f - 0.5) * 50;
    return [l, l, l, s * 0.7 + f * 0.3];
  });
  _tex = { quilt, leather, hair };
  return _tex;
}

interface FaceStyle { eye: string; brow: string; mustache: string | null; aged: boolean; freckles: boolean; lip: string }

function drawFace(g: CanvasRenderingContext2D, ox: number, oy: number, S: number, expr: number, st: FaceStyle) {
  const X = (u: number) => ox + u * S, Y = (v: number) => oy + v * S;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  // blush
  for (const s of [-1, 1]) {
    const cx = X(0.5 + s * 0.3), cy = Y(0.7), r = S * 0.11;
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    gr.addColorStop(0, `rgba(232,112,92,${expr === 2 ? 0.55 : 0.4})`);
    gr.addColorStop(1, 'rgba(232,112,92,0)');
    g.fillStyle = gr;
    g.fillRect(cx - r, cy - r, r * 2, r * 2);
    if (st.freckles) {
      g.fillStyle = 'rgba(150,84,52,0.5)';
      for (const [dx, dy] of [[-0.03, -0.012], [0.0, 0.012], [0.032, -0.008]]) {
        g.beginPath(); g.arc(cx + dx * S, cy + dy * S - S * 0.02, S * 0.007, 0, Math.PI * 2); g.fill();
      }
    }
  }
  const ink = '#2a1a16';
  for (const s of [-1, 1]) {
    const ex = X(0.5 + s * 0.205), ey = Y(0.545), rx = S * 0.088, ry = S * (st.aged ? 0.07 : 0.128);
    if (expr === 0 && !st.aged) {
      g.fillStyle = '#fffaf2';
      g.beginPath(); g.ellipse(ex, ey, rx * 1.12, ry * 1.04, 0, 0, Math.PI * 2); g.fill();
      const gr = g.createLinearGradient(0, ey - ry, 0, ey + ry);
      gr.addColorStop(0, '#231612'); gr.addColorStop(0.45, '#3a2418'); gr.addColorStop(1, st.eye);
      g.fillStyle = gr;
      g.beginPath(); g.ellipse(ex, ey + ry * 0.04, rx * 0.88, ry * 0.94, 0, 0, Math.PI * 2); g.fill();
      // lower iris glow
      g.fillStyle = 'rgba(255,240,200,0.28)';
      g.beginPath(); g.ellipse(ex, ey + ry * 0.55, rx * 0.5, ry * 0.26, 0, 0, Math.PI * 2); g.fill();
      // lid
      g.strokeStyle = ink; g.lineWidth = S * 0.024;
      g.beginPath(); g.ellipse(ex, ey, rx * 1.14, ry * 1.06, 0, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
      g.lineWidth = S * 0.016;
      g.beginPath(); g.moveTo(ex + s * rx * 1.08, ey - ry * 0.34); g.lineTo(ex + s * rx * 1.42, ey - ry * 0.62); g.stroke();
      // highlights
      g.fillStyle = '#ffffff';
      g.beginPath(); g.arc(ex - rx * 0.3, ey - ry * 0.42, S * 0.03, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(ex + rx * 0.34, ey + ry * 0.3, S * 0.014, 0, Math.PI * 2); g.fill();
    } else if (expr === 3) {
      g.strokeStyle = ink; g.lineWidth = S * 0.024;
      g.beginPath(); g.moveTo(ex - s * rx, ey - ry * 0.5); g.lineTo(ex + s * rx * 0.7, ey); g.lineTo(ex - s * rx, ey + ry * 0.5); g.stroke();
    } else {
      // closed: blink (curve down) / happy or aged (curve up)
      const up = expr === 2 || (st.aged && expr !== 1);
      g.strokeStyle = ink; g.lineWidth = S * 0.024;
      g.beginPath();
      g.moveTo(ex - rx * 1.1, ey + (up ? ry * 0.25 : ry * 0.1));
      g.quadraticCurveTo(ex, ey + (up ? -ry * 0.55 : ry * 0.62), ex + rx * 1.1, ey + (up ? ry * 0.25 : ry * 0.1));
      g.stroke();
    }
    // brow
    g.strokeStyle = st.brow; g.lineWidth = S * (st.aged ? 0.036 : 0.026);
    const by = 0.545 - (st.aged ? 0.11 : 0.185) - (expr === 2 ? 0.02 : 0);
    const tilt = expr === 3 ? 0.05 : -0.012;
    g.beginPath();
    g.moveTo(X(0.5 + s * 0.12), Y(by + tilt));
    g.quadraticCurveTo(X(0.5 + s * 0.2), Y(by - 0.03), X(0.5 + s * 0.29), Y(by - tilt * 0.5 + 0.006));
    g.stroke();
    if (st.aged) {
      g.strokeStyle = 'rgba(120,70,50,0.35)'; g.lineWidth = S * 0.008;
      g.beginPath(); g.moveTo(ex + s * rx * 1.3, ey); g.lineTo(ex + s * rx * 1.8, ey - S * 0.014); g.moveTo(ex + s * rx * 1.3, ey + S * 0.016); g.lineTo(ex + s * rx * 1.8, ey + S * 0.026); g.stroke();
    }
  }
  // nose hint
  g.strokeStyle = 'rgba(150,84,60,0.5)'; g.lineWidth = S * 0.013;
  g.beginPath(); g.moveTo(X(0.488), Y(0.685)); g.quadraticCurveTo(X(0.5), Y(0.7), X(0.514), Y(0.685)); g.stroke();
  // mouth
  const my = 0.775;
  if (expr === 2) {
    g.fillStyle = '#7a2c28';
    g.beginPath(); g.moveTo(X(0.445), Y(my - 0.012)); g.quadraticCurveTo(X(0.5), Y(my + 0.085), X(0.555), Y(my - 0.012)); g.closePath(); g.fill();
    g.fillStyle = '#e88a7a';
    g.beginPath(); g.ellipse(X(0.5), Y(my + 0.03), S * 0.022, S * 0.012, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = ink; g.lineWidth = S * 0.012;
    g.beginPath(); g.moveTo(X(0.445), Y(my - 0.012)); g.lineTo(X(0.555), Y(my - 0.012)); g.stroke();
  } else if (expr === 3) {
    g.fillStyle = '#7a2c28';
    g.beginPath(); g.ellipse(X(0.5), Y(my + 0.012), S * 0.024, S * 0.02, 0, 0, Math.PI * 2); g.fill();
  } else {
    g.strokeStyle = st.lip; g.lineWidth = S * 0.014;
    g.beginPath(); g.moveTo(X(0.462), Y(my)); g.quadraticCurveTo(X(0.5), Y(my + 0.028), X(0.538), Y(my)); g.stroke();
  }
  if (st.mustache) {
    g.fillStyle = st.mustache;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(X(0.5), Y(0.69));
      g.bezierCurveTo(X(0.5 + s * 0.06), Y(0.675), X(0.5 + s * 0.13), Y(0.7), X(0.5 + s * 0.17), Y(0.745));
      g.bezierCurveTo(X(0.5 + s * 0.11), Y(0.75), X(0.5 + s * 0.05), Y(0.745), X(0.5), Y(0.725));
      g.fill();
    }
  }
}

const faceCache = new Map<string, THREE.CanvasTexture>();
function faceTexture(st: FaceStyle): THREE.CanvasTexture {
  const key = JSON.stringify(st);
  const hit = faceCache.get(key);
  if (hit) return hit;
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S * 2;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, S * 2, S * 2);
  for (let f = 0; f < 4; f++) drawFace(g, (f % 2) * S, Math.floor(f / 2) * S, S, f, st);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  faceCache.set(key, t);
  return t;
}

// ---------------------------------------------------------------- skinned sculpting

type W = number | number[] | ((p: THREE.Vector3) => number[]);

export class Sculpt {
  private parts = new Map<THREE.Material, Array<{ g: THREE.BufferGeometry; w: W }>>();
  add(mat: THREE.Material, g: THREE.BufferGeometry, w: W, color?: THREE.ColorRepresentation | ColorFn): THREE.BufferGeometry {
    prep(g, color);
    let l = this.parts.get(mat);
    if (!l) this.parts.set(mat, (l = []));
    l.push({ g, w });
    return g;
  }
  build(skeleton: THREE.Skeleton): THREE.SkinnedMesh[] {
    const out: THREE.SkinnedMesh[] = [];
    const v = new THREE.Vector3();
    for (const [mat, list] of this.parts) {
      let vc = 0, ic = 0;
      for (const { g } of list) { vc += g.attributes.position.count; ic += g.index ? g.index.count : g.attributes.position.count; }
      const P = new Float32Array(vc * 3), N = new Float32Array(vc * 3), U = new Float32Array(vc * 2), C = new Float32Array(vc * 3);
      const SI = new Uint16Array(vc * 4), SW = new Float32Array(vc * 4);
      const I = vc > 65535 ? new Uint32Array(ic) : new Uint16Array(ic);
      let vo = 0, io = 0;
      for (const { g, w } of list) {
        const n = g.attributes.position.count;
        P.set((g.attributes.position.array as Float32Array).subarray(0, n * 3), vo * 3);
        N.set((g.attributes.normal.array as Float32Array).subarray(0, n * 3), vo * 3);
        U.set((g.attributes.uv.array as Float32Array).subarray(0, n * 2), vo * 2);
        C.set((g.attributes.color.array as Float32Array).subarray(0, n * 3), vo * 3);
        for (let i = 0; i < n; i++) {
          const k = (vo + i) * 4;
          if (typeof w === 'number') { SI[k] = w; SW[k] = 1; }
          else {
            const r = Array.isArray(w) ? w : w(v.fromBufferAttribute(g.attributes.position, i));
            let sum = 0;
            for (let q = 0; q < Math.min(4, r.length / 2); q++) { SI[k + q] = r[q * 2]; SW[k + q] = Math.max(0, r[q * 2 + 1]); sum += SW[k + q]; }
            if (sum <= 1e-5) { SW[k] = 1; sum = 1; }
            for (let q = 0; q < 4; q++) SW[k + q] /= sum;
          }
        }
        if (g.index) { const ia = g.index.array; for (let i = 0; i < ia.length; i++) I[io + i] = ia[i] + vo; io += ia.length; }
        else { for (let i = 0; i < n; i++) I[io + i] = vo + i; io += n; }
        vo += n;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
      geo.setAttribute('color', new THREE.BufferAttribute(C, 3));
      geo.setAttribute('aux', new THREE.BufferAttribute(new Float32Array(vc * 2), 2));
      geo.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4));
      geo.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
      geo.setIndex(new THREE.BufferAttribute(I, 1));
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.6, 0), 1.7);
      geo.boundingBox = new THREE.Box3(new THREE.Vector3(-1.2, -0.6, -1.2), new THREE.Vector3(1.2, 1.9, 1.2));
      const mesh = new THREE.SkinnedMesh(geo, mat);
      mesh.bind(skeleton, new THREE.Matrix4());
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      out.push(mesh);
    }
    return out;
  }
}

const C3 = (hex: number, k = 1) => new THREE.Color(hex).multiplyScalar(k);
const _c1 = new THREE.Color(), _c2 = new THREE.Color();
/** vertical gradient colour function with optional per-vertex noise */
function gy(c0: THREE.Color, c1: THREE.Color, y0: number, y1: number, noise = 0, seed = 1): ColorFn {
  return (p, _n, out) => {
    out.copy(c0).lerp(c1, smoothstep(y0, y1, p.y));
    if (noise > 0) out.multiplyScalar(1 + (vnoise2(p.x * 40 + p.z * 23, p.y * 40, seed) - 0.5) * noise);
  };
}
const blendY = (lo: number, hi: number, y0: number, y1: number) => (p: THREE.Vector3) => {
  const t = smoothstep(y0, y1, p.y);
  return [lo, 1 - t, hi, t];
};
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Tapered, flattened hair lock following the scalp. */
function strand(pts: THREE.Vector3[], centre: THREE.Vector3, width: number, rootC: THREE.Color, tipC: THREE.Color, flat = 0.42): THREE.BufferGeometry {
  const R = 6, n = pts.length;
  const P: number[] = [], U: number[] = [], Cc: number[] = [], I: number[] = [];
  const T = new THREE.Vector3(), O = new THREE.Vector3(), S = new THREE.Vector3(), O2 = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    if (i === 0) T.subVectors(pts[1], pts[0]); else if (i === n - 1) T.subVectors(pts[i], pts[i - 1]); else T.subVectors(pts[i + 1], pts[i - 1]);
    T.normalize();
    O.subVectors(pts[i], centre).normalize();
    S.crossVectors(T, O).normalize();
    O2.crossVectors(S, T).normalize();
    const w = width * (0.4 + 0.6 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.1)), 0.8)) * (1 - Math.pow(t, 3.5)) + 0.0012;
    const th = w * flat;
    for (let j = 0; j <= R; j++) {
      const a = (j / R) * Math.PI * 2;
      const cs = Math.cos(a), sn = Math.sin(a);
      const up = sn > 0 ? sn * th : sn * th * 0.4;
      P.push(pts[i].x + S.x * cs * w + O2.x * up, pts[i].y + S.y * cs * w + O2.y * up, pts[i].z + S.z * cs * w + O2.z * up);
      U.push(j / R * 0.35 + (i * 0.013), t * 0.6);
      _c1.copy(rootC).lerp(tipC, Math.pow(t, 1.3)).multiplyScalar(sn < -0.2 ? 0.62 : 0.9 + 0.18 * sn);
      Cc.push(_c1.r, _c1.g, _c1.b);
    }
  }
  for (let i = 0; i < n - 1; i++)
    for (let j = 0; j < R; j++) {
      const a = i * (R + 1) + j, b = a + R + 1;
      I.push(a, a + 1, b, a + 1, b + 1, b);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  // weld seam normals
  const nor = g.attributes.normal;
  const nn = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const a = i * (R + 1), b = a + R;
    nn.set(nor.getX(a) + nor.getX(b), nor.getY(a) + nor.getY(b), nor.getZ(a) + nor.getZ(b)).normalize();
    nor.setXYZ(a, nn.x, nn.y, nn.z); nor.setXYZ(b, nn.x, nn.y, nn.z);
  }
  return g;
}

// ---------------------------------------------------------------- body

export function buildBody(look: Look): Body {
  const T = textures();
  const CT = charTextures();
  const rng = new Rng(look.seed);
  const gi = look.girth;
  const hr = look.headR;

  // --- materials (own instances so hit flashes do not leak into the world)
  const mCloth = surfMat({ tex: T.cloth, scale: 9, rough: 0.97, roughVar: 0.1, bump: 1.1 });
  const mQuilt = surfMat({ tex: look.quilted ? CT.quilt : T.cloth, scale: look.quilted ? 10 : 9, rough: 0.92, roughVar: 0.2, bump: look.quilted ? 1.5 : 1.1 });
  const mLeather = surfMat({ tex: CT.leather, scale: 7, rough: 0.6, roughVar: 0.35, bump: 1.4, envIntensity: 0.5 });
  const mSkin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0, envMapIntensity: 0.35 });
  const mHair = surfMat({ tex: CT.hair, uv: true, scale: 1, rough: 0.6, roughVar: 0.4, bump: 2.2, envIntensity: 0.6 });
  const mMetal = surfMat({ tex: T.metal, scale: 9, rough: 0.36, roughVar: 0.4, bump: 0.8, metal: 0.9, envIntensity: 1.3 });
  const mWood = surfMat({ tex: T.wood, scale: 3.2, rough: 0.8, roughVar: 0.3, bump: 1.6 });
  const mClothDyn = surfMat({ tex: T.cloth, uv: true, scale: 9, rough: 0.97, roughVar: 0.1, bump: 1.1, side: THREE.DoubleSide });
  const KC = 1.5; // cloth texture is ~0.66 albedo – compensate so palette colours come out true
  const KL = 1.2;

  // --- skeleton (bind pose absolute positions)
  const sx = 0.128 * (0.6 + 0.4 * gi);
  const hx = sx + 0.046;
  const abs: THREE.Vector3[] = [];
  abs[B.root] = V(0, 0, 0);
  abs[B.hips] = V(0, 0.445, 0);
  abs[B.spine] = V(0, 0.515, 0);
  abs[B.chest] = V(0, 0.6, 0);
  abs[B.neck] = V(0, 0.735, 0);
  abs[B.head] = V(0, 0.775, 0);
  abs[B.armL] = V(sx, 0.7, 0);
  abs[B.foreL] = V(sx + 0.03, 0.565, 0);
  abs[B.handL] = V(sx + 0.044, 0.44, 0);
  abs[B.armR] = V(-sx, 0.7, 0);
  abs[B.foreR] = V(-sx - 0.03, 0.565, 0);
  abs[B.handR] = V(-sx - 0.044, 0.44, 0);
  abs[B.thighL] = V(0.07, 0.44, 0);
  abs[B.shinL] = V(0.073, 0.255, 0);
  abs[B.footL] = V(0.075, 0.09, 0);
  abs[B.thighR] = V(-0.07, 0.44, 0);
  abs[B.shinR] = V(-0.073, 0.255, 0);
  abs[B.footR] = V(-0.075, 0.09, 0);
  abs[B.sword] = V(-hx, 0.388, 0.012);
  abs[B.hipSword] = V(0.135 * gi, 0.47, -0.02);
  abs[B.buckler] = V(0, 0.52, -0.172);
  abs[B.satchel] = V(-0.125 * gi, 0.5, -0.02);
  const headC = V(0, 0.775 + hr * 0.8, 0.004);
  abs[B.hair] = headC.clone();
  abs[B.hood] = V(0, 0.735, -0.07);
  abs[B.prop] = V(-hx, 0.388, 0.012);
  const bones: THREE.Bone[] = [];
  const bind: THREE.Vector3[] = [];
  for (let i = 0; i < NB; i++) {
    const b = new THREE.Bone();
    const p = PARENT[i];
    bind[i] = p >= 0 ? abs[i].clone().sub(abs[p]) : abs[i].clone();
    b.position.copy(bind[i]);
    if (p >= 0) bones[p].add(b);
    bones.push(b);
  }
  bones[0].updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);

  const S = new Sculpt();
  const skinC = C3(look.skin);
  const skinShade = C3(look.skin).multiply(new THREE.Color(0.86, 0.7, 0.66));

  // ------------------------------------------------ legs + boots
  const legC = C3(look.legs, KC);
  const bootC = C3(look.boots, KL), bootD = C3(look.boots, KL * 0.62), soleC = C3(0x34261e, KL);
  for (const s of [1, -1]) {
    const th = s > 0 ? B.thighL : B.thighR, sh = s > 0 ? B.shinL : B.shinR, ft = s > 0 ? B.footL : B.footR;
    const leg = tube(
      [V(s * 0.066, 0.5, 0), V(s * 0.07, 0.44, 0), V(s * 0.072, 0.34, 0.004), V(s * 0.073, 0.255, 0.006), V(s * 0.074, 0.17, 0)],
      [0.058, 0.066, 0.06, 0.05, 0.045], { radial: 10, capStart: true, capEnd: true },
    );
    S.add(mCloth, leg, (p) => {
      const k = smoothstep(0.285, 0.225, p.y);
      const hipW = smoothstep(0.43, 0.5, p.y) * 0.8;
      return [th, (1 - k) * (1 - hipW), sh, k, B.hips, hipW];
    }, gy(legC.clone().multiplyScalar(0.8), legC, 0.2, 0.42, 0.08));
    // boot shaft, cuff, foot
    const shaft = tube([V(s * 0.0735, 0.225, 0.004), V(s * 0.074, 0.16, 0.002), V(s * 0.075, 0.095, 0), V(s * 0.075, 0.045, 0.004)], [0.057, 0.054, 0.05, 0.052], { radial: 10, capStart: true, capEnd: true });
    wobble(shaft, 0.004, 22, 3 + s);
    S.add(mLeather, shaft, (p) => { const k = smoothstep(0.12, 0.06, p.y); return [sh, 1 - k, ft, k]; }, gy(bootD, bootC, 0.03, 0.2, 0.1, 4));
    const cuff = lathe([[0.05, 0.196], [0.066, 0.192], [0.071, 0.208], [0.069, 0.228], [0.058, 0.236], [0.05, 0.228]], 12, 0.003, 5);
    xform(cuff, s * 0.0735, 0, 0.004, 0.06, 0, s * 0.05);
    S.add(mLeather, cuff, sh, C3(look.boots, KL * 1.18));
    const foot = blob(1, 2);
    const fp = foot.attributes.position;
    for (let i = 0; i < fp.count; i++) {
      let x = fp.getX(i) * 0.056, y = fp.getY(i), z = fp.getZ(i);
      const toe = smoothstep(-0.2, 1, z);
      x *= 1 + 0.12 * toe - 0.1 * smoothstep(0, -1, z);
      y = y > 0 ? y * (0.05 - 0.016 * toe) : y * 0.036;
      z = z * 0.098 + 0.022;
      y = Math.max(y, -0.03) + 0.036 + toe * toe * 0.006;
      fp.setXYZ(i, x + s * 0.075, y, z);
    }
    foot.computeVertexNormals();
    S.add(mLeather, foot, ft, (p, n, out) => { out.copy(p.y < 0.016 ? soleC : bootD).lerp(p.y < 0.016 ? soleC : bootC, smoothstep(0.02, 0.07, p.y)); if (p.z > 0.09) out.multiplyScalar(0.86); });
    // lace wrap
    for (let k = 0; k < 2; k++) {
      const lace = lathe([[0.054, 0], [0.058, 0.004], [0.054, 0.009]], 10);
      xform(lace, s * 0.0745, 0.105 + k * 0.045, 0.002, 0, 0, 0.12 * (k ? -1 : 1));
      S.add(mLeather, lace, sh, C3(0x4a3020, KL));
    }
  }

  // ------------------------------------------------ torso / tunic
  const tunC = C3(look.tunic, look.quilted ? 1.22 : KC), tunD = C3(look.tunic, (look.quilted ? 1.22 : KC) * 0.68), trimC = C3(0xe9dcb8, KC);
  const hem = look.hemY;
  const by = look.belly;
  const prof: Array<[number, number]> = [];
  const hemR = 0.15 * gi + (0.36 - hem) * 0.09;
  prof.push([hemR * 0.9, hem + 0.004], [hemR, hem], [hemR + 0.004, hem + 0.012]);
  if (hem < 0.3) prof.push([lerp(hemR, 0.15 * gi, 0.5), lerp(hem, 0.4, 0.5)]);
  prof.push([0.149 * gi, 0.405], [(0.119 + by * 0.05) * gi, 0.5], [(0.127 + by * 0.04) * gi, 0.56], [0.139 * gi, 0.63], [0.134 * gi, 0.685], [0.1 * gi, 0.722], [0.058, 0.742], [0.04, 0.75]);
  const torso = lathe(prof, 24);
  xform(torso, 0, 0, 0, 0, 0, 0, 1, 1, 0.8 + by * 0.18);
  {
    const tp = torso.attributes.position;
    for (let i = 0; i < tp.count; i++) {
      const y = tp.getY(i);
      // scalloped hem + back arch
      if (y < hem + 0.02) tp.setY(i, y + Math.sin(Math.atan2(tp.getX(i), tp.getZ(i)) * 9) * 0.006);
      if (by > 0 && tp.getZ(i) > 0) tp.setZ(i, tp.getZ(i) * (1 + by * 0.35 * Math.exp(-((y - 0.52) ** 2) / 0.008)));
    }
    torso.computeVertexNormals();
  }
  S.add(mQuilt, torso, (p) => {
    const hemF = smoothstep(0.47, Math.max(hem, 0.2), p.y);
    const wl = 0.6 * hemF * smoothstep(-0.05, 0.07, p.x), wr = 0.6 * hemF * smoothstep(0.05, -0.07, p.x);
    const sp = smoothstep(0.46, 0.53, p.y) * (1 - smoothstep(0.55, 0.62, p.y));
    const ch = smoothstep(0.55, 0.62, p.y);
    return [B.hips, Math.max(0, 1 - sp - ch - wl - wr), sp > ch ? B.spine : B.chest, Math.max(sp, ch), B.thighL, wl, B.thighR, wr];
  }, (p, n, out) => {
    out.copy(tunD).lerp(tunC, smoothstep(hem, 0.66, p.y) * 0.75 + 0.25);
    if (p.y < hem + 0.028) out.copy(trimC);
    out.multiplyScalar(0.9 + 0.1 * clamp(n.y + 0.6) + (p.y > 0.7 ? -0.15 : 0));
  });
  // belt
  const beltC = C3(0x5b3a26, KL);
  const beltR = (0.123 + by * 0.055) * gi;
  const belt = lathe([[beltR - 0.006, 0.486], [beltR + 0.006, 0.489], [beltR + 0.008, 0.512], [beltR + 0.004, 0.522], [beltR - 0.006, 0.52]], 24, 0.0015, 2);
  xform(belt, 0, 0, 0, 0, 0, 0, 1, 1, 0.8 + by * 0.3);
  S.add(mLeather, belt, [B.hips, 0.5, B.spine, 0.5], beltC);
  const bz = beltR * (0.8 + by * 0.3) + 0.007;
  const buckle = new THREE.TorusGeometry(0.019, 0.006, 6, 4);
  xform(buckle, 0, 0.504, bz, 0, 0, Math.PI / 4, 1, 1.15, 1);
  S.add(mMetal, buckle, B.spine, C3(0xe6b860, 1.25));
  const tongue = softBox(0.026, 0.006, 0.006, 0.002, 1);
  xform(tongue, 0.006, 0.504, bz + 0.004);
  S.add(mMetal, tongue, B.spine, C3(0xe6b860, 1.1));

  // apron
  if (look.apron !== null) {
    const ap = lathe([[hemR + 0.012, Math.max(hem + 0.03, 0.2)], [0.156 * gi, 0.41], [(0.126 + by * 0.05) * gi + 0.008, 0.5], [(0.134 + by * 0.04) * gi + 0.006, 0.57], [0.142 * gi, 0.66]], 20);
    xform(ap, 0, 0, 0, 0, 0, 0, 1, 1, 0.8 + by * 0.18);
    // keep only the front
    const idx = ap.index!.array, keep: number[] = [];
    const app = ap.attributes.position;
    for (let i = 0; i < idx.length; i += 3) {
      const ok = [0, 1, 2].every((k) => { const j = idx[i + k]; const a = Math.atan2(app.getX(j), app.getZ(j)); return Math.abs(a) < (app.getY(j) > 0.52 ? 0.62 : 0.95); });
      if (ok) keep.push(idx[i], idx[i + 1], idx[i + 2]);
    }
    ap.setIndex(keep);
    if (by > 0) for (let i = 0; i < app.count; i++) if (app.getZ(i) > 0) app.setZ(i, app.getZ(i) * (1 + by * 0.35 * Math.exp(-((app.getY(i) - 0.52) ** 2) / 0.008)) + 0.004);
    ap.computeVertexNormals();
    const apC = C3(look.apron, KC);
    S.add(mCloth, ap, (p) => {
      const hemF = smoothstep(0.47, Math.max(hem, 0.2), p.y);
      const wl = 0.6 * hemF * smoothstep(-0.05, 0.07, p.x), wr = 0.6 * hemF * smoothstep(0.05, -0.07, p.x);
      const ch = smoothstep(0.52, 0.62, p.y);
      return [B.hips, Math.max(0, 1 - ch - wl - wr), B.chest, ch, B.thighL, wl, B.thighR, wr];
    }, gy(apC.clone().multiplyScalar(0.8), apC, 0.25, 0.6, 0.06));
  }

  // ------------------------------------------------ arms + hands
  const slC = C3(look.sleeves, KC), slD = C3(look.sleeves, KC * 0.72);
  const gloveC = C3(0x6b4630, KL);
  for (const s of [1, -1]) {
    const ua = s > 0 ? B.armL : B.armR, fa = s > 0 ? B.foreL : B.foreR, ha = s > 0 ? B.handL : B.handR;
    const X = (dx: number) => s * (sx + dx);
    const sleeve = tube(
      [V(X(-0.03), 0.712, 0), V(X(0.0), 0.69, 0), V(X(0.014), 0.63, 0), V(X(0.03), 0.565, 0.002), V(X(0.036), 0.5, 0.006), V(X(0.042), 0.455, 0.006)],
      [0.044, 0.055, 0.051, 0.045, 0.052, 0.039], { radial: 10, capStart: true, capEnd: true },
    );
    wobble(sleeve, 0.004, 18, 9 + s);
    S.add(mCloth, sleeve, (p) => {
      const k = smoothstep(0.6, 0.53, p.y);
      const c = smoothstep(0.69, 0.725, p.y) * 0.55;
      return [ua, (1 - k) * (1 - c), fa, k, B.chest, c];
    }, gy(slD, slC, 0.45, 0.66, 0.07, 6));
    if (look.hero || look.kind === 'smith') {
      const br = tube([V(X(0.034), 0.525, 0.005), V(X(0.038), 0.49, 0.006), V(X(0.042), 0.452, 0.006)], [0.05, 0.047, 0.043], { radial: 10 });
      S.add(mLeather, br, fa, C3(0x7a5034, KL));
      for (const yy of [0.515, 0.468]) {
        const st = lathe([[0.049, 0], [0.053, 0.004], [0.049, 0.01]], 10);
        xform(st, X(0.036 + (0.515 - yy) * 0.1), yy, 0.0055, 0, 0, 0, yy > 0.5 ? 1 : 0.93);
        S.add(mLeather, st, fa, C3(0x4a3020, KL));
      }
    } else {
      const cuffS = lathe([[0.036, 0.448], [0.046, 0.45], [0.047, 0.466], [0.04, 0.472]], 10);
      xform(cuffS, X(0.042), 0, 0.006);
      S.add(mCloth, cuffS, fa, slC.clone().multiplyScalar(0.86));
    }
    // hand: glove palm (hero) or skin, curled fingers, thumb
    const palm = blob(0.046, 2, 0.62, 1, 0.92);
    xform(palm, s * hx, 0.412, 0.008);
    S.add(look.hero ? mLeather : mSkin, palm, ha, look.hero ? gloveC : skinC);
    const fing = blob(0.04, 2, 0.7, 0.72, 0.95);
    xform(fing, s * (hx - 0.004), 0.374, 0.02, 0, 0, 0.5);
    S.add(mSkin, fing, ha, (p, n, out) => { out.copy(skinShade).lerp(skinC, smoothstep(-0.3, 0.6, n.y + n.z)); });
    const thumb = blob(0.018, 1, 0.9, 1.5, 0.9);
    xform(thumb, s * (hx - 0.022), 0.398, 0.04, 0, 0, -0.5, 1);
    S.add(mSkin, thumb, ha, skinC);
  }

  // ------------------------------------------------ head
  const head = blob(hr, 3);
  {
    const p = head.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const ny = y / hr;
      if (ny < 0) { const k = Math.pow(-ny, 1.7); x *= 1 - 0.2 * k; z *= 1 - 0.08 * k; }
      const cheek = Math.exp(-((ny + 0.34) ** 2) / 0.07) * smoothstep(0.15, 0.75, Math.abs(x) / hr) * smoothstep(-0.3, 0.5, z / hr);
      x *= 1 + 0.085 * cheek; z *= 1 + 0.03 * cheek;
      if (z > 0) z *= 0.94;
      y *= 0.95;
      p.setXYZ(i, x, y, z);
    }
    head.computeVertexNormals();
  }
  // face decal: front cap of the head, pushed out slightly
  const face = new THREE.BufferGeometry();
  {
    const p = head.attributes.position, idx = head.index!.array;
    const P: number[] = [], U: number[] = [], Nn: number[] = [];
    const nrm = head.attributes.normal;
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i], b = idx[i + 1], c = idx[i + 2];
      if ((p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3 < hr * 0.28) continue;
      for (const j of [a, b, c]) {
        P.push(p.getX(j) * 1.012 + headC.x, p.getY(j) * 1.012 + headC.y, p.getZ(j) * 1.012 + headC.z);
        Nn.push(nrm.getX(j), nrm.getY(j), nrm.getZ(j));
        U.push(0.5 + p.getX(j) / (1.9 * hr), 0.5 + p.getY(j) / (0.95 * 1.9 * hr));
      }
    }
    face.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    face.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
    face.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  }
  head.translate(headC.x, headC.y, headC.z);
  S.add(mSkin, head, B.head, (p, n, out) => {
    out.copy(skinShade).lerp(skinC, smoothstep(-0.9, 0.2, (p.y - headC.y) / hr + n.z * 0.4));
  });
  const neck = tube([V(0, 0.72, 0), V(0, 0.8, 0.004)], [0.05, 0.046], { radial: 8 });
  S.add(mSkin, neck, blendY(B.chest, B.head, 0.73, 0.79), skinShade);
  for (const s of [1, -1]) {
    const ear = blob(1, 1);
    xform(ear, s * hr * 0.97, headC.y - hr * 0.1, -hr * 0.04, s * 0.3, 0, 0, 0.018, 0.04, 0.03);
    S.add(mSkin, ear, B.head, skinShade.clone().lerp(skinC, 0.5));
  }
  const nose = blob(0.013, 1, 1, 0.8, 1);
  xform(nose, 0, headC.y - hr * 0.2, headC.z + hr * 0.93);
  S.add(mSkin, nose, B.head, skinC.clone().lerp(skinShade, 0.25));

  const faceStyle: FaceStyle = {
    eye: look.eye, brow: '#' + C3(look.hair, 0.72).getHexString(), mustache: look.mustache ? '#' + C3(look.beard ?? look.hair).getHexString() : null,
    aged: look.kind === 'elder', freckles: look.hero || look.kind === 'child', lip: '#9a4c40',
  };
  const mFace = new THREE.MeshStandardMaterial({ map: faceTexture(faceStyle), transparent: true, depthWrite: false, roughness: 0.7, metalness: 0, envMapIntensity: 0.3, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mFace.map = mFace.map!.clone();
  mFace.map.repeat.set(0.5, 0.5);
  mFace.map.offset.set(0, 0.5);
  mFace.map.needsUpdate = true;

  // ------------------------------------------------ hair
  buildHair(S, mHair, look, rng, headC, hr);
  // beard
  if (look.beard !== null) {
    const bc = C3(look.beard, 1.75), bd = C3(look.beard, 1.1);
    const long = look.kind === 'elder' ? 1 : 0;
    const beard = blob(1, 2);
    const p = beard.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      // hugs the jaw below the mouth; the elder's tapers to a long point
      const dn = smoothstep(0.3, -1, y);
      x *= hr * (0.74 - (0.3 + 0.22 * long) * dn); z = z * hr * (0.44 - 0.16 * dn) + hr * (0.4 + 0.1 * dn);
      y = (y > 0 ? y * hr * 0.42 : y * hr * (0.62 + 0.3 * long)) - hr * 0.88;
      p.setXYZ(i, x + headC.x, y + headC.y, z + headC.z);
    }
    beard.computeVertexNormals();
    wobble(beard, 0.006, 30, 5);
    S.add(mHair, beard, [B.head, 0.8, B.hair, 0.2], (pp, n, out) => { out.copy(bd).lerp(bc, smoothstep(-0.4, 0.6, n.z + n.y * 0.4) * (0.8 + 0.2 * Math.sin(pp.x * 260))); });
  }

  // ------------------------------------------------ hats
  buildHat(S, { mCloth, mQuilt, mLeather }, look, headC, hr, KC);

  // ------------------------------------------------ hero gear
  const swordTip = new THREE.Object3D(), swordBase = new THREE.Object3D(), handR = new THREE.Object3D();
  handR.position.set(abs[B.sword].x - abs[B.handR].x, abs[B.sword].y - abs[B.handR].y, abs[B.sword].z - abs[B.handR].z);
  bones[B.handR].add(handR);
  bones[B.sword].add(swordTip, swordBase);
  let cape: CapeDef | null = null;
  let scarfAnchor: THREE.Object3D | null = null;

  if (look.scarf !== null) {
    const sc = C3(look.scarf, KC), sd = C3(look.scarf, KC * 0.66);
    const ring = new THREE.TorusGeometry(0.088, 0.046, 9, 22);
    ring.rotateX(Math.PI / 2);
    wobble(ring, 0.011, 13, 3);
    ring.scale(1.12, 0.92, 1.0);
    ring.rotateX(-0.2);
    ring.translate(0, 0.748, 0.012);
    S.add(mCloth, ring, [B.chest, 0.6, B.neck, 0.4], (p, n, out) => { out.copy(sd).lerp(sc, smoothstep(-0.5, 0.7, n.y + 0.2) * (0.86 + 0.14 * Math.sin(p.x * 150 + p.z * 90))); });
    const knot = blob(0.036, 2, 1.1, 0.9, 0.9);
    wobble(knot, 0.006, 20, 2);
    xform(knot, 0.07, 0.765, -0.085);
    S.add(mCloth, knot, B.chest, sc);
    scarfAnchor = new THREE.Object3D();
    scarfAnchor.position.set(0.075 - abs[B.chest].x, 0.755 - abs[B.chest].y, -0.11 - abs[B.chest].z);
    bones[B.chest].add(scarfAnchor);
  }

  if (look.hero) {
    const capeC = C3(PAL.heroCape, KC), capeD = C3(PAL.heroCape, KC * 0.62);
    // hood lying on the back
    const hood = blob(1, 3);
    {
      const p = hood.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const dn = Math.max(0, -y);
        x *= 0.138 * (1 - 0.8 * Math.pow(dn, 1.6));
        // a soft pouch that sags away from the neck, with a rolled lip on top
        const lip = Math.exp(-((y - 0.25) ** 2) / 0.08);
        z = z * (0.082 + 0.012 * lip) * (1 - 0.5 * dn) - dn * 0.03;
        y = y > 0 ? y * 0.052 : y * 0.135;
        p.setXYZ(i, x, y + 0.73, z - 0.15);
      }
      hood.computeVertexNormals();
      wobble(hood, 0.007, 14, 8);
    }
    S.add(mCloth, hood, (p) => { const k = smoothstep(0.73, 0.62, p.y) * 0.75; return [B.chest, 1 - k, B.hood, k]; }, (p, n, out) => {
      out.copy(capeD).lerp(capeC, smoothstep(-0.6, 0.5, n.y - n.z * 0.3));
      // dark opening of the folded hood
      const o = Math.hypot(p.x / 0.092, (p.z + 0.145) / 0.05);
      if (p.y > 0.74) out.multiplyScalar(lerp(0.34, 1.12, smoothstep(0.6, 1.0, o)));
      else out.multiplyScalar(lerp(0.78, 1.06, smoothstep(0.6, 0.72, p.y)));
    });
    // hood rim / collar roll
    const rimPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 14; i++) {
      const a = lerp(-2.5, 2.5, i / 14);
      rimPts.push(V(Math.sin(a) * 0.088, 0.748 + Math.cos(a) * 0.012 - Math.abs(Math.sin(a)) * 0.008, -Math.cos(a) * 0.078 - 0.004));
    }
    const rim = tube(rimPts, (t) => 0.026 * (0.55 + 0.45 * Math.sin(Math.PI * t)), { radial: 8, capStart: true, capEnd: true });
    wobble(rim, 0.004, 20, 12);
    S.add(mCloth, rim, B.chest, (p, n, out) => { out.copy(capeD).lerp(capeC, smoothstep(-0.4, 0.7, n.y)); });
    // clasp
    const clasp = lathe([[0.001, 0], [0.02, 0.002], [0.022, 0.006], [0.012, 0.011], [0.001, 0.012]], 10);
    xform(clasp, 0, 0.716, 0.098, 0, 0, Math.PI / 2 - 0.25);
    S.add(mMetal, clasp, B.chest, C3(0xe6b860, 1.25));

    // cape (dynamic, chest-local)
    cape = buildCape(mClothDyn, abs[B.chest], capeC, capeD, rng);
    bones[B.chest].add(cape.mesh);

    // satchel + strap
    const satC = C3(0x9a6a42, KL), satD = C3(0x6a4428, KL);
    const bag = softBox(0.105, 0.085, 0.05, 0.016, 2);
    wobble(bag, 0.004, 14, 4);
    xform(bag, -0.15 * gi, 0.405, -0.035, 0.25, 0, 0.08);
    S.add(mLeather, bag, B.satchel, gy(satD, satC, 0.36, 0.45, 0.1));
    const flap = softBox(0.112, 0.05, 0.056, 0.014, 2);
    xform(flap, -0.151 * gi, 0.43, -0.035, 0.25, 0, 0.08);
    S.add(mLeather, flap, B.satchel, C3(0xb07a4c, KL));
    const btn = blob(0.009, 1);
    xform(btn, -0.176 * gi - 0.004, 0.412, -0.03);
    S.add(mMetal, btn, B.satchel, C3(0xe6b860, 1.2));
    const strapPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const t = 0.5 - 0.5 * Math.cos(a - 0.6); // 0 at right hip, 1 at left shoulder
      const yy = lerp(0.47, 0.705, t), rr = lerp(0.135, 0.112, t) * gi;
      strapPts.push(V(Math.sin(a + 2.2) * rr + lerp(-0.02, 0.03, t), yy, Math.cos(a + 2.2) * rr * 0.86));
    }
    const strap = tube(strapPts, () => 0.011, { radial: 5 });
    xform(strap, 0, 0, 0, 0, 0, 0, 1, 1, 1);
    S.add(mLeather, strap, (p) => { const t = smoothstep(0.5, 0.62, p.y); return [B.hips, (1 - t) * 0.5, B.spine, (1 - t) * 0.5, B.chest, t]; }, C3(0x5b3a26, KL));

    // buckler on the back (wood planks, iron rim, brass boss)
    const disc = lathe([[0.001, -0.012], [0.118, -0.012], [0.124, -0.004], [0.124, 0.006], [0.1, 0.014], [0.05, 0.02], [0.001, 0.022]], 20);
    disc.rotateX(-Math.PI / 2);
    const plankC = C3(0xa8845c), plankD = C3(0x7a5a3c);
    S.add(mWood, xform(disc, 0, 0.52, -0.172, 0.1), B.buckler, (p, n, out) => {
      const pl = Math.floor((p.x + 0.2) / 0.042);
      out.copy(plankD).lerp(plankC, ((pl * 0.618) % 1) * 0.8 + 0.2);
      if (Math.abs(((p.x + 0.2) / 0.042) % 1 - 0.02) < 0.06) out.multiplyScalar(0.55);
    });
    const rimB = new THREE.TorusGeometry(0.122, 0.011, 6, 22);
    S.add(mMetal, xform(rimB, 0, 0.52, -0.176, 0.1), B.buckler, C3(0x8a8f98, 1.1));
    const boss = lathe([[0.001, 0], [0.04, 0.0], [0.042, 0.006], [0.03, 0.022], [0.012, 0.03], [0.001, 0.031]], 12);
    boss.rotateX(-Math.PI / 2);
    S.add(mMetal, xform(boss, 0, 0.52 - 0.003, -0.19, 0.1), B.buckler, C3(0xe6b860, 1.2));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const rv = blob(0.007, 1);
      S.add(mMetal, xform(rv, Math.cos(a) * 0.1, 0.52 + Math.sin(a) * 0.1 * 0.99, -0.185 - Math.sin(a) * 0.01), B.buckler, C3(0xb9bcc4, 1.1));
    }

    // scabbard on the left hip with a sheathed hilt, and the drawn sword in the right hand
    const hs = abs[B.hipSword];
    const scab = tube([V(hs.x, hs.y, hs.z + 0.02), V(hs.x + 0.012, hs.y - 0.12, hs.z - 0.06), V(hs.x + 0.02, hs.y - 0.26, hs.z - 0.145)], [0.021, 0.019, 0.012], { radial: 6, capEnd: true });
    xform(scab, 0, 0, 0, 0, 0, 0, 1, 1, 1);
    S.add(mLeather, scab, [B.hips, 0.7, B.thighL, 0.3], gy(C3(0x3c2a22, KL), C3(0x6a4630, KL), hs.y - 0.26, hs.y));
    const chape = lathe([[0.001, -0.02], [0.012, -0.012], [0.015, 0.012], [0.013, 0.02]], 8);
    const sdir = V(0.02, -0.26, -0.165).normalize();
    chape.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, -1, 0), sdir));
    chape.translate(hs.x + 0.02, hs.y - 0.262, hs.z - 0.147);
    S.add(mMetal, chape, [B.hips, 0.7, B.thighL, 0.3], C3(0xe6b860, 1.15));
    const sw = swordParts();
    // hip copy: hilt only, pointing up-forward out of the scabbard
    const qHip = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), sdir);
    const mHip = new THREE.Matrix4().compose(V(hs.x - sdir.x * 0.03, hs.y - sdir.y * 0.03, hs.z + 0.02 - sdir.z * 0.03), qHip, V(1, 1, 1));
    for (const part of sw.hilt) S.add(part.metal ? mMetal : mLeather, part.g.clone().applyMatrix4(mHip), B.hipSword);
    const mHand = new THREE.Matrix4().compose(abs[B.sword], new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.3, 0, 0)), V(1, 1, 1));
    for (const part of [...sw.hilt, ...sw.blade]) S.add(part.metal ? mMetal : mLeather, part.g.clone().applyMatrix4(mHand), B.sword);
    swordTip.position.copy(V(0, 0, sw.tipZ).applyEuler(new THREE.Euler(-0.3, 0, 0)));
    swordBase.position.copy(V(0, 0, 0.05).applyEuler(new THREE.Euler(-0.3, 0, 0)));
  }

  // ------------------------------------------------ villager props
  buildProp(S, { mWood, mMetal, mCloth, mLeather }, look, abs, hx, KC);

  const group = new THREE.Group();
  group.add(bones[0]);
  const meshes = S.build(skeleton);
  const faceMesh = new THREE.SkinnedMesh(face, mFace);
  {
    const n = face.attributes.position.count;
    const si = new Uint16Array(n * 4).fill(0), swt = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = B.head; swt[i * 4] = 1; }
    face.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    face.setAttribute('skinWeight', new THREE.BufferAttribute(swt, 4));
    faceMesh.bind(skeleton, new THREE.Matrix4());
    faceMesh.frustumCulled = false;
    faceMesh.renderOrder = 2;
  }
  let tris = 0;
  for (const m of meshes) { group.add(m); tris += m.geometry.index!.count / 3; }
  group.add(faceMesh);
  tris += face.attributes.position.count / 3;
  if (cape) tris += cape.mesh.geometry.index!.count / 3;
  group.scale.setScalar(look.scale);

  return {
    group, bones, bind, meshes,
    flashMats: [mCloth, mQuilt, mLeather, mSkin, mHair, mMetal, mWood, mClothDyn],
    faceMat: mFace,
    dims: { hipY: 0.445, thighLen: 0.185, shinLen: 0.165, ankleH: 0.09, toeLen: 0.12, heelLen: 0.05, chestY: 0.6, headC, headR: hr, shoulderX: sx },
    cape, clothDyn: mClothDyn, scarfAnchor, scarfColor: C3(look.scarf ?? 0xffffff, KC),
    swordTip, swordBase, handR, tris,
  };
}

// ---------------------------------------------------------------- hair

function buildHair(S: Sculpt, mHair: THREE.Material, look: Look, rng: Rng, c: THREE.Vector3, r: number) {
  if (look.hairStyle === 'bald' && look.hat !== 'none') return;
  const base = C3(look.hair);
  const rootC = base.clone().multiplyScalar(0.8), tipC = base.clone().multiplyScalar(1.45).lerp(new THREE.Color(0xe8b878), 0.18);
  const style = look.hairStyle;
  // scalp cap
  if (style !== 'bald') {
    const cap = blob(r * 1.035, 3);
    const p = cap.attributes.position, idx = cap.index!.array, keep: number[] = [];
    const line = (x: number, z: number) => lerp(-0.8 * r, 0.5 * r, smoothstep(-0.25 * r, 0.8 * r, z)) + Math.abs(x) * 0.1;
    for (let i = 0; i < idx.length; i += 3) {
      if ([0, 1, 2].every((k) => p.getY(idx[i + k]) * 0.95 > line(p.getX(idx[i + k]), p.getZ(idx[i + k])))) keep.push(idx[i], idx[i + 1], idx[i + 2]);
    }
    cap.setIndex(keep);
    cap.scale(1, 0.955, 1);
    cap.translate(c.x, c.y, c.z);
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = Math.atan2(p.getX(i), p.getZ(i)) * 0.6; uv[i * 2 + 1] = (p.getY(i) - c.y) * 3; }
    cap.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    S.add(mHair, cap, B.head, rootC.clone().multiplyScalar(1.2));
  }
  const whorl = V(0.06, 0.93, -0.36).normalize();
  const F0 = V(0, 0, 1).addScaledVector(whorl, -whorl.z).normalize();
  const L0 = new THREE.Vector3().crossVectors(whorl, F0).normalize();
  const down = V(0, -1, 0);
  const lock = (alpha: number, start: number, len: number, width: number, lift: number, droop: number, curl: number, wHair: number, tint: number, n = 8) => {
    const h = F0.clone().multiplyScalar(Math.cos(alpha)).addScaledVector(L0, Math.sin(alpha));
    const d = whorl.clone().multiplyScalar(Math.cos(start)).addScaledVector(h, Math.sin(start)).normalize();
    h.addScaledVector(d, -h.dot(d)).normalize();
    const pts: THREE.Vector3[] = [];
    const ang = len / n / r;
    const tmp = new THREE.Vector3();
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const rf = 1.05 + lift * Math.pow(t, 2.2) + 0.075 * Math.sin(Math.PI * Math.min(1, t * 1.15));
      pts.push(V(c.x + d.x * r * rf, c.y + d.y * r * rf * 0.955, c.z + d.z * r * rf));
      tmp.copy(d);
      d.multiplyScalar(Math.cos(ang)).addScaledVector(h, Math.sin(ang)).normalize();
      h.multiplyScalar(Math.cos(ang)).addScaledVector(tmp, -Math.sin(ang));
      h.addScaledVector(down, droop * t);
      h.applyAxisAngle(d, curl / n);
      h.addScaledVector(d, -h.dot(d)).normalize();
    }
    const g = strand(pts, c, width, rootC.clone().multiplyScalar(tint), tipC.clone().multiplyScalar(tint));
    S.add(mHair, g, (p) => {
      const dd = p.distanceTo(pts[0]) / Math.max(len, 1e-3);
      const k = clamp(Math.pow(dd, 1.6) * wHair);
      return [B.head, 1 - k, B.hair, k];
    });
  };
  const jit = (a: number) => rng.range(-a, a);
  const tn = () => rng.range(0.86, 1.14);
  if (style === 'tousled') {
    // under layer – shorter, wider, darker: fills the silhouette
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.2;
      const front = Math.cos(a) > 0.3;
      lock(a + jit(0.1), 0.62 + jit(0.08), (front ? 0.11 : 0.2) + jit(0.02), 0.058, 0.1, 0.05, jit(0.3), 0.25, 0.8);
    }
    // nape layer so no scalp shows from behind
    for (let i = 0; i < 7; i++) lock(2.3 + (i / 6) * 1.68 + jit(0.05), 0.85 + jit(0.05), 0.2 + jit(0.02), 0.06, 0.12 + jit(0.04), 0.12, jit(0.4), 0.5, 0.85);
    // bangs sweeping to the character's left with flicked tips, uneven lengths and a parting
    const bangs = [-1.02, -0.7, -0.42, -0.2, 0.12, 0.42, 0.74];
    const bl = [0.225, 0.262, 0.238, 0.275, 0.205, 0.255, 0.23];
    bangs.forEach((a, i) => lock(a + jit(0.05), 0.16 + jit(0.04), bl[i] + jit(0.008) - Math.abs(a) * 0.012, 0.05, 0.17 + jit(0.05), 0.02, (i < 4 ? 0.85 : -0.5) + jit(0.2), 0.3, tn()));
    // sides
    for (const s of [1, -1]) for (let i = 0; i < 4; i++) lock(s * (1.18 + i * 0.27) + jit(0.05), 0.2 + jit(0.05), 0.275 + jit(0.025), 0.05, 0.2 + jit(0.06), 0.1, s * 0.35 + jit(0.25), 0.6, tn());
    // back
    for (let i = 0; i < 9; i++) lock(2.25 + (i / 8) * 1.78 + jit(0.06), 0.14 + jit(0.05), 0.2 + jit(0.03) + (i % 2) * 0.03, 0.052, 0.24 + jit(0.08), 0.06, jit(0.6), 0.7, tn());
    // crown tufts (cowlick)
    lock(2.6, 0.02, 0.13, 0.036, 0.75, -0.2, 0.5, 0.9, 1.1, 6);
    lock(3.6, 0.05, 0.1, 0.032, 0.6, -0.1, -0.6, 0.9, 1.05, 6);
    lock(0.4, 0.04, 0.09, 0.03, 0.55, -0.1, 0.8, 0.9, 1.15, 6);
  } else if (style === 'short') {
    for (let i = 0; i < 14; i++) lock((i / 14) * Math.PI * 2 + jit(0.1), 0.2 + jit(0.06), 0.15 + jit(0.03), 0.055, 0.08, 0.05, jit(0.5), 0.3, tn());
    for (let i = 0; i < 8; i++) lock((i / 8) * Math.PI * 2 + 0.3, 0.7, 0.1 + jit(0.02), 0.06, 0.06, 0.05, jit(0.3), 0.2, 0.82);
  } else if (style === 'bob') {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.1;
      const front = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.8;
      lock(a + jit(0.06), 0.15 + jit(0.04), front ? 0.2 + jit(0.015) : 0.33 + jit(0.02), 0.056, front ? 0.1 : 0.14, 0.08, jit(0.2), 0.5, tn());
    }
    for (let i = 0; i < 9; i++) lock((i / 9) * Math.PI * 2 + 0.5, 0.75, 0.17, 0.06, 0.08, 0.08, 0, 0.3, 0.82);
  } else if (style === 'bun' || style === 'braid') {
    // combed back strands
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const front = Math.cos(a) > 0.2;
      lock(a + jit(0.05), front ? 0.3 : 0.2, front ? 0.16 + jit(0.01) : 0.24, 0.056, 0.03, 0.02, front ? (Math.sin(a) > 0 ? 0.9 : -0.9) : jit(0.2), 0.1, tn());
    }
    if (style === 'bun') {
      const bun = blob(r * 0.4, 2, 1, 0.9, 1);
      wobble(bun, 0.006, 24, 3);
      xform(bun, c.x, c.y + r * 0.62, c.z - r * 0.72);
      S.add(mHair, bun, [B.head, 0.75, B.hair, 0.25], (p, n, out) => { out.copy(rootC).lerp(tipC, smoothstep(-0.5, 0.8, n.y) * 0.8); });
    } else {
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        const bead = blob(r * lerp(0.26, 0.13, t), 1, 1, 1.15, 0.8);
        xform(bead, c.x + Math.sin(i * 1.2) * 0.004, c.y - r * 0.55 - t * 0.2, c.z - r * 0.92 - Math.sin(t * 2.2) * 0.03, 0, 0, i % 2 ? 0.25 : -0.25);
        S.add(mHair, bead, i < 2 ? ([B.head, 0.7, B.hair, 0.3]) : ([B.chest, 0.7, B.hair, 0.3]), (p, n, out) => { out.copy(rootC).lerp(tipC, smoothstep(-0.6, 0.8, n.y + n.x * (i % 2 ? 1 : -1) * 0.5)); });
      }
    }
  } else if (style === 'bald') {
    // side fringe only
    for (const s of [1, -1]) for (let i = 0; i < 4; i++) lock(s * (1.5 + i * 0.36), 1.05, 0.1, 0.05, 0.1, 0.1, 0, 0.3, tn());
  }
}

// ---------------------------------------------------------------- hats

function buildHat(S: Sculpt, m: { mCloth: THREE.Material; mQuilt: THREE.Material; mLeather: THREE.Material }, look: Look, c: THREE.Vector3, r: number, KC: number) {
  const top = c.y + r * 0.95;
  if (look.hat === 'toque') {
    const band = lathe([[r * 0.8, 0], [r * 0.86, 0.004], [r * 0.87, 0.07], [r * 0.8, 0.075]], 18, 0.002, 2);
    xform(band, c.x, top - 0.085, c.z - 0.01, 0, 1, -0.08);
    S.add(m.mCloth, band, B.head, C3(0xf2ede2, KC));
    const puff = blob(r * 1.02, 2, 1, 0.62, 1);
    wobble(puff, 0.018, 9, 4);
    xform(puff, c.x + 0.012, top + 0.045, c.z - 0.02, 0, 1, -0.12);
    S.add(m.mCloth, puff, [B.head, 0.8, B.hair, 0.2], gy(C3(0xcfc8b8, KC), C3(0xf6f1e6, KC), top - 0.02, top + 0.1));
  } else if (look.hat === 'straw') {
    const straw = C3(0xd9b866, KC), strawD = C3(0xa8863e, KC);
    const hat = lathe([[r * 1.78, -0.012], [r * 1.8, -0.004], [r * 1.5, 0.008], [r * 0.92, 0.014], [r * 0.86, 0.03], [r * 0.8, 0.085], [r * 0.6, 0.118], [r * 0.2, 0.13], [0.001, 0.131]], 26, 0.004, 6);
    const p = hat.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const rr = Math.hypot(p.getX(i), p.getZ(i));
      p.setY(i, p.getY(i) - smoothstep(r, r * 1.8, rr) * 0.03 * (1 + 0.6 * Math.sin(Math.atan2(p.getX(i), p.getZ(i)) * 3)));
    }
    hat.computeVertexNormals();
    xform(hat, c.x, top - 0.062, c.z - 0.012, 0, 1, -0.12);
    S.add(m.mCloth, hat, [B.head, 0.85, B.hair, 0.15], (pp, n, out) => {
      const rr = Math.hypot(pp.x - c.x, pp.z - c.z);
      out.copy(strawD).lerp(straw, 0.55 + 0.45 * Math.sin(rr * 420));
    });
    const band = lathe([[r * 0.875, 0], [r * 0.885, 0.004], [r * 0.86, 0.03], [r * 0.84, 0.032]], 20);
    xform(band, c.x, top - 0.034, c.z - 0.012, 0, 1, -0.12);
    S.add(m.mCloth, band, B.head, C3(0x9a4638, KC));
  } else if (look.hat === 'bandana' || look.hat === 'kerchief') {
    const colr = look.hat === 'bandana' ? 0xa8402e : 0x6f8f4a;
    const cc = C3(colr, KC), cd = C3(colr, KC * 0.65);
    const cap = blob(r * 1.07, 3);
    const p = cap.attributes.position, idx = cap.index!.array, keep: number[] = [];
    const lim = look.hat === 'bandana' ? (z: number) => lerp(0.0, 0.42, smoothstep(-0.3 * r, 0.8 * r, z)) * r : (z: number) => lerp(-0.75, 0.38, smoothstep(-0.1 * r, 0.75 * r, z)) * r;
    for (let i = 0; i < idx.length; i += 3) if ([0, 1, 2].every((k) => p.getY(idx[i + k]) > lim(p.getZ(idx[i + k])))) keep.push(idx[i], idx[i + 1], idx[i + 2]);
    cap.setIndex(keep);
    cap.scale(1, 0.96, 1.02);
    cap.translate(c.x, c.y, c.z);
    S.add(m.mCloth, cap, B.head, (pp, n, out) => { out.copy(cd).lerp(cc, smoothstep(-0.2, 0.9, n.y) * (0.9 + 0.1 * Math.sin(pp.y * 300))); });
    const knot = blob(0.028, 1, 1.2, 0.8, 0.8);
    if (look.hat === 'bandana') xform(knot, c.x, c.y + 0.01, c.z - r * 1.05); else xform(knot, c.x, c.y - r * 0.84, c.z + r * 0.7);
    S.add(m.mCloth, knot, B.head, cc);
    if (look.hat === 'bandana') for (const s of [1, -1]) {
      const tail = tube([V(c.x, c.y + 0.008, c.z - r * 1.06), V(c.x + s * 0.03, c.y - 0.03, c.z - r * 1.16), V(c.x + s * 0.05, c.y - 0.085, c.z - r * 1.15)], [0.016, 0.014, 0.004], { radial: 5 });
      S.add(m.mCloth, tail, [B.head, 0.5, B.hair, 0.5], cd);
    }
  }
}

// ---------------------------------------------------------------- props

function buildProp(S: Sculpt, m: { mWood: THREE.Material; mMetal: THREE.Material; mCloth: THREE.Material; mLeather: THREE.Material }, look: Look, abs: THREE.Vector3[], hx: number, KC: number) {
  const hp = abs[B.prop];
  const wood = C3(0x8a6644), woodD = C3(0x5e432c);
  if (look.prop === 'cane') {
    const pts = [V(hp.x, 0.0, hp.z + 0.1), V(hp.x, 0.2, hp.z + 0.06), V(hp.x, hp.y + 0.03, hp.z + 0.01), V(hp.x, hp.y + 0.1, hp.z - 0.005), V(hp.x + 0.01, hp.y + 0.135, hp.z - 0.04), V(hp.x + 0.012, hp.y + 0.115, hp.z - 0.075)];
    const g = tube(new THREE.CatmullRomCurve3(pts).getPoints(18), (t) => 0.013 + 0.004 * Math.sin(t * 9), { radial: 6, capStart: true, capEnd: true });
    S.add(m.mWood, g, B.prop, gy(woodD, wood, 0, 0.5));
  } else if (look.prop === 'rod') {
    const pts = [V(hp.x, hp.y - 0.12, hp.z - 0.03), V(hp.x, hp.y, hp.z), V(hp.x + 0.01, hp.y + 0.5, hp.z + 0.1), V(hp.x + 0.03, hp.y + 0.95, hp.z + 0.3)];
    const g = tube(new THREE.CatmullRomCurve3(pts).getPoints(14), (t) => lerp(0.012, 0.004, t), { radial: 5, capStart: true, capEnd: true });
    S.add(m.mWood, g, B.prop, gy(woodD, C3(0xb89a62), 0.3, 1.3));
    const line = tube([V(hp.x + 0.03, hp.y + 0.95, hp.z + 0.3), V(hp.x + 0.03, hp.y + 0.6, hp.z + 0.32), V(hp.x + 0.02, hp.y + 0.3, hp.z + 0.3)], [0.0015, 0.0015, 0.0015], { radial: 3 });
    S.add(m.mCloth, line, B.prop, C3(0xf0ece0, KC));
    const bob = blob(0.014, 1, 1, 1.4, 1);
    xform(bob, hp.x + 0.02, hp.y + 0.29, hp.z + 0.3);
    S.add(m.mWood, bob, B.prop, C3(0xc8452e));
  } else if (look.prop === 'pin') {
    const g = tube([V(hp.x, hp.y, hp.z - 0.13), V(hp.x, hp.y, hp.z - 0.09), V(hp.x, hp.y, hp.z - 0.085), V(hp.x, hp.y, hp.z + 0.085), V(hp.x, hp.y, hp.z + 0.09), V(hp.x, hp.y, hp.z + 0.13)], [0.008, 0.009, 0.022, 0.022, 0.009, 0.008], { radial: 8, capStart: true, capEnd: true });
    S.add(m.mWood, g, B.prop, C3(0xc8a878));
  } else if (look.prop === 'hammer') {
    // hangs from the belt on the right hip
    const hd = softBox(0.05, 0.036, 0.085, 0.006, 1);
    xform(hd, -0.14 * look.girth, 0.47, 0.03);
    S.add(m.mMetal, hd, B.hips, C3(0x7a7f88, 1.1));
    const sh = tube([V(-0.14 * look.girth, 0.47, 0.03), V(-0.15 * look.girth, 0.3, 0.02)], [0.011, 0.012], { radial: 6, capEnd: true });
    S.add(m.mWood, sh, [B.hips, 0.6, B.thighR, 0.4], wood);
  } else if (look.prop === 'basket') {
    // hangs from the crook of the bent left arm (stays upright with the upper arm)
    const bx = abs[B.foreL].x + 0.012, byy = 0.478, bz = 0.085;
    const bas = lathe([[0.001, 0], [0.055, 0], [0.075, 0.03], [0.082, 0.075], [0.076, 0.078], [0.068, 0.035], [0.05, 0.012], [0.001, 0.012]], 14, 0.002, 3);
    xform(bas, bx, byy - 0.08, bz);
    S.add(m.mWood, bas, B.armL, (p, n, out) => { out.copy(woodD).lerp(C3(0xc9a468), 0.5 + 0.5 * Math.sin(p.y * 500) * Math.sin(Math.atan2(p.x - bx, p.z - bz) * 14)); });
    const hPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI; hPts.push(V(bx + Math.cos(a) * 0.078, byy - 0.005 + Math.sin(a) * 0.085, bz)); }
    S.add(m.mWood, tube(hPts, () => 0.007, { radial: 5 }), B.armL, wood);
    for (let i = 0; i < 7; i++) {
      const herb = blob(0.024, 1, 1, 0.7, 1);
      xform(herb, bx + Math.cos(i * 2.3) * 0.04, byy - 0.01 + (i % 3) * 0.008, bz + Math.sin(i * 2.3) * 0.04);
      S.add(m.mCloth, herb, B.armL, C3([0x6f9a3c, 0x8fb04a, 0xd9869e, 0xe8d36a][i % 4], KC));
    }
  }
}

// ---------------------------------------------------------------- cape

function buildCape(mat: THREE.Material, chest: THREE.Vector3, capeC: THREE.Color, capeD: THREE.Color, rng: Rng): CapeDef {
  const cols = 25, rows = 10;
  const n = cols * rows;
  const rest = new Float32Array(n * 3), hang = new Float32Array(n), theta = new Float32Array(cols);
  const U = new Float32Array(n * 2), Cc = new Float32Array(n * 3);
  const I: number[] = [];
  const TH = 2.62;
  for (let c = 0; c < cols; c++) {
    const th = lerp(-TH, TH, c / (cols - 1));
    theta[c] = th;
    const front = smoothstep(1.7, TH, Math.abs(th));
    const sideK = smoothstep(0.8, 1.45, Math.abs(th));
    const hemY = lerp(lerp(0.325, 0.585, sideK), 0.64, front) + (c % 2 ? 0.0 : -0.022 * (1 - sideK)) + rng.range(-0.005, 0.005) * (1 - sideK);
    const pleat = Math.sin(th * 6.3 + 0.7);
    for (let r = 0; r < rows; r++) {
      const s = r / (rows - 1);
      let rx: number, rz: number, y: number;
      const shX = 0.208, shZ = lerp(0.128, 0.112, front);
      if (s < 0.3) {
        const k = s / 0.3, e = Math.sin(k * Math.PI / 2);
        rx = lerp(0.066, shX, e); rz = lerp(0.062, shZ, e);
        y = lerp(0.756, 0.7, Math.pow(k, 1.5));
        hang[c * rows + r] = 0;
      } else {
        const u = (s - 0.3) / 0.7;
        rx = shX * (1 + 0.06 * u - 0.05 * Math.sin(u * Math.PI)) * (1 + 0.05 * pleat * u); rz = shZ * (1 + 0.3 * u * (1 - front)) * (1 + 0.07 * pleat * u);
        y = lerp(0.7, hemY, u);
        hang[c * rows + r] = u;
      }
      const i = c * rows + r;
      rest[i * 3] = Math.sin(th) * rx - chest.x;
      rest[i * 3 + 1] = y - chest.y;
      rest[i * 3 + 2] = -Math.cos(th) * rz * (Math.cos(th) < 0 ? 0.92 : 1) - chest.z;
      U[i * 2] = th * 0.16;
      U[i * 2 + 1] = s * 0.4;
      const shadeK = 0.86 + 0.14 * pleat * hang[i] + (1 - hang[i]) * 0.06;
      _c2.copy(capeD).lerp(capeC, clamp(0.35 + 0.65 * (1 - s * 0.55))).multiplyScalar(shadeK * (r === rows - 1 ? 0.8 : 1));
      Cc[i * 3] = _c2.r; Cc[i * 3 + 1] = _c2.g; Cc[i * 3 + 2] = _c2.b;
    }
  }
  for (let c = 0; c < cols - 1; c++)
    for (let r = 0; r < rows - 1; r++) {
      const a = c * rows + r, b = a + rows;
      I.push(a, a + 1, b, a + 1, b + 1, b);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(rest.slice(), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  g.setAttribute('color', new THREE.BufferAttribute(Cc, 3));
  g.setAttribute('aux', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  g.setIndex(I);
  g.computeVertexNormals();
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1.2);
  const mesh = new THREE.Mesh(g, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return { mesh, cols, rows, rest, hang, theta };
}

// ---------------------------------------------------------------- sword

interface SwordPart { g: THREE.BufferGeometry; metal: boolean }
function swordParts(): { hilt: SwordPart[]; blade: SwordPart[]; tipZ: number } {
  const steel = C3(0xdde3ea, 1.15), steelD = C3(0x9aa4b0, 1.05), brass = C3(0xe6b860, 1.2);
  // leaf blade along +Z, flat faceted
  const z0 = 0.05, L = 0.36, n = 12;
  const P: number[] = [], Cc: number[] = [];
  const wAt = (t: number) => (0.015 + 0.02 * Math.pow(Math.sin(Math.PI * clamp(t * 0.78 + 0.05)), 1.2)) * (1 - Math.pow(smoothstep(0.62, 1, t), 1.6));
  const tAt = (t: number) => 0.0065 * (1 - 0.75 * t);
  const quad = (a: number[], b: number[], c: number[], d: number[], col: THREE.Color) => {
    for (const v of [a, b, c, a, c, d]) { P.push(v[0], v[1], v[2]); Cc.push(col.r, col.g, col.b); }
  };
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    const za = z0 + t0 * L, zb = z0 + t1 * L;
    const wa = wAt(t0), wb = i === n - 1 ? 0.0005 : wAt(t1), ta = tAt(t0), tb = tAt(t1);
    for (const sx of [1, -1]) for (const sy of [1, -1]) {
      const A = [sx * wa, 0, za], Bq = [sx * wb, 0, zb], Cq = [0, sy * tb, zb], D = [0, sy * ta, za];
      const flip = sx * sy > 0;
      const colr = sy > 0 ? steel : steelD;
      if (flip) quad(A, Bq, Cq, D, colr); else quad(D, Cq, Bq, A, colr);
    }
  }
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  blade.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3));
  blade.computeVertexNormals();
  blade.rotateZ(Math.PI / 2); // blade flat is vertical → edge leads the swing
  const guardPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i++) { const a = lerp(-1, 1, i / 8); guardPts.push(V(0, a * 0.05, 0.043 + a * a * 0.016)); }
  const guard = prep(tube(guardPts, (t) => 0.0075 + 0.004 * Math.sin(Math.PI * t), { radial: 6, capStart: true, capEnd: true }), brass);
  const grip = prep(tube([V(0, 0, -0.045), V(0, 0, 0.0), V(0, 0, 0.04)], [0.0105, 0.012, 0.0105], { radial: 7 }), C3(0x5a3826, 1.2));
  const wrap: SwordPart[] = [];
  for (let i = 0; i < 4; i++) {
    const w = new THREE.TorusGeometry(0.0125, 0.0028, 4, 8);
    w.rotateY(0.25);
    w.translate(0, 0, -0.034 + i * 0.021);
    wrap.push({ g: prep(w, C3(0x3a2418, 1.2)), metal: false });
  }
  const pommel = prep(blob(0.015, 1, 1, 1, 1.1), brass);
  pommel.translate(0, 0, -0.056);
  return {
    hilt: [{ g: guard, metal: true }, { g: grip, metal: false }, ...wrap, { g: pommel, metal: true }],
    blade: [{ g: prep(blade), metal: true }],
    tipZ: z0 + L,
  };
}

export function heroLook(): Look {
  return {
    hero: true, kind: 'hero', scale: 1, girth: 1, belly: 0, headR: 0.17, skin: 0xefbd94, hair: 0x8e5631, hairStyle: 'tousled', hat: 'none', beard: null, mustache: false,
    tunic: PAL.heroTunic, quilted: true, hemY: 0.365, sleeves: 0xeadcc0, legs: 0x3c3b4a, boots: 0x8c5c38, apron: null, scarf: PAL.heroScarf, prop: 'none', eye: '#5f9a54', seed: 7,
  };
}

export function villagerLook(kind: VillagerKind): Look {
  const base: Look = {
    hero: false, kind, scale: 1, girth: 1, belly: 0, headR: 0.16, skin: 0xf0c6a0, hair: 0x5a4030, hairStyle: 'short', hat: 'none', beard: null, mustache: false,
    tunic: 0x7a8a5a, quilted: false, hemY: 0.35, sleeves: 0xe6d8bc, legs: 0x4a4038, boots: 0x6a4a30, apron: null, scarf: null, prop: 'none', eye: '#6a4a2a', seed: 11,
  };
  switch (kind) {
    case 'elder':
      return { ...base, scale: 0.94, girth: 1.02, headR: 0.158, skin: 0xe8bf9c, hair: 0xe9e4d8, hairStyle: 'bald', beard: 0xeeeae0, mustache: true, tunic: 0x6a4a6e, hemY: 0.11, sleeves: 0x6a4a6e, legs: 0x4a3a44, boots: 0x5a4030, scarf: 0xc9a44a, prop: 'cane', seed: 21 };
    case 'baker':
      return { ...base, scale: 1.0, girth: 1.3, belly: 1, headR: 0.165, skin: 0xf4cdaa, hair: 0x8a5a34, hairStyle: 'short', hat: 'toque', mustache: true, tunic: 0xb8674a, hemY: 0.33, sleeves: 0xf0e6d2, apron: 0xf3eee2, prop: 'pin', eye: '#5a3a22', seed: 31 };
    case 'smith':
      return { ...base, scale: 1.08, girth: 1.34, belly: 0.3, headR: 0.158, skin: 0xd9a47c, hair: 0x3a2a22, hairStyle: 'bald', hat: 'bandana', beard: 0x6a3a26, mustache: true, tunic: 0x5a5e66, hemY: 0.34, sleeves: 0xd9a47c, legs: 0x3a342e, apron: 0x6a4630, prop: 'hammer', seed: 41 };
    case 'child':
      return { ...base, scale: 0.7, girth: 0.92, headR: 0.19, skin: 0xf6d2b0, hair: 0xd9a04a, hairStyle: 'bob', tunic: 0xd98a3a, hemY: 0.34, sleeves: 0xf0e6d2, legs: 0x7a8aa0, boots: 0x7a5236, scarf: 0x6fa0c0, eye: '#4a7fb0', seed: 51 };
    case 'fisher':
      return { ...base, scale: 1.03, girth: 1.05, headR: 0.158, skin: 0xe0b088, hair: 0x4a3a2c, hairStyle: 'short', hat: 'straw', mustache: false, beard: null, tunic: 0x4a7088, hemY: 0.36, sleeves: 0xe2dcc8, legs: 0x6a5a44, boots: 0x4a5a4a, prop: 'rod', eye: '#3a4a3a', seed: 61 };
    case 'merchant':
      return { ...base, scale: 0.97, girth: 1.0, headR: 0.164, skin: 0xe2ae84, hair: 0x2e2622, hairStyle: 'bun', tunic: 0x2f6f78, quilted: true, hemY: 0.3, sleeves: 0xf0dcae, legs: 0x5a4636, boots: 0x7a4a2c, scarf: 0xe08a34, eye: '#5a3a22', seed: 81 };
    case 'keeper':
      return { ...base, scale: 1.0, girth: 0.98, headR: 0.16, skin: 0xd8a880, hair: 0xb9b4a4, hairStyle: 'braid', hat: 'straw', tunic: 0x3f6a5a, quilted: true, hemY: 0.2, sleeves: 0xc9c08a, legs: 0x4a4a3a, boots: 0x3f3a30, scarf: 0xc8e070, prop: 'cane', eye: '#4a6a3a', seed: 91 };
    case 'kitemaker':
      return { ...base, scale: 0.98, girth: 0.94, headR: 0.164, skin: 0xeebf98, hair: 0x2f3a52, hairStyle: 'braid', hat: 'bandana', tunic: 0x5f9fb8, quilted: true, hemY: 0.28, sleeves: 0xf2e8d0, legs: 0x5a5068, boots: 0x8a5a38, scarf: 0xe8a23a, eye: '#3a6a8a', seed: 101 };
    case 'herbalist':
    default:
      return { ...base, scale: 0.98, girth: 0.96, headR: 0.162, skin: 0xf0c4a2, hair: 0xa8482e, hairStyle: 'braid', hat: 'kerchief', tunic: 0x5f8a58, hemY: 0.13, sleeves: 0xeee4cc, legs: 0x5a4a3a, boots: 0x6a4a30, apron: 0xe6d9b8, prop: 'basket', eye: '#4f7a44', seed: 71 };
  }
}
