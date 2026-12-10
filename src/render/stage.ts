// Renderer, lights, sky environment and the sun shadow rig.
import * as THREE from 'three';
import { PAL, SUN_DIR, CAMERA } from '../art/style';
import { PostFX, PostQuality } from './post';
import { textures } from '../art/textures';
import { G } from '../art/materials';

export type QualityName = 'low' | 'medium' | 'high';
export interface Quality extends PostQuality {
  name: QualityName;
  shadow: number;
  pixelRatio: number;
  grass: number;
}
export const QUALITY: Record<QualityName, Quality> = {
  low: { name: 'low', msaa: 0, ao: false, dof: false, bloom: true, shadow: 1024, pixelRatio: 1, grass: 0.4 },
  medium: { name: 'medium', msaa: 2, ao: true, dof: false, bloom: true, shadow: 2048, pixelRatio: 1.25, grass: 0.7 },
  high: { name: 'high', msaa: 4, ao: true, dof: true, bloom: true, shadow: 4096, pixelRatio: 2, grass: 1 },
};

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  post: PostFX;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  quality: Quality;
  /** world point the shadow box is centred on */
  shadowFocus = new THREE.Vector3();
  shadowExtent = 26;

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false }));
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.info.autoReset = false;
    r.setClearColor(0x1a2a22, 1);

    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, 16 / 9, 6, 140);
    this.scene.background = new THREE.Color(0x24362e);

    this.sun = new THREE.DirectionalLight(PAL.sun, 2.9);
    this.sun.castShadow = true;
    const sh = this.sun.shadow;
    sh.mapSize.set(quality.shadow, quality.shadow);
    sh.bias = -0.0004;
    sh.normalBias = 0.035;
    sh.radius = 2.2;
    this.scene.add(this.sun, this.sun.target);

    this.hemi = new THREE.HemisphereLight(PAL.skyFill, PAL.groundBounce, 1.5);
    this.scene.add(this.hemi);

    this.scene.environment = this.buildEnvironment();
    this.scene.environmentIntensity = 0.7;

    this.post = new PostFX(r, textures().noise, quality);
    this.updateShadowRig();
  }

  /** Small procedural sky → PMREM, used for soft image-based ambient + reflections. */
  private buildEnvironment(): THREE.Texture {
    const pm = new THREE.PMREMGenerator(this.renderer);
    const sky = new THREE.Scene();
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { uSun: { value: SUN_DIR.clone() } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vDir; uniform vec3 uSun;
        void main(){
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 zen = vec3(0.30, 0.52, 0.95), hor = vec3(0.95, 0.93, 0.86), gnd = vec3(0.30, 0.36, 0.20);
          vec3 c = mix(hor, zen, pow(clamp(h, 0.0, 1.0), 0.55));
          c = mix(c, gnd, smoothstep(0.05, -0.25, h));
          float s = max(dot(d, uSun), 0.0);
          c += vec3(1.0, 0.85, 0.6) * (pow(s, 8.0) * 0.6 + pow(s, 200.0) * 14.0);
          // soft clouds band
          c += vec3(0.25) * smoothstep(0.1, 0.5, h) * (0.5 + 0.5 * sin(d.x * 9.0 + d.z * 5.0)) * 0.3;
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    sky.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), mat));
    const tex = pm.fromScene(sky, 0.02).texture;
    pm.dispose();
    return tex;
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.sun.shadow.mapSize.set(q.shadow, q.shadow);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    this.post.setQuality(q);
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    // cap the HDR/MSAA target at roughly 1440p worth of pixels so 4K / retina screens stay at 60 fps
    const budget = this.quality.name === 'high' ? 3.9e6 : this.quality.name === 'medium' ? 2.4e6 : 1.6e6;
    const cap = Math.sqrt(budget / Math.max(1, window.innerWidth * window.innerHeight));
    const pr = Math.max(0.6, Math.min(window.devicePixelRatio || 1, this.quality.pixelRatio, cap));
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.post.setSize(w * pr, h * pr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Keep the shadow frustum centred on the action, snapped to texels to avoid swimming. */
  updateShadowRig() {
    const sh = this.sun.shadow;
    const ext = this.shadowExtent;
    const cam = sh.camera as THREE.OrthographicCamera;
    cam.left = -ext; cam.right = ext; cam.top = ext; cam.bottom = -ext;
    cam.near = 1; cam.far = 140;
    cam.updateProjectionMatrix();
    const texel = (ext * 2) / sh.mapSize.x;
    // snap focus in light space
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize();
    const up = new THREE.Vector3().crossVectors(SUN_DIR, right).normalize();
    const f = this.shadowFocus;
    const fx = Math.round(f.dot(right) / texel) * texel, fy = Math.round(f.dot(up) / texel) * texel, fz = f.dot(SUN_DIR);
    const snapped = new THREE.Vector3().addScaledVector(right, fx).addScaledVector(up, fy).addScaledVector(SUN_DIR, fz);
    this.sun.target.position.copy(snapped);
    this.sun.position.copy(snapped).addScaledVector(SUN_DIR, 70);
    this.sun.target.updateMatrixWorld();
  }

  render(dt: number) {
    G.uTime.value += dt;
    this.updateShadowRig();
    this.renderer.info.reset();
    this.post.render(this.scene, this.camera, dt);
  }
}
