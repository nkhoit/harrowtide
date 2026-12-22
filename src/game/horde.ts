import type { ClipInfo, Crowd } from '../engine/crowd';
import { D } from '../engine/fx';
import { ELITE_MODS, ENEMIES, dmgScale, hpScale, type EliteMod, type EnemyDef } from '../data/enemies';
import type { Game } from './game';
import type { Elem } from './types';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const R = Math.random;

export class Enemy {
  def!: EnemyDef; crowd!: Crowd;
  x = 0; y = 0; z = 0; vx = 0; vy = 0; vz = 0; yaw = 0; spin = 0;
  hp = 1; max = 1; r = 0.5; scale = 1; speed = 1; dmg = 1; armour = 0;
  st: 'move' | 'attack' | 'dead' | 'idle' = 'move';
  t = 0; clip!: ClipInfo; ct = 0; crate = 1; prev = 0; blend = 0;
  struck = false; cd = 0;
  flash = 0; squash = 0; pitch = 0; roll = 0; // recoil springs
  hurtT = 9; hurtK = 0; // time since the last blow that made it buckle, and how badly
  bleed = 0; bleedT = 0; ignite = 0; igniteT = 0; poison = 0; poisonT = 0; chill = 0; shock = 0; shockT = 0; freeze = 0; stun = 0;
  mark = 0; markT = 0; rupture = 0; ruptureX = 0; dotAcc = 0; dotT = 0;
  elite: EliteMod | null = null; boss = false;
  dissolve = 0; tint: [number, number, number] = [0, 0, 0];
  next: Enemy | null = null; id = 0; hitId = 0; deathElem: Elem = 'phys';
  bossMove = ''; bossStep = 0; angry = false; tele: { x: number; z: number; yaw: number } | null = null;

  get alive() { return this.st !== 'dead'; }
  ailments() { return +(this.bleedT > 0) + +(this.igniteT > 0) + +(this.poisonT > 0) + +(this.chill > 0 || this.freeze > 0) + +(this.shockT > 0); }
  play(name: string, dur?: number) {
    const c = this.crowd.clips[name] ?? this.crowd.clips.walk;
    this.prev = this.crowd.rowOf(this.clip ?? c, this.ct);
    this.blend = 1;
    this.clip = c; this.ct = 0; this.crate = dur ? c.dur / dur : 1;
    return c;
  }
}

const GC = 1.6, GN = 108, GH = (GC * GN) / 2;

export class Horde {
  list: Enemy[] = [];
  alive = 0;
  corpses = 0;
  bosses: Enemy[] = [];
  private grid: (Enemy | null)[] = new Array(GN * GN).fill(null);
  private uid = 1;
  private found: Enemy[] = [];

  constructor(private g: Game) {}

  private cell(v: number) { return Math.max(0, Math.min(GN - 1, Math.floor((v + GH) / GC))); }

  spawn(kind: string, x: number, z: number, opts: { elite?: boolean; hpMul?: number } = {}): Enemy | null {
    const def = ENEMIES[kind], g = this.g;
    if (def.brain !== 'boss' && this.count(def.id) >= def.cap) return null;
    // Not pooled: skills keep references to enemies for a moment after they die.
    const e = new Enemy(), min = g.time / 60;
    Object.assign(e, { def, crowd: g.crowds[def.model], x, z, id: this.uid++ });
    e.scale = def.scale * (0.92 + R() * 0.16);
    e.max = def.hp * (def.brain === 'boss' ? 1 : hpScale(min)) * (opts.hpMul ?? 1);
    e.dmg = def.dmg * (def.brain === 'boss' ? 1 : dmgScale(min));
    e.speed = def.speed * (0.9 + R() * 0.2) * (1 + min * 0.012);
    e.armour = def.armour * (1 + min * 0.25);
    e.r = def.r;
    e.boss = def.brain === 'boss';
    if (opts.elite) {
      e.elite = ELITE_MODS[Math.floor(R() * ELITE_MODS.length)];
      e.scale *= 1.38; e.r *= 1.3; e.max *= 9; e.dmg *= 1.5;
      if (e.elite.id === 'swift') e.speed *= 1.45;
      if (e.elite.id === 'iron') { e.max *= 1.4; e.armour += 60; }
      e.tint = e.elite.color;
    }
    e.hp = e.max;
    e.yaw = Math.atan2(g.p.x - x, g.p.z - z);
    e.cd = R() * 0.6;
    e.play('walk'); e.blend = 0; e.ct = R() * e.clip.dur;
    this.list.push(e);
    if (e.boss) { this.bosses.push(e); e.scale = def.scale; e.play('roar'); e.st = 'idle'; e.t = 1.6; }
    this.alive++;
    return e;
  }
  count(id: string) { let n = 0; for (const e of this.list) if (e.def.id === id) n++; return n; }

