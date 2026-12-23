import * as THREE from 'three';
import { reveal } from './assets';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export type Quality = 'low' | 'medium' | 'high';
/** Touch devices: sharpness as pixels per CSS pixel, and a ceiling on pixels drawn that keeps tablets in reach. */
const HANDHELD: Record<Quality, { ratio: number; pixels: number }> = { high: { ratio: 2, pixels: 2.2e6 }, medium: { ratio: 1.5, pixels: 1.4e6 }, low: { ratio: 1.15, pixels: 0.9e6 } };

const GRADE = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null }, uTime: { value: 0 }, uHurt: { value: 0 }, uLow: { value: 0 }, uPunch: { value: 0 }, uFade: { value: 1 }, uGold: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uHurt, uLow, uPunch, uFade, uGold; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0., 1.); }
    void main(){
      vec2 d = vUv - .5; float r2 = dot(d, d);
      float ca = (.0008 + uPunch * .005) * (r2 * 4.);
      vec3 c = vec3(texture2D(tDiffuse, vUv - d * ca).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + d * ca).b);
      float pk = max(c.r, max(c.g, c.b)) * 1.12 + 1e-4; c = mix(aces(c * 1.12), c * 1.12 / pk * aces(vec3(pk)).r, .62);
      float l = dot(c, vec3(.299, .587, .114));
      c = mix(vec3(l), c, 1.02);
      c = mix(c, c * vec3(.86, 1.02, 1.08), (1. - smoothstep(0., .42, l)) * .75);
      c = mix(c, c * vec3(1.08, 1.0, .9), smoothstep(.35, .9, l) * .6);
      c = c * c * (3. - 2. * c) * .32 + c * .68;
      float vig = smoothstep(.72, .12, r2 * 1.35);
      c *= mix(.38, 1., vig);
      float edge = 1. - smoothstep(.46, .02, r2 * 1.25 * .5);
      float beat = uLow * (.65 + .35 * sin(uTime * 6.));
      c = mix(c, vec3(.42, .015, .01), clamp((uHurt * .9 + beat * .55) * edge, 0., .85));
      c += vec3(1., .62, .2) * uGold * edge * .5;
      c = pow(c, vec3(1. / 2.2));
      c += (hash(gl_FragCoord.xy + fract(uTime) * 61.) - .5) * .028;
      gl_FragColor = vec4(c * uFade, 1.);
    }`,
};


export class View {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(36, 1, 1, 140);
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  grade: ShaderPass;
  moon: THREE.DirectionalLight;
  lantern: THREE.PointLight;
  hemi: THREE.HemisphereLight;
  focus = new THREE.Vector3();
  zoom = 1;
  private offset = new THREE.Vector3(0, 16.9, 11.7);
  private trauma = 0;
  private kick = new THREE.Vector2();
  private flashes: { l: THREE.PointLight; t: number; d: number; i: number }[] = [];
  private punch = 0;
  private fovPunch = 0;
  private t = 0;
  hurt = 0;
  gold = 0;
  low = 0;
  shakeScale = 1;
  quality: Quality = 'high';

  constructor(canvas: HTMLCanvasElement, private handheld = false) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.scene.background = new THREE.Color(0x05090b);
    this.scene.fog = new THREE.FogExp2(0x0a1417, 0.02);

    this.hemi = new THREE.HemisphereLight(0x5b7f8c, 0x1c1712, 1.15);
    this.scene.add(this.hemi);
    const m = (this.moon = new THREE.DirectionalLight(0xa9cbe0, 2.7));
    m.castShadow = true;
    m.shadow.mapSize.setScalar(handheld ? 1024 : 2048);
    Object.assign(m.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 70 });
    m.shadow.bias = -0.0006;
    m.shadow.normalBias = 0.04;
    m.shadow.intensity = 0.92;
    this.scene.add(m, m.target);
    this.lantern = new THREE.PointLight(0xffb676, 46, 19, 1.5);
    this.scene.add(this.lantern);
    for (let i = 0; i < (handheld ? 3 : 6); i++) {
      const l = new THREE.PointLight(0xffffff, 0, 12, 1.8);
      this.scene.add(l);
      this.flashes.push({ l, t: 0, d: 1, i: 0 });
    }

    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: handheld ? 0 : 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.36, 0.5, 1.0);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GRADE as never);
    this.composer.addPass(this.grade);
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.moon.castShadow = q !== 'low';
    const s = q === 'high' && !this.handheld ? 2048 : 1024;
    if (this.moon.shadow.mapSize.x !== s) {
      this.moon.shadow.mapSize.set(s, s);
      this.moon.shadow.map?.dispose();
      this.moon.shadow.map = null;
    }
    for (const t of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      t.samples = q === 'high' && !this.handheld ? 4 : 0;
      t.dispose();
    }
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    const H = HANDHELD[this.quality];
    const pr = this.handheld ? Math.min(devicePixelRatio, H.ratio, Math.sqrt(H.pixels / (w * h))) : Math.min(devicePixelRatio, this.quality === 'high' ? 1.5 : 1) * (this.quality === 'low' ? 0.75 : 1);
    // On a phone a hero is under a centimetre tall, so the camera comes in a little.
    if (this.handheld) this.zoom = h < 500 ? 0.9 : 1;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    // Keep a similar amount of battlefield visible on narrow windows.
    this.camera.fov = 36 * Math.min(1.35, Math.max(1, 1.6 / this.camera.aspect));
    this.camera.updateProjectionMatrix();
  }

  /** amount 0..1; direction makes the camera recoil along the blow. */
  shake(amount: number, dx = 0, dz = 0) {
    this.trauma = Math.min(1, this.trauma + amount * this.shakeScale);
    this.kick.x += dx * amount * 1.1 * this.shakeScale;
    this.kick.y += dz * amount * 1.1 * this.shakeScale;
  }
  impact(a: number) { this.punch = Math.max(this.punch, a); this.fovPunch = Math.max(this.fovPunch, a); }

  flash(x: number, y: number, z: number, color: number, intensity: number, dur = 0.25, dist = 11) {
    let f = this.flashes[0];
    for (const g of this.flashes) if (g.t <= 0) { f = g; break; } else if (g.t < f.t) f = g;
    f.l.position.set(x, y, z);
    f.l.color.setHex(color);
    f.l.distance = dist;
    f.t = f.d = dur;
    f.i = intensity;
  }

  /** realDt drives the camera, so hit-stop never freezes the shake. */
  update(realDt: number, x: number, z: number, leadX = 0, leadZ = 0) {
    this.t += realDt;
    const k = 1 - Math.exp(-realDt * 7);
    this.focus.x += (x + leadX - this.focus.x) * k;
    this.focus.z += (z + leadZ - this.focus.z) * k;
    this.trauma = Math.max(0, this.trauma - realDt * 1.9);
    this.kick.multiplyScalar(Math.exp(-realDt * 11));
    this.punch *= Math.exp(-realDt * 7);
    this.fovPunch *= Math.exp(-realDt * 9);
    this.hurt *= Math.exp(-realDt * 3.4);
    this.gold *= Math.exp(-realDt * 1.6);
    const s = this.trauma * this.trauma * 0.75, t = this.t * 31;
    const sx = (Math.sin(t) + Math.sin(t * 1.73 + 2)) * 0.5 * s, sy = (Math.sin(t * 1.31 + 1) + Math.sin(t * 2.1)) * 0.5 * s;
    const cam = this.camera;
    cam.position.set(this.focus.x + this.offset.x * this.zoom + sx + this.kick.x, this.offset.y * this.zoom + sy, this.focus.z + this.offset.z * this.zoom + this.kick.y);
    cam.lookAt(this.focus.x + sx * 0.6 + this.kick.x, 0.9 + sy * 0.4, this.focus.z + this.kick.y);
    cam.rotateZ(Math.sin(t * 0.9) * s * 0.02);
    const zoomIn = 1 + this.fovPunch * 0.05;
    if (Math.abs(cam.zoom - zoomIn) > 1e-4) { cam.zoom = zoomIn; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld(); // lookAt leaves the inverse stale, which would skew aiming and labels

    reveal.value.set(x, 1, z, 1).applyMatrix4(cam.matrixWorldInverse);
    this.moon.target.position.set(this.focus.x, 0, this.focus.z);
    this.moon.position.set(this.focus.x - 14, 30, this.focus.z - 17);
    this.lantern.position.set(x + 0.8, 5.6, z + 2.6);
    this.lantern.intensity = 52 * (0.94 + 0.06 * Math.sin(this.t * 9) * Math.sin(this.t * 5.3));
    for (const f of this.flashes) {
      f.t = Math.max(0, f.t - realDt);
      f.l.intensity = f.i * (f.t / f.d) ** 2;
    }
    const u = this.grade.uniforms;
    u.uTime.value = this.t;
    u.uHurt.value = this.hurt;
    u.uLow.value += (this.low - u.uLow.value) * k;
    u.uPunch.value = this.punch;
    u.uGold.value = this.gold;
  }

  /** Rough size of everything drawn into: the picture, its depth, the bloom chain, shadows and the page's own buffers. */
  get megabytes() {
    const { width: w, height: h } = this.renderer.domElement, t = this.composer.renderTarget2, s = this.moon.castShadow ? this.moon.shadow.mapSize.x ** 2 * 4 : 0;
    return (w * h * (8 + 12 * Math.max(1, t.samples) * +(t.samples > 0) + 4 + 7.4 + 12) + s) / 1048576;
  }

  set fade(v: number) { this.grade.uniforms.uFade.value = v; }

  render() {
    this.renderer.info.reset();
    this.composer.render();
  }
}
