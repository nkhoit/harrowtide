import * as THREE from 'three';
import type { Assets } from '../engine/assets';
import { makeRng, type Rng } from './types';

export const MAP_R = 78; // playable radius in metres
const CELL = 4, GRID = Math.ceil((MAP_R * 2 + 24) / CELL), HALF = (GRID * CELL) / 2;

export interface Collider { x: number; z: number; r: number }
export interface Landmark { name: string; x: number; z: number; r: number }

export const LANDMARKS: Landmark[] = [
  { name: 'The Drowned Abbey', x: 0, z: -42, r: 23 },
  { name: 'Lowwater Graves', x: -44, z: 4, r: 20 },
  { name: 'The Wreck Shore', x: 40, z: 36, r: 21 },
  { name: 'Gallows Rise', x: 48, z: -20, r: 17 },
  { name: 'The Sunken Stones', x: -24, z: 48, r: 16 },
];

const GROUND_FRAG_PARS = /* glsl */ `
  uniform sampler2D uMud, uGrass, uStone, uMudH, uGrassH, uStoneH, uMask; varying vec3 vW; float gWet, gH; vec3 gN;
  vec2 rot(vec2 p){ return vec2(p.x * .8 - p.y * .6, p.x * .6 + p.y * .8); }
  vec4 lay(sampler2D c, sampler2D h, vec2 p, float n){ vec2 a = p, b = rot(p * .61) + .37; vec4 A = vec4(texture2D(c, a).rgb, texture2D(h, a).r), B = vec4(texture2D(c, b).rgb, texture2D(h, b).r); return mix(A, B, n); }`;
const GROUND_FRAG = /* glsl */ `
  vec2 wp = vW.xz; vec4 mk = texture2D(uMask, wp / ${(HALF * 2).toFixed(1)} + .5);
  float n = smoothstep(.35, .65, texture2D(uMudH, wp * .021).r);
  vec4 mud = lay(uMud, uMudH, wp * .19, n), gr = lay(uGrass, uGrassH, wp * .21, n), st = lay(uStone, uStoneH, wp * .155, 0.);
  float wg = clamp(mk.g * 1.4 + (gr.a - mud.a) * .9 - .2, 0., 1.), ws = clamp(mk.r * 1.6 + (st.a - .5) * .9 - .3, 0., 1.);
  vec4 g = mix(mix(mud, gr, wg), st, ws);
  gH = g.a; gWet = clamp(mk.b * 1.5 - g.a * .9 + .05, 0., 1.);
  float broad = texture2D(uGrassH, wp * .008).r;
  diffuseColor.rgb = pow(g.rgb, vec3(2.2)) * mix(.75, 1.5, broad) * 1.25 * mix(1., .38, gWet);
  gN = vec3(-dFdx(gH), -dFdy(gH), 0.);`;

/** Ground, water, landmarks and scatter for one run, plus the colliders gameplay uses. */
export class GameMap {
  group = new THREE.Group();
  colliders: Collider[] = [];
  braziers: { x: number; z: number }[] = [];
  private cells: Collider[][] = Array.from({ length: GRID * GRID }, () => []);
  private water: THREE.ShaderMaterial;
  private rng: Rng;

  constructor(private assets: Assets, seed: number) {
    this.rng = makeRng(seed);
    this.water = this.buildGround();
    this.buildProps();
    for (const c of this.colliders) {
      const x0 = this.ci(c.x - c.r - 1.6), x1 = this.ci(c.x + c.r + 1.6), z0 = this.ci(c.z - c.r - 1.6), z1 = this.ci(c.z + c.r + 1.6);
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.cells[z * GRID + x].push(c);
    }
  }
  private ci(v: number) { return Math.max(0, Math.min(GRID - 1, Math.floor((v + HALF) / CELL))); }

  update(dt: number) { this.water.uniforms.uTime.value += dt; }

