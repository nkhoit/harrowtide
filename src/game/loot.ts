import { AFFIX, AFFIXES, CLASS_WEAPON, GEAR, GEAR_SLOTS, LEGENDARIES, MATERIAL, RELICS, STAT_TEXT, TWISTS, WEAPONS, type AffixDef, type GearSlot, type Legendary, type Material, type RelicDef, type Twist, type WeaponBase, type WeaponType } from '../data/items';
import { SKILL, classSkills } from '../data/skills';
import { addMods, pickWeighted, type Ailment, type ClassId, type Mods, type Rarity, type Rng, type StatKey } from './types';

export interface RolledAffix { id: string; stat: AffixDef['stat']; value: number; text: string; skill?: string }
interface ItemBase { uid: number; rarity: Rarity; ilvl: number; name: string; affixes: RolledAffix[]; legendary?: Legendary }
export interface Weapon extends ItemBase { slot: 'weapon'; type: WeaponType; damage: number; aps: number; crit: number; twist?: Twist }
export interface Armour extends ItemBase { slot: Exclude<GearSlot, 'weapon'>; material: Material; base: { stat: StatKey; value: number; text: string } }
export type Item = Weapon | Armour;
/** What the hero wears. The hand is never empty; everything else can be. */
export type Loadout = { weapon: Weapon } & Partial<Record<Armour['slot'], Armour>>;

let uid = 1;
/** Weapons carry one more affix than armour and jewellery. */
export const AFFIX_COUNT: Record<Rarity, [number, number]> = { common: [0, 0], magic: [1, 1], rare: [2, 3], legendary: [2, 3] };
const QUALITY: Record<Rarity, number> = { common: 1, magic: 1.06, rare: 1.14, legendary: 1.28 };
const TWIST_CHANCE: Record<Rarity, number> = { common: 0, magic: 0.2, rare: 0.4, legendary: 0.4 };
const SUFFIX = ['of the Shallows', 'of Low Water', 'of the Bell', 'of the Gallows', 'of Rust', 'of the Long Night', 'of Silt', 'of the Ninth Wave', 'of the Hollow', 'of Salt'];
const GRIM = ['Wreck', 'Grief', 'Dirge', 'Carrion', 'Bracken', 'Widow', 'Gore', 'Marrow', 'Storm', 'Grave', 'Raven', 'Pale'];
const EDGE = ['song', 'bite', 'mark', 'thorn', 'cry', 'spite', 'wake', 'edge', 'bane', 'call', 'tooth', 'knell'];
const SHELL = ['shroud', 'ward', 'hide', 'guard', 'husk', 'veil', 'shell', 'mantle', 'skin', 'tread'];
const JEWEL = ['eye', 'knot', 'tear', 'oath', 'loop', 'charm', 'seal', 'bead', 'star', 'vow'];

/** Tags any of the class's skills or its weapon can benefit from, so drops never roll dead stats. */
export function classTags(cls: ClassId): Set<string> {
  return new Set([...classSkills(cls).flatMap((k) => k.tags), ...WEAPONS[CLASS_WEAPON[cls]].tags]);
}

/** `boost` shifts odds upward (elites, bosses, luck). Minutes raise the floor as the run goes on. */
export function rollRarity(rng: Rng, minutes: number, boost = 0): Rarity {
  const q = 1 + boost;
  const legendary = Math.min(0.4, (0.012 + 0.0035 * minutes) * q);
  const rare = Math.min(0.75, (0.1 + 0.022 * minutes) * q);
  const magic = Math.min(0.95, (0.42 + 0.03 * minutes) * Math.sqrt(q));
  const r = rng();
  if (r < legendary) return 'legendary';
  if (r < legendary + (1 - legendary) * rare) return 'rare';
  if (r < legendary + (1 - legendary) * (rare + (1 - rare) * magic)) return 'magic';
  return 'common';
}

const statText = (stat: StatKey, v: number) => (stat === 'proj' && v === 1 ? '+1 projectile' : stat === 'pierce' && v === 1 ? '+1 enemy pierced' : STAT_TEXT[stat].replace('#', String(v)));

