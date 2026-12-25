// Shared material library. All world surfaces are PBR (MeshStandardMaterial) with small shader patches:
//  - surfMat: triplanar or UV detail texture with height-derived bump + roughness variation + moss on top faces
//  - leafMat: alpha-tested foliage cards with wind, soft normals and see-through dither near the player
//  - cardMat: small plants (ferns, flowers) with wind + player push
import * as THREE from 'three';
import { textures } from './textures';
import { PAL, SUN_DIR } from './style';

/** Global uniforms shared by every patched material. */
export const G = {
  uTime: { value: 0 },
  /** xy = wind direction (xz plane), z = strength, w = gust speed */
  uWind: { value: new THREE.Vector4(0.8, 0.6, 1, 1) },
  uPlayer: { value: new THREE.Vector3(0, -100, 0) },
  /** x,y in render-target pixels, z = fragment depth of player, w = cut-out radius in px */
  uPlayerScreen: { value: new THREE.Vector4(-1e4, -1e4, 0, 80) },
  uNoiseTex: { value: null as THREE.Texture | null },
  /** 0 → dormant world, 1 → restored (after the spring is revived) */
  uRestore: { value: 0 },
  uSunDir: { value: SUN_DIR.clone() },
  /** 0 day → 1 moonlit night */
  uNight: { value: 0 },
  /** multiplier for unlit sprites (particles, butterflies, smoke) so they follow the time of day */
  uDayTint: { value: new THREE.Color(1, 1, 1) },
};

const WIND_GLSL = /* glsl */ `
uniform float uTime;
uniform vec4 uWind;
uniform vec3 uPlayer;
uniform sampler2D uNoiseTex;
float gustAt(vec2 xz) {
  vec2 d = uWind.xy;
  float a = texture2D(uNoiseTex, xz * 0.018 - d * uTime * 0.045 * uWind.w).r;
  float b = texture2D(uNoiseTex, xz * 0.047 - d * uTime * 0.09 * uWind.w + 0.37).g;
  return smoothstep(0.25, 0.85, a * 0.65 + b * 0.35);
}
vec3 windOffset(vec3 wp, float weight, float phase) {
  float gust = gustAt(wp.xz);
  float sway = sin(uTime * (1.1 + phase * 0.7) + phase * 6.283 + wp.x * 0.31 + wp.z * 0.23);
  float sway2 = sin(uTime * 2.3 + phase * 17.0 + wp.z * 0.5);
  float flut = sin(uTime * (5.5 + phase * 3.0) + phase * 40.0 + wp.y * 2.0);
  float amp = uWind.z * weight * (0.25 + gust * 1.1);
  vec3 o = vec3(uWind.x, 0.0, uWind.y) * amp * (0.55 + 0.45 * sway);
  o += vec3(-uWind.y, 0.0, uWind.x) * amp * 0.3 * sway2;
  o += vec3(0.3, 0.5, 0.25) * flut * amp * 0.12;
  return o;
}
`;

const WORLD_VERT_PARS = /* glsl */ `
varying vec3 vWPos;
varying vec3 vWNrm;
attribute vec2 aux;
`;

const WORLD_VERT = /* glsl */ `
{
  mat4 wm = modelMatrix;
  #ifdef USE_INSTANCING
    wm = modelMatrix * instanceMatrix;
  #endif
  vWPos = (wm * vec4(transformed, 1.0)).xyz;
  vWNrm = normalize(mat3(wm) * objectNormal);
}
`;

