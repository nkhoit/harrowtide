import * as THREE from 'three';
import { GEAR, WEAPONS } from '../data/items';
import { itemLevel } from '../data/enemies';
import { COL, D, T, type FxShape, type RGB } from '../engine/fx';
import { compare, isJunk, type Comparison } from './build';
import type { Game } from './game';
import type { Enemy } from './horde';
import { bonuses, rollItem, rollRarity, rollRelic, type Item } from './loot';
import { RARITY_COLOR, type Mods, type Rarity } from './types';

const R = Math.random;
interface Gem { x: number; y: number; z: number; v: number; t: number; pull: number; vx: number; vz: number; kind: 'xp' | 'life' | 'tide' }
export interface Drop { x: number; z: number; i: Item; t: number; mesh: THREE.Object3D; beam?: FxShape; seen: boolean; hop: number; rev: number; cmp: Comparison }
export interface Chest { x: number; z: number; mesh: THREE.Object3D; open: number; grand: boolean }
export interface Shrine { x: number; z: number; kind: ShrineKind; used: boolean; charge: number; ring: THREE.Mesh }
type ShrineKind = 'wrath' | 'haste' | 'bulwark' | 'harvest' | 'trial';

export const SHRINES: Record<ShrineKind, { name: string; text: string; color: RGB; mods: Mods; dur: number }> = {
  wrath: { name: 'Shrine of Wrath', text: '40% more damage for 30 seconds', color: [2.4, 0.4, 0.2], mods: { more: 40 }, dur: 30 },
  haste: { name: 'Shrine of the Gale', text: '+30% attack speed and +20% movement for 30 seconds', color: [0.5, 2.0, 1.9], mods: { aspd: 30, move: 20 }, dur: 30 },
  bulwark: { name: 'Shrine of the Breakwater', text: '+90 armour and rapid healing for 30 seconds', color: [1.0, 1.2, 1.7], mods: { armour: 90, regen: 6 }, dur: 30 },
  harvest: { name: 'Shrine of the Harvest', text: 'Double experience for 30 seconds', color: [2.4, 1.6, 0.4], mods: { pickup: 60 }, dur: 30 },
  trial: { name: 'Shrine of Trial', text: 'Three champions answer. Kill them for what they carry', color: [1.7, 0.4, 2.6], mods: {}, dur: 0 },
};
const LOOT_COL: Record<Rarity, RGB> = { common: [0.6, 0.58, 0.54], magic: [0.45, 0.65, 2.4], rare: [2.4, 1.9, 0.4], legendary: [3.2, 1.1, 0.2] };

/** Cells of the ground-loot atlas, left to right and top to bottom. */
const ATLAS = [...(['plate', 'cloth', 'leather'] as const).flatMap((m) => ['helmet', 'body', 'gloves', 'boots'].map((s) => `${s}_${m}`)), 'amulet', 'ring'];
const sprites = new Map<string, THREE.Texture>();
function groundSprite(sheet: THREE.Texture, i: Exclude<Item, { slot: 'weapon' }>): THREE.Texture {
  const key = i.slot === 'amulet' || i.slot === 'ring' ? i.slot : `${i.slot}_${i.material}`;
  let t = sprites.get(key);
  if (!t) { const n = ATLAS.indexOf(key); t = sheet.clone(); t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(0.25, 0.25); t.offset.set((n % 4) / 4, 0.75 - Math.floor(n / 4) / 4); sprites.set(key, t); }
  return t;
}

/** Everything lying around: experience, life, items, chests and shrines. */
export class Field {
  gems: Gem[] = []; drops: Drop[] = []; chests: Chest[] = []; shrines: Shrine[] = [];
  near: Drop | null = null; // the drop the pick-up key would take
  private nextDrop = 9; private group = new THREE.Group(); private chestT = 45;