export function rollAffixes(rng: Rng, slot: GearSlot, n: number, ilvl: number, cls: ClassId, owned: readonly string[], rarity: Rarity): RolledAffix[] {
  const def = GEAR[slot], tags = classTags(cls), inUse = new Set<string>([...WEAPONS[CLASS_WEAPON[cls]].tags, ...owned.flatMap((id) => SKILL[id].tags)]);
  const pool = AFFIXES.filter((a) => def.rolls[a.id] && (!a.tag || tags.has(a.tag)));
  // Lean toward damage types the build already uses.
  const weight = (a: AffixDef) => def.rolls[a.id] * (!a.tag ? 1 : inUse.has(a.tag) ? 1.4 : 0.4);
  const out: RolledAffix[] = [];
  const reach = 0.3 + 0.7 * Math.min(1, ilvl / 26);
  const bonus = (rarity === 'legendary' ? 1.25 : rarity === 'rare' ? 1.1 : 1) * def.scale;
  while (out.length < n && pool.length) {
    const a = pickWeighted(rng, pool, weight);
    pool.splice(pool.indexOf(a), 1);
    const v = a.lo + (a.hi - a.lo) * reach * (0.35 + 0.65 * rng());
    const value = a.kind === 'whole' ? Math.max(1, Math.floor(v)) : a.kind === 'tenth' ? Math.max(0.1, Math.round(v * bonus * 10) / 10) : Math.max(1, Math.round(v * bonus));
    if (a.stat === 'skill') {
      // Two in three aim at something the player already uses.
      const mine = owned.length && rng() < 0.67 ? owned : classSkills(cls).map((s) => s.id), skill = mine[Math.floor(rng() * mine.length)];
      out.push({ id: a.id, stat: a.stat, value, text: `+${value} to ${SKILL[skill].name}`, skill });
    } else out.push({ id: a.id, stat: a.stat, value, text: statText(a.stat, value) });
  }
  return out;
}

export function baseDamage(type: WeaponType, ilvl: number) {
  return WEAPONS[type].dmg * (1 + 0.13 * (ilvl - 1) + 0.0022 * (ilvl - 1) ** 2);
}

export interface DropContext { cls: ClassId; ilvl: number; rarity: Rarity; owned?: readonly string[]; gear?: Partial<Loadout>; slot?: GearSlot }
export function rollItem(rng: Rng, o: DropContext): Item {
  const { cls, ilvl, owned = [], gear = {} } = o, pick = (x: string[]) => x[Math.floor(rng() * x.length)];
  let { rarity, slot } = o, legendary: Legendary | undefined;
  if (rarity === 'legendary') {
    const pool = LEGENDARIES.filter((l) => l.cls === cls && (!slot || l.slot === slot));
    // Favour powers for skills already on the hotbar, and powers not yet worn: that is how a run comes together.
    if (pool.length) { legendary = pickWeighted(rng, pool, (l) => (owned.includes(l.skill) ? 4 : 1) * (gear[l.slot]?.legendary === l ? 0.15 : 1)); slot = legendary.slot; }
    else rarity = 'rare';
  }
  // Every skill multiplies weapon damage, so weapons come up more, and any piece the run has outgrown is likelier to be replaced.
  slot ??= pickWeighted(rng, GEAR_SLOTS, (k) => (k === 'weapon' ? 3 : gear[k] ? 1 : 2) * (1 + Math.max(0, ilvl - (gear[k]?.ilvl ?? ilvl)) / 4));
  const def = GEAR[slot], material = MATERIAL[cls], quality = QUALITY[rarity], [lo, hi] = AFFIX_COUNT[rarity];
  const count = lo + Math.floor(rng() * (hi - lo + 1)) + (slot === 'weapon' && rarity !== 'common' ? 1 : 0);
  const affixes = rollAffixes(rng, slot, count, ilvl, cls, owned, rarity);
  const type = CLASS_WEAPON[cls], twists = TWISTS.filter((t) => t.type === type);
  const twist = slot === 'weapon' && rng() < TWIST_CHANCE[rarity] ? twists[Math.floor(rng() * twists.length)] : undefined;
  const noun = slot === 'weapon' ? WEAPONS[type].name : typeof def.noun === 'string' ? def.noun : def.noun[material], jewel = slot === 'amulet' || slot === 'ring';
  const name = legendary ? legendary.name
    : rarity === 'rare' ? `${pick(GRIM)}${pick(slot === 'weapon' ? EDGE : jewel ? JEWEL : SHELL)}`
    : rarity === 'magic' ? `${twist?.name ?? AFFIX[affixes[0].id].name} ${noun}${affixes.length > 1 || twist ? ' ' + pick(SUFFIX) : ''}`
    : `${pick(slot === 'weapon' ? ['Rusted', 'Worn', 'Notched', 'Salt-eaten'] : jewel ? ['Tarnished', 'Plain', 'Drowned', 'Salt-eaten'] : ['Worn', 'Patched', 'Drowned', 'Salt-eaten'])} ${noun}`;
  const item = { uid: uid++, rarity, ilvl, name, affixes, legendary }, jitter = 0.94 + rng() * 0.12;
  if (slot === 'weapon') { const b = WEAPONS[type]; return { ...item, slot, type, twist, damage: baseDamage(type, ilvl) * quality * jitter, aps: b.aps * (twist?.rate ?? 1), crit: b.crit }; }
  const { stat, at, grow } = def.base!, value = Math.max(1, Math.round(at * (1 + grow * (ilvl - 1)) * quality ** 2 * jitter));
  return { ...item, slot, material, base: { stat, value, text: statText(stat, value) } };
}