const BUMP_GLSL = /* glsl */ `
vec3 perturbBump(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
  vec3 vSigmaX = normalize(dFdx(surf_pos.xyz));
  vec3 vSigmaY = normalize(dFdy(surf_pos.xyz));
  vec3 vN = surf_norm;
  vec3 R1 = cross(vSigmaY, vN);
  vec3 R2 = cross(vN, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDir;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

export interface SurfOpts {
  tex: THREE.Texture;
  /** texture repeats per world unit */
  scale?: number;
  /** use baked UVs instead of triplanar projection */
  uv?: boolean;
  rough?: number;
  roughVar?: number;
  bump?: number;
  metal?: number;
  /** 0..1 amount of moss growing on up-facing surfaces */
  moss?: number;
  mossColor?: number;
  color?: number;
  emissive?: number;
  emissiveIntensity?: number;
  side?: THREE.Side;
  envIntensity?: number;
}

let surfId = 0;
export function surfMat(o: SurfOpts): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: o.color ?? 0xffffff,
    roughness: o.rough ?? 0.9,
    metalness: o.metal ?? 0,
    vertexColors: true,
    side: o.side ?? THREE.FrontSide,
    emissive: o.emissive ?? 0x000000,
    emissiveIntensity: o.emissiveIntensity ?? 1,
    envMapIntensity: o.envIntensity ?? 0.6,
  });
  const u = {
    tMap: { value: o.tex },
    uTriScale: { value: o.scale ?? 0.5 },
    uBump: { value: o.bump ?? 1 },
    uRoughVar: { value: o.roughVar ?? 0.25 },
    uMoss: { value: o.moss ?? 0 },
    uMossColor: { value: new THREE.Color(o.mossColor ?? PAL.moss) },
  };
  mat.userData.u = u;
  const useUv = !!o.uv;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uNoiseTex: G.uNoiseTex });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${WORLD_VERT_PARS}\nvarying vec3 vTriP;\nvarying vec3 vTriN;\nuniform float uTriScale;`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\n${WORLD_VERT}\n` +
          (useUv ? `vTriP = vec3(uv * uTriScale, 0.0); vTriN = objectNormal;` : `vTriP = position * uTriScale; vTriN = normal;`),
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos; varying vec3 vWNrm; varying vec3 vTriP; varying vec3 vTriN;
uniform sampler2D tMap; uniform sampler2D uNoiseTex;
uniform float uBump; uniform float uRoughVar; uniform float uMoss; uniform vec3 uMossColor;
${BUMP_GLSL}
float gSurfH = 0.5; float gMoss = 0.0;`,
      )
      .replace(
        '#include <map_fragment>',
        useUv
          ? `vec4 tri = texture2D(tMap, vTriP.xy);
             diffuseColor.rgb *= tri.rgb; gSurfH = tri.a;`
          : `vec3 tw = pow(abs(normalize(vTriN)), vec3(6.0)); tw /= (tw.x + tw.y + tw.z);
             vec4 tri = texture2D(tMap, vTriP.zy) * tw.x + texture2D(tMap, vTriP.xz) * tw.y + texture2D(tMap, vTriP.xy) * tw.z;
             diffuseColor.rgb *= tri.rgb; gSurfH = tri.a;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (uMoss > 0.0) {
  float mn = texture2D(uNoiseTex, vWPos.xz * 0.11).g * 0.6 + texture2D(uNoiseTex, vWPos.xz * 0.53 + vWPos.y * 0.2).r * 0.4;
  float up = normalize(vWNrm).y;
  gMoss = smoothstep(1.0 - uMoss, 1.25 - uMoss, up * 0.5 + mn * 0.5 + (0.5 - gSurfH) * 0.2);
  vec3 mc = uMossColor * (0.75 + 0.5 * texture2D(uNoiseTex, vWPos.xz * 1.7).a);
  diffuseColor.rgb = mix(diffuseColor.rgb, mc, gMoss * 0.9);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + (0.5 - gSurfH) * uRoughVar + gMoss * 0.2, 0.25, 1.0);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  vec2 dH = vec2(dFdx(gSurfH), dFdy(gSurfH)) * uBump * (1.0 - gMoss * 0.6);
  normal = perturbBump(-vViewPosition, normal, dH, faceDirection);
}`,
      );
  };
  const key = `surf${useUv ? 'U' : 'T'}`;
  mat.customProgramCacheKey = () => key;
  mat.name = `surf${surfId++}`;
  return mat;
}

const PLAYER_FADE_PARS = /* glsl */ `
uniform vec4 uPlayerScreen;
`;
const PLAYER_FADE = /* glsl */ `
{
  if (gl_FragCoord.z < uPlayerScreen.z - 0.0004) {
    float d = distance(gl_FragCoord.xy, uPlayerScreen.xy) / uPlayerScreen.w;
    float f = smoothstep(0.55, 1.15, d);
    if (ign(gl_FragCoord.xy) > f * 1.02 + 0.06) discard;
  }
}
`;

