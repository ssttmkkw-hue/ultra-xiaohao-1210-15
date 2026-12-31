// Terrain mesh + splat shader. One continuous sculpted surface: meadow grass, worn dirt paths,
// forest litter, garden soil, rocky cliffs (triplanar) and wet sand/pebbles that continue under water.
import * as THREE from 'three';
import { textures } from '../art/textures';
import { G, BUMP_GLSL } from '../art/materials';
import { PAL } from '../art/style';
import { SIZE, HALF, HRES, HN, CN, WATER, WATER_UP, heightGrid, controlFields, CRES } from './layout';
import { clamp, smoothstep } from '../core/noise';

/** Shared GLSL: macro colour variation of grass so blades and ground match exactly. */
export const GRASS_GLSL = /* glsl */ `
vec3 grassMacro(vec2 xz, sampler2D nz) {
  float a = texture2D(nz, xz * 0.021).r;
  float b = texture2D(nz, xz * 0.063 + 0.31).g;
  float c = texture2D(nz, xz * 0.23).r;
  vec3 col = mix(vec3(0.80, 0.93, 0.86), vec3(1.16, 1.10, 0.84), smoothstep(0.3, 0.72, a));
  col = mix(col, vec3(0.74, 0.9, 0.82), smoothstep(0.55, 0.8, b) * 0.6);
  col *= 0.92 + c * 0.16;
  return col * vec3(1.1, 0.96, 0.9);
}
`;

export const terrainUniforms = {
  tGrass: { value: null as THREE.Texture | null },
  tDirt: { value: null as THREE.Texture | null },
  tRock: { value: null as THREE.Texture | null },
  tSand: { value: null as THREE.Texture | null },
  tControl: { value: null as THREE.Texture | null },
  tOcc: { value: null as THREE.Texture | null },
  tCaustics: { value: null as THREE.Texture | null },
  uWorldSize: { value: SIZE },
  uWater: { value: new THREE.Vector2(WATER, WATER_UP) },
};

const occ = new Uint8Array(CN * CN).fill(255);
let occTex: THREE.DataTexture | null = null;

/** Darken the ground under an object (baked contact shadow). amount 0..1 */
export function stampOcclusion(x: number, z: number, radius: number, amount = 0.5, hard = 0.35) {
  const r = Math.ceil(radius / CRES) + 1;
  const ci = Math.round((x + HALF) / CRES), cj = Math.round((z + HALF) / CRES);
  for (let j = Math.max(0, cj - r); j <= Math.min(CN - 1, cj + r); j++)
    for (let i = Math.max(0, ci - r); i <= Math.min(CN - 1, ci + r); i++) {
      const d = Math.hypot(-HALF + (i + 0.5) * CRES - x, -HALF + (j + 0.5) * CRES - z) / radius;
      const k = 1 - amount * smoothstep(1, hard, d);
      const idx = j * CN + i;
      occ[idx] = Math.min(occ[idx], k * 255);
    }
  if (occTex) occTex.needsUpdate = true;
}
/** Rectangular footprint version (rotated box). */
export function stampOcclusionBox(x: number, z: number, hw: number, hd: number, rot: number, amount = 0.6, soft = 0.9) {
  const R = Math.hypot(hw, hd) + soft;
  const r = Math.ceil(R / CRES) + 1;
  const ci = Math.round((x + HALF) / CRES), cj = Math.round((z + HALF) / CRES);
  const c = Math.cos(rot), s = Math.sin(rot);
  for (let j = Math.max(0, cj - r); j <= Math.min(CN - 1, cj + r); j++)
    for (let i = Math.max(0, ci - r); i <= Math.min(CN - 1, ci + r); i++) {
      const dx = -HALF + (i + 0.5) * CRES - x, dz = -HALF + (j + 0.5) * CRES - z;
      const lx = Math.abs(dx * c - dz * s) - hw, lz = Math.abs(dx * s + dz * c) - hd;
      const d = Math.hypot(Math.max(lx, 0), Math.max(lz, 0)) + Math.min(Math.max(lx, lz), 0);
      const k = 1 - amount * smoothstep(soft, -0.1, d);
      const idx = j * CN + i;
      occ[idx] = Math.min(occ[idx], k * 255);
    }
  if (occTex) occTex.needsUpdate = true;
}