export function itemMods(i: Item): Mods {
  const m: Mods = {}, add = (k: StatKey, v: number) => { m[k] = Math.round(((m[k] ?? 0) + v) * 10) / 10; };
  if (i.slot !== 'weapon') add(i.base.stat, i.base.value);
  for (const a of i.affixes) if (a.stat !== 'skill') add(a.stat, a.value);
  if (i.legendary) for (const k in i.legendary.mods) add(k as StatKey, i.legendary.mods[k as StatKey]!);
  return m;
}

/** What the item gives besides weapon damage, one line each. */
export const bonuses = (i: Item): string[] => [...(i.slot === 'weapon' ? [] : [i.base.text]), ...i.affixes.map((a) => a.text)];

export const worn = (gear: Loadout): Item[] => GEAR_SLOTS.map((s) => gear[s]).filter((i): i is Item => !!i);
export const skillBonus = (gear: Loadout, id: string) => worn(gear).reduce((n, i) => n + i.affixes.reduce((k, a) => k + (a.skill === id ? a.value : 0), 0), 0);

/** The left click as this particular weapon makes it. */
export function attackOf(w: Weapon): WeaponBase & { mult: number; ailment?: Partial<Record<Ailment, number>> } {
  const t = w.twist;
  return { ...WEAPONS[w.type], ...(t ? { ...t.base, how: t.how } : {}), mult: t?.mult ?? 1, ailment: t?.ailment };
}

export function rollRelic(rng: Rng, counts: Record<string, number>, luck = 0, minRarity: RelicDef['rarity'] = 'magic'): RelicDef {
  const rank = { magic: 0, rare: 1, legendary: 2 };
  const q = 1 + luck / 100;
  const w = { magic: 60, rare: 30 * q, legendary: 7 * q };
  const open = (r: RelicDef) => rank[r.rarity] >= rank[minRarity] && (counts[r.id] ?? 0) < (r.max ?? 99) && !(r.id === 'rib' && counts.rib);
  const pool = RELICS.filter(open);
  const size = (r: RelicDef) => pool.filter((x) => x.rarity === r.rarity).length;
  return pickWeighted(rng, pool, (r) => w[r.rarity] / size(r));
}

export function relicMods(counts: Record<string, number>, into: import('./types').Stats) {
  for (const r of RELICS) if (counts[r.id]) addMods(into, r.mods, counts[r.id]);
}
