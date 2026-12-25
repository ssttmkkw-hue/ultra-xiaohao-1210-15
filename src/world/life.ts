// Ambient life rendered as GPU-animated instanced sprites: butterflies, drifting leaves & petals,
// sunlit dust motes, fireflies, chimney smoke, waterfall mist, sun shafts and fish under the water.
// Everything loops procedurally in the vertex shader, so thousands of little motions cost almost nothing.
import * as THREE from 'three';
import { textures, plantUV } from '../art/textures';
import { G } from '../art/materials';
import { SUN_DIR } from '../art/style';
import { Rng } from '../core/noise';
import { WATER, heightAt, waterDepthAt, lakeDistance } from './layout';

function quadGeo(): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
function inst(g: THREE.InstancedBufferGeometry, name: string, data: number[], size: number) {
  g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(data), size));
}
const COMMON = /* glsl */ `
uniform float uTime; uniform vec4 uWind; uniform float uRestore; uniform float uNight; uniform vec3 uDayTint;
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
`;
function mesh(g: THREE.InstancedBufferGeometry, mat: THREE.ShaderMaterial, count: number, order = 8): THREE.Mesh {
  g.instanceCount = count;
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = order;
  return m;
}

// ---------------------------------------------------------------- butterflies

export function buildButterflies(spots: Array<[number, number, number]>, max = 70): THREE.Mesh {
  const rng = new Rng(5);
  const g = new THREE.InstancedBufferGeometry();
  // two wing quads hinged on the body line (x = 0); aSide tells which wing
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.5, 1, 0, -0.5, 1, 0, 0.5, 0, 0, 0.5, 0, 0, -0.5, -1, 0, -0.5, -1, 0, 0.5, 0, 0, 0.5], 3));
  const [u0, v0, u1, v1] = plantUV('wing');
  g.setAttribute('uv', new THREE.Float32BufferAttribute([u0, v0, u1, v0, u1, v1, u0, v1, u0, v0, u1, v0, u1, v1, u0, v1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6]);
  const home: number[] = [], par: number[] = [], col: number[] = [];
  const tints = [[1, 0.95, 0.75], [1, 0.75, 0.3], [0.65, 0.8, 1.0], [1, 1, 1], [1.0, 0.6, 0.7], [0.8, 0.7, 1.0]];
  const n = Math.min(max, spots.length);
  for (let i = 0; i < n; i++) {
    const s = spots[Math.floor(rng.next() * spots.length)];
    home.push(s[0], s[1], s[2]);
    par.push(rng.next() * 100, rng.range(0.6, 1.2), rng.range(0.11, 0.17), rng.range(1.0, 2.4));
    const t = rng.pick(tints);
    col.push(t[0], t[1], t[2]);
  }
  inst(g, 'iHome', home, 3);
  inst(g, 'iPar', par, 4);
  inst(g, 'iCol', col, 3);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...G, tMap: { value: textures().plants } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
attribute vec3 iHome; attribute vec4 iPar; attribute vec3 iCol;
varying vec2 vUv; varying vec3 vCol;
${COMMON}
vec3 path(float t, float ph, float r) {
  return vec3(sin(t * 0.7 + ph) * r + sin(t * 1.9 + ph * 2.0) * 0.35, sin(t * 1.3 + ph * 3.0) * 0.28 + sin(t * 3.1 + ph) * 0.1, cos(t * 0.53 + ph * 1.7) * r + cos(t * 2.3 + ph) * 0.35);
}
void main() {
  vUv = uv; vCol = iCol * uDayTint;
  float t = uTime * iPar.y + iPar.x;
  // rest on a flower now and then
  float rest = smoothstep(0.75, 0.85, sin(t * 0.21 + iPar.x) * 0.5 + 0.5);
  vec3 c = iHome + mix(path(t, iPar.x, iPar.w), vec3(0.0, -0.32, 0.0), rest);
  vec3 ahead = iHome + mix(path(t + 0.15, iPar.x, iPar.w), vec3(0.02, -0.32, 0.0), rest);
  vec3 fwd = normalize(vec3(ahead.x - c.x, 0.0, ahead.z - c.z) + vec3(1e-4, 0.0, 0.0));
  vec3 right = vec3(fwd.z, 0.0, -fwd.x);
  float flap = sin(uTime * mix(26.0, 5.0, rest) + iPar.x * 7.0) * mix(1.05, 0.5, rest) + 0.35;
  float side = sign(position.x);
  vec3 lp = vec3(abs(position.x) * cos(flap) * side, abs(position.x) * sin(flap), position.z) * iPar.z * (1.0 - uNight);
  vec3 wp = c + right * lp.x + vec3(0.0, lp.y, 0.0) + fwd * lp.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform sampler2D tMap; varying vec2 vUv; varying vec3 vCol;
void main() { vec4 t = texture2D(tMap, vUv); if (t.a < 0.4) discard; gl_FragColor = vec4(t.rgb * vCol * 1.15, 1.0); }`,
  });
  return mesh(g, mat, n, 2);
}

// ---------------------------------------------------------------- falling leaves & petals

export function buildFallingLeaves(canopies: Array<[number, number, number, number]>, petalSpots: Array<[number, number, number, number]>): THREE.Mesh {
  const rng = new Rng(8);
  const g = quadGeo();
  const org: number[] = [], par: number[] = [], col: number[] = [], uvr: number[] = [];
  const add = (c: [number, number, number, number], kind: 'leafAutumn' | 'leafGreen' | 'petal', tint: number[]) => {
    const a = rng.range(0, 6.28), d = Math.sqrt(rng.next()) * c[3] * 0.8;
    org.push(c[0] + Math.cos(a) * d, c[1], c[2] + Math.sin(a) * d);
    par.push(rng.next(), rng.range(7, 13), kind === 'petal' ? rng.range(0.07, 0.1) : rng.range(0.12, 0.17), c[1] - heightAt(c[0], c[2]));
    col.push(tint[0], tint[1], tint[2]);
    const r = plantUV(kind);
    uvr.push(r[0], r[1], r[2] - r[0], r[3] - r[1]);
  };
  let count = 0;
  for (const c of canopies) {
    if (rng.next() > 0.3) continue;
    const n = rng.int(1, 2);
    for (let i = 0; i < n; i++) { add(c, rng.chance(0.5) ? 'leafAutumn' : 'leafGreen', [1, 1, 1]); count++; }
  }
  for (const c of petalSpots) for (let i = 0; i < 9; i++) { add(c, 'petal', [1.05, 0.95, 1.0]); count++; }
  inst(g, 'iOrg', org, 3);
  inst(g, 'iPar', par, 4);
  inst(g, 'iCol', col, 3);
  inst(g, 'iUv', uvr, 4);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...G, tMap: { value: textures().plants } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
attribute vec3 iOrg; attribute vec4 iPar; attribute vec3 iCol; attribute vec4 iUv;
varying vec2 vUv; varying vec3 vCol; varying float vFade;
${COMMON}
void main() {
  float life = fract(uTime / iPar.y + iPar.x);
  float cyc = floor(uTime / iPar.y + iPar.x);
  float rnd = h11(cyc * 17.0 + iPar.x * 91.0);
  // only some cycles actually drop a leaf → irregular, natural rhythm
  float isOn = step(0.45, rnd);
  float fall = iPar.w + 0.3;
  vec3 p = iOrg;
  p.y -= life * fall;
  float sw = uTime * 1.6 + iPar.x * 40.0;
  p.x += sin(sw) * 0.45 + uWind.x * life * 2.6 * uWind.z + (rnd - 0.5) * 2.0;
  p.z += cos(sw * 0.8) * 0.45 + uWind.y * life * 2.6 * uWind.z;
  vFade = isOn * smoothstep(0.0, 0.08, life) * smoothstep(1.0, 0.9, life);
  // tumble
  float a = sw * 1.7, b = sw * 1.1;
  vec3 ax = normalize(vec3(cos(a), 0.6 * sin(b), sin(a)));
  vec3 ay = normalize(cross(ax, vec3(sin(b), cos(b), 0.3)));
  vec3 wp = p + (ax * position.x + ay * position.y) * iPar.z;
  vUv = iUv.xy + uv * iUv.zw; vCol = iCol * uDayTint;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform sampler2D tMap; varying vec2 vUv; varying vec3 vCol; varying float vFade;
void main() { vec4 t = texture2D(tMap, vUv); if (t.a * vFade < 0.4) discard; gl_FragColor = vec4(t.rgb * vCol, 1.0); }`,
  });
  return mesh(g, mat, count, 2);
}