export function buildTerrain(): THREE.Mesh {
  const T = textures();
  const H = heightGrid();
  const P = new Float32Array(HN * HN * 3), N = new Float32Array(HN * HN * 3);
  for (let j = 0; j < HN; j++)
    for (let i = 0; i < HN; i++) {
      const k = (j * HN + i) * 3;
      P[k] = -HALF + i * HRES;
      P[k + 1] = H[j * HN + i];
      P[k + 2] = -HALF + j * HRES;
      const hl = H[j * HN + Math.max(0, i - 1)], hr = H[j * HN + Math.min(HN - 1, i + 1)];
      const hd = H[Math.max(0, j - 1) * HN + i], hu = H[Math.min(HN - 1, j + 1) * HN + i];
      const nx = hl - hr, nz = hd - hu, ny = 2 * HRES;
      const l = Math.hypot(nx, ny, nz);
      N[k] = nx / l; N[k + 1] = ny / l; N[k + 2] = nz / l;
    }
  const I = new Uint32Array((HN - 1) * (HN - 1) * 6);
  let o = 0;
  for (let j = 0; j < HN - 1; j++)
    for (let i = 0; i < HN - 1; i++) {
      const a = j * HN + i, b = a + 1, c = a + HN, d = c + 1;
      // alternate diagonal for a less directional triangulation
      if ((i + j) & 1) { I[o++] = a; I[o++] = c; I[o++] = b; I[o++] = b; I[o++] = c; I[o++] = d; }
      else { I[o++] = a; I[o++] = c; I[o++] = d; I[o++] = a; I[o++] = d; I[o++] = b; }
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geo.setIndex(new THREE.BufferAttribute(I, 1));

  // control texture
  const F = controlFields();
  const ctl = new Uint8Array(CN * CN * 4);
  for (let i = 0; i < CN * CN; i++) {
    ctl[i * 4] = clamp(F.fPath[i]) * 255;
    ctl[i * 4 + 1] = clamp(F.fForest[i]) * 255;
    ctl[i * 4 + 2] = clamp(F.fPaved[i]) * 255;
    ctl[i * 4 + 3] = clamp(F.fSoil[i]) * 255;
  }
  const ctlTex = new THREE.DataTexture(ctl, CN, CN, THREE.RGBAFormat);
  ctlTex.magFilter = ctlTex.minFilter = THREE.LinearFilter;
  ctlTex.needsUpdate = true;
  occTex = new THREE.DataTexture(occ, CN, CN, THREE.RedFormat);
  occTex.magFilter = occTex.minFilter = THREE.LinearFilter;
  occTex.needsUpdate = true;

  const U = terrainUniforms;
  U.tGrass.value = T.grass; U.tDirt.value = T.dirt; U.tRock.value = T.rock; U.tSand.value = T.sand;
  U.tControl.value = ctlTex; U.tOcc.value = occTex; U.tCaustics.value = T.caustics;

  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, envMapIntensity: 0.35 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, G);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNrm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos; varying vec3 vWNrm;
uniform sampler2D tGrass, tDirt, tRock, tSand, tControl, tOcc, tCaustics, uNoiseTex;
uniform float uWorldSize, uTime, uRestore; uniform vec2 uWater; uniform vec3 uSunDir;
${BUMP_GLSL}
${GRASS_GLSL}
float gSurfH = 0.5; float gWet = 0.0; float gCaust = 0.0; float gRough = 0.95;`,
      )
      .replace(
        '#include <map_fragment>',
        `{
  vec2 xz = vWPos.xz;
  vec2 cuv = xz / uWorldSize + 0.5;
  vec4 ctl = texture2D(tControl, cuv);
  float occl = texture2D(tOcc, cuv).r;
  vec4 nA = texture2D(uNoiseTex, xz * 0.043);
  vec4 nB = texture2D(uNoiseTex, xz * 0.37);
  vec3 wn = normalize(vWNrm);

  vec4 g = texture2D(tGrass, xz * 0.21);
  vec4 g2 = texture2D(tGrass, xz * 0.057 + 0.5);
  vec3 grass = mix(g.rgb, g2.rgb, 0.35) * grassMacro(xz, uNoiseTex);
  vec4 d = mix(texture2D(tDirt, xz * 0.29), texture2D(tDirt, xz.yx * 0.083 + 0.37), 0.45);
  vec4 s = texture2D(tSand, xz * 0.45);

  // forest floor: shaded moss + leaf litter
  float litter = smoothstep(0.42, 0.68, nB.g * 0.6 + nA.r * 0.5);
  vec3 forest = mix(grass * vec3(0.66, 0.78, 0.62), d.rgb * vec3(0.78, 0.66, 0.52), litter * 0.75);
  vec3 col = mix(grass, forest, ctl.g * 0.85);
  float h = mix(g.a, d.a, ctl.g * litter);

  // paths – dirt creeps between tufts using the height channels
  float pw = smoothstep(0.26, 0.6, ctl.r + (d.a - g.a) * 0.3 + (nB.r - 0.5) * 0.25);
  vec3 dirt = mix(vec3(dot(d.rgb, vec3(0.333))), d.rgb, 0.8) * mix(vec3(1.22, 1.2, 1.15), vec3(1.5, 1.45, 1.36), ctl.b);
  dirt = mix(dirt, dirt * vec3(0.9, 0.86, 0.8), smoothstep(0.5, 0.8, nA.g));
  col = mix(col, dirt, pw);
  h = mix(h, d.a, pw);

  // tilled soil with furrows
  float furrow = sin(xz.x * 9.0 + sin(xz.y * 1.3) * 0.6) * 0.5 + 0.5;
  vec3 soil = d.rgb * vec3(0.5, 0.42, 0.38) * (0.75 + furrow * 0.45);
  col = mix(col, soil, smoothstep(0.4, 0.7, ctl.a));
  h = mix(h, furrow * 0.7 + d.a * 0.3, smoothstep(0.4, 0.7, ctl.a));

  // rock where steep (triplanar)
  float slope = 1.0 - wn.y;
  vec3 tw = pow(abs(wn), vec3(5.0)); tw /= (tw.x + tw.y + tw.z);
  vec3 rp = vWPos * 0.33;
  vec4 r = texture2D(tRock, rp.zy) * tw.x + texture2D(tRock, rp.xz) * tw.y + texture2D(tRock, rp.xy) * tw.z;
  float rw = smoothstep(0.2, 0.36, slope + (r.a - 0.5) * 0.16 + (nB.r - 0.5) * 0.08);
  vec3 rock = r.rgb * mix(vec3(1.0, 0.97, 0.92), vec3(0.86, 0.9, 0.95), nA.g);
  // grass tufts cling to ledges
  rock = mix(rock, grass * 0.85, smoothstep(0.55, 0.75, nB.g) * smoothstep(0.5, 0.25, slope) * 0.8);
  col = mix(col, rock, rw);
  h = mix(h, r.a, rw);

  // shoreline: sand & pebbles, wet band, underwater algae
  // the upper water only exists along the plateau stream (x≈24, north of the falls); elsewhere high ground is dry
  float upper = step(2.2, vWPos.y) * step(abs(vWPos.x - 24.5), 7.5) * step(vWPos.z, -20.5);
  float level = upper > 0.5 ? uWater.y - smoothstep(4.5, 7.4, abs(vWPos.x - 24.5)) * 0.8 : (vWPos.y > 2.2 ? -100.0 : uWater.x);
  float rel = vWPos.y - level;
  float sw = smoothstep(0.42, 0.12, rel + (s.a - 0.5) * 0.3 + (nB.r - 0.5) * 0.2);
  vec3 sand = s.rgb * mix(vec3(1.0), vec3(0.8, 0.86, 0.82), smoothstep(0.0, -1.4, rel));
  sand = mix(sand, sand * vec3(0.55, 0.75, 0.6), smoothstep(-0.5, -2.2, rel) * 0.8);
  // the only low water in the west is the marsh: dark mud and moss instead of a pale beach
  sand = mix(sand, mix(d.rgb * vec3(0.62, 0.56, 0.42), grass * vec3(0.55, 0.66, 0.45), smoothstep(0.4, 0.7, nB.g)), smoothstep(-9.0, -13.0, xz.x));
  col = mix(col, mix(sand, rock * 0.85, rw * 0.6), sw);
  h = mix(h, s.a, sw);
  gWet = smoothstep(0.16, 0.02, rel) * sw;
  col *= 1.0 - gWet * 0.38;

  // caustics under water
  if (rel < 0.0) {
    vec2 cu = xz * 0.19;
    float c1 = texture2D(tCaustics, cu + vec2(uTime * 0.03, uTime * 0.017)).r;
    float c2 = texture2D(tCaustics, cu * 1.37 - vec2(uTime * 0.021, uTime * 0.034) + 0.4).r;
    gCaust = min(c1, c2) * 2.2 * smoothstep(0.0, -0.25, rel) * smoothstep(-3.0, -0.6, rel);
  }

  col *= mix(1.0, occl, 0.9);
  diffuseColor.rgb = col;
  gSurfH = h;
  gRough = mix(0.96, 0.9, pw);
  gRough = mix(gRough, 0.35, gWet * 0.8);
}`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gRough;')
      .replace(
        '#include <normal_fragment_maps>',
        `{
  vec2 dH = vec2(dFdx(gSurfH), dFdy(gSurfH)) * 2.0;
  normal = perturbBump(-vViewPosition, normal, dH, faceDirection);
}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += diffuseColor.rgb * gCaust * vec3(1.0, 0.98, 0.85) * 0.9;`,
      );
  };
  mat.customProgramCacheKey = () => 'terrain';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = 'terrain';
  mesh.frustumCulled = false;
  return mesh;
}
