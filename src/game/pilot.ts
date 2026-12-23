import * as THREE from 'three';
import { SKILL } from '../data/skills';
import type { FxShape } from '../engine/fx';
import type { Input } from '../engine/input';
import type { Pad, Pull } from '../engine/touch';
import { castParams } from './casts';
import type { Game } from './game';
import type { Enemy } from './horde';
import { SLOTS } from './levelup';
import { attackOf } from './loot';
import { away, pick, shapeOf, weaponShape, worthIt } from './target';

/** The camera looks down at an angle, so ground running up the screen is foreshortened. Undoing it sends things where the finger points. */
const TILT = 0.82;
const FAR = 11;
interface Aim { x: number; z: number; foe?: Enemy }

/**
 * Plays the parts of a touch run that have no finger to spare: it swings the weapon when something is in reach, finds targets for
 * tapped skills, and casts the skills left on automatic. Everything goes through Input, as if a very quick player had a mouse.
 */
export class Pilot {
  private foe: Enemy | null = null; // what the weapon is swinging at
  private lock: { id: string; aim: Aim; dx: number; dz: number } | null = null; // where the skill being cast was sent
  private next: { id: string; aim: Aim } | null = null;
  private mine = new Set<string>(); // keys held for automatic skills
  private frame = 0; private steered = false; private pushed = false;
  private mark: FxShape | null = null; private path: FxShape | null = null;
  private at = new THREE.Vector3(0, 0.6, 1);
  private g: Game | null = null;

  constructor(private pad: Pad, private input: Input, private isAuto: (id: string) => boolean) {
    input.point = this.at;
    input.onCast = (id) => this.cast(id);
    input.onRelease = () => { pad.drop(); this.mine.clear(); };
  }
  /** A new run: every finger starts over. */
  reset() { this.pad.reset(); this.foe = this.lock = this.next = this.mark = this.path = null; this.mine.clear(); }

  private cast(id: string) {
    const g = this.g, key = g && SLOTS[g.bar.slots.indexOf(id)];
    if (!g || !key) return;
    const aim = this.next?.id === id ? this.next.aim : { x: this.at.x, z: this.at.z };
    this.lock = { id, aim, dx: aim.x - g.p.x, dz: aim.z - g.p.z };
    this.pad.spent(key);
  }

  update(g: Game, dt: number) {
    this.g = g; this.frame++;
    this.pad.tick(performance.now());
    const I = this.input, p = g.p, dir = this.pad.steering;
    I.overUi = false;
    if (dir) { const z = dir.y / TILT, l = Math.hypot(dir.x, z); I.moveX = dir.x / l; I.moveZ = z / l; this.steered = true; }
    else if (this.steered || this.pushed) { this.steered = this.pushed = false; I.axes(); }
    if (g.phase !== 'play' || p.hp <= 0) return;

    // Only what the player can see. Things further up the screen are further away than those below.
    const foes = g.horde.near(p.x, p.z, FAR, []).filter((e) => e.z - p.z < 6.5 && e.z - p.z > -9.5), going = Math.hypot(I.moveX, I.moveZ) > 0.1;
    if (!going && this.pad.touched('dodge') && p.dodges > 0) {
      // A roll with no direction goes away from trouble rather than into it.
      const out = away(foes, p.x, p.z);
      if (out) { I.moveX = out.x; I.moveZ = out.z; this.pushed = true; }
    }

    this.automatic(g, foes);
    const dragged = this.pad.aiming, held = dragged && g.bar.slots[SLOTS.indexOf(dragged as never)];
    if (held && SKILL[held].tags.includes('channel')) this.pad.steer(dragged);
    const w = attackOf(g.weapon), blade = pick(weaponShape(w, 1 + g.s.aoe / 100), foes, p.x, p.z, this.foe);
    this.foe = blade?.foe ?? null;
    // Swinging slows the hero down, so a blade is kept still while running from whatever it could reach.
    const fleeing = blade && going && w.tags.includes('melee') && (blade.x - p.x) * I.moveX + (blade.z - p.z) * I.moveZ < -0.5 * Math.hypot(blade.x - p.x, blade.z - p.z);
    if (blade && !fleeing) I.press('LMB'); else I.lift('LMB');

    this.next = null;
    for (const key of I.order()) {
      const id = g.bar.slots[SLOTS.indexOf(key as never)];
      if (id && p.ready(id)) { this.next = { id, aim: this.aimFor(g, id, key, foes) }; break; }
    }
    const l = this.lock, busy = l && (p.travel?.id === l.id || p.act?.id === l.id) ? l : null;
    let aim: Aim;
    if (busy) {
      const key = SLOTS[g.bar.slots.indexOf(busy.id)];
      if (p.act?.chan) aim = this.sweep(g, this.aimFor(g, busy.id, key, foes), dt * 7); // a beam or a spin follows the fight
      else aim = busy.aim.foe?.alive ? busy.aim.foe : { x: p.x + busy.dx, z: p.z + busy.dz };
    } else aim = this.next?.aim ?? blade ?? (going ? { x: p.x + I.moveX * 4, z: p.z + I.moveZ * 4 } : { x: p.x + Math.sin(p.aim) * 4, z: p.z + Math.cos(p.aim) * 4 });
    this.at.set(aim.x, 0.6, aim.z);
    this.show(g);
  }

