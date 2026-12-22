import type { ClassId, Elem, Mods, StatKey, Tag } from '../game/types';

export type WeaponType = 'sword' | 'axe' | 'hammer' | 'staff' | 'wand' | 'sceptre' | 'claw' | 'quarterstaff' | 'spear' | 'bow' | 'crossbow' | 'dagger';
export type Pattern = 'arc' | 'slam' | 'line' | 'bolt' | 'twin' | 'chain' | 'arrow' | 'scatter';

export interface WeaponBase {
  name: string;
  classes: ClassId[];
  dmg: number; aps: number; crit: number;
  pattern: Pattern;
  range: number;
  arc: number; // half angle in radians, or blast radius
  elem: Elem;
  tags: Tag[];
  stance: 'one' | 'two' | 'bow';
  hold: 'right' | 'left' | 'both';
  anims: string[];
  weight: number; // 0..1, drives hit-stop, shake and knockback
  how: string;
}

export const WEAPONS: Record<WeaponType, WeaponBase> = {
  sword: { name: 'Sword', classes: ['warrior', 'thief'], dmg: 13, aps: 1.6, crit: 6, pattern: 'arc', range: 2.9, arc: 1.1, elem: 'phys', tags: ['melee', 'phys'], stance: 'one', hold: 'right', anims: ['slash_a', 'slash_b', 'slash_c'], weight: 0.45, how: 'Quick alternating slashes' },
  axe: { name: 'Greataxe', classes: ['warrior'], dmg: 21, aps: 1.1, crit: 6, pattern: 'arc', range: 3.4, arc: 1.5, elem: 'phys', tags: ['melee', 'phys'], stance: 'two', hold: 'right', anims: ['heavy_a', 'heavy_b'], weight: 0.75, how: 'Slow, wide cleaves' },
  hammer: { name: 'Warhammer', classes: ['warrior'], dmg: 28, aps: 0.9, crit: 5, pattern: 'slam', range: 2.4, arc: 2.5, elem: 'phys', tags: ['melee', 'area', 'phys'], stance: 'two', hold: 'right', anims: ['slam'], weight: 1, how: 'Ground slams that stagger' },
  staff: { name: 'Staff', classes: ['wizard'], dmg: 16, aps: 1.15, crit: 6, pattern: 'bolt', range: 14, arc: 1.7, elem: 'fire', tags: ['projectile', 'area', 'spell', 'fire'], stance: 'one', hold: 'right', anims: ['cast_a'], weight: 0.5, how: 'Bolts that explode' },
  wand: { name: 'Wand', classes: ['wizard'], dmg: 8.5, aps: 1.9, crit: 9, pattern: 'twin', range: 13, arc: 0, elem: 'cold', tags: ['projectile', 'spell', 'cold'], stance: 'one', hold: 'right', anims: ['cast_a'], weight: 0.2, how: 'Pairs of seeking ice darts' },
  sceptre: { name: 'Sceptre', classes: ['wizard'], dmg: 15, aps: 1.25, crit: 7, pattern: 'chain', range: 9, arc: 3, elem: 'lightning', tags: ['spell', 'lightning'], stance: 'one', hold: 'right', anims: ['cast_a'], weight: 0.4, how: 'Lightning that chains to three' },
  claw: { name: 'Claws', classes: ['monk', 'thief'], dmg: 9, aps: 2.7, crit: 9, pattern: 'arc', range: 2.5, arc: 0.95, elem: 'phys', tags: ['melee', 'phys'], stance: 'one', hold: 'both', anims: ['hook_a', 'hook_b'], weight: 0.3, how: 'A flurry of rakes' },
  quarterstaff: { name: 'Quarterstaff', classes: ['monk'], dmg: 14, aps: 1.6, crit: 6, pattern: 'arc', range: 3.5, arc: 1.7, elem: 'phys', tags: ['melee', 'phys'], stance: 'two', hold: 'right', anims: ['heavy_a', 'heavy_b'], weight: 0.55, how: 'Long, wide sweeps' },
  spear: { name: 'Spear', classes: ['monk', 'hunter'], dmg: 16, aps: 1.5, crit: 7, pattern: 'line', range: 5, arc: 0.7, elem: 'phys', tags: ['melee', 'phys'], stance: 'two', hold: 'right', anims: ['thrust'], weight: 0.5, how: 'Thrusts that skewer a line' },
  bow: { name: 'Bow', classes: ['hunter'], dmg: 14, aps: 1.7, crit: 7, pattern: 'arrow', range: 18, arc: 1, elem: 'phys', tags: ['projectile', 'phys'], stance: 'bow', hold: 'left', anims: ['shoot'], weight: 0.35, how: 'Piercing arrows' },
  crossbow: { name: 'Crossbow', classes: ['hunter'], dmg: 7.5, aps: 1.15, crit: 7, pattern: 'scatter', range: 9, arc: 5, elem: 'phys', tags: ['projectile', 'phys'], stance: 'two', hold: 'right', anims: ['xbow'], weight: 0.6, how: 'A close-range spread of bolts' },
  dagger: { name: 'Daggers', classes: ['thief'], dmg: 8.5, aps: 2.8, crit: 13, pattern: 'arc', range: 2.3, arc: 0.85, elem: 'phys', tags: ['melee', 'phys'], stance: 'one', hold: 'both', anims: ['stab_a', 'stab_b'], weight: 0.25, how: 'Rapid stabs, deadly crits' },
};
export const WEAPON_TYPES = Object.keys(WEAPONS) as WeaponType[];
export const STARTER: Record<ClassId, WeaponType> = { warrior: 'sword', wizard: 'staff', monk: 'claw', hunter: 'bow', thief: 'dagger' };

