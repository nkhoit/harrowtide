import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Assets, ClipMeta } from '../engine/assets';
import { WEAPONS, type WeaponType } from '../data/items';
import { RARITY_COLOR, type ClassId, type Rarity } from './types';

const LOWER = /^(hips|thigh|shin|foot)/;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

interface Playing { act: THREE.AnimationAction; low: THREE.AnimationAction; name: string; rate: number }

/** The player's model: layered locomotion and attacks, weapon attachment, facing. */
export class Hero {
  root = new THREE.Group();
  yaw = 0;
  tipL = new THREE.Vector3(); tip = new THREE.Vector3(); base = new THREE.Vector3();
  private mixer: THREE.AnimationMixer;
  private meta: ClipMeta;
  private clips = new Map<string, { up: THREE.AnimationAction; low: THREE.AnimationAction }>();
  private bones: Record<string, THREE.Object3D> = {};
  private loco: { name: string; w: number }[] = [];
  private action: Playing | null = null;
  private fading: Playing[] = [];
  private hipYaw = 0;
  private stance = 'one';
  private weapons: THREE.Object3D[] = [];
  private weaponLen = 1;
  private mats: THREE.MeshStandardMaterial[] = [];
  private q = new THREE.Quaternion(); private q2 = new THREE.Quaternion(); private up = new THREE.Vector3(0, 1, 0);
  flash = 0;
  ghost = 0;

