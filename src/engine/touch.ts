export interface Button { key: string; x: number; y: number; r: number }
/** Where a finger has dragged from a button: direction on the screen, and 0..1 of the full pull. */
export interface Pull { x: number; y: number; k: number }
interface Press { key: string; ox: number; oy: number; x: number; y: number; t: number; mode: 'wait' | 'aim' | 'hold' }
interface Loose { ox: number; oy: number; t: number; moved: boolean }

export const RADIUS = 54; // of the stick
const DEAD = 8, SLOP = 12, PULL = 16, FULL = 92; // pixels
const HOLD = 190, TAP = 350, QUEUE = 550; // milliseconds

/**
 * Turns any number of fingers into a movement stick and key presses. It knows nothing about the page or the game, so it can be tested.
 * A tap casts when the finger lifts, a drag aims first, and a finger that rests holds the key down.
 */
export class Pad {
  buttons: Button[] = [];
  /** The stick starts wherever a finger lands left of this line. */
  split = 0;
  stick: { id: number; ox: number; oy: number; x: number; y: number } | null = null;
  private presses = new Map<number, Press>();
  private loose = new Map<number, Loose>();
  /** Casts asked for by a finger that has already lifted. They wait out the rest of a swing. */
  private queue = new Map<string, { until: number; pull: Pull | null }>();

  constructor(private out: { press(key: string): void; lift(key: string): void; tap(x: number, y: number): void }) {}

  private at(x: number, y: number): Button | null {
    let best: Button | null = null, bd = SLOP;
    for (const b of this.buttons) { const d = Math.hypot(b.x - x, b.y - y) - b.r; if (d < bd) { bd = d; best = b; } }
    return best;
  }

  down(id: number, x: number, y: number, t: number) {
    const b = this.at(x, y);
    if (b) {
      this.queue.delete(b.key);
      // A roll is a reflex, so it does not wait to see whether the finger will move.
      const now = b.key === 'dodge';
      this.presses.set(id, { key: b.key, ox: x, oy: y, x, y, t, mode: now ? 'hold' : 'wait' });
      if (now) this.out.press(b.key);
      return;
    }
    if (x < this.split && !this.stick) this.stick = { id, ox: x, oy: y, x, y };
    this.loose.set(id, { ox: x, oy: y, t, moved: false });
  }

  move(id: number, x: number, y: number) {
    const p = this.presses.get(id), s = this.stick, l = this.loose.get(id);
    if (p) { p.x = x; p.y = y; if (p.mode === 'wait' && Math.hypot(x - p.ox, y - p.oy) > PULL) p.mode = 'aim'; }
    if (l && Math.hypot(x - l.ox, y - l.oy) > SLOP) l.moved = true;
    if (s?.id !== id) return;
    s.x = x; s.y = y;
    // The base trails a finger that runs past the rim, so turning back answers at once.
    const d = Math.hypot(x - s.ox, y - s.oy);
    if (d > RADIUS) { s.ox += ((x - s.ox) / d) * (d - RADIUS); s.oy += ((y - s.oy) / d) * (d - RADIUS); }
  }

  up(id: number, t: number) {
    const p = this.presses.get(id), l = this.loose.get(id);
    this.presses.delete(id); this.loose.delete(id);
    if (this.stick?.id === id) this.stick = null;
    if (p) {
      if (p.mode === 'hold') this.out.lift(p.key);
      else { this.queue.set(p.key, { until: t + QUEUE, pull: this.pullOf(p) }); this.out.press(p.key); }
    } else if (l && !l.moved && t - l.t < TAP) this.out.tap(l.ox, l.oy);
  }
  /** The system took the finger away, for a call or a gesture of its own. Nothing is cast. */
  cancel(id: number) {
    const p = this.presses.get(id);
    if (p?.mode === 'hold') this.out.lift(p.key);
    this.presses.delete(id); this.loose.delete(id);
    if (this.stick?.id === id) this.stick = null;
  }

  tick(t: number) {
    for (const p of this.presses.values()) if (p.mode === 'wait' && t - p.t > HOLD) { p.mode = 'hold'; this.out.press(p.key); }
    for (const [k, q] of this.queue) if (t > q.until) { this.queue.delete(k); this.out.lift(k); }
  }
  /** The skill on this key has just been cast. */
  spent(key: string) { if (this.queue.delete(key)) this.out.lift(key); }
  /** Skills that are held rather than cast, such as a beam, start as soon as the finger moves. */
  steer(key: string) { for (const p of this.presses.values()) if (p.key === key && p.mode === 'aim') { p.mode = 'hold'; this.out.press(key); } }

  private pullOf(p: Press): Pull | null {
    const dx = p.x - p.ox, dy = p.y - p.oy, d = Math.hypot(dx, dy);
    return d > PULL ? { x: dx / d, y: dy / d, k: Math.min(1, (d - PULL) / (FULL - PULL)) } : null;
  }
  pull(key: string): Pull | null {
    for (const p of this.presses.values()) if (p.key === key) return this.pullOf(p);
    return this.queue.get(key)?.pull ?? null;
  }
  /** The key being aimed by a finger still on the screen. */
  get aiming(): string | null { for (const p of this.presses.values()) if (p.key !== 'dodge' && this.pullOf(p)) return p.key; return null; }
  touched(key: string) { for (const p of this.presses.values()) if (p.key === key) return true; return false; }
  /** Direction of the stick on the screen, or null inside the dead zone. */
  get steering(): { x: number; y: number } | null {
    const s = this.stick;
    if (!s) return null;
    const dx = s.x - s.ox, dy = s.y - s.oy, d = Math.hypot(dx, dy);
    return d > DEAD ? { x: dx / d, y: dy / d } : null;
  }
  /** Let go of every key. A thumb that stays on the stick through a level-up keeps steering afterwards. */
  drop() { this.presses.clear(); this.queue.clear(); }
  reset() { this.drop(); this.loose.clear(); this.stick = null; }
}

export interface Insets { top: number; right: number; bottom: number; left: number }
/**
 * Places the dodge button in the right thumb's corner with up to four skills around it and three more behind those.
 * Returns the dodge first, then the skills in order.
 */
export function cluster(n: number, w: number, h: number, safe: Insets): { x: number; y: number; r: number }[] {
  const k = Math.min(1.3, Math.max(0.94, h / 390)), cx = w - safe.right - 44 * k, cy = h - Math.max(safe.bottom, 8) - 42 * k, out = [{ x: cx, y: cy, r: 34 * k }];
  for (let i = 0; i < n; i++) {
    const far = i > 3, a = ((far ? [171, 138, 105][i - 4] : [188, 154.5, 121, 87.5][i]) * Math.PI) / 180, d = (far ? 160 : 102) * k;
    out.push({ x: cx + Math.cos(a) * d, y: cy - Math.sin(a) * d, r: (far ? 25 : 27) * k });
  }
  return out;
}