  constructor(private g: Game) {
    g.view.scene.add(this.group);
    const spots: { x: number; z: number }[] = [];
    const kinds: ShrineKind[] = ['wrath', 'haste', 'bulwark', 'harvest', 'trial', 'wrath', 'trial', 'harvest'];
    for (const kind of kinds) {
      const s = g.map.freeSpot(g.rng, 18, 68, 2.4, spots, 22); spots.push(s);
      const m = g.assets.prop('pr_shrine'); m.position.set(s.x, 0, s.z); m.rotation.y = g.rng() * 6; this.group.add(m);
      g.map.block(s.x, s.z, 1.15);
      const c = SHRINES[kind].color, ring = new THREE.Mesh(new THREE.RingGeometry(2.5, 2.72, 48, 1, 0, 0.001).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(c[0], c[1], c[2]), transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
      ring.position.set(s.x, 0.06, s.z); this.group.add(ring);
      this.shrines.push({ ...s, kind, used: false, charge: 0, ring });
    }
    for (let i = 0; i < 11; i++) { const s = g.map.freeSpot(g.rng, i < 2 ? 12 : 20, i < 2 ? 22 : 72, 1.3, spots, 12); spots.push(s); this.addChest(s.x, s.z, i % 5 === 4); }
  }
  private addChest(x: number, z: number, grand: boolean) {
    const mesh = this.g.assets.prop('pr_chest'); mesh.position.set(x, 0, z); mesh.rotation.y = this.g.rng() * 6.28; mesh.scale.setScalar(grand ? 1.45 : 1.1);
    this.group.add(mesh); this.chests.push({ x, z, mesh, open: 0, grand });
  }

  gem(x: number, z: number, v: number, kind: Gem['kind'] = 'xp') {
    if (kind === 'xp' && this.gems.length > 340) { const q = this.gems[Math.floor(R() * this.gems.length)]; if (q.kind === 'xp') { q.v += v; return; } }
    const a = R() * 6.28, s = 1 + R() * 2.5;
    this.gems.push({ x, y: 0.5, z, v, t: 0, pull: 0, vx: Math.sin(a) * s, vz: Math.cos(a) * s, kind });
  }

  dropFrom(e: Enemy) {
    const g = this.g, min = g.time / 60, luck = 1 + g.s.luck / 100;
    if (e.boss) {
      for (let i = 0; i < 26; i++) this.gem(e.x + (R() - 0.5) * 5, e.z + (R() - 0.5) * 5, e.def.xp / 20);
      if (e.def.id === 'king') return;
      this.item(e.x - 1.8, e.z, 'legendary'); this.item(e.x + 1.8, e.z + 1, 'rare'); this.item(e.x, e.z - 2, 'rare');
      this.relicAt(e.x, e.z + 1.5, 'legendary'); this.gem(e.x, e.z, 0, 'tide'); this.gem(e.x, e.z, 0.5, 'life');
      return;
    }
    this.gem(e.x, e.z, e.def.xp * (e.elite ? 14 : 1));
    if (e.elite) {
      for (let i = 0; i < 6; i++) this.gem(e.x, e.z, e.def.xp * 2);
      this.item(e.x, e.z, rollRarity(R, min, 1.6 * luck));
      if (R() < 0.45 * luck) this.relicAt(e.x + 1, e.z + 1);
      this.gem(e.x, e.z, 0.3, 'life');
      return;
    }
    if (R() < 0.016 + (g.p.hp < g.p.max * 0.35 ? 0.03 : 0)) this.gem(e.x, e.z, 0.14, 'life');
    if (R() < 0.0011 * luck) this.gem(e.x, e.z, 0, 'tide');
    // Paced by time rather than by kills, so a stronger build does not bury itself in junk.
    if (g.time > this.nextDrop) { this.nextDrop = g.time + ((min < 3 ? 11 : 17) + R() * 14) / luck; const r = rollRarity(R, min, g.s.luck / 100); if (r !== 'common' || min < 3.5) this.item(e.x, e.z, r); }
  }

  item(x: number, z: number, rarity: Rarity, slot?: Item['slot']) {
    const g = this.g, i = rollItem(R, { cls: g.cls, ilvl: Math.max(1, itemLevel(g.time / 60) * (0.85 + R() * 0.3)), rarity, owned: g.bar.owned, gear: g.gear, slot });
    this.place(i, x + (R() - 0.5), z + (R() - 0.5));
    g.sfx({ common: 'drop', magic: 'drop', rare: 'drop_rare', legendary: 'drop_legend' }[i.rarity], i.rarity === 'legendary' ? 1 : 0.6, 1, x);
    if (i.legendary) { g.view.shake(0.3); g.fx.explosion(x, z, 2.5, COL.gold, false); g.view.gold = 0.8; g.slowmo(0.35, 0.35); g.ui.toast(i.name, i.legendary.text, RARITY_COLOR.legendary); }
  }
  private meshOf(w: Item): THREE.Object3D {
    const g = this.g;
    if (w.slot !== 'weapon') {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: groundSprite(g.assets.tex.loot, w), alphaTest: 0.3, transparent: true }));
      s.scale.setScalar(w.slot === 'ring' ? 0.62 : w.slot === 'amulet' ? 0.8 : 1.05); s.center.set(0.5, 0.05);
      return s;
    }
    const mesh = new THREE.Group(), n = WEAPONS[w.type].hold === 'both' ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const m = g.assets.prop('wp_' + w.type), mat = (m.material as THREE.MeshStandardMaterial).clone();
      mat.emissive = new THREE.Color(RARITY_COLOR[w.rarity]); mat.emissiveMap = mat.map; mat.emissiveIntensity = 0.7;
      m.material = mat; m.rotation.set(Math.PI / 2 - 0.12, 0, (i ? -1 : 1) * (n > 1 ? 0.5 : 0)); m.position.y = 0.16; m.scale.setScalar(1.25); mesh.add(m);
    }
    mesh.rotation.y = R() * 6.28;
    return mesh;
  }
  place(w: Item, x: number, z: number) {
    const g = this.g, o = { x, z }; g.map.resolve(o, 0.5);
    const mesh = this.meshOf(w); mesh.position.set(o.x, 0, o.z); this.group.add(mesh);
    const cmp = compare(g.build, w), c = LOOT_COL[w.rarity], tall = { common: 0, magic: 3.2, rare: 5, legendary: 14 }[w.rarity];
    const beam = tall && !isJunk(cmp) ? g.fx.pillar(o.x, o.z, tall, w.rarity === 'legendary' ? 0.42 : 0.2, c, 9999, w.rarity === 'legendary' ? 1.5 : 0.5) : undefined;
    const drop: Drop = { x: o.x, z: o.z, i: w, t: 0, mesh, beam, seen: false, hop: 0.35, rev: g.buildRev, cmp };
    this.drops.push(drop);
    // Worse items make room for new ones first, then plain ones.
    const spare = this.drops.filter((d) => d !== drop && !d.i.legendary);
    if (this.drops.length > 8) this.remove(spare.find((d) => isJunk(d.cmp)) ?? spare.find((d) => d.i.rarity !== 'rare') ?? spare[0] ?? this.drops[0]);
    return drop;
  }
  private remove(d: Drop) { d.mesh.removeFromParent(); if (d.beam) { d.beam.d = d.beam.t + 0.25; } this.drops.splice(this.drops.indexOf(d), 1); if (this.near === d) this.near = null; }
  relicAt(x: number, z: number, min: 'magic' | 'rare' | 'legendary' = 'magic') {
    const g = this.g, r = rollRelic(R, g.relics, g.s.luck, min);
    g.fx.explosion(x, z, 1.8, LOOT_COL[r.rarity], false); g.fx.pillar(x, z, r.rarity === 'legendary' ? 13 : 7, 0.5, LOOT_COL[r.rarity], 1.2, 1.3); g.sfx(r.rarity === 'legendary' ? 'drop_legend' : 'relic', 0.8, 1, x);
    for (let i = 0; i < 14; i++) g.arms.after(0.1 + i * 0.03, () => { const k = i / 14; g.fx.burst(x + (g.p.x - x) * k, 1.2 + Math.sin(k * 3.1) * 1.5, z + (g.p.z - z) * k, { n: 2, tile: [T.SOFT, T.GLINT], col: LOOT_COL[r.rarity], size: [0.2, 0.5], life: [0.25, 0.5], grow: 0.2 }); });
    g.arms.after(0.55, () => g.addRelic(r));
  }

  /** Wear the item on the ground. Whatever was in its slot stays behind. */
  take(d: Drop) {
    const g = this.g, old = g.gear[d.i.slot];
    if (g.p.hp <= 0 || Math.hypot(d.x - g.p.x, d.z - g.p.z) > 7) return;
    this.remove(d);
    g.equip(d.i);
    // The old piece stays on show, so the same key takes it back.
    if (old) { this.near = this.place(old, d.x, d.z); this.near.seen = true; }
    else g.ui.toast(d.i.name, `${GEAR[d.i.slot].name}: ${bonuses(d.i).join(', ')}`, RARITY_COLOR[d.i.rarity]);
    g.sfx('equip', 0.9); g.fx.ring(g.p.x, g.p.z, 0.3, 2.6, LOOT_COL[d.i.rarity], 0.4, 0.8); g.fx.hit(g.p.x, 1.4, g.p.z, 1.8, LOOT_COL[d.i.rarity]);
    if (d.i.legendary) { g.view.gold = 1; g.view.impact(0.5); g.sfx('drop_legend', 0.6, 1.2); }
  }

  update(dt: number) {
    const g = this.g, p = g.p, reach = 3.3 * (1 + g.s.pickup / 100), fx = g.fx, vf = g.view.focus;
    for (let i = this.gems.length - 1; i >= 0; i--) {
      const q = this.gems[i];
      q.t += dt;
      if (q.t < 0.4) { q.x += q.vx * dt; q.z += q.vz * dt; q.y = 0.35 + Math.sin((q.t / 0.4) * Math.PI) * 0.9; } else q.y = 0.38 + Math.sin(g.time * 3 + q.x) * 0.07;
      const dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz);
      if (p.hp > 0 && q.t > 0.3 && (d < reach || q.pull > 0) && !(q.kind === 'life' && p.hp >= p.max && q.pull <= 0)) { q.pull += dt * 34; const v = Math.min(q.pull + 3, 30) * dt; q.x += (dx / (d || 1)) * v; q.z += (dz / (d || 1)) * v; q.y += (1 - q.y) * dt * 8; }
      if (d < 0.65 && q.t > 0.25 && p.hp > 0) {
        this.gems.splice(i, 1);
        if (q.kind === 'xp') { g.gainXp(q.v); g.sfx('xp', 0.2, 0.9 + Math.min(1, g.xp / g.xpNext) * 0.8); fx.burst(p.x, 1, p.z, { n: 1, tile: T.GLINT, col: COL.soul, size: [0.4, 0.7], life: [0.12, 0.2], spread: 0.5 }); }
        else if (q.kind === 'life') { g.heal(p.max * q.v); g.sfx('heal', 0.6); fx.burst(p.x, 0.6, p.z, { n: 9, tile: T.SOFT, col: [2.4, 0.25, 0.2], up: [1, 4], size: [0.2, 0.4], life: [0.3, 0.6], spread: 0.6 }); }
        else { g.sfx('tide', 0.9); g.view.impact(0.5); fx.ring(p.x, p.z, 26, 1, COL.soul, 0.8, 1); g.ui.toast('The tide comes in', 'All experience is drawn to you', '#6fe3d6'); for (const o of this.gems) if (o.kind === 'xp') o.pull = 6 + R() * 8; }
        continue;
      }
      if (Math.abs(q.x - vf.x) > 19 || Math.abs(q.z - vf.z) > 17) continue;
      if (q.kind === 'xp') { const big = q.v >= 6 ? 1.6 : q.v >= 3 ? 1.25 : 1, c: RGB = q.v >= 6 ? [2.2, 1.2, 2.8] : q.v >= 3 ? [0.6, 1.4, 2.9] : COL.soul; fx.sprite(q.x, q.y, q.z, 0.5 * big, T.SOFT, c, 0.2); fx.sprite(q.x, q.y, q.z, 0.42 * big, T.SHARD, c, 0.75, 0.5 + Math.sin(g.time * 2 + q.z) * 0.4); }
      else if (q.kind === 'life') { fx.sprite(q.x, q.y + 0.1, q.z, 1.1, T.SOFT, [2.0, 0.12, 0.1], 0.5); fx.sprite(q.x, q.y + 0.1, q.z, 0.5, T.FLAME2, [3, 0.9, 0.8], 1, g.time * 2); }
      else { fx.sprite(q.x, q.y + 0.3, q.z, 2.2, T.SOFT, COL.soul, 0.8); fx.sprite(q.x, q.y + 0.3, q.z, 1.1, T.RING, COL.soul, 1, g.time); fx.sprite(q.x, q.y + 0.3, q.z, 0.8, T.STAR, COL.soul, 1, -g.time * 2); }
    }

    let best: Drop | null = null, bd = 2.8, bare: Drop | null = null;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.t += dt; d.hop = Math.max(0, d.hop - dt);
      d.mesh.position.y = Math.sin((1 - d.hop / 0.35) * Math.PI) * 1.4 * +(d.hop > 0);
      const l = Math.hypot(d.x - p.x, d.z - p.z);
      if (d.rev !== g.buildRev) { d.rev = g.buildRev; d.cmp = compare(g.build, d.i); if (d.beam && isJunk(d.cmp)) { d.beam.d = d.beam.t + 0.4; d.beam = undefined; } }
      if (!g.gear[d.i.slot]) { if (l < 1.7 && d.t > 0.35) bare = d; }
      const junk = isJunk(d.cmp);
      // The item already on show keeps the card until another is clearly closer. Worse items wait until they are underfoot.
      if (g.gear[d.i.slot] && l < (junk ? 1.5 : 2.8) && l - (d === this.near ? 0.5 : 0) < bd) { bd = l; best = d; }
      if ((junk || d.i.rarity === 'common') && d.t > (junk ? 25 : 50) && l > 9) { this.remove(d); continue; }
      const c = LOOT_COL[d.i.rarity];
      if (Math.abs(d.x - vf.x) < 19) { fx.sprite(d.x, 0.2, d.z, 1.7, T.SOFT, c, junk ? 0.1 : 0.3); if (d.i.legendary && R() < dt * 16) fx.burst(d.x, 0.2, d.z, { n: 1, tile: [T.SOFT, T.GLINT], col: c, up: [1.5, 4.5], size: [0.1, 0.3], life: [0.7, 1.4], spread: 0.7, drag: 0.4 }); }
    }
    this.near = best;
    // Nothing to weigh up when the slot is empty.
    if (bare && p.hp > 0) this.take(bare);

    this.chestT -= dt;
    if (this.chestT <= 0 && this.chests.length < 11) { this.chestT = 38; const s = g.map.freeSpot(R, 14, 72, 1.3, [p, ...this.chests], 16); this.addChest(s.x, s.z, R() < 0.2); }
    for (let i = this.chests.length - 1; i >= 0; i--) {
      const c = this.chests[i], l = Math.hypot(c.x - p.x, c.z - p.z);
      if (Math.abs(c.x - vf.x) < 19) fx.sprite(c.x, 0.7, c.z, c.grand ? 3.6 : 2.4, T.SOFT, c.grand ? [1.7, 0.55, 2.4] : [1.5, 0.9, 0.25], 0.24 + 0.08 * Math.sin(g.time * 3));
      if (!c.open && l < 1.75 && p.hp > 0) { c.open = 0.001; g.sfx('chest', 0.8, 1, c.x); }
      if (!c.open) continue;
      c.open += dt;
      c.mesh.rotation.z = Math.sin(c.open * 70) * 0.06; c.mesh.scale.multiplyScalar(1 + dt * 0.35);
      if (R() < dt * 50) fx.burst(c.x, 0.8, c.z, { n: 1, tile: T.STREAK, col: COL.gold, up: [3, 8], speed: [0.5, 2], size: [0.15, 0.3], life: [0.2, 0.4], stretch: 0.1 });
      if (c.open > 0.45) {
        c.mesh.removeFromParent(); this.chests.splice(i, 1);
        fx.explosion(c.x, c.z, 2, COL.gold, false); fx.rocks(c.x, c.z, 1.2, 9); g.view.shake(0.18); g.sfx('chest_open', 0.8, 1, c.x);
        for (let k = 0; k < 6; k++) this.gem(c.x, c.z, 1 + g.time / 90);
        this.relicAt(c.x, c.z, c.grand ? 'rare' : 'magic');
        if (c.grand || R() < 0.5) this.item(c.x + 1, c.z + 0.6, rollRarity(R, g.time / 60, c.grand ? 2.2 : 0.5));
      }
    }

    for (const s of this.shrines) {
      if (s.used) continue;
      const c = SHRINES[s.kind].color, l = Math.hypot(s.x - p.x, s.z - p.z), inside = l < 2.75 && p.hp > 0;
      s.charge = Math.max(0, s.charge + (inside ? dt / 1.1 : -dt * 1.5));
      s.ring.geometry.dispose(); s.ring.geometry = new THREE.RingGeometry(2.45, 2.7, 48, 1, 0, Math.max(0.001, Math.min(1, s.charge) * Math.PI * 2)).rotateX(-Math.PI / 2);
      if (Math.abs(s.x - vf.x) < 20) { fx.sprite(s.x, 2.4, s.z, 3.4, T.SOFT, c, 0.3 + 0.1 * Math.sin(g.time * 2.4 + s.x)); if (R() < dt * 9) fx.burst(s.x, 0.4, s.z, { n: 1, tile: T.SOFT, col: c, up: [1, 2.6], size: [0.1, 0.24], life: [0.9, 1.6], spread: 1.3, drag: 0.3 }); }
      if (s.charge < 1) continue;
      s.used = true; s.ring.visible = false;
      const S = SHRINES[s.kind];
      fx.explosion(s.x, s.z, 4, c, false); fx.pillar(s.x, s.z, 14, 1, c, 1.6, 1.4); fx.decal(D.RUNE, s.x, s.z, 7, c, 0.3, 3, true); g.view.shake(0.35); g.view.impact(0.5); g.sfx('shrine', 0.9, 1, s.x);
      g.ui.toast(S.name, S.text, '#' + new THREE.Color(Math.min(1, c[0] / 2.2), Math.min(1, c[1] / 2.2), Math.min(1, c[2] / 2.2)).getHexString());
      if (s.kind === 'trial') g.director.trial(s.x, s.z); else g.buff(s.kind, S.dur, S.mods, [c[0] * 0.5, c[1] * 0.5, c[2] * 0.5]);
    }
  }

  dispose() { this.group.removeFromParent(); this.gems.length = this.drops.length = 0; }
}
