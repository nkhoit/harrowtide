import { BOSS_AT, ENEMIES, TIMELINE, crowdTarget } from '../data/enemies';
import { COL } from '../engine/fx';
import type { Game } from './game';
import { pickWeighted } from './types';

const R = Math.random;
const SURGES = [
  { t: 1.9, kind: 'crawler', n: 26, text: 'Something scuttles up the beach' },
  { t: 3.2, kind: 'skeleton', n: 30, text: 'The graves give up their dead' },
  { t: 5.0, kind: 'hound', n: 22, text: 'The hounds have your scent' },
  { t: 6.1, kind: 'shambler', n: 70, text: 'A wall of drowned' },
  { t: 7.1, kind: 'ghoul', n: 44, text: 'Ghouls, by the dozen' },
  { t: 9.0, kind: 'wraith', n: 30, text: 'The fog has hands' },
  { t: 10.0, kind: 'crawler', n: 100, text: 'The beach is moving' },
  { t: 11.2, kind: 'knight', n: 22, text: 'The drowned garrison marches' },
];

/** Decides what rises, how much of it, and when the bosses come. */
export class Director {
  bossIndex = 0; surge = 0;
  private acc = 0; private eliteT = 75;

  constructor(private g: Game) {}

  /** A point just outside the view, on dry land, biased to where the player is heading. */
  ringSpot(a: number, b: number): { x: number; z: number } {
    const p = this.g.p, head = Math.atan2(p.vx, p.vz), moving = Math.hypot(p.vx, p.vz) > 2;
    for (let i = 0; i < 24; i++) {
      const an = moving && R() < 0.45 ? head + (R() - 0.5) * 2 : R() * Math.PI * 2, d = a + R() * (b - a);
      // The view is wider than it is tall and sees further up-screen.
      const x = p.x + Math.sin(an) * d * 1.06, z = p.z + Math.cos(an) * d * (Math.cos(an) > 0 ? 0.72 : 0.98);
      if (!this.g.map.blocked(x, z, 0.8)) return { x, z };
    }
    const l = Math.hypot(p.x, p.z) || 1;
    return { x: p.x - (p.x / l) * a, z: p.z - (p.z / l) * a };
  }
  mix() { const m = this.g.time / 60; let e = TIMELINE[0]; for (const t of TIMELINE) if (m >= t.t) e = t; return e.mix; }

  update(dt: number) {
    const g = this.g, min = g.time / 60, boss = g.horde.bosses.some((b) => b.alive);
    const want = crowdTarget(min) * (boss ? 0.55 : 1), rate = (3.5 + min * 2.2) * (g.horde.alive < want * 0.5 ? 3 : 1);
    this.acc = Math.min(12, this.acc + dt * rate);
    while (this.acc >= 1) {
      this.acc--;
      if (g.horde.alive >= want) continue;
      const mix = this.mix(), kind = pickWeighted(R, Object.keys(mix), (k) => mix[k]), s = this.ringSpot(17.5, 21), pack = kind === 'crawler' ? 4 : kind === 'hound' ? 2 : 1;
      for (let i = 0; i < pack; i++) g.horde.spawn(kind, s.x + (R() - 0.5) * 2 * pack * 0.5, s.z + (R() - 0.5) * 2 * pack * 0.5);
    }
    if (this.surge < SURGES.length && min >= SURGES[this.surge].t) {
      const s = SURGES[this.surge++], a0 = R() * 6.28;
      g.ui.toast(s.text, '', '#c9b48a'); g.sfx('surge', 0.8); g.audio.intensity(2, true);
      for (let i = 0; i < s.n; i++) g.arms.after(i * 0.035, () => { const a = a0 + (i / s.n) * Math.PI * 2.4 + (R() - 0.5) * 0.3, d = 18 + R() * 4, o = { x: g.p.x + Math.sin(a) * d, z: g.p.z + Math.cos(a) * d }; g.map.resolve(o, 0.6); g.horde.spawn(s.kind, o.x, o.z); });
    }
    if ((this.eliteT -= dt) <= 0) {
      this.eliteT = Math.max(17, 42 - min * 2.2);
      const pool = Object.keys(this.mix()).filter((k) => !['crawler', 'bloater'].includes(k)), s = this.ringSpot(17, 20);
      g.horde.spawn(pool[Math.floor(R() * pool.length)], s.x, s.z, { elite: true });
    }
    if (this.bossIndex < BOSS_AT.length && min >= BOSS_AT[this.bossIndex].t) this.boss(BOSS_AT[this.bossIndex++].id);
    const near = g.horde.near(g.p.x, g.p.z, 12).length;
    g.audio.intensity(boss ? 3 : near > 34 ? 2 : near > 9 ? 1 : 0, boss);
  }

  boss(id: string) {
    const g = this.g, s = this.ringSpot(11, 13), def = ENEMIES[id];
    const lines: Record<string, string> = { warden: 'He has room for one more', brine: 'She wept until the sea answered', king: 'The tide has a master' };
    g.ui.banner(def.name, lines[id]);
    g.sfx('boss', 1); g.view.shake(0.8); g.slowmo(1.1, 0.35);
    for (let i = 0; i < 5; i++) g.arms.after(i * 0.12, () => { g.fx.dust(s.x, s.z, 3.5, 12); g.fx.ring(s.x, s.z, 0.5, 6, COL.fire, 0.7, 1.3); g.fx.rocks(s.x, s.z, 3, 10); });
    g.horde.spawn(id, s.x, s.z);
  }
  trial(x: number, z: number) {
    const pool = Object.keys(this.mix()).filter((k) => k !== 'crawler');
    for (let i = 0; i < 3; i++) this.g.arms.after(0.4 + i * 0.25, () => { const a = (i / 3) * 6.28, o = { x: x + Math.sin(a) * 6, z: z + Math.cos(a) * 6 }; this.g.map.resolve(o, 0.8); this.g.fx.pillar(o.x, o.z, 8, 0.9, COL.violet, 0.8); this.g.horde.spawn(pool[Math.floor(R() * pool.length)], o.x, o.z, { elite: true }); });
  }
}
