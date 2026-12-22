export type Elem = 'phys' | 'fire' | 'cold' | 'lightning' | 'poison';
export type Tag = 'melee' | 'projectile' | 'area' | 'spell' | 'movement' | 'summon' | 'channel' | 'duration' | Elem;
export type ClassId = 'warrior' | 'wizard' | 'monk' | 'hunter' | 'thief';
export type Rarity = 'common' | 'magic' | 'rare' | 'legendary';
export type Ailment = 'bleed' | 'ignite' | 'chill' | 'shock' | 'poison';

export const CLASS_IDS: ClassId[] = ['warrior', 'wizard', 'monk', 'hunter', 'thief'];
export const ELEMS: Elem[] = ['phys', 'fire', 'cold', 'lightning', 'poison'];

export const RARITY_COLOR: Record<Rarity, string> = { common: '#c9c5bb', magic: '#7d9cff', rare: '#ffe066', legendary: '#ff8a2a' };

/** Every number a build can change. All percentages are additive with each other; `more` multiplies. */
export interface Stats {
  dmg: number; phys: number; fire: number; cold: number; lightning: number; poison: number;
  melee: number; projectile: number; area: number; spell: number; summon: number;
  more: number;
  aspd: number; cdr: number; crit: number; critMult: number;
  aoe: number; proj: number; pierce: number; duration: number;
  life: number; regen: number; armour: number; leech: number; onKill: number; move: number; dodge: number;
  pickup: number; xp: number; luck: number;
  cBleed: number; cIgnite: number; cChill: number; cShock: number; cPoison: number; ailment: number;
  echo: number; allSkills: number;
}
export type StatKey = keyof Stats;
export type Mods = Partial<Stats>;

export const ZERO: Stats = {
  dmg: 0, phys: 0, fire: 0, cold: 0, lightning: 0, poison: 0, melee: 0, projectile: 0, area: 0, spell: 0, summon: 0, more: 0,
  aspd: 0, cdr: 0, crit: 0, critMult: 0, aoe: 0, proj: 0, pierce: 0, duration: 0, life: 0, regen: 0, armour: 0, leech: 0, onKill: 0, move: 0, dodge: 0,
  pickup: 0, xp: 0, luck: 0, cBleed: 0, cIgnite: 0, cChill: 0, cShock: 0, cPoison: 0, ailment: 0, echo: 0, allSkills: 0,
};

export type Rng = () => number;

/** mulberry32 */
export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickWeighted<T>(rng: Rng, items: readonly T[], weight: (t: T) => number): T {
  let total = 0;
  for (const i of items) total += weight(i);
  let r = rng() * total;
  for (const i of items) if ((r -= weight(i)) < 0) return i;
  return items[items.length - 1];
}

/** Multiplicative `more` is folded as a product; everything else sums. */
export function addMods(into: Stats, m: Mods, times = 1) {
  for (const k in m) {
    const key = k as StatKey, v = m[key]!;
    if (key === 'more') for (let i = 0; i < times; i++) into.more = ((1 + into.more / 100) * (1 + v / 100) - 1) * 100;
    else into[key] += v * times;
  }
}
