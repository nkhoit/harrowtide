import type { Ailment, ClassId, Elem, Mods, StatKey, Tag } from '../game/types';

// ------------------------------------------------------------------ weapons
export type WeaponType = 'sword' | 'staff' | 'claw' | 'bow' | 'dagger';
export type Pattern = 'arc' | 'slam' | 'line' | 'bolt' | 'twin' | 'chain' | 'arrow' | 'scatter' | 'fling';

export interface WeaponBase {
  name: string;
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
  sword: { name: 'Sword', dmg: 13, aps: 1.6, crit: 6, pattern: 'arc', range: 2.9, arc: 1.1, elem: 'phys', tags: ['melee', 'phys'], stance: 'one', hold: 'right', anims: ['slash_a', 'slash_b', 'slash_c'], weight: 0.45, how: 'Quick alternating slashes' },
  staff: { name: 'Staff', dmg: 16, aps: 1.15, crit: 6, pattern: 'bolt', range: 14, arc: 1.7, elem: 'fire', tags: ['projectile', 'area', 'spell', 'fire'], stance: 'one', hold: 'right', anims: ['cast_a', 'cast_c'], weight: 0.5, how: 'Bolts that explode' },
  claw: { name: 'Claws', dmg: 9, aps: 2.7, crit: 9, pattern: 'arc', range: 2.5, arc: 0.95, elem: 'phys', tags: ['melee', 'phys'], stance: 'one', hold: 'both', anims: ['hook_a', 'hook_b', 'hook_c', 'hook_d'], weight: 0.3, how: 'A flurry of rakes' },
  bow: { name: 'Bow', dmg: 14, aps: 1.7, crit: 7, pattern: 'arrow', range: 18, arc: 1, elem: 'phys', tags: ['projectile', 'phys'], stance: 'bow', hold: 'left', anims: ['shoot'], weight: 0.35, how: 'Piercing arrows' },
  dagger: { name: 'Daggers', dmg: 8.5, aps: 2.8, crit: 13, pattern: 'arc', range: 2.3, arc: 0.85, elem: 'phys', tags: ['melee', 'phys'], stance: 'one', hold: 'both', anims: ['stab_a', 'stab_b', 'stab_c', 'stab_d'], weight: 0.25, how: 'Rapid stabs, deadly crits' },
};
/** A class keeps one weapon type for the whole run: its skills are animated around it. */
export const CLASS_WEAPON: Record<ClassId, WeaponType> = { warrior: 'sword', wizard: 'staff', monk: 'claw', hunter: 'bow', thief: 'dagger' };

/**
 * A twist changes what the left click does and nothing else: skills still read the weapon's own damage.
 * `mult` scales each hit and `rate` the attack speed.
 */
