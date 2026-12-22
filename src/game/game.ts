import * as THREE from 'three';
import type { Assets } from '../engine/assets';
import type { Audio } from '../engine/audio';
import { Crowd } from '../engine/crowd';
import { COL, D, Fx, T, type FxShape, type RGB } from '../engine/fx';
import type { View } from '../engine/view';
import { RELIC, STARTER, WEAPONS, type RelicDef } from '../data/items';
import { classSkills, SKILL } from '../data/skills';
import { Arsenal, type Zone } from './arsenal';
import { BossAI } from './boss';
import { castParams, ruptureBurst } from './casts';
import { resolveHit, type HitSpec } from './damage';
import { Director } from './director';
import { Field } from './field';
import { Horde, type Enemy } from './horde';
import { Hotbar, rollOffers, xpForLevel, type Offer } from './levelup';
import { relicMods, rollWeapon, weaponMods, type Weapon } from './loot';
import type { Cut } from './hero';
import { GameMap } from './map';
import { Player } from './player';
import { addMods, makeRng, ZERO, type Ailment, type ClassId, type Elem, type Mods, type Rng, type Stats } from './types';

export interface HitOpts {
  dx?: number; dz?: number; knock?: number; lift?: number; stun?: number; freeze?: number;
  weight?: number; // 0..1: how heavy the blow should feel
  quiet?: boolean; // ticks and zones: no impact effects
  ghost?: boolean; // the projectile itself deals nothing; its onEnd does
  chance?: number;
  pre?: (e: Enemy) => void; post?: (e: Enemy) => void;
}
export interface Buff { t: number; d: number; mods: Mods; aura?: RGB }
export interface GameUi {
  offers(o: Offer[]): void; toast(title: string, sub?: string, color?: string): void; banner(title: string, sub: string): void;
  relic(r: RelicDef, count: number): void; loot(): void; ended(won: boolean): void; hotbar(): void; slotFull?(): void;
}

export const CLASS_INFO: Record<ClassId, { name: string; blurb: string; trait: string; base: Mods; start: string; hp: number; speed: number }> = {
  warrior: { name: 'Warrior', blurb: 'Breaks the line, then the ground under it. Slow, heavy, hard to kill.', trait: '+25% life, +25 armour', base: { life: 25, armour: 25 }, start: 'reave', hp: 130, speed: 5.9 },
  wizard: { name: 'Wizard', blurb: 'Fire, frost and lightning, thrown from a safe distance that never stays safe.', trait: '+20% area, +10% cooldown recovery, +60% pickup radius', base: { aoe: 20, cdr: 10, pickup: 60 }, start: 'pyre', hp: 112, speed: 5.9 },
  monk: { name: 'Monk', blurb: 'Never still. Dashes in, strikes twenty times, is gone.', trait: '+12% attack speed, +8% movement, +25 armour', base: { aspd: 12, move: 8, armour: 25 }, start: 'fists', hp: 140, speed: 6.1 },
  hunter: { name: 'Hunter', blurb: 'Arrows, traps and wolves. Everything dies walking toward her.', trait: 'Projectiles pierce one more, +25% critical damage, +60% pickup radius', base: { pierce: 1, critMult: 25, pickup: 60 }, start: 'volley', hp: 108, speed: 6.1 },
  thief: { name: 'Thief', blurb: 'Knives, venom and shadows. Fragile, until nothing is left to hit her.', trait: '+8% critical chance, +10% movement, 1 life per kill', base: { crit: 8, move: 10, onKill: 1 }, start: 'knives', hp: 115, speed: 6.2 },
};
const R = Math.random;
const NUM: Record<Elem, RGB> = { phys: [1, 0.94, 0.84], fire: [1.0, 0.5, 0.16], cold: [0.5, 0.82, 1.0], lightning: [0.78, 0.72, 1.0], poison: [0.55, 0.95, 0.3] };

export class Game {
  time = 0; kills = 0; level = 1; xp = 0; xpNext = xpForLevel(1); pending = 0; dealt = 0; topHit = 0;
  phase: 'play' | 'choose' | 'dying' | 'over' = 'play';
  won = false;
  killer = ''; hurtBy: Record<string, number> = {};
  s: Stats = { ...ZERO };
  bar = new Hotbar();
  weapon: Weapon;
  relics: Record<string, number> = {};
  boons: Mods[] = [];
  buffs = new Map<string, Buff>();
  banished = new Set<string>();
  rerolls = 3; banishes = 3;
  rng: Rng;
  fx: Fx; crowds: Record<string, Crowd>;
  map: GameMap; horde: Horde; arms: Arsenal; field: Field; director: Director; bossAI: BossAI; p: Player;
  // Scratch state owned by individual skills.
  channelT = 0; beat = 0; bells: { zone: Zone; toll: (k: number) => void }[] = [];
  markJump = false; markCrit = false; venomBurst = false; wallBonus = 0; ballistaYaw = Math.PI;
  private stopT = 0; private stopBudget = 0.11; private slowT = 0; private slowK = 1;
  private nail = 0; private drum = 0; private drumT = 0; private beamSet: { n: number; w: number; until: number; shapes: FxShape[] } = { n: 0, w: 1, until: 0, shapes: [] };
  private hitBatch = 0;
  private cuts: { cut: Cut; aim: number; range: number; half: number; spec: HitSpec; o: HitOpts; done: Set<number>; i: number; a: number; lo: number; hi: number }[] = [];

