import { CLASS_INFO } from '../data/classes';
import { AFFIX, STAT_TEXT, type GearSlot, type Legendary } from '../data/items';
import { MAX_LEVEL, SKILL, paramsAt, type Params } from '../data/skills';
import { armourCut, baseHit, critChance, critFactor, type HitSpec } from './damage';
import { attackOf, itemMods, relicMods, skillBonus, worn, type Item, type Loadout, type Weapon } from './loot';
import { ZERO, addMods, type ClassId, type Elem, type Mods, type StatKey, type Stats } from './types';

/** Everything that decides how strong the hero is, without the moment-to-moment state of a fight. */
export interface Build { cls: ClassId; level: number; kills: number; gear: Loadout; relics: Record<string, number>; boons: readonly Mods[]; levels: Record<string, number> }

export function statsOf(b: Build): Stats {
  const s: Stats = { ...ZERO };
  addMods(s, CLASS_INFO[b.cls].base);
  for (const i of worn(b.gear)) addMods(s, itemMods(i));
  relicMods(b.relics, s);
  for (const m of b.boons) addMods(s, m);
  if (b.relics.ledger) s.dmg += b.relics.ledger * Math.floor(b.kills / 50);
  return s;
}
export const maxLife = (b: Pick<Build, 'cls' | 'level'>, s: Stats) => CLASS_INFO[b.cls].hp * (1 + s.life / 100) * (1 + b.level * 0.022);

/** A skill's level with gear, and its numbers with global area and duration applied. */
export function skillParams(level: number, gear: Loadout, s: Stats, id: string): { lv: number; p: Params } {
  const def = SKILL[id], lv = level + skillBonus(gear, id) + s.allSkills, p = paramsAt(def, lv);
  if (def.tags.includes('area')) p.r *= 1 + s.aoe / 100;
  if (def.tags.includes('duration')) p.d *= 1 + s.duration / 100;
  return { lv, p };
}

// ---------------------------------------------------------------- ratings
/** Skills cast for their effect rather than their damage. */
export const SUPPORT = new Set(['bellow', 'standard', 'serenity', 'mark', 'veil', 'venom']);
/** How many projectiles a skill makes before bonuses, for the skills that gain from +projectiles. */
export const SHOTS: Record<string, (p: Params) => number> = {
  cinderfall: (p) => p.n, gyre: (p) => p.n, pyre: (p) => p.n, forked: (p) => 1 + p.d, rime: (p) => p.n, ward: (p) => p.n, unmaking: (p) => p.n, palm: (p) => p.n, beads: (p) => p.n,
  volley: (p) => p.n, powder: (p) => 1 + p.x, maw: (p) => p.n, vault: (p) => p.n, hoarfrost: (p) => p.n, siege: () => 1, fletch: (p) => 1 + p.d,
  knives: (p) => p.n / 2, blight: (p) => p.n, disc: (p) => 1 + p.d, hook: (p) => p.n, umbral: (p) => p.n / 2,
};
/** Ailment chance a hit of each element brings with it, counting what skills usually add. */
const INNATE: Record<Elem, Partial<Record<'bleed' | 'ignite' | 'poison' | 'chill' | 'shock', number>>> = { phys: { bleed: 15 }, fire: { ignite: 50 }, cold: { chill: 60 }, lightning: { shock: 50 }, poison: { poison: 100 } };

/** A hit's average damage, counting critical strikes. */
export const averageHit = (s: Stats, w: Weapon, h: HitSpec) => baseHit(s, w, h) * (1 + (critChance(s, w, h) / 100) * (critFactor(s, h) - 1));
/** The same with what its ailments go on to do. */
function hitValue(s: Stats, w: Weapon, h: HitSpec) {
  const own = INNATE[h.elem], part = (k: 'bleed' | 'ignite' | 'poison' | 'chill' | 'shock', add: number) => Math.min(100, (own[k] ?? 0) + (h.ailment?.[k] ?? 0) + add) / 100;
  const dot = (1 + s.ailment / 100) * (0.35 * part('bleed', h.elem === 'phys' ? s.cBleed : 0) * (1 + s.phys / 200) + 0.35 * part('ignite', s.cIgnite) * (1 + s.fire / 200) + 0.4 * part('poison', s.cPoison) * (1 + s.poison / 100));
  return averageHit(s, w, h) * (1 + dot) * (1 + 0.2 * part('shock', s.cShock)) * (1 + 0.08 * part('chill', s.cChill));
}
const more = (base: number, extra: number) => (base + extra * 0.7) / base;
/** Skills whose projectiles stop after a few enemies, so piercing helps them. */
export const STOPS = new Set(['volley', 'vault', 'knives', 'siege', 'umbral', 'rime']);

/** What the shape of the left click is worth. Halfway between one enemy, where only blows count, and a crowd, where every enemy reached does. */
function spread(a: ReturnType<typeof attackOf>, s: Stats): number {
  const wide = (1 + s.aoe / 100) ** 2, area = (m2: number) => Math.sqrt(1 + 0.5 * m2 * wide), foes = (n: number) => Math.sqrt(n);
  switch (a.pattern) {
    case 'arc': return area(a.range ** 2 * a.arc);
    case 'fling': return area(a.range ** 2 * a.arc + 3) * more(3, s.proj);
    case 'slam': return area(Math.PI * a.arc ** 2);
    case 'line': return area(a.range * a.arc * 2);
    case 'bolt': return area(Math.PI * a.arc ** 2) * more(1, s.proj);
    case 'twin': return 2 * foes(2 + s.pierce) * more(2, s.proj);
    case 'chain': return foes(a.arc + s.proj);
    case 'arrow': return foes(3 + s.pierce) * more(1, s.proj);
    case 'scatter': return 4 * foes(1 + s.pierce) * more(5, s.proj);
  }
}

