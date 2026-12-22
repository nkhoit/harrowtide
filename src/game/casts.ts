import { SKILL, type Params } from '../data/skills';
import { COL, D, T, type FxShape, type RGB } from '../engine/fx';
import { skillParams } from './build';
import type { HitSpec } from './damage';
import type { Game } from './game';
import type { Cut } from './hero';
import type { Enemy } from './horde';
import { attackOf } from './loot';
import type { Ailment } from './types';

export interface Cast { g: Game; id: string; lv: number; p: Params; x: number; z: number; aim: number; tx: number; tz: number; echo: boolean }
const R = Math.random, TAU = Math.PI * 2;

/** Skill level including gear, and its parameters with global area, duration and projectile bonuses applied. */
export const castParams = (g: Game, id: string): { lv: number; p: Params } => skillParams(g.bar.levels[id] ?? 1, g.gear, g.s, id);

const spec = (c: Cast, mult: number, extra: Partial<HitSpec> = {}, ail?: Partial<Record<Ailment, number>>): HitSpec => ({ mult, elem: SKILL[c.id].elem, tags: SKILL[c.id].tags, ailment: ail, ...extra });
const at = (c: Cast, d: number, off = 0) => ({ x: c.x + Math.sin(c.aim + off) * d, z: c.z + Math.cos(c.aim + off) * d });
const fan = (n: number, spread: number, f: (a: number, i: number) => void) => { for (let i = 0; i < n; i++) f(n === 1 ? 0 : (i / (n - 1) - 0.5) * spread, i); };

// ---------------------------------------------------------------- shared effects
function groundFire(g: Game, x: number, z: number, r: number, d: number, s: HitSpec, tag?: string) {
  g.fx.decal(D.SCORCH, x, z, r * 2.3, [0.01, 0.008, 0.006], 0.85, d + 6);
  g.arms.zone({ x, z, r, t: d, every: 0.4, tag, shape: g.fx.zone(x, z, r, d, [1.5, 0.45, 0.08], 1.6), tick: (q) => g.blast(q.x, q.z, q.r, s, { quiet: true, knock: 0 }),
    look: (q, dt) => { if (R() < dt * 13 * r) { const a = R() * TAU, k = Math.sqrt(R()) * r * 0.9; g.fx.burst(q.x + Math.sin(a) * k, 0.25, q.z + Math.cos(a) * k, { n: 1, tile: [T.FLAME0, T.FLAME1, T.FLAME3], col: COL.fire, a: 0.8, up: [0.8, 2.2], size: [0.5, 1.1], grow: 0.4, life: [0.35, 0.7], spread: 0 }); } } });
}
export function stone(g: Game, x: number, z: number, dir: number, dist: number, s: HitSpec, r: number, bounces: number, fire: boolean) {
  const arc = 0.42 + dist * 0.045;
  g.arms.fire({ x, y: 1.2, z, dir, speed: dist / arc, r: 0.5, life: 9, arc, spec: s, look: 'rock', col: COL.fire, onEnd: (q) => {
    g.fx.explosion(q.x, q.z, r, COL.fire, false); g.blast(q.x, q.z, r, s, { knock: 5, weight: 0.3 }); g.sfx('boom_s', 0.4, 0.9 + R() * 0.3, q.x);
    if (fire) groundFire(g, q.x, q.z, r * 0.8, 2.5, { ...s, mult: s.mult * 0.2 });
    if (bounces > 0) stone(g, q.x, q.z, dir + (R() - 0.5) * 0.8, 2.6, s, r, bounces - 1, fire);
  } });
}
export function knives(g: Game, x: number, z: number, n: number, s: HitSpec, range: number, back: boolean) {
  const o = R() * TAU;
  for (let i = 0; i < n; i++) g.arms.fire({ x, y: 1, z, dir: o + (i / n) * TAU, speed: 19, r: 0.32, life: range / 19, spec: s, look: 'knife', col: COL.steel, pierce: 2 + g.s.pierce, back, opts: { knock: 1.5 } });
  g.sfx('knives', 0.55, 0.95 + R() * 0.1, x);
}
function palm(c: Cast, dir: number, mult: number) {
  const g = c.g, p = c.p, w = 1.5 + (c.id === 'palm' ? p.d : 0);
  g.fx.shape('arc', c.x, 0.7, c.z, 0.35, COL.lightning, [0.9, 1, 3.4, 0], dir, 1);
  g.arms.fire({ x: c.x + Math.sin(dir), y: 0.9, z: c.z + Math.cos(dir), dir, speed: 17, r: w, life: (c.id === 'palm' ? p.r : 8) / 17, spec: { mult, elem: 'lightning', tags: SKILL.palm.tags, ailment: { shock: c.id === 'palm' ? p.x : 40 } }, look: 'wave', col: [1.6, 1.7, 3.2], pierce: Infinity, opts: { knock: 15, weight: 0.35 } });
}
export function ruptureBurst(g: Game, e: Enemy) {
  const { p, lv } = castParams(g, 'rupture'), r = p.r * 1.05, dmg = e.max * (p.x / 100) * (1 + g.s.dmg / 200) + g.weapon.damage * 1.5;
  g.fx.explosion(e.x, e.z, r, COL.saffron, false); g.sfx('boom_s', 0.55, 1.15, e.x); g.view.shake(0.08);
  for (const o of g.horde.near(e.x, e.z, r, [])) if (o !== e) {
    if (g.has('heaven')) { o.rupture = 6; o.ruptureX = e.ruptureX; }
    if (lv >= 7) g.afflict(o, 'bleed', dmg * 0.6);
    g.raw(o, dmg * (o.boss ? 0.35 : 1), 'phys', o.x - e.x, o.z - e.z, 5);
  }
}
/** Lightning that hops between enemies. */
export function chain(g: Game, x: number, y: number, z: number, first: Enemy | null, n: number, range: number, s: HitSpec, again = false, each?: (e: Enemy) => void) {
  const seen = new Set<number>();
  let px = x, py = y, pz = z, e = first, last: Enemy | null = null;
  const hop = (k: number) => {
    if (!e || k <= 0) return;
    const t: Enemy = e;
    g.fx.bolt(px, py, pz, t.x, t.def.h, t.z, COL.lightning, 0.2, 0.24); g.fx.bolt(px, py, pz, t.x, t.def.h, t.z, [0.9, 1.2, 3], 0.1, 0.3);
    seen.add(t.id);
    const dx = t.x - px, dz = t.z - pz;
    px = t.x; py = t.def.h; pz = t.z;
    g.strike(t, s, { dx, dz, knock: 1.5 }); each?.(t);
    last = t;
    e = g.horde.nearest(px, pz, range, (q) => seen.has(q.id)) ?? (again ? g.horde.nearest(px, pz, range, (q) => q === last) : null);
    if (e) g.arms.after(0.045, () => hop(k - 1));
  };
  hop(n);
}
function volleyShot(c: Cast, dir: number, s: HitSpec, pierce: number, extra: object = {}) {
  c.g.arms.fire({ x: c.x + Math.sin(dir) * 0.6, y: 1.25, z: c.z + Math.cos(dir) * 0.6, dir, speed: 27, r: 0.3, life: 0.62, spec: s, look: 'arrow', col: COL.amber, pierce: pierce + c.g.s.pierce, opts: { knock: 3, weight: 0.15 }, ...extra });
}
function starfall(c: Cast, x: number, z: number, k: number, delay: number) {
  const g = c.g, p = c.p, r = p.r * k, T0 = 0.62;
  g.arms.after(delay, () => {
    g.fx.shape('tele', x, 0.05, z, T0, [1.6, 0.5, 0.1], [r, 0, 0, 0]);
    g.arms.fire({ x: x - 5, y: 15, z: z - 6, dir: Math.atan2(5, 6), speed: Math.hypot(5, 6) / T0, r: 0.9 * k, life: T0, spec: spec(c, 0), look: 'fire', col: COL.fire, pierce: Infinity, onTick: (s) => { s.y = 15 * (1 - s.t / T0) + 0.4; s.hits.set(-1, 0); }, opts: { ghost: true } });
    g.arms.after(T0, () => {
      g.fx.explosion(x, z, r, COL.fire); g.fx.rocks(x, z, r, 16 * k); g.fx.dust(x, z, r, 10 * k); g.fx.decal(D.CRACK, x, z, r * 2.2, COL.fire, 0.6, 3.5, true); g.fx.decal(D.CRACK, x, z, r * 2.2, [0.01, 0.01, 0.01], 0.9, 14);
      g.fx.pillar(x, z, 7 * k, r * 0.55, [2.4, 0.8, 0.15], 0.4, 1.3);
      g.view.shake(0.6 * k); g.view.impact(0.6 * k); g.stop(0.08 * k); g.sfx('meteor', 0.9 * k, 0.9 + R() * 0.15, x);
      g.blast(x, z, r, spec(c, p.m * k * k, {}, { ignite: 100 }), { knock: 12, lift: 5, weight: 0.8 });
      groundFire(g, x, z, r * 0.85, p.d, spec(c, p.m * 0.07 * (c.lv >= 7 ? 2 : 1) * k));
    });
  });
}

