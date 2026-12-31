// Water: PBR surface with depth-based colour/opacity (from the terrain height texture), flow-mapped
// normals, shoreline foam, flow streaks, interactive ripple rings and sky reflections. Plus the waterfall.
import * as THREE from 'three';
import { textures } from '../art/textures';
import { G } from '../art/materials';
import { PAL } from '../art/style';
import { SIZE, HALF, HN, CN, WATER, WATER_UP, heightGrid, controlFields } from './layout';

const MAX_RIPPLES = 14;
const ripples: THREE.Vector4[] = Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4(0, 0, -100, 0));
let rippleIdx = 0;

/** Spawn an expanding ring on any water surface at world xz. */
export function addRipple(x: number, z: number, strength = 1) {
  ripples[rippleIdx].set(x, z, G.uTime.value, strength);
  rippleIdx = (rippleIdx + 1) % MAX_RIPPLES;
}

let shared: { tHeight: THREE.DataTexture; tFlow: THREE.DataTexture } | null = null;
function sharedTextures() {
  if (shared) return shared;
  const H = heightGrid();
  const hd = new Uint16Array(HN * HN);
  for (let i = 0; i < HN * HN; i++) hd[i] = THREE.DataUtils.toHalfFloat(H[i]);
  const tHeight = new THREE.DataTexture(hd, HN, HN, THREE.RedFormat, THREE.HalfFloatType);
  tHeight.minFilter = tHeight.magFilter = THREE.LinearFilter;
  tHeight.needsUpdate = true;
  const F = controlFields();
  const fd = new Uint16Array(CN * CN * 2);
  for (let i = 0; i < CN * CN; i++) { fd[i * 2] = THREE.DataUtils.toHalfFloat(F.fFlowX[i]); fd[i * 2 + 1] = THREE.DataUtils.toHalfFloat(F.fFlowZ[i]); }
  const tFlow = new THREE.DataTexture(fd, CN, CN, THREE.RGFormat, THREE.HalfFloatType);
  tFlow.minFilter = tFlow.magFilter = THREE.LinearFilter;
  tFlow.needsUpdate = true;
  shared = { tHeight, tFlow };
  return shared;
}

export interface WaterOpts {
  level: number;
  /** constant depth instead of sampling the terrain (ponds in props) */
  flatDepth?: number;
  shallow?: number;
  deep?: number;
  flowScale?: number;
  clarity?: number;
  /** strength of the lapping white edge */
  foam?: number;
}

export function waterMaterial(o: WaterOpts): THREE.MeshStandardMaterial {
  const T = textures();
  const S = sharedTextures();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, metalness: 0, transparent: true, depthWrite: false, envMapIntensity: 1.0 });
  const u = {
    tHeight: { value: S.tHeight }, tFlow: { value: S.tFlow }, tWaterN: { value: T.waterN },
    uLevel: { value: o.level }, uFlat: { value: o.flatDepth ?? 0 }, uWorldSize: { value: SIZE }, uHN: { value: HN },
    uShallow: { value: new THREE.Color(o.shallow ?? PAL.waterShallow) }, uDeep: { value: new THREE.Color(o.deep ?? PAL.waterDeep) },
    uRipples: { value: ripples }, uFlowScale: { value: o.flowScale ?? 1 }, uClarity: { value: o.clarity ?? 1 },
    uGlow: { value: 0 }, uFoam: { value: o.foam ?? 1 },
  };
  mat.userData.u = u;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, G);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos;
