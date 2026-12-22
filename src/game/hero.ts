import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { bodyMaterial, type Assets } from '../engine/assets';
import { WEAPONS, type WeaponType } from '../data/items';
import { RARITY_COLOR, type ClassId, type Rarity } from './types';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const UP = new THREE.Vector3(0, 1, 0);

/** Every bone's rotation, then the hip position. */
type Pose = Float32Array;
/** Where the blade has been during one swing. Each sample: progress through the cut (0 to 1), base xyz, tip xyz, and the fighter's x and z. */
export interface Cut { at: number[][]; live: boolean }
interface Clip { name: string; dur: number; loop: boolean; hit: number; end?: number; swing?: [number, number]; blade: 'R' | 'L' | 'B'; draw?: [number, number]; speed: number; tracks: { at: number; n: number; f: THREE.Interpolant }[] }
interface Playing { c: Clip; t: number; rate: number }

const ARROW = new THREE.CylinderGeometry(0.012, 0.012, 0.95, 5).rotateX(Math.PI / 2), ARROW_MAT = new THREE.MeshStandardMaterial({ color: 0xb09a72, roughness: 0.7 });
// Moves that own the legs even while running.
const FULL = /^(dodge|flip|leap|death|dash|spin|kick|slam|meditate)$/;
const LEGS = /^(thigh|shin|foot)/;
const q0 = new THREE.Quaternion(), q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), q3 = new THREE.Quaternion(), v0 = new THREE.Vector3();
const yawOf = (q: THREE.Quaternion) => { v0.set(0, 0, 1).applyQuaternion(q); return Math.atan2(v0.x, v0.z); };
/** Each class has a colour of its own, so the player can find the hero at a glance: on the rim, at the feet, and through whatever is in the way. */
export const AURA: Record<ClassId, [number, number, number]> = { warrior: [1.0, 0.78, 0.42], wizard: [0.25, 0.55, 1.0], monk: [1.0, 0.46, 0.06], hunter: [0.42, 1.0, 0.3], thief: [0.68, 0.34, 1.0] };
/**
 * The hero's outline where something covers it. It goes after the scene but before the hero, and only passes where it is behind
 * what is already drawn; the hero then covers it wherever they can be seen. Taking the brighter of the two keeps limbs from adding up.
 */
function veiled(c: [number, number, number]) {
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), depthFunc: THREE.GreaterDepth, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vNv, vPv;').replace('#include <project_vertex>', `#include <project_vertex>
      vec3 on = normal;
      #ifdef USE_SKINNING
        mat4 sk = getBoneMatrix(skinIndex.x) * skinWeight.x + getBoneMatrix(skinIndex.y) * skinWeight.y + getBoneMatrix(skinIndex.z) * skinWeight.z + getBoneMatrix(skinIndex.w) * skinWeight.w;
        on = mat3(bindMatrixInverse) * mat3(sk) * mat3(bindMatrix) * on;
      #endif
      vNv = normalMatrix * on; vPv = -mvPosition.xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vNv, vPv;').replace('#include <opaque_fragment>', `float rim = 1. - abs(dot(normalize(vNv), normalize(vPv)));
      outgoingLight = diffuseColor.rgb * (.30 + 1.15 * smoothstep(.3, .9, rim));
      #include <opaque_fragment>`);
  };
  return m;
}
/** Eases to a limit instead of stopping dead at it. */
const soft = (a: number, lim: number) => lim * Math.tanh(a / lim);

/** The player's model: layered locomotion and attacks, weapon attachment, facing. */
export class Hero {
  root = new THREE.Group();
  yaw = 0;
  tip = new THREE.Vector3(); base = new THREE.Vector3(); tipL = new THREE.Vector3(); baseL = new THREE.Vector3();
  private clips = new Map<string, Clip>();
  private cutting: Cut[] = [];
  private bow: { string: THREE.Line; arrow: THREE.Mesh; rest: THREE.Vector3; at: THREE.Vector3; t: number; amp: number; pull: number } | null = null;
  private from = new THREE.Vector3();
  private bones: Record<string, THREE.Object3D> = {};
  private order: THREE.Object3D[] = [];
  private legs: number[] = [];
  private iHips = 0; private iSpine = 0;
  private restSpine = new THREE.Quaternion();
  private rest: Pose; private pose: Pose; private out: Pose; private gap: Pose; private bufs: Pose[];
  private gapT = 0; private gapD = 0.12; private ease = 0;
  private action: Playing | null = null;
  private idleT = 0; private runT = 0; private run = 0;
  private hipYaw = 0;
  private stance = 'one';
  private weapons: THREE.Object3D[] = [];
  private weaponLen = 1;
  private mats: THREE.MeshStandardMaterial[] = [];
  private veil: THREE.Material | null = null;
  flash = 0;
  ghost = 0;