// ---------------------------------------------------------------- the skills
type Fn = (c: Cast) => void;
export const FIRE: Record<string, Fn> = {
  // Warrior
  reave(c) {
    const { g, p, lv } = c, full = lv >= 7, half = full ? Math.PI : 1.35;
    for (let i = 0; i < p.n; i++) g.arms.after(i * 0.17, () => {
      const d = i % 2 ? -1 : 1;
      if (i || !g.p.hero.slicing) g.fx.slash(g.p.x, 1.0, g.p.z, c.aim, half, p.r, [2.4, 0.35, 0.2], 0.3, d, full ? 0 : 0.5);
      g.sfx('swing_h', 0.8, 0.9 - i * 0.08);
      const n = g.sweep(c.aim, p.r, half, spec(c, p.m, {}, { bleed: p.x }), { knock: 8, weight: 0.7 });
      if (full && n) g.heal(g.p.max * 0.008 * Math.min(12, n));
      g.fx.burst(g.p.x + Math.sin(c.aim) * p.r * 0.6, 0.8, g.p.z + Math.cos(c.aim) * p.r * 0.6, { n: 8, tile: T.STREAK, col: [2.6, 0.5, 0.25], dir: c.aim + d * 1.2, cone: 1, speed: [6, 14], up: [0, 3], size: [0.14, 0.28], life: [0.15, 0.3], stretch: 0.12, spread: 1 });
    });
    if (g.has('tithe')) fan(3 + g.s.proj, 1.1, (a) => stone(g, c.x, c.z, c.aim + a, 4 + R() * 2.5, { mult: 1.1, elem: 'fire', tags: SKILL.cinderfall.tags, ailment: { ignite: 60 } }, 1.7 * (1 + g.s.aoe / 100), 0, false));
  },
  quake(c) {
    const { g, p, lv } = c, n = g.has('oath') ? 8 : p.n, step = 1.5, o = at(c, 1.5);
    g.fx.ring(o.x, o.z, 0.3, 3.2, [1.4, 0.7, 0.3], 0.4, 1); g.fx.dust(o.x, o.z, 2.2, 12); g.fx.rocks(o.x, o.z, 2, 12); g.fx.decal(D.CRACK, o.x, o.z, 4.6, [0.01, 0.01, 0.01], 0.9, 12);
    g.view.shake(0.5, Math.sin(c.aim) * 0.5, Math.cos(c.aim) * 0.5); g.view.impact(0.35); g.stop(0.07); g.sfx('slam', 1, 0.85);
    const hit = new Set<number>(), s = spec(c, p.m);
    for (let k = 0; k < n; k++) {
      const a = c.aim + (g.has('oath') ? (k / 8) * TAU : (k - (n - 1) / 2) * 0.48);
      for (let d = 1.2, i = 0; d < p.r; d += step, i++) g.arms.after(i * 0.035, () => {
        const x = c.x + Math.sin(a) * d + (R() - 0.5) * 0.5, z = c.z + Math.cos(a) * d + (R() - 0.5) * 0.5;
        g.fx.decal(D.CRACK, x, z, 2.5 + R(), [2.2, 0.6, 0.12], 0.6, 1.4, true); g.fx.decal(D.CRACK, x, z, 2.7, [0.01, 0.01, 0.01], 0.85, 9);
        g.fx.rocks(x, z, 1.1, 5); g.fx.dust(x, z, 1, 3);
        for (const e of g.horde.near(x, z, 1.25 * (1 + g.s.aoe / 100), [])) if (!hit.has(e.id)) { hit.add(e.id); g.strike(e, s, { dx: e.x - c.x, dz: e.z - c.z, knock: 6, lift: 3.5, stun: p.d, weight: 0.5 }); }
        if (p.x) g.arms.after(0.7, () => { g.fx.explosion(x, z, 1.6, COL.fire, false); g.blast(x, z, 1.7, { ...s, mult: p.m * 0.45, elem: 'fire' }, { knock: 4 }); });
      });
    }
  },
  ironstorm(c) {
    const { g, p, lv } = c, ramp = g.has('hurricane') ? Math.min(120, g.channelT * 12) : 0;
    g.fx.slash(g.p.x, 0.95, g.p.z, Math.atan2(g.hero.tip.x - g.p.x, g.hero.tip.z - g.p.z) + Math.PI, Math.PI, p.r, ramp > 60 ? [2.6, 0.7, 0.3] : [1.5, 1.35, 1.2], 0.24, 1, 0);
    g.sfx('swing_l', 0.5, 0.95 + R() * 0.2);
    g.sweep(c.aim, p.r, Math.PI, spec(c, p.m, { more: ramp }), { knock: p.x ? -4 : 2.5, weight: 0.3 });
    if (p.x) for (const e of g.horde.near(g.p.x, g.p.z, p.r * 2)) if (!e.boss) { const d = Math.hypot(e.x - g.p.x, e.z - g.p.z) || 1; if (d > 1.7) { e.vx -= ((e.x - g.p.x) / d) * 3.2; e.vz -= ((e.z - g.p.z) / d) * 3.2; } }
    if (R() < 0.5) g.fx.dust(g.p.x, g.p.z, p.r * 0.5, 2);
    if (lv >= 7 && g.beat % 2 === 0) for (let i = 0; i < 4 + g.s.proj; i++) { const a = g.time * 3 + (i / (4 + g.s.proj)) * TAU; g.arms.fire({ x: g.p.x, y: 1, z: g.p.z, dir: a, speed: 15, r: 0.7, life: 0.5, spec: spec(c, p.m * 0.8), look: 'wave', col: COL.steel, pierce: Infinity, opts: { knock: 2 } }); }
  },
  skyfall(c) {
    const { g, p, lv } = c, o = g.p;
    const boom = (r: number, m: number, first: boolean) => {
      g.fx.ring(o.x, o.z, 0.5, r * 1.15, [1.6, 1.0, 0.5], 0.45, 1.2); g.fx.dust(o.x, o.z, r, 14);
      if (first) { g.fx.rocks(o.x, o.z, r, 18); g.fx.decal(D.CRACK, o.x, o.z, r * 2.2, [0.01, 0.01, 0.01], 0.95, 14); g.view.shake(0.75); g.view.impact(0.7); g.stop(0.09); g.sfx('slam', 1.1, 0.7); g.view.flash(o.x, 2, o.z, 0xffb070, 50, 0.3); }
      g.blast(o.x, o.z, r, spec(c, m), { knock: 11, lift: 5.5, weight: 0.9 });
    };
    boom(p.r, p.m, true);
    if (p.d) groundFire(g, o.x, o.z, p.r * 0.8, p.d, spec(c, p.m * 0.09, { elem: 'fire' }, { ignite: 40 }));
    for (let i = 1; i <= p.x; i++) g.arms.after(i * 0.28, () => { boom(p.r * (1 + i * 0.35), p.m * 0.5, false); g.view.shake(0.3); g.sfx('slam', 0.6, 0.9); });
  },
  bellow(c) {
    const { g, p, lv } = c;
    for (let i = 0; i < 3; i++) g.arms.after(i * 0.09, () => g.fx.ring(g.p.x, g.p.z, 0.4, p.r * (0.7 + i * 0.2), [2.2, 0.5, 0.25], 0.45, 1.1));
    g.view.shake(0.4); g.view.impact(0.5); g.sfx('roar', 0.9, 1);
    g.blast(g.p.x, g.p.z, p.r, spec(c, p.m), { knock: 17, stun: 0.5, weight: 0.4 });
    g.arms.clearFoes(g.p.x, g.p.z, p.r);
    g.buff('bellow', p.d, { more: p.x, ...(lv >= 7 ? { crit: 100 } : {}) }, [1.1, 0.2, 0.1]);
    if (p.n > 1) g.heal(g.p.max * 0.15);
  },
  rush(c) { /* handled by the dash: see Player.begin */ void c; },
  cinderfall(c) {
    const { g, p, lv } = c;
    if (!g.p.hero.slicing) g.fx.slash(g.p.x, 1, g.p.z, c.aim, 1.2, 3.4, COL.fire, 0.28, -1, 0.5); g.sfx('swing_h', 0.7, 1.05); g.sfx('fire', 0.6);
    g.sweep(c.aim, 3.4, 1.2, spec(c, p.m), { knock: 5, weight: 0.5 });
    const n = p.n + g.s.proj;
    for (let i = 0; i < n; i++) stone(g, c.x, c.z, c.aim + (R() - 0.5) * 1.9, 3 + R() * 5, spec(c, p.m, {}, { ignite: p.x }), p.r, p.d, lv >= 7);
  },
  gyre(c) {
    const { g, p, lv } = c, gulls = g.has('gulls'), n = p.n + g.s.proj + (gulls ? 2 : 0), r = p.x * (gulls ? 1.4 : 1);
    g.sfx('throw_h', 0.7);
    fan(n, Math.min(2.4, n * 0.3), (a) => g.arms.fire({ x: c.x, y: 1, z: c.z, dir: c.aim + a, speed: 15, r, life: p.r / 15, spec: spec(c, p.m, {}, { bleed: lv >= 4 ? 40 : 0 }), look: 'axe', col: COL.steel, pierce: Infinity, back: true, linger: p.d ? 1.1 : 0, rehit: p.d ? 0.22 : undefined, opts: { knock: 3, weight: 0.4 }, onTick: (s, dt) => { if (R() < dt * 9) g.sfx('swing_l', 0.16, 1.3, s.x); } }));
  },
  standard(c) {
    const { g, p, lv } = c, o = at(c, 1.4), max = lv >= 7 ? 2 : 1;
    const old = g.arms.zones.filter((z) => z.tag === 'standard');
    for (let i = 0; i <= old.length - max; i++) old[i].t = 0;
    const m = g.assets.prop('pr_banner'); m.position.set(o.x, 0, o.z); m.rotation.y = c.aim; g.view.scene.add(m);
    g.fx.dust(o.x, o.z, 1.5, 8); g.fx.ring(o.x, o.z, 0.3, p.r, [2, 0.3, 0.15], 0.5, 0.7); g.fx.decal(D.RUNE, o.x, o.z, p.r * 1.7, [1.3, 0.16, 0.08], 0.4, p.d, true); g.view.shake(0.3); g.sfx('slam', 0.7, 1);
    g.blast(o.x, o.z, 2.5, spec(c, p.m + 1), { knock: 8 });
    g.arms.zone({ x: o.x, z: o.z, r: p.r, t: p.d, every: 0.5, tag: 'standard', slow: 0.3, shape: g.fx.zone(o.x, o.z, p.r, p.d, [1.2, 0.14, 0.07], 0.4), end: () => m.removeFromParent(),
      tick: (z) => {
        if (Math.hypot(g.p.x - z.x, g.p.z - z.z) < z.r) { g.heal(g.p.max * 0.012); g.buff('standard', 0.7, { more: p.x }); }
        if (p.n > 1) { const e = g.horde.random(z.x, z.z, z.r); if (e) { g.fx.bolt(z.x, 2.7, z.z, e.x, 0.8, e.z, [3, 0.4, 0.2], 0.14, 0.2); g.strike(e, spec(c, p.m), { dx: e.x - z.x, dz: e.z - z.z, knock: 4 }); } }
      } });
  },
  bloodprice(c) {
    const { g, p } = c, cost = Math.min(g.p.hp - 1, (g.p.max * p.x) / 100);
    g.p.hp -= cost;
    const more = p.n > 1 ? (1 - g.p.hp / g.p.max) * 100 : 0;
    const go = (k: number) => {
      g.fx.shape('burst', g.p.x, 0.8, g.p.z, 0.4, [2.2, 0.08, 0.05], [0.5, p.r, 0, 0]); g.fx.ring(g.p.x, g.p.z, 0.5, p.r * 1.1, [2.4, 0.12, 0.08], 0.45, 1.2);
      g.fx.burst(g.p.x, 1, g.p.z, { n: 46, tile: [T.BLOOD, T.SPLASH], col: COL.blood, speed: [5, 14], up: [1, 7], size: [0.2, 0.5], life: [0.4, 0.8], grav: 16, stretch: 0.07, add: false, splat: true });
      g.view.shake(0.5); g.view.impact(0.5); g.stop(0.06); g.sfx('blood', 1, 0.8);
      const k0 = g.kills; g.blast(g.p.x, g.p.z, p.r, spec(c, p.m * k, { more }, { bleed: 50 }), { knock: 10, weight: 0.7 });
      g.heal(Math.min(g.p.max * 0.3, (g.kills - k0) * g.p.max * 0.02));
    };
    go(1);
    if (p.d) g.arms.after(0.4, () => go(0.7));
  },

  // Wizard
  pyre(c) {
    const { g, p, lv } = c, n = p.n + g.s.proj;
    g.sfx('fire', 0.7, 1.05);
    const s = spec(c, p.m, {}, { ignite: p.x });
    const shot = (x: number, z: number, dir: number, k: number, split: boolean) => g.arms.fire({ x, y: 1.2, z, dir, speed: 17 * (split ? 1 : 0.75), r: 0.42 * k, life: split ? 0.95 : 0.32, spec: { ...s, mult: 0 }, look: 'fire', col: COL.fire, pierce: 0, opts: { ghost: true }, onEnd: (q) => {
      const r = p.r * k;
      g.fx.explosion(q.x, q.z, r, COL.fire); g.fx.decal(D.SCORCH, q.x, q.z, r * 2, [0.01, 0.008, 0.006], 0.8, 9); g.view.shake(0.14 * k); g.sfx('boom', 0.6 * k, 1 + R() * 0.15, q.x);
      g.blast(q.x, q.z, r, { ...s, mult: p.m * k * k }, { knock: 7, lift: 2, weight: 0.4 });
      if (p.d && split) groundFire(g, q.x, q.z, r * 0.8, p.d, spec(c, p.m * 0.12));
      if (split && g.has('drowned')) for (let i = 0; i < 3; i++) shot(q.x, q.z, q.dir + (i - 1) * 1.4 + (R() - 0.5) * 0.5, 0.7, false);
    } });
    fan(n, Math.min(1.5, n * 0.16), (a) => { const o = at(c, 0.9, a); shot(o.x, o.z, c.aim + a, 1, true); });
  },
  winter(c) {
    const { g, p, lv } = c;
    const go = (r: number, m: number) => { g.fx.frostburst(g.p.x, g.p.z, r); g.view.shake(0.3); g.sfx('ice', 0.9, 0.95); g.blast(g.p.x, g.p.z, r, spec(c, m), { knock: 5, freeze: p.d, weight: 0.4 }); g.arms.clearFoes(g.p.x, g.p.z, r); };
    go(p.r, p.m);
    if (p.n > 1) g.arms.after(0.5, () => go(p.r * 1.35, p.m * 0.7));
    if (p.x) for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU, x = g.p.x + Math.sin(a) * p.r * 0.75, z = g.p.z + Math.cos(a) * p.r * 0.75; crystal(c, x, z, 1.1 + R() * 0.4, 2.2, p.m * 0.7, 40); }
  },
  forked(c) {
    const { g, p, lv } = c, liar = g.has('liar'), n = Math.round(p.n) + (liar ? 5 : 0), arcs = 1 + p.d + g.s.proj, o = at(c, 0.8), used = new Set<number>();
    g.sfx('zap', 0.75, 1); g.view.flash(o.x, 1.6, o.z, 0x9a8cff, 40, 0.15);
    for (let i = 0; i < arcs; i++) {
      const tgt = g.horde.nearest(c.tx, c.tz, 4, (e) => used.has(e.id) || Math.hypot(e.x - c.x, e.z - c.z) > 14) ?? g.horde.nearest(at(c, 5).x, at(c, 5).z, 6, (e) => used.has(e.id)) ?? g.horde.nearest(c.x, c.z, 7, (e) => used.has(e.id));
      if (!tgt) { const q = at(c, 6, (R() - 0.5) * 0.7); g.fx.bolt(o.x, 1.5, o.z, q.x, 0.1, q.z, COL.lightning, 0.14); continue; }
      used.add(tgt.id);
      chain(g, o.x, 1.5, o.z, tgt, n, p.r, spec(c, p.m, {}, { shock: p.x }), liar, lv >= 7 ? (e) => { g.fx.burst(e.x, 1, e.z, { n: 7, tile: T.STREAK, col: COL.lightning, speed: [5, 11], up: [0, 5], size: [0.12, 0.24], life: [0.15, 0.3], stretch: 0.12 }); g.blast(e.x, e.z, 1.6, spec(c, p.m * 0.3), { quiet: true }); } : undefined);
    }
  },
  star(c) {
    const { g, p } = c;
    for (let i = 0; i < p.n; i++) starfall(c, c.tx + (i ? (R() - 0.5) * 6 : 0), c.tz + (i ? (R() - 0.5) * 6 : 0), 1, i * 0.22);
    if (g.has('sermon')) for (let i = 0; i < 4; i++) { const a = R() * TAU, d = p.r * (0.9 + R() * 0.8); starfall(c, c.tx + Math.sin(a) * d, c.tz + Math.cos(a) * d, 0.6, 0.15 + i * 0.13); }
  },
  hail(c) {
    const { g, p } = c, r = p.r;
    g.sfx('ice', 0.6, 0.8);
    g.arms.zone({ x: c.tx, z: c.tz, r, t: p.d, every: 0.33, slow: 0.35, shape: g.fx.zone(c.tx, c.tz, r, p.d, [0.2, 0.6, 1.1], 1.2),
      tick: (z) => { g.blast(z.x, z.z, r, spec(c, p.m, {}, { chill: 60 }), { quiet: true, knock: 0.6, freeze: R() * 100 < p.x * 0.3 ? 0.8 : 0 }); g.sfx('tick_ice', 0.25, 0.8 + R() * 0.5, z.x); },
      look: (z, dt) => {
        if (p.n > 1) { const e = g.horde.nearest(z.x, z.z, r + 6); if (e) { const d = Math.hypot(e.x - z.x, e.z - z.z); if (d > 0.5) { z.x += ((e.x - z.x) / d) * 2.6 * dt; z.z += ((e.z - z.z) / d) * 2.6 * dt; z.shape!.mesh.position.set(z.x, 0.045, z.z); } } }
        for (let i = 0; i < 3; i++) if (R() < dt * 26) { const a = R() * TAU, k = Math.sqrt(R()) * r, x = z.x + Math.sin(a) * k, zz = z.z + Math.cos(a) * k; g.fx.burst(x - 1, 7, zz - 0.8, { n: 1, tile: T.STREAK, col: [0.8, 1.6, 2.6], dir: Math.atan2(1, 0.8), cone: 0.02, speed: [5, 5], up: [-29, -26], size: [0.3, 0.5], life: [0.24, 0.26], drag: 0, stretch: 0.1, spread: 0 }); if (R() < 0.5) g.arms.after(0.24, () => g.fx.burst(x, 0.15, zz, { n: 3, tile: [T.SHARD, T.CHIP], col: [0.7, 1.4, 2], speed: [1, 4], up: [1, 4], size: [0.1, 0.26], life: [0.2, 0.4], grav: 14 })); }
      } });
  },
  rift(c) {
    const { g, p, lv } = c, from = { x: g.p.x, z: g.p.z };
    const d = Math.min(p.d, Math.hypot(c.tx - c.x, c.tz - c.z)), o = { x: c.x + Math.sin(c.aim) * d, z: c.z + Math.cos(c.aim) * d };
    g.map.resolve(o, g.p.r); g.p.x = o.x; g.p.z = o.z; g.p.safe = Math.max(g.p.safe, 0.35);
    g.fx.bolt(from.x, 1, from.z, o.x, 1, o.z, COL.violet, 0.3, 0.3);
    for (const q of [from, o]) { g.fx.explosion(q.x, q.z, p.r, COL.violet, false); g.fx.decal(D.RUNE, q.x, q.z, p.r * 1.8, COL.violet, 0.3, 0.9, true); g.blast(q.x, q.z, p.r, spec(c, p.m, {}, { shock: p.x }), { knock: 8, weight: 0.4 }); }
    g.view.shake(0.25); g.view.impact(0.5); g.sfx('blink', 0.8);
    if (lv >= 7) g.refund(1.5, 'rift');
  },
  rime(c) {
    const { g, p, lv } = c, n = p.n + g.s.proj;
    g.sfx('ice', 0.7, 0.75);
    fan(n, Math.min(1.4, n * 0.45), (a) => { let acc = 0, ang = R() * TAU; const o = at(c, 1, a);
      g.arms.fire({ x: o.x, y: 1.2, z: o.z, dir: c.aim + a, speed: 5.5, r: 0.8, life: p.d, spec: spec(c, p.m * 0.7, {}, { chill: 60 }), look: 'orb', col: COL.cold, pierce: Infinity, rehit: 0.4, opts: { knock: 1 },
        onTick: (s, dt) => { acc += dt; while (acc > 0.055) { acc -= 0.055; ang += 2.4; g.arms.fire({ x: s.x, y: 1, z: s.z, dir: ang, speed: 15, r: 0.28, life: 0.45, spec: spec(c, p.m, {}, { chill: p.x }), look: 'ice', col: COL.cold, pierce: g.s.pierce, opts: { knock: 1 } }); } },
        onEnd: (s) => { if (lv >= 4) { g.fx.frostburst(s.x, s.z, 3); g.blast(s.x, s.z, 3 * (1 + g.s.aoe / 100), spec(c, p.m * 4), { knock: 7, freeze: 1, weight: 0.4 }); g.sfx('ice', 0.7, 1.1, s.x); } } }); });
  },
  cinderwall(c) {
    const { g, p, lv } = c, s = spec(c, p.m, {}, { ignite: 60 }), seg = 1.15, ring = lv >= 7, pts: [number, number][] = [];
    if (ring) for (let i = 0; i < 16; i++) pts.push([g.p.x + Math.sin((i / 16) * TAU) * p.r * 0.95, g.p.z + Math.cos((i / 16) * TAU) * p.r * 0.95]);
    for (let d = -p.r; d <= p.r; d += seg) pts.push([c.tx + Math.cos(c.aim) * d, c.tz - Math.sin(c.aim) * d]);
    g.sfx('fire', 0.9, 0.8); g.wallBonus = p.x;
    pts.forEach(([x, z], i) => g.arms.after(i * 0.012, () => {
      g.fx.burst(x, 0.4, z, { n: 5, tile: [T.FLAME0, T.FLAME1], col: COL.fire, up: [2, 6], size: [0.8, 1.5], life: [0.3, 0.6], grow: 0.5 });
      g.fx.decal(D.SCORCH, x, z, 2.4, [0.01, 0.008, 0.006], 0.8, p.d + 5);
      g.arms.zone({ x, z, r: 0.95, t: p.d, every: 0.4, tag: 'wall', tick: (q) => g.blast(q.x, q.z, q.r, s, { quiet: true, knock: 0 }),
        look: (q, dt) => { g.fx.sprite(q.x, 0.8, q.z, 2.4, T.SOFT, [1.1, 0.33, 0.06], 0.42); if (R() < dt * 17) g.fx.burst(q.x, 0.3, q.z, { n: 1, tile: [T.FLAME0, T.FLAME1, T.FLAME3], col: COL.fire, up: [1.6, 4], size: [0.9, 1.7], life: [0.35, 0.65], grow: 0.35, spread: 0.7 }); } });
    }));
  },
  ward(c) {
    const { g, p, lv } = c;
    g.arms.orbits = g.arms.orbits.filter((o) => o.look !== 'ball');
    g.sfx('zap', 0.6, 0.8); g.fx.ring(g.p.x, g.p.z, 0.3, p.r, COL.lightning, 0.4, 0.8);
    g.arms.orbit({ n: p.n + g.s.proj, r: p.r, speed: 3.4, t: p.d, spec: spec(c, p.m, {}, { shock: 25 }), look: 'ball', every: 0.45, hand: 1, opts: { knock: 3 },
      arc: lv >= 4 ? () => { for (let i = 0; i < 2; i++) { const e = g.horde.random(g.p.x, g.p.z, 9); if (e) { g.fx.bolt(g.p.x, 1.6, g.p.z, e.x, 1, e.z); g.strike(e, spec(c, p.m, {}, { shock: 40 }), { dx: e.x - g.p.x, dz: e.z - g.p.z }); } } } : undefined });
  },
  unmaking(c) {
    const { g, p, lv } = c, ramp = Math.min(150, g.channelT * 45), w = (0.55 + p.d) * (1 + g.s.aoe / 200) * (1 + ramp / 300);
    const beams = p.n + g.s.proj;
    g.beams(beams, p.r, w, ramp > 100 ? [3.2, 0.9, 2.6] : [2.2, 0.8, 3.2]);
    fan(beams, Math.min(1.3, beams * 0.28), (a) => {
      for (const e of g.line(c.aim + a, 13, w)) { g.strike(e, spec(c, p.m, { more: ramp }, { shock: lv >= 4 ? 45 : 0, chill: lv >= 4 ? 25 : 0 }), { dx: Math.sin(c.aim), dz: Math.cos(c.aim), knock: 0.8, quiet: g.beat % 3 !== 0 }); if (R() < 0.4) g.fx.sparks(e.x, 1, e.z, c.aim + a, 2, COL.violet); }
    });
    g.view.shake(0.035 + ramp * 0.0003);
  },

  // Monk
  fists(c) {
    const { g, p } = c, n = Math.round(p.n), dt = 0.34 / n / (1 + g.s.aspd / 100);
    for (let i = 0; i < n; i++) g.arms.after(i * dt, () => {
      if (g.p.hp <= 0) return;
      const last = i === n - 1, a = g.p.aim, off = (R() - 0.5) * 1.1, d = 1.2 + R() * (p.r - 1.4), x = g.p.x + Math.sin(a + off) * d, z = g.p.z + Math.cos(a + off) * d;
      g.fx.burst(x, 0.7 + R() * 0.9, z, { n: 1, tile: T.SPLASH, col: COL.saffron, size: [1.2, 1.7], grow: 1.5, life: [0.1, 0.16], spread: 0 });
      g.fx.burst(g.p.x, 1.1, g.p.z, { n: 3, tile: T.STREAK, col: COL.saffron, dir: a + off, cone: 0.15, speed: [14, 24], size: [0.2, 0.34], life: [0.1, 0.16], stretch: 0.1 });
      if (i % 2 === 0) g.hero.strike(['hook_a', 'hook_b', 'hook_c', 'hook_d'][(i / 2) % 4], dt * 2);
      g.sfx('punch', 0.45, 0.9 + R() * 0.35);
      g.sweep(a, p.r, 0.95, spec(c, p.m), { knock: last ? 9 : 1.2, weight: last ? 0.5 : 0.16 });
      if (last && p.x) { const q = { x: g.p.x + Math.sin(a) * 2, z: g.p.z + Math.cos(a) * 2 }; g.fx.explosion(q.x, q.z, 2.4, COL.saffron, false); g.blast(q.x, q.z, 2.6, spec(c, p.m * 3), { knock: 10, weight: 0.6 }); g.sfx('boom_s', 0.6); }
      if (g.has('thousandth') && R() < 0.2) palm({ ...c, id: 'fists', x: g.p.x, z: g.p.z }, a, 1.6);
    });
  },
  tempest(c) {
    const { g, p, lv } = c, o = g.p;
    g.fx.ring(o.x, o.z, 0.4, p.r * 1.15, COL.lightning, 0.4, 1); g.fx.hit(o.x, 1, o.z, 2.6, COL.saffron); g.fx.dust(o.x, o.z, p.r * 0.7, 6);
    for (let i = 0; i < 4; i++) { const a = R() * TAU; g.fx.bolt(o.x, 2.4, o.z, o.x + Math.sin(a) * p.r, 0.1, o.z + Math.cos(a) * p.r, COL.lightning, 0.13, 0.25); }
    g.view.shake(0.4, Math.sin(c.aim) * 0.6, Math.cos(c.aim) * 0.6); g.view.impact(0.35); g.stop(0.055); g.sfx('thunder', 0.7, 1.1); g.sfx('punch', 0.8, 0.7);
    const k = g.kills; g.blast(o.x, o.z, p.r, spec(c, p.m, {}, { shock: p.x }), { knock: 12, lift: 3, weight: 0.7 });
    if (lv >= 7 && g.kills > k) g.refund(99, undefined, 'tempest');
  },
  bell(c) {
    const { g, p, lv } = c, d = Math.min(7, Math.hypot(c.tx - c.x, c.tz - c.z)), x = c.x + Math.sin(c.aim) * d, z = c.z + Math.cos(c.aim) * d;
    const m = g.assets.prop('pr_bell'); m.scale.setScalar(0.85); m.position.set(x, 6, z); m.rotation.y = c.aim + Math.PI / 2; g.view.scene.add(m);
    const toll = (k: number, knock = 5) => {
      g.fx.ring(x, z, 0.6, p.r * 1.05, COL.saffron, 0.55, 1.3); g.fx.ring(x, z, 0.3, p.r * 0.7, [2, 1.1, 0.3], 0.4, 0.6); g.sfx('bell', 0.55, 0.9 + R() * 0.08, x); g.view.shake(0.12);
      g.blast(x, z, p.r, spec(c, p.m * k), { knock, stun: p.x ? 0.45 : 0, weight: 0.3 });
    };
    for (const b of g.bells) b.zone.t = 0;
    const zone = g.arms.zone({ x, z, r: p.r, t: p.d, every: lv >= 7 ? 0.5 : 1, tag: 'bell', shape: g.fx.zone(x, z, p.r, p.d, [1.1, 0.6, 0.14], 0.25), tick: () => toll(1), end: () => { m.removeFromParent(); g.bells = g.bells.filter((b) => b.zone !== zone); g.fx.dust(x, z, 1.4, 8); } });
    g.bells.push({ zone, toll });
    const t0 = g.time; zone.look = () => { const q = Math.min(1, (g.time - t0) / 0.16); m.position.y = 6 * (1 - q * q); if (q >= 1 && m.userData.down !== true) { m.userData.down = true; g.fx.dust(x, z, 2, 12); g.fx.rocks(x, z, 1.5, 8); g.fx.decal(D.CRACK, x, z, 4, [0.01, 0.01, 0.01], 0.9, 10); g.view.shake(0.45); g.stop(0.05); g.sfx('slam', 0.8, 0.9, x); toll(1.6); } };
  },
  palm(c) { const { g, p } = c; g.sfx('thunder', 0.6, 1.25); g.view.shake(0.22, Math.sin(c.aim) * 0.5, Math.cos(c.aim) * 0.5); const n = p.n + g.s.proj; for (let i = 0; i < n; i++) palm(c, c.aim + (p.n >= 4 ? (i / n) * TAU : (i - (n - 1) / 2) * 0.35), p.m); },
  gale(c) {
    const { g, p, lv } = c;
    const pull = (x: number, z: number, f: number) => { for (const e of g.horde.near(x, z, p.r)) { const dx = x - e.x, dz = z - e.z, d = Math.hypot(dx, dz) || 1; if (!e.boss) { e.vx += (dx / d) * f * Math.min(1, d / 3); e.vz += (dz / d) * f * Math.min(1, d / 3); } } };
    g.fx.burst(g.p.x, 0.6, g.p.z, { n: 34, tile: [T.SMOKE2, T.STREAK, T.SMOKE1], col: [0.35, 1.2, 1.2], a: 0.6, spread: p.r, inward: true, size: [0.5, 1.3], life: [0.25, 0.4], grow: 0.4 });
    pull(g.p.x, g.p.z, 26); g.sfx('gale', 0.8);
    g.arms.after(0.3, () => { g.fx.slash(g.p.x, 1, g.p.z, c.aim, Math.PI, 4.2, [0.7, 2, 2.2], 0.3, 1, 0); g.fx.ring(g.p.x, g.p.z, 0.3, 4.4, [0.6, 1.9, 2.2], 0.4); g.view.shake(0.3); g.stop(0.05); g.sfx('swing_h', 0.8, 1); g.sweep(c.aim, 4.2 * (1 + g.s.aoe / 100), Math.PI, spec(c, p.m, {}, { chill: p.x }), { knock: 7, freeze: p.d, weight: 0.6 }); });
    if (lv >= 7) { const x = g.p.x, z = g.p.z; g.arms.zone({ x, z, r: p.r, t: 4, every: 0.4, slow: 0.2, shape: g.fx.zone(x, z, p.r * 0.7, 4, [0.3, 1, 1.1], 1.7), tick: () => { pull(x, z, 9); g.blast(x, z, p.r * 0.6, spec(c, p.m * 0.2, {}, { chill: 30 }), { quiet: true, knock: 0 }); } }); }
  },
  shades(c) {
    const { g, p, lv } = c;
    g.sfx('spirit', 0.7);
    for (let i = 0; i < p.n; i++) { const a = c.aim + (i - (p.n - 1) / 2) * 0.9, x = g.p.x + Math.sin(a) * 1.6, z = g.p.z + Math.cos(a) * 1.6; g.fx.pillar(x, z, 3, 0.6, COL.soul, 0.5);
      g.arms.ally({ kind: 'shade', x, z, t: p.d, spec: spec(c, p.m), rate: 1 + g.s.aspd / 100, onHit: lv >= 7 ? (e) => { g.fx.ring(e.x, e.z, 0.2, 2.4, COL.soul, 0.3); g.blast(e.x, e.z, 2.2, spec(c, p.m * 0.6), { quiet: true, knock: 3 }); } : undefined }); }
  },
  serenity(c) {
    const { g, p, lv } = c;
    g.p.safe = Math.max(g.p.safe, p.d); g.heal((g.p.max * p.x) / 100); g.p.absorbed = 0; g.sfx('serene', 0.8);
    const s = g.fx.shape('burst', g.p.x, 0.9, g.p.z, p.d, [1.4, 0.85, 0.25], [1.5, 1.7, 0, 0]); s.follow = () => g.p; g.fx.decal(D.RUNE, g.p.x, g.p.z, 4.5, COL.saffron, 0.25, p.d, true);
    g.arms.after(p.d, () => { const m = p.m + Math.min(8, (g.p.absorbed / g.weapon.damage) * 0.5); g.fx.explosion(g.p.x, g.p.z, p.r, COL.saffron, false); g.view.shake(0.45); g.view.impact(0.5); g.sfx('bell', 0.8, 0.7); g.blast(g.p.x, g.p.z, p.r, spec(c, m), { knock: 14, lift: 3, weight: 0.6 }); if (lv >= 7) g.buff('serenity', 5, { aspd: 50 }, [0.9, 0.5, 0.1]); });
  },
  rupture(c) {
    const { g, p } = c;
    g.fx.hit(g.p.x + Math.sin(c.aim) * 1.5, 1.1, g.p.z + Math.cos(c.aim) * 1.5, 1.8, COL.saffron); g.sfx('punch', 0.7, 0.75);
    g.sweep(c.aim, p.r, p.n > 1 ? 1.4 : 0.75, spec(c, p.m), { knock: 3, weight: 0.4, pre: (e) => { e.rupture = 6; e.ruptureX = p.x; } });
  },
  glacial(c) { void c; /* crystals are dropped along the dash: see Player.begin */ },
  beads(c) {
    const { g, p, lv } = c;
    g.arms.orbits = g.arms.orbits.filter((o) => o.look !== 'bead'); g.sfx('spirit', 0.5, 1.2);
    const o = { spec: spec(c, p.m), look: 'bead' as const, every: 0.42, t: p.d, opts: { knock: p.x ? 8 : 3, weight: 0.2 } };
    g.arms.orbit({ ...o, n: p.n + g.s.proj, r: p.r, speed: p.x ? 5.4 : 3.8, hand: 1 });
    if (lv >= 7) g.arms.orbit({ ...o, n: p.n + g.s.proj, r: p.r + 1.8, speed: 3.6, hand: -1 });
  },

  // Hunter
  volley(c) {
    const { g, p, lv } = c, mother = g.has('mother');
    const go = () => { const n = (p.n + g.s.proj) * (mother ? 2 : 1), cc = { ...c, x: g.p.x, z: g.p.z }; g.sfx('bow', 0.8, 0.95 + R() * 0.1); if (mother) for (let i = 0; i < n; i++) volleyShot(cc, c.aim + (i / n) * TAU, spec(c, p.m), p.x); else fan(n, Math.min(1.7, p.r + n * 0.06), (a) => volleyShot(cc, c.aim + a, spec(c, p.m), p.x)); };
    go();
    if (p.d) g.arms.after(0.16, go);
  },
  rain(c) {
    const { g, p, lv } = c, follow = g.has('harvest'), x = follow ? g.p.x : c.tx, z = follow ? g.p.z : c.tz, r = p.r, d = p.d * (follow ? 2 : 1), n = p.n > 1 ? 2 : 1;
    g.sfx('bow', 0.8, 0.8);
    const shape = g.fx.zone(x, z, r, d, [0.55, 0.42, 0.18], 0.7);
    if (follow) shape.follow = () => g.p;
    g.arms.after(0.3, () => g.arms.zone({ x, z, r, t: d, every: 0.3 / n, follow, shape, tick: (q) => { g.blast(q.x, q.z, r, spec(c, p.m, {}, { bleed: p.x }), { quiet: true, knock: 0.8, chance: 0.75 }); g.sfx('thud', 0.2, 0.8 + R() * 0.6, q.x); },
      look: (q, dt) => { for (let i = 0; i < 4 * n; i++) if (R() < dt * 24) { const a = R() * TAU, k = Math.sqrt(R()) * r; g.fx.burst(q.x + Math.sin(a) * k - 1, 7.5, q.z + Math.cos(a) * k - 0.6, { n: 1, tile: T.STREAK, col: [0.9, 0.7, 0.45], dir: 1.03, cone: 0.02, speed: [5, 5], up: [-32, -29], size: [0.34, 0.5], life: [0.23, 0.25], drag: 0, stretch: 0.13, spread: 0 }); } } }));
  },
  powder(c) {
    const { g, p } = c, n = 1 + p.x + g.s.proj, s = spec(c, p.m, {}, { ignite: p.x || 1 ? 60 : 0 });
    g.sfx('bow', 0.8, 0.75);
    fan(n, Math.min(1.1, n * 0.22), (a) => { const o = at(c, 0.8, a); g.arms.fire({ x: o.x, y: 1.25, z: o.z, dir: c.aim + a, speed: 22, r: 0.35, life: Math.min(0.75, Math.max(0.2, Math.hypot(c.tx - c.x, c.tz - c.z) / 22)), spec: { ...s, mult: 0 }, look: 'keg', col: COL.fire, pierce: 0, opts: { ghost: true }, onEnd: (q) => {
      g.fx.explosion(q.x, q.z, p.r, COL.fire); g.fx.rocks(q.x, q.z, p.r, 8); g.view.shake(0.3); g.stop(0.03); g.sfx('boom', 0.8, 0.9, q.x); g.blast(q.x, q.z, p.r, s, { knock: 10, lift: 3, weight: 0.6 });
      for (let i = 0; i < p.n; i++) stone(g, q.x, q.z, (i / p.n) * TAU + R(), 2.6 + R() * 1.8, { ...s, mult: p.m * 0.4 }, p.r * 0.62, 0, false);
    } }); });
  },
  maw(c) {
    const { g, p, lv } = c, n = p.n + g.s.proj;
    g.sfx('throw_h', 0.5, 1.2);
    for (let i = 0; i < n; i++) { const a = R() * TAU, k = i ? 1.2 + R() * n * 0.5 : 0, x = c.tx + Math.sin(a) * k, z = c.tz + Math.cos(a) * k; g.arms.after(i * 0.05, () => trap(c, x, z, p.d % 1 > 0.7 && lv >= 7 ? 2 : 1)); }
  },
  vault(c) { void c; /* arrows are loosed at take-off: see Player.begin */ },
  hoarfrost(c) {
    const { g, p, lv } = c, n = p.n + g.s.proj;
    g.sfx('bow', 0.8, 0.85); g.sfx('ice', 0.4, 1.3);
    fan(n, Math.min(1.2, n * 0.2), (a) => { let acc = 0; volleyShot(c, c.aim + a, spec(c, p.m, {}, { chill: 80 }), Infinity, { speed: 24, r: 0.7, life: 0.7, look: 'ice', col: COL.cold, opts: { knock: 4, freeze: lv >= 4 && R() * 100 < p.x ? 1.1 : 0, weight: 0.3 },
      onTick: (s: { x: number; z: number }, dt: number) => { acc += dt; if (acc > 0.075) { acc = 0; const { x, z } = s; g.fx.decal(D.FROST, x, z, 3 * p.r, COL.cold, 0.16, p.d, true); g.arms.zone({ x, z, r: 1.3 * p.r, t: p.d, every: 0.5, slow: 0.45, tick: (q) => g.blast(q.x, q.z, q.r, spec(c, p.m * (lv >= 3 ? 0.14 : 0.08), {}, { chill: 40 }), { quiet: true, knock: 0 }) }); } } }); });
  },
  pack(c) {
    const { g, p, lv } = c, want = p.n + (g.has('packrib') ? 2 : 0), wolves = g.arms.allies.filter((a) => a.kind === 'wolf');
    g.sfx('howl', 0.7);
    for (let i = wolves.length; i < want; i++) { const a = R() * TAU, w = g.arms.ally({ kind: 'wolf', x: g.p.x + Math.sin(a) * 2, z: g.p.z + Math.cos(a) * 2, t: 1, spec: spec(c, p.m) }); g.fx.dust(w.x, w.z, 1, 5); wolves.push(w); }
    for (const w of wolves) { w.spec = spec(c, p.m, {}, { bleed: p.x }); w.rate = (g.has('packrib') ? 2 : 1) * (1 + g.s.aspd / 200); if (p.d) { w.frenzy = p.d; w.rate *= 1.6; const r = w.rate; g.arms.after(p.d, () => { if (w.rate === r) w.rate /= 1.6; }); } w.cd = 0; }
  },
  mark(c) {
    const { g, p, lv } = c;
    g.fx.decal(D.RUNE, c.tx, c.tz, p.r * 2, COL.amber, 0.4, 1.2, true); g.fx.ring(c.tx, c.tz, p.r, p.r * 0.2, COL.amber, 0.4); g.sfx('mark', 0.7);
    for (const e of g.horde.near(c.tx, c.tz, p.r)) { e.markT = p.d; e.mark = p.x / 100; }
    g.markJump = p.n > 1; g.markCrit = lv >= 7;
  },
  siege(c) {
    const { g, p, lv } = c, bastard = g.has('bastard'), max = p.n + (bastard ? 1 : 0), old = g.arms.allies.filter((a) => a.kind === 'ballista');
    for (let i = 0; i <= old.length - max; i++) g.arms.dismiss(old[i]);
    const d = Math.min(5, Math.hypot(c.tx - c.x, c.tz - c.z)), o = at(c, d); g.map.resolve(o, 0.7);
    g.fx.dust(o.x, o.z, 1.3, 8); g.sfx('slam', 0.5, 1.2);
    g.arms.ally({ kind: 'ballista', x: o.x, z: o.z, t: p.d, spec: spec(c, p.m), rate: 1 + p.x + g.s.aspd / 100, fire: (a, e) => {
      const dir = Math.atan2(e.x - a.x, e.z - a.z), n = (lv >= 7 ? 3 : 1) + g.s.proj; g.sfx('bow', 0.4, 0.65, a.x);
      fan(n, n * 0.14, (k) => g.arms.fire({ x: a.x + Math.sin(dir), y: 1.2, z: a.z + Math.cos(dir), dir: dir + k, speed: 28, r: 0.4, life: 0.55, spec: a.spec, look: 'arrow', col: COL.amber, pierce: 3 + g.s.pierce, opts: { knock: 5, weight: 0.2 }, onHit: bastard ? (q) => { g.fx.explosion(q.x, q.z, 1.5, COL.fire, false); g.blast(q.x, q.z, 1.6, { ...a.spec, mult: p.m * 0.5, elem: 'fire' }, { quiet: true, knock: 3 }); } : undefined }));
    } });
  },
  fletch(c) {
    const { g, p } = c, n = 1 + p.d + g.s.proj;
    g.sfx('bow', 0.7, 1.1); g.sfx('zap', 0.4, 1.3);
    fan(n, n * 0.2, (a) => volleyShot(c, c.aim + a, spec(c, p.m, {}, { shock: p.x }), 0, { look: 'spark', col: [1.1, 2.6, 1.4], bounce: Math.round(p.n), pierce: undefined, r: 0.45, life: 0.7, onHit: (e: Enemy) => g.fx.hit(e.x, e.def.h, e.z, 1.1, [1.1, 2.6, 1.4]) }));
  },

  // Thief
  step(c) {
    const { g, p } = c, n = p.n + (g.has('pallbearer') ? 4 : 0), seen = new Set<number>(), s = spec(c, p.m, { crit: p.x });
    let k = 0;
    g.p.safe = Math.max(g.p.safe, 0.12 * n + 0.2);
    const hop = () => {
      const from = { x: g.p.x, z: g.p.z }, e = (k === 0 ? g.horde.nearest(c.tx, c.tz, 5, (q) => Math.hypot(q.x - g.p.x, q.z - g.p.z) > p.r + 4) : null) ?? g.horde.nearest(g.p.x, g.p.z, p.r, (q) => seen.has(q.id));
      if (!e || k++ >= n || g.p.hp <= 0) return;
      seen.add(e.id);
      const a = Math.atan2(e.x - g.p.x, e.z - g.p.z), o = { x: e.x + Math.sin(a) * (e.r + 0.7), z: e.z + Math.cos(a) * (e.r + 0.7) };
      g.map.resolve(o, g.p.r); g.p.x = o.x; g.p.z = o.z; g.p.aim = g.hero.yaw = a + Math.PI;
      g.fx.burst(from.x, 0.9, from.z, { n: 7, tile: [T.SMOKE0, T.SMOKE1], col: [0.16, 0.06, 0.26], a: 0.8, speed: [0.5, 2], size: [0.7, 1.3], life: [0.25, 0.5], add: false });
      for (let q = 0.1; q < 1; q += 0.14) g.fx.burst(from.x + (o.x - from.x) * q, 1, from.z + (o.z - from.z) * q, { n: 1, tile: T.SOFT, col: COL.violet, a: 0.5, size: [0.4, 0.7], grow: 0.2, life: [0.15, 0.3], spread: 0.1 });
      g.fx.slash(e.x, 1, e.z, a + Math.PI, 1.1, 1.9, COL.violet, 0.2, k % 2 ? 1 : -1, 0.8); g.hero.strike(k % 2 ? 'stab_a' : 'stab_b', 0.12); g.sfx('stab', 0.7, 1 + R() * 0.2);
      const alive = e.alive; g.strike(e, s, { dx: Math.sin(a), dz: Math.cos(a), knock: 3, weight: 0.45 });
      if (alive && !e.alive && g.has('pallbearer') && R() < 0.35) g.refund(99, undefined, 'step');
      g.arms.after(0.085, hop);
    };
    hop();
  },
  knives(c) {
    const { g, p, lv } = c, n = p.n + g.s.proj * 2, s = spec(c, p.m, { crit: p.x }, { poison: p.d });
    knives(g, g.p.x, g.p.z, n, s, p.r, g.has('edge'));
    if (lv >= 7) g.arms.after(0.2, () => knives(g, g.p.x, g.p.z, n, s, p.r, g.has('edge')));
  },
  blight(c) {
    const { g, p, lv } = c, n = p.n + g.s.proj, slowIgnite = p.x > 100;
    g.sfx('throw_h', 0.4, 1.4);
    for (let i = 0; i < Math.min(n, 6); i++) {
      const tx = c.tx + (i ? (R() - 0.5) * 6 : 0), tz = c.tz + (i ? (R() - 0.5) * 6 : 0), dist = Math.hypot(tx - c.x, tz - c.z), arc = 0.3 + dist * 0.03;
      g.arms.fire({ x: c.x, y: 1.2, z: c.z, dir: Math.atan2(tx - c.x, tz - c.z), speed: dist / arc, r: 0.3, life: 9, arc, spec: spec(c, 0), look: 'spark', col: COL.poison, onEnd: (q) => {
        g.sfx('glass', 0.6, 1, q.x); g.fx.explosion(q.x, q.z, p.r * 0.7, COL.poison, false);
        g.blast(q.x, q.z, p.r, spec(c, p.m * 2, {}, { poison: 100 }), { knock: 3 });
        g.arms.zone({ x: q.x, z: q.z, r: p.r, t: p.d, every: 0.4, slow: slowIgnite ? 0.35 : 0, shape: g.fx.zone(q.x, q.z, p.r, p.d, [0.3, 0.9, 0.1], 1.8), tag: 'gas',
          tick: (z) => { g.blast(z.x, z.z, z.r, spec(c, p.m, {}, { poison: p.x }), { quiet: true, knock: 0 }); if (slowIgnite && g.horde.near(z.x, z.z, z.r).some((e) => e.igniteT > 0)) { z.t = 0; g.fx.explosion(z.x, z.z, z.r * 1.2, COL.fire); g.sfx('boom', 0.9, 0.9, z.x); g.view.shake(0.4); g.blast(z.x, z.z, z.r * 1.2, spec(c, p.m * 9, { elem: 'fire' }, { ignite: 100 }), { knock: 9, weight: 0.6 }); } },
          look: (z, dt) => { if (R() < dt * 11 * p.r) { const a = R() * TAU, k = Math.sqrt(R()) * p.r * 0.85; g.fx.burst(z.x + Math.sin(a) * k, 0.5, z.z + Math.cos(a) * k, { n: 1, tile: [T.SMOKE0, T.SMOKE1, T.SMOKE2], col: [0.16, 0.42, 0.05], a: 0.42, up: [0.1, 0.7], size: [1.3, 2.3], grow: 1.5, life: [0.9, 1.6], spread: 0, add: false }); } } });
      } });
    }
  },
  cutthroat(c) {
    const { g, p, lv } = c, d = g.p.aim, k = g.kills;
    if (!g.p.hero.slicing) g.fx.slash(g.p.x, 1.1, g.p.z, d, p.n > 1 ? 1.4 : 0.8, p.r, [3, 0.25, 0.3], 0.24, 1, 0.9); g.sfx('stab', 0.9, 0.8); g.sfx('swing_h', 0.6, 1.2);
    const hits = (e: Enemy) => { if (e.alive && !e.boss && e.hp / e.max < p.x / 100) { g.fx.hit(e.x, e.def.h, e.z, 2.4, [3, 0.2, 0.2]); g.kill(e, e.x - g.p.x, e.z - g.p.z, 2, 'phys'); g.stop(0.06); g.view.shake(0.22); } };
    if (p.n > 1) g.sweep(d, p.r, 1.4, spec(c, p.m, { crit: 25 }, { bleed: 50 }), { knock: 5, weight: 0.7, post: hits });
    else { const o = { x: g.p.x + Math.sin(d) * 1.5, z: g.p.z + Math.cos(d) * 1.5 }, e = g.horde.nearest(o.x, o.z, p.r * 0.75); if (e) { g.strike(e, spec(c, p.m, { crit: 25 }, { bleed: 60 }), { dx: Math.sin(d), dz: Math.cos(d), knock: 6, weight: 0.85 }); hits(e); } }
    if (g.kills > k) { g.refund(99, undefined, 'cutthroat'); if (p.d) g.buff('cutthroat', p.d, { aspd: 40 }, [1, 0.1, 0.15]); }
  },
  veil(c) {
    const { g, p, lv } = c, x = g.p.x, z = g.p.z;
    g.sfx('smoke', 0.8); g.p.veil = p.d; g.p.sure = Math.round(p.x); if (p.n > 1) g.buff('veil', p.d, { move: 40 });
    g.fx.burst(x, 0.7, z, { n: 34, tile: [T.SMOKE0, T.SMOKE2], col: [0.13, 0.11, 0.17], a: 0.75, speed: [2, 7], up: [0.2, 1.4], size: [1.6, 3], grow: 1.7, life: [1, 2.2], drag: 3, add: false });
    g.blast(x, z, p.r, spec(c, p.m), { knock: 4, stun: 0.6 });
    if (lv >= 7) g.arms.zone({ x, z, r: p.r, t: 4, every: 0.4, tick: () => g.blast(x, z, p.r, spec(c, 0.4, { elem: 'poison' }, { poison: 100 }), { quiet: true, knock: 0 }) });
  },
  disc(c) {
    const { g, p } = c, n = 1 + p.d + g.s.proj;
    g.sfx('knives', 0.6, 0.8);
    fan(n, n * 0.24, (a) => g.arms.fire({ x: c.x, y: 1, z: c.z, dir: c.aim + a, speed: 21, r: 0.5, life: 0.75, spec: spec(c, p.m, { crit: 10 }, { bleed: p.x }), look: 'disc', col: COL.steel, bounce: Math.round(p.n), opts: { knock: 2.5, weight: 0.3 } }));
  },
  double(c) {
    const { g, p, lv } = c, n = p.n + (g.has('second') ? 1 : 0);
    g.sfx('smoke', 0.6, 1.2); g.p.safe = Math.max(g.p.safe, 0.3);
    for (let i = 0; i < n; i++) { const o = i ? { x: g.p.x + (R() - 0.5) * 5, z: g.p.z + (R() - 0.5) * 5 } : { x: g.p.x, z: g.p.z }; g.map.resolve(o, 0.5);
      g.arms.ally({ kind: 'decoy', x: o.x, z: o.z, t: p.d, spec: spec(c, p.m), end: (a) => {
        g.fx.explosion(a.x, a.z, p.r, COL.violet); g.view.shake(0.35); g.stop(0.045); g.sfx('boom', 0.8, 0.8, a.x); g.blast(a.x, a.z, p.r, spec(c, p.m, {}, { poison: p.x }), { knock: 10, lift: 3, weight: 0.6 });
        if (g.has('second')) { const q = castParams(g, 'knives'); knives(g, a.x, a.z, q.p.n + g.s.proj * 2, { mult: q.p.m, elem: 'phys', tags: SKILL.knives.tags, crit: 15 }, q.p.r, false); }
      } }); }
  },
  hook(c) {
    const { g, p, lv } = c, n = p.n + g.s.proj;
    g.sfx('chain', 0.8);
    const all = lv >= 7;
    for (let i = 0; i < n; i++) { const dir = c.aim + (all ? (i / n) * TAU : (i - (n - 1) / 2) * 0.4); g.arms.fire({ x: g.p.x, y: 1, z: g.p.z, dir, speed: 26, r: 0.75, life: p.r / 26, spec: spec(c, p.m, {}, { bleed: p.x }), look: 'hook', col: COL.steel, pierce: Infinity,
      onTick: (s) => g.fx.bolt(g.p.x, 1.1, g.p.z, s.x, 1, s.z, [0.35, 0.36, 0.42], 0.09, 0.05),
      opts: { knock: 0, weight: 0.4 }, onHit: (e) => { if (e.boss) return; const dx = g.p.x - e.x, dz = g.p.z - e.z, d = Math.hypot(dx, dz) || 1, v = Math.max(0, d - 1.7) * 7.6; e.vx = (dx / d) * v; e.vz = (dz / d) * v; e.stun = Math.max(e.stun, p.d); } }); }
  },
  venom(c) { const { g, p } = c; g.sfx('smoke', 0.6, 1.5); g.fx.ring(g.p.x, g.p.z, 0.3, 2.5, COL.poison, 0.4); g.buff('venom', p.d, { cPoison: p.m >= 1 ? 200 : 100, poison: p.x }, [0.25, 0.8, 0.1]); g.venomBurst = p.n > 1; },
  umbral(c) {
    const { g, p, lv } = c, n = p.n + g.s.proj * 2; let left = n;
    g.sfx('spirit', 0.6, 0.8);
    const s = spec(c, p.m, { crit: p.x }), blades: { a: number; ready: number }[] = Array.from({ length: n }, (_, i) => ({ a: (i / n) * TAU, ready: 0 }));
    void left;
    g.arms.zone({ x: g.p.x, z: g.p.z, r: 1, t: p.d, every: 0.11, follow: true, tag: 'umbral',
      tick: () => { const b = blades.find((q) => q.ready <= g.time), e = b && (g.horde.random(g.p.x, g.p.z, 6) ?? g.horde.nearest(g.p.x, g.p.z, 11)); if (!b || !e) return; const a = b.a + g.time * 2.2, x = g.p.x + Math.sin(a) * 1.5, z = g.p.z + Math.cos(a) * 1.5; b.ready = g.time + 1.15; g.sfx('knives', 0.2, 1.3);
        g.arms.fire({ x, y: 1.5, z, dir: Math.atan2(e.x - x, e.z - z), speed: 23, r: 0.4, life: p.r / 20, seek: 7, spec: s, look: 'shade', col: COL.violet, pierce: lv >= 4 ? 4 + g.s.pierce : g.s.pierce, back: lv >= 7, opts: { knock: 2, weight: 0.15 } }); },
      look: () => { for (const b of blades) if (b.ready <= g.time) { const a = b.a + g.time * 2.2; g.fx.sprite(g.p.x + Math.sin(a) * 1.5, 1.5 + Math.sin(g.time * 3 + b.a) * 0.15, g.p.z + Math.cos(a) * 1.5, 0.8, T.SHARD, COL.violet, 0.95, -0.3); } } });
  },
};

