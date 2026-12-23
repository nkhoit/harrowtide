import { MAX_LEVEL, SKILL, classSkills } from '../data/skills';
import type { ClassId, Mods, Rng } from './types';
import { pickWeighted } from './types';

export const SLOTS = ['RMB', 'MMB', 'Q', 'E', 'R', 'T', 'F'] as const;
export type SlotKey = (typeof SLOTS)[number];

/** The hotbar: which skill sits on which key, and how far each has been levelled. */
export class Hotbar {
  slots: (string | null)[] = SLOTS.map(() => null);
  levels: Record<string, number> = {};

  get owned(): string[] { return this.slots.filter((s): s is string => !!s); }
  get full() { return this.slots.every(Boolean); }

  /** Learn a new skill into the next free slot, or level an owned one. Returns the slot, or -1 if it cannot be taken. */
  take(id: string): number {
    const at = this.slots.indexOf(id);
    if (at >= 0) {
      if (this.levels[id] >= MAX_LEVEL) return -1;
      this.levels[id]++;
      return at;
    }
    const free = this.slots.indexOf(null);
    if (free < 0) return -1;
    this.slots[free] = id;
    this.levels[id] = 1;
    return free;
  }

  swap(a: number, b: number) {
    if (a === b || !(a in this.slots) || !(b in this.slots)) return;
    [this.slots[a], this.slots[b]] = [this.slots[b], this.slots[a]];
  }
}

export interface Boon { id: string; name: string; text: string; mods: Mods }
/** Only offered once there is nothing left to learn or level. */
export const BOONS: Boon[] = [
  { id: 'boon_dmg', name: 'Spite', text: '+8% damage', mods: { dmg: 8 } },
  { id: 'boon_life', name: 'Stubbornness', text: '+10% maximum life', mods: { life: 10 } },
  { id: 'boon_aspd', name: 'Haste', text: '+5% attack and cast speed', mods: { aspd: 5 } },
];

export type Offer = { kind: 'new' | 'up'; id: string; level: number } | { kind: 'boon'; boon: Boon };

export function rollOffers(rng: Rng, cls: ClassId, bar: Hotbar, opts: { count?: number; banished?: ReadonlySet<string>; favour?: ReadonlySet<string> } = {}): Offer[] {
  const { count = 3, banished, favour } = opts;
  const pool = classSkills(cls).filter((s) => {
    const l = bar.levels[s.id];
    if (l) return l < MAX_LEVEL;
    return !bar.full && !banished?.has(s.id);
  }).map((s) => s.id);
  // Early on new skills dominate; as the bar fills, upgrades take over.
  const empty = bar.slots.filter((s) => !s).length;
  const weight = (id: string) => (bar.levels[id] ? 1 : 0.55 + empty * 0.22) * (favour?.has(id) ? 3 : 1);
  const out: Offer[] = [];
  while (out.length < count && pool.length) {
    const id = pickWeighted(rng, pool, weight);
    pool.splice(pool.indexOf(id), 1);
    const l = bar.levels[id] ?? 0;
    out.push({ kind: l ? 'up' : 'new', id, level: l + 1 });
  }
  for (const boon of BOONS) if (out.length < count) out.push({ kind: 'boon', boon });
  return out;
}

/** What the next level of a skill adds. `level` counts levels from gear, because those are what the upgrade builds on. */
export const nextText = (id: string, level: number) => (level < MAX_LEVEL ? SKILL[id].up[level - 1].t : '+18% damage');

/** Experience from one level to the next. The first comes within seconds; the 3 sets the pace of the rest. */
export const xpForLevel = (level: number) => 4 + 3 * level ** 2;
