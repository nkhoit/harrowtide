import { describe, expect, it } from 'vitest';
import { nextTake } from '../src/engine/audio';

const pack = atob((Object.values(import.meta.glob('../public/audio/sfx.ogg', { query: '?inline', import: 'default', eager: true }))[0] as string).split(',')[1]);
const index = JSON.parse(Object.values(import.meta.glob('../public/audio/index.json', { query: '?raw', import: 'default', eager: true }))[0] as string) as Record<string, [number, number][]>;
const source = import.meta.glob('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('sound takes', () => {
  it('uses every take and never repeats one back to back', () => {
    for (const n of [2, 3, 5]) {
      const seen = new Set<number>();
      let last = -1;
      for (let i = 0; i < 300; i++) { const k = nextTake(n, last, (i * 0.61803) % 1); expect(k).not.toBe(last); expect(k).toBeLessThan(n); seen.add((last = k)); }
      expect(seen.size).toBe(n);
    }
    expect(nextTake(1, 0, 0.9)).toBe(0);
  });
  it('finds a whole Ogg file at every offset in the index', () => {
    let end = 0;
    for (const [name, spans] of Object.entries(index)) {
      expect(spans.length, name).toBeGreaterThan(0);
      for (const [at, size] of spans) { expect(at, name).toBe(end); expect(pack.slice(at, at + 4), name).toBe('OggS'); end = at + size; }
    }
    expect(end).toBe(pack.length);
  });
  it('knows every sound the game asks for', () => {
    // An unknown name is silently ignored at run time, so a typo or a renamed sound would otherwise go unnoticed.
    const missing = new Set<string>();
    for (const [file, text] of Object.entries(source))
      for (const [, args] of text.matchAll(/(?:\bsfx|audio\.play|this\.voice)\(((?:[^()]|\([^()]*\))*)\)/g))
        for (const [, name] of args.replace(/===\s*'[a-z_]+'/g, '').matchAll(/'([a-z_]+)'/g)) if (!index[name]) missing.add(`${name} in ${file}`);
    expect([...missing]).toEqual([]);
  });
});