export function crystal(c: Cast, x: number, z: number, delay: number, r: number, m: number, freeze: number) {
  const g = c.g;
  g.arms.zone({ x, z, r: 0.5, t: delay, every: 9, tick: () => {}, look: (q) => { const k = Math.min(1, (delay - q.t) / 0.15); g.fx.sprite(x, 0.55 * k, z, 1.9 * k, T.SHARD, [0.7, 1.7, 2.7], 0.95, -0.6 + Math.sin(x * 9) * 0.4); g.fx.sprite(x, 0.4, z, 1.5, T.SOFT, COL.cold, 0.35); },
    end: () => { g.fx.frostburst(x, z, r); g.sfx('ice', 0.45, 1.1 + R() * 0.3, x); g.blast(x, z, r, { mult: m, elem: 'cold', tags: SKILL[c.id].tags, ailment: { chill: 70 } }, { knock: 5, freeze: R() * 100 < freeze ? 1.1 : 0, weight: 0.3 }); } });
}
function trap(c: Cast, x: number, z: number, uses: number) {
  const { g, p } = c;
  g.fx.dust(x, z, 0.8, 4);
  const arm = g.time + 0.35;
  const q = g.arms.zone({ x, z, r: p.r, t: 14, every: 0.1, tag: 'trap', look: () => { g.fx.sprite(x, 0.12, z, 1.5, T.RING, [0.8, 0.6, 0.35], 0.7, g.time); g.fx.sprite(x, 0.15, z, 0.8, T.SPLASH, [0.6, 0.6, 0.65], 0.6, 1); },
    tick: () => {
      if (g.time < arm || !g.horde.near(x, z, p.r * 0.55).length) return;
      q.t = 0; g.sfx('trap', 0.8, 1, x); g.view.shake(0.14); g.fx.sparks(x, 0.4, z, 0, 14, COL.gold, 3.1); g.fx.ring(x, z, 0.2, p.r * 1.1, COL.steel, 0.3);
      g.blast(x, z, p.r, spec(c, p.m, {}, { bleed: p.x }), { knock: 0, stun: p.d, weight: 0.5 });
      if (uses > 1) g.arms.after(1, () => trap(c, x, z, uses - 1));
    } });
}

