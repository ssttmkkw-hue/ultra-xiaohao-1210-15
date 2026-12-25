// Post-processing pipeline (all custom, tuned for a miniature-diorama look):
//   HDR scene (MSAA) → depth-based ambient occlusion (tinted, bilateral blur) → soft bloom pyramid
//   → tilt-shift depth of field → drifting cloud shadows + aerial haze → filmic tone map → grade → vignette/grain
import * as THREE from 'three';
import { Rng } from '../core/noise';

export interface PostQuality {
  msaa: number;
  ao: boolean;
  dof: boolean;
  bloom: boolean;
}

const FS_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const DEPTH_GLSL = /* glsl */ `
uniform sampler2D tDepth;
uniform mat4 uProj; uniform mat4 uProjInv;
uniform vec2 uNearFar;
float viewZ(vec2 uv) {
  float d = texture2D(tDepth, uv).r;
  float n = uNearFar.x, f = uNearFar.y;
  return (n * f) / ((f - n) * d - f); // negative
}
vec3 viewPos(vec2 uv) {
  float d = texture2D(tDepth, uv).r;
  vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return v.xyz / v.w;
}
`;

const AO_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
${DEPTH_GLSL}
uniform vec2 uTexel; uniform vec3 uKernel[12]; uniform float uRadius; uniform float uFrame;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec3 p = viewPos(vUv);
  if (-p.z > uNearFar.y * 0.98) { gl_FragColor = vec4(1.0, 1.0, 0.0, 1.0); return; }
  vec3 px1 = viewPos(vUv + vec2(uTexel.x, 0.0)), px0 = viewPos(vUv - vec2(uTexel.x, 0.0));
  vec3 py1 = viewPos(vUv + vec2(0.0, uTexel.y)), py0 = viewPos(vUv - vec2(0.0, uTexel.y));
  vec3 dx = abs(px1.z - p.z) < abs(p.z - px0.z) ? px1 - p : p - px0;
  vec3 dy = abs(py1.z - p.z) < abs(p.z - py0.z) ? py1 - p : p - py0;
  vec3 n = normalize(cross(dx, dy));
  float a = ign(gl_FragCoord.xy) * 6.2831853;
  float b = ign(gl_FragCoord.yx + 17.0) * 2.0 - 1.0;
  vec3 rnd = normalize(vec3(cos(a) * sqrt(1.0 - b * b), sin(a) * sqrt(1.0 - b * b), b));
  float occ = 0.0;
  for (int i = 0; i < 12; i++) {
    vec3 k = reflect(uKernel[i], rnd);
    k *= sign(dot(k, n));
    vec3 sp = p + n * 0.02 + k * uRadius;
    vec4 c = uProj * vec4(sp, 1.0);
    vec2 suv = c.xy / c.w * 0.5 + 0.5;
    float sz = viewZ(suv);
    float range = smoothstep(0.0, 1.0, uRadius / max(abs(p.z - sz), 1e-4));
    occ += step(sp.z + 0.025, sz) * range;
  }
  float ao = 1.0 - occ / 12.0;
  gl_FragColor = vec4(ao, -p.z / uNearFar.y, 0.0, 1.0);
}
`;

const AO_BLUR_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tAO; uniform vec2 uDir;
void main() {
  vec4 c = texture2D(tAO, vUv);
  float sum = c.r * 0.227, w = 0.227;
  float offs[3]; offs[0] = 1.385; offs[1] = 3.231; offs[2] = 5.1;
  float wts[3]; wts[0] = 0.316; wts[1] = 0.07; wts[2] = 0.02;
  for (int i = 0; i < 3; i++) {
    for (int s = -1; s <= 1; s += 2) {
      vec4 t = texture2D(tAO, vUv + uDir * offs[i] * float(s));
      float k = wts[i] * max(0.0, 1.0 - abs(t.g - c.g) * 900.0);
      sum += t.r * k; w += k;
    }
  }
  gl_FragColor = vec4(sum / w, c.g, 0.0, 1.0);
}
`;