export interface Twist { id: string; type: WeaponType; name: string; how: string; mult: number; rate: number; base: Partial<Pick<WeaponBase, 'pattern' | 'range' | 'arc' | 'elem' | 'tags' | 'weight'>>; ailment?: Partial<Record<Ailment, number>> }
export const TWISTS: Twist[] = [
  { id: 'reaping', type: 'sword', name: 'Reaping', how: 'Wide sweeps that reach further', mult: 1, rate: 0.95, base: { range: 3.6, arc: 1.7, weight: 0.6 } },
  { id: 'quaking', type: 'sword', name: 'Quaking', how: 'Slow blows that break the ground and stagger', mult: 1.4, rate: 0.7, base: { pattern: 'slam', range: 2.4, arc: 2.5, tags: ['melee', 'area', 'phys'], weight: 1 } },
  { id: 'cinder', type: 'sword', name: 'Cinder-edged', how: 'Slashes of fire that ignite', mult: 1, rate: 1, base: { elem: 'fire', tags: ['melee', 'fire'] }, ailment: { ignite: 35 } },
  { id: 'rimed', type: 'staff', name: 'Rimed', how: 'Fast pairs of seeking, piercing ice darts', mult: 0.55, rate: 1.6, base: { pattern: 'twin', arc: 0, elem: 'cold', tags: ['projectile', 'spell', 'cold'], weight: 0.2 }, ailment: { chill: 15 } },
  { id: 'thundering', type: 'staff', name: 'Thundering', how: 'Lightning that chains to three', mult: 1.15, rate: 1.08, base: { pattern: 'chain', range: 9, arc: 3, elem: 'lightning', tags: ['spell', 'lightning'], weight: 0.4 }, ailment: { shock: 15 } },
  { id: 'longarmed', type: 'claw', name: 'Long-armed', how: 'Wide rakes that reach further', mult: 0.9, rate: 1, base: { range: 3.5, arc: 1.7, weight: 0.4 } },
  { id: 'skewering', type: 'claw', name: 'Skewering', how: 'Thrusts that skewer a line', mult: 0.9, rate: 1, base: { pattern: 'line', range: 5, arc: 0.7 } },
  { id: 'stormbound', type: 'claw', name: 'Stormbound', how: 'Rakes of lightning that shock', mult: 1, rate: 1, base: { elem: 'lightning', tags: ['melee', 'lightning'] }, ailment: { shock: 25 } },
  { id: 'splintering', type: 'bow', name: 'Splintering', how: 'A close-range spread of five arrows', mult: 0.42, rate: 0.85, base: { pattern: 'scatter', range: 9, arc: 5, weight: 0.6 } },
  { id: 'bursting', type: 'bow', name: 'Bursting', how: 'Arrows that burst into flame', mult: 0.9, rate: 0.95, base: { pattern: 'bolt', arc: 1.7, elem: 'fire', tags: ['projectile', 'area', 'fire'] }, ailment: { ignite: 25 } },
  { id: 'flying', type: 'dagger', name: 'Flying', how: 'Stabs that also throw a knife', mult: 0.85, rate: 1, base: { pattern: 'fling' } },
  { id: 'weeping', type: 'dagger', name: 'Weeping', how: 'Stabs of venom that poison', mult: 0.85, rate: 1, base: { elem: 'poison', tags: ['melee', 'poison'] }, ailment: { poison: 60 } },
];

// ------------------------------------------------------------------ slots
export type GearSlot = 'weapon' | 'helmet' | 'body' | 'gloves' | 'boots' | 'amulet' | 'ring';
export type Material = 'plate' | 'cloth' | 'leather';
export const MATERIAL: Record<ClassId, Material> = { warrior: 'plate', wizard: 'cloth', monk: 'cloth', hunter: 'leather', thief: 'leather' };