export interface AffixDef { id: string; stat: StatKey | 'skill'; lo: number; hi: number; w: number; text: string; name: string; tag?: Tag; extra?: Mods }
const a = (id: string, stat: AffixDef['stat'], lo: number, hi: number, w: number, text: string, name: string, tag?: Tag): AffixDef => ({ id, stat, lo, hi, w, text, name, tag });

/** `#` is replaced by the rolled value. `tag` limits an affix to classes whose skills can use it. */
export const AFFIXES: AffixDef[] = [
  a('dmg', 'dmg', 8, 45, 10, '+#% damage', 'Cruel'),
  a('aspd', 'aspd', 5, 24, 9, '+#% attack and cast speed', 'Restless'),
  a('crit', 'crit', 3, 14, 9, '+#% critical chance', 'Keen'),
  a('critMult', 'critMult', 15, 70, 8, '+#% critical damage', 'Merciless'),
  a('cdr', 'cdr', 5, 24, 8, '+#% cooldown recovery', 'Tireless'),
  a('aoe', 'aoe', 6, 30, 7, '+#% area of effect', 'Vast'),
  a('proj', 'proj', 1, 1.9, 2, '+# projectiles', 'Splitting', 'projectile'),
  a('leech', 'leech', 0.4, 1.6, 5, '#% of damage leeched as life', 'Thirsting'),
  a('onKill', 'onKill', 1, 5, 5, '+# life per kill', 'Gorging'),
  a('life', 'life', 8, 35, 6, '+#% maximum life', 'Stout'),
  a('move', 'move', 4, 12, 5, '+#% movement speed', 'Fleet'),
  a('fire', 'fire', 12, 55, 4, '+#% fire damage', 'Burning', 'fire'),
  a('cold', 'cold', 12, 55, 4, '+#% cold damage', 'Frozen', 'cold'),
  a('lightning', 'lightning', 12, 55, 4, '+#% lightning damage', 'Crackling', 'lightning'),
  a('poison', 'poison', 12, 60, 4, '+#% poison damage', 'Festering', 'poison'),
  a('melee', 'melee', 12, 50, 4, '+#% melee damage', 'Butcher\u2019s', 'melee'),
  a('projectile', 'projectile', 12, 50, 4, '+#% projectile damage', 'Fletcher\u2019s', 'projectile'),
  a('area', 'area', 12, 50, 4, '+#% area damage', 'Ruinous', 'area'),
  a('summon', 'summon', 15, 70, 3, '+#% summon damage', 'Beckoning', 'summon'),
  a('cBleed', 'cBleed', 10, 40, 4, '+#% chance to bleed', 'Serrated'),
  a('cIgnite', 'cIgnite', 10, 40, 4, '+#% chance to ignite', 'Smouldering'),
  a('cChill', 'cChill', 10, 40, 4, '+#% chance to chill', 'Biting'),
  a('cShock', 'cShock', 10, 40, 4, '+#% chance to shock', 'Humming'),
  a('cPoison', 'cPoison', 10, 40, 4, '+#% chance to poison', 'Venomous'),
  a('ailment', 'ailment', 15, 60, 4, '+#% bleed, ignite and poison damage', 'Lingering'),
  a('skill', 'skill', 1, 2.6, 6, '+# to {skill}', 'Schooled'),
  a('allSkills', 'allSkills', 1, 1, 1, '+# to all skills', 'Ordained'),
];