  constructor(private assets: Assets, public cls: ClassId, tint?: number) {
    const id = 'hero_' + cls, src = assets.models[id], meta = assets.clips[id].clips;
    const body = clone(src.scene), hero = tint === undefined, aura = AURA[cls], covered: THREE.SkinnedMesh[] = [];
    this.root.add(body);
    if (hero) this.veil = veiled(aura);
    body.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh) {
        m.castShadow = m.receiveShadow = true;
        m.frustumCulled = false;
        const old = m.material as THREE.MeshStandardMaterial;
        const mat = bodyMaterial(old, assets.env);
        mat.envMapIntensity = 0.6; mat.color.setScalar(0.78);
        mat.normalScale.setScalar(1.15);
        if (tint !== undefined) Object.assign(mat, { transparent: true, opacity: 0.55, emissive: new THREE.Color(tint), emissiveIntensity: 0.9, map: null, color: new THREE.Color(0x111111), depthWrite: false });
        mat.onBeforeCompile = (s) => {
          s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            float edge = pow(1. - clamp(dot(normalize(vViewPosition), normal), 0., 1.), 3.);
            totalEmissiveRadiance += (diffuseColor.rgb * 1.5 + .035) * edge * vec3(${aura.map((v) => (0.35 + v * 1.5).toFixed(3)).join(', ')});`);
        };
        m.material = mat;
        this.mats.push(mat);
        if (hero) { m.renderOrder = 2; covered.push(m); }
      }
      if ((o as THREE.Bone).isBone) { this.bones[o.name] = o; this.order.push(o); }
    });
    for (const m of covered) { const s = new THREE.SkinnedMesh(m.geometry, this.veil!); s.bind(m.skeleton, m.bindMatrix); s.frustumCulled = false; s.renderOrder = 1; m.parent!.add(s); s.position.copy(m.position); s.quaternion.copy(m.quaternion); s.scale.copy(m.scale); }
    const n = this.order.length * 4 + 3, index = new Map(this.order.map((o, i) => [o.name, i]));
    this.iHips = index.get('hips')! * 4; this.iSpine = index.get('spine')! * 4;
    this.order.forEach((o, i) => { if (/^thigh/.test(o.name)) this.legs.push(i * 4); });
    [this.rest, this.pose, this.out, this.gap, ...this.bufs] = Array.from({ length: 7 }, () => new Float32Array(n)) as [Pose, Pose, Pose, Pose, ...Pose[]];
    this.order.forEach((o, i) => o.quaternion.toArray(this.rest, i * 4));
    this.bones.hips.position.toArray(this.rest, n - 3);
    this.restSpine.copy(this.bones.hips.quaternion).multiply(this.bones.spine.quaternion).invert();
    for (const c of src.animations) {
      const m = meta[c.name];
      if (!m) continue;
      this.clips.set(c.name, { name: c.name, dur: m.dur, loop: !!m.loop, hit: m.hit ?? 0.4, end: m.end, swing: m.swing, blade: m.blade ?? 'R', draw: m.draw, speed: m.speed ?? 5, tracks: c.tracks.flatMap((t) => {
        const [bone, what] = t.name.split('.'), i = index.get(bone), pos = what === 'position';
        return i === undefined || what === 'scale' || (pos && bone !== 'hips') ? [] : [{ at: pos ? n - 3 : i * 4, n: pos ? 3 : 4, f: (t as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant() }];
      }) });
    }
    this.out.set(this.rest);
  }

  private sample(c: Clip, t: number, to: Pose) {
    const s = c.loop ? (t % c.dur + c.dur) % c.dur : Math.min(t, c.dur - 1e-4);
    to.set(this.rest);
    for (const k of c.tracks) { const v = k.f.evaluate(s); for (let i = 0; i < k.n; i++) to[k.at + i] = v[i]; }
    return to;
  }
  private blend(a: Pose, b: Pose, w: number) {
    if (w <= 0) return;
    for (let i = 0; i < a.length - 3; i += 4) THREE.Quaternion.slerpFlat(a as never, i, a as never, i, b as never, i, w);
    for (let i = a.length - 3; i < a.length; i++) a[i] += (b[i] - a[i]) * w;
  }

  equip(type: WeaponType, rarity: Rarity) {
    for (const w of this.weapons) w.removeFromParent();
    this.weapons = [];
    const b = WEAPONS[type];
    this.stance = this.clips.has('idle_' + b.stance) ? b.stance : 'one';
    const glow = { common: 0, magic: 0.25, rare: 0.35, legendary: 0.9 }[rarity];
    for (const side of b.hold === 'both' ? ['R', 'L'] : b.hold === 'left' ? ['L'] : ['R']) {
      const w = this.assets.prop('wp_' + type);
      const m = (w.material as THREE.MeshStandardMaterial).clone();
      m.roughness = 0.5;
      if (glow) { m.emissive = new THREE.Color(RARITY_COLOR[rarity]); m.emissiveMap = m.map; m.emissiveIntensity = glow; }
      w.material = m;
      w.scale.setScalar(1.12);
      if (this.veil) { w.renderOrder = 2; const s = new THREE.Mesh(w.geometry, this.veil); s.renderOrder = 1; w.add(s); }
      this.bones['weapon_' + side].add(w);
      this.weapons.push(w);
    }
    this.weaponLen = (this.assets.props['wp_' + type].top ?? 1) * 1.12;
    this.bow = type === 'bow' ? this.stringBow(this.weapons[0] as THREE.Mesh) : null;
  }

  /** Replaces the string sculpted into the bow with one that bends, and adds an arrow to put on it. */
  private stringBow(w: THREE.Mesh) {
    const g = w.geometry.clone(), p = g.getAttribute('position'), ix = g.index!, keep: number[] = [];
    let back = 0, top = 0;
    for (let i = 0; i < p.count; i++) back = Math.min(back, p.getZ(i));
    const string = (i: number) => Math.abs(p.getX(i)) < 0.012 && p.getZ(i) < back * 0.62 && Math.abs(p.getY(i)) < 0.66;
    for (let i = 0; i < p.count; i++) if (string(i)) top = Math.max(top, Math.abs(p.getY(i)));
    for (let i = 0; i < ix.count; i += 3) { const t = [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)]; if (!(t.every((v) => Math.abs(p.getX(v)) < 0.012 && p.getZ(v) < back * 0.62) && t.some(string))) keep.push(...t); }
    g.setIndex(keep);
    w.geometry = g;
    const rest = new THREE.Vector3(0, 0, back * 0.8), line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, top, rest.z), rest, new THREE.Vector3(0, -top, rest.z)]), new THREE.LineBasicMaterial({ color: 0xb9ad94 }));
    line.frustumCulled = false;
    line.renderOrder = 2; // with the hero, so the outline behind cover never shows through them
    const arrow = new THREE.Mesh(ARROW, ARROW_MAT);
    arrow.castShadow = true; arrow.visible = false; arrow.renderOrder = 2;
    w.add(line, arrow);
    return { string: line, arrow, rest, at: rest.clone(), t: 9, amp: 0, pull: 0 };
  }
  private drawBow(dt: number) {
    const b = this.bow!, a = this.action, d = a?.c.draw, t = a ? a.t / a.c.dur : 0, on = !!d && t > d[0] && t < d[1];
    const hand = this.bones.weapon_R.getWorldPosition(new THREE.Vector3());
    this.weapons[0].worldToLocal(hand);
    const nocked = on && hand.z < b.rest.z * 0.9;
    if (nocked) { b.at.set(hand.x * 0.5, hand.y * 0.5, Math.max(-0.85, hand.z)); b.amp = b.at.z - b.rest.z; b.t = 0; }
    else { b.t += dt; b.pull = Math.max(-0.14, b.amp) * Math.exp(-b.t * 26) * Math.cos(b.t * 85); b.at.set(0, 0, b.rest.z + b.pull); } // hums, then lies still
    const p = b.string.geometry.getAttribute('position') as THREE.BufferAttribute;
    p.setXYZ(1, b.at.x, b.at.y, b.at.z); p.needsUpdate = true;
    b.arrow.visible = on;
    if (on) { b.arrow.position.copy(nocked ? b.at : hand); b.arrow.lookAt(this.weapons[0].localToWorld(nocked ? v0.set(0, 0.03, 0.4) : v0.set(hand.x, hand.y, hand.z + 1))); b.arrow.translateZ(0.5); }
  }

  /** Starts an action clip stretched to `time` seconds. Returns the fraction at which it lands. */
  play(name: string, time: number, ease = 0.09): number {
    for (const c of this.cutting) c.live = false;
    const c = this.clips.get(name);
    if (!c) return 0;
    const rate = c.dur / Math.max(0.05, time);
    if (this.action?.c === c && c.loop) { this.action.rate = rate; return 0; }
    this.action = { c, t: 0, rate };
    this.ease = ease;
    return c.hit;
  }
  /** Plays an attack so the next one can follow after `period` seconds; the rest of the clip is recovery. Returns the seconds until it lands and until the blade starts to cut. */
  strike(name: string, period: number): { hit: number; from: number } {
    const c = this.clips.get(name);
    if (!c) return { hit: period * 0.4, from: period * 0.4 };
    // Slow attacks keep a quick blow and wait at the end instead of swinging in slow motion.
    const time = c.end ? Math.min(period, c.end * c.dur * 1.25) / c.end : Math.min(period * 1.12, 0.75);
    this.play(name, time);
    return { hit: c.hit * time, from: (c.swing?.[0] ?? c.hit) * time };
  }
  stop() { if (this.action) { this.action = null; this.ease = 0.2; } }
  get acting() { return this.action?.c.name ?? null; }
  /** The path each blade of the current attack is about to take. Call right after starting it; they fill in as the swing plays. */
  cuts(): Cut[] { const c = this.action?.c; return (this.cutting = c?.swing ? Array.from({ length: c.blade === 'B' && this.weapons[1] ? 2 : 1 }, () => ({ at: [], live: true })) : []); }

  /** A blade is mid-cut and drawing its own streak. */
  get slicing() { return !!this.cutting[0]?.live; }

  update(dt: number, vx: number, vz: number, face: number, turnRate = 16) {
    // A cut crosses the screen in a few frames, so step through it finely enough to know where the blade really went.
    const a = this.action, s = a?.c.swing, u = (t: number) => (a && s ? (t / a.c.dur - s[0]) / (s[1] - s[0]) : -1), to = this.root.position.clone();
    const n = this.cutting[0]?.live && a && s && u(a.t + dt * a.rate) > 0 && u(a.t) < 1 ? Math.min(12, Math.max(1, Math.ceil((u(a.t + dt * a.rate) - u(a.t)) * 44))) : 1;
    for (let i = 1; i <= n; i++) {
      this.root.position.lerpVectors(this.from, to, i / n);
      if (n === 1) this.root.position.copy(to);
      this.step(dt / n, vx, vz, face, turnRate);
      this.root.updateMatrixWorld(true);
      this.blades();
      if (!this.cutting[0]?.live) continue;
      const k = this.action === a ? u(a!.t) : 2;
      if (k >= 0 && k <= 1.02) {
        this.cutting.forEach((c, j) => {
          const w = this.weapons[1] && (j || a!.c.blade === 'L') ? [this.baseL, this.tipL] : [this.base, this.tip], q = [Math.min(1, k), ...w[0].toArray(), ...w[1].toArray(), this.root.position.x, this.root.position.z], last = c.at.length - 1;
          // Hit-stop crawls through many frames; keep the samples apart and move the newest.
          if (last > 0 && k - c.at[last - 1][0] < 0.015) c.at[last] = q; else c.at.push(q);
        });
      }
      if (k > 1) for (const c of this.cutting) c.live = false;
    }
    this.from.copy(to);
    if (this.bow) this.drawBow(dt);
    this.shade(dt);
  }

  private step(dt: number, vx: number, vz: number, face: number, turnRate: number) {
    this.yaw += wrap(face - this.yaw) * (1 - Math.exp(-dt * turnRate));
    this.root.rotation.y = this.yaw;
    const speed = Math.hypot(vx, vz), k = 1 - Math.exp(-dt * 14), P = this.pose, N = P.length - 3, H = this.iHips, S = this.iSpine;
    this.run += (Math.min(1, speed / 2.5) - this.run) * k;

    // Legs follow the direction of travel while the torso keeps facing the target.
    let rel = speed > 0.4 ? wrap(Math.atan2(vx, vz) - this.yaw) : 0, back = 1;
    if (Math.abs(rel) > 1.75) { rel = wrap(rel + Math.PI); back = -1; }
    this.hipYaw += wrap(rel - this.hipYaw) * k;
    const idle = this.clips.get('idle_' + this.stance)!, run = this.clips.get('run_' + this.stance)!;
    this.idleT += dt; this.runT += dt * (Math.max(2.5, speed) / run.speed) * back;
    this.sample(idle, this.idleT, P);
    if (this.run > 0.001) this.blend(P, this.sample(run, this.runT, this.bufs[0]), this.run);
    const torso = q0.fromArray(P, H).multiply(q1.fromArray(P, S));
    let legs = this.hipYaw, hipTurn = this.hipYaw;

    const a = this.action;
    if (a) {
      a.t += dt * a.rate;
      if (!a.c.loop && a.t >= a.c.dur && a.c.name !== 'death') this.stop();
      const A = this.sample(a.c, a.t, this.bufs[1]), low = FULL.test(a.c.name) ? 1 : 1 - this.run;
      torso.fromArray(A, H).multiply(q1.fromArray(A, S));
      // On the move the pelvis still turns into the blow, over legs that keep running.
      hipTurn = this.hipYaw * (1 - low) + soft(yawOf(q1.fromArray(A, H).multiply(q2.fromArray(this.rest, H).invert())), 0.6) * (1 - low);
      legs = this.hipYaw * (1 - low);
      const dip = (A[N + 1] - this.rest[N + 1]) * 0.45 * (1 - low);
      this.order.forEach((o, i) => { const lower = i * 4 === H || LEGS.test(o.name); const w = lower ? low : 1; if (w > 0) THREE.Quaternion.slerpFlat(P as never, i * 4, P as never, i * 4, A as never, i * 4, w); });
      for (let i = 0; i < 3; i++) P[N + i] += (A[N + i] - P[N + i]) * low;
      P[N + 1] += dip;
    }
    // Turn the pelvis, give the legs back their heading, then set the spine so the torso ends up exactly where the move wants it, within what a back can twist.
    const hips = q1.fromArray(P, H), before = q3.copy(hips);
    hips.premultiply(q2.setFromAxisAngle(UP, hipTurn));
    if (hipTurn !== legs) { const back2 = hips.clone().invert().multiply(q2.setFromAxisAngle(UP, legs)).multiply(before); for (const i of this.legs) q2.fromArray(P, i).premultiply(back2).toArray(P, i); }
    hips.toArray(P, H);
    const twist = wrap(yawOf(q2.copy(torso).multiply(this.restSpine)) - yawOf(q3.copy(hips).multiply(new THREE.Quaternion().fromArray(this.rest, H).invert())));
    const loose = a && (FULL.test(a.c.name) || this.run < 0.02) ? 0 : 1;
    if (loose && Math.abs(twist) > 0.6) torso.premultiply(q2.setFromAxisAngle(UP, (Math.sign(twist) * (0.6 + soft(Math.abs(twist) - 0.6, 0.65)) - twist) * (a ? this.run : 1)));
    hips.invert().multiply(torso).toArray(P, S);

    // When the source changes, carry the difference over and let it die away: no pops, and the new move starts at full speed.
    if (this.ease) {
      for (let i = 0; i < N; i += 4) { q2.fromArray(this.out, i).multiply(q3.fromArray(P, i).invert()); if (q2.w < 0) q2.set(-q2.x, -q2.y, -q2.z, -q2.w); q2.toArray(this.gap, i); }
      for (let i = N; i < N + 3; i++) this.gap[i] = this.out[i] - P[i];
      // A bigger change of stance takes longer to settle.
      const far = 2 * Math.acos(Math.min(1, Math.abs(q3.fromArray(this.out, H).multiply(q2.fromArray(this.out, S)).dot(q1.fromArray(P, H).multiply(q2.fromArray(P, S))))));
      this.gapT = 0; this.gapD = Math.max(this.ease, Math.min(0.22, far * 0.1)); this.ease = 0;
    }
    this.gapT += dt;
    const g = Math.max(0, 1 - this.gapT / this.gapD), left = g * g * (3 - 2 * g);
    if (left > 0) {
      for (let i = 0; i < N; i += 4) q2.identity().slerp(q3.fromArray(this.gap, i), left).multiply(q3.fromArray(P, i)).toArray(P, i);
      for (let i = N; i < N + 3; i++) P[i] += this.gap[i] * left;
    }
    this.out.set(P);
    this.order.forEach((o, i) => o.quaternion.fromArray(P, i * 4));
    this.bones.hips.position.fromArray(P, N);
  }
  private blades() {
    this.weapons.forEach((w, i) => { (i ? this.tipL : this.tip).set(0, this.weaponLen, 0).applyMatrix4(w.matrixWorld); (i ? this.baseL : this.base).set(0, this.weaponLen * 0.35, 0).applyMatrix4(w.matrixWorld); });
  }
  private shade(dt: number) {
    this.flash = Math.max(0, this.flash - dt * 7);
    for (const m of this.mats) {
      if (!m.transparent || this.ghost > 0) m.emissive.setRGB(this.flash * 1.1, this.flash * 0.25, this.flash * 0.2);
      const o = this.ghost > 0 ? 0.35 : 1;
      if (m.map && m.opacity !== o) { m.transparent = o < 1; m.opacity = o; m.needsUpdate = true; }
    }
  }

  dispose() { this.root.removeFromParent(); for (const m of this.mats) m.dispose(); }
}
