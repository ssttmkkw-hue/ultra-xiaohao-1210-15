// Dense instanced grass. Each instance is a small tuft of curved blades. Blades take the colour of the
// ground texture underneath their root (so they melt into the terrain), lighten toward the tip, sway in
// travelling gusts and bend away from the player.
import * as THREE from 'three';
import { G, WIND_GLSL } from '../art/materials';
import { Rng, clamp, smoothstep, fbm2 } from '../core/noise';
import { terrainUniforms, GRASS_GLSL } from './terrain';
import { heightAt, pathAt, soilAt, forestAt, slopeAt, pavedAt, waterSurfaceAt, isPlateau, HALF, SPOT, WATER, WATER_UP } from './layout';

const CHUNK = 8;
const BLADES = 5;

function tuftGeometry(rng: Rng): THREE.BufferGeometry {
  const P: number[] = [], U: number[] = [], A: number[] = [], I: number[] = [];
  const rows = [0, 0.36, 0.7];
  const taper = [1, 0.82, 0.5];
  for (let b = 0; b < BLADES; b++) {
    const ang = (b / BLADES) * Math.PI * 2 + rng.range(-0.5, 0.5);
    const r = b === 0 ? 0 : rng.range(0.05, 0.14);
    const ox = Math.cos(ang) * r, oz = Math.sin(ang) * r;
    const face = rng.range(0, Math.PI * 2);
    const fx = Math.cos(face), fz = Math.sin(face);
    const h = rng.range(0.62, 1.0), w = rng.range(0.05, 0.075);
    const lean = rng.range(0.1, 0.42), lx = Math.cos(ang) * lean, lz = Math.sin(ang) * lean;
    const phase = rng.next();
    const base = P.length / 3;
    for (let k = 0; k < rows.length; k++) {
      const t = rows[k];
      const cx = ox + lx * t * t * h, cz = oz + lz * t * t * h, y = t * h;
      const hw = (w * taper[k]) / 2;
      P.push(cx - fx * hw, y, cz - fz * hw, cx + fx * hw, y, cz + fz * hw);
      U.push(-1, t, 1, t);
      A.push(phase, h, phase, h);
    }
    P.push(ox + lx * h, h, oz + lz * h);
    U.push(0, 1);
    A.push(phase, h);
    for (let k = 0; k < rows.length - 1; k++) {
      const a = base + k * 2;
      I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const a = base + (rows.length - 1) * 2;
    I.push(a, a + 1, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('aux', new THREE.Float32BufferAttribute(A, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(P.length).fill(0), 3));
  g.setIndex(I);
  return g;
}

export const grassUniforms = {
  uTipColor: { value: new THREE.Color(0xa9b560) },
  uGrassFade: { value: 1 },
};

function grassMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.3 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, terrainUniforms, G, grassUniforms);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 iPos; attribute vec4 iRot; attribute vec4 iTint; attribute vec2 aux;
uniform sampler2D tGrass, tOcc; uniform float uWorldSize; uniform vec3 uTipColor; uniform float uRestore;
varying vec3 vGCol;
${WIND_GLSL}
${GRASS_GLSL}`,
      )
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal = normalize(vec3(uv.x * 0.28 * iRot.x, 1.0, uv.x * 0.28 * iRot.y));`)
      .replace(
        '#include <begin_vertex>',
        `float bt = uv.y;
vec3 lp = position;
lp.xz = vec2(iRot.x * lp.x - iRot.y * lp.z, iRot.y * lp.x + iRot.x * lp.z) * iRot.z;
lp.y *= iRot.w;
float bh = iRot.w * aux.y;
vec3 root = iPos;
float gust = gustAt(root.xz);
float ph = aux.x * 6.283 + root.x * 1.7 + root.z * 1.3;
vec2 bend = uWind.xy * (0.05 + gust * 0.42) * uWind.z;
bend += vec2(sin(uTime * 2.1 + ph), cos(uTime * 1.7 + ph * 1.3)) * 0.035 * (0.4 + gust);
vec2 pd = root.xz - uPlayer.xz; float pl = length(pd);
float push = (1.0 - smoothstep(0.15, 0.85, pl)) * step(abs(root.y - uPlayer.y), 1.2);
bend += normalize(pd + 1e-4) * push * 0.55;
float k = bt * bt * bh;
lp.xz += bend * k * 1.6;
lp.y -= (length(bend) * 0.7 + push * 0.35) * k;
vec3 transformed = lp + root;
{
  vec2 gxz = root.xz;
  vec3 ground = mix(texture2D(tGrass, gxz * 0.21).rgb, texture2D(tGrass, gxz * 0.057 + 0.5).rgb, 0.35) * grassMacro(gxz, uNoiseTex);
  float occl = texture2D(tOcc, gxz / uWorldSize + 0.5).r;
  vec3 tip = mix(ground * 1.5, uTipColor * iTint.rgb, 0.55);
  tip = mix(tip, tip * vec3(1.12, 1.1, 0.9), gust * 0.5);
  vGCol = mix(ground * 0.72, tip, smoothstep(0.0, 0.95, bt)) * mix(1.0, occl, 0.9 - bt * 0.35) * iTint.a;
}`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGCol;')
      .replace('#include <map_fragment>', 'diffuseColor.rgb = vGCol;')
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
  };
  mat.customProgramCacheKey = () => 'grass';
  return mat;
}

