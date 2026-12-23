import { SKILL, type Params } from '../data/skills';
import type { WeaponBase } from '../data/items';

/**
 * How a skill meets the crowd. near: one enemy. cone and line: a direction, `wide` being half the angle or half the width.
 * point: a place, `wide` being its radius. self: around the hero. dash: goes where the hero is heading. flee: throws the hero away from its aim.
 */
export type Kind = 'near' | 'cone' | 'line' | 'point' | 'self' | 'dash' | 'flee';
export interface Shape { kind: Kind; reach: number; wide: number }
export interface Foe { x: number; z: number; r: number; alive: boolean; boss: boolean; elite: unknown }

const S = (kind: Kind, reach: (p: Params) => number, wide: (p: Params) => number = () => 0) => (p: Params): Shape => ({ kind, reach: reach(p), wide: wide(p) });
const r = (p: Params) => p.r, n = (v: number) => () => v;
const SHAPES: Record<string, (p: Params) => Shape> = {
  reave: S('cone', r, n(1.35)), quake: S('line', r, n(1.25)), ironstorm: S('self', r), skyfall: S('point', n(9.5), r), bellow: S('self', r), rush: S('line', r, n(1.5)), cinderfall: S('cone', n(6), n(0.95)), gyre: S('line', r, (p) => p.x), standard: S('self', r), bloodprice: S('self', r),
  pyre: S('point', n(11), r), winter: S('self', r), forked: S('near', n(11)), star: S('point', n(11), r), hail: S('point', n(11), r), rift: S('dash', (p) => p.d), rime: S('line', n(11), n(2)), cinderwall: S('point', n(8), n(2.5)), ward: S('self', (p) => p.r + 1), unmaking: S('line', n(12), (p) => 0.6 + p.d),
  fists: S('cone', r, n(0.95)), tempest: S('point', (p) => p.d, r), bell: S('point', n(7), r), palm: S('line', r, n(1.8)), gale: S('self', r), shades: S('self', n(9)), serenity: S('self', n(4)), rupture: S('cone', r, (p) => (p.n > 1 ? 1.4 : 0.75)), glacial: S('dash', r), beads: S('self', (p) => p.r + 1),
  volley: S('cone', n(11), n(0.5)), rain: S('point', n(11), r), powder: S('point', n(11), r), maw: S('point', n(9), n(3)), vault: S('flee', r), hoarfrost: S('line', n(12), n(1.1)), pack: S('self', n(11)), mark: S('point', n(11), r), siege: S('point', n(5), n(8)), fletch: S('near', n(11)),
  step: S('near', r), knives: S('self', (p) => p.r * 0.8), blight: S('point', n(11), r), cutthroat: S('cone', r, (p) => (p.n > 1 ? 1.4 : 0.5)), veil: S('self', n(4)), disc: S('near', n(11)), double: S('self', (p) => p.r + 1), hook: S('line', r, n(1.1)), venom: S('self', n(7)), umbral: S('self', n(9)),
};
export const shapeOf = (id: string, p: Params): Shape => SHAPES[id](p);
export const weaponShape = (w: Pick<WeaponBase, 'pattern' | 'range' | 'arc'>, aoe: number): Shape => {
  switch (w.pattern) {
    case 'arc': case 'fling': return { kind: 'cone', reach: w.range * aoe - 0.25, wide: w.arc };
    case 'slam': return { kind: 'cone', reach: w.range + w.arc * aoe - 0.6, wide: 0.7 };
    case 'line': return { kind: 'line', reach: w.range * aoe - 0.3, wide: w.arc };
    case 'scatter': return { kind: 'cone', reach: w.range, wide: 0.31 };
    default: return { kind: 'near', reach: Math.min(11, w.range), wide: 0 };
  }
};

const worth = (f: Foe) => (f.boss ? 6 : f.elite ? 3 : 1);
const turn = (a: number) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
export interface Found<T> { x: number; z: number; foe: T; caught: number }

/**
 * The best place to aim: the direction or spot that catches the most, counting champions and bosses for more than one. `last` is what was
 * aimed at a moment ago and keeps a small lead, so the hero does not twitch between equals.
 */
