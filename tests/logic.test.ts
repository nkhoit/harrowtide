import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../src/data/items';
import { MAX_LEVEL, SKILL, SKILLS, classSkills, paramsAt } from '../src/data/skills';
import { baseHit, cooldownOf, critChance, mitigate, resolveHit, weaponDps, type HitSpec, type Victim } from '../src/game/damage';
import { Hotbar, SLOTS, rollOffers } from '../src/game/levelup';
import { AFFIX_COUNT, baseDamage, classTags, relicMods, rollAffixes, rollRarity, rollRelic, rollWeapon, skillBonus, usableTypes, weaponMods } from '../src/game/loot';
import { CLASS_IDS, ZERO, addMods, makeRng, type Rarity, type Stats } from '../src/game/types';

const fill = (bar: Hotbar, cls: 'warrior', n: number) => classSkills(cls).slice(0, n).forEach((s) => bar.take(s.id));

describe('hotbar', () => {
  it('binds new skills to the next free slot, in order', () => {
    const bar = new Hotbar();
    expect(bar.take('reave')).toBe(0);
    expect(bar.take('quake')).toBe(1);
    expect(bar.slots.slice(0, 3)).toEqual(['reave', 'quake', null]);
  });
  it('levels an owned skill in place instead of taking another slot', () => {
    const bar = new Hotbar();
    bar.take('reave'); bar.take('quake');
    expect(bar.take('reave')).toBe(0);
    expect(bar.levels.reave).toBe(2);
    expect(bar.owned).toEqual(['reave', 'quake']);
  });
  it('fills a gap left by rearranging before using later slots', () => {
    const bar = new Hotbar();
    bar.take('reave');
    bar.swap(0, 4);
    expect(bar.slots[4]).toBe('reave');
    expect(bar.take('quake')).toBe(0);
    expect(bar.take('reave')).toBe(4);
  });
  it('refuses an eighth skill and levels past the cap', () => {
    const bar = new Hotbar();
    fill(bar, 'warrior', SLOTS.length);
    const extra = classSkills('warrior')[SLOTS.length].id;
    expect(bar.take(extra)).toBe(-1);
    expect(bar.levels[extra]).toBeUndefined();
    for (let i = 1; i < MAX_LEVEL; i++) bar.take('reave');
    expect(bar.levels.reave).toBe(MAX_LEVEL);
    expect(bar.take('reave')).toBe(-1);
  });
});

describe('level-up offers', () => {
  it('never repeats a skill, and only offers the class its own', () => {
    for (const cls of CLASS_IDS) for (let seed = 0; seed < 60; seed++) {
      const bar = new Hotbar();
      bar.take(classSkills(cls)[0].id);
      const ids = rollOffers(makeRng(seed), cls, bar).map((o) => (o.kind === 'boon' ? '' : o.id));
      expect(new Set(ids).size).toBe(3);
      for (const id of ids) expect(SKILL[id].cls).toBe(cls);
    }
  });
  it('offers only upgrades once the hotbar is full', () => {
    const bar = new Hotbar();
    fill(bar, 'warrior', SLOTS.length);
    for (let seed = 0; seed < 200; seed++) for (const o of rollOffers(makeRng(seed), 'warrior', bar)) {
      expect(o.kind).toBe('up');
      if (o.kind === 'up') expect(bar.owned).toContain(o.id);
    }
  });
  it('still offers new skills while a slot is free', () => {
    const bar = new Hotbar();
    fill(bar, 'warrior', SLOTS.length - 1);
    const kinds = new Set<string>();
    for (let seed = 0; seed < 200; seed++) for (const o of rollOffers(makeRng(seed), 'warrior', bar)) kinds.add(o.kind);
    expect(kinds).toEqual(new Set(['new', 'up']));
  });
  it('drops maxed skills, then tops up with boons when nothing is left', () => {
    const bar = new Hotbar();
    fill(bar, 'warrior', SLOTS.length);
    for (const id of bar.owned) bar.levels[id] = MAX_LEVEL;
    bar.levels.reave = MAX_LEVEL - 1;
    const o = rollOffers(makeRng(1), 'warrior', bar);
    expect(o[0]).toEqual({ kind: 'up', id: 'reave', level: MAX_LEVEL });
    expect(o.slice(1).every((x) => x.kind === 'boon')).toBe(true);
    bar.levels.reave = MAX_LEVEL;
    expect(rollOffers(makeRng(1), 'warrior', bar).map((x) => x.kind)).toEqual(['boon', 'boon', 'boon']);
  });
  it('respects banished skills and favours the one a legendary empowers', () => {
    const bar = new Hotbar();
    bar.take('reave');
    let plain = 0, favoured = 0;
    for (let seed = 0; seed < 400; seed++) {
      const has = (o: ReturnType<typeof rollOffers>, id: string) => o.some((x) => x.kind !== 'boon' && x.id === id);
      expect(has(rollOffers(makeRng(seed), 'warrior', bar, { banished: new Set(['gyre']) }), 'gyre')).toBe(false);
      plain += +has(rollOffers(makeRng(seed), 'warrior', bar), 'gyre');
      favoured += +has(rollOffers(makeRng(seed), 'warrior', bar, { favour: 'gyre' }), 'gyre');
    }
    expect(favoured).toBeGreaterThan(plain * 1.5);
  });
});