  constructor(public view: View, public assets: Assets, public audio: Audio, shared: { fx: Fx; crowds: Record<string, Crowd> }, public cls: ClassId, public ui: GameUi, seed = (R() * 2 ** 31) | 0) {
    this.rng = makeRng(seed);
    this.fx = shared.fx; this.crowds = shared.crowds;
    this.fx.clear();
    this.map = new GameMap(assets, seed);
    view.scene.add(this.map.group);
    this.weapon = rollWeapon(this.rng, cls, 1, 'common', [], STARTER[cls]);
    this.bar.take(CLASS_INFO[cls].start);
    this.horde = new Horde(this);
    this.arms = new Arsenal(this);
    this.p = new Player(this);
    this.refreshStats();
    this.p.hp = this.p.max;
    this.field = new Field(this);
    this.director = new Director(this);
    this.bossAI = new BossAI(this);
    view.focus.set(0, 0, 0);
  }
  get hero() { return this.p.hero; }
  has(id: string) { return this.weapon.legendary?.id === id; }
  sfx(name: string, vol = 1, rate = 1, x?: number) { this.audio.play(name, vol, rate, x === undefined ? 0 : (x - this.p.x) / 14); }

  // ---------------------------------------------------------------- stats
  refreshStats() {
    const s: Stats = { ...ZERO };
    addMods(s, CLASS_INFO[this.cls].base);
    addMods(s, weaponMods(this.weapon));
    relicMods(this.relics, s);
    for (const b of this.boons) addMods(s, b);
    for (const b of this.buffs.values()) addMods(s, b.mods);
    const n = this.relics, miss = this.p ? 1 - this.p.hp / this.p.max : 0;
    if (n.idol) s.dmg += 35 * n.idol * miss;
    if (n.ledger) s.dmg += n.ledger * Math.floor(this.kills / 50);
    if (n.drum) { s.aspd += Math.min(20, this.drum) * n.drum; s.move += Math.min(20, this.drum) * 0.5 * n.drum; }
    s.move = Math.min(70, s.move);
    this.s = s;
    if (this.p) {
      const max = CLASS_INFO[this.cls].hp * (1 + s.life / 100) * (1 + this.level * 0.022);
      if (max > this.p.max) this.p.hp += max - this.p.max;
      this.p.max = max; this.p.hp = Math.min(max, this.p.hp);
    }
  }
  equip(w: Weapon) { this.weapon = w; this.p.hero.equip(w.type, w.rarity); this.p.swing = 0; this.refreshStats(); this.ui.hotbar(); }
  buff(id: string, d: number, mods: Mods, aura?: RGB) { this.buffs.set(id, { t: d, d, mods, aura }); this.refreshStats(); }
  heal(n: number) { if (this.p.hp > 0) this.p.hp = Math.min(this.p.max, this.p.hp + n); }
  /** Shorten running cooldowns: all but `except`, or only `only`. */
  refund(sec: number, except?: string, only?: string) { for (const id in this.p.cool) if (id !== except && (!only || id === only)) this.p.cool[id].t = Math.max(0, this.p.cool[id].t - sec); }

  // ---------------------------------------------------------------- frame
  /** Freeze the world for a moment. A budget caps the total near a tenth of real time, and light hits may not spend what heavy ones need. */
  stop(t: number) { if (t < 0.035 && this.stopBudget < 0.075) return; const k = Math.min(t, this.stopBudget); if (k > this.stopT) { this.stopBudget -= k - this.stopT; this.stopT = k; } }
  slowmo(t: number, k: number) { this.slowT = t; this.slowK = k; }

  update(real: number) {
    this.stopBudget = Math.min(0.11, this.stopBudget + real * 0.11);
    let dt = real;
    if (this.stopT > 0) { this.stopT -= real; dt *= 0.05; }
    if (this.slowT > 0) { this.slowT -= real; dt *= this.slowK; }
    this.time += dt;
    if (!this.cuts.length) this.hitBatch = 0; // one swing shares its brightness among everyone it hits
    for (const [k, b] of this.buffs) if ((b.t -= dt) <= 0) this.buffs.delete(k);
    if ((this.drumT -= dt) <= 0) this.drum = 0;
    this.refreshStats();
    this.p.update(dt, real);
    this.updateCuts();
    this.horde.update(dt);
    this.arms.update(dt);
    this.updateBeams();
    this.field.update(dt);
    if (this.phase === 'play') this.director.update(dt);
    this.map.update(dt);
    for (const b of this.buffs.values()) if (b.aura && R() < dt * 22) this.fx.burst(this.p.x, 0.3, this.p.z, { n: 1, tile: [T.FLAME3, T.SOFT], col: [b.aura[0] * 2, b.aura[1] * 2, b.aura[2] * 2], a: 0.6, up: [1.5, 3.2], size: [0.25, 0.5], life: [0.4, 0.7], grow: 0.3, spread: 0.6 });
    for (const b of this.map.braziers) if (Math.abs(b.x - this.p.x) < 20 && Math.abs(b.z - this.p.z) < 20) {
      this.fx.sprite(b.x, 2.1, b.z, 2.6, T.SOFT, [1.4, 0.5, 0.12], 0.5 + Math.sin(this.time * 11 + b.x) * 0.06);
      if (R() < dt * 24) this.fx.burst(b.x, 1.75, b.z, { n: 1, tile: [T.FLAME0, T.FLAME1, T.FLAME3], col: [2.6, 0.95, 0.22], up: [1.2, 2.8], size: [0.5, 0.95], life: [0.3, 0.6], grow: 0.35, spread: 0.3 });
      if (R() < dt * 3) this.fx.burst(b.x, 2, b.z, { n: 1, tile: T.SOFT, col: COL.fire, up: [1.5, 3], speed: [0.2, 1], size: [0.06, 0.12], life: [1, 2], drag: 0.3 });
    }
    this.fx.update(dt);
    this.horde.draw();
    if (this.pending > 0 && this.phase === 'play' && this.p.hp > 0 && this.stopT <= 0) this.openOffers();
    this.view.low = this.p.hp > 0 && this.p.hp < this.p.max * 0.3 ? 1 : 0;
    this.view.update(real, this.p.x, this.p.z, (this.p.tx - this.p.x) * 0.07, (this.p.tz - this.p.z) * 0.07);
  }

