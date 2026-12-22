import { COL, D, T, type RGB } from '../engine/fx';
import type { Game } from './game';
import type { Enemy } from './horde';

const R = Math.random, TAU = Math.PI * 2;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const BRINE: RGB = [2.6, 0.3, 1.5], EMBER: RGB = [3, 0.9, 0.2];

/** Boss behaviour: walk, telegraph, strike, recover. Below half life each boss speeds up and adds moves. */
export class BossAI {
  constructor(private g: Game) {}

  think(e: Enemy, dt: number, dx: number, dz: number, dist: number) {
    const want = Math.atan2(dx, dz);
    if (!e.angry && e.hp < e.max * 0.5) {
      e.angry = true; e.st = 'idle'; e.t = 1.3; e.bossMove = ''; e.play('roar', 1.3); e.tint = [0.5, 0.08, 0.04];
      this.g.sfx('roar', 1, 0.6, e.x); this.g.view.shake(0.7); this.g.fx.ring(e.x, e.z, 1, 13, EMBER, 0.8, 1.6);
    }
    if (e.st === 'idle') { if (e.t <= 0) { e.st = 'move'; e.play('walk'); e.cd = 0.5; } return; }
    if (e.st === 'attack') {
      const f = e.ct / e.clip.dur;
      if (!e.struck && f < e.clip.hit * 0.55 && e.bossMove !== 'slam') e.yaw += wrap(want - e.yaw) * Math.min(1, dt * 3.5);
      if (!e.struck && f >= e.clip.hit) { e.struck = true; this.land(e); }
      if (f >= 1) { e.st = 'move'; e.play('walk'); e.cd = (e.angry ? 0.45 : 1.1) + R() * 0.7; }
      return;
    }
    e.yaw += wrap(want - e.yaw) * Math.min(1, dt * 4.5);
    const sp = e.speed * (e.angry ? 1.35 : 1) * (e.chill > 0 ? 0.8 : 1) * (dist > 13 ? 2.2 : 1);
    if (dist > e.r + 1.6) { e.x += Math.sin(e.yaw) * sp * dt; e.z += Math.cos(e.yaw) * sp * dt; e.crate = sp / (e.clip.speed || 2.5); } else e.crate = 0.3;
    if (e.cd <= 0) this.choose(e, dist);
  }

  private start(e: Enemy, move: string, clip: string, dur: number) {
    e.st = 'attack'; e.struck = false; e.bossMove = move; e.play(clip, dur * (e.angry ? 0.82 : 1));
    return (e.clip.hit * e.clip.dur) / e.crate;
  }
  private choose(e: Enemy, dist: number) {
    const g = this.g, p = g.p, id = e.def.id, close = dist < e.def.reach + 1.2, r = R();
    e.bossStep++;
    if (id === 'warden') {
      if (close && r < 0.55) { const t = this.start(e, 'swing', 'attack', 1.35); this.cone(e, 6.2, t); }
      else { const t = this.start(e, 'slam', 'slam', 1.5), d = Math.min(dist, 9), x = e.x + Math.sin(e.yaw) * d, z = e.z + Math.cos(e.yaw) * d; e.tele = { x, z, yaw: e.yaw }; g.fx.telegraph(x, z, 4.4, t); if (dist > 6) this.lunge(e, x, z, t); }
    } else if (id === 'brine') {
      if (e.bossStep % 5 === 0) this.start(e, 'brood', 'roar', 1.4);
      else if (close && r < 0.3) { const t = this.start(e, 'swing', 'attack', 1.1); this.cone(e, 5.4, t); }
      else if (r < 0.62) this.start(e, 'orbs', 'cast', 1.4);
      else { const t = this.start(e, 'pools', 'hex', 1.2), n = e.angry ? 7 : 4; for (let i = 0; i < n; i++) { const x = p.x + p.vx * 0.4 + (i ? (R() - 0.5) * 11 : 0), z = p.z + p.vz * 0.4 + (i ? (R() - 0.5) * 9 : 0), w = t + 0.35 + i * 0.12; g.fx.telegraph(x, z, 2.5, w); g.arms.after(w, () => this.geyser(x, z, 2.5, e.dmg, e)); } }
    } else {
      if (e.bossStep % 6 === 0) this.start(e, 'summon', 'roar', 1.5);
      else if (close && r < 0.5) { const second = R() < 0.5, t = this.start(e, 'swing', second ? 'sweep' : 'attack', 1.2); this.cone(e, 7, t); }
      else if (r < 0.75) { const t = this.start(e, 'rift', 'slam', 1.4), n = e.angry ? 5 : 3; for (let i = 0; i < n; i++) g.fx.telegraph(e.x, e.z, 19, t, e.yaw + (i - (n - 1) / 2) * 0.42, 1.15); }
      else this.start(e, 'spiral', 'cast', 1.5);
    }
  }
  private cone(e: Enemy, r: number, t: number) { const x = e.x + Math.sin(e.yaw) * r * 0.42, z = e.z + Math.cos(e.yaw) * r * 0.42; e.tele = { x, z, yaw: e.yaw }; this.g.fx.telegraph(x, z, r * 0.66, t); }
  private lunge(e: Enemy, x: number, z: number, t: number) { const n = 14, sx = e.x, sz = e.z, L = Math.hypot(x - sx, z - sz), k = Math.max(0, (L - 3) / L); for (let i = 1; i <= n; i++) this.g.arms.after(t * 0.35 + (t * 0.62 * i) / n, () => { if (e.alive) { e.x = sx + (x - sx) * k * (i / n); e.z = sz + (z - sz) * k * (i / n); } }); }