uniform sampler2D tHeight, tFlow, tWaterN, uNoiseTex;
uniform float uLevel, uFlat, uWorldSize, uHN, uTime, uFlowScale, uClarity, uRestore, uGlow, uFoam;
uniform vec3 uShallow, uDeep;
uniform vec4 uRipples[${MAX_RIPPLES}];
vec3 gWN = vec3(0.0, 1.0, 0.0); float gFoam = 0.0;`,
      )
      .replace(
        '#include <map_fragment>',
        `{
  vec2 xz = vWPos.xz;
  vec2 n01 = xz / uWorldSize + 0.5;
  float gh = texture2D(tHeight, (n01 * (uHN - 1.0) + 0.5) / uHN).r;
  float depth = uFlat > 0.0 ? uFlat : uLevel - gh;
  if (depth < 0.004) discard;
  vec2 flow = uFlat > 0.0 ? vec2(0.0) : texture2D(tFlow, n01).rg * uFlowScale;
  float fs = length(flow);

  // flow-mapped normals (two phases cross-faded) + still-water ripples
  float ph0 = fract(uTime * 0.22), ph1 = fract(uTime * 0.22 + 0.5);
  vec2 nA = texture2D(tWaterN, xz * 0.21 - flow * ph0 * 1.5).xy - 0.5;
  vec2 nB = texture2D(tWaterN, xz * 0.21 - flow * ph1 * 1.5 + 0.41).xy - 0.5;
  vec2 slope = mix(nA, nB, abs(ph0 * 2.0 - 1.0)) * (0.35 + fs * 1.1);
  slope += (texture2D(tWaterN, xz * 0.085 + vec2(uTime * 0.011, uTime * 0.007)).xy - 0.5) * 0.4;
  slope += (texture2D(tWaterN, xz * 0.33 - vec2(uTime * 0.021, -uTime * 0.016)).xy - 0.5) * 0.3;

  // interactive ripple rings
  float ring = 0.0;
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec4 r = uRipples[i];
    float age = uTime - r.z;
    if (age > 0.0 && age < 2.6) {
      vec2 d = xz - r.xy; float dist = length(d);
      float rd = dist - age * 1.25;
      float env = exp(-rd * rd * 14.0) * (1.0 - age / 2.6) * r.w * smoothstep(0.0, 0.2, dist);
      slope += normalize(d + 1e-4) * sin(rd * 16.0) * env * 0.55;
      ring += env * smoothstep(0.3, 1.0, sin(rd * 16.0 + 1.0));
    }
  }
  gWN = normalize(vec3(-slope.x * 1.5, 1.0, -slope.y * 1.5));

  // colour by depth
  float tr = exp(-depth * 1.35 / uClarity);
  vec3 wc = mix(uDeep, uShallow, tr);
  wc = mix(wc, wc * vec3(1.05, 1.12, 1.1) + vec3(0.0, 0.05, 0.05), uRestore * 0.5);

  // foam: lapping shoreline + streaks where the current is fast
  float fn = texture2D(uNoiseTex, xz * 0.31 - flow * uTime * 0.25).r;
  float fn2 = texture2D(uNoiseTex, xz * 0.9 + vec2(uTime * 0.02)).a;
  float lap = sin(uTime * 1.1 + xz.x * 1.9 + xz.y * 1.4) * 0.025;
  float shore = smoothstep(0.13 + fn * 0.1 + lap, 0.02 + lap, depth) * (0.55 + fn2 * 0.45) * uFoam;
  // streaks stretched along the current
  vec2 fd = fs > 1e-3 ? flow / fs : vec2(0.0, 1.0);
  // (flow-advected noise, blurred along the current: no dependence on absolute position, so the
  //  streaks never shear into zig-zags where the flow direction turns)
  vec2 sU0 = xz * 0.4 - flow * ph0 * 2.0, sU1 = xz * 0.4 - flow * ph1 * 2.0 + 0.37;
  float s0 = 0.0, s1 = 0.0;
  for (int k = -2; k <= 2; k++) {
    vec2 o = fd * float(k) * 0.045;
    s0 += texture2D(uNoiseTex, sU0 + o).r;
    s1 += texture2D(uNoiseTex, sU1 + o).r;
  }
  float sA = mix(s0, s1, abs(ph0 * 2.0 - 1.0)) * 0.2;
  float streak = smoothstep(0.57, 0.68, sA) * smoothstep(0.3, 1.2, fs) * 0.5;
  gFoam = clamp(shore + streak + ring * 0.7, 0.0, 1.0);

  diffuseColor.rgb = mix(wc, vec3(0.93, 0.97, 0.98), gFoam);
  float a = 1.0 - tr * 0.9;
  diffuseColor.a = clamp(a + gFoam * 0.8, 0.0, 1.0) * smoothstep(0.0, 0.035, depth);
}`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.09, 0.85, gFoam);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gWN, 0.0)).xyz);')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(0.35, 1.0, 0.85) * uGlow * (0.25 + gFoam * 0.5);`,
      )
      .replace(
        '#include <opaque_fragment>',
        `// keep bright sun glints visible even where the water is almost clear
float specLum = dot(reflectedLight.directSpecular + reflectedLight.indirectSpecular, vec3(0.333));
diffuseColor.a = clamp(diffuseColor.a + specLum * 0.8, 0.0, 1.0);
#include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => 'water';
  return mat;
}

export function buildWater(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'water';
  const plane = (x0: number, x1: number, z0: number, z1: number, level: number, mat: THREE.Material) => {
    const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 1, 1).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat);
    m.position.set((x0 + x1) / 2, level, (z0 + z1) / 2);
    m.receiveShadow = true;
    m.renderOrder = 5;
    g.add(m);
    return m;
  };
  plane(10, 56, -27, 58, WATER, waterMaterial({ level: WATER }));
  plane(-40, -10, 24, 53, WATER, waterMaterial({ level: WATER, shallow: 0x7fa07a, deep: 0x1d4a44, clarity: 0.55, foam: 0.35 })); // the marsh: green, tea-dark
  plane(18, 29.6, -64, -21.5, WATER_UP, waterMaterial({ level: WATER_UP, flowScale: 1.4 }));
  return g;
}

/** Waterfall sheet from the plateau lip down into the pool. */
export function buildWaterfall(x: number, zTop: number, zBottom: number, width: number): THREE.Mesh {
  const T = textures();
  const segs = 14, cols = 6;
  const P: number[] = [], U: number[] = [], I: number[] = [];
  const top = WATER_UP, bot = WATER - 0.05;
  for (let j = 0; j <= segs; j++) {
    const t = j / segs;
    // lip then free fall
    const z = zTop + (zBottom - zTop) * Math.pow(t, 0.55);
    const y = top - (top - bot) * Math.pow(t, 1.9);
    for (let i = 0; i <= cols; i++) {
      const s = i / cols - 0.5;
      const bulge = (1 - Math.abs(s) * 2) * 0.25 * Math.sin(t * Math.PI);
      P.push(x + s * width * (1 + t * 0.25), y, z + bulge);
      U.push(i / cols, t);
    }
  }
  for (let j = 0; j < segs; j++)
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i;
      I.push(a, a + cols + 1, a + 1, a + 1, a + cols + 1, a + cols + 2);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  geo.setIndex(I);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, transparent: true, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 0.8 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, G);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFUv;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFUv;\nuniform sampler2D uNoiseTex; uniform float uTime; uniform float uRestore;')
      .replace(
        '#include <map_fragment>',
        `{
  float flowT = uTime * (0.55 + uRestore * 0.25);
  float a = texture2D(uNoiseTex, vec2(vFUv.x * 1.3, vFUv.y * 0.35 - flowT)).g;
  float b = texture2D(uNoiseTex, vec2(vFUv.x * 2.9 + 0.3, vFUv.y * 0.7 - flowT * 1.6)).r;
  float c = texture2D(uNoiseTex, vec2(vFUv.x * 6.0, vFUv.y * 1.6 - flowT * 2.4)).a;
  float streak = a * 0.5 + b * 0.35 + c * 0.25;
  float edge = smoothstep(0.0, 0.14, vFUv.x) * smoothstep(1.0, 0.86, vFUv.x);
  float body = smoothstep(0.32 - uRestore * 0.12, 0.62, streak);
  vec3 col = mix(vec3(0.42, 0.74, 0.8), vec3(0.97, 1.0, 1.0), body);
  float foamBottom = smoothstep(0.78, 1.0, vFUv.y);
  col = mix(col, vec3(1.0), foamBottom);
  diffuseColor.rgb = col;
  diffuseColor.a = edge * clamp(0.55 + body * 0.45 + foamBottom, 0.0, 1.0) * smoothstep(0.0, 0.05, vFUv.y) * (0.6 + uRestore * 0.4 + 0.4 * step(0.4, streak));
}`,
      );
  };
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 6;
  m.receiveShadow = true;
  return m;
}