export interface LeafOpts {
  map?: THREE.Texture;
  rough?: number;
  /** how much the shading normal is bent toward the sun (softens self-shadowing) */
  wrap?: number;
  fadeNearPlayer?: boolean;
  translucency?: number;
  alphaTest?: number;
  pushByPlayer?: boolean;
}

export function leafMat(o: LeafOpts = {}): THREE.MeshStandardMaterial {
  const T = textures();
  const mat = new THREE.MeshStandardMaterial({
    map: o.map ?? T.leaves,
    alphaTest: o.alphaTest ?? 0.45,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: o.rough ?? 0.82,
    metalness: 0,
    envMapIntensity: 0.35,
  });
  mat.alphaToCoverage = true;
  const wrap = o.wrap ?? 0.35;
  const trans = o.translucency ?? 0.5;
  const fade = o.fadeNearPlayer ?? false;
  const push = o.pushByPlayer ?? false;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, G);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${WORLD_VERT_PARS}\n${WIND_GLSL}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  mat4 wm = modelMatrix;
  #ifdef USE_INSTANCING
    wm = modelMatrix * instanceMatrix;
  #endif
  vec3 wp = (wm * vec4(transformed, 1.0)).xyz;
  vec3 off = windOffset(wp, aux.x, aux.y);
  ${push ? `
  vec2 pd = wp.xz - uPlayer.xz;
  float pl = length(pd);
  float pk = (1.0 - smoothstep(0.25, 1.1, pl)) * aux.x * 2.2 * step(abs(wp.y - uPlayer.y - 0.4), 1.4);
  off.xz += normalize(pd + 1e-4) * pk * 0.45; off.y -= pk * 0.18;` : ''}
  mat3 m3 = mat3(wm);
  transformed += (off * m3) / dot(m3[0], m3[0]);
}
${WORLD_VERT}`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos; varying vec3 vWNrm;
uniform vec3 uSunDir; uniform float uRestore;
${PLAYER_FADE_PARS}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`,
      )
      .replace('#include <map_fragment>', `#include <map_fragment>\n${fade ? PLAYER_FADE : ''}`)
      .replace(
        '#include <normal_fragment_begin>',
        `float faceDirection = 1.0;
         vec3 normal = normalize(vNormal);
         vec3 sunV = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);
         normal = normalize(mix(normal, sunV, ${wrap.toFixed(3)}));
         vec3 nonPerturbedNormal = normal;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  // cheap translucency: leaves glow slightly when the sun is behind them
  float back = pow(clamp(dot(normalize(vViewPosition), -sunV) * 0.5 + 0.5, 0.0, 1.0), 3.0);
  totalEmissiveRadiance += diffuseColor.rgb * (vec3(1.0, 0.95, 0.6) * back * ${trans.toFixed(3)} * 0.3 + vec3(0.07, 0.085, 0.1));
}`,
      );
  };
  const key = `leaf_${wrap}_${trans}_${fade ? 1 : 0}_${push ? 1 : 0}`;
  mat.customProgramCacheKey = () => key;
  // wind-animated shadow
  return mat;
}