export interface Legendary { id: string; name: string; cls: ClassId; types: WeaponType[]; skill: string; text: string; flavour: string; mods: Mods }
export const LEGENDARIES: Legendary[] = [
  { id: 'gulls', name: "The Gull's Due", cls: 'warrior', types: ['axe'], skill: 'gyre', text: 'Gyre Axe throws two more axes, and they cut 40% wider', flavour: 'They come back. They always come back.', mods: { projectile: 40 } },
  { id: 'oath', name: 'Oathbreaker', cls: 'warrior', types: ['hammer'], skill: 'quake', text: 'Earthbreaker splits the ground in eight directions', flavour: 'He swore on the ground. The ground remembered.', mods: { area: 40 } },
  { id: 'hurricane', name: 'Hurricane Maw', cls: 'warrior', types: ['axe', 'sword'], skill: 'ironstorm', text: 'Ironstorm gains 12% more damage each second it spins, up to 120%, and never slows you', flavour: 'Keep turning.', mods: { melee: 30 } },
  { id: 'tithe', name: 'Cinder-Tithe', cls: 'warrior', types: ['sword', 'hammer'], skill: 'reave', text: 'Reave also hurls three Cinderfall stones', flavour: 'One coal in ten belongs to the Abbey.', mods: { fire: 40, cIgnite: 20 } },
  { id: 'drowned', name: 'Candle for the Drowned', cls: 'wizard', types: ['staff'], skill: 'pyre', text: 'Pyre Bolt explosions split into three smaller bolts', flavour: 'Lit once a year. Never put out.', mods: { fire: 40 } },
  { id: 'frostjaw', name: 'Old Frostjaw', cls: 'wizard', types: ['sceptre', 'wand'], skill: 'winter', text: 'Frozen enemies shatter when killed, dealing 25% of their life to others', flavour: 'It has not finished chewing.', mods: { cold: 40, cChill: 25 } },
  { id: 'liar', name: "The Liar's Rod", cls: 'wizard', types: ['wand', 'sceptre'], skill: 'forked', text: 'Forked Tongue chains five more times and can strike the same enemy again', flavour: 'Say it twice and it is true.', mods: { lightning: 40, cShock: 20 } },
  { id: 'sermon', name: 'Starfall Sermon', cls: 'wizard', types: ['staff', 'sceptre'], skill: 'star', text: 'Falling Star brings four lesser stars with it', flavour: 'The congregation looked up.', mods: { area: 40 } },
  { id: 'toll', name: 'Tollkeeper', cls: 'monk', types: ['quarterstaff'], skill: 'bell', text: 'Temple Bell also tolls whenever you strike with your weapon', flavour: 'Pay in noise.', mods: { area: 40 } },
  { id: 'thousandth', name: 'The Thousandth Fist', cls: 'monk', types: ['claw'], skill: 'fists', text: 'Each blow of Hundred Fists has a 20% chance to release a Thunder Palm', flavour: 'Nine hundred and ninety-nine were practice.', mods: { melee: 30, lightning: 30 } },
  { id: 'heaven', name: 'Open Wound of Heaven', cls: 'monk', types: ['claw', 'spear', 'quarterstaff'], skill: 'rupture', text: 'Rupturing Palm explosions mark everything they hit', flavour: 'Let it spread.', mods: { area: 30, crit: 5 } },
  { id: 'winterwalk', name: 'Winterwalk', cls: 'monk', types: ['spear', 'quarterstaff'], skill: 'glacial', text: 'Glacial Step recovers twice as fast and leaves twice the crystals', flavour: 'No prints. Only splinters.', mods: { cold: 40, move: 10 } },
  { id: 'mother', name: 'Mother of Arrows', cls: 'hunter', types: ['bow'], skill: 'volley', text: 'Split Volley fires in every direction with double the arrows', flavour: 'She had so many. She loved them all.', mods: { projectile: 30 } },
  { id: 'bastard', name: 'Bastard Siege', cls: 'hunter', types: ['crossbow'], skill: 'siege', text: 'One more Siege Engine, and their bolts explode', flavour: 'Illegitimate. Effective.', mods: { summon: 40, projectile: 20 } },
  { id: 'packrib', name: "Packleader's Rib", cls: 'hunter', types: ['spear', 'bow'], skill: 'pack', text: 'The Pack gains two wolves, and wolves bite twice', flavour: 'Gnawed, but gently.', mods: { summon: 50 } },
  { id: 'harvest', name: 'Black Harvest', cls: 'hunter', types: ['bow', 'crossbow'], skill: 'rain', text: 'Black Rain follows you and lasts twice as long', flavour: 'Reap where you stand.', mods: { projectile: 30, cBleed: 20 } },
  { id: 'pallbearer', name: 'Pallbearer', cls: 'thief', types: ['dagger', 'sword'], skill: 'step', text: 'Shadowstep strikes four more enemies, and each kill has a 35% chance to reset it', flavour: 'Six to carry. One to walk behind.', mods: { melee: 30, crit: 5 } },
  { id: 'kiss', name: "Widowmaker's Kiss", cls: 'thief', types: ['claw', 'dagger'], skill: 'blight', text: 'Poisoned enemies burst when they die, spreading their poison', flavour: 'Sealed.', mods: { poison: 50, cPoison: 30 } },
  { id: 'edge', name: 'Hundred-Edge', cls: 'thief', types: ['dagger', 'claw'], skill: 'knives', text: 'Fan of Knives returns to your hand, cutting again', flavour: 'Count them. Count them again.', mods: { projectile: 40 } },
  { id: 'second', name: 'The Second Shadow', cls: 'thief', types: ['sword', 'dagger'], skill: 'double', text: 'One more Hollow Double, and each throws a Fan of Knives as it bursts', flavour: 'Yours is the other one.', mods: { area: 30, summon: 30 } },
];