describe('skill data', () => {
  it('gives every class more skills than slots, each with six upgrades', () => {
    for (const c of CLASS_IDS) expect(classSkills(c).length).toBeGreaterThan(SLOTS.length);
    for (const s of SKILLS) expect(s.up, s.id).toHaveLength(MAX_LEVEL - 1);
  });
  it('accumulates upgrades and multiplies cooldown reductions', () => {
    const p = paramsAt(SKILL.reave, 6);
    expect(p.m).toBeCloseTo(2.1 + 0.65 + 0.8);
    expect(p.n).toBe(2);
    expect(p.cd).toBeCloseTo(1.5 * 0.8);
  });
  it('turns levels beyond the cap into damage only', () => {
    const a = paramsAt(SKILL.pyre, MAX_LEVEL), b = paramsAt(SKILL.pyre, MAX_LEVEL + 2);
    expect(b.m).toBeCloseTo(a.m * 1.36);
    expect({ ...b, m: 0 }).toEqual({ ...a, m: 0 });
  });
});

describe('damage', () => {
  const w = { damage: 100, crit: 5 }, hit: HitSpec = { mult: 2, elem: 'fire', tags: ['projectile', 'area', 'fire'] };
  const plain: Victim = { armour: 0, shock: 0, frozen: false, marked: 0, ailments: 0 };
  const st = (o: Partial<Stats> = {}): Stats => ({ ...ZERO, ...o });
  const fixed = (...v: number[]) => { let i = 0; return () => v[Math.min(i++, v.length - 1)]; };

  it('sums matching increases, ignores the rest, and multiplies "more"', () => {
    expect(baseHit(st(), w, hit)).toBe(200);
    expect(baseHit(st({ dmg: 20, fire: 30, projectile: 25, area: 25, melee: 500, cold: 500 }), w, hit)).toBeCloseTo(400);
    expect(baseHit(st({ dmg: 100, more: 50 }), w, { ...hit, more: 100 })).toBeCloseTo(200 * 2 * 1.5 * 2);
  });
  it('applies crit, shock, marks and freeze multiplicatively', () => {
    const mid = 0.5; // the centre of the damage roll
    expect(resolveHit(st(), w, hit, plain, fixed(mid, 0.99))).toEqual({ amount: 200, crit: false });
    expect(resolveHit(st({ crit: 95 }), w, hit, plain, fixed(mid, 0.5)).amount).toBeCloseTo(300);
    expect(resolveHit(st({ critMult: 50 }), w, { ...hit, crit: 100 }, plain, fixed(mid, 0.5)).amount).toBeCloseTo(400);
    expect(resolveHit(st(), w, hit, { ...plain, shock: 0.25, marked: 0.35, frozen: true }, fixed(mid, 0.99)).amount).toBeCloseTo(200 * 1.25 * 1.35 * 1.25);
  });
  it('caps crit chance at 100', () => expect(critChance(st({ crit: 400 }), w, hit)).toBe(100));
  it('makes armour count against physical hits only, and less against big ones', () => {
    const armoured = { ...plain, armour: 120 };
    expect(resolveHit(st(), w, hit, armoured, fixed(0.5, 0.99)).amount).toBe(200);
    expect(resolveHit(st(), w, { ...hit, elem: 'phys' }, armoured, fixed(0.5, 0.99)).amount).toBeLessThan(200);
    expect(mitigate(10, 120) / 10).toBeLessThan(mitigate(1000, 120) / 1000);
    expect(mitigate(1, 1e9)).toBeCloseTo(0.2);
  });
  it('rates weapons by speed and expected crit', () => {
    const sword = { damage: 100, crit: 0, aps: 2 }, s: HitSpec = { mult: 1, elem: 'phys', tags: ['melee'] };
    expect(weaponDps(st(), sword, s)).toBeCloseTo(200);
    expect(weaponDps(st({ aspd: 50, crit: 50 }), sword, s)).toBeCloseTo(200 * 1.5 * 1.25);
    expect(cooldownOf(6, st({ cdr: 50 }))).toBe(4);
  });
});