  constructor(private assets: Assets, public cls: ClassId, tint?: number) {
    const id = 'hero_' + cls, src = assets.models[id];
    this.meta = assets.clips[id].clips;
    const body = clone(src.scene);
    this.root.add(body);
    body.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh) {
        m.castShadow = m.receiveShadow = true;
        m.frustumCulled = false;
        const old = m.material as THREE.MeshStandardMaterial;
        const mat = new THREE.MeshStandardMaterial({ map: old.map, normalMap: old.normalMap, roughness: 0.68, metalness: 0.1, emissive: 0x000000 });
        if (tint !== undefined) Object.assign(mat, { transparent: true, opacity: 0.55, emissive: new THREE.Color(tint), emissiveIntensity: 0.9, map: null, color: new THREE.Color(0x111111), depthWrite: false });
        mat.onBeforeCompile = (s) => {
          s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            totalEmissiveRadiance += (diffuseColor.rgb * 1.5 + .012) * vec3(.75, .9, 1.) * pow(1. - clamp(dot(normalize(vViewPosition), normal), 0., 1.), 2.5);`);
        };
        m.material = mat;
        this.mats.push(mat);
      }
      if ((o as THREE.Bone).isBone) this.bones[o.name] = o;
    });
    this.mixer = new THREE.AnimationMixer(body);
    for (const c of src.animations) {
      const split = (low: boolean) => new THREE.AnimationClip(c.name + (low ? '_low' : '_up'), c.duration, c.tracks.filter((t) => LOWER.test(t.name) === low));
      const mk = (low: boolean) => {
        const a = this.mixer.clipAction(split(low));
        if (!this.meta[c.name]?.loop) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
        a.setEffectiveWeight(0);
        return a;
      };
      this.clips.set(c.name, { up: mk(false), low: mk(true) });
    }
    for (const n of ['idle_one', 'idle_two', 'idle_bow', 'run_one', 'run_two', 'run_bow']) {
      const c = this.clips.get(n)!;
      c.up.play(); c.low.play();
      this.loco.push({ name: n, w: n === 'idle_one' ? 1 : 0 });
    }
  }

  equip(type: WeaponType, rarity: Rarity) {
    for (const w of this.weapons) w.removeFromParent();
    this.weapons = [];
    const b = WEAPONS[type];
    this.stance = b.stance;
    const glow = { common: 0, magic: 0.25, rare: 0.35, legendary: 0.9 }[rarity];
    for (const side of b.hold === 'both' ? ['R', 'L'] : b.hold === 'left' ? ['L'] : ['R']) {
      const w = this.assets.prop('wp_' + type);
      const m = (w.material as THREE.MeshStandardMaterial).clone();
      m.roughness = 0.5;
      if (glow) { m.emissive = new THREE.Color(RARITY_COLOR[rarity]); m.emissiveMap = m.map; m.emissiveIntensity = glow; }
      w.material = m;
      w.scale.setScalar(1.12);
      this.bones['weapon_' + side].add(w);
      this.weapons.push(w);
    }
    this.weaponLen = (this.assets.props['wp_' + type].top ?? 1) * 1.12;
  }

  /** Starts an action clip stretched to `time` seconds. Returns the fraction at which it lands. */
  play(name: string, time: number): number {
    const c = this.clips.get(name);
    if (!c) return 0;
    const loop = !!this.meta[name].loop;
    if (this.action?.name === name && loop) { this.action.rate = this.meta[name].dur / time; return 0; }
    if (this.action) this.fading.push(this.action);
    this.fading = this.fading.filter((f) => f.act !== c.up);
    for (const a of [c.up, c.low]) { a.reset(); a.play(); }
    this.action = { act: c.up, low: c.low, name, rate: this.meta[name].dur / Math.max(0.05, time) };
    return this.meta[name].hit ?? 0.4;
  }
  stop() { if (this.action) { this.fading.push(this.action); this.action = null; } }
  get acting() { return this.action?.name ?? null; }
  duration(name: string) { return this.meta[name]?.dur ?? 0.5; }

  update(dt: number, vx: number, vz: number, face: number, turnRate = 16) {
    this.yaw += wrap(face - this.yaw) * (1 - Math.exp(-dt * turnRate));
    this.root.rotation.y = this.yaw;
    const speed = Math.hypot(vx, vz), run = Math.min(1, speed / 2.5), k = 1 - Math.exp(-dt * 14);

    // Legs follow the direction of travel while the torso keeps facing the target.
    let rel = speed > 0.4 ? wrap(Math.atan2(vx, vz) - this.yaw) : 0, back = 1;
    if (Math.abs(rel) > 1.75) { rel = wrap(rel + Math.PI); back = -1; }
    this.hipYaw += wrap(rel - this.hipYaw) * k;

    const a = this.action;
    let actW = 0, lowW = 0;
    if (a) {
      const fin = !a.act.isRunning() && !this.meta[a.name].loop;
      a.act.setEffectiveTimeScale(a.rate); a.low.setEffectiveTimeScale(a.rate);
      if (fin) this.stop();
      const w = Math.min(1, a.act.getEffectiveWeight() + dt * 18);
      a.act.setEffectiveWeight(w);
      const full = /^(dodge|leap|death|dash|spin|kick|slam|meditate)$/.test(a.name);
      a.low.setEffectiveWeight(w * (full ? 1 : 1 - run));
      actW = w; lowW = a.low.getEffectiveWeight();
    }
    for (let i = this.fading.length - 1; i >= 0; i--) {
      const f = this.fading[i], w = f.act.getEffectiveWeight() - dt * 9;
      if (w <= 0 || f.act === a?.act) { if (f.act !== a?.act) { f.act.stop(); f.low.stop(); } this.fading.splice(i, 1); continue; }
      f.act.setEffectiveWeight(w); f.low.setEffectiveWeight(Math.min(w, f.low.getEffectiveWeight()));
      actW = Math.min(1, actW + w); lowW = Math.min(1, lowW + f.low.getEffectiveWeight());
    }
    for (const l of this.loco) {
      const want = l.name === `run_${this.stance}` ? run : l.name === `idle_${this.stance}` ? 1 - run : 0;
      l.w += (want - l.w) * k;
      const c = this.clips.get(l.name)!, sp = l.name.startsWith('run') ? (Math.max(2.5, speed) / (this.meta[l.name].speed ?? 5)) * back : 1;
      c.up.setEffectiveWeight(l.w * (1 - actW)); c.low.setEffectiveWeight(l.w * (1 - lowW));
      c.up.setEffectiveTimeScale(sp); c.low.setEffectiveTimeScale(sp);
    }
    this.mixer.update(dt);

    const hips = this.bones.hips, spine = this.bones.spine, twist = this.hipYaw * (1 - lowW);
    if (Math.abs(twist) > 0.01) {
      const old = this.q2.copy(hips.quaternion);
      hips.quaternion.premultiply(this.q.setFromAxisAngle(this.up, twist));
      // spine' = hips'^-1 * hips * spine keeps the torso where it was.
      spine.quaternion.premultiply(this.q.copy(hips.quaternion).invert().multiply(old));
    }
    this.flash = Math.max(0, this.flash - dt * 7);
    for (const m of this.mats) {
      if (!m.transparent || this.ghost > 0) m.emissive.setRGB(this.flash * 1.1, this.flash * 0.25, this.flash * 0.2);
      const o = this.ghost > 0 ? 0.35 : 1;
      if (m.map && m.opacity !== o) { m.transparent = o < 1; m.opacity = o; m.needsUpdate = true; }
    }
    this.root.updateMatrixWorld(true);
    const w = this.weapons[0];
    if (w) { this.tip.set(0, this.weaponLen, 0).applyMatrix4(w.matrixWorld); this.base.set(0, this.weaponLen * 0.35, 0).applyMatrix4(w.matrixWorld); }
    const w2 = this.weapons[1];
    if (w2) this.tipL.set(0, this.weaponLen, 0).applyMatrix4(w2.matrixWorld);
  }

  dispose() { this.mixer.stopAllAction(); this.root.removeFromParent(); for (const m of this.mats) m.dispose(); }
}
