import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../src/data/items';
import { MAX_LEVEL, SKILLS, SKILL, paramsAt } from '../src/data/skills';
import { Pad, cluster } from '../src/engine/touch';
import { THUMB, away, pick, shapeOf, startsAuto, weaponShape, worthIt, type Foe } from '../src/game/target';

const foe = (x: number, z: number, more: Partial<Foe> = {}): Foe => ({ x, z, r: 0.5, alive: true, boss: false, elite: null, ...more });

describe('fingers', () => {
  const setup = () => {
    const log: string[] = [], pad = new Pad({ press: (k) => log.push('+' + k), lift: (k) => log.push('-' + k), tap: (x, y) => log.push(`tap ${x},${y}`) });
    pad.split = 400;
    pad.buttons = [{ key: 'dodge', x: 780, y: 330, r: 34 }, { key: 'RMB', x: 680, y: 340, r: 27 }, { key: 'MMB', x: 690, y: 280, r: 27 }];
    return { pad, log };
  };
  it('steers with one thumb while the other casts and dodges', () => {
    const { pad, log } = setup();
    pad.down(1, 100, 300, 0); pad.move(1, 140, 300);
    pad.down(2, 680, 340, 10); pad.up(2, 60);
    pad.down(3, 780, 330, 80); pad.up(3, 120);
    expect(log).toEqual(['+RMB', '+dodge', '-dodge']);
    expect(pad.steering).toEqual({ x: 1, y: 0 });
    pad.up(1, 200);
    expect(pad.steering).toBeNull();
  });
  it('keeps two skills and their fingers apart, whichever lifts first', () => {
    const { pad, log } = setup();
    pad.down(5, 680, 340, 0); pad.down(6, 690, 280, 20); pad.tick(300);
    expect(log).toEqual(['+RMB', '+MMB']);
    pad.up(5, 320);
    expect(log.slice(2)).toEqual(['-RMB']);
    expect([pad.touched('RMB'), pad.touched('MMB')]).toEqual([false, true]);
  });
  it('casts a tap on release and keeps it waiting only until the skill has gone', () => {
    const { pad, log } = setup();
    pad.down(1, 680, 340, 0); pad.tick(100);
    expect(log).toEqual([]);
    pad.up(1, 120); pad.tick(400);
    expect(log).toEqual(['+RMB']);
    pad.spent('RMB'); pad.tick(5000);
    expect(log).toEqual(['+RMB', '-RMB']);
    pad.down(1, 680, 340, 6000); pad.up(1, 6050); pad.tick(6400);
    expect(log.at(-1)).toBe('+RMB');
    pad.tick(6700);
    expect(log.at(-1)).toBe('-RMB');
  });
  it('aims a drag without casting it, and remembers the aim after the finger lifts', () => {
    const { pad, log } = setup();
    pad.down(1, 680, 340, 0); pad.move(1, 680, 260); pad.tick(900);
    expect(log).toEqual([]);
    expect(pad.aiming).toBe('RMB');
    pad.up(1, 1000);
    expect(log).toEqual(['+RMB']);
    expect(pad.pull('RMB')).toMatchObject({ x: 0, y: -1 });
    expect(pad.aiming).toBeNull();
    pad.spent('RMB');
    expect(pad.pull('RMB')).toBeNull();
  });
  it('drops a cast the system interrupted', () => {
    const { pad, log } = setup();
    pad.down(1, 680, 340, 0); pad.move(1, 600, 340); pad.cancel(1); pad.tick(2000);
    expect(log).toEqual([]);
    pad.down(2, 680, 340, 3000); pad.tick(3300); pad.cancel(2);
    expect(log).toEqual(['+RMB', '-RMB']);
  });
  it('lets the stick follow a thumb that runs past its rim', () => {
    const { pad } = setup();
    pad.down(1, 100, 300, 0); pad.move(1, 300, 300); pad.move(1, 280, 300);
    expect(pad.steering).toEqual({ x: 1, y: 0 });
    pad.move(1, 220, 300);
    expect(pad.steering).toEqual({ x: -1, y: 0 });
  });
  it('keeps steering through a level-up but forgets half-made casts', () => {
    const { pad, log } = setup();
    pad.down(1, 100, 300, 0); pad.move(1, 100, 340); pad.down(2, 680, 340, 10); pad.drop(); pad.up(2, 60);
    expect(log).toEqual([]);
    expect(pad.steering).toEqual({ x: 0, y: 1 });
  });
  it('reads a short touch on the field as a tap, even where the stick starts, but not a drag or a rest', () => {
    const { pad, log } = setup();
    pad.down(1, 200, 100, 0); pad.up(1, 90);
    pad.down(1, 200, 100, 200); pad.move(1, 240, 100); pad.up(1, 260);
    pad.down(1, 500, 100, 400); pad.up(1, 1200);
    expect(log).toEqual(['tap 200,100']);
  });
  it('gives a near miss to the closest button', () => {
    const { pad, log } = setup();
    pad.down(1, 684, 311, 0); pad.up(1, 40);
    expect(log).toEqual(['+RMB']);
  });
});

