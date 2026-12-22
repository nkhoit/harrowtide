import * as THREE from 'three';
import { COL, T, type FxShape, type RGB } from '../engine/fx';
import type { HitSpec } from './damage';
import type { Game, HitOpts } from './game';
import { Hero } from './hero';
import type { Enemy } from './horde';

export type Look = 'arrow' | 'fire' | 'ice' | 'spark' | 'axe' | 'disc' | 'knife' | 'rock' | 'shade' | 'hook' | 'orb' | 'wave' | 'bolt' | 'keg';
export interface Shot {
  x: number; y: number; z: number; dir: number; speed: number; r: number; life: number;
  spec: HitSpec; look: Look; col: RGB;
  pierce?: number; // enemies passed before stopping; Infinity never stops
  opts?: HitOpts;
  bounce?: number; // ricochets left
  seek?: number; // turn rate toward the nearest enemy
  back?: boolean; // returns to the player
  linger?: number; // seconds spent grinding at the far end before returning
  rehit?: number; // seconds before the same enemy can be hit again
  arc?: number; // lobbed: seconds of flight, ignores enemies until it lands
  onHit?: (e: Enemy, s: Live) => void;
  onEnd?: (s: Live) => void;
  onTick?: (s: Live, dt: number) => void;
}
export interface Live extends Shot { t: number; hits: Map<number, number>; phase: number; spin: number; dead: boolean; boosted?: boolean; vy: number }
interface Foe { x: number; y: number; z: number; vx: number; vz: number; t: number; dmg: number; col: RGB; s: number }
export interface Zone { x: number; z: number; r: number; t: number; every: number; acc: number; tick: (z: Zone) => void; shape?: FxShape; slow: number; look?: (z: Zone, dt: number) => void; follow?: boolean; tag?: string; end?: (z: Zone) => void }
export interface Orbit { n: number; r: number; speed: number; t: number; a: number; spec: HitSpec; opts?: HitOpts; look: 'bead' | 'ball'; hits: Map<number, number>; every: number; arc?: () => void; acc: number; hand: 1 | -1 }
export interface Ally {
  kind: 'wolf' | 'shade' | 'ballista' | 'decoy'; x: number; z: number; yaw: number; t: number; cd: number; ct: number; clip: string; acting: number;
  spec: HitSpec; opts?: HitOpts; tgt: Enemy | null; hero?: Hero; mesh?: THREE.Object3D; onHit?: (e: Enemy) => void; fire?: (a: Ally, e: Enemy) => void; end?: (a: Ally) => void; rate: number; frenzy: number; vx: number; vz: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Everything the player has put into the world, plus enemy projectiles. */
export class Arsenal {
  shots: Live[] = []; foes: Foe[] = []; zones: Zone[] = []; orbits: Orbit[] = []; allies: Ally[] = [];
  private timers: { t: number; fn: () => void }[] = [];
  private inst: Record<string, THREE.InstancedMesh> = {};
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private v = new THREE.Vector3(); private s = new THREE.Vector3();

