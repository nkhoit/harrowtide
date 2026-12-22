import { AFFIXES, LEGENDARIES, RELICS, WEAPONS, WEAPON_TYPES, type AffixDef, type Legendary, type RelicDef, type WeaponType } from '../data/items';
import { SKILL, classSkills } from '../data/skills';
import { addMods, pickWeighted, type ClassId, type Mods, type Rarity, type Rng, type StatKey } from './types';

export interface RolledAffix { id: string; stat: AffixDef['stat']; value: number; text: string; skill?: string }
export interface Weapon {
  uid: number;
  type: WeaponType;
  rarity: Rarity;
  ilvl: number;
  name: string;
  damage: number;
  aps: number;
  crit: number;
  affixes: RolledAffix[];
  legendary?: Legendary;
}

let uid = 1;
export const AFFIX_COUNT: Record<Rarity, [number, number]> = { common: [0, 0], magic: [1, 2], rare: [3, 4], legendary: [3, 4] };
const SUFFIX = ['of the Shallows', 'of Low Water', 'of the Bell', 'of the Gallows', 'of Rust', 'of the Long Night', 'of Silt', 'of the Ninth Wave', 'of the Hollow', 'of Salt'];
const GRIM = ['Wreck', 'Grief', 'Dirge', 'Carrion', 'Bracken', 'Widow', 'Gore', 'Marrow', 'Storm', 'Grave', 'Raven', 'Pale'];
const TAIL = ['song', 'bite', 'mark', 'thorn', 'cry', 'spite', 'wake', 'edge', 'bane', 'call', 'tooth', 'knell'];

export const usableTypes = (cls: ClassId) => WEAPON_TYPES.filter((t) => WEAPONS[t].classes.includes(cls));

/** Tags any of the class's skills or weapons can benefit from, so drops never roll dead stats. */
export function classTags(cls: ClassId): Set<string> {
  const s = new Set<string>();
  for (const k of classSkills(cls)) for (const t of k.tags) s.add(t);
  for (const w of usableTypes(cls)) for (const t of WEAPONS[w].tags) s.add(t);
  return s;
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

export function rollAffixes(rng: Rng, n: number, ilvl: number, cls: ClassId, owned: readonly string[], rarity: Rarity): RolledAffix[] {
  const tags = classTags(cls);
  const pool = AFFIXES.filter((a) => !a.tag || tags.has(a.tag));
  const out: RolledAffix[] = [];
  const reach = 0.3 + 0.7 * Math.min(1, ilvl / 26);
  const bonus = rarity === 'legendary' ? 1.25 : rarity === 'rare' ? 1.1 : 1;
  while (out.length < n && pool.length) {
    const a = pickWeighted(rng, pool, (x) => x.w);
    pool.splice(pool.indexOf(a), 1);
    let v = a.lo + (a.hi - a.lo) * reach * (0.35 + 0.65 * rng());
    if (a.stat !== 'proj' && a.stat !== 'skill' && a.stat !== 'allSkills') v *= bonus;
    const value = a.hi < 2.7 && a.stat !== 'leech' ? Math.max(1, Math.floor(v)) : a.stat === 'leech' ? Math.round(v * 10) / 10 : Math.round(v);
    let text = a.text.replace('#', String(value));
    let skill: string | undefined;
    if (a.stat === 'skill') {
      // Two in three aim at something the player already uses.
      const mine = owned.length && rng() < 0.67 ? owned : classSkills(cls).map((s) => s.id);
      skill = mine[Math.floor(rng() * mine.length)];
      text = text.replace('{skill}', SKILL[skill].name);
    }
    if (a.stat === 'proj' && value === 1) text = '+1 projectile';
    out.push({ id: a.id, stat: a.stat, value, text, skill });
  }
  return out;
}

export function baseDamage(type: WeaponType, ilvl: number) {
  return WEAPONS[type].dmg * (1 + 0.13 * (ilvl - 1) + 0.0022 * (ilvl - 1) ** 2);
}

export function rollWeapon(rng: Rng, cls: ClassId, ilvl: number, rarity: Rarity, owned: readonly string[] = [], type?: WeaponType): Weapon {
  let legendary: Legendary | undefined;
  if (rarity === 'legendary') {
    const pool = LEGENDARIES.filter((l) => l.cls === cls && (!type || l.types.includes(type)));
    // Favour powers for skills already on the hotbar: that is the moment a run comes together.
    if (pool.length) legendary = pickWeighted(rng, pool, (l) => (owned.includes(l.skill) ? 4 : 1));
    else rarity = 'rare';
  }
  const types = legendary ? legendary.types.filter((t) => WEAPONS[t].classes.includes(cls)) : usableTypes(cls);
  const t = type ?? types[Math.floor(rng() * types.length)];
  const b = WEAPONS[t];
  const [lo, hi] = AFFIX_COUNT[rarity];
  const affixes = rollAffixes(rng, lo + Math.floor(rng() * (hi - lo + 1)), ilvl, cls, owned, rarity);
  const quality = { common: 1, magic: 1.06, rare: 1.14, legendary: 1.28 }[rarity];
  const pickOf = (x: string[]) => x[Math.floor(rng() * x.length)];
  const name = legendary ? legendary.name
    : rarity === 'rare' ? `${pickOf(GRIM)}${pickOf(TAIL)}`
    : rarity === 'magic' ? `${AFFIXES.find((a) => a.id === affixes[0].id)!.name} ${b.name}${affixes.length > 1 ? ' ' + pickOf(SUFFIX) : ''}`
    : `${pickOf(['Rusted', 'Worn', 'Notched', 'Salt-eaten'])} ${b.name}`;
  return {
    uid: uid++, type: t, rarity, ilvl, name, affixes, legendary,
    damage: baseDamage(t, ilvl) * quality * (0.94 + rng() * 0.12),
    aps: b.aps, crit: b.crit,
  };
}

export function weaponMods(w: Weapon): Mods {
  const m: Mods = {};
  for (const a of w.affixes) if (a.stat !== 'skill') m[a.stat as StatKey] = (m[a.stat as StatKey] ?? 0) + a.value;
  if (w.legendary) for (const k in w.legendary.mods) m[k as StatKey] = (m[k as StatKey] ?? 0) + w.legendary.mods[k as StatKey]!;
  return m;
}

export const skillBonus = (w: Weapon | null, id: string) =>
  w ? w.affixes.reduce((n, a) => n + (a.stat === 'skill' && a.skill === id ? a.value : 0), 0) : 0;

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
