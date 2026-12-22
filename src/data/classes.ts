import type { ClassId, Mods } from '../game/types';

export const CLASS_INFO: Record<ClassId, { name: string; blurb: string; trait: string; base: Mods; start: string; hp: number; speed: number }> = {
  warrior: { name: 'Warrior', blurb: 'Breaks the line, then the ground under it. Slow, heavy, hard to kill.', trait: '+25% life, +25 armour', base: { life: 25, armour: 25 }, start: 'reave', hp: 130, speed: 5.9 },
  wizard: { name: 'Wizard', blurb: 'Fire, frost and lightning, thrown from a safe distance that never stays safe.', trait: '+20% area, +10% cooldown recovery, +60% pickup radius', base: { aoe: 20, cdr: 10, pickup: 60 }, start: 'pyre', hp: 112, speed: 5.9 },
  monk: { name: 'Monk', blurb: 'Never still. Dashes in, strikes twenty times, is gone.', trait: '+12% attack speed, +8% movement, +25 armour', base: { aspd: 12, move: 8, armour: 25 }, start: 'fists', hp: 140, speed: 6.1 },
  hunter: { name: 'Hunter', blurb: 'Arrows, traps and wolves. Everything dies walking toward her.', trait: 'Projectiles pierce one more, +25% critical damage, +60% pickup radius', base: { pierce: 1, critMult: 25, pickup: 60 }, start: 'volley', hp: 108, speed: 6.1 },
  thief: { name: 'Thief', blurb: 'Knives, venom and shadows. Fragile, until nothing is left to hit her.', trait: '+8% critical chance, +10% movement, 1 life per kill', base: { crit: 8, move: 10, onKill: 1 }, start: 'knives', hp: 115, speed: 6.2 },
};