  /** Living enemies whose body overlaps the circle. The array is reused: copy it if you keep it. */
  near(x: number, z: number, r: number, out: Enemy[] = this.found): Enemy[] {
    out.length = 0;
    const m = r + 1.6, x0 = this.cell(x - m), x1 = this.cell(x + m), z0 = this.cell(z - m), z1 = this.cell(z + m);
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      for (let e = this.grid[j * GN + i]; e; e = e.next) {
        const d = r + e.r;
        if (e.alive && (e.x - x) ** 2 + (e.z - z) ** 2 < d * d) out.push(e);
      }
    }
    return out;
  }
  nearest(x: number, z: number, r: number, skip?: (e: Enemy) => boolean): Enemy | null {
    let best: Enemy | null = null, bd = Infinity;
    for (const e of this.near(x, z, r, [])) {
      if (skip?.(e)) continue;
      const d = (e.x - x) ** 2 + (e.z - z) ** 2;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  random(x: number, z: number, r: number): Enemy | null { const n = this.near(x, z, r, []); return n.length ? n[Math.floor(R() * n.length)] : null; }

  rebuild() {
    this.grid.fill(null);
    for (const e of this.list) {
      if (!e.alive) continue;
      const c = this.cell(e.z) * GN + this.cell(e.x);
      e.next = this.grid[c];
      this.grid[c] = e;
    }
  }

  update(dt: number) {
    const g = this.g, L = this.list;
    this.rebuild();
    let corpses = 0;
    for (let i = L.length - 1; i >= 0; i--) {
      const e = L[i];
      if (e.st === 'dead') { corpses++; if (this.corpse(e, dt, corpses)) { L[i] = L[L.length - 1]; L.pop(); } continue; }
      this.think(e, dt);
    }
    this.corpses = corpses;
    if (this.bosses.length) this.bosses = this.bosses.filter((b) => b.alive);
    if (g.p.hp > 0) this.separate();
  }

  private separate() {
    // Soft circle separation through the grid; each pair is visited once.
    const L = this.list;
    this.rebuild();
    for (const a of L) {
      if (!a.alive) continue;
      const cx = this.cell(a.x), cz = this.cell(a.z);
      for (let j = Math.max(0, cz - 1); j <= Math.min(GN - 1, cz + 1); j++) for (let k = Math.max(0, cx - 1); k <= Math.min(GN - 1, cx + 1); k++) {
        for (let b = this.grid[j * GN + k]; b; b = b.next) {
          if (b.id <= a.id) continue;
          const dx = b.x - a.x, dz = b.z - a.z, m = (a.r + b.r) * 0.92, d2 = dx * dx + dz * dz;
          if (d2 >= m * m || d2 < 1e-6) continue;
          const d = Math.sqrt(d2), p = ((m - d) / d) * 0.42, w = b.def.mass / (a.def.mass + b.def.mass);
          a.x -= dx * p * w; a.z -= dz * p * w; b.x += dx * p * (1 - w); b.z += dz * p * (1 - w);
        }
      }
    }
  }

  private corpse(e: Enemy, dt: number, order: number): boolean {
    e.t += dt; e.ct += dt * e.crate;
    e.blend = Math.max(0, e.blend - dt * 10); e.flash = Math.max(0, e.flash - dt * 9);
    if (e.y > 0 || e.vy > 0) {
      e.vy -= 22 * dt; e.y += e.vy * dt;
      if (e.y <= 0) { e.y = 0; if (e.vy < -4) { this.g.fx.dust(e.x, e.z, 0.5, 2); if (e.def.mat === 'flesh') this.g.fx.splat(e.x, e.z, 1.3 * e.scale, 0); } e.vy = 0; e.spin *= 0.2; }
    } else { const f = Math.exp(-dt * 6); e.vx *= f; e.vz *= f; e.spin *= f; }
    e.x += e.vx * dt; e.z += e.vz * dt; e.yaw += e.spin * dt;
    if (Math.abs(e.vx) + Math.abs(e.vz) > 0.5) this.g.map.resolve(e, e.r * 0.5);
    const hold = e.boss ? 6 : order > 90 ? 0.8 : 5;
    if (e.t > hold || e.dissolve > 0) e.dissolve += dt * (e.boss ? 0.4 : 1.5);
    return e.dissolve >= 1;
  }

  private think(e: Enemy, dt: number) {
    const g = this.g, p = g.p;
    e.t -= dt; e.cd -= dt;
    e.blend = Math.max(0, e.blend - dt * 9);
    e.flash = Math.max(0, e.flash - dt * 8.5);
    if (e.freeze <= 0) e.hurtT += dt * (e.stun > 0 ? 0.25 : 1);
    e.squash += -e.squash * Math.min(1, dt * 14); e.pitch += -e.pitch * Math.min(1, dt * 9); e.roll += -e.roll * Math.min(1, dt * 9);
    if (g.tickAilments(e, dt)) return;

    // Knockback is separate from walking so blows always read.
    if (e.vx || e.vz) {
      e.x += e.vx * dt; e.z += e.vz * dt;
      const f = Math.exp(-dt * 7.5); e.vx *= f; e.vz *= f;
      if (Math.abs(e.vx) + Math.abs(e.vz) < 0.05) e.vx = e.vz = 0;
    }
    if (e.freeze > 0) { e.freeze -= dt; if (e.freeze <= 0) g.fx.burst(e.x, e.def.h, e.z, { n: 5, tile: 12, col: [0.7, 1.4, 2], speed: [1, 4], up: [1, 4], size: [0.12, 0.3], life: [0.3, 0.5], grav: 14 }); if (!e.def.ghost) g.map.resolve(e, e.r); return; }
    if (e.stun > 0) { e.stun -= dt; e.ct += dt * 0.15; if (!e.def.ghost) g.map.resolve(e, e.r); return; }

    const tgt = g.targetFor(e), dx = tgt.x - e.x, dz = tgt.z - e.z, dist = Math.hypot(dx, dz) || 1e-3, slow = 1 - Math.min(0.6, e.chill > 0 ? 0.4 : 0) - g.slowAt(e.x, e.z);
    if (e.boss) { g.bossAI.think(e, dt, dx, dz, dist); e.ct += dt * e.crate; g.map.resolve(e, e.r * 0.8); return; }

    if (e.st === 'attack') {
      e.ct += dt * e.crate * Math.max(0.4, slow);
      const f = e.ct / e.clip.dur;
      if (!e.struck && f < e.clip.hit * 0.75) e.yaw += wrap(Math.atan2(dx, dz) - e.yaw) * Math.min(1, dt * 7);
      if (e.def.brain === 'lunge' && f > 0.3 && f < 0.6) { e.x += Math.sin(e.yaw) * 11 * dt; e.z += Math.cos(e.yaw) * 11 * dt; }
      if (!e.struck && f >= e.clip.hit) { e.struck = true; this.strike(e, dist); }
      if (f >= 1) { e.st = 'move'; e.play('walk'); e.cd = e.def.windup * (0.55 + R() * 0.6); }
    } else {
      const reach = e.def.reach * (e.elite ? 1.25 : 1) + p.r * 0.5;
      if (dist < reach && e.cd <= 0) this.beginAttack(e, tgt);
      else {
        let want = Math.atan2(dx, dz), sp = e.speed * slow;
        if (e.def.brain === 'caster') { if (dist < reach * 0.55) { want += Math.PI; sp *= 0.8; } else if (dist < reach * 0.9) { want += e.id & 1 ? 1.4 : -1.4; sp *= 0.6; } }
        else if (dist < Math.max(1.0, e.def.reach * 0.6)) sp *= 0.12;
        else want += Math.sin(g.time * 0.9 + e.id * 1.7) * 0.28; // weave, so packs do not march in lines
        const o = { x: e.x, z: e.z };
        e.x += Math.sin(want) * sp * dt; e.z += Math.cos(want) * sp * dt;
        if (!e.def.ghost && g.map.resolve(e, e.r * 0.85) && Math.hypot(e.x - o.x, e.z - o.z) < sp * dt * 0.45) {
          // Blocked head-on: slide along the obstacle, always the same way round for a given enemy.
          const s = want + (e.id & 2 ? 1.35 : -1.35);
          e.x += Math.sin(s) * sp * dt; e.z += Math.cos(s) * sp * dt;
        }
        const face = e.def.brain === 'caster' ? Math.atan2(dx, dz) : want;
        e.yaw += wrap(face - e.yaw) * Math.min(1, dt * 8);
        e.crate = Math.max(0.35, sp / (e.clip.speed * e.scale || 2));
      }
      e.ct += dt * e.crate;
    }
    if (dist > 40 && !e.elite) { const s = g.director.ringSpot(19, 23); e.x = s.x; e.z = s.z; }
  }

  private beginAttack(e: Enemy, t: { x: number; z: number }) {
    const g = this.g;
    e.st = 'attack'; e.struck = false;
    e.play('attack', (e.crowd.clips.attack?.dur ?? 1) * (e.elite?.id === 'swift' ? 0.7 : 1));
    const lead = (e.clip.hit * e.clip.dur) / e.crate;
    if (e.def.brain === 'pound') {
      e.tele = { x: e.x + Math.sin(e.yaw) * 1.6 * e.scale, z: e.z + Math.cos(e.yaw) * 1.6 * e.scale, yaw: e.yaw };
      g.fx.telegraph(e.tele.x, e.tele.z, 2.7 * e.scale, lead);
    }
    if (e.def.brain === 'burst') { e.crate *= 0.8; g.fx.telegraph(e.x, e.z, 3 * e.scale, lead / 0.8); g.sfx('fuse', 0.5, 1, e.x); }
    if (e.def.brain === 'caster') g.fx.burst(e.x, 2, e.z, { n: 8, tile: 16, col: [3, 0.25, 0.75], spread: 1, inward: true, size: [0.2, 0.4], life: [0.4, 0.6] });
    void t;
  }

  private strike(e: Enemy, dist: number) {
    const g = this.g, p = g.p;
    switch (e.def.brain) {
      case 'pound': {
        const t = e.tele ?? e;
        g.fx.dust(t.x, t.z, 2.2, 9); g.fx.rocks(t.x, t.z, 2, 9); g.fx.ring(t.x, t.z, 0.4, 3.1, [0.7, 0.6, 0.45], 0.35, 0.8);
        g.fx.decal(D.CRACK, t.x, t.z, 5, [0.01, 0.01, 0.01], 0.8, 9);
        g.view.shake(0.3 * Math.max(0, 1 - Math.hypot(p.x - t.x, p.z - t.z) / 14)); g.sfx('slam', 0.7, 0.9, t.x);
        if (Math.hypot(p.x - t.x, p.z - t.z) < 2.7 * e.scale + p.r) g.hurtPlayer(e.dmg, t.x, t.z, 1, e);
        return;
      }
      case 'burst': g.kill(e, 0, 0, 1, 'poison', true); return;
      case 'caster': {
        const n = e.elite ? 5 : 1, a = Math.atan2(p.x + p.vx * 0.25 - e.x, p.z + p.vz * 0.25 - e.z);
        for (let i = 0; i < n; i++) g.arms.foe(e.x, 1.3, e.z, a + (i - (n - 1) / 2) * 0.24, 7, e.dmg * (e.elite ? 0.55 : 1), [3, 0.25, 0.75]);
        g.sfx('foebolt', 0.45, 1, e.x);
        return;
      }
      default: {
        const a = Math.abs(wrap(Math.atan2(p.x - e.x, p.z - e.z) - e.yaw)), decoy = g.targetFor(e) !== p;
        const r = e.def.brain === 'lunge' ? 1.35 * e.scale : e.def.reach * (e.elite ? 1.35 : 1.12);
        if (!decoy && dist < r + p.r && a < 1.15) g.hurtPlayer(e.dmg, e.x, e.z, e.def.mass > 2 ? 0.7 : 0.35, e);
      }
    }
  }

  draw() {
    const g = this.g, seen = new Set<Crowd>();
    for (const id in g.crowds) { g.crowds[id].begin(); seen.add(g.crowds[id]); }
    const fx = g.view.focus.x, fz = g.view.focus.z, tm = g.time;
    for (const e of this.list) {
      if (Math.abs(e.x - fx) > 25 || e.z - fz > 17 || e.z - fz < -27) continue;
      const row = e.crowd.rowOf(e.clip, e.ct);
      let [r, gr, b] = e.tint, flick = 1;
      if (e.elite || e.boss) flick = 0.8 + 0.2 * Math.sin(tm * 5 + e.id);
      if (e.alive) {
        if (e.igniteT > 0) { const k = 0.8 + 0.4 * Math.sin(tm * 21 + e.id); r += 0.6 * k; gr += 0.17 * k; }
        if (e.poisonT > 0) { gr += 0.17; r += 0.05; }
        if (e.shockT > 0 && R() < 0.25) { r += 0.5; gr += 0.5; b += 1.3; }
        if (e.markT > 0) { r += 0.5; gr += 0.27; }
        if (e.rupture > 0) { r += 0.55; gr += 0.33; }
      } else if (e.dissolve > 0) { [r, gr, b] = e.deathElem === 'fire' ? [1.4, 0.4, 0.05] : e.deathElem === 'cold' ? [0.2, 0.6, 1.2] : e.deathElem === 'lightning' ? [0.6, 0.5, 1.5] : e.deathElem === 'poison' ? [0.3, 0.9, 0.1] : [0.06, 0.1, 0.1]; }
      // Buckling borrows the slot that blends out of the previous clip, so walking and striking carry on beneath it.
      const h = e.crowd.clips.hit, w = e.alive && h && e.hurtT < h.dur ? e.hurtK * (1 - e.hurtT / h.dur) : 0, prev = w > e.blend ? e.crowd.rowOf(h, e.hurtT) : e.prev;
      const rise = e.def.ghost && e.alive ? Math.sin(tm * 2 + e.id) * 0.08 : 0;
      e.crowd.push(e.x, e.y + rise, e.z, e.yaw, e.scale, e.squash, e.pitch, e.roll, row, prev, Math.max(w, e.blend), e.flash, r * flick, gr * flick, b * flick, Math.min(0.999, e.dissolve), e.freeze > 0 ? 1 : e.chill > 0 ? 0.4 : 0);
    }
    g.arms.drawAllies();
    for (const c of seen) c.end();
  }

  clear() { this.list.length = 0; this.bosses.length = 0; this.alive = 0; this.grid.fill(null); }
}