export interface RelicDef { id: string; name: string; rarity: 'magic' | 'rare' | 'legendary'; mods: Mods; text: string; max?: number }
/** Relics stack. Effects that are not plain stats are looked up by id where they happen. */
export const RELICS: RelicDef[] = [
  { id: 'whetstone', name: 'Whetstone Fang', rarity: 'magic', mods: { dmg: 14 }, text: '+14% damage' },
  { id: 'sinew', name: 'Quickening Sinew', rarity: 'magic', mods: { aspd: 9 }, text: '+9% attack and cast speed' },
  { id: 'lens', name: "Widow's Lens", rarity: 'magic', mods: { crit: 6 }, text: '+6% critical chance' },
  { id: 'thumb', name: "Hangman's Thumb", rarity: 'magic', mods: { critMult: 28 }, text: '+28% critical damage' },
  { id: 'soles', name: "Pilgrim's Soles", rarity: 'magic', mods: { move: 7 }, text: '+7% movement speed', max: 5 },
  { id: 'glass', name: 'Tideglass', rarity: 'magic', mods: { cdr: 10 }, text: '+10% cooldown recovery' },
  { id: 'knuckle', name: "Giant's Knuckle", rarity: 'magic', mods: { aoe: 12 }, text: '+12% area of effect' },
  { id: 'lodestone', name: 'Lodestone', rarity: 'magic', mods: { pickup: 45, xp: 6 }, text: '+45% pickup radius, +6% experience', max: 5 },
  { id: 'skull', name: "Scholar's Skull", rarity: 'magic', mods: { xp: 12 }, text: '+12% experience', max: 5 },
  { id: 'plate', name: 'Barnacled Boss', rarity: 'magic', mods: { armour: 14, life: 6 }, text: '+14 armour, +6% maximum life' },
  { id: 'leech', name: 'Leechstone', rarity: 'rare', mods: { leech: 0.7 }, text: '0.7% of damage leeched as life' },
  { id: 'cinder', name: 'Cinder Heart', rarity: 'rare', mods: { cIgnite: 14, ailment: 15 }, text: 'Hits have +14% chance to ignite; +15% ailment damage' },
  { id: 'locket', name: 'Frozen Locket', rarity: 'rare', mods: { cChill: 18 }, text: '+18% chance to chill. Chilled enemies can freeze' },
  { id: 'nail', name: 'Storm Nail', rarity: 'rare', mods: {}, text: 'Every 14th hit calls lightning onto the enemy' },
  { id: 'candle', name: 'Corpse Candle', rarity: 'rare', mods: {}, text: 'Kills have a 9% chance to explode' },
  { id: 'die', name: 'Loaded Die', rarity: 'rare', mods: { luck: 22 }, text: '+22% luck: better and more frequent drops' },
  { id: 'idol', name: "Berserker's Idol", rarity: 'rare', mods: {}, text: 'Up to +35% damage the lower your life' },
  { id: 'chalice', name: 'Blood Chalice', rarity: 'rare', mods: { onKill: 1.5, life: 8 }, text: '+1.5 life per kill, +8% maximum life' },
  { id: 'drum', name: 'Skin Drum', rarity: 'rare', mods: {}, text: 'Kills grant 1% attack and move speed for 4s, up to 20%' },
  { id: 'ledger', name: 'Bone Ledger', rarity: 'rare', mods: {}, text: '+1% damage for every 50 enemies you have killed this run' },
  { id: 'prism', name: 'Splitting Prism', rarity: 'legendary', mods: { proj: 1 }, text: '+1 projectile', max: 4 },
  { id: 'twin', name: 'Twin-Faced Idol', rarity: 'legendary', mods: { echo: 16 }, text: 'Skills have a 16% chance to repeat', max: 4 },
  { id: 'blackcandle', name: 'Black Candle', rarity: 'legendary', mods: {}, text: 'Enemies with three or more ailments take 45% more damage' },
  { id: 'rib', name: "Saint's Rib", rarity: 'legendary', mods: { life: 10 }, text: 'When you would die, rise again. Consumed on use' },
];
export const RELIC: Record<string, RelicDef> = Object.fromEntries(RELICS.map((r) => [r.id, r]));