/** 0..1 how much grass grows at a spot. */
export function grassAmount(x: number, z: number): number {
  const y = heightAt(x, z);
  const lvl = y > 2.2 ? WATER_UP : WATER;
  if (y < lvl + 0.22) return 0;
  let a = 1;
  a *= 1 - smoothstep(0.12, 0.7, pathAt(x, z));
  a *= 1 - smoothstep(0.3, 0.6, soilAt(x, z));
  a *= 1 - smoothstep(0.42, 0.62, slopeAt(x, z));
  a *= smoothstep(lvl + 0.22, lvl + 0.5, y);
  a *= 1 - forestAt(x, z) * 0.55;
  if (isPlateau(x, z)) a *= 0.8;
  return clamp(a);
}

export class Grass {
  group = new THREE.Group();
  private chunks: THREE.Mesh[] = [];
  private counts: number[] = [];
  constructor(density = 24) {
    const mat = grassMaterial();
    const rng = new Rng(2024);
    const variants = [tuftGeometry(rng), tuftGeometry(rng), tuftGeometry(rng)];
    const step = 1 / Math.sqrt(density);
    const R = 58;
    for (let cz = -R; cz < R; cz += CHUNK) {
      for (let cx = -R; cx < R; cx += CHUNK) {
        const pos: number[] = [], rot: number[] = [], tint: number[] = [];
        let minY = 1e9, maxY = -1e9;
        for (let z = cz; z < cz + CHUNK; z += step) {
          for (let x = cx; x < cx + CHUNK; x += step) {
            const px = x + rng.range(0, step), pz = z + rng.range(0, step);
            const amt = grassAmount(px, pz);
            if (amt <= 0.02 || rng.next() > amt) continue;
            const y = heightAt(px, pz);
            const forest = forestAt(px, pz);
            // height: lawn in the village, taller in meadow & stream banks, clumpy variation
            const clump = fbm2(px * 0.35, pz * 0.35, 2, 7);
            const dVillage = Math.hypot(px - SPOT.plaza.x, pz - SPOT.plaza.y);
            const meadow = smoothstep(26, 32, px) * smoothstep(24, 18, pz);
            let h = 0.3 + clump * 0.2 + smoothstep(8, 26, dVillage) * 0.08 + meadow * 0.14;
            h *= 0.55 + amt * 0.45;
            h *= 1 - forest * 0.25;
            const a = rng.range(0, Math.PI * 2);
            pos.push(px, y - 0.02, pz);
            rot.push(Math.cos(a), Math.sin(a), rng.range(0.85, 1.25), h * rng.range(0.8, 1.2));
            // tip tint: yellow-green ↔ blue-green, occasional straw
            const t = rng.next();
            const straw = rng.chance(0.06) ? 1 : 0;
            tint.push(0.9 + t * 0.25 + straw * 0.25, 0.95 + t * 0.12 + straw * 0.05, 0.75 + (1 - t) * 0.35 - straw * 0.2, 1 - forest * 0.22);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
          }
        }
        const n = pos.length / 3;
        if (n === 0) continue;
        // shuffle so lower quality settings can simply draw fewer instances
        const order = Array.from({ length: n }, (_, i) => i);
        for (let i = n - 1; i > 0; i--) {
          const j = Math.floor(rng.next() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
        const iPos = new Float32Array(n * 3), iRot = new Float32Array(n * 4), iTint = new Float32Array(n * 4);
        order.forEach((src, dst) => {
          iPos.set(pos.slice(src * 3, src * 3 + 3), dst * 3);
          iRot.set(rot.slice(src * 4, src * 4 + 4), dst * 4);
          iTint.set(tint.slice(src * 4, src * 4 + 4), dst * 4);
        });
        const base = variants[this.chunks.length % variants.length];
        const g = new THREE.InstancedBufferGeometry();
        g.index = base.index;
        g.setAttribute('position', base.attributes.position);
        g.setAttribute('uv', base.attributes.uv);
        g.setAttribute('normal', base.attributes.normal);
        g.setAttribute('aux', base.attributes.aux);
        g.setAttribute('iPos', new THREE.InstancedBufferAttribute(iPos, 3));
        g.setAttribute('iRot', new THREE.InstancedBufferAttribute(iRot, 4));
        g.setAttribute('iTint', new THREE.InstancedBufferAttribute(iTint, 4));
        g.instanceCount = n;
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx + CHUNK / 2, (minY + maxY) / 2, cz + CHUNK / 2), CHUNK * 0.75 + (maxY - minY) / 2 + 1);
        const mesh = new THREE.Mesh(g, mat);
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        this.group.add(mesh);
        this.chunks.push(mesh);
        this.counts.push(n);
      }
    }
    this.group.name = 'grass';
  }
  setDensity(f: number) {
    this.chunks.forEach((m, i) => ((m.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.max(1, Math.floor(this.counts[i] * f))));
  }
  get total() {
    return this.counts.reduce((a, b) => a + b, 0);
  }
}