export interface SlotDef {
  name: string;
  about: string;
  noun: string | Record<Material, string>;
  /** What even a common piece gives: value at item level 1, and growth per level. Weapons have damage instead. */
  base?: { stat: StatKey; at: number; grow: number };
  scale: number; // size of its affixes next to a weapon's
  rolls: Record<string, number>; // affix id -> weight. Nothing else can appear here
}
export const GEAR: Record<GearSlot, SlotDef> = {
  weapon: { name: 'Weapon', about: 'Raw damage', noun: '', scale: 1,
    rolls: { dmg: 12, aspd: 6, crit: 6, critMult: 6, fire: 4, cold: 4, lightning: 4, poison: 4, melee: 4, projectile: 4, leech: 3, cBleed: 3, cIgnite: 3, cChill: 3, cShock: 3, cPoison: 3, proj: 1.5, skill: 5 } },
  helmet: { name: 'Helmet', about: 'Skills and their cooldowns', noun: { plate: 'Helm', cloth: 'Hood', leather: 'Cowl' }, base: { stat: 'armour', at: 4, grow: 0.1 }, scale: 0.7,
    rolls: { skill: 12, cdr: 11, aoe: 8, duration: 6, summon: 5, life: 5, armour: 5, xp: 3 } },
  body: { name: 'Body armour', about: 'Life and armour', noun: { plate: 'Breastplate', cloth: 'Robe', leather: 'Jerkin' }, base: { stat: 'armour', at: 9, grow: 0.1 }, scale: 1,
    rolls: { life: 14, armour: 12, regen: 9, onKill: 5, area: 5, ailment: 5, dmg: 4 } },
  gloves: { name: 'Gloves', about: 'Speed, critical hits and ailments', noun: { plate: 'Gauntlets', cloth: 'Wraps', leather: 'Gloves' }, base: { stat: 'armour', at: 3, grow: 0.1 }, scale: 0.7,
    rolls: { aspd: 12, crit: 9, critMult: 8, cBleed: 5, cIgnite: 5, cChill: 5, cShock: 5, cPoison: 5, melee: 4, projectile: 4, leech: 4 } },
  boots: { name: 'Boots', about: 'Movement and dodging', noun: { plate: 'Greaves', cloth: 'Sandals', leather: 'Boots' }, base: { stat: 'armour', at: 3, grow: 0.1 }, scale: 0.8,
    rolls: { move: 14, dodge: 10, armour: 6, life: 6, regen: 5, cdr: 5, pickup: 4 } },
  amulet: { name: 'Amulet', about: 'Elements and rare magic', noun: 'Amulet', base: { stat: 'dmg', at: 6, grow: 0.06 }, scale: 0.8,
    rolls: { fire: 7, cold: 7, lightning: 7, poison: 7, area: 5, summon: 5, ailment: 5, skill: 7, echo: 5, proj: 3, allSkills: 3 } },
  ring: { name: 'Ring', about: 'Critical hits, life from killing, fortune', noun: 'Ring', base: { stat: 'crit', at: 2, grow: 0.05 }, scale: 0.7,
    rolls: { critMult: 9, crit: 7, dmg: 7, onKill: 7, leech: 7, cdr: 5, luck: 6, xp: 4, pierce: 2 } },
};
export const GEAR_SLOTS = Object.keys(GEAR) as GearSlot[];

// ------------------------------------------------------------------ affixes
/** How each stat reads on an item. `#` is the value. */
export const STAT_TEXT: Record<StatKey, string> = {
  dmg: '+#% damage', phys: '+#% physical damage', fire: '+#% fire damage', cold: '+#% cold damage', lightning: '+#% lightning damage', poison: '+#% poison damage',
  melee: '+#% melee damage', projectile: '+#% projectile damage', area: '+#% area damage', spell: '+#% spell damage', summon: '+#% summon damage', more: '#% more damage',
  aspd: '+#% attack and cast speed', cdr: '+#% cooldown recovery', crit: '+#% critical chance', critMult: '+#% critical damage',
  aoe: '+#% area of effect', proj: '+# projectiles', pierce: '+# enemies pierced', duration: '+#% skill duration',
  life: '+#% maximum life', regen: '+# life per second', armour: '+# armour', leech: '+#% of damage leeched as life', onKill: '+# life per kill', move: '+#% movement speed', dodge: '+#% dodge recovery',
  pickup: '+#% pickup radius', xp: '+#% experience', luck: '+#% luck',
  cBleed: '+#% chance to bleed', cIgnite: '+#% chance to ignite', cChill: '+#% chance to chill', cShock: '+#% chance to shock', cPoison: '+#% chance to poison', ailment: '+#% bleed, ignite and poison damage',
  echo: '+#% chance for skills to repeat', allSkills: '+# to all skills',
};