  constructor(private g: Game) {
    const metal = new THREE.MeshStandardMaterial({ color: 0x9aa4a8, roughness: 0.4, metalness: 0.55, emissive: 0x1a1d20 });
    const wood = new THREE.CylinderGeometry(0.018, 0.018, 0.95, 5).rotateX(Math.PI / 2);
    const arrow = merge([wood, new THREE.ConeGeometry(0.055, 0.2, 4).rotateX(Math.PI / 2).translate(0, 0, 0.55), new THREE.BoxGeometry(0.13, 0.012, 0.2).translate(0, 0, -0.42), new THREE.BoxGeometry(0.012, 0.13, 0.2).translate(0, 0, -0.42)]);
    const knife = merge([new THREE.ConeGeometry(0.065, 0.44, 4).scale(1, 1, 0.3).rotateX(Math.PI / 2).translate(0, 0, 0.18), new THREE.BoxGeometry(0.035, 0.035, 0.2).translate(0, 0, -0.13)]);
    const blades: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.2, 0.2, 0.05, 14)];
    for (let i = 0; i < 6; i++) blades.push(new THREE.ConeGeometry(0.12, 0.34, 3).scale(1, 1, 0.25).rotateX(-Math.PI / 2).rotateZ(0).translate(0.06, 0, 0.3).rotateY((i * Math.PI) / 3));
    const rock = new THREE.IcosahedronGeometry(0.3, 1);
    const shard = new THREE.ConeGeometry(0.09, 0.6, 5).rotateX(Math.PI / 2);
    const mk = (k: string, geo: THREE.BufferGeometry, mat: THREE.Material, n: number) => {
      const im = new THREE.InstancedMesh(geo, mat, n);
      im.renderOrder = 2; // with the hero, so the outline that shows behind cover ignores the hero's own arrows
      im.count = 0; im.frustumCulled = false; im.castShadow = true;
      this.inst[k] = im; g.view.scene.add(im);
    };
    mk('arrow', arrow, new THREE.MeshStandardMaterial({ color: 0x8a7458, roughness: 0.7, emissive: 0x2a2016 }), 260);
    mk('knife', knife, metal, 260);
    mk('disc', merge(blades), metal, 40);
    mk('rock', rock, new THREE.MeshStandardMaterial({ color: 0x1a0d08, roughness: 0.9, emissive: 0xff4a10, emissiveIntensity: 1.6 }), 90);
    mk('ice', shard, new THREE.MeshStandardMaterial({ color: 0x9fdcff, roughness: 0.15, emissive: 0x2a7bc0, emissiveIntensity: 1.3 }), 260);
    mk('shade', knife, new THREE.MeshStandardMaterial({ color: 0x120a1c, roughness: 0.3, emissive: 0x7a2cff, emissiveIntensity: 1.5 }), 160);
    mk('bead', new THREE.IcosahedronGeometry(0.2, 2), new THREE.MeshStandardMaterial({ color: 0x5a2f12, roughness: 0.45, emissive: 0xff9a2a, emissiveIntensity: 0.6 }), 60);
    const axe = g.assets.propMesh('wp_axe');
    mk('axe', axe.geometry, axe.material, 24);
  }

  after(t: number, fn: () => void) { this.timers.push({ t, fn }); }
  fire(s: Shot): Live {
    const l: Live = { ...s, t: 0, hits: new Map(), phase: 0, spin: Math.random() * 6, dead: false, vy: s.arc ? 4.9 * s.arc : 0 };
    this.shots.push(l);
    return l;
  }
  foe(x: number, y: number, z: number, dir: number, speed: number, dmg: number, col: RGB, s = 1) {
    if (this.foes.length < 260) this.foes.push({ x, y, z, vx: Math.sin(dir) * speed, vz: Math.cos(dir) * speed, t: 5, dmg, col, s });
  }
  zone(z: Omit<Zone, 'acc' | 'slow'> & { slow?: number }): Zone { const o = { slow: 0, acc: 0, ...z }; this.zones.push(o); return o; }
  orbit(o: Omit<Orbit, 'a' | 'hits' | 'acc'>): Orbit { const n = { ...o, a: Math.random() * 6, hits: new Map(), acc: 0 }; this.orbits.push(n); return n; }
  ally(a: Pick<Ally, 'kind' | 'x' | 'z' | 't' | 'spec'> & Partial<Ally>): Ally {
    const n: Ally = { yaw: this.g.p.aim, cd: 0.3, ct: 0, clip: 'walk', acting: 0, tgt: null, rate: 1, frenzy: 0, vx: 0, vz: 0, ...a };
    if (n.kind === 'shade' || n.kind === 'decoy') {
      n.hero = new Hero(this.g.assets, this.g.cls, n.kind === 'shade' ? 0x2fd0c0 : 0x7a2cff);
      n.hero.equip(this.g.weapon.type, 'common');
      this.g.view.scene.add(n.hero.root);
      n.hero.yaw = n.yaw;
    }
    if (n.kind === 'ballista') { n.mesh = this.g.assets.prop('pr_ballista'); this.g.view.scene.add(n.mesh); }
    this.allies.push(n);
    return n;
  }
  dismiss(a: Ally) { a.t = Math.min(a.t, 0); }

  update(dt: number) {
    for (let i = this.timers.length - 1; i >= 0; i--) if ((this.timers[i].t -= dt) <= 0) { const [t] = this.timers.splice(i, 1); t.fn(); }
    for (let i = this.shots.length - 1; i >= 0; i--) { this.move(this.shots[i], dt); if (this.shots[i].dead) this.shots.splice(i, 1); }
    this.updateFoes(dt);
    const g = this.g;
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      if (z.follow) { z.x = g.p.x; z.z = g.p.z; }
      z.look?.(z, dt);
      z.acc += dt;
      while (z.acc >= z.every) { z.acc -= z.every; z.tick(z); }
      if ((z.t -= dt) <= 0) { if (z.shape) g.fx.stop(z.shape); z.end?.(z); this.zones.splice(i, 1); }
    }
    for (let i = this.orbits.length - 1; i >= 0; i--) {
      const o = this.orbits[i];
      o.a += o.speed * o.hand * dt; o.acc += dt;
      for (let k = 0; k < o.n; k++) {
        const a = o.a + (k / o.n) * Math.PI * 2, x = g.p.x + Math.sin(a) * o.r, z = g.p.z + Math.cos(a) * o.r;
        for (const e of [...g.horde.near(x, z, 0.5)]) {
          if ((o.hits.get(e.id) ?? 0) > g.time) continue;
          o.hits.set(e.id, g.time + o.every);
          g.strike(e, o.spec, { ...o.opts, dx: e.x - g.p.x, dz: e.z - g.p.z });
        }
        if (o.look === 'ball') {
          g.fx.sprite(x, 1.1, z, 0.95 + Math.random() * 0.35, T.SOFT, COL.lightning, 0.9);
          g.fx.sprite(x, 1.1, z, 0.75, T.SPLASH, COL.lightning, 0.8, Math.random() * 6);
          if (Math.random() < dt * 5) g.fx.bolt(x, 1.1, z, x + (Math.random() - 0.5) * 2, 0.1, z + (Math.random() - 0.5) * 2, COL.lightning, 0.06, 0.1);
        } else g.fx.sprite(x, 1, z, 0.6, T.SOFT, COL.saffron, 0.4);
      }
      if (o.arc && o.acc > 0.7) { o.acc = 0; o.arc(); }
      if ((o.t -= dt) <= 0) this.orbits.splice(i, 1);
    }
    this.updateAllies(dt);
  }

  private move(s: Live, dt: number) {
    const g = this.g, p = g.p;
    s.t += dt; s.spin += dt * 15;
    if (s.arc) {
      const k = s.t / s.arc;
      s.x += Math.sin(s.dir) * s.speed * dt; s.z += Math.cos(s.dir) * s.speed * dt;
      s.y = Math.max(0.1, 1.2 * (1 - k) + 4 * k * (1 - k) * (1.2 + s.arc * 2.6));
      this.trail(s, dt);
      if (k >= 1) { s.dead = true; s.onEnd?.(s); }
      return;
    }
    if (s.back && s.phase === 0 && s.t >= s.life) { s.phase = s.linger ? 1 : 2; s.t = 0; s.hits.clear(); }
    if (s.phase === 1) { if (s.t > s.linger!) { s.phase = 2; s.hits.clear(); } }
    else {
      if (s.phase === 2) { s.dir = Math.atan2(p.x - s.x, p.z - s.z); if (Math.hypot(p.x - s.x, p.z - s.z) < 1 || s.t > 3.5) { s.dead = true; s.onEnd?.(s); return; } }
      else if (s.seek) {
        const t = g.horde.nearest(s.x, s.z, 7, (e) => s.hits.has(e.id));
        if (t) s.dir += Math.max(-s.seek * dt, Math.min(s.seek * dt, wrap(Math.atan2(t.x - s.x, t.z - s.z) - s.dir)));
      }
      // Sub-step so fast arrows cannot skip over thin enemies.
      s.x += Math.sin(s.dir) * s.speed * dt; s.z += Math.cos(s.dir) * s.speed * dt;
    }
    s.onTick?.(s, dt);
    if (!s.boosted) for (const z of this.zones) if (z.tag === 'wall' && Math.abs(s.x - z.x) < z.r && Math.abs(s.z - z.z) < z.r) {
      s.boosted = true; s.spec = { ...s.spec, more: (s.spec.more ?? 0) + g.wallBonus, ailment: { ...s.spec.ailment, ignite: 100 } }; s.col = COL.fire;
    }
    this.trail(s, dt);
    const back = Math.min(s.speed * dt, 1.2) * 0.5;
    for (const e of g.horde.near(s.x - Math.sin(s.dir) * back, s.z - Math.cos(s.dir) * back, s.r + back, [])) {
      const h = s.hits.get(e.id);
      if (h !== undefined && (!s.rehit || g.time < h)) continue;
      s.hits.set(e.id, g.time + (s.rehit ?? 0));
      g.strike(e, s.spec, { knock: 2, ...s.opts, dx: Math.sin(s.dir), dz: Math.cos(s.dir) });
      s.onHit?.(e, s);
      if (s.bounce !== undefined) {
        if (s.bounce-- <= 0) { s.dead = true; s.onEnd?.(s); return; }
        const n = g.horde.nearest(s.x, s.z, 8.5, (q) => q === e || s.hits.has(q.id)) ?? g.horde.nearest(s.x, s.z, 8.5, (q) => q === e);
        if (!n) { s.dead = true; s.onEnd?.(s); return; }
        s.hits.delete(n.id); s.dir = Math.atan2(n.x - s.x, n.z - s.z); s.life = s.t + 0.9;
        return;
      }
      if (s.pierce !== undefined && s.phase === 0 && s.pierce-- <= 0) { s.dead = true; s.onEnd?.(s); return; }
    }
    if (!s.back && s.t >= s.life) { s.dead = true; s.onEnd?.(s); }
  }

  private trail(s: Live, dt: number) {
    const fx = this.g.fx, { x, y, z } = s;
    switch (s.look) {
      case 'fire': case 'keg':
        fx.sprite(x, y, z, s.r * 3.4, T.SOFT, s.col, 0.9); fx.sprite(x, y, z, s.r * 2.6, T.FLAME2, s.col, 1, s.spin);
        if (Math.random() < dt * 70) fx.burst(x, y, z, { n: 1, tile: [T.FLAME0, T.FLAME3, T.FLAME1], col: s.col, speed: [0, 1], up: [0.3, 1.5], size: [0.3, 0.6], life: [0.18, 0.4], grow: 0.4 });
        if (Math.random() < dt * 24) fx.burst(x, y, z, { n: 1, tile: T.SMOKE1, col: COL.smoke, a: 0.4, size: [0.4, 0.7], grow: 2, life: [0.4, 0.8], up: [0.4, 1], add: false });
        break;
      case 'rock': if (Math.random() < dt * 60) fx.burst(x, y, z, { n: 1, tile: [T.FLAME0, T.SOFT], col: COL.fire, size: [0.25, 0.5], life: [0.15, 0.35], grow: 0.3 }); break;
      case 'ice': case 'orb':
        fx.sprite(x, y, z, s.look === 'orb' ? 2.6 : 0.6, T.SOFT, COL.cold, 0.6);
        if (s.look === 'orb') { fx.sprite(x, y, z, 1.5, T.SPLASH, COL.cold, 0.9, s.spin * 0.4); fx.sprite(x, y, z, 1.2, T.FLAME2, [0.9, 1.9, 2.8], 0.9, -s.spin * 0.3); }
        if (Math.random() < dt * (s.look === 'orb' ? 60 : 20)) fx.burst(x, y, z, { n: 1, tile: [T.GLINT, T.SMOKE1], col: COL.cold, a: 0.6, size: [0.15, 0.4], life: [0.2, 0.5], speed: [0, 1] });
        break;
      case 'spark': case 'bolt':
        fx.sprite(x, y, z, 0.9, T.SOFT, s.col, 0.8); fx.sprite(x, y, z, 0.7, T.SPLASH, s.col, 0.9, s.spin * 3);
        if (Math.random() < dt * 40) fx.bolt(x, y, z, x - Math.sin(s.dir) * 1.2 + (Math.random() - 0.5), y + (Math.random() - 0.5) * 0.7, z - Math.cos(s.dir) * 1.2 + (Math.random() - 0.5), s.col, 0.06, 0.12);
        break;
      case 'wave':
        if (Math.random() < dt * 90) fx.burst(x + (Math.random() - 0.5) * s.r * 2 * Math.cos(s.dir), 0.5, z - (Math.random() - 0.5) * s.r * 2 * Math.sin(s.dir), { n: 1, tile: [T.SMOKE2, T.STREAK, T.SPLASH], col: s.col, a: 0.7, dir: s.dir, cone: 0.3, speed: [3, 9], up: [0, 3], size: [0.4, 1], life: [0.15, 0.4] });
        break;
      case 'shade': fx.sprite(x, y, z, 0.8, T.SOFT, COL.violet, 0.5); break;
      case 'arrow': case 'knife': case 'hook': if (Math.random() < dt * 34) fx.burst(x, y, z, { n: 1, tile: T.SOFT, col: s.col, a: 0.35, size: [0.14, 0.24], life: [0.1, 0.2] }); break;
    }
  }

  private updateFoes(dt: number) {
    const g = this.g, p = g.p;
    for (let i = this.foes.length - 1; i >= 0; i--) {
      const f = this.foes[i];
      f.x += f.vx * dt; f.z += f.vz * dt; f.t -= dt;
      g.fx.sprite(f.x, f.y, f.z, 1.25 * f.s, T.SOFT, f.col, 0.6); g.fx.sprite(f.x, f.y, f.z, 0.85 * f.s, T.FLAME2, f.col, 1, g.time * 7 + i); g.fx.sprite(f.x, f.y, f.z, 0.34 * f.s, T.SOFT, [3, 2.6, 2.6], 1);
      if (Math.random() < dt * 26) g.fx.burst(f.x, f.y, f.z, { n: 1, tile: T.SOFT, col: f.col, a: 0.6, size: [0.2, 0.4], life: [0.2, 0.4], grow: 0.2 });
      const hit = Math.hypot(f.x - p.x, f.z - p.z) < p.r + 0.28 * f.s;
      if (hit) g.hurtPlayer(f.dmg, f.x - f.vx, f.z - f.vz, 0.4, null);
      if (hit || f.t <= 0) { g.fx.hit(f.x, f.y, f.z, 0.9, f.col); this.foes.splice(i, 1); }
    }
  }
  /** Destroys enemy projectiles in a circle. */
  clearFoes(x: number, z: number, r: number) {
    for (let i = this.foes.length - 1; i >= 0; i--) { const f = this.foes[i]; if ((f.x - x) ** 2 + (f.z - z) ** 2 < r * r) { this.g.fx.hit(f.x, f.y, f.z, 0.6, f.col); this.foes.splice(i, 1); } }
  }

  private updateAllies(dt: number) {
    const g = this.g;
    for (let i = this.allies.length - 1; i >= 0; i--) {
      const a = this.allies[i];
      if (a.kind !== 'wolf' || a.t <= 0) a.t -= dt;
      a.cd -= dt * a.rate; a.frenzy = Math.max(0, a.frenzy - dt);
      if (a.t <= 0) {
        g.fx.burst(a.x, 1, a.z, { n: 10, tile: [T.SMOKE0, T.SMOKE1], col: a.kind === 'decoy' ? [0.25, 0.1, 0.4] : COL.smoke, a: 0.6, speed: [1, 3], size: [0.7, 1.3], life: [0.4, 0.8], grow: 1.6, add: false });
        a.end?.(a); a.hero?.dispose(); a.mesh?.removeFromParent(); this.allies.splice(i, 1); continue;
      }
      if (a.kind === 'decoy') { a.hero!.root.position.set(a.x, 0, a.z); a.hero!.update(dt, 0, 0, a.yaw); if (Math.random() < dt * 14) g.fx.burst(a.x, 0.8, a.z, { n: 1, tile: T.SMOKE1, col: COL.violet, a: 0.35, up: [0.5, 1.5], size: [0.5, 0.9], life: [0.4, 0.7], spread: 0.6 }); continue; }
      if (a.kind === 'ballista') {
        if (!a.tgt?.alive || a.cd <= 0) a.tgt = g.horde.nearest(a.x, a.z, 13);
        if (a.tgt) {
          a.yaw += wrap(Math.atan2(a.tgt.x - a.x, a.tgt.z - a.z) - a.yaw) * Math.min(1, dt * 9);
          if (a.cd <= 0) { a.cd = 0.75; a.fire!(a, a.tgt); a.acting = 1; }
        }
        a.acting = Math.max(0, a.acting - dt * 6);
        a.mesh!.position.set(a.x - Math.sin(a.yaw) * a.acting * 0.25, 0, a.z - Math.cos(a.yaw) * a.acting * 0.25); a.mesh!.rotation.y = a.yaw + g.ballistaYaw;
        continue;
      }
      // Wolves and shades hunt near the player.
      const sp = (a.kind === 'wolf' ? 9 : 10.5) * (a.frenzy > 0 ? 1.3 : 1);
      if (!a.tgt?.alive || Math.hypot(a.tgt.x - g.p.x, a.tgt.z - g.p.z) > 15) a.tgt = g.horde.nearest(a.x + (g.p.x - a.x) * 0.4, a.z + (g.p.z - a.z) * 0.4, 10, (e) => this.allies.some((o) => o !== a && o.tgt === e && !e.boss && e.hp < e.max * 0.5));
      const slot = i * 2.1 + 1, tx = a.tgt ? a.tgt.x : g.p.x + Math.sin(slot) * 2.4, tz = a.tgt ? a.tgt.z : g.p.z + Math.cos(slot) * 2.4;
      const dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz), reach = a.tgt ? a.tgt.r + 1.25 : 0.4;
      a.vx = a.vz = 0;
      if (d > reach && a.acting <= 0) { const v = Math.min(sp, (d - reach) * 9); a.vx = (dx / d) * v; a.vz = (dz / d) * v; a.x += a.vx * dt; a.z += a.vz * dt; g.map.resolve(a, 0.35); }
      if (d > 26) { a.x = g.p.x + 1; a.z = g.p.z + 1; }
      if (d > 0.3) a.yaw += wrap(Math.atan2(dx, dz) - a.yaw) * Math.min(1, dt * 14);
      if (a.tgt && d <= reach + 0.35 && a.cd <= 0) {
        a.cd = 0.62; a.acting = 0.3; a.ct = 0; a.clip = 'attack';
        const e = a.tgt;
        if (a.hero) { a.hero.play(['hook_a', 'hook_b', 'kick'][Math.floor(Math.random() * 3)], 0.34); }
        this.after(0.13, () => { if (e.alive) { g.strike(e, a.spec, { ...a.opts, dx: e.x - a.x, dz: e.z - a.z, knock: 2 }); a.onHit?.(e); } });
      }
      a.acting -= dt;
      if (a.acting <= 0 && a.clip === 'attack' && a.kind === 'wolf' && a.ct > 0.5) { a.clip = 'walk'; a.ct = 0; }
      const moving = Math.hypot(a.vx, a.vz);
      a.ct += dt * (a.clip === 'attack' ? 1 : moving > 0.5 ? moving / 6 : 0.12);
      if (a.hero) { a.hero.root.position.set(a.x, 0, a.z); a.hero.update(dt, a.vx, a.vz, a.yaw); }
    }
  }

  drawAllies() {
    const c = this.g.crowds.ally_wolf;
    for (const a of this.allies) if (a.kind === 'wolf') { const cl = c.clips[a.clip]; c.push(a.x, 0, a.z, a.yaw, 1.05, 0, 0, 0, c.rowOf(cl, a.ct), 0, 0, 0, a.frenzy > 0 ? 1.2 : 0.06, a.frenzy > 0 ? 0.3 : 0.1, 0.1, a.t < 0 ? 0.5 : 0, 0); }
    const n: Record<string, number> = {};
    for (const k in this.inst) n[k] = 0;
    const put = (k: string, x: number, y: number, z: number, rx: number, ry: number, rz: number, s: number) => {
      const im = this.inst[k];
      if (n[k] < im.instanceMatrix.count) im.setMatrixAt(n[k]++, this.m.compose(this.v.set(x, y, z), this.q.setFromEuler(this.e.set(rx, ry, rz, 'YXZ')), this.s.setScalar(s)));
    };
    for (const s of this.shots) {
      if (s.look === 'arrow' || s.look === 'hook' || s.look === 'keg') put('arrow', s.x, s.y, s.z, 0, s.dir, 0, s.look === 'arrow' ? 1 : 1.5);
      else if (s.look === 'knife') put('knife', s.x, s.y, s.z, 0, s.dir, s.spin, 1.25);
      else if (s.look === 'shade') put('shade', s.x, s.y, s.z, 0, s.dir, 0.4, 1.5);
      else if (s.look === 'ice') put('ice', s.x, s.y, s.z, 0, s.dir, s.spin, 0.9);
      else if (s.look === 'disc') put('disc', s.x, s.y, s.z, 0, s.spin * 2, 0, 1.35);
      else if (s.look === 'rock') put('rock', s.x, s.y, s.z, s.spin, s.spin * 0.7, 0, 0.8 + s.r * 0.3);
      else if (s.look === 'axe') put('axe', s.x, s.y, s.z, Math.PI / 2, s.spin * 1.2, 0, 0.95 * s.r);
    }
    for (const o of this.orbits) if (o.look === 'bead') for (let k = 0; k < o.n; k++) { const a = o.a + (k / o.n) * Math.PI * 2; put('bead', this.g.p.x + Math.sin(a) * o.r, 1, this.g.p.z + Math.cos(a) * o.r, a, a, 0, 1.2); }
    for (const k in this.inst) { const im = this.inst[k]; im.count = n[k]; im.visible = n[k] > 0; if (n[k]) im.instanceMatrix.needsUpdate = true; }
  }

  clear() {
    for (const a of this.allies) { a.hero?.dispose(); a.mesh?.removeFromParent(); }
    this.shots.length = this.foes.length = this.zones.length = this.orbits.length = this.allies.length = this.timers.length = 0;
  }
  dispose() { for (const k in this.inst) { this.inst[k].removeFromParent(); this.inst[k].dispose(); } }
}

function merge(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  for (const g0 of gs) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    pos.push(...g.getAttribute('position').array); nor.push(...g.getAttribute('normal').array); uv.push(...g.getAttribute('uv').array);
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return o;
}
