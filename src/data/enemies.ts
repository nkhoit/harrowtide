export type Brain = 'melee' | 'caster' | 'lunge' | 'burst' | 'pound' | 'boss';
export interface EnemyDef {
  id: string; model: string; name: string;
  hp: number; speed: number; dmg: number; r: number; xp: number; armour: number;
  brain: Brain; reach: number; windup: number; // seconds between attacks
  mass: number; mat: 'flesh' | 'bone' | 'plate'; scale: number; h: number;
  ghost?: boolean; cap: number;
}
const e = (id: string, model: string, name: string, hp: number, speed: number, dmg: number, r: number, xp: number, brain: Brain, reach: number, windup: number, mass: number, mat: EnemyDef['mat'], h: number, cap: number, extra: Partial<EnemyDef> = {}): EnemyDef =>
  ({ id, model, name, hp, speed, dmg, r, xp, brain, reach, windup, mass, mat, h, cap, armour: 0, scale: 1, ...extra });

export const ENEMIES: Record<string, EnemyDef> = Object.fromEntries([
  e('shambler', 'en_shambler', 'Drowned', 17, 2.2, 7, 0.45, 1, 'melee', 1.5, 1.5, 1, 'flesh', 1.2, 240),
  e('skeleton', 'en_skeleton', 'Barnacled Bones', 16, 3.1, 9, 0.42, 1, 'melee', 1.7, 1.4, 0.8, 'bone', 1.1, 200),
  e('crawler', 'en_crawler', 'Brinecrawler', 10, 3.9, 4, 0.42, 1, 'melee', 1.2, 1.1, 0.5, 'plate', 0.5, 200),
  e('ghoul', 'en_ghoul', 'Tide Ghoul', 34, 4.7, 11, 0.45, 2, 'melee', 1.5, 1.0, 0.9, 'flesh', 0.9, 160),
  e('hound', 'en_hound', 'Flayed Hound', 26, 5.4, 9, 0.5, 2, 'lunge', 3.6, 2.0, 0.8, 'flesh', 0.7, 120),
  e('cultist', 'en_cultist', 'Tidecaller', 32, 2.4, 10, 0.42, 3, 'caster', 11, 2.8, 0.9, 'flesh', 1.2, 22),
  e('bloater', 'en_bloater', 'Bloated One', 80, 1.9, 26, 0.7, 4, 'burst', 1.9, 1, 2.2, 'flesh', 1.2, 50),
  e('wraith', 'en_wraith', 'Shroud', 46, 3.8, 14, 0.45, 4, 'melee', 1.7, 1.3, 0.6, 'bone', 1.4, 80, { ghost: true }),
  e('knight', 'en_knight', 'Drowned Knight', 135, 2.7, 22, 0.55, 8, 'melee', 2.3, 1.8, 2.5, 'plate', 1.4, 70, { armour: 30 }),
  e('brute', 'en_brute', 'Harbour Brute', 210, 2.5, 30, 0.95, 11, 'pound', 2.9, 2.6, 5, 'flesh', 1.8, 36),
  e('warden', 'boss_warden', 'The Gibbet Warden', 7000, 3.0, 48, 1.3, 200, 'boss', 5, 2.2, 60, 'flesh', 2.4, 2),
  e('brine', 'boss_brine', 'Mother Brine', 48000, 2.6, 88, 1.1, 700, 'boss', 9, 2.0, 60, 'flesh', 2.4, 2),
  e('king', 'boss_king', 'The Harrow King', 350000, 3.2, 135, 1.5, 0, 'boss', 6, 1.8, 90, 'plate', 2.8, 2),
].map((d) => [d.id, d]));

export interface EliteMod { id: string; name: string; color: [number, number, number] }
export const ELITE_MODS: EliteMod[] = [
  { id: 'swift', name: 'Swift', color: [0.5, 1.3, 1.2] },
  { id: 'molten', name: 'Molten', color: [1.6, 0.55, 0.12] },
  { id: 'iron', name: 'Ironhide', color: [0.9, 0.95, 1.1] },
  { id: 'rime', name: 'Rimebound', color: [0.3, 0.8, 1.6] },
  { id: 'brood', name: 'Broodmother', color: [0.6, 1.4, 0.3] },
];

/** What rises, and when. Weights apply from `t` (minutes) until the next entry. */
export const TIMELINE: { t: number; mix: Record<string, number> }[] = [
  { t: 0, mix: { shambler: 10 } },
  { t: 0.6, mix: { shambler: 8, skeleton: 4 } },
  { t: 1.5, mix: { shambler: 6, skeleton: 5, crawler: 6 } },
  { t: 2.5, mix: { shambler: 6, skeleton: 5, hound: 3, cultist: 1.2 } },
  { t: 4, mix: { shambler: 4, skeleton: 6, ghoul: 4, cultist: 1.2, brute: 0.5 } },
  { t: 5.2, mix: { crawler: 8, ghoul: 4, hound: 3, bloater: 1.4, cultist: 1 } },
  { t: 6.5, mix: { skeleton: 7, wraith: 3, knight: 1.2, cultist: 1.4, brute: 0.6 } },
  { t: 8, mix: { shambler: 7, ghoul: 6, bloater: 1.6, knight: 1.6, hound: 3 } },
  { t: 9.3, mix: { crawler: 7, wraith: 4, knight: 2, brute: 1.2, cultist: 1.5 } },
  { t: 10.5, mix: { shambler: 4, skeleton: 5, ghoul: 6, hound: 3, wraith: 3, knight: 2.2, brute: 1.2, bloater: 1.4, cultist: 1.5 } },
];
export const BOSS_AT: { t: number; id: string }[] = [{ t: 4, id: 'warden' }, { t: 8, id: 'brine' }, { t: 12, id: 'king' }];

export const hpScale = (min: number) => 1 + 0.24 * min + 0.1 * min * min + 0.022 * min ** 3;
export const dmgScale = (min: number) => 1 + 0.09 * min + 0.048 * min * min;
export const crowdTarget = (min: number) => Math.min(340, 24 + 21 * min + 1.1 * min * min);
export const itemLevel = (min: number) => 1 + min * 2.1;