  // ---------------------------------------------------------------- hitting things
  strike(e: Enemy, spec: HitSpec, o: HitOpts = {}) {
    if (!e.alive || o.ghost || (o.chance !== undefined && R() > o.chance)) return;
    o.pre?.(e);
    let h = spec;
    const marked = e.markT > 0;
    if (this.p.sure > 0 && !o.quiet) { h = { ...h, crit: 100 }; this.p.sure--; } else if (marked && this.markCrit) h = { ...h, crit: 100 };
    const res = resolveHit(this.s, this.weapon, h, { armour: e.armour, shock: e.shockT > 0 ? e.shock : 0, frozen: e.freeze > 0, marked: marked ? e.mark : 0, ailments: e.ailments() }, R);
    let amount = res.amount;
    if (this.relics.blackcandle && e.ailments() >= 3) amount *= 1 + 0.45 * this.relics.blackcandle;
    let dx = o.dx ?? e.x - this.p.x, dz = o.dz ?? e.z - this.p.z;
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const weight = o.weight ?? 0.2, s = this.s;

    const roll = (k: Ailment, add: number, base = 0) => { const c = (h.ailment?.[k] ?? 0) + add + base; if (c > 0 && R() * 100 < c) this.afflict(e, k, amount * (c > 200 ? 2 : 1)); };
    roll('bleed', h.elem === 'phys' ? s.cBleed : 0); roll('ignite', s.cIgnite, h.elem === 'fire' ? 12 : 0); roll('chill', s.cChill, h.elem === 'cold' ? 25 : 0);
    roll('shock', s.cShock, h.elem === 'lightning' ? 15 : 0); roll('poison', s.cPoison, h.elem === 'poison' ? 30 : 0);
    if (o.freeze && !e.boss) this.freeze(e, o.freeze * (e.elite ? 0.5 : 1));
    if (o.stun && !e.boss) e.stun = Math.max(e.stun, o.stun * (e.elite ? 0.5 : 1));

    // Impact: push, recoil, flash, spray.
    const m = Math.sqrt(e.def.mass) * (e.elite ? 1.7 : 1), k = ((o.knock ?? 3) * (res.crit ? 1.35 : 1)) / m;
    if (!e.boss) { e.vx += dx * k; e.vz += dz * k; const v = Math.hypot(e.vx, e.vz); if (v > 24) { e.vx *= 24 / v; e.vz *= 24 / v; } }
    const rel = Math.atan2(dx, dz) - e.yaw, tilt = Math.min(0.55, (0.12 + weight * 0.4) / Math.sqrt(m));
    e.pitch += Math.cos(rel) * tilt; e.roll -= Math.sin(rel) * tilt; e.squash = Math.min(0.3, e.squash + (0.08 + weight * 0.16) / m);
    // Under constant fire a full flash every hit would leave the enemy solid white.
    const fl = e.boss ? 0.4 : 1; if (o.quiet) e.flash = Math.max(e.flash, 0.25 * fl); else if (e.flash < 0.35 * fl) e.flash = fl;
    const y = e.def.h * e.scale;
    if (!o.quiet) {
      if (e.freeze > 0 || h.elem === 'cold') this.fx.burst(e.x, y, e.z, { n: 3 + weight * 5, tile: [T.SHARD, T.CHIP], col: [0.7, 1.5, 2.3], dir: Math.atan2(dx, dz), cone: 0.8, speed: [3, 9], up: [1, 4], size: [0.12, 0.3], life: [0.25, 0.5], grav: 14 });
      if (e.def.mat === 'plate' || e.def.mat === 'bone') this.fx.sparks(e.x, y, e.z, Math.atan2(dx, dz), 3 + weight * 9, e.def.mat === 'plate' ? COL.gold : COL.bone);
      if (e.def.mat === 'flesh' && !e.def.ghost) this.fx.blood(e.x, y, e.z, Math.atan2(dx, dz), 0.15 + weight * 0.9 + (res.crit ? 0.5 : 0));
      this.fx.hit(e.x - dx * e.r * 0.6, y, e.z - dz * e.r * 0.6, (0.8 + weight * 1.2 + (res.crit ? 0.9 : 0)) * (this.cuts.length ? 0.72 : 1), COL[h.elem], (this.cuts.length ? 0.7 : 1) / (1 + this.hitBatch * 0.45));
      this.sfx(e.def.mat === 'plate' ? 'clang' : e.def.mat === 'bone' ? 'bone' : 'flesh', 0.34 + weight * 0.45, 1.15 - weight * 0.3 + R() * 0.2, e.x);
      if (res.crit) { this.sfx('crit', 0.4, 0.95 + R() * 0.15, e.x); this.view.shake(0.04 + weight * 0.12, dx * 0.4, dz * 0.4); }
      if (this.hitBatch++ < 6) { this.stop(0.006 + weight * 0.034 + (res.crit ? 0.012 : 0)); this.view.shake(weight * 0.045, dx * 0.5, dz * 0.5); }
    }
    if (!o.quiet || R() < 0.35) this.fx.number(e.x, y + 0.6 * e.scale, e.z, amount, res.crit, res.crit ? [1, 0.82, 0.25] : NUM[h.elem]);

    if (s.leech) this.heal(Math.min(this.p.max * 0.02, (amount * s.leech) / 100));
    if (this.relics.nail && !o.quiet && ++this.nail >= 14) { this.nail = 0; const x = e.x, z = e.z; this.arms.after(0.05, () => { this.fx.bolt(x + 0.8, 6.5, z - 0.8, x, 0.1, z, COL.lightning, 0.15, 0.24); this.fx.ring(x, z, 0.2, 2.3, COL.lightning, 0.3); this.fx.decal(D.SCORCH, x, z, 2.4, [0.01, 0.01, 0.015], 0.8, 8); this.sfx('thunder', 0.45, 1.2, x); this.blast(x, z, 2.1, { mult: 1.7 * this.relics.nail, elem: 'lightning', tags: ['area', 'lightning'], ailment: { shock: 50 } }, { knock: 4, weight: 0.3 }); }); }
    this.wound(e, amount, h.elem, dx, dz, o.lift ?? 0, weight);
    o.post?.(e);
  }