/** Depth material for wind-animated alpha-tested foliage so leaf shadows shimmer on the ground. */
export function leafDepthMat(map?: THREE.Texture, alphaTest = 0.45): THREE.MeshDepthMaterial {
  const T = textures();
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: map ?? T.leaves, alphaTest, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, G);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec2 aux;\n${WIND_GLSL}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  mat4 wm = modelMatrix;
  #ifdef USE_INSTANCING
    wm = modelMatrix * instanceMatrix;
  #endif
  vec3 wp = (wm * vec4(transformed, 1.0)).xyz;
  vec3 off = windOffset(wp, aux.x, aux.y);
  mat3 m3 = mat3(wm);
  transformed += (off * m3) / dot(m3[0], m3[0]);
}`,
      );
  };
  mat.customProgramCacheKey = () => 'leafDepth';
  return mat;
}

export { WIND_GLSL, WORLD_VERT, WORLD_VERT_PARS, BUMP_GLSL, PLAYER_FADE, PLAYER_FADE_PARS };

export interface MatLib {
  rock: THREE.MeshStandardMaterial;
  rockMossy: THREE.MeshStandardMaterial;
  cobble: THREE.MeshStandardMaterial;
  plaster: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  bark: THREE.MeshStandardMaterial;
  thatch: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
  iron: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  ruin: THREE.MeshStandardMaterial;
  ruinMossy: THREE.MeshStandardMaterial;
  pottery: THREE.MeshStandardMaterial;
  flagstone: THREE.MeshStandardMaterial;
  dirt: THREE.MeshStandardMaterial;
  leaf: THREE.MeshStandardMaterial;
  leafSee: THREE.MeshStandardMaterial;
  plant: THREE.MeshStandardMaterial;
  windowGlow: THREE.MeshStandardMaterial;
  lanternGlow: THREE.MeshStandardMaterial;
  leafDepth: THREE.MeshDepthMaterial;
  plantDepth: THREE.MeshDepthMaterial;
}

let lib: MatLib | null = null;
export function mats(): MatLib {
  if (lib) return lib;
  const T = textures();
  G.uNoiseTex.value = T.noise;
  lib = {
    rock: surfMat({ tex: T.rock, scale: 0.42, rough: 0.92, roughVar: 0.3, bump: 2.2, moss: 0.25 }),
    rockMossy: surfMat({ tex: T.rock, scale: 0.42, rough: 0.92, roughVar: 0.3, bump: 2.2, moss: 0.62 }),
    cobble: surfMat({ tex: T.cobble, scale: 0.55, rough: 0.9, roughVar: 0.35, bump: 2.6, moss: 0.12 }),
    plaster: surfMat({ tex: T.plaster, scale: 0.5, rough: 0.95, roughVar: 0.15, bump: 0.9 }),
    wood: surfMat({ tex: T.wood, uv: true, scale: 1, rough: 0.78, roughVar: 0.35, bump: 1.6 }),
    bark: surfMat({ tex: T.bark, uv: true, scale: 1, rough: 0.95, roughVar: 0.2, bump: 3.0, moss: 0.3, mossColor: PAL.mossDeep }),
    thatch: surfMat({ tex: T.thatch, uv: true, scale: 1, rough: 1.0, roughVar: 0.1, bump: 2.0 }),
    cloth: surfMat({ tex: T.cloth, uv: true, scale: 3, rough: 0.96, roughVar: 0.1, bump: 0.8, side: THREE.DoubleSide }),
    iron: surfMat({ tex: T.metal, scale: 2, rough: 0.55, roughVar: 0.5, bump: 1.2, metal: 0.85, color: 0x6a6e78, envIntensity: 1.0 }),
    brass: surfMat({ tex: T.metal, scale: 2, rough: 0.38, roughVar: 0.4, bump: 1.0, metal: 0.9, color: 0xe2b566, envIntensity: 1.2 }),
    ruin: surfMat({ tex: T.ruin, scale: 0.36, rough: 0.93, roughVar: 0.3, bump: 2.4, moss: 0.3 }),
    ruinMossy: surfMat({ tex: T.ruin, scale: 0.36, rough: 0.93, roughVar: 0.3, bump: 2.4, moss: 0.7 }),
    flagstone: surfMat({ tex: T.rock, scale: 0.7, rough: 0.88, roughVar: 0.3, bump: 1.6, moss: 0.1 }),
    pottery: surfMat({ tex: T.plaster, scale: 1.4, rough: 0.6, roughVar: 0.3, bump: 0.8 }),
    dirt: surfMat({ tex: T.dirt, scale: 0.4, rough: 1.0, roughVar: 0.1, bump: 1.6 }),
    leaf: leafMat({}),
    leafSee: leafMat({ fadeNearPlayer: true }),
    plant: leafMat({ map: T.plants, wrap: 0.5, translucency: 0.7, alphaTest: 0.4, pushByPlayer: true }),
    windowGlow: new THREE.MeshStandardMaterial({ color: 0x3a2a18, emissive: PAL.lantern, emissiveIntensity: 1.6, roughness: 0.4, vertexColors: true }),
    lanternGlow: new THREE.MeshStandardMaterial({ color: 0x4a3a20, emissive: PAL.lantern, emissiveIntensity: 2.6, roughness: 0.5, vertexColors: true }),
    leafDepth: leafDepthMat(T.leaves),
    plantDepth: leafDepthMat(T.plants, 0.4),
  };
  return lib;
}