const BLOOM_PRE_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor; uniform vec2 uTexel; uniform float uThreshold; uniform float uKnee;
vec3 pre(vec2 uv) {
  vec3 c = texture2D(tColor, uv).rgb;
  if (!(c.r >= 0.0 && c.g >= 0.0 && c.b >= 0.0)) c = vec3(0.0);
  c = min(c, vec3(24.0));
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  return c * max(soft, br - uThreshold) / max(br, 1e-4);
}
void main() {
  vec3 c = pre(vUv + uTexel * vec2(-1.0, -1.0)) + pre(vUv + uTexel * vec2(1.0, -1.0)) + pre(vUv + uTexel * vec2(-1.0, 1.0)) + pre(vUv + uTexel * vec2(1.0, 1.0));
  gl_FragColor = vec4(c * 0.25, 1.0);
}
`;
const BLOOM_DOWN_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor; uniform vec2 uTexel;
void main() {
  vec3 c = texture2D(tColor, vUv).rgb * 4.0;
  c += texture2D(tColor, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tColor, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tColor, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tColor, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(c / 8.0, 1.0);
}
`;
const BLOOM_UP_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor; uniform sampler2D tAdd; uniform vec2 uTexel; uniform float uSpread;
void main() {
  vec2 t = uTexel * uSpread;
  vec3 c = texture2D(tColor, vUv).rgb * 4.0;
  c += (texture2D(tColor, vUv + vec2(t.x, 0.0)).rgb + texture2D(tColor, vUv - vec2(t.x, 0.0)).rgb + texture2D(tColor, vUv + vec2(0.0, t.y)).rgb + texture2D(tColor, vUv - vec2(0.0, t.y)).rgb) * 2.0;
  c += texture2D(tColor, vUv + t).rgb + texture2D(tColor, vUv - t).rgb + texture2D(tColor, vUv + vec2(t.x, -t.y)).rgb + texture2D(tColor, vUv + vec2(-t.x, t.y)).rgb;
  gl_FragColor = vec4(c / 16.0 + texture2D(tAdd, vUv).rgb, 1.0);
}
`;

const FINAL_FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
${DEPTH_GLSL}
uniform sampler2D tColor, tAO, tBloom, tNoise;
uniform mat4 uViewInv;
uniform vec2 uTexel; uniform float uTime;
uniform float uAO, uBloom, uExposure, uDof, uFocus, uFocusRange, uSaturation, uContrast, uVignette, uGrain, uCloud, uHaze, uFade, uWarmth, uTilt;
uniform vec3 uAOTint, uHazeColor, uShadowTint, uHighTint, uFadeColor;
uniform float uUseAO, uUseDof;

vec3 RRTAndODTFit(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 color) {
  const mat3 ACESInputMat = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 ACESOutputMat = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  color = ACESInputMat * (color / 0.6);
  color = RRTAndODTFit(color);
  return clamp(ACESOutputMat * color, 0.0, 1.0);
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float cocAt(float vz, vec2 uv) {
  // miniature look: sharp band around the focus depth, blur grows toward screen top/bottom
  float dz = abs(-vz - uFocus) - uFocusRange;
  float tilt = abs(uv.y - 0.47) - 0.3;
  return clamp(max(dz, 0.0) * 0.16 + max(tilt, 0.0) * uTilt, 0.0, 1.0);
}
void main() {
  float vz = viewZ(vUv);
  vec3 col;
  if (uUseDof > 0.5) {
    float coc = cocAt(vz, vUv) * uDof;
    col = texture2D(tColor, vUv).rgb;
    if (coc > 0.6) {
      float wsum = 1.0;
      float rot = ign(gl_FragCoord.xy) * 6.2831853;
      for (int i = 1; i <= 14; i++) {
        float fi = float(i);
        float r = sqrt(fi / 14.0) * coc;
        float a = fi * 2.39996323 + rot;
        vec2 o = vec2(cos(a), sin(a)) * r * uTexel;
        vec3 s = texture2D(tColor, vUv + o).rgb;
        // samples that are themselves sharp and in front should not smear into the blur
        float sc = cocAt(viewZ(vUv + o), vUv + o) * uDof;
        float w = clamp(sc / max(coc, 1e-3) + 0.15, 0.0, 1.0);
        col += s * w; wsum += w;
      }
      col /= wsum;
    }
  } else {
    col = texture2D(tColor, vUv).rgb;
  }

  // world position for cloud shadows
  vec4 wp4 = uViewInv * vec4(viewPos(vUv), 1.0);
  vec3 wp = wp4.xyz;
  float cl = texture2D(tNoise, wp.xz * 0.011 + vec2(uTime * 0.006, uTime * 0.0035)).r;
  float cl2 = texture2D(tNoise, wp.xz * 0.027 - vec2(uTime * 0.004, -uTime * 0.007)).g;
  float cloud = smoothstep(0.5, 0.78, cl * 0.7 + cl2 * 0.4);
  col *= mix(vec3(1.0), vec3(0.74, 0.8, 0.9), cloud * uCloud);

  if (uUseAO > 0.5) {
    float ao = texture2D(tAO, vUv).r;
    ao = pow(ao, 1.0 + uAO);
    // occlusion is coloured (cool, never black) and backs off on bright pixels
    float lum = dot(col, vec3(0.3, 0.6, 0.1));
    col *= mix(uAOTint, vec3(1.0), clamp(ao + smoothstep(1.5, 4.0, lum), 0.0, 1.0));
  }

  // aerial perspective – far (upper screen) areas pick up a little warm haze
  float depthN = clamp((-vz - uFocus) / 26.0, 0.0, 1.0);
  col = mix(col, uHazeColor * (0.6 + dot(col, vec3(0.333)) * 0.6), depthN * depthN * uHaze);

  col += texture2D(tBloom, vUv).rgb * uBloom;

  col *= uExposure;
  col = aces(col);

  // grade in display-referred space
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSaturation);
  col = mix(col, col * uShadowTint, (1.0 - l) * (1.0 - l) * 0.9);
  col = mix(col, 1.0 - (1.0 - col) * (2.0 - uHighTint), l * l * 0.6);
  col = (col - 0.5) * uContrast + 0.5;
  col.r += uWarmth * 0.02; col.b -= uWarmth * 0.02;

  vec2 q = vUv - 0.5;
  float vig = smoothstep(0.35, 0.95, length(q * vec2(1.0, 0.82)));
  col *= 1.0 - vig * uVignette;
  col = mix(col, uFadeColor, uFade);

  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));
  float gr = ign(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5;
  col += gr * uGrain + (ign(gl_FragCoord.xy * 1.7) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

export class PostFX {
  params = {
    ao: 0.9,
    aoRadius: 0.75,
    bloom: 0.16,
    bloomThreshold: 1.5,
    exposure: 0.92,
    dof: 9,
    focusRange: 4.2,
    tilt: 1.6,
    saturation: 1.04,
    contrast: 1.06,
    vignette: 0.3,
    grain: 0.02,
    cloud: 0.5,
    haze: 0.22,
    warmth: 0.5,
    fade: 0,
  };
  focus = 30;
  hazeColor = new THREE.Color(0.75, 0.82, 0.9);
  quality: PostQuality;
  private renderer: THREE.WebGLRenderer;
  private sceneRT!: THREE.WebGLRenderTarget;
  private aoRT: THREE.WebGLRenderTarget[] = [];
  private bloomRT: THREE.WebGLRenderTarget[] = [];
  private bloomUpRT: THREE.WebGLRenderTarget[] = [];
  private quad: THREE.Mesh;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private fsScene = new THREE.Scene();
  private mAO: THREE.ShaderMaterial;
  private mAOBlur: THREE.ShaderMaterial;
  private mPre: THREE.ShaderMaterial;
  private mDown: THREE.ShaderMaterial;
  private mUp: THREE.ShaderMaterial;
  private mFinal: THREE.ShaderMaterial;
  private black: THREE.DataTexture;
  private w = 1;
  private h = 1;
  time = 0;

  constructor(renderer: THREE.WebGLRenderer, noiseTex: THREE.Texture, quality: PostQuality) {
    this.renderer = renderer;
    this.quality = quality;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const mk = (frag: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    const rng = new Rng(9);
    const kernel: THREE.Vector3[] = [];
    for (let i = 0; i < 12; i++) {
      const v = new THREE.Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize();
      const s = (i + 1) / 12;
      kernel.push(v.multiplyScalar(0.15 + 0.85 * s * s));
    }
    const depthU = () => ({ tDepth: { value: null }, uProj: { value: new THREE.Matrix4() }, uProjInv: { value: new THREE.Matrix4() }, uNearFar: { value: new THREE.Vector2(1, 100) } });
    this.mAO = mk(AO_FRAG, { ...depthU(), uTexel: { value: new THREE.Vector2() }, uKernel: { value: kernel }, uRadius: { value: 0.7 }, uFrame: { value: 0 } });
    this.mAOBlur = mk(AO_BLUR_FRAG, { tAO: { value: null }, uDir: { value: new THREE.Vector2() } });
    this.mPre = mk(BLOOM_PRE_FRAG, { tColor: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.4 }, uKnee: { value: 0.6 } });
    this.mDown = mk(BLOOM_DOWN_FRAG, { tColor: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.mUp = mk(BLOOM_UP_FRAG, { tColor: { value: null }, tAdd: { value: null }, uTexel: { value: new THREE.Vector2() }, uSpread: { value: 1.0 } });
    this.mFinal = mk(FINAL_FRAG, {
      ...depthU(),
      tColor: { value: null }, tAO: { value: null }, tBloom: { value: null }, tNoise: { value: noiseTex },
      uViewInv: { value: new THREE.Matrix4() },
      uTexel: { value: new THREE.Vector2() }, uTime: { value: 0 },
      uAO: { value: 1 }, uBloom: { value: 0.2 }, uExposure: { value: 1 }, uDof: { value: 8 }, uFocus: { value: 30 }, uFocusRange: { value: 4 },
      uSaturation: { value: 1.1 }, uContrast: { value: 1.05 }, uVignette: { value: 0.3 }, uGrain: { value: 0.02 }, uCloud: { value: 0.5 }, uHaze: { value: 0.2 },
      uFade: { value: 0 }, uWarmth: { value: 0 }, uTilt: { value: 1.5 },
      uAOTint: { value: new THREE.Color(0.36, 0.36, 0.5) }, uHazeColor: { value: this.hazeColor },
      uShadowTint: { value: new THREE.Color(0.9, 0.97, 1.1) }, uHighTint: { value: new THREE.Color(1.03, 1.0, 0.94) },
      uFadeColor: { value: new THREE.Color(0.04, 0.05, 0.05) },
      uUseAO: { value: 1 }, uUseDof: { value: 1 },
    });
    this.quad = new THREE.Mesh(geo, this.mFinal);
    this.quad.frustumCulled = false;
    this.fsScene.add(this.quad);
    this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.black.needsUpdate = true;
  }

  get fadeColor(): THREE.Color {
    return this.mFinal.uniforms.uFadeColor.value;
  }
  get size(): THREE.Vector2 {
    return new THREE.Vector2(this.w, this.h);
  }

  setQuality(q: PostQuality) {
    const re = q.msaa !== this.quality.msaa;
    this.quality = q;
    if (re) this.setSize(this.w, this.h);
  }

  setSize(w: number, h: number) {
    this.w = Math.max(2, Math.floor(w));
    this.h = Math.max(2, Math.floor(h));
    this.sceneRT?.dispose();
    this.aoRT.forEach((r) => r.dispose());
    this.bloomRT.forEach((r) => r.dispose());
    this.bloomUpRT.forEach((r) => r.dispose());
    const depthTexture = new THREE.DepthTexture(this.w, this.h);
    depthTexture.type = THREE.UnsignedIntType;
    depthTexture.minFilter = depthTexture.magFilter = THREE.NearestFilter;
    this.sceneRT = new THREE.WebGLRenderTarget(this.w, this.h, {
      type: THREE.HalfFloatType,
      samples: this.quality.msaa,
      depthTexture,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    const hw = Math.ceil(this.w / 2), hh = Math.ceil(this.h / 2);
    const rt = (ww: number, hh2: number) => new THREE.WebGLRenderTarget(Math.max(1, ww), Math.max(1, hh2), { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.aoRT = [rt(hw, hh), rt(hw, hh)];
    this.bloomRT = [];
    this.bloomUpRT = [];
    let bw = hw, bh = hh;
    for (let i = 0; i < 5; i++) {
      this.bloomRT.push(rt(bw, bh));
      this.bloomUpRT.push(rt(bw, bh));
      bw = Math.ceil(bw / 2);
      bh = Math.ceil(bh / 2);
    }
  }

  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.fsScene, this.cam);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number) {
    const r = this.renderer;
    const p = this.params;
    this.time += dt;
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);

    const setDepth = (m: THREE.ShaderMaterial) => {
      m.uniforms.tDepth.value = this.sceneRT.depthTexture;
      m.uniforms.uProj.value.copy(camera.projectionMatrix);
      m.uniforms.uProjInv.value.copy(camera.projectionMatrixInverse);
      m.uniforms.uNearFar.value.set(camera.near, camera.far);
    };

    if (this.quality.ao) {
      setDepth(this.mAO);
      this.mAO.uniforms.uTexel.value.set(1 / this.w, 1 / this.h);
      this.mAO.uniforms.uRadius.value = p.aoRadius;
      this.pass(this.mAO, this.aoRT[0]);
      const aw = this.aoRT[0].width, ah = this.aoRT[0].height;
      this.mAOBlur.uniforms.tAO.value = this.aoRT[0].texture;
      this.mAOBlur.uniforms.uDir.value.set(1 / aw, 0);
      this.pass(this.mAOBlur, this.aoRT[1]);
      this.mAOBlur.uniforms.tAO.value = this.aoRT[1].texture;
      this.mAOBlur.uniforms.uDir.value.set(0, 1 / ah);
      this.pass(this.mAOBlur, this.aoRT[0]);
    }

    if (this.quality.bloom) {
      this.mPre.uniforms.tColor.value = this.sceneRT.texture;
      this.mPre.uniforms.uTexel.value.set(0.5 / this.w, 0.5 / this.h);
      this.mPre.uniforms.uThreshold.value = p.bloomThreshold;
      this.pass(this.mPre, this.bloomRT[0]);
      for (let i = 1; i < this.bloomRT.length; i++) {
        const src = this.bloomRT[i - 1];
        this.mDown.uniforms.tColor.value = src.texture;
        this.mDown.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
        this.pass(this.mDown, this.bloomRT[i]);
      }
      let prev: THREE.WebGLRenderTarget = this.bloomRT[this.bloomRT.length - 1];
      for (let i = this.bloomRT.length - 2; i >= 0; i--) {
        this.mUp.uniforms.tColor.value = prev.texture;
        this.mUp.uniforms.tAdd.value = this.bloomRT[i].texture;
        this.mUp.uniforms.uTexel.value.set(1 / prev.width, 1 / prev.height);
        this.pass(this.mUp, this.bloomUpRT[i]);
        prev = this.bloomUpRT[i];
      }
    }

    const u = this.mFinal.uniforms;
    setDepth(this.mFinal);
    u.tColor.value = this.sceneRT.texture;
    u.tAO.value = this.aoRT[0].texture;
    u.tBloom.value = this.quality.bloom ? this.bloomUpRT[0].texture : this.black;
    u.uViewInv.value.copy(camera.matrixWorld);
    u.uTexel.value.set(1 / this.w, 1 / this.h);
    u.uTime.value = this.time;
    u.uAO.value = p.ao;
    u.uBloom.value = this.quality.bloom ? p.bloom : 0;
    u.uExposure.value = p.exposure;
    u.uDof.value = p.dof * (this.h / 1080);
    u.uFocus.value = this.focus;
    u.uFocusRange.value = p.focusRange;
    u.uTilt.value = p.tilt;
    u.uSaturation.value = p.saturation;
    u.uContrast.value = p.contrast;
    u.uVignette.value = p.vignette;
    u.uGrain.value = p.grain;
    u.uCloud.value = p.cloud;
    u.uHaze.value = p.haze;
    u.uFade.value = p.fade;
    u.uWarmth.value = p.warmth;
    u.uUseAO.value = this.quality.ao ? 1 : 0;
    u.uUseDof.value = this.quality.dof ? 1 : 0;
    this.pass(this.mFinal, null);
  }
}
