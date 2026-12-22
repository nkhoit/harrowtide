import { describe, expect, it } from 'vitest';
import { AFFIX, CLASS_WEAPON, GEAR, GEAR_SLOTS, LEGENDARIES, TWISTS, WEAPONS, type GearSlot } from '../src/data/items';
import { MAX_LEVEL, SKILL, SKILLS, classSkills, paramsAt } from '../src/data/skills';
import { SHOTS, STOPS, SUPPORT, compare, damageRating, isJunk, judge, maxLife, skillParams, statsOf, survivalRating, swap, type Build } from '../src/game/build';
import { armourCut, baseHit, cooldownOf, critChance, mitigate, resolveHit, type HitSpec, type Victim } from '../src/game/damage';
import { Hotbar, SLOTS, nextText, rollOffers } from '../src/game/levelup';
import { AFFIX_COUNT, attackOf, baseDamage, classTags, itemMods, relicMods, rollItem, rollRarity, rollRelic, skillBonus, type Item, type Loadout, type Weapon } from '../src/game/loot';
import { CLASS_IDS, ZERO, addMods, makeRng, type ClassId, type Mods, type Rarity, type Stats } from '../src/game/types';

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
      favoured += +has(rollOffers(makeRng(seed), 'warrior', bar, { favour: new Set(['gyre']) }), 'gyre');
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
  it('describes the upgrade a skill really gets, counting levels from gear', () => {
    for (const s of SKILLS) for (let lv = 1; lv < MAX_LEVEL + 2; lv++) {
      const a = paramsAt(s, lv), b = paramsAt(s, lv + 1), t = nextText(s.id, lv);
      if (lv >= MAX_LEVEL) { expect(t).toBe('+18% damage'); expect(b.m).toBeCloseTo(a.m * (1 + 0.18 * (lv - MAX_LEVEL + 1)) / (1 + 0.18 * (lv - MAX_LEVEL))); }
      else expect(t).toBe(s.up[lv - 1].t);
    }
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
  it('shortens cooldowns with recovery', () => expect(cooldownOf(6, st({ cdr: 50 }))).toBe(4));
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

const RARITIES: Rarity[] = ['common', 'magic', 'rare', 'legendary'];
const starter = (cls: ClassId): Build => ({ cls, level: 12, kills: 400, relics: {}, boons: [], levels: Object.fromEntries(classSkills(cls).slice(0, 4).map((s, i) => [s.id, i + 1])), gear: { weapon: rollItem(makeRng(1), { cls, ilvl: 5, rarity: 'magic', slot: 'weapon' }) as Weapon } });
/** A hero with something in every slot. */
const dressed = (cls: ClassId, seed: number, ilvl = 10): Build => {
  const b = starter(cls), rng = makeRng(seed);
  for (const slot of GEAR_SLOTS) b.gear = swap(b.gear, rollItem(rng, { cls, ilvl, rarity: RARITIES[Math.floor(rng() * 3)], slot, owned: Object.keys(b.levels) }));
  return b;
};

describe('drops', () => {
  it('only ever drops the one weapon type a class can use', () => {
    for (const cls of CLASS_IDS) for (const rarity of RARITIES) for (let seed = 0; seed < 150; seed++) {
      const i = rollItem(makeRng(seed), { cls, ilvl: 1 + (seed % 26), rarity });
      if (i.slot !== 'weapon') continue;
      expect(i.type).toBe(CLASS_WEAPON[cls]);
      if (i.twist) expect(i.twist.type).toBe(i.type);
    }
  });
  it('rolls the right number of distinct affixes, each allowed in its slot and usable by the class', () => {
    for (const cls of CLASS_IDS) for (const slot of GEAR_SLOTS) for (const rarity of RARITIES) for (let seed = 0; seed < 40; seed++) {
      const i = rollItem(makeRng(seed), { cls, ilvl: 1 + (seed % 26), rarity, slot }), [lo, hi] = AFFIX_COUNT[i.rarity], extra = slot === 'weapon' && rarity !== 'common' ? 1 : 0;
      expect(i.slot).toBe(slot);
      expect(i.affixes.length).toBeGreaterThanOrEqual(lo + extra);
      expect(i.affixes.length).toBeLessThanOrEqual(hi + extra);
      expect(new Set(i.affixes.map((a) => a.id)).size).toBe(i.affixes.length);
      expect(i.name).not.toMatch(/undefined|[#{}]/);
      for (const a of i.affixes) {
        expect(GEAR[slot].rolls[a.id], `${a.id} on ${slot}`).toBeGreaterThan(0);
        if (AFFIX[a.id].tag) expect(classTags(cls)).toContain(AFFIX[a.id].tag);
        expect(a.text).not.toMatch(/undefined|[#{}]/);
        expect(a.value).toBeGreaterThan(0);
        if (a.stat === 'skill') expect(SKILL[a.skill!].cls).toBe(cls);
      }
    }
  });
  it('names only affixes that exist, and gives every slot enough to roll for every class', () => {
    for (const slot of GEAR_SLOTS) {
      for (const id in GEAR[slot].rolls) expect(AFFIX[id], `${id} on ${slot}`).toBeDefined();
      for (const cls of CLASS_IDS) expect(Object.keys(GEAR[slot].rolls).filter((id) => !AFFIX[id].tag || classTags(cls).has(AFFIX[id].tag!)).length).toBeGreaterThanOrEqual(6);
    }
  });
  it('can drop every legendary, each in its own slot', () => {
    const seen = new Map<string, GearSlot>();
    for (const cls of CLASS_IDS) for (let seed = 0; seed < 200; seed++) { const i = rollItem(makeRng(seed), { cls, ilvl: 10, rarity: 'legendary' }); expect(i.legendary!.cls).toBe(cls); seen.set(i.legendary!.id, i.slot); }
    expect(LEGENDARIES).toHaveLength(20);
    for (const l of LEGENDARIES) expect(seen.get(l.id), l.name).toBe(l.slot);
  });
  it('lets a class wear all of its legendaries at once', () => {
    for (const cls of CLASS_IDS) { const mine = LEGENDARIES.filter((l) => l.cls === cls); expect(new Set(mine.map((l) => l.slot)).size).toBe(mine.length); expect(mine.some((l) => l.slot === 'weapon')).toBe(true); }
  });
  it('leans toward powers for skills already learned, and away from ones already worn', () => {
    const count = (o: { owned?: string[]; gear?: Partial<Loadout> }) => { let n = 0; for (let seed = 0; seed < 400; seed++) n += +(rollItem(makeRng(seed), { cls: 'thief', ilvl: 10, rarity: 'legendary', ...o }).legendary!.skill === 'blight'); return n; };
    const blind = count({}), ring = LEGENDARIES.find((l) => l.skill === 'blight')!;
    expect(count({ owned: ['blight'] })).toBeGreaterThan(blind * 1.5);
    expect(count({ gear: { ring: { legendary: ring } as never } })).toBeLessThan(blind * 0.7);
  });
  it('fills empty slots first', () => {
    const gear = dressed('monk', 3).gear; delete gear.boots;
    let boots = 0, gloves = 0;
    for (let seed = 0; seed < 1000; seed++) { const s = rollItem(makeRng(seed), { cls: 'monk', ilvl: 5, rarity: 'magic', gear }).slot; boots += +(s === 'boots'); gloves += +(s === 'gloves'); }
    expect(boots).toBeGreaterThan(gloves * 1.5);
  });
  it('replaces what the run has outgrown', () => {
    const count = (ilvl: number) => { const gear = dressed('monk', 3, 10).gear; gear.weapon = { ...gear.weapon, ilvl }; let n = 0; for (let seed = 0; seed < 1000; seed++) n += +(rollItem(makeRng(seed), { cls: 'monk', ilvl: 12, rarity: 'magic', gear }).slot === 'weapon'); return n; };
    expect(count(1)).toBeGreaterThan(count(12) * 1.4);
  });
  it('scales damage, armour and affixes with item level', () => {
    expect(baseDamage('sword', 20)).toBeGreaterThan(baseDamage('sword', 1) * 3);
    const avg = (ilvl: number) => { let t = 0, n = 0; for (let s = 0; s < 300; s++) { const i = rollItem(makeRng(s), { cls: 'warrior', ilvl, rarity: 'magic', slot: 'body' }); for (const a of i.affixes) if (a.stat === 'life') { t += a.value; n++; } } return t / n; };
    expect(avg(26)).toBeGreaterThan(avg(1) * 1.4);
    const plate = (ilvl: number) => itemMods(rollItem(makeRng(2), { cls: 'warrior', ilvl, rarity: 'common', slot: 'body' })).armour!;
    expect(plate(26)).toBeGreaterThan(plate(1) * 2.5);
  });
  it('raises rarity with time and luck', () => {
    const score = (min: number, boost: number) => { const r = makeRng(5); let t = 0; for (let i = 0; i < 4000; i++) t += RARITIES.indexOf(rollRarity(r, min, boost)); return t; };
    expect(score(10, 0)).toBeGreaterThan(score(0, 0));
    expect(score(0, 2)).toBeGreaterThan(score(0, 0));
  });
  it('honours relic caps and minimum rarity', () => {
    for (let s = 0; s < 300; s++) {
      expect(rollRelic(makeRng(s), { rib: 1, prism: 4, twin: 4 }, 500, 'legendary').id).toBe('blackcandle');
      expect(rollRelic(makeRng(s), {}, 0, 'rare').rarity).not.toBe('magic');
    }
  });
});

describe('gear', () => {
  it('adds base, affix, legendary and +skill bonuses across every slot', () => {
    const b = starter('wizard');
    b.gear = { weapon: { ...b.gear.weapon, twist: undefined, affixes: [{ id: 'dmg', stat: 'dmg', value: 20, text: '' }, { id: 'skill', stat: 'skill', value: 2, text: '', skill: 'pyre' }] },
      helmet: { uid: 0, slot: 'helmet', material: 'cloth', rarity: 'rare', ilvl: 1, name: '', base: { stat: 'armour', value: 7, text: '' }, affixes: [{ id: 'skill', stat: 'skill', value: 1, text: '', skill: 'pyre' }, { id: 'armour', stat: 'armour', value: 5, text: '' }], legendary: { mods: { cold: 40 } } as never } };
    const s = statsOf(b);
    expect([s.dmg, s.armour, s.cold]).toEqual([20, 12, 40]);
    expect([skillBonus(b.gear, 'pyre'), skillBonus(b.gear, 'rime')]).toEqual([3, 0]);
    expect(skillParams(1, b.gear, s, 'pyre').lv).toBe(4);
  });
  it('returns to exactly the same stats after swapping an item away and back', () => {
    for (const cls of CLASS_IDS) for (let seed = 0; seed < 40; seed++) {
      const b = dressed(cls, seed), next = rollItem(makeRng(seed + 999), { cls, ilvl: 14, rarity: 'rare' }), old = b.gear[next.slot]!;
      const there = { ...b, gear: swap(b.gear, next) }, back = { ...there, gear: swap(there.gear, old) };
      expect(statsOf(back)).toEqual(statsOf(b));
      const s0 = statsOf(b), s1 = statsOf(there), m0 = itemMods(old), m1 = itemMods(next);
      for (const k of Object.keys(ZERO) as (keyof Stats)[]) expect(s1[k] - s0[k], k).toBeCloseTo((m1[k] ?? 0) - (m0[k] ?? 0));
    }
  });
  it('gives each twist an attack of its own at about the same damage', () => {
    for (const t of TWISTS) {
      const w = { ...(rollItem(makeRng(1), { cls: 'warrior', ilvl: 1, rarity: 'common', slot: 'weapon' }) as Weapon), type: t.type }, plain = attackOf(w), twisted = attackOf({ ...w, twist: t });
      expect(twisted.how).not.toBe(plain.how);
      expect([twisted.anims, twisted.stance]).toEqual([plain.anims, plain.stance]);
      const b = { ...starter('warrior'), levels: {} }, rate = (tw?: typeof t) => damageRating({ ...b, gear: { weapon: { ...w, twist: tw, aps: WEAPONS[t.type].aps * (tw?.rate ?? 1) } } });
      expect(rate(t) / rate(), t.name).toBeGreaterThan(0.8);
      expect(rate(t) / rate(), t.name).toBeLessThan(1.7);
    }
  });
});

describe('comparison', () => {
  /** Damage per second measured by rolling real hits, for the left click and every skill that deals damage. */
  const measure = (b: Build) => {
    const s = statsOf(b), rng = makeRng(77), /* the same rolls for both sides, so few are needed */ w = b.gear.weapon, atk = attackOf(w), foe: Victim = { armour: 0, shock: 0, frozen: false, marked: 0, ailments: 0 };
    const mean = (h: HitSpec) => { let t = 0; for (let i = 0; i < 250; i++) t += resolveHit(s, w, h, foe, rng).amount; return t / 250; };
    let total = mean({ mult: atk.mult, elem: atk.elem, tags: atk.tags }) * w.aps * (1 + s.aspd / 100);
    for (const id in b.levels) if (!SUPPORT.has(id)) { const d = SKILL[id], { p } = skillParams(b.levels[id], b.gear, s, id); total += mean({ mult: p.m, elem: d.elem, tags: d.tags }) / (cooldownOf(p.cd, s) + d.time / (1 + s.aspd / 100)); }
    return total;
  };
  const plain = (stat: keyof Mods, value: number): Item => ({ uid: 0, slot: 'ring', material: 'plate', rarity: 'magic', ilvl: 1, name: '', base: { stat: 'luck', value: 1, text: '' }, affixes: [{ id: stat, stat, value, text: '' }] });

  it('predicts exactly the ratings the hero has after the swap', () => {
    for (const cls of CLASS_IDS) for (let seed = 0; seed < 40; seed++) {
      const b = dressed(cls, seed), next = rollItem(makeRng(seed * 7 + 1), { cls, ilvl: 12, rarity: RARITIES[seed % 4] }), c = compare(b, next), after = { ...b, gear: swap(b.gear, next) };
      expect(damageRating(after)).toBeCloseTo(damageRating(b) * (1 + c.damage / 100));
      expect(survivalRating(after)).toBeCloseTo(survivalRating(b) * (1 + c.survival / 100));
      const back = compare(after, b.gear[next.slot]!);
      if (c.verdict === 'upgrade') expect(back.verdict).not.toBe('upgrade');
      if (c.verdict === 'downgrade') expect(back.verdict).not.toBe('downgrade');
    }
  });
  it('calls damage up or down the way measured hits do', () => {
    // Single hits show neither how many enemies are reached nor what ailments do later.
    const unseen = ['aoe', 'proj', 'pierce', 'duration', 'echo', 'ailment', 'cBleed', 'cIgnite', 'cChill', 'cShock', 'cPoison'] as const;
    let checked = 0;
    for (const cls of CLASS_IDS) for (let seed = 0; seed < 250; seed++) {
      const b = dressed(cls, seed), next = rollItem(makeRng(seed * 13 + 5), { cls, ilvl: 11, rarity: 'magic' }), was = itemMods(b.gear[next.slot]!), now = itemMods(next);
      if (unseen.some((k) => was[k] !== now[k])) continue;
      if (next.slot === 'weapon' && (next.twist || b.gear.weapon.twist)) continue; // twists trade hit size for hits landed
      const c = compare(b, next), real = (measure({ ...b, gear: swap(b.gear, next) }) / measure(b) - 1) * 100;
      if (Math.abs(real) < 5) continue;
      expect(Math.sign(c.damage), `${cls} ${seed}: said ${c.damage.toFixed(1)}, measured ${real.toFixed(1)}`).toBe(Math.sign(real));
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });
  it('calls survival up when life or armour go up', () => {
    const b = dressed('thief', 4);
    b.gear = swap(b.gear, plain('life', 10));
    for (const [stat, v] of [['life', 30], ['armour', 40], ['onKill', 4], ['leech', 1.5], ['regen', 6]] as const) {
      const none = { ...b, gear: swap(b.gear, plain('luck', 5)) }, c = compare(none, plain(stat, v));
      expect(c.survival, stat).toBeGreaterThan(1);
      expect(c.verdict, stat).toBe('upgrade');
      expect(compare({ ...none, gear: swap(none.gear, plain(stat, v)) }, plain('luck', 5)).verdict, stat).toBe('downgrade');
    }
    const s = statsOf(b);
    expect(maxLife(b, { ...s, life: s.life + 100 })).toBeGreaterThan(maxLife(b, s));
    expect(armourCut(90)).toBe(0.5);
  });
  it('never raises an item that helps nothing the build does', () => {
    const b = { ...dressed('warrior', 2), levels: { reave: 3 } }, none = { ...b, gear: swap(b.gear, plain('luck', 5)) };
    for (const stat of ['cold', 'poison', 'summon', 'projectile'] as const) expect(Math.abs(compare(none, plain(stat, 50)).damage), stat).toBeLessThan(1);
    expect(compare(none, plain('melee', 50)).damage).toBeGreaterThan(5);
  });
  it('sums up mixed changes honestly', () => {
    expect([judge(10, 5), judge(20, -3), judge(20, -15), judge(3, -20), judge(-8, -1), judge(2, -1)]).toEqual(['upgrade', 'upgrade', 'trade', 'downgrade', 'downgrade', 'even']);
  });
  it('lists the net change of every stat, and any power won or lost', () => {
    const b = dressed('monk', 9), toll = rollItem(makeRng(1), { cls: 'monk', ilvl: 10, rarity: 'legendary', slot: 'ring' }), was = itemMods(b.gear.ring!), now = itemMods(toll);
    const c = compare(b, toll), changed = Object.keys(ZERO).filter((k) => (was[k as keyof Stats] ?? 0) !== (now[k as keyof Stats] ?? 0));
    expect(c.lines.filter((l) => !l.text.includes(' to '))).toHaveLength(changed.length);
    expect(c.gains?.id).toBe('toll');
    expect(isJunk(c)).toBe(false);
    expect(compare({ ...b, gear: swap(b.gear, toll) }, b.gear.ring!).loses?.id).toBe('toll');
  });
  it('knows every skill it makes exceptions for', () => { for (const id of [...SUPPORT, ...STOPS, ...Object.keys(SHOTS)]) expect(SKILL[id], id).toBeDefined(); });
});