  private land(e: Enemy) {
    const g = this.g, p = g.p, t = e.tele ?? { x: e.x, z: e.z, yaw: e.yaw };
    switch (e.bossMove) {
      case 'swing': {
        const r = e.def.id === 'king' ? 7 : e.def.id === 'warden' ? 6.2 : 5.4;
        g.fx.slash(e.x, 1.6, e.z, e.yaw, 1.5, r * 1.05, e.def.id === 'king' ? EMBER : [1.8, 1.3, 1], 0.35, 1, 0.3); g.sfx('swing_h', 1, 0.6, e.x); g.view.shake(0.3);
        const x = e.x + Math.sin(e.yaw) * r * 0.42, z = e.z + Math.cos(e.yaw) * r * 0.42;
        if (Math.hypot(p.x - x, p.z - z) < r * 0.66 + p.r) g.hurtPlayer(e.dmg, e.x, e.z, 1.2, e);
        break;
      }
      case 'slam': {
        this.crash(t.x, t.z, 4.4, e.dmg * 1.25, e);
        const n = e.angry ? 2 : 1;
        for (let i = 1; i <= n; i++) g.arms.after(0.45 * i, () => { g.fx.ring(t.x, t.z, 3, 4.5 + i * 3, [1.4, 0.8, 0.4], 0.5, 1.2); const d = Math.hypot(p.x - t.x, p.z - t.z); if (d > 3 && d < 5.5 + i * 2.4) g.hurtPlayer(e.dmg * 0.5, t.x, t.z, 0.8, e); });
        break;
      }
      case 'orbs': { const n = e.angry ? 22 : 15; for (let w = 0; w < (e.angry ? 3 : 2); w++) g.arms.after(w * 0.42, () => { if (!e.alive) return; g.sfx('foebolt', 0.9, 0.7, e.x); for (let i = 0; i < n; i++) g.arms.foe(e.x, 1.4, e.z, ((i + w * 0.5) / n) * TAU, 6.4, e.dmg * 0.6, BRINE, 1.35); }); break; }
      case 'spiral': { const n = e.angry ? 54 : 34, a0 = e.yaw; for (let i = 0; i < n; i++) g.arms.after(i * 0.045, () => { if (!e.alive) return; if (i % 6 === 0) g.sfx('foebolt', 0.6, 0.8, e.x); for (const k of e.angry ? [0, Math.PI] : [0]) g.arms.foe(e.x, 1.6, e.z, a0 + i * 0.39 + k, 7.6, e.dmg * 0.5, EMBER, 1.35); }); break; }
      case 'pools': g.sfx('gale', 0.6, 0.8, e.x); break;
      case 'brood': case 'summon': {
        const kinds = e.def.id === 'king' ? ['knight', 'skeleton', 'skeleton', 'skeleton'] : ['crawler', 'crawler', 'crawler', 'ghoul'], n = e.def.id === 'king' ? 12 : 16;
        g.sfx('roar', 0.9, 0.75, e.x); g.view.shake(0.5); g.fx.ring(e.x, e.z, 1, 9, e.def.id === 'king' ? EMBER : BRINE, 0.7, 1.3);
        for (let i = 0; i < n; i++) g.arms.after(i * 0.05, () => { const a = (i / n) * TAU, o = { x: e.x + Math.sin(a) * 6, z: e.z + Math.cos(a) * 6 }; g.map.resolve(o, 0.6); g.fx.dust(o.x, o.z, 1, 3); g.horde.spawn(kinds[i % kinds.length], o.x, o.z); });
        break;
      }
      case 'rift': {
        const n = e.angry ? 5 : 3;
        this.crash(e.x + Math.sin(e.yaw) * 3, e.z + Math.cos(e.yaw) * 3, 3, e.dmg, e);
        for (let k = 0; k < n; k++) {
          const a = e.yaw + (k - (n - 1) / 2) * 0.42, ex = e.x, ez = e.z;
          for (let d = 2; d < 19; d += 1.6) g.arms.after(d * 0.014, () => { const x = ex + Math.sin(a) * d, z = ez + Math.cos(a) * d; g.fx.decal(D.CRACK, x, z, 3.2, EMBER, 0.9, 1.6, true); g.fx.burst(x, 0.4, z, { n: 4, tile: [T.FLAME0, T.FLAME1], col: EMBER, up: [3, 8], size: [0.8, 1.6], life: [0.3, 0.6], grow: 0.4 }); g.fx.rocks(x, z, 1, 3); });
          const dx = p.x - ex, dz = p.z - ez, f = dx * Math.sin(a) + dz * Math.cos(a), s = Math.abs(dx * Math.cos(a) - dz * Math.sin(a));
          if (f > 0 && f < 19.4 && s < 1.15 + p.r) g.arms.after(f * 0.014, () => g.hurtPlayer(e.dmg, ex, ez, 1.1, e));
        }
      }
    }
  }
  private crash(x: number, z: number, r: number, dmg: number, src: Enemy) {
    const g = this.g, p = g.p;
    g.fx.dust(x, z, r, 16); g.fx.rocks(x, z, r, 20); g.fx.ring(x, z, 0.5, r * 1.25, [1.5, 0.9, 0.5], 0.5, 1.4); g.fx.decal(D.CRACK, x, z, r * 2.1, [0.01, 0.01, 0.01], 0.95, 14); g.view.flash(x, 2, z, 0xff9a50, 60, 0.3);
    g.view.shake(0.7); g.sfx('slam', 1.1, 0.65, x);
    if (Math.hypot(p.x - x, p.z - z) < r + p.r) g.hurtPlayer(dmg, x, z, 1.4, src);
  }
  private geyser(x: number, z: number, r: number, dmg: number, src: Enemy) {
    const g = this.g;
    g.fx.pillar(x, z, 6, r * 0.7, BRINE, 0.6, 1.2); g.fx.ring(x, z, 0.3, r * 1.15, BRINE, 0.4, 1); g.fx.burst(x, 0.3, z, { n: 14, tile: [T.SPLASH, T.BLOOD, T.SMOKE1], col: BRINE, a: 0.7, up: [4, 11], speed: [0.5, 3], size: [0.4, 1.1], life: [0.4, 0.8], grav: 16 }); g.sfx('splash', 0.6, 0.9 + R() * 0.2, x);
    if (Math.hypot(g.p.x - x, g.p.z - z) < r + g.p.r) g.hurtPlayer(dmg * 0.8, x, z, 0.7, src);
  }