export interface AffixDef { id: string; stat: StatKey | 'skill'; lo: number; hi: number; name: string; tag?: Tag; kind: 'percent' | 'whole' | 'tenth' }
const a = (id: AffixDef['stat'], lo: number, hi: number, name: string, tag?: Tag, kind: AffixDef['kind'] = 'percent'): AffixDef => ({ id, stat: id, lo, hi, name, tag, kind });
/** `tag` limits an affix to classes whose skills can use it. `whole` affixes count things, so slots do not scale them. */
export const AFFIXES: AffixDef[] = [
  a('dmg', 8, 45, 'Cruel'), a('aspd', 5, 24, 'Restless'), a('crit', 3, 14, 'Keen'), a('critMult', 15, 70, 'Merciless'), a('cdr', 5, 24, 'Tireless'), a('aoe', 6, 30, 'Vast'),
  a('proj', 1, 1.9, 'Splitting', 'projectile', 'whole'), a('pierce', 1, 2.4, 'Threading', 'projectile', 'whole'), a('skill', 1, 2.6, 'Schooled', undefined, 'whole'), a('allSkills', 1, 1, 'Ordained', undefined, 'whole'),
  a('leech', 0.4, 1.6, 'Thirsting', undefined, 'tenth'), a('onKill', 1, 5, 'Gorging', undefined, 'tenth'), a('regen', 1, 7, 'Mending', undefined, 'tenth'),
  a('life', 8, 35, 'Stout'), a('armour', 5, 26, 'Ironbound'), a('move', 5, 14, 'Fleet'), a('dodge', 15, 60, 'Slippery'), a('pickup', 20, 80, 'Grasping'), a('luck', 10, 38, 'Lucky'), a('xp', 6, 20, 'Knowing'),
  a('fire', 12, 55, 'Burning', 'fire'), a('cold', 12, 55, 'Frozen', 'cold'), a('lightning', 12, 55, 'Crackling', 'lightning'), a('poison', 12, 60, 'Festering', 'poison'),
  a('melee', 12, 50, 'Butcher\u2019s', 'melee'), a('projectile', 12, 50, 'Fletcher\u2019s', 'projectile'), a('area', 12, 50, 'Ruinous', 'area'), a('summon', 15, 70, 'Beckoning', 'summon'),
  a('duration', 10, 40, 'Patient', 'duration'), a('echo', 5, 18, 'Echoing'),
  a('cBleed', 10, 40, 'Serrated'), a('cIgnite', 10, 40, 'Smouldering'), a('cChill', 10, 40, 'Biting'), a('cShock', 10, 40, 'Humming'), a('cPoison', 10, 40, 'Venomous'), a('ailment', 15, 60, 'Lingering'),
];
export const AFFIX: Record<string, AffixDef> = Object.fromEntries(AFFIXES.map((x) => [x.id, x]));

