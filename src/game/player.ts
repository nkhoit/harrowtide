import * as THREE from 'three';
import { SKILL } from '../data/skills';
import { COL, T, type RGB } from '../engine/fx';
import type { Input } from '../engine/input';
import { FIRE, basicAttack, castParams, crystal, trail, weaponGlow, type Cast } from './casts';
import { cooldownOf } from './damage';
import type { Game } from './game';
import { CLASS_INFO } from './game';
import { AURA, Hero, type Cut } from './hero';
import { SLOTS } from './levelup';
import { attackOf } from './loot';

const R = Math.random;
interface Act { id: string; t: number; dur: number; at: number; fired: boolean; move: number; chan: boolean }
interface Travel { t: number; dur: number; sx: number; sz: number; dx: number; dz: number; arc: number; id: string; done?: () => void; pass?: (k: number) => void; last: number; hits: Set<number> }

/** Charges a movement skill can hold. */
const charges = (id: string, p: { n: number; x: number }) => (id === 'rift' || id === 'tempest' || id === 'rush' ? p.n : id === 'vault' ? 1 + p.x : 1);

function lightPool(c: [number, number, number]) {
  const m = new THREE.ShaderMaterial({ uniforms: { uC: { value: new THREE.Vector3(...c) }, uCrowd: { value: 0 } }, depthWrite: false, depthTest: false, /* not marked transparent: it must go over the horde but under the hero */ blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform vec3 uC; uniform float uCrowd; varying vec2 vP; void main(){ float r = length(vP), k = max(0., 1. - r / 1.9), ring = smoothstep(.05, .0, abs(r - .8)); gl_FragColor = vec4((uC * .5 + .1) * k * k * (.16 + uCrowd * .16) + uC * ring * (.07 + uCrowd * .45), 1.); }' });
  const o = new THREE.Mesh(new THREE.CircleGeometry(1.9, 32), m);
  o.rotation.x = -Math.PI / 2; o.renderOrder = 1;
  return o;
}

export class Player {
  x = 0; z = 0; y = 0; vx = 0; vz = 0; r = 0.45; kx = 0; kz = 0;
  hp = 100; max = 100; aim = 0; tx = 0; tz = 1; face = 0;
  safe = 0; hitGap = 0; veil = 0; sure = 0; absorbed = 0; chill = 0; killGlow = 0;
  ghost = { x: 0, z: 0 };
  cool: Record<string, { t: number; n: number }> = {}; // t: time until the next charge; n: charges spent
  dodges = 2; dodgeT = 0; swing = 0; private cuts: Cut[] = [];
  act: Act | null = null; travel: Travel | null = null;
  hero: Hero;
  private pool: THREE.Mesh; // a ring and a little light at the feet, seen through any crowd
  input!: Input;
  private lastFight = 0; private stepT = 0;

  constructor(private g: Game) {
    this.hero = new Hero(g.assets, g.cls);
    this.hero.equip(g.weapon.type, g.weapon.rarity);
    this.pool = lightPool(AURA[g.cls]);
    g.view.scene.add(this.hero.root, this.pool);
  }

  ready(id: string) { const c = this.cool[id]; return !c || c.n < charges(id, castParams(this.g, id).p); }
  /** 0 when ready, otherwise the fraction of cooldown left. For the HUD. */
  coolFrac(id: string): { left: number; frac: number; stock: number } {
    const c = this.cool[id], { p } = castParams(this.g, id), max = charges(id, p), full = cooldownOf(p.cd, this.g.s);
    return { left: c && c.n ? c.t : 0, frac: c && c.n >= max && full ? c.t / full : 0, stock: max > 1 ? max - (c?.n ?? 0) : 0 };
  }

  update(dt: number, real: number) {
    const g = this.g, I = this.input;
    for (const k of ['safe', 'hitGap', 'chill'] as const) this[k] = Math.max(0, this[k] - dt);
    if (this.veil > 0) { this.veil -= dt; this.hero.ghost = 1; if (this.veil <= 0) this.hero.ghost = 0; } else { this.ghost.x = this.x; this.ghost.z = this.z; }
    if (this.dodges < 2 && (this.dodgeT -= dt * (1 + g.s.dodge / 100)) <= 0) { this.dodges++; this.dodgeT = 2; }
    for (const id in this.cool) { const c = this.cool[id]; if (c.n > 0 && (c.t -= dt) <= 0) { c.n--; c.t = c.n ? cooldownOf(castParams(g, id).p.cd, g.s) : 0; } }
    if (this.hp > 0 && g.phase === 'play') { this.hp = Math.min(this.max, this.hp + (1.2 + g.s.regen + this.max * 0.004) * dt); this.control(dt, I); }
    else { this.vx = this.vz = 0; }

    if (this.travel) this.moveTravel(dt);
    else { this.x += (this.vx + this.kx) * dt; this.z += (this.vz + this.kz) * dt; }
    const f = Math.exp(-dt * 9); this.kx *= f; this.kz *= f;
    if (!this.travel?.arc) g.map.resolve(this, this.r);
    if (this.hp > 0 && !this.travel) this.shoulder();

    const fighting = g.time - this.lastFight < 0.55, sp = Math.hypot(this.vx, this.vz);
    this.face = this.travel ? Math.atan2(this.travel.dx, this.travel.dz) + (this.travel.id === 'vault' ? Math.PI : 0) : fighting || sp < 0.3 ? this.aim : Math.atan2(this.vx, this.vz);
    this.hero.root.position.set(this.x, this.y, this.z);
    this.hero.update(dt, this.vx, this.vz, this.face, this.travel ? 40 : 18);
    this.pool.position.set(this.x, 0.05, this.z); this.pool.visible = this.hp > 0;
    const crowd = (this.pool.material as THREE.ShaderMaterial).uniforms.uCrowd, press = Math.min(1, Math.max(0, (g.horde.near(this.x, this.z, 2.4).length - 5) / 9)); crowd.value += (press - crowd.value) * Math.min(1, dt * 4);
    // The staff's crystal gathers fire until the bolt leaves it.
    if (this.act?.id === 'attack' && !this.act.fired && g.weapon.type === 'staff') { const k = Math.min(1, this.act.t / this.act.at), t = this.hero.tip, col = attackOf(g.weapon).elem === 'cold' ? COL.cold : weaponGlow(g); g.fx.sprite(t.x, t.y, t.z, 0.35 + k * k * 0.75, T.SOFT, col, 0.15 + k * k * 0.5); if (R() < dt * 45) g.fx.burst(t.x, t.y, t.z, { n: 1, tile: T.SOFT, col, a: 0.8, size: [0.05, 0.1], spread: 0.6, inward: true, life: [0.08, 0.14] }); }
    if (sp > 2 && !this.travel && (this.stepT -= dt * sp) <= 0) { this.stepT = 2.5; g.sfx('step', 0.16, 0.85 + R() * 0.3); g.fx.burst(this.x, 0.08, this.z, { n: 1, tile: T.SMOKE2, col: COL.dust, a: 0.35, size: [0.35, 0.6], grow: 1.8, life: [0.3, 0.6], add: false }); }
    if (g.weapon.rarity === 'legendary' && R() < dt * 16) g.fx.burst(this.hero.tip.x, this.hero.tip.y, this.hero.tip.z, { n: 1, tile: T.SOFT, col: COL.gold, a: 0.8, size: [0.08, 0.2], up: [0.2, 1], life: [0.4, 0.8], spread: 0.3 });
    void real;
  }

  private control(dt: number, I: Input) {
    const g = this.g, a = I.aimOn(g.view.camera);
    this.tx = a.x; this.tz = a.z;
    if (Math.hypot(a.x - this.x, a.z - this.z) > 0.25) this.aim = Math.atan2(a.x - this.x, a.z - this.z);
    let mx = I.moveX, mz = I.moveZ;
    const l = Math.hypot(mx, mz);
    if (l > 0) { mx /= l; mz /= l; }
    const move = this.act ? (this.act.id === 'ironstorm' && g.has('hurricane') ? 1 : this.act.id === 'unmaking' && castParams(g, 'unmaking').lv >= 6 ? 1 : this.act.move) : 1;
    const top = CLASS_INFO[g.cls].speed * (1 + g.s.move / 100) * move * (this.chill > 0 ? 0.65 : 1), k = 1 - Math.exp(-dt * (l > 0 ? 17 : 22));
    this.vx += (mx * top - this.vx) * k; this.vz += (mz * top - this.vz) * k;

    if (I.take('dodge') && this.dodges > 0 && !this.travel?.arc) {
      this.dodges--; if (this.dodges === 1) this.dodgeT = 2;
      const d = l > 0 ? Math.atan2(mx, mz) : this.aim;
      this.act = null; this.hero.stop(); this.hero.play('dodge', 0.42);
      this.safe = Math.max(this.safe, 0.34);
      g.fx.dust(this.x, this.z, 0.7, 5); g.sfx('dodge', 0.6, 1);
      this.go('dodge', d, 4.6, 0.36);
      return;
    }
    if (this.travel) return;

    if (this.act) {
      const A = this.act;
      A.t += dt;
      if (!A.fired && A.t >= A.at) { A.fired = true; this.lastFight = g.time; if (A.id === 'attack') basicAttack(g, this.swing++, this.cuts); else this.fire(A.id); }
      if (A.t >= A.dur) {
        const slot = g.bar.slots.indexOf(A.id);
        if (A.chan && slot >= 0 && I.held(SLOTS[slot])) { A.t -= A.dur; A.fired = false; g.beat++; A.dur = SKILL[A.id].time / (1 + g.s.aspd / 100); A.at = A.dur * 0.5; g.channelT += A.dur; }
        else { if (A.chan) { this.hero.stop(); g.channelT = 0; } this.act = null; }
      } else if (A.chan) { const slot = g.bar.slots.indexOf(A.id); if (slot < 0 || !I.held(SLOTS[slot])) { this.act = null; this.hero.stop(); g.channelT = 0; } }
    }
    // The most recently pressed key wins, so holding several keys rolls through them as they come off cooldown.
    for (const key of I.order()) {
      const i = SLOTS.indexOf(key as never), id = i >= 0 ? g.bar.slots[i] : null;
      if (!id || !this.ready(id)) continue;
      const def = SKILL[id];
      if (!def.anim) { this.spend(id); this.lastFight = g.time; this.fire(id); continue; }
      if (this.act && !(this.act.chan && this.act.id !== id && !['ironstorm', 'unmaking'].includes(id)) && !(this.act.id === 'attack' && this.act.fired)) continue;
      this.begin(id);
      return;
    }
    if (!this.act && I.held('LMB') && !I.overUi) {
      const w = attackOf(g.weapon), dur = 1 / (g.weapon.aps * (1 + g.s.aspd / 100));
      if (g.time - this.lastFight > dur + 0.15) this.swing = 0; // a rested fighter opens with the first cut
      const anims = w.pattern === 'slam' ? ['slam'] : w.anims, clip = anims[this.swing % anims.length], { hit, from } = this.hero.strike(clip, dur);
      this.cuts = w.pattern === 'arc' || w.pattern === 'fling' ? trail(g, w.range * (1 + g.s.aoe / 100)) : [];
      const at = Math.min(dur * 0.9, this.cuts.length ? from : hit);
      this.act = { id: 'attack', t: 0, dur, at, fired: false, move: w.weight > 0.7 ? 0.5 : 0.68, chan: false };
      this.lastFight = g.time;
    }
  }

  private spend(id: string) {
    this.input.onCast?.(id);
    const c = (this.cool[id] ??= { t: 0, n: 0 }), cd = cooldownOf(castParams(this.g, id).p.cd * (id === 'glacial' && this.g.has('winterwalk') ? 0.5 : 1), this.g.s);
    if (cd <= 0) return;
    if (c.n === 0) c.t = cd;
    c.n++;
  }

  private begin(id: string) {
    const g = this.g, def = SKILL[id], { p, lv } = castParams(g, id), haste = 1 + g.s.aspd / 100;
    this.spend(id);
    this.lastFight = g.time;
    const chan = def.tags.includes('channel'), dur = def.time / haste;
    if (this.act?.chan) g.channelT = 0;
    const dist = Math.hypot(this.tx - this.x, this.tz - this.z);
    if (id === 'skyfall') {
      this.hero.stop(); this.hero.play('leap', def.time * 1.35);
      this.safe = Math.max(this.safe, def.time + 0.15); g.sfx('swing_h', 0.7, 0.7); g.fx.dust(this.x, this.z, 1.2, 7);
      this.go(id, this.aim, Math.min(9.5, dist), def.time, 3.6, () => this.fire(id));
    } else if (id === 'rush' || id === 'tempest' || id === 'glacial' || id === 'vault') {
      this.hero.stop();
      const reach = id === 'tempest' ? Math.max(1.5, Math.min(p.d, dist - 0.6)) : p.r, time = id === 'vault' ? 0.34 : reach / (id === 'tempest' ? 27 : 24);
      this.hero.play(id === 'tempest' ? 'kick' : id === 'vault' ? 'flip' : 'dash', id === 'tempest' ? time * 2 + 0.14 : id === 'vault' ? 0.44 : 0.3);
      this.safe = Math.max(this.safe, time + 0.12);
      if (id === 'vault') this.vault(lv, p);
      g.sfx(id === 'rush' ? 'swing_h' : 'dodge', 0.7, 0.9);
      const crystals = id === 'glacial' ? p.n * (g.has('winterwalk') ? 2 : 1) : 0;
      this.go(id, this.aim + (id === 'vault' ? Math.PI : 0), reach, time, 0, () => {
        if (id === 'tempest') this.fire(id);
        if (id === 'rush' && p.x) { g.fx.ring(this.x, this.z, 0.4, 4, [1.5, 0.9, 0.5], 0.4, 1); g.fx.dust(this.x, this.z, 2.4, 10); g.fx.rocks(this.x, this.z, 2, 10); g.view.shake(0.5); g.stop(0.06); g.sfx('slam', 0.9, 0.9); g.blast(this.x, this.z, 3.8 * (1 + g.s.aoe / 100), { mult: p.m * 1.2, elem: 'phys', tags: def.tags }, { knock: 11, lift: 4, weight: 0.8 }); }
      }, (k) => {
        const T_ = this.travel!;
        if (id === 'rush') {
          g.fx.burst(this.x, 0.5, this.z, { n: 2, tile: [T.SMOKE0, T.SMOKE2], col: COL.dust, a: 0.5, speed: [1, 3], size: [0.8, 1.4], life: [0.4, 0.7], grow: 1.6, add: false });
          for (const e of g.horde.near(this.x, this.z, 1.5, [])) if (!T_.hits.has(e.id)) { T_.hits.add(e.id); const s = Math.sign((e.x - this.x) * Math.cos(this.aim) - (e.z - this.z) * Math.sin(this.aim)) || 1; g.strike(e, { mult: p.m, elem: 'phys', tags: def.tags }, { dx: Math.sin(this.aim + s * 0.7), dz: Math.cos(this.aim + s * 0.7), knock: 14, lift: 3, stun: p.d, weight: 0.65 }); }
        }
        while (T_.last < crystals && k >= (T_.last + 0.5) / crystals) { T_.last++; crystal(this.cast(id), this.x + (R() - 0.5) * 0.7, this.z + (R() - 0.5) * 0.7, p.d, 2 * (1 + g.s.aoe / 100), p.m, lv >= 4 ? 60 : 25); if (lv >= 7) crystal(this.cast(id), this.x + (R() - 0.5), this.z + (R() - 0.5), p.d * 2.1, 2, p.m * 0.7, 60); }
        if (id === 'tempest' || id === 'glacial') { const c = id === 'glacial' ? COL.cold : COL.lightning; g.fx.burst(this.x, 1, this.z, { n: 2, tile: [T.SOFT, T.STREAK], col: c, a: 0.7, dir: this.aim + Math.PI, cone: 0.4, speed: [2, 7], size: [0.4, 0.9], life: [0.15, 0.35], grow: 0.4 }); }
      });
    } else {
      if (chan) this.hero.play(def.anim, id === 'ironstorm' ? 0.36 / haste : def.time / 0.12);
      const at = chan ? dur * 0.3 : Math.min(dur * 0.85, this.hero.strike(def.anim, dur).hit), blade = ({ reave: [2.4, 0.35, 0.2], cinderfall: COL.fire, cutthroat: [3, 0.25, 0.3] } as Record<string, RGB>)[id];
      if (def.anim === 'slam') g.sfx('swing_h', 0.5, 0.85);
      if (blade && !(id === 'reave' && lv >= 7)) trail(g, id === 'cinderfall' ? 3.4 : p.r, blade);
      this.act = { id, t: 0, dur, at, fired: false, move: def.move, chan };
    }
    // Skills near a bell make it toll.
    if (id !== 'bell' && !chan) for (const b of g.bells) if (Math.hypot(b.zone.x - this.x, b.zone.z - this.z) < b.zone.r + 1.5) g.arms.after(0.12, () => b.toll(0.8));
  }

  private vault(lv: number, p: { n: number; m: number; d: number }) {
    const g = this.g, n = p.n + g.s.proj;
    g.sfx('bow', 0.8, 1.1);
    for (let i = 0; i < n; i++) { const a = this.aim + (n === 1 ? 0 : (i / (n - 1) - 0.5) * Math.min(1.6, n * 0.14)); g.arms.fire({ x: this.x, y: 1.25, z: this.z, dir: a, speed: 27, r: 0.32, life: 0.6, spec: { mult: p.m, elem: 'phys', tags: SKILL.vault.tags }, look: 'arrow', col: COL.amber, pierce: 2 + g.s.pierce, opts: { knock: 6, weight: 0.25 } }); }
    if (p.d) { const x = this.x, z = this.z; g.arms.zone({ x, z, r: 2.6, t: p.d, every: 0.5, slow: 0.45, shape: g.fx.zone(x, z, 2.6, p.d, [0.5, 0.4, 0.25], 0.5), tick: () => g.blast(x, z, 2.6, { mult: 0.3, elem: 'phys', tags: SKILL.vault.tags, ailment: { bleed: 40 } }, { quiet: true, knock: 0 }), look: () => { for (let i = 0; i < 7; i++) g.fx.sprite(x + Math.sin(i * 2.4) * (0.6 + i * 0.27), 0.12, z + Math.cos(i * 2.4) * (0.6 + i * 0.27), 0.42, T.GLINT, [0.7, 0.65, 0.6], 0.6); } }); }
    if (lv >= 7) g.buff('vault', 3, { crit: 30 }, [1, 0.6, 0.15]);
  }

  cast(id: string, echo = false): Cast { const { lv, p } = castParams(this.g, id); return { g: this.g, id, lv, p, x: this.x, z: this.z, aim: this.aim, tx: this.tx, tz: this.tz, echo }; }
  private fire(id: string) {
    const g = this.g, c = this.cast(id), d = Math.hypot(c.tx - c.x, c.tz - c.z), max = 13;
    if (d > max) { c.tx = c.x + ((c.tx - c.x) / d) * max; c.tz = c.z + ((c.tz - c.z) / d) * max; }
    FIRE[id](c);
    const def = SKILL[id];
    if (g.s.echo && !def.tags.includes('channel') && !def.tags.includes('movement') && def.anim && R() * 100 < g.s.echo) g.arms.after(0.22, () => { if (this.hp > 0) { g.fx.hit(this.x, 1.6, this.z, 1.6, COL.gold); FIRE[id](this.cast(id, true)); } });
  }

  private go(id: string, dir: number, dist: number, dur: number, arc = 0, done?: () => void, pass?: (k: number) => void) {
    this.travel = { id, t: 0, dur: Math.max(0.05, dur), sx: this.x, sz: this.z, dx: Math.sin(dir) * dist, dz: Math.cos(dir) * dist, arc, done, pass, last: 0, hits: new Set() };
    this.act = null; this.lastFight = this.g.time;
  }
  private moveTravel(dt: number) {
    const T_ = this.travel!, k0 = T_.t / T_.dur;
    T_.t += dt;
    const k = Math.min(1, T_.t / T_.dur), e = (q: number) => (T_.arc ? q : 1 - (1 - q) ** 1.5), f = e(k) - e(k0);
    this.x += T_.dx * f; this.z += T_.dz * f;
    this.y = T_.arc ? 4 * T_.arc * k * (1 - k) : 0;
    this.vx = T_.dx / T_.dur * 0.3; this.vz = T_.dz / T_.dur * 0.3;
    T_.pass?.(k);
    if (k >= 1) { if (this.hero.acting === 'dash') this.hero.stop(); this.y = 0; this.travel = null; this.vx = this.vz = 0; this.g.map.resolve(this, this.r); T_.done?.(); }
  }
  /** Bodies push back a little, so a horde has substance without trapping the player. */
  private shoulder() {
    for (const e of this.g.horde.near(this.x, this.z, this.r)) {
      const dx = this.x - e.x, dz = this.z - e.z, d = Math.hypot(dx, dz) || 0.01, o = this.r + e.r * 0.85 - d;
      if (o <= 0) continue;
      const w = Math.min(0.75, e.def.mass / (e.def.mass + 3));
      this.x += (dx / d) * o * w * 0.5; this.z += (dz / d) * o * w * 0.5;
      if (!e.boss) { e.x -= (dx / d) * o * (1 - w) * 0.6; e.z -= (dz / d) * o * (1 - w) * 0.6; }
    }
  }
  dispose() { this.hero.dispose(); this.pool.removeFromParent(); (this.pool.material as THREE.Material).dispose(); this.pool.geometry.dispose(); }
  die() { this.act = null; this.travel = null; this.y = 0; this.hero.stop(); this.hero.play('death', 1.3); }
}
