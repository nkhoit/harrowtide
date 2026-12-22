import * as THREE from 'three';
import type { View } from './view';

/** Atlas tiles in public/tex/vfx.webp, reading order. SOFT is a generated radial glow. */
export const T = { SMOKE0: 0, SMOKE1: 1, SMOKE2: 2, SMOKE3: 3, FLAME0: 4, FLAME1: 5, FLAME2: 6, FLAME3: 7, GLINT: 8, STAR: 9, STREAK: 10, SPLASH: 11, SHARD: 12, CHIP: 13, BLOOD: 14, RING: 15, SOFT: 16 } as const;
/** Ground decal tiles. */
export const D = { BLOOD0: 0, BLOOD1: 1, BLOOD2: 2, BLOOD3: 3, CRACK: 4, RUNE: 5, SCORCH: 6, FROST: 7 } as const;

export type RGB = [number, number, number];
export const COL: Record<string, RGB> = {
  phys: [1.5, 1.25, 1.0], fire: [3.2, 1.15, 0.28], cold: [0.65, 1.7, 3.0], lightning: [1.7, 1.6, 3.6], poison: [0.8, 2.3, 0.35],
  blood: [0.17, 0.008, 0.007], ichor: [0.06, 0.13, 0.11], gold: [3.2, 1.9, 0.5], violet: [1.9, 0.65, 3.2], soul: [0.5, 2.2, 2.0], steel: [1.3, 1.45, 1.6], bone: [0.75, 0.68, 0.55], dust: [0.2, 0.18, 0.15], smoke: [0.09, 0.09, 0.1], amber: [2.8, 1.5, 0.3], saffron: [3.0, 1.7, 0.45],
};
const R = Math.random;
const rr = (a: number, b: number) => a + (b - a) * R();

export interface Burst {
  n: number; tile: number | readonly number[]; col: RGB; a?: number;
  speed?: [number, number]; up?: [number, number];
  dir?: number; cone?: number; // direction (radians, atan2(x, z)) and half-spread; omit for all around
  size?: [number, number]; grow?: number; life?: [number, number];
  drag?: number; grav?: number; stretch?: number; spin?: number; spread?: number;
  add?: boolean; splat?: boolean; bounce?: boolean; inward?: boolean;
}

const MAXP = 7000;
class Particles {
  x = new Float32Array(MAXP); y = new Float32Array(MAXP); z = new Float32Array(MAXP);
  vx = new Float32Array(MAXP); vy = new Float32Array(MAXP); vz = new Float32Array(MAXP);
  t = new Float32Array(MAXP); life = new Float32Array(MAXP); s0 = new Float32Array(MAXP); s1 = new Float32Array(MAXP);
  r = new Float32Array(MAXP); g = new Float32Array(MAXP); b = new Float32Array(MAXP); a = new Float32Array(MAXP);
  rot = new Float32Array(MAXP); rv = new Float32Array(MAXP); drag = new Float32Array(MAXP); grav = new Float32Array(MAXP);
  tile = new Uint8Array(MAXP); st = new Float32Array(MAXP); fl = new Uint8Array(MAXP); // 1 additive, 2 splat, 4 bounce
  n = 0;
  kill(i: number) {
    const j = --this.n;
    if (i === j) return;
    for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 't', 'life', 's0', 's1', 'r', 'g', 'b', 'a', 'rot', 'rv', 'drag', 'grav', 'tile', 'st', 'fl'] as const) this[k][i] = this[k][j];
  }
}