// ---------------------------------------------------------------- motes + fireflies (wrap around the camera focus)

export function buildMotes(count = 160): THREE.Mesh {
  const rng = new Rng(3);
  const g = quadGeo();
  const seed: number[] = [];
  for (let i = 0; i < count; i++) seed.push(rng.next(), rng.next(), rng.next(), rng.next());
  inst(g, 'iSeed', seed, 4);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...G, tMap: { value: textures().particle }, uFocus: { value: new THREE.Vector3() }, uAmount: { value: 1 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
attribute vec4 iSeed; uniform vec3 uFocus; uniform float uAmount;
varying vec2 vUv; varying vec4 vCol;
${COMMON}
void main() {
  vec3 box = vec3(34.0, 5.0, 24.0);
  vec3 drift = vec3(uWind.x * 0.25, 0.04, uWind.y * 0.25) * uTime;
  vec3 p = iSeed.xyz * box + drift + vec3(sin(uTime * 0.4 + iSeed.w * 30.0), sin(uTime * 0.31 + iSeed.x * 20.0) * 0.5, cos(uTime * 0.37 + iSeed.y * 25.0)) * 0.5;
  p = mod(p - uFocus + box * 0.5, box) - box * 0.5 + uFocus;
  p.y = uFocus.y + 0.3 + mod(p.y - uFocus.y, box.y);
  // fireflies: a fraction of the motes turn into warm-green wandering lights when the world is restored
  float fly = max(step(0.72, iSeed.w) * uRestore, step(0.55, iSeed.w) * uNight);
  float tw = 0.5 + 0.5 * sin(uTime * (1.5 + iSeed.w * 3.0) + iSeed.x * 50.0);
  float size = mix(0.045 + iSeed.w * 0.05, 0.22, fly);
  vec3 col = mix(vec3(1.0, 0.95, 0.8) * (0.25 + tw * 0.55) * (1.0 - uNight * 0.75), vec3(0.75, 1.0, 0.45) * (0.8 + tw * 2.2), fly);
  vCol = vec4(col, uAmount);
  vUv = uv;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 wp = p + (right * position.x + up * position.y) * size;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform sampler2D tMap; varying vec2 vUv; varying vec4 vCol;
void main() { float a = texture2D(tMap, vUv).a; gl_FragColor = vec4(vCol.rgb * a * vCol.a, 1.0); }`,
  });
  return mesh(g, mat, count, 9);
}

// ---------------------------------------------------------------- smoke & mist

export interface PuffSource {
  pos: THREE.Vector3;
  kind: 'smoke' | 'mist' | 'steam';
}
export function buildPuffs(sources: PuffSource[]): THREE.Mesh {
  const rng = new Rng(21);
  const g = quadGeo();
  const org: number[] = [], par: number[] = [], kind: number[] = [];
  let n = 0;
  for (const s of sources) {
    const per = s.kind === 'mist' ? 26 : 9;
    for (let i = 0; i < per; i++) {
      org.push(s.pos.x, s.pos.y, s.pos.z);
      par.push(i / per + rng.range(0, 0.05), s.kind === 'mist' ? rng.range(2.2, 3.4) : rng.range(5, 7), rng.next(), rng.next());
      kind.push(s.kind === 'smoke' ? 0 : s.kind === 'mist' ? 1 : 2);
      n++;
    }
  }
  inst(g, 'iOrg', org, 3);
  inst(g, 'iPar', par, 4);
  inst(g, 'iKind', kind, 1);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...G, tMap: { value: textures().smoke } },
    transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
attribute vec3 iOrg; attribute vec4 iPar; attribute float iKind;
varying vec2 vUv; varying vec4 vCol;
${COMMON}
void main() {
  float life = fract(uTime / iPar.y + iPar.x);
  vec3 p = iOrg; float size; float alpha; vec3 col;
  if (iKind < 0.5) {
    // chimney smoke: rises, widens, leans with the wind
    p.y += life * 3.4;
    p.x += uWind.x * life * life * 2.4 + sin(life * 6.0 + iPar.z * 10.0) * 0.18;
    p.z += uWind.y * life * life * 2.4 + cos(life * 5.0 + iPar.w * 10.0) * 0.18;
    size = 0.35 + life * 1.5;
    alpha = smoothstep(0.0, 0.1, life) * (1.0 - life) * 0.38;
    col = mix(vec3(0.62, 0.6, 0.6), vec3(0.95, 0.95, 1.0), life);
  } else if (iKind < 1.5) {
    // waterfall mist: billows outward low over the pool
    float a = iPar.z * 6.283;
    p.x += cos(a) * life * 2.6; p.z += abs(sin(a)) * life * 2.8 + 0.3; p.y += sin(life * 3.14159) * (0.5 + iPar.w * 1.2);
    size = 0.9 + life * 2.4;
    alpha = smoothstep(0.0, 0.15, life) * (1.0 - life) * (0.3 + uRestore * 0.15);
    col = vec3(1.0, 1.05, 1.08);
  } else {
    p.y += life * 1.2; p.x += sin(life * 5.0 + iPar.z * 9.0) * 0.1;
    size = 0.2 + life * 0.5; alpha = (1.0 - life) * 0.25 * smoothstep(0.0, 0.2, life); col = vec3(1.0);
  }
  vCol = vec4(col * uDayTint, alpha);
  float rot = iPar.z * 6.283 + life * (iPar.w - 0.5) * 2.0;
  vec2 q = vec2(position.x * cos(rot) - position.y * sin(rot), position.x * sin(rot) + position.y * cos(rot));
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * vec4(p + (right * q.x + up * q.y) * size, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform sampler2D tMap; varying vec2 vUv; varying vec4 vCol;
void main() { float a = texture2D(tMap, vUv).a * vCol.a; gl_FragColor = vec4(vCol.rgb, a); }`,
  });
  return mesh(g, mat, n, 7);
}