  died(e: Enemy) {
    const g = this.g;
    g.slowmo(e.def.id === 'king' ? 3 : 1.4, 0.22); g.arms.foes.length = 0; g.view.gold = 1; g.sfx('boss_die', 1);
    for (let i = 0; i < 9; i++) g.arms.after(i * 0.16, () => { const x = e.x + (R() - 0.5) * 3, z = e.z + (R() - 0.5) * 3; g.fx.explosion(x, z, 2.2, i % 2 ? COL.gold : COL.fire); g.view.shake(0.25); g.sfx('boom_s', 0.7, 0.8 + R() * 0.3, x); });
    for (const q of [...g.horde.near(e.x, e.z, 16, [])]) if (!q.boss) g.arms.after(0.1 + Math.hypot(q.x - e.x, q.z - e.z) * 0.05, () => g.raw(q, q.max * 2, 'phys', q.x - e.x, q.z - e.z, 12));
    if (e.def.id !== 'king') { g.ui.banner(`${e.def.name} falls`, 'Claim what it carried'); return; }
    // The night is over: everything still standing collapses.
    g.p.safe = 99;
    for (const q of g.horde.list) if (q.alive) g.arms.after(0.3 + R() * 2.2, () => g.raw(q, q.max * 3, 'phys', q.x - e.x, q.z - e.z, 14));
    setTimeout(() => g.finish(true), 5600);
  }
}
void COL;