  /** Damage with no roll, crit or triggers: ailments, explosions on death. */
  raw(e: Enemy, amount: number, elem: Elem, dx = 0, dz = 0, knock = 0) {
    if (!e.alive) return;
    const l = Math.hypot(dx, dz) || 1;
    if (knock && !e.boss) { e.vx += (dx / l) * knock / Math.sqrt(e.def.mass); e.vz += (dz / l) * knock / Math.sqrt(e.def.mass); }
    e.flash = Math.max(e.flash, 0.6);
    this.fx.number(e.x, e.def.h * e.scale + 0.6, e.z, amount, false, NUM[elem]);
    this.wound(e, amount, elem, dx / l, dz / l, 1, 0.2);
  }
  private wound(e: Enemy, amount: number, elem: Elem, dx: number, dz: number, lift: number, weight: number) {
    this.dealt += Math.min(amount, e.hp); this.topHit = Math.max(this.topHit, amount);
    e.hp -= amount;
    if (e.hp <= 0) this.kill(e, dx, dz, Math.min(3, -e.hp / e.max + weight * 0.7 + lift * 0.08), elem);
  }

  blast(x: number, z: number, r: number, spec: HitSpec, o: HitOpts = {}) {
    let n = 0;
    for (const e of this.horde.near(x, z, r, [])) { this.strike(e, spec, { ...o, dx: e.x - x || 0.01, dz: e.z - z }); n++; }
    return n;
  }
  /** A melee swing from the player. */
  sweep(aim: number, range: number, half: number, spec: HitSpec, o: HitOpts = {}) {
    let n = 0;
    const { x, z } = this.p;
    for (const e of this.horde.near(x, z, range, [])) {
      const dx = e.x - x, dz = e.z - z, d = Math.hypot(dx, dz), a = Math.atan2(dx, dz) - aim;
      if (half < Math.PI && d > e.r + 0.5 && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) > half + Math.asin(Math.min(1, e.r / d))) continue;
      this.strike(e, spec, { ...o, dx: dx + Math.sin(aim) * d * 0.6, dz: dz + Math.cos(aim) * d * 0.6 }); n++;
    }
    if (n) this.view.shake((0.03 + (o.weight ?? 0.2) * 0.12) * Math.min(1.8, 0.8 + n * 0.12), Math.sin(aim) * 0.4, Math.cos(aim) * 0.4);
    return n;
  }
  /** A melee swing whose blow reaches each enemy as the blade does, and shoves it the way the blade travels. Whoever is left when the swing ends is struck then. */
  reap(cut: Cut, aim: number, range: number, half: number, spec: HitSpec, o: HitOpts = {}) { this.cuts.push({ cut, aim, range, half, spec, o, done: new Set(), i: 0, a: 0, lo: 0, hi: 0 }); }
  private updateCuts() {
    const wrap = (v: number) => Math.atan2(Math.sin(v), Math.cos(v)), { x, z } = this.p;
    for (const c of this.cuts) {
      let turn = 0, n = 0;
      for (let i = Math.max(0, c.i - 1); i < c.cut.at.length; i++) {
        const s = c.cut.at[i], a = wrap(Math.atan2(s[4] - s[7], s[6] - s[8]) - c.aim);
        if (i === 0) c.a = c.lo = c.hi = a; else { turn = wrap(a - c.a); c.a += turn; c.lo = Math.min(c.lo, c.a); c.hi = Math.max(c.hi, c.a); }
      }
      c.i = c.cut.at.length;
      for (const e of this.horde.near(x, z, c.range, [])) {
        if (c.done.has(e.id)) continue;
        const dx = e.x - x, dz = e.z - z, d = Math.hypot(dx, dz), a = wrap(Math.atan2(dx, dz) - c.aim), wide = Math.asin(Math.min(1, e.r / Math.max(0.01, d)));
        if (c.half < Math.PI && d > e.r + 0.5 && Math.abs(a) > c.half + wide) continue;
        if (c.cut.live && (!c.i || ![a, a + Math.PI * 2, a - Math.PI * 2].some((q) => q > c.lo - wide * 0.4 && q < c.hi + wide * 0.4))) continue;
        c.done.add(e.id); n++;
        const s = Math.sign(turn) * d * 0.55;
        this.strike(e, c.spec, { ...c.o, dx: dx + Math.sin(c.aim) * d * 0.4 + (dz / (d || 1)) * s, dz: dz + Math.cos(c.aim) * d * 0.4 - (dx / (d || 1)) * s });
      }
      if (n) this.view.shake((0.025 + (c.o.weight ?? 0.2) * 0.1) * Math.min(1.5, 0.75 + n * 0.12), Math.sin(c.aim) * 0.4, Math.cos(c.aim) * 0.4);
    }
    this.cuts = this.cuts.filter((c) => c.cut.live);
  }
  line(aim: number, len: number, w: number): Enemy[] {
    const { x, z } = this.p, sx = Math.sin(aim), cz = Math.cos(aim);
    return this.horde.near(x + sx * len * 0.5, z + cz * len * 0.5, len * 0.5 + w, []).filter((e) => { const dx = e.x - x, dz = e.z - z, f = dx * sx + dz * cz, s = Math.abs(dx * cz - dz * sx); return f > -0.4 && f < len + e.r && s < w + e.r; });
  }
  beams(n: number, _len: number, w: number, c: RGB) {
    const b = this.beamSet;
    if (b.n !== n || !b.shapes.length || !b.shapes[0].on) { for (const s of b.shapes) this.fx.stop(s); b.shapes = Array.from({ length: n }, () => this.fx.beam(999, c)); b.n = n; }
    b.w = w; b.until = this.time + 0.2;
    for (const s of b.shapes) (s.u.uC.value as THREE.Vector3).set(...c);
  }
  private updateBeams() {
    const b = this.beamSet;
    if (!b.shapes.length) return;
    if (this.time > b.until) { for (const s of b.shapes) { s.d = s.t + 0.2; } b.shapes = []; return; }
    b.shapes.forEach((s, i) => {
      const a = this.p.aim + (b.n === 1 ? 0 : (i / (b.n - 1) - 0.5) * Math.min(1.3, b.n * 0.28));
      s.mesh.position.set(this.p.x + Math.sin(this.p.aim) * 0.9, 0.2, this.p.z + Math.cos(this.p.aim) * 0.9); s.mesh.rotation.y = a;
      (s.u.uA.value as THREE.Vector4).set(12.5, b.w * 1.5, 1.05, 0);
    });
    this.fx.sprite(this.p.x + Math.sin(this.p.aim), 1.25, this.p.z + Math.cos(this.p.aim), 1.3 + R() * 0.3, T.SOFT, COL.violet, 0.5);
  }

  // ---------------------------------------------------------------- ailments
  afflict(e: Enemy, k: Ailment, hit: number) {
    if (!e.alive) return; // a corpse that freezes would go back to walking
    const s = this.s, dot = 1 + s.ailment / 100;
    switch (k) {
      case 'bleed': e.bleed = Math.max(e.bleedT > 0 ? e.bleed : 0, hit * 0.26 * dot * (1 + s.phys / 200)); e.bleedT = 4; break;
      case 'ignite': e.ignite = Math.max(e.igniteT > 0 ? e.ignite : 0, hit * 0.32 * dot * (1 + s.fire / 200)); e.igniteT = 3.5; break;
      case 'poison': e.poison = Math.min((e.poisonT > 0 ? e.poison : 0) + hit * 0.13 * dot * (1 + s.poison / 100), hit * 3 * dot); e.poisonT = 4; break;
      case 'chill': if (e.chill > 0 && !e.boss && R() < 0.3) this.freeze(e, 1.1); e.chill = 2.6; break;
      case 'shock': e.shock = 0.25; e.shockT = 4; break;
    }
  }
  freeze(e: Enemy, t: number) { if (e.boss || !e.alive) return; if (e.freeze <= 0) this.sfx('freeze', 0.3, 1 + R() * 0.3, e.x); e.freeze = Math.max(e.freeze, t); e.st = 'move'; if (e.clip === e.crowd.clips.attack) e.play('walk'); }

  /** Returns true when an ailment finished the enemy off. */
  tickAilments(e: Enemy, dt: number): boolean {
    e.bleedT -= dt; e.igniteT -= dt; e.poisonT -= dt; e.chill -= dt; e.shockT -= dt; e.markT -= dt; e.rupture -= dt;
    let d = 0, el: Elem = 'phys';
    if (e.bleedT > 0) { d += e.bleed; if (R() < dt * 5) this.fx.burst(e.x, e.def.h * 0.8, e.z, { n: 1, tile: T.BLOOD, col: COL.blood, size: [0.15, 0.3], life: [0.3, 0.5], grav: 12, add: false, splat: true }); }
    if (e.poisonT > 0) { d += e.poison; el = 'poison'; if (R() < dt * 4) this.fx.burst(e.x, e.def.h, e.z, { n: 1, tile: T.SMOKE1, col: [0.2, 0.55, 0.06], a: 0.5, up: [0.4, 1], size: [0.4, 0.7], life: [0.4, 0.7], add: false }); }
    if (e.igniteT > 0) { d += e.ignite; el = 'fire'; if (R() < dt * 9) this.fx.burst(e.x, e.def.h * (0.4 + R() * 0.8), e.z, { n: 1, tile: [T.FLAME0, T.FLAME3], col: COL.fire, up: [1, 2.4], size: [0.35, 0.75], life: [0.25, 0.45], grow: 0.4, spread: e.r }); }
    if (d <= 0) return false;
    e.dotAcc += d * dt; e.dotT += dt;
    if (e.dotT > 0.5) {
      const a = e.dotAcc; e.dotAcc = 0; e.dotT = 0;
      this.fx.number(e.x, e.def.h * e.scale + 0.3, e.z, a, false, NUM[el].map((v) => v * 0.8) as RGB);
      this.wound(e, a, el, 0, 0, 0, 0);
      return !e.alive;
    }
    return false;
  }

  // ---------------------------------------------------------------- killing things
  kill(e: Enemy, dx: number, dz: number, power: number, elem: Elem, burst = false) {
    if (!e.alive) return;
    const { x, z } = e, y = e.def.h * e.scale, dir = Math.atan2(dx, dz), frozen = e.freeze > 0, big = e.elite || e.boss;
    e.st = 'dead'; e.hp = 0; e.t = 0; e.deathElem = elem;
    this.horde.alive--; this.kills++;
    this.p.killGlow = 1;
    if (this.relics.drum) { this.drum++; this.drumT = 4; }
    if (this.s.onKill) this.heal(this.s.onKill);

    // How it dies.
    const heavy = power > 0.55, gore = Math.min(1.6, 0.35 + power);
    if (frozen) {
      e.dissolve = 1;
      this.fx.burst(x, y, z, { n: 20 * e.scale, tile: [T.SHARD, T.SHARD, T.CHIP], col: [0.75, 1.5, 2.2], dir, cone: 2, speed: [2, 9 + power * 5], up: [1, 7], size: [0.2, 0.6], life: [0.4, 0.9], grav: 16, spin: 12, bounce: true });
      this.fx.gib(x, y * 0.5, z, dir, power, 3, e.def.mat); this.fx.ring(x, z, 0.2, 1.6, COL.cold, 0.25); this.sfx('shatter', 0.55, 0.9 + R() * 0.3, x);
    } else if (!e.boss && !e.def.ghost && (burst || (heavy && R() < 0.35 + power * 0.4))) {
      e.dissolve = 1;
      this.fx.gib(x, y * 0.5, z, dir, power, Math.round((5 + power * 4) * Math.min(1.8, e.scale)), e.def.mat);
      if (e.def.mat === 'flesh') { this.fx.blood(x, y, z, dir, 1.5 + power); this.fx.splat(x + dx * 0.8, z + dz * 0.8, 2.2 + power + e.scale * 0.5, dir || 0.01); this.fx.splat(x, z, 1.8 + R(), 0); }
      else this.fx.rocks(x, z, 1.2, 8);
      this.sfx(e.def.mat === 'flesh' ? 'gib' : 'crumble', 0.55, 0.85 + R() * 0.3, x);
      this.stop(0.02 + power * 0.012); this.view.shake(0.05 + power * 0.05, dx * 0.4, dz * 0.4);
    } else {
      // The body turns to face the blow and is thrown off its feet.
      const v = (4.5 + power * 7) / Math.pow(e.def.mass, 0.35);
      if (dx || dz) e.yaw = Math.atan2(-dx, -dz) + (R() - 0.5) * 0.7;
      e.vx = dx * v; e.vz = dz * v; e.vy = e.boss ? 0 : Math.min(7, 1.6 + power * 4.5); e.spin = (R() - 0.5) * (4 + power * 7);
      e.play('death', (e.crowd.clips.death?.dur ?? 1) * (e.boss ? 1 : 0.62 - Math.min(0.2, power * 0.12)));
      e.pitch = e.roll = e.squash = 0;
      if (e.def.mat === 'flesh') { this.fx.blood(x, y, z, dir, gore); if (R() < 0.75) this.fx.splat(x + dx * 1.2, z + dz * 1.2, 1.3 + gore, dir || 0.01); } else if (!e.def.ghost) this.fx.gib(x, y, z, dir, power * 0.6, 2, e.def.mat);
      if (e.def.ghost) { this.fx.burst(x, 1.2, z, { n: 12, tile: [T.SMOKE1, T.SMOKE3], col: [0.35, 0.6, 0.7], a: 0.7, up: [1, 3], speed: [0.5, 2.5], size: [0.7, 1.4], life: [0.5, 1], grow: 1.6 }); e.dissolve = 0.05; }
      if (elem === 'lightning' && R() < 0.4) e.dissolve = 0.02;
      this.sfx(e.def.mat === 'flesh' ? 'die' : 'crumble', 0.36, 0.85 + R() * 0.35, x);
    }
    if (elem === 'fire') this.fx.burst(x, y * 0.6, z, { n: 6, tile: [T.FLAME0, T.FLAME1], col: COL.fire, up: [1, 4], speed: [0.5, 2], size: [0.6, 1.1], life: [0.3, 0.6], grow: 0.4 });
    if (big) { this.stop(e.boss ? 0.11 : 0.09); this.view.shake(e.boss ? 1 : 0.5); this.view.impact(e.boss ? 1 : 0.6); this.fx.explosion(x, z, e.boss ? 5 : 3, e.elite ? (e.elite.color.map((v) => v * 1.8) as RGB) : COL.gold); this.sfx('boom', e.boss ? 1.2 : 0.8, 0.7, x); }

    // What it sets off. Delays let chain reactions ripple instead of happening in one frame.
    if (e.def.brain === 'burst') this.bloat(e, burst);
    if (e.elite?.id === 'brood') for (let i = 0; i < 9; i++) this.arms.after(0.1 + i * 0.03, () => this.horde.spawn('crawler', x + Math.sin(i * 0.7) * 1.3, z + Math.cos(i * 0.7) * 1.3));
    if (e.elite?.id === 'molten') { const dmg = e.dmg; this.fx.telegraph(x, z, 3.6, 0.9); this.arms.after(0.9, () => { this.fx.explosion(x, z, 3.6, COL.fire); this.sfx('boom', 0.8, 0.9, x); this.view.shake(0.35); if (Math.hypot(this.p.x - x, this.p.z - z) < 3.6 + this.p.r) this.hurtPlayer(dmg * 1.4, x, z, 1, null); }); }
    if (e.rupture > 0) this.arms.after(0.07 + R() * 0.06, () => ruptureBurst(this, e));
    if (this.relics.candle && R() < 0.09 * this.relics.candle) this.arms.after(0.1, () => { this.fx.explosion(x, z, 2.6, COL.poison); this.sfx('boom_s', 0.5, 0.9, x); const a = this.weapon.damage * 2 * (1 + this.s.dmg / 100) + e.max * 0.12; for (const q of this.horde.near(x, z, 2.7, [])) this.raw(q, a * (q.boss ? 0.5 : 1), 'fire', q.x - x, q.z - z, 6); });
    if (frozen && this.has('frostjaw')) this.arms.after(0.06, () => { this.fx.frostburst(x, z, 2.8); for (const q of this.horde.near(x, z, 2.9, [])) { this.raw(q, e.max * 0.25 + this.weapon.damage, 'cold', q.x - x, q.z - z, 5); this.afflict(q, 'chill', 1); } });
    if (e.poisonT > 0 && (this.has('kiss') || (this.venomBurst && this.buffs.has('venom')))) { const ps = e.poison; this.arms.after(0.08, () => { this.fx.explosion(x, z, 2.2, COL.poison, false); this.sfx('boom_s', 0.35, 1.3, x); for (const q of this.horde.near(x, z, 2.6, [])) { q.poison = Math.min(q.poison + ps * 0.7, ps * 4); q.poisonT = 4; this.raw(q, ps * 1.2, 'poison', q.x - x, q.z - z, 3); } }); }
    if (e.markT > 0 && this.markJump) { const q = this.horde.nearest(x, z, 9, (o) => o.markT > 0); if (q) { q.markT = 8; q.mark = e.mark; this.fx.bolt(x, 1, z, q.x, 1, q.z, COL.amber, 0.12, 0.25); } }
    this.field.dropFrom(e);
    if (e.boss) this.bossAI.died(e);
  }
  private bloat(e: Enemy, self: boolean) {
    const r = 3 * e.scale;
    this.fx.explosion(e.x, e.z, r, [1.4, 2.0, 0.3]); this.fx.splat(e.x, e.z, r * 1.6, 0, true); this.sfx('gib', 0.9, 0.7, e.x); this.view.shake(0.3);
    if (Math.hypot(this.p.x - e.x, this.p.z - e.z) < r + this.p.r && self) this.hurtPlayer(e.dmg, e.x, e.z, 0.9, e);
    const dmg = e.max * 0.6;
    this.arms.after(0.05, () => { for (const q of this.horde.near(e.x, e.z, r, [])) this.raw(q, dmg * (q.boss ? 0.2 : 1), 'poison', q.x - e.x, q.z - e.z, 9); });
  }

  hurtPlayer(dmg: number, x: number, z: number, weight: number, src: Enemy | null) {
    const p = this.p;
    if (p.hp <= 0 || this.phase !== 'play') return;
    if (p.safe > 0) { p.absorbed += dmg; return; }
    if (p.hitGap > 0 && weight < 0.6) return;
    let d = dmg * (0.9 + R() * 0.2) * (1 - this.s.armour / (this.s.armour + 90));
    if (p.act?.id === 'ironstorm' && castParams(this, 'ironstorm').p.d) d *= 0.7;
    const by = src ? (src.elite ? src.elite.name + ' ' : '') + src.def.name : this.horde.bosses[0]?.def.name ?? 'a Tidecaller'; this.killer = by; this.hurtBy[src?.def.id ?? 'shot'] = (this.hurtBy[src?.def.id ?? 'shot'] ?? 0) + d;
    p.hp -= d; p.hitGap = 0.2; p.hero.flash = 1;
    const dx = p.x - x, dz = p.z - z, l = Math.hypot(dx, dz) || 1, f = Math.min(1, d / (p.max * 0.22));
    p.kx += (dx / l) * weight * 7; p.kz += (dz / l) * weight * 7;
    this.view.hurt = Math.min(1, this.view.hurt + 0.3 + f * 0.6); this.view.shake(0.14 + f * 0.4, (dx / l) * 0.8, (dz / l) * 0.8);
    this.fx.blood(p.x, 1.2, p.z, Math.atan2(dx, dz), 0.3 + f); this.sfx('hurt', 0.45 + f * 0.4, 0.95 + R() * 0.15);
    if (src?.elite?.id === 'rime') p.chill = 1.5;
    if (p.hp <= 0) this.playerDown();
  }
  private playerDown() {
    const p = this.p;
    if (this.relics.rib) {
      delete this.relics.rib;
      p.hp = p.max * 0.6; p.safe = 2.5;
      this.fx.explosion(p.x, p.z, 7, COL.gold); this.fx.pillar(p.x, p.z, 12, 1.4, COL.gold, 1.4, 1.5); this.view.gold = 1; this.view.shake(0.8); this.sfx('revive', 1);
      for (const e of this.horde.near(p.x, p.z, 8, [])) { e.stun = 1.5; this.raw(e, this.weapon.damage * 5, 'phys', e.x - p.x, e.z - p.z, 16); }
      this.ui.toast("Saint's Rib shatters", 'You rise again', '#ffd36a'); this.ui.loot();
      return;
    }
    p.hp = 0; this.phase = 'dying'; p.die();
    this.slowmo(1.5, 0.3); this.view.shake(0.7); this.sfx('death', 1); this.audio.intensity(0, false);
    setTimeout(() => this.finish(false), 2600);
  }
  finish(won: boolean) { if (this.phase === 'over') return; this.won = won; this.phase = 'over'; this.ui.ended(won); }

  /** Where an enemy wants to go: decoys and smoke mislead it. */
  targetFor(e: Enemy): { x: number; z: number } {
    for (const a of this.arms.allies) if (a.kind === 'decoy' && Math.hypot(a.x - e.x, a.z - e.z) < 13) return a;
    if (this.p.veil > 0) return this.p.ghost;
    return this.p;
  }
  slowAt(x: number, z: number) { let s = 0; for (const q of this.arms.zones) if (q.slow > s && (q.x - x) ** 2 + (q.z - z) ** 2 < q.r * q.r) s = q.slow; return s; }

  // ---------------------------------------------------------------- progress
  gainXp(v: number) {
    if (this.phase === 'over') return;
    this.xp += v * (1 + this.s.xp / 100) * (this.buffs.has('harvest') ? 2 : 1);
    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext; this.level++; this.pending++; this.xpNext = xpForLevel(this.level);
      this.heal(this.p.max * 0.12);
      this.fx.pillar(this.p.x, this.p.z, 9, 0.9, COL.gold, 0.9, 1.2); this.fx.ring(this.p.x, this.p.z, 0.4, 5.5, COL.gold, 0.6, 1); this.view.gold = 0.7; this.sfx('level', 0.9);
      for (const e of this.horde.near(this.p.x, this.p.z, 5, [])) if (!e.boss) { const l = Math.hypot(e.x - this.p.x, e.z - this.p.z) || 1; e.vx += ((e.x - this.p.x) / l) * 11; e.vz += ((e.z - this.p.z) / l) * 11; }
    }
  }
  private openOffers() { this.phase = 'choose'; this.ui.offers(this.makeOffers()); }
  makeOffers(): Offer[] {
    const leg = this.weapon.legendary?.skill;
    return rollOffers(this.rng, this.cls, this.bar, { banished: this.banished, favour: leg && !this.bar.levels[leg] ? leg : undefined });
  }
  choose(o: Offer) {
    if (o.kind === 'boon') this.boons.push(o.boon.mods);
    else { const slot = this.bar.take(o.id); if (slot < 0) return; if (o.kind === 'new') this.p.cool[o.id] = { t: 0, n: 0 }; }
    this.pending--; this.phase = 'play'; this.p.safe = Math.max(this.p.safe, 0.6);
    this.refreshStats(); this.ui.hotbar(); this.sfx('pick', 0.8);
    this.fx.ring(this.p.x, this.p.z, 0.3, 3, COL.gold, 0.4);
  }
  addRelic(r: RelicDef) { this.relics[r.id] = (this.relics[r.id] ?? 0) + 1; this.refreshStats(); this.ui.relic(r, this.relics[r.id]); }

  dispose() {
    this.arms.clear(); this.horde.clear(); this.field.dispose(); this.fx.clear(); this.map.dispose(); this.p.hero.dispose();
    for (const id in this.crowds) { this.crowds[id].begin(); this.crowds[id].end(); }
    this.arms.dispose();
  }
}

export function makeCrowds(a: Assets): Record<string, Crowd> {
  const caps: Record<string, number> = { en_shambler: 260, en_skeleton: 220, en_crawler: 220, en_ghoul: 180, en_hound: 140, en_cultist: 80, en_bloater: 60, en_wraith: 90, en_knight: 80, en_brute: 44, ally_wolf: 16, boss_warden: 3, boss_brine: 3, boss_king: 3 };
  const out: Record<string, Crowd> = {};
  for (const id in caps) out[id] = new Crowd(a.models[id], a.clips[id].clips, caps[id], id === 'en_wraith' ? { transparent: true, opacity: 0.82 } : id === 'en_knight' || id === 'boss_king' ? { metalness: 0.35, roughness: 0.55 } : {});
  return out;
}
export { SKILL, classSkills, RELIC, WEAPONS };