describe('the buttons', () => {
  const sizes = [[667, 320, 0, 0], [667, 375, 0, 0], [812, 340, 50, 21], [844, 390, 47, 21], [932, 430, 59, 21], [1180, 820, 0, 20], [1366, 1024, 0, 20]];
  it('stay on the screen, apart, big enough and clear of the hero, however many there are', () => {
    for (const [w, h, side, bottom] of sizes) for (let n = 0; n <= 7; n++) {
      const all = cluster(n, w, h, { top: 0, right: side, bottom, left: side });
      expect(all).toHaveLength(n + 1);
      all.forEach((b, i) => {
        const at = `${w}x${h}, ${n} skills, button ${i}`;
        expect(b.r * 2, at).toBeGreaterThanOrEqual(44);
        expect(b.x + b.r, at).toBeLessThanOrEqual(w - side);
        expect(b.y + b.r, at).toBeLessThanOrEqual(h - bottom + 1);
        expect(b.y - b.r, at).toBeGreaterThan(94); // below the map
        expect(Math.hypot(b.x - w / 2, b.y - h / 2) - b.r, at).toBeGreaterThan(h * 0.12);
        for (const o of all.slice(i + 1)) expect(Math.hypot(b.x - o.x, b.y - o.y), at).toBeGreaterThan(b.r + o.r + 2);
      });
    }
  });
});

describe('targets', () => {
  const crowd = [foe(-5, 0), foe(-5.5, 0.6), foe(-5.2, -0.7), foe(-4.6, 0.3)], lone = foe(3, 0);
  it('sends a wide skill at the crowd rather than the nearest enemy', () => {
    for (const s of [{ kind: 'point', reach: 11, wide: 2 }, { kind: 'line', reach: 9, wide: 1 }, { kind: 'cone', reach: 7, wide: 0.6 }] as const) expect(pick(s, [lone, ...crowd], 0, 0)!.x, s.kind).toBeLessThan(-4);
  });
  it('counts a boss for more than a few of its followers, and never aims at the dead or the far away', () => {
    const boss = foe(6, 0, { boss: true, r: 1.5 });
    expect(pick({ kind: 'point', reach: 11, wide: 2 }, [boss, ...crowd], 0, 0)!.foe).toBe(boss);
    expect(pick({ kind: 'point', reach: 11, wide: 2 }, [{ ...boss, alive: false }, lone], 0, 0)!.foe).toBe(lone);
    expect(pick({ kind: 'cone', reach: 2, wide: 1 }, [lone, ...crowd], 0, 0)).toBeNull();
  });
  it('stays with an enemy while another is only slightly better', () => {
    const a = foe(3, 0), b = foe(-2.9, 0), near = { kind: 'near', reach: 11, wide: 0 } as const;
    expect(pick(near, [a, b], 0, 0)!.foe).toBe(b);
    expect(pick(near, [a, b], 0, 0, a)!.foe).toBe(a);
    b.x = -1;
    expect(pick(near, [a, b], 0, 0, a)!.foe).toBe(b);
  });
  it('rolls away from whatever is closest', () => {
    const out = away([foe(1, 0), foe(-4, 0)], 0, 0)!;
    expect(out.x).toBeLessThan(-0.9);
    expect(away([foe(20, 0)], 0, 0)).toBeNull();
  });
  it('knows how to aim every skill and weapon', () => {
    for (const s of SKILLS) for (const level of [1, MAX_LEVEL]) { const q = shapeOf(s.id, paramsAt(s, level)); expect(q.reach, s.id).toBeGreaterThan(1); expect(Number.isFinite(q.wide), s.id).toBe(true); }
    for (const w of Object.values(WEAPONS)) expect(weaponShape(w, 1).reach).toBeGreaterThan(1);
  });
});

describe('skills that cast by themselves', () => {
  const at = (id: string) => paramsAt(SKILL[id], 1);
  it('spares long cooldowns for a crowd or a champion', () => {
    expect(worthIt('star', at('star'), [foe(4, 0)], 0, 0, 1)).toBe(false);
    expect(worthIt('star', at('star'), [foe(4, 0, { elite: {} })], 0, 0, 1)).toBe(true);
    expect(worthIt('star', at('star'), [foe(4, 0), foe(4.5, 0.4), foe(4.2, -0.5)], 0, 0, 1)).toBe(true);
    expect(worthIt('reave', at('reave'), [foe(2, 0)], 0, 0, 1)).toBe(true);
  });
  it('saves escapes for trouble and does not spend life that is short', () => {
    const ring = [foe(1, 0), foe(-1, 0), foe(0, 1), foe(0, -1)];
    expect(worthIt('rift', at('rift'), ring.slice(0, 1), 0, 0, 1)).toBe(false);
    expect(worthIt('rift', at('rift'), ring, 0, 0, 1)).toBe(true);
    expect(worthIt('serenity', at('serenity'), ring, 0, 0, 1)).toBe(false);
    expect(worthIt('serenity', at('serenity'), ring, 0, 0, 0.4)).toBe(true);
    expect(worthIt('bloodprice', at('bloodprice'), ring, 0, 0, 0.3)).toBe(false);
  });
  it('gives the thumb four buttons, and never moves the hero unasked', () => {
    expect([startsAuto('reave', 0), startsAuto('reave', THUMB), startsAuto('shades', 0)]).toEqual([false, true, true]);
    for (const s of SKILLS) if (s.tags.includes('movement')) expect(startsAuto(s.id, 7), s.id).toBe(false);
  });
});

it('has a light copy of every model and texture', () => {
  const names = (g: Record<string, unknown>) => Object.keys(g).map((k) => k.split('/').at(-1)).sort();
  expect(names(import.meta.glob('../public/phone/models/*.glb', { query: '?url' }))).toEqual(names(import.meta.glob('../public/models/*.glb', { query: '?url' })));
  expect(names(import.meta.glob('../public/phone/tex/*.webp', { query: '?url' }))).toEqual(names(import.meta.glob('../public/tex/*.webp', { query: '?url' })));
});