class Quads {
  mesh: THREE.Mesh;
  pos: Float32Array; col: Float32Array; vel: Float32Array; mis: Float32Array;
  n = 0;
  private attrs: THREE.InstancedBufferAttribute[];
  constructor(tex: THREE.Texture, additive: boolean, public max: number, order: number) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.attrs = [mk(4), mk(4), mk(4), mk(2)];
    ['iPos', 'iCol', 'iVel', 'iMis'].forEach((k, i) => g.setAttribute(k, this.attrs[i]));
    [this.pos, this.col, this.vel, this.mis] = this.attrs.map((a) => a.array as Float32Array);
    const m = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: tex } }, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        attribute vec4 iPos, iCol, iVel; attribute vec2 iMis; varying vec2 vUv; varying vec4 vCol; varying float vTile;
        void main(){
          vec4 mv = viewMatrix * vec4(iPos.xyz, 1.);
          vec2 p = position.xy; vec2 q;
          if (iVel.w > 0.) {
            vec2 v = (viewMatrix * vec4(iVel.xyz, 0.)).xy; float l = length(v); vec2 d = l > 1e-3 ? v / l : vec2(1., 0.);
            q = d * p.x * iPos.w * (1. + l * iVel.w) + vec2(-d.y, d.x) * p.y * iPos.w;
          } else { float c = cos(iMis.x), s = sin(iMis.x); q = mat2(c, s, -s, c) * p * iPos.w; }
          mv.xy += q; mv.z += .35;
          vUv = p + .5; vCol = iCol; vTile = iMis.y + .5;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uTex; varying vec2 vUv; varying vec4 vCol; varying float vTile;
        void main(){
          float k;
          float tl = floor(vTile); if (tl > 15.) { float d = length(vUv - .5) * 2.; k = pow(max(0., 1. - d), 2.2); }
          else { vec2 c = vec2(mod(tl, 4.), 3. - floor(tl / 4.)); k = max(0., texture2D(uTex, (c + clamp(vUv, .01, .99)) / 4.).r - .035) * 1.036; }
          float a = k * vCol.a; if (a < .004) discard;
          gl_FragColor = vec4(vCol.rgb * a ${additive ? '* .62' : ''}, a);
        }`,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }
  put(x: number, y: number, z: number, s: number, r: number, g: number, b: number, a: number, rot: number, tile: number, vx = 0, vy = 0, vz = 0, st = 0) {
    const i = this.n;
    if (i >= this.max) return;
    this.n++;
    const o = i * 4;
    this.pos[o] = x; this.pos[o + 1] = y; this.pos[o + 2] = z; this.pos[o + 3] = s;
    this.col[o] = r; this.col[o + 1] = g; this.col[o + 2] = b; this.col[o + 3] = a;
    this.vel[o] = vx; this.vel[o + 1] = vy; this.vel[o + 2] = vz; this.vel[o + 3] = st;
    this.mis[i * 2] = rot; this.mis[i * 2 + 1] = tile;
  }
  flush() {
    const g = this.mesh.geometry as THREE.InstancedBufferGeometry;
    g.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    for (const a of this.attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = this.n > 0; }
    this.n = 0;
  }
}

/** Ground quads that fade by themselves on the GPU; a ring buffer recycles the oldest. */
class Decals {
  mesh: THREE.Mesh;
  private at = 0;
  private A: THREE.InstancedBufferAttribute; private B: THREE.InstancedBufferAttribute; private C: THREE.InstancedBufferAttribute;
  private dirty = false;
  constructor(tex: THREE.Texture, additive: boolean, private max: number, order: number, public time: { value: number }) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, -0.5]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.A = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.B = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.C = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    g.setAttribute('iA', this.A); g.setAttribute('iB', this.B); g.setAttribute('iC', this.C);
    g.instanceCount = max;
    const m = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: tex }, uTime: time }, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      vertexShader: /* glsl */ `
        attribute vec4 iA, iB, iC; uniform float uTime; varying vec2 vUv; varying vec4 vCol; varying float vTile;
        void main(){
          float age = uTime - iC.x; float k = age < 0. || age > iC.y ? 0. : 1.;
          float c = cos(iA.w), s = sin(iA.w); vec2 p = position.xz * iA.z * k * mix(.55, 1., smoothstep(0., .12, age));
          vUv = vec2(position.x, -position.z) + .5; vTile = iC.z + .5; // half a tile of slack: interpolation may round either way
          vCol = vec4(iB.rgb, iB.a * (1. - smoothstep(iC.y * .6, iC.y, age)));
          gl_Position = projectionMatrix * viewMatrix * vec4(iA.x + p.x * c + p.y * s, .018 + iC.w * .0001, iA.y - p.x * s + p.y * c, 1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uTex; varying vec2 vUv; varying vec4 vCol; varying float vTile;
        void main(){ float tl = floor(vTile); vec2 c = vec2(mod(tl, 4.), 1. - floor(tl / 4.));
          float a = max(0., texture2D(uTex, (c + clamp(vUv, .01, .99)) / vec2(4., 2.)).r - .02) * vCol.a; ${additive ? '' : 'a = min(vCol.a, a * 1.9);'} if (a < .004) discard; gl_FragColor = vec4(vCol.rgb * a, a); }`,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    for (let i = 0; i < max; i++) this.C.setXYZW(i, -1e4, 1, 0, 0);
  }
  add(x: number, z: number, size: number, rot: number, tile: number, c: RGB, a: number, life: number) {
    const i = this.at;
    this.at = (i + 1) % this.max;
    this.A.setXYZW(i, x, z, size, rot);
    this.B.setXYZW(i, c[0], c[1], c[2], a);
    this.C.setXYZW(i, this.time.value, life, tile, i % 100);
    this.dirty = true;
  }
  clear() { for (let i = 0; i < this.max; i++) this.C.setX(i, -1e4); this.dirty = true; }
  flush() { if (this.dirty) { this.A.needsUpdate = this.B.needsUpdate = this.C.needsUpdate = true; this.dirty = false; } }
}

type Kind = 'arc' | 'trail' | 'ring' | 'burst' | 'zone' | 'tele' | 'beam' | 'pillar';
interface Shape { kind: Kind; mesh: THREE.Mesh; u: Record<string, THREE.IUniform>; t: number; d: number; on: boolean; hold: boolean; follow?: () => { x: number; z: number; yaw?: number } | null; drive?: (dt: number) => number }

const VERT: Record<Kind, string> = {
  arc: `vec3 p = position; float a = (uv.x - .5) * 2. * uA.x; float r = mix(uA.y, uA.z, uv.y); p = vec3(sin(a) * r, 0., cos(a) * r); p.y += sin(a * .5 * uA.w) * r * .22 * uA.w;`,
  trail: `vec3 p = position;`,
  ring: `float r = mix(uA.x, uA.y, 1. - pow(1. - uT, 2.4)); float wd = uA.z * .62 * (1. - uT * .6); float q = r + (uv.y - .5) * 2. * wd; float a = uv.x * 6.28318; vec3 p = vec3(sin(a) * q, sin(uv.y * 3.14) * wd * uA.w * (1. - uT), cos(a) * q);`,
  burst: `vec3 p = position * mix(uA.x, uA.y, 1. - pow(1. - uT, 3.));`,
  zone: `vec3 p = vec3(position.x, 0., position.z) * uA.x;`,
  tele: `vec3 p = vec3(position.x, 0., position.z); if (uA.w > .5) p = vec3((uv.x - .5) * uA.y * 2., 0., uv.y * uA.x); else p *= uA.x;`,
  beam: `vec3 p = vec3((uv.x - .5) * 2. * uA.y, uA.z, uv.y * uA.x);`,
  pillar: `vec3 p = vec3(position.x * uA.y, position.y * uA.x, position.z * uA.y);`,
};
const FRAG: Record<Kind, string> = {
  arc: `float sw = uDir > 0. ? vU.x : 1. - vU.x; float head = uT * 1.55; float tail = clamp((head - sw) / .8, 0., 1.);
    float n = texture2D(uNoise, vec2(sw * 1.6 - uT * .9, vU.y * .55 + uSeed)).r;
    float body = step(sw, head) * (1. - tail); float er = smoothstep(tail * .95, tail * .95 + .25, n + .18 * vU.y);
    float edge = smoothstep(.0, .35, vU.y) * smoothstep(1., .86, vU.y); float core = smoothstep(.72, .93, vU.y) * smoothstep(1., .95, vU.y);
    float k = body * er * edge * smoothstep(0., .08, sw) * smoothstep(1., .9, sw); a = k * (.42 + .6 * vU.y); a *= .5 / (1. + max(0., uA.z - 4.5) * .3); col = uC * (.55 + n * .7) + vec3(.9) * core * k; a += core * k * .35;`,
  trail: `float age = uA.x - vU.x, t = clamp(age / uA.y, 0., 1.), v = vU.y; float n = texture2D(uNoise, vec2(vU.x * 1.1 - uTime * .5, v * .6 + uSeed)).r;
    float lit = smoothstep(0., .015, age) * smoothstep(0., .2, vU.x) * smoothstep(1.02, .85, vU.x); float er = smoothstep(t * 1.05 - .15, t * 1.05 + .2, n * .7 + (1. - abs(v - .7)) * .4);
    float body = v < .7 ? pow(v / .7, 2.6) : pow((1. - v) / .3, 2.4) * .4, core = smoothstep(.62, .69, v) * smoothstep(.735, .7, v), lead = smoothstep(.16, 0., age) * smoothstep(.1, .6, v) * smoothstep(.95, .72, v);
    a = lit * er * (1. - t) * (body * (.07 + n * .2) + core * .3 * (1. - t * .6) + lead * .12); col = uC * (.6 + n * .6) + vec3(.6) * core * (1. - t);`,
  ring: `float n = texture2D(uNoise, vec2(vU.x * 6., uT * .5 + uSeed)).r; float e = 1. - abs(vU.y - .5) * 2.; e = clamp(e, 0., 1.); a = (pow(e, 2.2) * .5 + smoothstep(.8, 1., e) * .35) * (1. - uT) * (1. - .75 * smoothstep(n - .1, n + .35, uT * 1.1)); col = uC * (.6 + e * e * .5);`,
  burst: `float f = pow(clamp(1. - abs(dot(normalize(vN), normalize(vV))), 0., 1.), 1.7); float n = texture2D(uNoise, vU * vec2(3., 2.) + uSeed + uT * .25).r; a = (f * .42 + .04) * smoothstep(uT, uT + .3, n + .12) * (1. - uT * uT); col = uC * (.5 + n * .7);`,
  zone: `vec2 q = (vU - .5) * 2.; float r = length(q); float an = atan(q.x, q.y); float n = texture2D(uNoise, vec2(an / 6.28318 * 3., r * .7 - uTime * .16) + uSeed).r; float n2 = texture2D(uNoise, q * .45 + vec2(uTime * .05, -uTime * .07)).r;
    float rim = smoothstep(.86, .97, r) * smoothstep(1., .985, r); a = (rim * .3 + smoothstep(1., .5, r) * n * n2 * uA.y * .34 + smoothstep(.7, .98, r) * smoothstep(1., .97, r) * .2 * n) * uIn; col = uC;`,
  tele: `float r = uA.w > .5 ? vU.y : length((vU - .5) * 2.); float ed = uA.w > .5 ? max(smoothstep(.9, .99, abs(vU.x - .5) * 2.), smoothstep(.97, .995, vU.y)) : smoothstep(.93, .985, r) * smoothstep(1., .99, r);
    if (uA.w < .5 && r > 1.) discard; float fill = step(r, uT); float lead = smoothstep(.1, 0., abs(r - uT)) * step(r, uT + .02); a = ed * .7 + .1 + fill * .13 + lead * .3; col = uC;`,
  beam: `float x = abs(vU.x - .5) * 2.; float n = texture2D(uNoise, vec2(vU.y * uA.x * .12 - uTime * 2.6, vU.x * .5)).r; float n2 = texture2D(uNoise, vec2(vU.y * uA.x * .3 - uTime * 4.1, vU.x + .3)).r;
    float w = .55 + n * .45; float g = smoothstep(w, 0., x); a = (g * g * .34 + smoothstep(.22 * w, 0., x) * .7) * smoothstep(0., .06, vU.y) * smoothstep(1., .93, vU.y + n2 * .06) * uIn; col = mix(uC, vec3(2.6), smoothstep(.3, 0., x) * .7) * (.7 + n2 * .7);`,
  pillar: `float n = texture2D(uNoise, vec2(vU.x * 2., vU.y * .6 - uTime * .5) + uSeed).r; vec2 nh = normalize(vN.xz), vh = normalize(vV.xz); float f = pow(abs(dot(nh, vh)), 5.); a = (f * .2 + pow(f, 5.) * .16) * pow(1. - vU.y, 1.3) * (.35 + n * .8) * uIn * uA.z; col = uC;`,
};

const DIG = '0123456789KM!+';
export class Fx {
  time = { value: 0 };
  private p = new Particles();
  private add: Quads; private mix: Quads;
  private dMix: Decals; private dAdd: Decals;
  private shapes: Shape[] = [];
  private geo: Record<Kind, THREE.BufferGeometry>;
  private noise: THREE.DataTexture;
  private bolts: { pts: number[]; w: number; c: RGB; t: number; d: number }[] = [];
  private boltMesh: THREE.Mesh; private boltPos: Float32Array; private boltCol: Float32Array;
  private gibs: { x: number; y: number; z: number; vx: number; vy: number; vz: number; rx: number; ry: number; w: number; s: number; t: number; k: number; bleed: number }[] = [];
  private gibMesh: THREE.InstancedMesh[] = [];
  private nums: { x: number; y: number; z: number; vx: number; vy: number; t: number; d: number; s: number; c: RGB; txt: string; crit: boolean }[] = [];
  private numMesh: THREE.Mesh; private nA: THREE.InstancedBufferAttribute; private nB: THREE.InstancedBufferAttribute; private nC: THREE.InstancedBufferAttribute;
  density = 1;
  private heat = 0; // recent explosions; chains share brightness instead of adding up to a white screen

  constructor(private view: View, atlas: THREE.Texture, decals: THREE.Texture) {
    const sc = view.scene;
    this.add = new Quads(atlas, true, 7000, 12);
    this.mix = new Quads(atlas, false, 4000, 11);
    this.dMix = new Decals(decals, false, 700, 1, this.time);
    this.dAdd = new Decals(decals, true, 160, 2, this.time);
    sc.add(this.dMix.mesh, this.dAdd.mesh, this.mix.mesh, this.add.mesh);

    // Tileable value noise for eroding the shapes.
    const N = 128, px = new Uint8Array(N * N * 4), lat = (f: number) => Array.from({ length: f * f }, () => R());
    const oct = [4, 8, 16, 32].map((f) => ({ f, l: lat(f) }));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let v = 0, am = 0.5;
      for (const { f, l } of oct) {
        const u = (x / N) * f, w = (y / N) * f, i = Math.floor(u), j = Math.floor(w), a = u - i, b = w - j, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b);
        const q = (X: number, Y: number) => l[(Y % f) * f + (X % f)];
        v += am * ((q(i, j) * (1 - s) + q(i + 1, j) * s) * (1 - t) + (q(i, j + 1) * (1 - s) + q(i + 1, j + 1) * s) * t);
        am *= 0.5;
      }
      const c = Math.max(0, Math.min(255, (v - 0.22) * 1.85 * 255));
      px.set([c, c, c, 255], (y * N + x) * 4);
    }
    this.noise = new THREE.DataTexture(px, N, N);
    this.noise.wrapS = this.noise.wrapT = THREE.RepeatWrapping;
    this.noise.magFilter = this.noise.minFilter = THREE.LinearFilter;
    this.noise.needsUpdate = true;

    const strip = new THREE.PlaneGeometry(1, 1, 48, 6), disc = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.geo = { arc: strip, trail: strip, ring: new THREE.PlaneGeometry(1, 1, 72, 4), burst: new THREE.IcosahedronGeometry(1, 4), zone: disc, tele: disc, beam: new THREE.PlaneGeometry(1, 1), pillar: new THREE.CylinderGeometry(1, 1, 1, 20, 1, true).translate(0, 0.5, 0) };

    const g = new THREE.BufferGeometry(), MB = 6 * 1400;
    this.boltPos = new Float32Array(MB * 3); this.boltCol = new Float32Array(MB * 4);
    g.setAttribute('position', new THREE.BufferAttribute(this.boltPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aC', new THREE.BufferAttribute(this.boltCol, 4).setUsage(THREE.DynamicDrawUsage));
    this.boltMesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'attribute vec4 aC; varying vec4 vC; void main(){ vC = aC; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
      fragmentShader: 'varying vec4 vC; void main(){ float e = clamp(1. - abs(vC.a), 0., 1.); gl_FragColor = vec4(vC.rgb * (pow(e, 2.) + smoothstep(.62, .95, e) * 2.), 1.); }',
    }));
    this.boltMesh.frustumCulled = false;
    this.boltMesh.renderOrder = 13;
    sc.add(this.boltMesh);

    const lump = (base: THREE.BufferGeometry, j: number) => {
      const p2 = base.getAttribute('position'), seen = new Map<string, number>();
      for (let i = 0; i < p2.count; i++) {
        const key = `${p2.getX(i).toFixed(3)},${p2.getY(i).toFixed(3)},${p2.getZ(i).toFixed(3)}`;
        if (!seen.has(key)) seen.set(key, 1 + (R() - 0.5) * j);
        const k = seen.get(key)!;
        p2.setXYZ(i, p2.getX(i) * k, p2.getY(i) * k, p2.getZ(i) * k);
      }
      base.computeVertexNormals();
      return base;
    };
    const flesh = lump(new THREE.IcosahedronGeometry(0.13, 1), 0.8).scale(1.25, 0.75, 0.95);
    const bone = lump(new THREE.CapsuleGeometry(0.035, 0.26, 3, 6), 0.35);
    const plate = lump(new THREE.TetrahedronGeometry(0.19, 1), 0.7).scale(1, 0.35, 1);
    [[flesh, 0x4a1210, 0.42], [bone, 0xa3957a, 0.75], [plate, 0x3c474a, 0.5]].forEach(([geo, c, ro]) => {
      const m = new THREE.InstancedMesh(geo as THREE.BufferGeometry, new THREE.MeshStandardMaterial({ color: c as number, roughness: ro as number }), 220);
      m.count = 0; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      this.gibMesh.push(m); sc.add(m);
    });

    const cv = document.createElement('canvas');
    cv.width = 1024; cv.height = 96;
    const cx = cv.getContext('2d')!;
    cx.font = '700 78px "Cinzel", Georgia, serif'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.lineJoin = 'round';
    [...DIG].forEach((ch, i) => {
      const X = (i + 0.5) * (1024 / DIG.length);
      cx.strokeStyle = '#000'; cx.lineWidth = 15; cx.strokeText(ch, X, 50);
      cx.fillStyle = '#fff'; cx.fillText(ch, X, 50);
    });
    const nt = new THREE.CanvasTexture(cv);
    const ng = new THREE.InstancedBufferGeometry();
    ng.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    ng.setIndex([0, 1, 2, 0, 2, 3]);
    const NM = 900;
    this.nA = new THREE.InstancedBufferAttribute(new Float32Array(NM * 4), 4); this.nB = new THREE.InstancedBufferAttribute(new Float32Array(NM * 4), 4); this.nC = new THREE.InstancedBufferAttribute(new Float32Array(NM * 2), 2);
    ng.setAttribute('iA', this.nA); ng.setAttribute('iB', this.nB); ng.setAttribute('iC', this.nC);
    this.numMesh = new THREE.Mesh(ng, new THREE.ShaderMaterial({
      uniforms: { uTex: { value: nt } }, transparent: true, depthTest: false, depthWrite: false,
      vertexShader: `attribute vec4 iA, iB; attribute vec2 iC; varying vec2 vUv; varying vec4 vC;
        void main(){ vec4 mv = viewMatrix * vec4(iA.xyz, 1.); mv.xy += (position.xy * vec2(.78, 1.) + vec2(iC.x, 0.)) * iA.w; vUv = vec2((iC.y + position.x + .5) / ${DIG.length}., position.y + .5); vC = iB; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: 'uniform sampler2D uTex; varying vec2 vUv; varying vec4 vC; void main(){ vec4 t = texture2D(uTex, vUv); if (t.a < .02) discard; gl_FragColor = vec4(vC.rgb * t.r, t.a * vC.a); }',
    }));
    this.numMesh.frustumCulled = false; this.numMesh.renderOrder = 30;
    sc.add(this.numMesh);
  }

  // -------------------------------------------------------------- particles
  burst(x: number, y: number, z: number, o: Burst) {
    const P = this.p, n = Math.max(1, Math.round(o.n * this.density * (P.n > 4500 ? 0.4 : 1)));
    for (let k = 0; k < n; k++) {
      if (P.n >= MAXP) return;
      const i = P.n++;
      const an = o.dir === undefined ? R() * 6.283 : o.dir + (R() + R() - 1) * (o.cone ?? 0.5);
      const sp = o.speed ? rr(o.speed[0], o.speed[1]) : 0, sd = o.spread ?? 0.15;
      const ox = Math.sin(an), oz = Math.cos(an);
      P.x[i] = x + ox * sd * R() + (R() - 0.5) * sd; P.y[i] = Math.max(0.03, y + (R() - 0.5) * sd * 1.4); P.z[i] = z + oz * sd * R() + (R() - 0.5) * sd;
      P.life[i] = o.life ? rr(o.life[0], o.life[1]) : 0.5;
      if (o.inward) { P.x[i] = x + ox * sd; P.z[i] = z + oz * sd; P.vx[i] = (-ox * sd) / P.life[i]; P.vz[i] = (-oz * sd) / P.life[i]; }
      else { P.vx[i] = ox * sp; P.vz[i] = oz * sp; }
      P.vy[i] = o.up ? rr(o.up[0], o.up[1]) : 0;
      P.t[i] = 0;
      const s = o.size ? rr(o.size[0], o.size[1]) : 0.3;
      P.s0[i] = s; P.s1[i] = s * (o.grow ?? 1);
      P.r[i] = o.col[0]; P.g[i] = o.col[1]; P.b[i] = o.col[2]; P.a[i] = o.a ?? 1;
      P.rot[i] = R() * 6.283; P.rv[i] = (R() - 0.5) * (o.spin ?? 2);
      P.drag[i] = o.drag ?? 2; P.grav[i] = o.grav ?? 0;
      P.tile[i] = typeof o.tile === 'number' ? o.tile : o.tile[Math.floor(R() * o.tile.length)];
      P.st[i] = o.stretch ?? 0;
      P.fl[i] = (o.add === false ? 0 : 1) | (o.splat ? 2 : 0) | (o.bounce ? 4 : 0);
    }
  }
  /** One-frame sprite, for things that move by themselves. */
  sprite(x: number, y: number, z: number, size: number, tile: number, c: RGB, a = 1, rot = 0) { this.add.put(x, y, z, size, c[0], c[1], c[2], a, rot, tile); }

  // -------------------------------------------------------------- composites
  blood(x: number, y: number, z: number, dir: number, power: number, ichor = false) {
    const c = ichor ? COL.ichor : COL.blood;
    this.burst(x, y, z, { n: 5 + power * 9, tile: [T.BLOOD, T.SPLASH, T.CHIP], col: c, dir, cone: 0.75, speed: [2, 6 + power * 6], up: [0.5, 3.5 + power * 2], size: [0.1, 0.3 + power * 0.12], life: [0.35, 0.8], grav: 17, drag: 1.2, stretch: 0.09, add: false, splat: true });
    this.burst(x, y, z, { n: 2 + power * 2, tile: [T.SMOKE1, T.SMOKE2], col: [c[0] * 1.3, c[1] * 1.6, c[2] * 1.6], a: 0.55, dir, cone: 0.6, speed: [1, 3 + power * 2], up: [0, 1.2], size: [0.5, 0.9 + power * 0.3], grow: 1.8, life: [0.25, 0.5], drag: 4, add: false });
  }
  splat(x: number, z: number, size: number, dir: number, ichor = false) {
    this.dMix.add(x, z, size, dir - Math.PI / 2, dir === 0 ? [D.BLOOD0, D.BLOOD2][Math.floor(R() * 2)] : [D.BLOOD1, D.BLOOD3][Math.floor(R() * 2)], ichor ? [0.02, 0.045, 0.04] : [0.062, 0.004, 0.004], 0.8, rr(11, 18));
  }
  sparks(x: number, y: number, z: number, dir: number, n: number, c: RGB = COL.gold, cone = 0.9) {
    this.burst(x, y, z, { n, tile: T.STREAK, col: c, dir, cone, speed: [5, 15], up: [0.5, 6], size: [0.12, 0.26], life: [0.12, 0.38], grav: 14, drag: 2.5, stretch: 0.14, bounce: true });
  }
  hit(x: number, y: number, z: number, size: number, c: RGB, a = 1) {
    this.burst(x, y, z, { n: 1, tile: T.STAR, col: c, a: a * 0.75, size: [size, size * 1.2], grow: 1.5, life: [0.08, 0.12], spread: 0 });
    this.burst(x, y, z, { n: 1, tile: T.SPLASH, col: c, a: a * 0.5, size: [size * 0.8, size], grow: 1.7, life: [0.1, 0.16], spread: 0 });
  }
  dust(x: number, z: number, r: number, n: number) {
    this.burst(x, 0.15, z, { n, tile: [T.SMOKE0, T.SMOKE1, T.SMOKE2], col: COL.dust, a: 0.5, speed: [r * 1.2, r * 3], up: [0.2, 1.1], size: [0.7, 1.5], grow: 2, life: [0.45, 1.1], drag: 4, spread: r * 0.25, add: false });
  }
  rocks(x: number, z: number, r: number, n: number) {
    this.burst(x, 0.2, z, { n, tile: T.CHIP, col: [0.22, 0.2, 0.17], speed: [1, r * 2], up: [3, 8.5], size: [0.12, 0.34], life: [0.5, 1], grav: 20, drag: 0.6, spin: 14, spread: r * 0.5, add: false, bounce: true });
  }
  explosion(x: number, z: number, r: number, c: RGB, smoke = true) {
    const k = r / 2.5, q = 1 / (1 + this.heat * 0.5), hue = c;
    this.heat += Math.min(2, k);
    c = [c[0] * q, c[1] * q, c[2] * q];
    this.shape('burst', x, 0.5, z, 0.32, c, [r * 0.3, r * 0.95, 0, 0]);
    this.ring(x, z, r * 0.2, r * 1.2, c, 0.4);
    this.burst(x, 0.6, z, { n: 11 * k * Math.max(0.3, q), tile: [T.FLAME2, T.FLAME1, T.FLAME0], col: c, a: 0.62, speed: [r, r * 3.4], up: [0.5, 3.5], size: [0.7 * k, 1.5 * k], grow: 1.5, life: [0.2, 0.48], drag: 4.5, spread: r * 0.2 });
    this.burst(x, 0.5, z, { n: 14 * k * Math.max(0.35, q), tile: T.STREAK, col: hue, speed: [5, 15 * k], up: [1, 8], size: [0.12, 0.26], life: [0.25, 0.6], grav: 15, stretch: 0.12, bounce: true });
    this.burst(x, 0.5, z, { n: 1, tile: T.SOFT, col: c, a: 0.42, size: [r * 2.2, r * 2.4], grow: 1.2, life: [0.12, 0.16], spread: 0 });
    if (smoke) this.burst(x, 0.7, z, { n: 7 * k, tile: [T.SMOKE0, T.SMOKE2], col: COL.smoke, a: 0.5, speed: [0.5, r * 1.3], up: [0.8, 2.4], size: [1 * k, 1.9 * k], grow: 2, life: [0.6, 1.3], drag: 2.5, spread: r * 0.3, add: false });
    this.view.flash(x, 1.6, z, new THREE.Color(hue[0] / 3.5, hue[1] / 3.5, hue[2] / 3.5).getHex(), 34 * Math.min(2, k) * q, 0.28, 6 + r * 2.4);
  }
  frostburst(x: number, z: number, r: number) {
    this.ring(x, z, r * 0.15, r * 1.05, COL.cold, 0.5, 0.9);
    this.decal(D.FROST, x, z, r * 2.1, COL.cold, 0.1, 2.2, true);
    this.burst(x, 0.5, z, { n: r * 7, tile: [T.SHARD, T.SHARD, T.CHIP], col: [0.6, 1.4, 2.4], a: 0.75, speed: [r * 1.4, r * 3.4], up: [1, 6], size: [0.18, 0.5], life: [0.35, 0.75], grav: 15, drag: 2, spin: 12, bounce: true });
    this.burst(x, 0.4, z, { n: r * 4, tile: [T.SMOKE1, T.SMOKE0], col: [0.2, 0.4, 0.6], a: 0.25, speed: [r, r * 2.6], up: [0.1, 0.7], size: [0.9, 1.8], grow: 1.7, life: [0.4, 0.9], drag: 3.5 });
    this.view.flash(x, 1.5, z, 0x66bbff, 26, 0.3, 7 + r * 2);
  }
  gib(x: number, y: number, z: number, dir: number, power: number, n: number, mat: 'flesh' | 'bone' | 'plate') {
    for (let i = 0; i < n; i++) {
      if (this.gibs.length > 420) this.gibs.shift();
      const a = dir + (R() + R() - 1) * 1.25, s = rr(1.5, 5) + power * rr(2, 8);
      this.gibs.push({ x: x + (R() - 0.5) * 0.5, y: y + R() * 0.8, z: z + (R() - 0.5) * 0.5, vx: Math.sin(a) * s, vz: Math.cos(a) * s, vy: rr(2.5, 6.5) + power * 2, rx: R() * 6, ry: R() * 6, w: rr(6, 20), s: rr(0.6, 1.5),
        t: rr(5, 8), k: R() < 0.3 ? 1 : mat === 'flesh' ? 0 : mat === 'bone' ? 1 : 2, bleed: mat === 'flesh' ? 0.4 : 0 });
    }
  }
  number(x: number, y: number, z: number, v: number, crit: boolean, c: RGB) {
    if (this.nums.length > 70) { if (!crit || R() < 0.5) return; this.nums.shift(); }
    const n = Math.round(v), txt = (n >= 1e6 ? (n / 1e6).toFixed(0) + 'M' : n >= 10000 ? Math.round(n / 1000) + 'K' : String(n)) + (crit ? '!' : '');
    this.nums.push({ x: x + (R() - 0.5) * 0.7, y: y + 0.4, z, vx: (R() - 0.5) * 2.2, vy: crit ? 5.4 : 3.6, t: 0, d: crit ? 0.95 : 0.62, s: crit ? 0.56 : 0.36, c, txt, crit });
  }
  bolt(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: RGB = COL.lightning, w = 0.16, d = 0.2) {
    if (this.bolts.length > 90) this.bolts.shift();
    const L = Math.hypot(x1 - x0, y1 - y0, z1 - z0), n = Math.max(3, Math.min(14, Math.ceil(L * 1.6))), pts: number[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, j = i === 0 || i === n ? 0 : Math.min(0.6, L * 0.09);
      pts.push(x0 + (x1 - x0) * t + (R() - 0.5) * 2 * j, y0 + (y1 - y0) * t + (R() - 0.5) * 1.6 * j, z0 + (z1 - z0) * t + (R() - 0.5) * 2 * j);
    }
    this.bolts.push({ pts, w, c, t: d, d });
  }
  decal(tile: number, x: number, z: number, size: number, c: RGB, a: number, life: number, glow = false, rot = R() * 6.28) { (glow ? this.dAdd : this.dMix).add(x, z, size, rot, tile, c, a, life); }

  // -------------------------------------------------------------- shader shapes
  shape(kind: Kind, x: number, y: number, z: number, d: number, c: RGB, a: [number, number, number, number], yaw = 0, dir = 1, hold = false): Shape {
    let s = this.shapes.find((q) => !q.on && q.kind === kind);
    if (!s) {
      const u: Record<string, THREE.IUniform> = { uNoise: { value: this.noise }, uTime: this.time, uT: { value: 0 }, uIn: { value: 1 }, uSeed: { value: 0 }, uDir: { value: 1 }, uC: { value: new THREE.Vector3() }, uA: { value: new THREE.Vector4() } };
      const m = new THREE.ShaderMaterial({
        uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: kind === 'tele' ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor,
        vertexShader: `uniform vec4 uA; uniform float uT, uTime; varying vec2 vUv0; varying vec3 vN, vV; void main(){ vUv0 = uv; ${VERT[kind]} vec4 w = modelMatrix * vec4(p, 1.); vN = mat3(modelMatrix) * normal; vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: `uniform sampler2D uNoise; uniform vec4 uA; uniform vec3 uC; uniform float uT, uTime, uSeed, uDir, uIn; varying vec2 vUv0; varying vec3 vN, vV; void main(){ vec2 vU = clamp(vUv0, 0., 1.); float a = 0.; vec3 col = uC; ${FRAG[kind]} if (a < .003) discard; gl_FragColor = vec4(col * a, clamp(a, 0., 1.)); }`,
      });
      s = { kind, mesh: new THREE.Mesh(kind === 'trail' ? new THREE.BufferGeometry() : this.geo[kind], m), u, t: 0, d: 1, on: false, hold: false };
      s.mesh.frustumCulled = false;
      s.mesh.renderOrder = kind === 'tele' || kind === 'zone' ? 3 : 10;
      this.view.scene.add(s.mesh);
      this.shapes.push(s);
    }
    // Many overlapping effects each give up some brightness, so a screen full of them stays readable.
    let busy = 0;
    if (kind !== 'tele') { for (const q of this.shapes) if (q.on && q.kind !== 'tele' && q.d < 900) busy++; const k = 1 / (1 + Math.max(0, busy - 5) * 0.09); c = [c[0] * k, c[1] * k, c[2] * k]; }
    s.on = true; s.t = 0; s.d = d; s.hold = hold; s.follow = s.drive = undefined;
    s.mesh.visible = true;
    s.mesh.position.set(x, y, z);
    s.mesh.rotation.set(0, yaw, 0);
    s.u.uT.value = 0; s.u.uIn.value = hold ? 0 : 1; s.u.uSeed.value = R(); s.u.uDir.value = dir;
    (s.u.uC.value as THREE.Vector3).set(...c);
    (s.u.uA.value as THREE.Vector4).set(...a);
    return s;
  }
  slash(x: number, y: number, z: number, yaw: number, half: number, range: number, c: RGB, d: number, dir = 1, tilt = 0.6) { return this.shape('arc', x, y, z, d, c, [half * 1.12, range * 0.38, range * 1.04, tilt * dir], yaw, dir); }
  /**
   * The streak a blade leaves, built from where it really went, so it starts, stops and slows with the swing. `reach` carries
   * a fainter gust out to the distance the blow covers. Samples are [progress, base xyz, tip xyz, fighter x and z].
   */
  trail(cut: { at: number[][]; live: boolean }, reach: number, c: RGB, tail = 0.9) {
    const s = this.shape('trail', 0, 0, 0, 3, c, [0, tail, 0, 0]), g = s.mesh.geometry, V = [0, 0.25, 0.45, 0.6, 0.7, 0.82, 1], W = V.length, MAX = 64;
    if (!g.getAttribute('position')) {
      const ix: number[] = [];
      for (let i = 0; i < MAX - 1; i++) for (let j = 0; j < W - 1; j++) { const a = i * W + j; ix.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); }
      for (const [k, n] of [['position', 3], ['normal', 3], ['uv', 2]] as const) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(MAX * W * n), n).setUsage(THREE.DynamicDrawUsage));
      g.setIndex(ix);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    }
    const P = g.getAttribute('position') as THREE.BufferAttribute, U = g.getAttribute('uv') as THREE.BufferAttribute;
    let used = 0, age = 0;
    g.setDrawRange(0, 0);
    s.drive = (dt) => {
      const n = Math.min(MAX, cut.at.length);
      if (cut.live || n !== used) {
        used = n;
        for (let i = 0; i < n; i++) {
          const [u, bx, by, bz, tx, ty, tz, cx, cz] = cut.at[i], thin = 0.15 + 0.5 * (1 - Math.sin(Math.PI * Math.min(1, Math.max(0, u * 0.96 + 0.02))) ** 0.6), far = Math.hypot(tx - cx, tz - cz), k = Math.max(1.05, Math.min(1.8, reach / Math.max(0.6, far)));
          for (let j = 0; j < W; j++) {
            // The bright edge (v = 0.7) is where the tip passed.
            const v = V[j], w = v <= 0.7 ? thin + (1 - thin) * (v / 0.7) : 1, out = v <= 0.7 ? 1 : 1 + (k - 1) * ((v - 0.7) / 0.3);
            P.setXYZ(i * W + j, cx + (bx + (tx - bx) * w - cx) * out, Math.max(0.06, by + (ty - by) * w), cz + (bz + (tz - bz) * w - cz) * out);
            U.setXY(i * W + j, u, v);
          }
        }
        P.needsUpdate = U.needsUpdate = true;
        g.setDrawRange(0, Math.max(0, n - 1) * (W - 1) * 6);
      }
      if (!cut.live) { age += dt * 6; if (!n) s.t = s.d; }
      return n ? cut.at[n - 1][0] + age : 0;
    };
    return s;
  }
  ring(x: number, z: number, r0: number, r1: number, c: RGB, d: number, h = 0.5) { return this.shape('ring', x, 0.06, z, d, c, [r0, r1, Math.min(1.1, r1 * 0.24), h]); }
  zone(x: number, z: number, r: number, d: number, c: RGB, fill = 1.3) { return this.shape('zone', x, 0.045, z, d, c, [r, fill, 0, 0], 0, 1, true); }
  telegraph(x: number, z: number, r: number, d: number, yaw = 0, halfWidth = 0) { return this.shape('tele', x, 0.05, z, d, [0.95, 0.09, 0.04], [r, halfWidth, 0, halfWidth ? 1 : 0], yaw); }
  beam(d: number, c: RGB) { return this.shape('beam', 0, 0, 0, d, c, [1, 1, 1.1, 0], 0, 1, true); }
  pillar(x: number, z: number, h: number, r: number, c: RGB, d: number, strength = 1) { return this.shape('pillar', x, 0, z, d, c, [h, r, strength, 0], 0, 1, true); }
  stop(s: Shape) { if (s.on) s.t = Math.max(s.t, s.d - 0.25); }

  clear() {
    this.p.n = 0; this.gibs.length = this.nums.length = this.bolts.length = 0;
    this.dMix.clear(); this.dAdd.clear();
    for (const s of this.shapes) { s.on = false; s.mesh.visible = false; }
  }

  private mat = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private v3 = new THREE.Vector3(); private s3 = new THREE.Vector3();
  update(dt: number) {
    this.time.value += dt;
    this.heat *= Math.exp(-dt * 3.5);
    const P = this.p;
    for (let i = P.n - 1; i >= 0; i--) {
      const t = (P.t[i] += dt), L = P.life[i];
      if (t >= L) { P.kill(i); continue; }
      const dr = Math.exp(-P.drag[i] * dt);
      P.vx[i] *= dr; P.vz[i] *= dr; P.vy[i] = P.vy[i] * (P.grav[i] ? 1 : dr) - P.grav[i] * dt;
      P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt; P.z[i] += P.vz[i] * dt;
      P.rot[i] += P.rv[i] * dt;
      if (P.y[i] < 0.02) {
        if (P.fl[i] & 2) { if (R() < 0.13) this.dMix.add(P.x[i], P.z[i], P.s0[i] * rr(1.5, 4), R() * 6.28, R() < 0.5 ? D.BLOOD0 : D.BLOOD2, P.r[i] > P.g[i] * 3 ? [0.07, 0.004, 0.004] : [0.02, 0.045, 0.04], 0.7, 10); P.kill(i); continue; }
        P.y[i] = 0.02;
        if (P.fl[i] & 4) { P.vy[i] *= -0.35; P.vx[i] *= 0.6; P.vz[i] *= 0.6; P.rv[i] *= 0.5; } else P.vy[i] = Math.max(0, P.vy[i]);
      }
      const k = t / L, fade = k < 0.08 ? k / 0.08 : 1 - Math.max(0, (k - 0.35) / 0.65) ** 1.5;
      (P.fl[i] & 1 ? this.add : this.mix).put(P.x[i], P.y[i], P.z[i], P.s0[i] + (P.s1[i] - P.s0[i]) * (1 - (1 - k) * (1 - k)), P.r[i], P.g[i], P.b[i], P.a[i] * fade, P.rot[i], P.tile[i], P.vx[i], P.vy[i], P.vz[i], P.st[i]);
    }
    this.add.flush(); this.mix.flush(); this.dMix.flush(); this.dAdd.flush();

    for (const s of this.shapes) {
      if (!s.on) continue;
      s.t += dt;
      if (s.t >= s.d) { s.on = false; s.mesh.visible = false; continue; }
      s.u.uT.value = s.t / s.d;
      if (s.hold) s.u.uIn.value = Math.min(1, s.t / 0.18, (s.d - s.t) / 0.25);
      if (s.drive) { const h = s.drive(dt); (s.u.uA.value as THREE.Vector4).x = h; if (h > 1 + (s.u.uA.value as THREE.Vector4).y) { s.on = false; s.mesh.visible = false; continue; } }
      const f = s.follow?.();
      if (f) { s.mesh.position.x = f.x; s.mesh.position.z = f.z; if (f.yaw !== undefined) s.mesh.rotation.y = f.yaw; }
    }

    let v = 0;
    const cam = this.view.camera.position;
    for (let b = this.bolts.length - 1; b >= 0; b--) {
      const B = this.bolts[b];
      if ((B.t -= dt) <= 0) { this.bolts.splice(b, 1); continue; }
      const k = B.t / B.d, w = B.w * (0.35 + k), a = k * (0.65 + 0.35 * R());
      for (let i = 0; i + 5 < B.pts.length && v < 6 * 1390; i += 3) {
        const [ax, ay, az, bx, by, bz] = B.pts.slice(i, i + 6);
        const dx = bx - ax, dy = by - ay, dz = bz - az, ex = cam.x - ax, ey = cam.y - ay, ez = cam.z - az;
        let sx = dy * ez - dz * ey, sy = dz * ex - dx * ez, sz = dx * ey - dy * ex;
        const l = w / (Math.hypot(sx, sy, sz) || 1); sx *= l; sy *= l; sz *= l;
        for (const [px, py, pz, e] of [[ax - sx, ay - sy, az - sz, -1], [ax + sx, ay + sy, az + sz, 1], [bx + sx, by + sy, bz + sz, 1], [ax - sx, ay - sy, az - sz, -1], [bx + sx, by + sy, bz + sz, 1], [bx - sx, by - sy, bz - sz, -1]]) {
          this.boltPos.set([px, py, pz], v * 3); this.boltCol.set([B.c[0] * a, B.c[1] * a, B.c[2] * a, e], v * 4); v++;
        }
      }
    }
    const bg = this.boltMesh.geometry;
    bg.setDrawRange(0, v); this.boltMesh.visible = v > 0;
    if (v) for (const k of ['position', 'aC']) { const at = bg.getAttribute(k) as THREE.BufferAttribute; at.clearUpdateRanges(); at.addUpdateRange(0, v * at.itemSize); at.needsUpdate = true; }

    const cnt = [0, 0, 0];
    for (let i = this.gibs.length - 1; i >= 0; i--) {
      const g = this.gibs[i];
      if ((g.t -= dt) <= 0) { this.gibs.splice(i, 1); continue; }
      const moving = g.y > 0.07 || Math.abs(g.vy) > 0.5;
      if (moving || g.vx || g.vz) {
        g.vy -= 21 * dt; g.x += g.vx * dt; g.y += g.vy * dt; g.z += g.vz * dt; g.rx += g.w * dt; g.ry += g.w * 0.7 * dt;
        if (g.bleed > 0 && (g.bleed -= dt) > 0 && R() < dt * 26) this.burst(g.x, g.y, g.z, { n: 1, tile: T.BLOOD, col: COL.blood, size: [0.12, 0.25], life: [0.25, 0.4], grav: 9, add: false, splat: true });
        if (g.y < 0.06) {
          g.y = 0.06;
          if (g.vy < -3) { if (g.k === 0 && R() < 0.5) this.splat(g.x, g.z, rr(0.4, 0.9), 0); g.vy *= -0.32; } else g.vy = 0;
          g.vx *= 0.55; g.vz *= 0.55; g.w *= 0.5;
          if (Math.abs(g.vx) + Math.abs(g.vz) < 0.15) g.vx = g.vz = 0;
        }
      }
      const m = this.gibMesh[g.k];
      if (cnt[g.k] < 220) { const s = g.s * Math.min(1, g.t); m.setMatrixAt(cnt[g.k]++, this.mat.compose(this.v3.set(g.x, g.y, g.z), this.q.setFromEuler(this.e.set(g.rx, g.ry, 0)), this.s3.set(s, s, s))); }
    }
    this.gibMesh.forEach((m, k) => { m.count = cnt[k]; m.visible = cnt[k] > 0; m.instanceMatrix.needsUpdate = true; });

    let c = 0;
    for (let i = this.nums.length - 1; i >= 0; i--) {
      const n = this.nums[i];
      n.t += dt;
      if (n.t > n.d) { this.nums.splice(i, 1); continue; }
      n.vy -= 9 * dt; n.x += n.vx * dt; n.y += Math.max(-0.5, n.vy) * dt;
      const k = n.t / n.d, pop = n.crit ? 1 + 1.1 * Math.max(0, 1 - n.t / 0.13) : 1 + 0.5 * Math.max(0, 1 - n.t / 0.09), a = 1 - Math.max(0, (k - 0.6) / 0.4);
      for (let j = 0; j < n.txt.length && c < 900; j++, c++) {
        this.nA.setXYZW(c, n.x, n.y, n.z, n.s * pop);
        this.nB.setXYZW(c, n.c[0], n.c[1], n.c[2], a);
        this.nC.setXY(c, (j - (n.txt.length - 1) / 2) * 0.62, DIG.indexOf(n.txt[j]));
      }
    }
    (this.numMesh.geometry as THREE.InstancedBufferGeometry).instanceCount = c;
    this.numMesh.visible = c > 0;
    this.nA.needsUpdate = this.nB.needsUpdate = this.nC.needsUpdate = c > 0;
  }
}
export type FxShape = ReturnType<Fx['shape']>;
