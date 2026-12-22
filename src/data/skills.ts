import type { ClassId, Elem, Tag } from '../game/types';

/** Tunable numbers of a skill. m: damage multiple, n: count, r: radius/length in metres, d: duration, x: skill specific. */
export interface Params { m: number; n: number; r: number; d: number; x: number; cd: number }

export interface SkillDef {
  id: string;
  name: string;
  cls: ClassId;
  elem: Elem;
  tags: Tag[];
  desc: string;
  base: Params; // cd in seconds
  /** Levels 2..7. `cd` entries are multipliers, everything else adds. */
  up: { t: string; d: Partial<Params> }[];
  /** Hero clip; the skill fires at the clip's hit marker. '' casts instantly without interrupting anything. */
  anim: string;
  time: number; // seconds the action takes at base speed
  move: number; // movement speed multiplier while acting
}

export const MAX_LEVEL = 7;
const p = (m: number, n: number, r: number, d: number, x: number, cd: number): Params => ({ m, n, r, d, x, cd });

export const SKILLS: SkillDef[] = [
  // ------------------------------------------------------------------ Warrior
  { id: 'reave', name: 'Reave', cls: 'warrior', elem: 'phys', tags: ['melee', 'area', 'phys'], anim: 'heavy_a', time: 0.5, move: 0.5,
    desc: 'A vast cleaving sweep that opens veins. High chance to inflict bleed.', base: p(2.1, 1, 4.0, 0, 45, 1.5),
    up: [{ t: '+30% damage', d: { m: 0.65 } }, { t: 'Wider sweep, +25% bleed chance', d: { r: 0.7, x: 25 } }, { t: 'A second sweep follows the first', d: { n: 1 } }, { t: '+35% damage', d: { m: 0.8 } }, { t: 'Recovers 25% faster', d: { cd: 0.8 } }, { t: 'Sweeps in a full circle and heals you for each enemy hit', d: { m: 0.6 } }] },
  { id: 'quake', name: 'Earthbreaker', cls: 'warrior', elem: 'phys', tags: ['melee', 'area', 'phys'], anim: 'slam', time: 0.62, move: 0.15,
    desc: 'Slam the ground. A fissure tears forward, stunning what it touches.', base: p(2.9, 1, 9, 0.7, 0, 3.2),
    up: [{ t: '+30% damage', d: { m: 0.9 } }, { t: 'Longer fissure, longer stun', d: { r: 3, d: 0.4 } }, { t: 'Three fissures', d: { n: 2 } }, { t: '+35% damage', d: { m: 1.1 } }, { t: 'Recovers 25% faster', d: { cd: 0.8 } }, { t: 'Fissures erupt with fire a moment later', d: { x: 1 } }] },
  { id: 'ironstorm', name: 'Ironstorm', cls: 'warrior', elem: 'phys', tags: ['melee', 'area', 'phys', 'channel'], anim: 'spin', time: 0.22, move: 0.75,
    desc: 'Hold to spin, striking everything around you while you move.', base: p(0.62, 1, 3.1, 0, 0, 0),
    up: [{ t: '+25% damage', d: { m: 0.16 } }, { t: '+20% area', d: { r: 0.6 } }, { t: 'Spinning drags enemies inward', d: { x: 1 } }, { t: '+30% damage', d: { m: 0.2 } }, { t: 'Take 30% less damage while spinning', d: { d: 1 } }, { t: 'Throws razor gusts outward as you spin', d: { n: 1 } }] },
  { id: 'skyfall', name: 'Skyfall', cls: 'warrior', elem: 'phys', tags: ['melee', 'area', 'movement', 'phys'], anim: 'leap', time: 0.72, move: 0,
    desc: 'Leap to the cursor and land like a siege stone. Untouchable in the air.', base: p(3.4, 1, 3.4, 0, 0, 6),
    up: [{ t: '+30% damage', d: { m: 1.0 } }, { t: '+25% area', d: { r: 0.9 } }, { t: 'Leaves burning ground', d: { d: 3 } }, { t: '+35% damage', d: { m: 1.3 } }, { t: 'Recovers 30% faster', d: { cd: 0.75 } }, { t: 'Two shockwaves follow the landing', d: { x: 2 } }] },
  { id: 'bellow', name: 'Bellow', cls: 'warrior', elem: 'phys', tags: ['area', 'duration'], anim: 'roar', time: 0.5, move: 0.4,
    desc: 'A war cry that hurls enemies back and grants 30% more damage.', base: p(0.6, 1, 6.5, 5, 30, 11),
    up: [{ t: '+2s duration', d: { d: 2 } }, { t: '+10% more damage', d: { x: 10 } }, { t: 'Heals 15% of your life', d: { n: 1 } }, { t: 'Recovers 25% faster', d: { cd: 0.8 } }, { t: '+15% more damage', d: { x: 15 } }, { t: 'While it lasts, every hit is a critical strike', d: { d: 1 } }] },
  { id: 'rush', name: 'Iron Rush', cls: 'warrior', elem: 'phys', tags: ['melee', 'movement', 'phys'], anim: 'dash', time: 0.36, move: 0,
    desc: 'Charge through the horde, bowling enemies aside and stunning them.', base: p(1.9, 1, 8, 0.9, 0, 4.5),
    up: [{ t: '+30% damage', d: { m: 0.6 } }, { t: 'Charge further', d: { r: 3 } }, { t: 'Ends in a slam', d: { x: 1 } }, { t: '+35% damage', d: { m: 0.8 } }, { t: 'Recovers 30% faster', d: { cd: 0.75 } }, { t: 'Can be used twice in a row', d: { n: 1 } }] },
  { id: 'cinderfall', name: 'Cinderfall', cls: 'warrior', elem: 'fire', tags: ['melee', 'area', 'projectile', 'fire'], anim: 'heavy_b', time: 0.5, move: 0.4,
    desc: 'Strike and scatter molten stones that burst and ignite.', base: p(1.25, 4, 1.7, 0, 60, 2.6),
    up: [{ t: '+2 stones', d: { n: 2 } }, { t: '+30% damage', d: { m: 0.38 } }, { t: 'Stones bounce once more', d: { x: 0, d: 1 } }, { t: '+2 stones', d: { n: 2 } }, { t: '+35% damage', d: { m: 0.5 } }, { t: 'Every stone leaves a pool of fire', d: { r: 0.3, cd: 0.9 } }] },
  { id: 'gyre', name: 'Gyre Axe', cls: 'warrior', elem: 'phys', tags: ['projectile', 'phys'], anim: 'throw', time: 0.36, move: 0.6,
    desc: 'Hurl a spinning axe that tears through everything out and back.', base: p(1.35, 1, 10, 0, 1.0, 2.4),
    up: [{ t: '+30% damage', d: { m: 0.4 } }, { t: '+1 axe', d: { n: 1 } }, { t: 'Larger axes that make enemies bleed', d: { x: 0.4 } }, { t: '+35% damage', d: { m: 0.5 } }, { t: '+1 axe', d: { n: 1 } }, { t: 'Axes linger and grind at the far end', d: { d: 1 } }] },
  { id: 'standard', name: 'Grave Standard', cls: 'warrior', elem: 'phys', tags: ['area', 'duration'], anim: 'slam', time: 0.5, move: 0.2,
    desc: 'Plant a banner. Near it you deal 25% more damage and regenerate; enemies slow.', base: p(0.5, 1, 6, 8, 25, 14),
    up: [{ t: '+3s duration', d: { d: 3 } }, { t: '+10% more damage', d: { x: 10 } }, { t: 'The banner strikes nearby enemies', d: { n: 1, m: 0.7 } }, { t: '+25% area', d: { r: 1.6 } }, { t: 'Recovers 30% faster', d: { cd: 0.75 } }, { t: 'You may keep two banners planted', d: { x: 5 } }] },
  { id: 'bloodprice', name: 'Blood Price', cls: 'warrior', elem: 'phys', tags: ['area', 'spell', 'phys'], anim: 'roar', time: 0.42, move: 0.4,
    desc: 'Spend 12% of your life to burst the blood of all around you. Kills repay it.', base: p(4.2, 1, 5, 0, 12, 4),
    up: [{ t: '+30% damage', d: { m: 1.3 } }, { t: '+20% area', d: { r: 1 } }, { t: 'Deals up to 100% more damage the lower your life', d: { n: 1 } }, { t: '+35% damage', d: { m: 1.7 } }, { t: 'Costs half as much life', d: { x: -6 } }, { t: 'A second burst follows', d: { d: 1 } }] },

  // ------------------------------------------------------------------ Wizard
  { id: 'pyre', name: 'Pyre Bolt', cls: 'wizard', elem: 'fire', tags: ['projectile', 'area', 'spell', 'fire'], anim: 'cast_a', time: 0.34, move: 0.65,
    desc: 'A fireball that explodes and ignites.', base: p(2.0, 1, 2.4, 0, 60, 1.25),
    up: [{ t: '+30% damage', d: { m: 0.6 } }, { t: '+25% explosion area', d: { r: 0.6 } }, { t: '+1 fireball', d: { n: 1 } }, { t: '+35% damage', d: { m: 0.8 } }, { t: '+1 fireball', d: { n: 1 } }, { t: 'Leaves burning ground', d: { d: 3 } }] },
  { id: 'winter', name: 'Dead of Winter', cls: 'wizard', elem: 'cold', tags: ['area', 'spell', 'cold'], anim: 'cast_b', time: 0.42, move: 0.5,
    desc: 'Ice bursts outward, freezing everything near you solid.', base: p(1.7, 1, 5.5, 1.5, 0, 6),
    up: [{ t: '+0.5s freeze', d: { d: 0.5 } }, { t: '+25% area', d: { r: 1.4 } }, { t: 'A second ring follows', d: { n: 1 } }, { t: '+40% damage', d: { m: 0.8 } }, { t: 'Recovers 30% faster', d: { cd: 0.75 } }, { t: 'Leaves ice spikes that burst after a moment', d: { x: 1 } }] },
  { id: 'forked', name: 'Forked Tongue', cls: 'wizard', elem: 'lightning', tags: ['spell', 'lightning'], anim: 'cast_a', time: 0.3, move: 0.7,
    desc: 'Lightning leaps between enemies and shocks them.', base: p(1.35, 5, 6.5, 0, 60, 1.4),
    up: [{ t: '+2 chains', d: { n: 2 } }, { t: '+30% damage', d: { m: 0.4 } }, { t: 'Forks into two arcs', d: { d: 1 } }, { t: '+3 chains', d: { n: 3 } }, { t: '+35% damage', d: { m: 0.5 } }, { t: 'Every enemy struck bursts in sparks', d: { x: 20 } }] },
  { id: 'star', name: 'Falling Star', cls: 'wizard', elem: 'fire', tags: ['area', 'spell', 'fire'], anim: 'cast_b', time: 0.5, move: 0.4,
    desc: 'Call down a burning rock. It is slow, and it is worth it.', base: p(6.5, 1, 4, 3, 100, 7),
    up: [{ t: '+30% damage', d: { m: 2 } }, { t: '+20% area', d: { r: 0.8 } }, { t: '+1 star', d: { n: 1 } }, { t: '+35% damage', d: { m: 2.7 } }, { t: 'Recovers 30% faster', d: { cd: 0.75 } }, { t: 'The crater burns twice as long and twice as hot', d: { d: 3 } }] },
  { id: 'hail', name: 'Hailmarch', cls: 'wizard', elem: 'cold', tags: ['area', 'spell', 'cold', 'duration'], anim: 'cast_b', time: 0.42, move: 0.5,
    desc: 'A storm of ice shards batters the area at the cursor.', base: p(0.62, 1, 4.5, 5, 30, 8),
    up: [{ t: '+2s duration', d: { d: 2 } }, { t: '+30% damage', d: { m: 0.2 } }, { t: '+25% area', d: { r: 1.1 } }, { t: 'The storm drifts toward enemies', d: { n: 1 } }, { t: '+40% damage', d: { m: 0.3 } }, { t: 'Shards freeze', d: { x: 40 } }] },
  { id: 'rift', name: 'Rift Step', cls: 'wizard', elem: 'lightning', tags: ['area', 'spell', 'movement', 'lightning'], anim: '', time: 0, move: 1,
    desc: 'Vanish and reappear at the cursor. Both ends of the rift detonate.', base: p(1.8, 1, 3, 9, 0, 5),
    up: [{ t: '+30% damage', d: { m: 0.55 } }, { t: 'Recovers 20% faster', d: { cd: 0.83 } }, { t: 'Detonations shock', d: { x: 100 } }, { t: '+25% area', d: { r: 0.8 } }, { t: 'Holds two charges', d: { n: 1 } }, { t: 'Resets your other cooldowns by 1.5s', d: { m: 0.6 } }] },
  { id: 'rime', name: 'Rime Heart', cls: 'wizard', elem: 'cold', tags: ['projectile', 'spell', 'cold'], anim: 'cast_a', time: 0.4, move: 0.6,
    desc: 'A slow frozen orb that sheds ice shards in every direction.', base: p(0.6, 1, 9, 2.4, 25, 5),
    up: [{ t: '+30% damage', d: { m: 0.18 } }, { t: 'Lasts 40% longer', d: { d: 1 } }, { t: 'Shatters at the end', d: { n: 0, x: 15 } }, { t: '+35% damage', d: { m: 0.25 } }, { t: 'Recovers 25% faster', d: { cd: 0.8 } }, { t: '+1 orb', d: { n: 1 } }] },
  { id: 'cinderwall', name: 'Cinderwall', cls: 'wizard', elem: 'fire', tags: ['area', 'spell', 'fire', 'duration'], anim: 'cast_b', time: 0.36, move: 0.5,
    desc: 'Raise a wall of fire across the cursor. Your projectiles passing through burn hotter.', base: p(0.75, 1, 4.5, 6, 30, 7),
    up: [{ t: '+30% damage', d: { m: 0.22 } }, { t: 'Longer wall', d: { r: 1.8 } }, { t: 'Projectiles gain +30% more damage from it', d: { x: 30 } }, { t: '+2s duration', d: { d: 2 } }, { t: '+40% damage', d: { m: 0.35 } }, { t: 'Also raises a ring of fire around you', d: { n: 1 } }] },
  { id: 'ward', name: 'Storm Ward', cls: 'wizard', elem: 'lightning', tags: ['area', 'spell', 'lightning', 'duration'], anim: '', time: 0, move: 1,
    desc: 'Orbs of lightning circle you, striking what comes near.', base: p(0.75, 3, 3, 9, 20, 12),
    up: [{ t: '+1 orb', d: { n: 1 } }, { t: '+30% damage', d: { m: 0.25 } }, { t: 'Orbs arc lightning at distant enemies', d: { x: 1 } }, { t: '+1 orb', d: { n: 1 } }, { t: '+3s duration', d: { d: 3 } }, { t: '+2 orbs, wider orbit', d: { n: 2, r: 1 } }] },
  { id: 'unmaking', name: 'Unmaking', cls: 'wizard', elem: 'lightning', tags: ['spell', 'channel', 'lightning'], anim: 'channel', time: 0.12, move: 0.4,
    desc: 'Hold to pour out a beam that grows stronger the longer it burns.', base: p(0.36, 1, 13, 0, 0, 0),
    up: [{ t: '+25% damage', d: { m: 0.09 } }, { t: 'Wider beam', d: { d: 0.4 } }, { t: 'Shocks and slows', d: { x: 1 } }, { t: '+30% damage', d: { m: 0.12 } }, { t: 'You move freely while channelling', d: { r: 1 } }, { t: 'Splits into three beams', d: { n: 2 } }] },

  // ------------------------------------------------------------------ Monk
  { id: 'fists', name: 'Hundred Fists', cls: 'monk', elem: 'phys', tags: ['melee', 'phys'], anim: 'hook_a', time: 0.4, move: 0.6,
    desc: 'A blur of blows in front of you.', base: p(0.55, 6, 3.2, 0, 0, 1.3),
    up: [{ t: '+2 blows', d: { n: 2 } }, { t: '+30% damage', d: { m: 0.17 } }, { t: 'Longer reach', d: { r: 0.9 } }, { t: '+2 blows', d: { n: 2 } }, { t: '+35% damage', d: { m: 0.22 } }, { t: 'The last blow detonates', d: { x: 1 } }] },
  { id: 'tempest', name: 'Tempest Kick', cls: 'monk', elem: 'lightning', tags: ['melee', 'area', 'movement', 'lightning'], anim: 'kick', time: 0.36, move: 0,
    desc: 'Fly at the cursor behind your heel. Thunder on arrival.', base: p(2.3, 1, 3, 8, 30, 3.2),
    up: [{ t: '+30% damage', d: { m: 0.7 } }, { t: '+25% area', d: { r: 0.8 } }, { t: 'Holds two charges', d: { n: 1 } }, { t: '+35% damage', d: { m: 0.9 } }, { t: 'Always shocks', d: { x: 70 } }, { t: 'Kills refund the charge', d: { m: 0.4 } }] },
  { id: 'bell', name: 'Temple Bell', cls: 'monk', elem: 'phys', tags: ['area', 'duration', 'phys'], anim: 'slam', time: 0.42, move: 0.3,
    desc: 'Drop a great bell. It tolls each second, and again whenever you use a skill near it.', base: p(1.3, 1, 5, 7, 0, 10),
    up: [{ t: '+30% damage', d: { m: 0.4 } }, { t: '+2s duration', d: { d: 2 } }, { t: 'Tolls stun', d: { x: 1 } }, { t: '+25% area', d: { r: 1.3 } }, { t: '+40% damage', d: { m: 0.6 } }, { t: 'Tolls twice as often', d: { n: 1 } }] },
  { id: 'palm', name: 'Thunder Palm', cls: 'monk', elem: 'lightning', tags: ['projectile', 'area', 'lightning'], anim: 'cast_a', time: 0.34, move: 0.5,
    desc: 'A wall of force that carries enemies away and shocks them.', base: p(1.9, 1, 9, 0, 50, 2.6),
    up: [{ t: '+30% damage', d: { m: 0.55 } }, { t: 'Wider wave', d: { d: 0.8 } }, { t: 'Travels further, always shocks', d: { r: 4, x: 50 } }, { t: '+35% damage', d: { m: 0.7 } }, { t: 'Recovers 25% faster', d: { cd: 0.8 } }, { t: 'Releases waves in all four directions', d: { n: 3 } }] },
  { id: 'gale', name: 'Gale Vortex', cls: 'monk', elem: 'cold', tags: ['area', 'melee', 'cold'], anim: 'spin', time: 0.45, move: 0.4,
    desc: 'Drag everything nearby to you, then strike them all.', base: p(2.0, 1, 7, 0, 40, 5),
    up: [{ t: '+30% damage', d: { m: 0.6 } }, { t: 'Pulls from further away', d: { r: 1.8 } }, { t: 'The strike freezes', d: { d: 1.2 } }, { t: '+35% damage', d: { m: 0.8 } }, { t: 'Recovers 30% faster', d: { cd: 0.75 } }, { t: 'Leaves a vortex at your position', d: { x: 0, n: 1 } }] },
  { id: 'shades', name: 'Shades', cls: 'monk', elem: 'phys', tags: ['summon', 'melee', 'duration'], anim: 'cast_b', time: 0.4, move: 0.5,
    desc: 'Two spirits of yourself hunt down enemies.', base: p(0.95, 2, 12, 8, 0, 13),
    up: [{ t: '+1 shade', d: { n: 1 } }, { t: '+35% damage', d: { m: 0.33 } }, { t: '+4s duration', d: { d: 4 } }, { t: '+1 shade', d: { n: 1 } }, { t: '+45% damage', d: { m: 0.5 } }, { t: 'Shades strike all enemies around them', d: { x: 1 } }] },
  { id: 'serenity', name: 'Serenity', cls: 'monk', elem: 'phys', tags: ['duration', 'area'], anim: '', time: 0, move: 1,
    desc: 'Nothing can touch you for a moment. Heals, then releases what it absorbed.', base: p(2.2, 1, 5, 1.8, 20, 15),
    up: [{ t: '+0.5s duration', d: { d: 0.5 } }, { t: 'Heals 15% more', d: { x: 15 } }, { t: 'Release deals double damage', d: { m: 2.2 } }, { t: 'Recovers 25% faster', d: { cd: 0.8 } }, { t: '+0.7s duration', d: { d: 0.7 } }, { t: 'Attack 50% faster for 5s afterwards', d: { n: 1 } }] },
  { id: 'rupture', name: 'Rupturing Palm', cls: 'monk', elem: 'phys', tags: ['melee', 'area', 'phys'], anim: 'stab_a', time: 0.28, move: 0.6,
    desc: 'Mark those in front of you. When a marked enemy dies, it explodes.', base: p(1.4, 1, 3, 6, 14, 2.6),
    up: [{ t: 'Explosions deal +6% of enemy life', d: { x: 6 } }, { t: '+25% explosion area', d: { r: 0.8 } }, { t: 'Marks a wide arc', d: { n: 1 } }, { t: '+40% damage', d: { m: 0.6 } }, { t: 'Explosions deal +8% of enemy life', d: { x: 8 } }, { t: 'Explosions make enemies bleed', d: { d: 3 } }] },
  { id: 'glacial', name: 'Glacial Step', cls: 'monk', elem: 'cold', tags: ['movement', 'area', 'cold'], anim: 'dash', time: 0.24, move: 0,
    desc: 'Dash and leave a trail of ice crystals that burst behind you.', base: p(1.5, 5, 7.5, 0.7, 60, 4),
    up: [{ t: '+30% damage', d: { m: 0.45 } }, { t: '+2 crystals, longer dash', d: { n: 2, r: 1.5 } }, { t: 'Bursts freeze', d: { d: 0, x: 40 } }, { t: 'Recovers 25% faster', d: { cd: 0.8 } }, { t: '+40% damage', d: { m: 0.7 } }, { t: 'Crystals burst twice', d: { n: 0, m: 0.3 } }] },
  { id: 'beads', name: 'Penitent Beads', cls: 'monk', elem: 'phys', tags: ['area', 'duration', 'phys'], anim: '', time: 0, move: 1,
    desc: 'Heavy beads orbit you, battering whatever they pass through.', base: p(0.8, 5, 2.6, 10, 0, 12),
    up: [{ t: '+2 beads', d: { n: 2 } }, { t: '+35% damage', d: { m: 0.28 } }, { t: 'Beads spin faster and knock enemies away', d: { x: 1 } }, { t: '+2 beads', d: { n: 2 } }, { t: '+4s duration', d: { d: 4 } }, { t: 'A second, wider ring', d: { r: 0.2 } }] },

  // ------------------------------------------------------------------ Hunter
  { id: 'volley', name: 'Split Volley', cls: 'hunter', elem: 'phys', tags: ['projectile', 'phys'], anim: 'shoot', time: 0.36, move: 0.6,
    desc: 'Loose a fan of piercing arrows.', base: p(1.05, 5, 0.6, 0, 1, 1.4),
    up: [{ t: '+2 arrows', d: { n: 2 } }, { t: '+30% damage', d: { m: 0.32 } }, { t: 'Arrows pierce 2 more', d: { x: 2 } }, { t: '+2 arrows', d: { n: 2 } }, { t: '+35% damage', d: { m: 0.42 } }, { t: 'A second volley follows', d: { d: 1 } }] },
  { id: 'rain', name: 'Black Rain', cls: 'hunter', elem: 'phys', tags: ['projectile', 'area', 'phys', 'duration'], anim: 'shoot', time: 0.42, move: 0.5,
    desc: 'Arrows hammer down on the area at the cursor.', base: p(0.55, 1, 4, 4, 15, 6.5),
    up: [{ t: '+30% damage', d: { m: 0.17 } }, { t: '+25% area', d: { r: 1 } }, { t: '+2s duration', d: { d: 2 } }, { t: 'Arrows make enemies bleed', d: { x: 30 } }, { t: '+40% damage', d: { m: 0.28 } }, { t: 'Falls twice as thick', d: { n: 1 } }] },
  { id: 'powder', name: 'Powder Arrow', cls: 'hunter', elem: 'fire', tags: ['projectile', 'area', 'fire'], anim: 'shoot', time: 0.42, move: 0.5,
    desc: 'An arrow with a keg on it. It explodes, then the pieces explode.', base: p(2.6, 3, 2.8, 0, 60, 3),
    up: [{ t: '+30% damage', d: { m: 0.8 } }, { t: '+25% area', d: { r: 0.7 } }, { t: '+3 fragments', d: { n: 3 } }, { t: '+35% damage', d: { m: 1 } }, { t: 'Recovers 25% faster', d: { cd: 0.8 } }, { t: 'Fires two', d: { x: 1 } }] },
  { id: 'maw', name: 'Iron Maw', cls: 'hunter', elem: 'phys', tags: ['area', 'phys', 'duration'], anim: 'throw', time: 0.3, move: 0.7,
    desc: 'Throw traps that snap shut, pinning and bleeding what they catch.', base: p(2.4, 2, 2, 1.8, 100, 5),
    up: [{ t: '+1 trap', d: { n: 1 } }, { t: '+35% damage', d: { m: 0.85 } }, { t: 'Bigger jaws', d: { r: 0.8 } }, { t: '+2 traps', d: { n: 2 } }, { t: '+40% damage', d: { m: 1.2 } }, { t: 'Traps rearm once', d: { d: 0.5 } }] },
  { id: 'vault', name: 'Vault', cls: 'hunter', elem: 'phys', tags: ['projectile', 'movement', 'phys'], anim: 'dodge', time: 0.34, move: 0,
    desc: 'Leap away from the cursor, loosing arrows at what you left behind.', base: p(1.1, 5, 7, 0, 0, 4.5),
    up: [{ t: '+2 arrows', d: { n: 2 } }, { t: '+35% damage', d: { m: 0.38 } }, { t: 'Leaves caltrops that slow and bleed', d: { d: 4 } }, { t: 'Holds two charges', d: { x: 1 } }, { t: '+3 arrows', d: { n: 3 } }, { t: '+30% critical chance for 3s after vaulting', d: { m: 0.3 } }] },
  { id: 'hoarfrost', name: 'Hoarfrost Arrow', cls: 'hunter', elem: 'cold', tags: ['projectile', 'area', 'cold'], anim: 'shoot', time: 0.4, move: 0.5,
    desc: 'Pierces everything in a line and leaves a freezing trail.', base: p(1.9, 1, 1, 3, 60, 3.4),
    up: [{ t: '+30% damage', d: { m: 0.55 } }, { t: 'The trail lasts longer and bites harder', d: { d: 2, x: 0 } }, { t: 'Freezes on hit', d: { x: 40 } }, { t: '+35% damage', d: { m: 0.75 } }, { t: 'Recovers 25% faster', d: { cd: 0.8 } }, { t: 'Fires three', d: { n: 2 } }] },
  { id: 'pack', name: 'The Pack', cls: 'hunter', elem: 'phys', tags: ['summon', 'melee', 'phys'], anim: 'roar', time: 0.4, move: 0.6,
    desc: 'Whistle for wolves. They stay with you.', base: p(0.95, 2, 14, 0, 0, 8),
    up: [{ t: '+35% damage', d: { m: 0.33 } }, { t: '+1 wolf', d: { n: 1 } }, { t: 'Bites cause bleeding', d: { x: 40 } }, { t: '+45% damage', d: { m: 0.5 } }, { t: '+1 wolf', d: { n: 1 } }, { t: 'Calling them again sends them into a frenzy', d: { d: 5 } }] },
  { id: 'mark', name: "Quarry's Mark", cls: 'hunter', elem: 'phys', tags: ['duration', 'area'], anim: '', time: 0, move: 1,
    desc: 'Brand enemies at the cursor. They take 35% more damage from everything.', base: p(0, 1, 3.5, 8, 35, 7),
    up: [{ t: '+10% damage taken', d: { x: 10 } }, { t: '+40% area', d: { r: 1.5 } }, { t: 'When a branded enemy dies, the brand jumps', d: { n: 1 } }, { t: '+15% damage taken', d: { x: 15 } }, { t: 'Recovers 30% faster', d: { cd: 0.75 } }, { t: 'Hits against the branded always crit', d: { m: 0 } }] },
  { id: 'siege', name: 'Siege Engine', cls: 'hunter', elem: 'phys', tags: ['summon', 'projectile', 'phys', 'duration'], anim: 'throw', time: 0.4, move: 0.5,
    desc: 'Plant a ballista that fires piercing bolts at enemies.', base: p(1.0, 1, 13, 10, 0, 10),
    up: [{ t: '+35% damage', d: { m: 0.35 } }, { t: 'Fires 30% faster', d: { x: 0.3 } }, { t: 'You may keep two', d: { n: 1 } }, { t: '+45% damage', d: { m: 0.5 } }, { t: 'Recovers 30% faster', d: { cd: 0.75 } }, { t: 'Each fires three bolts', d: { x: 0.2 } }] },
  { id: 'fletch', name: 'Stormfletch', cls: 'hunter', elem: 'lightning', tags: ['projectile', 'lightning'], anim: 'shoot', time: 0.34, move: 0.6,
    desc: 'An arrow of lightning that ricochets between enemies.', base: p(1.5, 6, 8, 0, 40, 2.2),
    up: [{ t: '+2 ricochets', d: { n: 2 } }, { t: '+30% damage', d: { m: 0.45 } }, { t: 'Always shocks', d: { x: 60 } }, { t: '+4 ricochets', d: { n: 4 } }, { t: '+35% damage', d: { m: 0.6 } }, { t: 'Fires two', d: { d: 1 } }] },

  // ------------------------------------------------------------------ Thief
  { id: 'step', name: 'Shadowstep', cls: 'thief', elem: 'phys', tags: ['melee', 'movement', 'phys'], anim: 'stab_a', time: 0.18, move: 0,
    desc: 'Blink from enemy to enemy near the cursor, stabbing each in the back.', base: p(1.9, 3, 7, 0, 20, 4),
    up: [{ t: '+30% damage', d: { m: 0.6 } }, { t: '+2 targets', d: { n: 2 } }, { t: '+30% critical chance', d: { x: 30 } }, { t: '+35% damage', d: { m: 0.8 } }, { t: 'Recovers 25% faster', d: { cd: 0.8 } }, { t: '+3 targets', d: { n: 3 } }] },
  { id: 'knives', name: 'Fan of Knives', cls: 'thief', elem: 'phys', tags: ['projectile', 'phys'], anim: 'spin', time: 0.28, move: 0.7,
    desc: 'Throw knives in every direction.', base: p(0.95, 10, 7, 0, 15, 2.2),
    up: [{ t: '+4 knives', d: { n: 4 } }, { t: '+30% damage', d: { m: 0.28 } }, { t: 'Knives poison', d: { d: 50 } }, { t: '+6 knives', d: { n: 6 } }, { t: '+35% damage', d: { m: 0.38 } }, { t: 'A second fan follows', d: { x: 10 } }] },
  { id: 'blight', name: 'Blight Flask', cls: 'thief', elem: 'poison', tags: ['area', 'poison', 'duration'], anim: 'throw', time: 0.3, move: 0.7,
    desc: 'Shatter a flask into a choking cloud that stacks poison.', base: p(0.5, 1, 3.4, 5, 100, 5),
    up: [{ t: '+35% damage', d: { m: 0.18 } }, { t: '+25% area', d: { r: 0.9 } }, { t: '+1 flask', d: { n: 1 } }, { t: '+2s duration', d: { d: 2 } }, { t: '+45% damage', d: { m: 0.3 } }, { t: 'The cloud slows and ignites when fire touches it', d: { x: 1, n: 1 } }] },
  { id: 'cutthroat', name: 'Cutthroat', cls: 'thief', elem: 'phys', tags: ['melee', 'phys'], anim: 'slash_a', time: 0.26, move: 0.5,
    desc: 'One vicious cut. Executes enemies below 20% life. Kills refund the cooldown.', base: p(3.8, 1, 3, 0, 20, 2.4),
    up: [{ t: '+30% damage', d: { m: 1.2 } }, { t: 'Executes below 28% life', d: { x: 8 } }, { t: 'Hits everything in front of you', d: { n: 1 } }, { t: '+35% damage', d: { m: 1.6 } }, { t: 'Executes below 36% life', d: { x: 8 } }, { t: 'Kills grant 40% attack speed for 4s', d: { d: 4 } }] },
  { id: 'veil', name: 'Smoke Veil', cls: 'thief', elem: 'phys', tags: ['duration', 'area'], anim: '', time: 0, move: 1,
    desc: 'Vanish in smoke. Enemies lose you, and your next hits are guaranteed crits.', base: p(1, 1, 4, 2.5, 3, 10),
    up: [{ t: '+3 guaranteed crits', d: { x: 3 } }, { t: '+0.8s duration', d: { d: 0.8 } }, { t: 'Move 40% faster while veiled', d: { n: 1 } }, { t: 'Recovers 25% faster', d: { cd: 0.8 } }, { t: '+5 guaranteed crits', d: { x: 5 } }, { t: 'Smoke poisons everything in it', d: { m: 1 } }] },
  { id: 'disc', name: 'Razor Disc', cls: 'thief', elem: 'phys', tags: ['projectile', 'phys'], anim: 'throw', time: 0.3, move: 0.7,
    desc: 'A disc that ricochets between enemies.', base: p(1.25, 5, 8, 0, 30, 1.9),
    up: [{ t: '+2 ricochets', d: { n: 2 } }, { t: '+30% damage', d: { m: 0.38 } }, { t: '+1 disc', d: { d: 1 } }, { t: '+3 ricochets', d: { n: 3 } }, { t: '+35% damage', d: { m: 0.5 } }, { t: '+1 disc, always bleeds', d: { d: 1, x: 70 } }] },
  { id: 'double', name: 'Hollow Double', cls: 'thief', elem: 'phys', tags: ['summon', 'area', 'phys', 'duration'], anim: 'cast_b', time: 0.26, move: 0.7,
    desc: 'Leave a decoy that draws the horde in, then bursts.', base: p(4, 1, 4, 2.6, 0, 9),
    up: [{ t: '+35% damage', d: { m: 1.4 } }, { t: '+25% area', d: { r: 1 } }, { t: 'The burst poisons', d: { x: 100 } }, { t: '+45% damage', d: { m: 2.2 } }, { t: 'Recovers 30% faster', d: { cd: 0.75 } }, { t: 'Leaves two', d: { n: 1 } }] },
  { id: 'hook', name: 'Barbed Hook', cls: 'thief', elem: 'phys', tags: ['projectile', 'phys'], anim: 'throw', time: 0.3, move: 0.5,
    desc: 'Drag a line of enemies to your feet, bleeding and stunned.', base: p(1.5, 1, 9, 0.8, 100, 5),
    up: [{ t: '+30% damage', d: { m: 0.45 } }, { t: 'Wider and longer', d: { r: 3 } }, { t: '+2 hooks', d: { n: 2 } }, { t: '+40% damage', d: { m: 0.7 } }, { t: 'Recovers 30% faster', d: { cd: 0.75 } }, { t: 'Hooks in every direction', d: { n: 5 } }] },
  { id: 'venom', name: 'Venom Edge', cls: 'thief', elem: 'poison', tags: ['duration', 'poison'], anim: '', time: 0, move: 1,
    desc: 'For a time every hit poisons, and poison deals 40% more damage.', base: p(0, 1, 0, 7, 40, 13),
    up: [{ t: '+2s duration', d: { d: 2 } }, { t: '+25% more poison damage', d: { x: 25 } }, { t: 'Poisoned enemies burst when they die', d: { n: 1 } }, { t: 'Recovers 25% faster', d: { cd: 0.8 } }, { t: '+35% more poison damage', d: { x: 35 } }, { t: 'Hits apply poison twice', d: { m: 1 } }] },
  { id: 'umbral', name: 'Umbral Blades', cls: 'thief', elem: 'phys', tags: ['projectile', 'duration', 'phys'], anim: '', time: 0, move: 1,
    desc: 'Shadow blades gather around you and fling themselves at enemies.', base: p(0.85, 6, 11, 8, 10, 11),
    up: [{ t: '+3 blades', d: { n: 3 } }, { t: '+30% damage', d: { m: 0.26 } }, { t: 'Blades pierce', d: { x: 0, r: 2 } }, { t: '+4 blades', d: { n: 4 } }, { t: '+40% damage', d: { m: 0.4 } }, { t: 'Blades return to you after striking', d: { d: 3 } }] },
];

export const SKILL: Record<string, SkillDef> = Object.fromEntries(SKILLS.map((s) => [s.id, s]));
export const classSkills = (c: ClassId) => SKILLS.filter((s) => s.cls === c);

export function paramsAt(def: SkillDef, level: number): Params {
  const out = { ...def.base };
  const l = Math.min(MAX_LEVEL, level);
  for (let i = 0; i < l - 1; i++) {
    const d = def.up[i].d;
    for (const k in d) {
      const key = k as keyof Params;
      if (key === 'cd') out.cd *= d.cd!;
      else out[key] += d[key]!;
    }
  }
  // Past the cap (from +skill gear) each level is a flat damage gain.
  if (level > MAX_LEVEL) out.m *= 1 + 0.18 * (level - MAX_LEVEL);
  return out;
}