/**
 * Damage per second the build can be expected to do, summed over the left click and every damaging skill.
 * It is a yardstick for comparing two sets of gear, not a prediction for any one fight.
 */
export function damageRating(b: Build, s = statsOf(b)): number {
  const w = b.gear.weapon, atk = attackOf(w), haste = 1 + s.aspd / 100, wide = 1 + (0.6 * s.aoe) / 100;
  let total = 0.6 * hitValue(s, w, { mult: atk.mult, elem: atk.elem, tags: atk.tags, ailment: atk.ailment }) * spread(atk, s) * w.aps * haste;
  for (const id in b.levels) {
    if (SUPPORT.has(id)) continue;
    const d = SKILL[id], { lv, p } = skillParams(b.levels[id], b.gear, s, id), has = (t: (typeof d.tags)[number]) => d.tags.includes(t);
    const growth = 1.22 ** (Math.min(lv, MAX_LEVEL) - 1) * (1 + Math.max(0, lv - MAX_LEVEL) * 0.18);
    const pace = has('channel') || has('summon') ? haste : (p.cd + d.time) / (p.cd / (1 + s.cdr / 100) + d.time / haste);
    const echo = d.anim && !has('channel') && !has('movement') ? 1 + s.echo / 100 : 1;
    total += 1.5 * growth * pace * echo * hitValue(s, w, { mult: 1, elem: d.elem, tags: d.tags }) * (SHOTS[id] ? more(Math.max(1, SHOTS[id](p)), s.proj) : 1) * (STOPS.has(id) ? Math.sqrt(1 + s.pierce / 3) : 1) * (has('area') ? wide : 1) * (has('duration') ? 1 + (0.5 * s.duration) / 100 : 1);
  }
  return total;
}

/** Damage the hero can take, counting armour, a few seconds of healing, and the ability to get out of the way. */
export function survivalRating(b: Build, s = statsOf(b)): number {
  const life = maxLife(b, s), heal = 1.2 + s.regen + life * 0.004 + s.onKill * 3 + life * Math.min(0.1, s.leech * 0.03);
  return ((life + heal * 5) / (1 - armourCut(s.armour))) * (1 + Math.min(70, s.move) * 0.004 + s.dodge * 0.0015);
}

// ---------------------------------------------------------------- comparing
export type Verdict = 'upgrade' | 'downgrade' | 'trade' | 'even';
/** `good` is null for a change that is neither better nor worse. */
export interface Line { text: string; good: boolean | null; size: number }
export interface Comparison { verdict: Verdict; damage: number; survival: number; gains?: Legendary; loses?: Legendary; lines: Line[] }

export function swap(gear: Loadout, i: Item): Loadout { return { ...gear, [i.slot]: i } as Loadout; }

export function judge(damage: number, survival: number): Verdict {
  const up = Math.max(0, damage) + Math.max(0, survival), down = Math.max(0, -damage) + Math.max(0, -survival);
  return up < 3 && down < 3 ? 'even' : down <= up * 0.25 ? 'upgrade' : up <= down * 0.25 ? 'downgrade' : 'trade';
}

/** What changes if `next` replaces whatever is in its slot. Percentages are of the current ratings. */
export function compare(b: Build, next: Item): Comparison {
  const old = b.gear[next.slot as GearSlot], after = { ...b, gear: swap(b.gear, next) };
  const damage = (damageRating(after) / damageRating(b) - 1) * 100, survival = (survivalRating(after) / survivalRating(b) - 1) * 100;
  const signed = (v: number) => (v > 0 ? '+' : '\u2212') + Math.abs(v), lines: Line[] = [], was = old ? itemMods(old) : {}, now = itemMods(next);
  if (next.slot === 'weapon' && old?.slot === 'weapon') {
    const d = (next.damage / old.damage - 1) * 100, r = (next.aps / old.aps - 1) * 100;
    if (Math.abs(d) >= 1) lines.push({ text: `${signed(Math.round(d))}% weapon damage`, good: d > 0, size: 9 });
    if (next.twist !== old.twist) lines.push({ text: `Left click: ${attackOf(next).how.toLowerCase()}`, good: null, size: 8 });
    if (Math.abs(r) >= 1) lines.push({ text: `${signed(Math.round(r))}% swing speed`, good: r > 0, size: 7 });
  }
  for (const k of new Set([...Object.keys(was), ...Object.keys(now)]) as Set<StatKey>) {
    const v = Math.round(((now[k] ?? 0) - (was[k] ?? 0)) * 10) / 10;
    if (v) lines.push({ text: STAT_TEXT[k].replace('+#', '#').replace('#', signed(v)), good: v > 0, size: Math.abs(v) / (AFFIX[k]?.hi ?? 40) });
  }
  const skills = new Map<string, number>();
  for (const [i, sign] of [[next, 1], [old, -1]] as const) for (const a of i?.affixes ?? []) if (a.skill) skills.set(a.skill, (skills.get(a.skill) ?? 0) + a.value * sign);
  for (const [id, v] of skills) if (v) lines.push({ text: `${signed(v)} to ${SKILL[id].name}`, good: v > 0, size: b.levels[id] ? 2 : 0.01 });
  const same = next.legendary === old?.legendary;
  return { verdict: judge(damage, survival), damage, survival, gains: same ? undefined : next.legendary, loses: same ? undefined : old?.legendary, lines: lines.sort((x, y) => y.size - x.size) };
}
/** Safe to ignore: weaker, and no legendary power in it. */
export const isJunk = (c: Comparison) => c.verdict === 'downgrade' && !c.gains;