  /** Push a circle out of props and the shoreline. Returns true if it touched something. */
  resolve(p: { x: number; z: number }, r: number): boolean {
    let hit = false;
    for (const c of this.cells[this.ci(p.z) * GRID + this.ci(p.x)]) {
      const dx = p.x - c.x, dz = p.z - c.z, m = c.r + r, d2 = dx * dx + dz * dz;
      if (d2 < m * m) {
        const d = Math.sqrt(d2) || 1e-3;
        p.x = c.x + (dx / d) * m; p.z = c.z + (dz / d) * m;
        hit = true;
      }
    }
    const l = Math.hypot(p.x, p.z);
    if (l > MAP_R - r) { p.x *= (MAP_R - r) / l; p.z *= (MAP_R - r) / l; hit = true; }
    return hit;
  }
  blocked(x: number, z: number, r: number) {
    if (Math.hypot(x, z) > MAP_R - r) return true;
    return this.cells[this.ci(z) * GRID + this.ci(x)].some((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < (c.r + r) ** 2);
  }
  /** A clear spot, spread away from `avoid`. */
  freeSpot(rng: Rng, minR: number, maxR: number, clear: number, avoid: { x: number; z: number }[] = [], gap = 0): { x: number; z: number } {
    for (let i = 0; i < 200; i++) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(minR * minR + rng() * (maxR * maxR - minR * minR)), x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!this.blocked(x, z, clear) && avoid.every((p) => Math.hypot(p.x - x, p.z - z) > gap)) return { x, z };
    }
    return { x: 0, z: 6 };
  }

  private buildGround() {
    const t = this.assets.tex, S = 256, cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const cx = cv.getContext('2d')!, rng = this.rng;
    const at = (v: number) => ((v + HALF) / (HALF * 2)) * S;
    cx.fillStyle = '#000'; cx.fillRect(0, 0, S, S);
    cx.globalCompositeOperation = 'lighter';
    const blob = (x: number, z: number, r: number, c: string, a: number) => {
      const g = cx.createRadialGradient(at(x), at(z), 0, at(x), at(z), (r / (HALF * 2)) * S);
      g.addColorStop(0, `rgba(${c},${a})`); g.addColorStop(0.6, `rgba(${c},${a * 0.7})`); g.addColorStop(1, `rgba(${c},0)`);
      cx.fillStyle = g; cx.fillRect(0, 0, S, S);
    };
    for (let i = 0; i < 55; i++) { const a = rng() * 6.28, r = Math.sqrt(rng()) * MAP_R * 0.95; blob(Math.cos(a) * r, Math.sin(a) * r, 6 + rng() * 13, '0,255,0', 0.35 + rng() * 0.4); }
    for (let i = 0; i < 60; i++) { const a = rng() * 6.28, r = Math.sqrt(rng()) * MAP_R; blob(Math.cos(a) * r, Math.sin(a) * r, 2 + rng() * 6, '0,0,255', 0.4 + rng() * 0.5); }
    for (let i = 0; i < 90; i++) { const a = (i / 90) * 6.28; blob(Math.cos(a) * (MAP_R + 5), Math.sin(a) * (MAP_R + 5), 9 + rng() * 5, '0,0,255', 0.5); }
    blob(0, 0, 11, '255,0,0', 0.9);
    const [abbey, graves, , , stones] = LANDMARKS;
    for (let i = 0; i < 26; i++) blob(abbey.x + (rng() - 0.5) * 30, abbey.z + (rng() - 0.5) * 34, 6, '255,0,0', 0.6);
    for (let i = 0; i < 8; i++) blob(stones.x + (rng() - 0.5) * 14, stones.z + (rng() - 0.5) * 14, 5, '255,0,0', 0.55);
    // Broken paths from the centre to each landmark.
    for (const l of LANDMARKS) for (let k = 0.1; k < 1; k += 0.045) if (rng() < 0.72) blob(l.x * k + (rng() - 0.5) * 3, l.z * k + (rng() - 0.5) * 3, 3.2, '255,0,0', 0.7);
    for (let i = 0; i < 12; i++) blob(graves.x + (rng() - 0.5) * 30, graves.z + (rng() - 0.5) * 30, 9, '0,255,0', 0.5);
    const mask = new THREE.CanvasTexture(cv);
    mask.flipY = false;

    const geo = new THREE.CircleGeometry(MAP_R + 14, 96, 0, Math.PI * 2).rotateX(-Math.PI / 2);
    const ring = new THREE.RingGeometry(MAP_R - 1, MAP_R + 14, 128, 8).rotateX(-Math.PI / 2);
    const rp = ring.getAttribute('position');
    for (let i = 0; i < rp.count; i++) { const d = Math.hypot(rp.getX(i), rp.getZ(i)) - MAP_R; rp.setY(i, d > 0 ? -d * 0.11 - Math.sin(Math.atan2(rp.getZ(i), rp.getX(i)) * 23) * 0.05 : 0); }
    ring.computeVertexNormals();
    const inner = new THREE.CircleGeometry(MAP_R - 0.95, 128).rotateX(-Math.PI / 2);
    geo.dispose();
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uMud: { value: t.mud }, uGrass: { value: t.grass }, uStone: { value: t.stone }, uMudH: { value: t.mudH }, uGrassH: { value: t.grassH }, uStoneH: { value: t.stoneH }, uMask: { value: mask } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.)).xyz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${GROUND_FRAG_PARS}`)
        .replace('#include <map_fragment>', GROUND_FRAG)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(.98, .7, gH * gH), .16, gWet);')
        .replace('#include <normal_fragment_maps>', `
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition); vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1);
          float amp = .075 * (1. - gWet * .92); vec3 sg = sign(det) * (dFdx(gH) * amp * r1 + dFdy(gH) * amp * r2);
          normal = normalize(abs(det) * normal - sg);`);
    };
    for (const g of [inner, ring]) { const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.group.add(m); }

    const water = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uN: { value: t.mudH } }, transparent: true, depthWrite: false,
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: /* glsl */ `uniform float uTime; uniform sampler2D uN; varying vec3 vW; void main(){
        float d = length(vW.xz) - ${MAP_R.toFixed(1)}; float a = atan(vW.z, vW.x);
        float n = texture2D(uN, vW.xz * .05 + vec2(uTime * .012, uTime * .008)).r + texture2D(uN, vW.xz * .037 - vec2(uTime * .01, -uTime * .013)).r;
        float swell = sin(uTime * .6 + a * 5.) * .7 + n * 1.6 - 1.4; float shore = d - 1.5 + swell; if (shore < 0.) discard;
        float foam = smoothstep(1.3, 0., shore) * smoothstep(.75, 1.25, n + .25) + smoothstep(.25, 0., shore) * .5;
        vec3 v = normalize(cameraPosition - vW); float gl = pow(max(0., n - .92) * 2.3, 3.) * 1.4;
        vec3 c = mix(vec3(.006, .02, .024), vec3(.02, .055, .06), n * .5) + vec3(.35, .5, .55) * gl + vec3(.34, .42, .42) * foam;
        c = mix(vec3(.004, .0085, .0105), c, exp(-pow(length(cameraPosition - vW) * .02, 2.)));
        gl_FragColor = vec4(c, clamp(shore * .55 + foam, 0., .97)); }`,
    });
    const w = new THREE.Mesh(new THREE.RingGeometry(MAP_R - 2, MAP_R + 90, 96, 1).rotateX(-Math.PI / 2), water);
    w.position.y = 0.03; w.renderOrder = 1;
    this.group.add(w);
    return water;
  }

  private buildProps() {
    const rng = this.rng, list: Record<string, THREE.Matrix4[]> = {}, placed: Collider[] = [];
    const q = new THREE.Quaternion(), e = new THREE.Euler();
    /** `shape` lists collision circles in local space; null leaves the prop walk-through. */
    const put = (id: string, x: number, z: number, yaw: number, s = 1, tilt = 0, y = 0, shape?: [number, number, number][] | null) => {
      (list[id] ??= []).push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(tilt, yaw, tilt * 0.6, 'YXZ')).clone(), new THREE.Vector3(s, s, s)));
      const m = this.assets.props[id];
      const sh = shape === undefined ? this.defaultShape(m.hx!, m.hz!) : shape;
      for (const [cx, cz, r] of sh ?? []) {
        const c = Math.cos(yaw), k = Math.sin(yaw), o = { x: x + (cx * c + cz * k) * s, z: z + (-cx * k + cz * c) * s, r: r * s };
        this.colliders.push(o); placed.push(o);
      }
    };
    const clear = (x: number, z: number, r: number) => Math.hypot(x, z) > 9 + r && placed.every((c) => Math.hypot(c.x - x, c.z - z) > c.r + r);
    const scatter = (id: string, n: number, cx: number, cz: number, R: number, gap: number, s: [number, number], tilt = 0.05, minR = 0) => {
      for (let i = 0, tries = 0; i < n && tries < n * 14; tries++) {
        const a = rng() * 6.283, r = Math.sqrt(minR * minR + rng() * (R * R - minR * minR)), x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        if (Math.hypot(x, z) > MAP_R - 2.5 || !clear(x, z, gap)) continue;
        put(id, x, z, rng() * 6.283, s[0] + rng() * (s[1] - s[0]), (rng() - 0.5) * tilt * 2); i++;
      }
    };
    const PI = Math.PI, arch: [number, number, number][] = [[0, -1.75, 0.65], [0, 1.75, 0.65]], tree: [number, number, number][] = [[0, 0, 0.75]];

    // The starting ring: four braziers around the flagstones.
    for (let i = 0; i < 4; i++) { const a = PI / 4 + (i * PI) / 2, x = Math.cos(a) * 9, z = Math.sin(a) * 9; put('pr_brazier', x, z, a, 1); this.braziers.push({ x, z }); }

    const [A, G, W, L, S] = LANDMARKS;
    // Abbey: a nave of pillars between ruined walls, open at both ends.
    for (let i = 0; i < 5; i++) {
      const z = A.z + 15 - i * 7.2;
      for (const sx of [-1, 1]) {
        if (rng() < 0.85) put('pr_pillar', A.x + sx * 6, z, rng() * 6, 0.95 + rng() * 0.25, 0.03);
        if (rng() < 0.82) put('pr_wall', A.x + sx * 14, z, sx > 0 ? -PI / 2 : PI / 2, 1.25 + rng() * 0.25, 0, 0);
      }
    }
    put('pr_arch', A.x, A.z + 20, PI / 2, 1.35, 0, 0, arch); put('pr_arch', A.x, A.z - 4, PI / 2, 1.2, 0, 0, arch);
    put('pr_wall', A.x - 5.5, A.z - 21, 0, 1.5); put('pr_wall', A.x + 5.5, A.z - 21, 0, 1.5);
    put('pr_statue', A.x - 9, A.z + 19, 0.3, 1.25); put('pr_statue', A.x + 9, A.z + 19, -0.3, 1.25);
    for (const [bx, bz] of [[-4, -14], [4, -14], [-4, 9], [4, 9]]) { put('pr_brazier', A.x + bx, A.z + bz, 0); this.braziers.push({ x: A.x + bx, z: A.z + bz }); }

    // Graves in uneven rows around three crypts.
    put('pr_crypt', G.x - 9, G.z - 9, 0.5, 1.15); put('pr_crypt', G.x - 11, G.z + 9, 1.9, 1.05); put('pr_crypt', G.x + 6, G.z + 14, 3.5, 1.1); put('pr_statue', G.x, G.z, PI / 2, 1.4);
    for (let r = -3; r <= 3; r++) for (let c = -4; c <= 4; c++) {
      const x = G.x + c * 3.9 + (rng() - 0.5) * 1.2, z = G.z + r * 4.4 + (rng() - 0.5) * 1.2;
      if (rng() < 0.62 && clear(x, z, 0.7)) put(rng() < 0.7 ? 'pr_grave_a' : 'pr_grave_b', x, z, (rng() - 0.5) * 0.7 + PI / 2, 0.95 + rng() * 0.35, (rng() - 0.5) * 0.2);
    }
    put('pr_brazier', G.x + 3, G.z - 3, 0); this.braziers.push({ x: G.x + 3, z: G.z - 3 });

    const boat: [number, number, number][] = [[-1.9, 0, 1.15], [0, 0, 1.35], [1.9, 0, 1.1]], ribs: [number, number, number][] = [[-1.5, -2.6, 0.45], [1.5, -2.6, 0.45], [-1.5, 0, 0.45], [1.5, 0, 0.45], [-1.3, 2.6, 0.45], [1.3, 2.6, 0.45]];
    put('pr_boat', W.x - 3, W.z - 6, 0.7, 1.5, 0.05, -0.1, boat); put('pr_boat', W.x + 8, W.z + 3, 2.4, 1.25, -0.08, -0.1, boat); put('pr_boat', W.x - 12, W.z + 9, -0.4, 1.1, 0.06, -0.1, boat);
    put('pr_ribs', W.x + 1, W.z + 8, 0.9, 1.6, 0, -0.15, ribs);
    scatter('pr_rock_a', 9, W.x, W.z, W.r, 2.4, [0.6, 1.15]);
    put('pr_brazier', W.x - 7, W.z, 0); this.braziers.push({ x: W.x - 7, z: W.z });

    const gib: [number, number, number][] = [[-1.0, 0, 0.7]];
    for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2 + 0.3; put('pr_gibbet', L.x + Math.cos(a) * 9.5, L.z + Math.sin(a) * 9.5, -a + PI, 1.05 + rng() * 0.2, 0.03, 0, gib); }
    scatter('pr_spikes', 11, L.x, L.z, L.r, 1.7, [0.95, 1.3], 0.03, 5);
    put('pr_brazier', L.x, L.z, 0, 1.2); this.braziers.push({ x: L.x, z: L.z });

    for (let i = 0; i < 9; i++) { const a = (i / 9) * PI * 2; if (i !== 2) put(i % 3 ? 'pr_pillar' : 'pr_rock_a', S.x + Math.cos(a) * 10, S.z + Math.sin(a) * 10, rng() * 6, i % 3 ? 0.75 + rng() * 0.3 : 0.8, 0.07); }

    // Everything between.
    scatter('pr_tree_a', 34, 0, 0, MAP_R - 3, 2.8, [0.85, 1.35], 0.05, 14);
    scatter('pr_tree_b', 18, 0, 0, MAP_R - 3, 2.6, [0.8, 1.2], 0.05, 14);
    scatter('pr_rock_a', 20, 0, 0, MAP_R - 2, 2.2, [0.4, 0.9], 0.08, 13);
    scatter('pr_grave_a', 20, 0, 0, MAP_R - 5, 1.4, [0.9, 1.2], 0.12, 13);
    scatter('pr_grave_b', 9, 0, 0, MAP_R - 5, 1.4, [0.9, 1.2], 0.1, 13);
    scatter('pr_spikes', 12, 0, 0, MAP_R - 4, 1.6, [0.9, 1.2], 0.03, 16);
    scatter('pr_pillar', 7, 0, 0, MAP_R - 6, 2, [0.7, 1], 0.06, 18);
    for (let i = 0; i < 70; i++) { const a = (i / 70) * 6.283 + rng() * 0.05, r = MAP_R + 1.5 + rng() * 6; put('pr_rock_a', Math.cos(a) * r, Math.sin(a) * r, rng() * 6, 0.5 + rng() * 1.2, 0.2, -0.5, null); }
    void tree;

    for (const id in list) {
      const src = this.assets.propMesh(id), im = new THREE.InstancedMesh(src.geometry, src.material, list[id].length);
      list[id].forEach((m, i) => im.setMatrixAt(i, m));
      im.castShadow = im.receiveShadow = true;
      im.computeBoundingSphere();
      this.group.add(im);
    }
  }

  private defaultShape(hx: number, hz: number): [number, number, number][] {
    const [a, b, alongX] = hx >= hz ? [hx, hz, true] : [hz, hx, false];
    if (a < b * 1.35) return [[0, 0, (a + b) * 0.46]];
    const n = Math.min(7, Math.ceil(a / b)), out: [number, number, number][] = [];
    for (let i = 0; i < n; i++) { const t = (n === 1 ? 0 : (i / (n - 1)) * 2 - 1) * (a - b * 0.8); out.push(alongX ? [t, 0, b] : [0, t, b]); }
    return out;
  }

  dispose() {
    this.group.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); });
    this.group.removeFromParent();
  }
}