describe('modifiers', () => {
  it('adds ordinary stats and compounds "more"', () => {
    const s = { ...ZERO };
    addMods(s, { dmg: 10, more: 50 }); addMods(s, { dmg: 5, more: 100 });
    expect(s.dmg).toBe(15);
    expect(s.more).toBeCloseTo(200);
  });
  it('stacks relics', () => {
    const s = { ...ZERO };
    relicMods({ whetstone: 3, prism: 2 }, s);
    expect([s.dmg, s.proj]).toEqual([42, 2]);
  });
});

describe('loot', () => {
  const rarities: Rarity[] = ['common', 'magic', 'rare', 'legendary'];
  it('rolls the right number of distinct, usable affixes for each rarity', () => {
    for (const cls of CLASS_IDS) for (const r of rarities) for (let seed = 0; seed < 60; seed++) {
      const w = rollWeapon(makeRng(seed), cls, 1 + (seed % 26), r), [lo, hi] = AFFIX_COUNT[r];
      expect(w.rarity).toBe(r);
      expect(w.affixes.length).toBeGreaterThanOrEqual(lo);
      expect(w.affixes.length).toBeLessThanOrEqual(hi);
      expect(new Set(w.affixes.map((a) => a.id)).size).toBe(w.affixes.length);
      expect(WEAPONS[w.type].classes).toContain(cls);
      expect(w.name).not.toMatch(/undefined|[#{}]/);
      for (const a of w.affixes) { expect(a.text).not.toMatch(/undefined|[#{}]/); expect(a.value).toBeGreaterThan(0); if (a.stat === 'skill') expect(SKILL[a.skill!].cls).toBe(cls); }
    }
  });
  it('never rolls an element or tag the class cannot use', () => {
    const tags = classTags('hunter');
    for (let seed = 0; seed < 300; seed++) for (const a of rollAffixes(makeRng(seed), 4, 20, 'hunter', [], 'rare')) if (a.stat === 'poison') expect(tags.has('poison')).toBe(true);
  });
  it('gives legendaries a power for the class, leaning toward skills already learned', () => {
    let owned = 0, blind = 0;
    for (let seed = 0; seed < 400; seed++) {
      const w = rollWeapon(makeRng(seed), 'thief', 10, 'legendary', ['blight']);
      expect(w.legendary!.cls).toBe('thief');
      expect(w.legendary!.types).toContain(w.type);
      owned += +(w.legendary!.skill === 'blight');
      blind += +(rollWeapon(makeRng(seed), 'thief', 10, 'legendary').legendary!.skill === 'blight');
    }
    expect(owned).toBeGreaterThan(blind * 1.5);
  });
  it('scales damage and affixes with item level', () => {
    expect(baseDamage('axe', 20)).toBeGreaterThan(baseDamage('axe', 1) * 3);
    const avg = (lvl: number) => { let t = 0, n = 0; for (let s = 0; s < 500; s++) for (const a of rollAffixes(makeRng(s), 4, lvl, 'warrior', [], 'magic')) if (a.stat === 'dmg') { t += a.value; n++; } return t / n; };
    expect(avg(26)).toBeGreaterThan(avg(1) * 1.4);
  });
  it('raises rarity with time and luck', () => {
    const score = (min: number, boost: number) => { const r = makeRng(5); let t = 0; for (let i = 0; i < 4000; i++) t += rarities.indexOf(rollRarity(r, min, boost)); return t; };
    expect(score(10, 0)).toBeGreaterThan(score(0, 0));
    expect(score(0, 2)).toBeGreaterThan(score(0, 0));
  });
  it('reports affix, legendary and +skill bonuses', () => {
    const w = rollWeapon(makeRng(3), 'wizard', 10, 'common');
    w.affixes = [{ id: 'dmg', stat: 'dmg', value: 20, text: '' }, { id: 'skill', stat: 'skill', value: 2, text: '', skill: 'pyre' }];
    w.legendary = { mods: { dmg: 5, crit: 4 } } as never;
    expect(weaponMods(w)).toEqual({ dmg: 25, crit: 4 });
    expect([skillBonus(w, 'pyre'), skillBonus(w, 'rime'), skillBonus(null, 'pyre')]).toEqual([2, 0, 0]);
  });
  it('honours relic caps and minimum rarity', () => {
    for (let s = 0; s < 300; s++) {
      expect(rollRelic(makeRng(s), { rib: 1, prism: 4, twin: 4 }, 500, 'legendary').id).toBe('blackcandle');
      expect(rollRelic(makeRng(s), {}, 0, 'rare').rarity).not.toBe('magic');
    }
  });
  it('gives every class several weapon types', () => { for (const c of CLASS_IDS) expect(usableTypes(c).length).toBeGreaterThanOrEqual(3); });
});
