import type { Ailment, Elem, Rng, Stats, Tag } from './types';

/** One damage source as the skill describes it. `mult` is a multiple of weapon damage. */
export interface HitSpec {
  mult: number;
  elem: Elem;
  tags: readonly Tag[];
  crit?: number; // added crit chance, percent
  critMult?: number; // added crit multiplier, percent
  more?: number; // multiplicative bonus, percent
  ailment?: Partial<Record<Ailment, number>>; // added chance, percent
}

export interface WeaponPower { damage: number; crit: number }

/** What the victim brings to the calculation. */
export interface Victim {
  armour: number;
  shock: number; // 0..1 increased damage taken
  frozen: boolean;
  marked: number; // 0..1 increased damage taken
  ailments: number; // how many different ailments are active
}

const TAG_STAT: Partial<Record<Tag, 'melee' | 'projectile' | 'area' | 'spell' | 'summon'>> = {
  melee: 'melee', projectile: 'projectile', area: 'area', spell: 'spell', summon: 'summon',
};

export function increased(s: Stats, h: HitSpec): number {
  let inc = s.dmg + s[h.elem];
  for (const t of h.tags) {
    const k = TAG_STAT[t];
    if (k) inc += s[k];
  }
  return inc;
}

export const critChance = (s: Stats, w: WeaponPower, h: HitSpec) => Math.min(100, Math.max(0, w.crit + s.crit + (h.crit ?? 0)));
export const critFactor = (s: Stats, h: HitSpec) => 1.5 + (s.critMult + (h.critMult ?? 0)) / 100;

/** Damage before the victim is considered and before crit. */
export const baseHit = (s: Stats, w: WeaponPower, h: HitSpec) =>
  w.damage * h.mult * Math.max(0.1, 1 + increased(s, h) / 100) * (1 + s.more / 100) * (1 + (h.more ?? 0) / 100);

/** Armour is strong against small physical hits and weak against big ones. */
export const mitigate = (amount: number, armour: number) => amount * (1 - Math.min(0.8, armour / (armour + 6 * amount + 1)));

export function resolveHit(s: Stats, w: WeaponPower, h: HitSpec, v: Victim, rng: Rng): { amount: number; crit: boolean } {
  let amount = baseHit(s, w, h) * (0.88 + rng() * 0.24);
  const crit = rng() * 100 < critChance(s, w, h);
  if (crit) amount *= critFactor(s, h);
  amount *= (1 + v.shock) * (1 + v.marked);
  if (v.frozen) amount *= 1.25;
  if (h.elem === 'phys') amount = mitigate(amount, v.armour);
  return { amount: Math.max(1, amount), crit };
}

/** Average damage per second of a weapon's basic attack, for the loot comparison. */
export function weaponDps(s: Stats, w: WeaponPower & { aps: number }, h: HitSpec): number {
  const c = critChance(s, w, h) / 100;
  return baseHit(s, w, h) * (1 + c * (critFactor(s, h) - 1)) * w.aps * (1 + s.aspd / 100);
}

export const cooldownOf = (base: number, s: Stats) => base / (1 + s.cdr / 100);