// ---------------------------------------------------------------- sun shafts

/** Soft additive light shafts slanting along the sun direction through gaps in the canopy. */
export function buildSunShafts(spots: Array<[number, number, number, number]>): THREE.Mesh {
  const rng = new Rng(13);
  const g = quadGeo();
  const org: number[] = [], par: number[] = [];
  for (const [x, y, z, w] of spots) {
    for (let k = 0; k < 3; k++) {
      org.push(x + rng.range(-0.8, 0.8), y, z + rng.range(-0.8, 0.8));
      par.push(w * rng.range(0.5, 1.1), rng.range(7, 11), rng.next(), rng.range(0.5, 1));
    }
  }
  inst(g, 'iOrg', org, 3);
  inst(g, 'iPar', par, 4);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...G, uSun: { value: SUN_DIR.clone() }, uStrength: { value: 1 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
attribute vec3 iOrg; attribute vec4 iPar; uniform vec3 uSun;
varying vec2 vUv; varying float vA;
${COMMON}
void main() {
  // quad spans from the ground point up toward the sun; width axis faces the camera
  vec3 axis = normalize(uSun);
  vec3 toCam = normalize(cameraPosition - iOrg);
  vec3 side = normalize(cross(axis, toCam));
  vec3 wp = iOrg + axis * (position.y + 0.5) * iPar.y + side * position.x * iPar.x * (0.7 + (position.y + 0.5) * 0.6);
  vUv = uv;
  vA = iPar.w * (0.55 + 0.45 * sin(uTime * 0.5 + iPar.z * 20.0));
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`,
    fragmentShader: /* glsl */ `
varying vec2 vUv; varying float vA; uniform float uStrength; uniform float uRestore; uniform float uNight; uniform vec3 uDayTint;
void main() {
  float edge = smoothstep(0.0, 0.5, vUv.x) * smoothstep(1.0, 0.5, vUv.x);
  float len = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.35, vUv.y);
  float a = edge * edge * len * vA * 0.11 * uStrength * (1.0 + uRestore * 0.6);
  gl_FragColor = vec4(mix(vec3(1.0, 0.92, 0.7) * uDayTint, vec3(0.34, 0.46, 0.7), uNight) * a, 1.0);
}`,
  });
  return mesh(g, mat, org.length / 3, 9);
}

// ---------------------------------------------------------------- fish

export function buildFish(count = 22): THREE.Mesh {
  const rng = new Rng(31);
  const g = new THREE.InstancedBufferGeometry();
  // simple tapered body strip seen from above (5 segments) – wiggles in the shader
  const P: number[] = [], I: number[] = [];
  const prof = [0.0, 0.42, 0.5, 0.36, 0.16, 0.5];
  for (let i = 0; i < 6; i++) { const x = i / 5 - 0.5; P.push(x, 0, -prof[i] * 0.28, x, 0, prof[i] * 0.28); }
  for (let i = 0; i < 5; i++) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  const home: number[] = [], par: number[] = [];
  let n = 0, guard = 0;
  while (n < count && guard++ < 4000) {
    const x = rng.range(14, 46), z = rng.range(-20, 50);
    if (waterDepthAt(x, z) < 0.7) continue;
    const r = rng.range(0.8, 2.2);
    let ok = true;
    for (let k = 0; k < 8; k++) if (waterDepthAt(x + Math.cos(k * 0.785) * r, z + Math.sin(k * 0.785) * r) < 0.45) ok = false;
    if (!ok) continue;
    home.push(x, WATER - rng.range(0.25, 0.5), z);
    par.push(rng.next() * 100, r, rng.range(0.3, 0.55) * rng.sign(), rng.range(0.3, 0.5));
    n++;
  }
  void lakeDistance;
  inst(g, 'iHome', home, 3);
  inst(g, 'iPar', par, 4);
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...G },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
attribute vec3 iHome; attribute vec4 iPar; varying float vX;
${COMMON}
void main() {
  float t = uTime * iPar.z + iPar.x;
  // lazy lemniscate-ish loop with pauses
  float tt = t + sin(t * 0.7) * 0.8;
  vec3 c = iHome + vec3(cos(tt) * iPar.y, 0.0, sin(tt * 1.0) * cos(tt * 0.5) * iPar.y);
  vec3 c2 = iHome + vec3(cos(tt + 0.05) * iPar.y, 0.0, sin(tt + 0.05) * cos((tt + 0.05) * 0.5) * iPar.y);
  vec3 fwd = normalize(c2 - c + vec3(1e-4, 0.0, 0.0)) * sign(iPar.z);
  vec3 right = vec3(fwd.z, 0.0, -fwd.x);
  float wig = sin(uTime * 7.0 + iPar.x - position.x * 4.0) * (0.5 - position.x) * 0.16;
  vec3 wp = c + (fwd * -position.x + right * (position.z + wig)) * iPar.w * 1.4;
  vX = position.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`,
    fragmentShader: /* glsl */ `
varying float vX; uniform vec3 uDayTint;
void main() { gl_FragColor = vec4(vec3(0.05, 0.11, 0.12) * uDayTint, 0.55 - vX * 0.2); }`,
  });
  return mesh(g, mat, n, 1);
}