  /** Where a skill on `key` should go: where the finger drags, otherwise a sensible target. */
  private aimFor(g: Game, id: string, key: string, foes: Enemy[]): Aim {
    const p = g.p, I = this.input, s = shapeOf(id, castParams(g, id).p), pull = this.pad.pull(key), going = Math.hypot(I.moveX, I.moveZ) > 0.1;
    if (pull) return this.pulled(g, pull, s.reach);
    if (s.kind === 'dash' || s.kind === 'flee') {
      const back = s.kind === 'flee' ? -1 : 1, out = going ? { x: I.moveX, z: I.moveZ } : away(foes, p.x, p.z);
      return out ? { x: p.x + out.x * s.reach * back, z: p.z + out.z * s.reach * back } : { x: p.x + Math.sin(p.aim) * s.reach, z: p.z + Math.cos(p.aim) * s.reach };
    }
    const t = pick(s.kind === 'self' ? { ...s, kind: 'near' } : s, foes, p.x, p.z, this.lock?.id === id ? this.lock.aim.foe : null);
    if (t) return { x: t.x, z: t.z, foe: s.kind === 'point' ? undefined : t.foe };
    return going ? { x: p.x + I.moveX * 5, z: p.z + I.moveZ * 5 } : { x: p.x + Math.sin(p.aim) * 5, z: p.z + Math.cos(p.aim) * 5 };
  }
  private pulled(g: Game, pull: Pull, reach: number): Aim {
    const z = pull.y / TILT, l = Math.hypot(pull.x, z), d = Math.max(1.5, reach * (0.25 + 0.75 * pull.k));
    return { x: g.p.x + (pull.x / l) * d, z: g.p.z + (z / l) * d };
  }
  /** Turns a held beam toward its target instead of letting it jump there. */
  private sweep(g: Game, to: Aim, most: number): Aim {
    const p = g.p, want = Math.atan2(to.x - p.x, to.z - p.z), off = Math.atan2(Math.sin(want - p.aim), Math.cos(want - p.aim)), a = p.aim + Math.max(-most, Math.min(most, off)), d = Math.max(2, Math.hypot(to.x - p.x, to.z - p.z));
    return { x: p.x + Math.sin(a) * d, z: p.z + Math.cos(a) * d };
  }

  private automatic(g: Game, foes: Enemy[]) {
    g.bar.slots.forEach((id, i) => {
      const key = SLOTS[i], on = !!id && this.isAuto(id);
      if (!on) { if (this.mine.delete(key)) this.input.lift(key); return; }
      if ((this.frame + i) % 6) return;
      const { p } = castParams(g, id), want = g.p.ready(id) && worthIt(id, p, foes, g.p.x, g.p.z, g.p.hp / g.p.max);
      // Pressed as though long ago, so a skill the player taps always goes first.
      if (want) { this.mine.add(key); this.input.press(key, 1000); } else if (this.mine.delete(key)) this.input.lift(key);
    });
  }

  /** The aim of a dragged skill, drawn on the ground. */
  private show(g: Game) {
    const key = this.pad.aiming, id = key && g.bar.slots[SLOTS.indexOf(key as never)], end = (s: FxShape | null) => { if (s) s.d = s.t; return null; };
    if (!id) { this.mark = end(this.mark); this.path = end(this.path); return; }
    const p = g.p, s = shapeOf(id, castParams(g, id).p), a = this.aimFor(g, id, key!, []), dx = a.x - p.x, dz = a.z - p.z, d = Math.hypot(dx, dz), spot = s.kind === 'point', gold: [number, number, number] = p.ready(id) ? [0.9, 0.62, 0.24] : [0.35, 0.33, 0.3];
    const draw = (q: FxShape | null, x: number, z: number, args: [number, number, number, number], yaw = 0) => {
      const o = q?.on ? q : g.fx.shape('tele', x, 0.05, z, 1e9, gold, args, yaw);
      o.mesh.position.set(x, 0.05, z); o.mesh.rotation.y = yaw; (o.u.uA.value as THREE.Vector4).set(...args); (o.u.uC.value as THREE.Vector3).set(...gold);
      return o;
    };
    const back = s.kind === 'flee' ? Math.PI : 0;
    this.path = draw(this.path, p.x, p.z, [spot ? d : Math.max(3, s.reach), spot ? 0.12 : Math.min(1.6, Math.max(0.5, s.kind === 'cone' ? 0.9 : s.wide)), 0, 1], Math.atan2(dx, dz) + back);
    this.mark = spot ? draw(this.mark, a.x, a.z, [Math.min(s.wide, 5), 0, 0, 0]) : end(this.mark);
  }
}