// ------------------------------------------------------------------ legendaries
export interface Legendary { id: string; name: string; cls: ClassId; slot: GearSlot; skill: string; text: string; flavour: string; mods: Mods }
/** A class's four powers sit in four different slots, so a lucky run can wear them all. */
export const LEGENDARIES: Legendary[] = [
  { id: 'gulls', name: "The Gull's Due", cls: 'warrior', slot: 'gloves', skill: 'gyre', text: 'Gyre Axe throws two more axes, and they cut 40% wider', flavour: 'They come back. They always come back.', mods: { projectile: 40 } },
  { id: 'oath', name: 'Oathbreaker', cls: 'warrior', slot: 'boots', skill: 'quake', text: 'Earthbreaker splits the ground in eight directions', flavour: 'He swore on the ground. The ground remembered.', mods: { area: 40 } },
  { id: 'hurricane', name: 'Hurricane Maw', cls: 'warrior', slot: 'helmet', skill: 'ironstorm', text: 'Ironstorm gains 12% more damage each second it spins, up to 120%, and never slows you', flavour: 'Keep turning.', mods: { melee: 30 } },
  { id: 'tithe', name: 'Cinder-Tithe', cls: 'warrior', slot: 'weapon', skill: 'reave', text: 'Reave also hurls three Cinderfall stones', flavour: 'One coal in ten belongs to the Abbey.', mods: { fire: 40, cIgnite: 20 } },
  { id: 'drowned', name: 'Candle for the Drowned', cls: 'wizard', slot: 'weapon', skill: 'pyre', text: 'Pyre Bolt explosions split into three smaller bolts', flavour: 'Lit once a year. Never put out.', mods: { fire: 40 } },
  { id: 'frostjaw', name: 'Old Frostjaw', cls: 'wizard', slot: 'helmet', skill: 'winter', text: 'Frozen enemies shatter when killed, dealing 25% of their life to others', flavour: 'It has not finished chewing.', mods: { cold: 40, cChill: 25 } },
  { id: 'liar', name: "The Liar's Tongue", cls: 'wizard', slot: 'amulet', skill: 'forked', text: 'Forked Tongue chains five more times and can strike the same enemy again', flavour: 'Say it twice and it is true.', mods: { lightning: 40, cShock: 20 } },
  { id: 'sermon', name: 'Starfall Sermon', cls: 'wizard', slot: 'body', skill: 'star', text: 'Falling Star brings four lesser stars with it', flavour: 'The congregation looked up.', mods: { area: 40 } },
  { id: 'toll', name: 'Tollkeeper', cls: 'monk', slot: 'ring', skill: 'bell', text: 'Temple Bell also tolls whenever you strike with your weapon', flavour: 'Pay in noise.', mods: { area: 40 } },
  { id: 'thousandth', name: 'The Thousandth Fist', cls: 'monk', slot: 'weapon', skill: 'fists', text: 'Each blow of Hundred Fists has a 20% chance to release a Thunder Palm', flavour: 'Nine hundred and ninety-nine were practice.', mods: { melee: 30, lightning: 30 } },
  { id: 'heaven', name: 'Open Wound of Heaven', cls: 'monk', slot: 'amulet', skill: 'rupture', text: 'Rupturing Palm explosions mark everything they hit', flavour: 'Let it spread.', mods: { area: 30, crit: 5 } },
  { id: 'winterwalk', name: 'Winterwalk', cls: 'monk', slot: 'boots', skill: 'glacial', text: 'Glacial Step recovers twice as fast and leaves twice the crystals', flavour: 'No prints. Only splinters.', mods: { cold: 40, move: 10 } },
  { id: 'mother', name: 'Mother of Arrows', cls: 'hunter', slot: 'weapon', skill: 'volley', text: 'Split Volley fires in every direction with double the arrows', flavour: 'She had so many. She loved them all.', mods: { projectile: 30 } },
  { id: 'bastard', name: 'Bastard Siege', cls: 'hunter', slot: 'ring', skill: 'siege', text: 'One more Siege Engine, and their bolts explode', flavour: 'Illegitimate. Effective.', mods: { summon: 40, projectile: 20 } },
  { id: 'packrib', name: "Packleader's Rib", cls: 'hunter', slot: 'amulet', skill: 'pack', text: 'The Pack gains two wolves, and wolves bite twice', flavour: 'Gnawed, but gently.', mods: { summon: 50 } },
  { id: 'harvest', name: 'Black Harvest', cls: 'hunter', slot: 'helmet', skill: 'rain', text: 'Black Rain follows you and lasts twice as long', flavour: 'Reap where you stand.', mods: { projectile: 30, cBleed: 20 } },
  { id: 'pallbearer', name: 'Pallbearer', cls: 'thief', slot: 'boots', skill: 'step', text: 'Shadowstep strikes four more enemies, and each kill has a 35% chance to reset it', flavour: 'Six to carry. One to walk behind.', mods: { melee: 30, crit: 5 } },
  { id: 'kiss', name: "Widowmaker's Kiss", cls: 'thief', slot: 'ring', skill: 'blight', text: 'Poisoned enemies burst when they die, spreading their poison', flavour: 'Sealed.', mods: { poison: 50, cPoison: 30 } },
  { id: 'edge', name: 'Hundred-Edge', cls: 'thief', slot: 'weapon', skill: 'knives', text: 'Fan of Knives returns to your hand, cutting again', flavour: 'Count them. Count them again.', mods: { projectile: 40 } },
  { id: 'second', name: 'The Second Shadow', cls: 'thief', slot: 'body', skill: 'double', text: 'One more Hollow Double, and each throws a Fan of Knives as it bursts', flavour: 'Yours is the other one.', mods: { area: 30, summon: 30 } },
];

// ------------------------------------------------------------------ relics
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