/** Element first, so a twisted weapon shows what it does; otherwise rarity. */
export const weaponGlow = (g: Game): RGB => ({ fire: COL.fire, lightning: COL.lightning, poison: COL.poison } as Record<string, RGB>)[attackOf(g.weapon).elem] ?? ({ legendary: [3, 1.2, 0.35], rare: [2.2, 1.9, 0.8], magic: [1.0, 1.35, 2.6], common: [1.35, 1.35, 1.3] } as Record<string, RGB>)[g.weapon.rarity];
/** The streak behind the melee attack that has just begun, following the blade itself. */
export function trail(g: Game, reach: number, col: RGB = weaponGlow(g), tail?: number) { const cuts = g.p.hero.cuts(); for (const c of cuts) g.fx.trail(c, reach, col, tail); return cuts; }

/** Weapon attacks: the left-click. */
export function basicAttack(g: Game, swing: number, cuts: Cut[]): void {
  const w = g.weapon, b = attackOf(w), a = g.p.aim, p = g.p, aoe = 1 + g.s.aoe / 100;
  const s: HitSpec = { mult: b.mult, elem: b.elem, tags: b.tags, ailment: b.ailment }, col = weaponGlow(g);
  const muzzle = { x: p.x + Math.sin(a) * 0.9, z: p.z + Math.cos(a) * 0.9 };
  let from = a; // a staff shoots from its crystal, straight at the cursor
  if (w.type === 'staff') { const t = p.hero.tip, d = Math.hypot(p.tx - t.x, p.tz - t.z); muzzle.x = t.x; muzzle.z = t.z; if (d > 2) from = Math.atan2(p.tx - t.x, p.tz - t.z); }
  if (g.has('toll')) for (const bell of g.bells) if (Math.hypot(bell.zone.x - p.x, bell.zone.z - p.z) < bell.zone.r + 2) bell.toll(0.4, 0); // claws strike fast enough to push everything out of the bell's reach
  switch (b.pattern) {
    case 'arc': case 'fling': if (!cuts.length) g.fx.slash(p.x, 1.05, p.z, a, b.arc, b.range * aoe, col, 0.2 + b.weight * 0.1, swing % 2 ? -1 : 1, 0.75); g.sfx(b.weight > 0.6 ? 'swing_h' : 'swing_l', 0.55, 1.25 - b.weight * 0.35 + R() * 0.1); if (cuts.length) g.reap(cuts, a, b.range * aoe, b.arc, s, { knock: 3 + b.weight * 6, weight: b.weight }); else g.sweep(a, b.range * aoe, b.arc, s, { knock: 3 + b.weight * 6, weight: b.weight });
      if (b.pattern === 'fling') fan(1 + g.s.proj, 0.3 + g.s.proj * 0.08, (o) => g.arms.fire({ x: muzzle.x, y: 1.1, z: muzzle.z, dir: a + o, speed: 24, r: 0.32, life: 0.4, spec: { ...s, mult: b.mult * 0.5 }, look: 'knife', col: COL.steel, pierce: g.s.pierce, opts: { knock: 1.5, weight: 0.12 } }));
      break;
    case 'slam': { const x = p.x + Math.sin(a) * b.range, z = p.z + Math.cos(a) * b.range, r = b.arc * aoe; g.fx.ring(x, z, 0.3, r * 1.15, [1.3, 0.9, 0.55], 0.35, 0.9); g.fx.dust(x, z, r * 0.7, 7); g.fx.rocks(x, z, r * 0.7, 8); g.fx.decal(D.CRACK, x, z, r * 1.8, [0.01, 0.01, 0.01], 0.8, 8); g.view.shake(0.26); g.sfx('slam', 0.75, 1.05); g.blast(x, z, r, s, { knock: 8, lift: 2.5, stun: 0.35, weight: 1 }); break; }
    case 'line': { g.fx.burst(muzzle.x, 1.1, muzzle.z, { n: 9, tile: T.STREAK, col, dir: a, cone: 0.06, speed: [22, 38], size: [0.24, 0.45], life: [0.1, 0.17], stretch: 0.08, spread: 0.3 }); g.fx.slash(p.x + Math.sin(a) * b.range * 0.35, 1.1, p.z + Math.cos(a) * b.range * 0.35, a, 0.22, b.range * 0.8, col, 0.18, 1, 0); g.sfx('swing_l', 0.6, 0.9); for (const e of g.line(a, b.range * aoe, b.arc)) g.strike(e, s, { dx: Math.sin(a), dz: Math.cos(a), knock: 6, weight: b.weight }); break; }
    case 'bolt': { g.sfx(w.type === 'bow' ? 'bow' : 'fire', 0.45, 1.2); const n = 1 + g.s.proj; fan(n, n * 0.15, (o) => g.arms.fire({ x: muzzle.x, y: 1.25, z: muzzle.z, dir: from + o, speed: 19, r: 0.36, life: 0.75, spec: { ...s, mult: 0 }, look: w.type === 'bow' ? 'keg' : 'fire', col: COL.fire, pierce: 0, opts: { ghost: true }, onEnd: (q) => { g.fx.explosion(q.x, q.z, b.arc * aoe, COL.fire, false); g.sfx('boom_s', 0.35, 1.1 + R() * 0.2, q.x); g.view.shake(0.05); g.blast(q.x, q.z, b.arc * aoe, s, { knock: 5, weight: 0.35 }); } })); break; }
    case 'twin': { g.sfx('tick_ice', 0.5, 1.2 + R() * 0.2); const n = 2 + g.s.proj; fan(n, n * 0.13, (o) => g.arms.fire({ x: muzzle.x, y: 1.25, z: muzzle.z, dir: from + o, speed: 20, r: 0.3, life: 0.7, seek: 6, spec: s, look: 'ice', col: COL.cold, pierce: 1 + g.s.pierce, opts: { knock: 1.5, weight: 0.12 } })); break; }
    case 'chain': { g.sfx('zap', 0.5, 1.2); const t = g.horde.nearest(p.x + Math.sin(a) * 4, p.z + Math.cos(a) * 4, 4.6) ?? g.horde.nearest(g.p.tx, g.p.tz, 2.5, (e) => Math.hypot(e.x - p.x, e.z - p.z) > b.range); if (t) chain(g, muzzle.x, 1.5, muzzle.z, t, b.arc + g.s.proj, 5.5, s); else g.fx.bolt(muzzle.x, 1.5, muzzle.z, p.x + Math.sin(a) * 5, 0.1, p.z + Math.cos(a) * 5, COL.lightning, 0.12); break; }
    case 'arrow': { g.sfx('bow', 0.6, 1.05 + R() * 0.1); const n = 1 + g.s.proj; fan(n, n * 0.11, (o) => g.arms.fire({ x: muzzle.x, y: 1.25, z: muzzle.z, dir: a + o, speed: 30, r: 0.32, life: 0.6, spec: s, look: 'arrow', col, pierce: 1 + g.s.pierce, opts: { knock: 4, weight: b.weight } })); break; }
    case 'scatter': { g.sfx('bow', 0.75, 0.7); const n = 5 + g.s.proj; g.view.shake(0.06, -Math.sin(a) * 0.6, -Math.cos(a) * 0.6); fan(n, 0.62, (o) => g.arms.fire({ x: muzzle.x, y: 1.2, z: muzzle.z, dir: a + o + (R() - 0.5) * 0.06, speed: 27, r: 0.32, life: 0.34, spec: s, look: 'arrow', col, pierce: g.s.pierce, opts: { knock: 5, weight: 0.3 } })); break; }
  }
}
export type { FxShape };