export function pick<T extends Foe>(s: Shape, foes: readonly T[], x: number, z: number, last?: T | null): Found<T> | null {
  const d = (f: Foe) => Math.hypot(f.x - x, f.z - z), near = foes.filter((f) => f.alive && d(f) < s.reach + f.r).sort((a, b) => d(a) - d(b)), crowd = foes.filter((f) => f.alive);
  let best: Found<T> | null = null, top = -Infinity;
  for (const f of near.slice(0, 28)) {
    const a = Math.atan2(f.x - x, f.z - z), sin = Math.sin(a), cos = Math.cos(a);
    let caught = 0, sx = 0, sz = 0, score: number;
    if (s.kind === 'near') { caught = worth(f); score = (f.boss ? 1.7 : f.elite ? 1.4 : 1) / (d(f) + 1.5); }
    else {
      for (const o of crowd) {
        const dx = o.x - x, dz = o.z - z, l = Math.hypot(dx, dz);
        if (s.kind === 'point') { if (Math.hypot(o.x - f.x, o.z - f.z) > s.wide + o.r * 0.5) continue; }
        else if (l > s.reach + o.r) continue;
        else if (s.kind === 'cone') { if (turn(Math.atan2(dx, dz) - a) > s.wide + Math.asin(Math.min(1, o.r / Math.max(o.r, l)))) continue; }
        else if (dx * sin + dz * cos < 0 || Math.abs(dx * cos - dz * sin) > s.wide + o.r) continue;
        const w = worth(o); caught += w; sx += o.x * w; sz += o.z * w;
      }
      score = caught - d(f) * 0.06;
    }
    if (f === last) score = score * 1.25 + 0.02;
    if (score > top) { top = score; best = s.kind === 'point' && caught > worth(f) ? { x: (sx / caught + f.x) / 2, z: (sz / caught + f.z) / 2, foe: f, caught } : { x: f.x, z: f.z, foe: f, caught }; }
  }
  return best;
}

/** Away from everything close, nearest first. Null when there is nothing to run from. */
export function away(foes: readonly Foe[], x: number, z: number, within = 6): { x: number; z: number } | null {
  let ax = 0, az = 0;
  for (const f of foes) { const dx = x - f.x, dz = z - f.z, d = Math.hypot(dx, dz) || 0.01; if (f.alive && d < within) { ax += dx / (d * d); az += dz / (d * d); } }
  const l = Math.hypot(ax, az);
  return l > 1e-3 ? { x: ax / l, z: az / l } : null;
}

const around = (foes: readonly Foe[], x: number, z: number, d: number) => foes.reduce((s, f) => s + (f.alive && Math.hypot(f.x - x, f.z - z) < d + f.r ? worth(f) : 0), 0);
/** Whether a skill left to cast by itself should go off now. `life` is the share of life left. */
export function worthIt(id: string, p: Params, foes: readonly Foe[], x: number, z: number, life: number): boolean {
  const s = shapeOf(id, p), slow = p.cd >= 6, close = around(foes, x, z, 2.6);
  if (id === 'serenity' || id === 'veil') return life < 0.55 && close >= 2;
  if (id === 'bloodprice' && life < 0.5) return false;
  if (s.kind === 'dash' || s.kind === 'flee') return close >= 4 || (life < 0.4 && close >= 2);
  if (s.kind === 'self') return around(foes, x, z, s.reach) >= (slow ? 3 : 1);
  const t = pick(s, foes, x, z);
  return !!t && t.caught >= (slow ? 3 : 1);
}

/** Skills that ask nothing of the player once cast: companions, orbiting things, banners and brands. */
const HANDS_FREE = new Set(['standard', 'ward', 'beads', 'shades', 'pack', 'siege', 'mark', 'venom', 'umbral']);
export const THUMB = 4;
/** Whether a newly learned skill starts out casting by itself. One thumb manages about four buttons beside the dodge; moving the hero is always the player's call. */
export const startsAuto = (id: string, buttons: number) => HANDS_FREE.has(id) || (buttons >= THUMB && !SKILL[id].tags.includes('movement'));
