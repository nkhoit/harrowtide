import type { Hotbar } from '../game/levelup';
import type { Input } from '../engine/input';
import { SLOTS } from '../game/levelup';
import { startsAuto } from '../game/target';
import { Pad, RADIUS, cluster, type Insets } from '../engine/touch';
import { el, type Hud } from './hud';

/** The on-screen stick and buttons. The hotbar's own slots become the buttons, so cooldowns and icons are drawn in one place. */
export class TouchUi {
  pad: Pad;
  private layer = el('div', { id: 'pad' }, '<div id="stick"><i></i></div>');
  private stick = this.layer.firstElementChild as HTMLElement;
  private probe = el('div', { id: 'probe' });
  /** Which skills cast by themselves in this run. */
  private auto = new Map<string, boolean>();
  private bar: Hotbar | null = null;

  constructor(private hud: Hud, input: Input, private saved: Record<string, boolean>, private save: () => void, pause: () => void) {
    this.pad = new Pad({ press: (k) => input.press(k), lift: (k) => input.lift(k), tap: (x, y) => hud.tap(x, y) });
    const halt = el('button', { id: 'halt', className: 'btn', ariaLabel: 'Pause' }, '<i></i><i></i>'), on = (n: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel', f: (e: PointerEvent) => void) => this.layer.addEventListener(n, f);
    halt.addEventListener('click', pause);
    hud.root.prepend(this.layer); hud.root.append(halt, this.probe);
    hud.touch = this;
    on('pointerdown', (e) => { this.layer.setPointerCapture(e.pointerId); this.pad.down(e.pointerId, e.clientX, e.clientY, performance.now()); });
    on('pointermove', (e) => this.pad.move(e.pointerId, e.clientX, e.clientY));
    on('pointerup', (e) => this.pad.up(e.pointerId, performance.now()));
    on('pointercancel', (e) => this.pad.cancel(e.pointerId));
    // Refusing the touch keeps Safari from swiping back a page, selecting text or zooming under a thumb.
    this.layer.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    // Should the system ever swallow the end of a touch, an empty screen still means nothing is held.
    for (const n of ['touchend', 'touchcancel'] as const) addEventListener(n, (e) => { if (!e.touches.length && this.pad.stick) { this.pad.reset(); input.release(); } });
    addEventListener('resize', () => this.layout());
  }

  isAuto(id: string) { return this.auto.get(id) ?? false; }
  /** The player's choice for a skill is kept for later runs. */
  setAuto(id: string, on: boolean) { this.auto.set(id, on); this.saved[id] = on; this.save(); }
  reset() { this.auto.clear(); this.bar = null; }

  private insets(): Insets { const s = getComputedStyle(this.probe), n = (v: string) => parseFloat(v) || 0; return { top: n(s.paddingTop), right: n(s.paddingRight), bottom: n(s.paddingBottom), left: n(s.paddingLeft) }; }

  layout(bar = this.bar) {
    if (!bar) return;
    this.bar = bar;
    for (const id of bar.owned) if (!this.auto.has(id)) this.auto.set(id, this.saved[id] ?? startsAuto(id, bar.owned.filter((o) => this.auto.get(o) === false).length));
    const w = innerWidth, h = innerHeight, safe = this.insets(), at = bar.slots.map((_, i) => i).filter((i) => bar.slots[i]), thumb = at.filter((i) => !this.isAuto(bar.slots[i]!)), self = at.filter((i) => this.isAuto(bar.slots[i]!)), spots = cluster(thumb.length, w, h, safe);
    const place = (e: HTMLElement, x: number, y: number, r: number) => { e.style.cssText = `left:${(x - r).toFixed(1)}px;top:${(y - r).toFixed(1)}px;width:${(r * 2).toFixed(1)}px;height:${(r * 2).toFixed(1)}px`; };
    const slot = (i: number) => this.hud.root.querySelector<HTMLElement>(`.slot[data-slot="${i}"]`)!;
    place(this.hud.root.querySelector('#dodge')!, spots[0].x, spots[0].y, spots[0].r);
    thumb.forEach((i, k) => { place(slot(i), spots[k + 1].x, spots[k + 1].y, spots[k + 1].r); slot(i).classList.remove('self'); });
    self.forEach((i, k) => { place(slot(i), w / 2 + (k - (self.length - 1) / 2) * 42, h - Math.max(safe.bottom, 8) - 20, 18); slot(i).classList.add('self'); });
    this.pad.buttons = [{ key: 'dodge', ...spots[0] }, ...thumb.map((i, k) => ({ key: SLOTS[i], ...spots[k + 1] }))];
    this.pad.split = w * 0.46;
  }

  update() {
    const s = this.pad.stick, st = this.stick.style;
    this.stick.classList.toggle('on', !!s);
    if (s) { st.transform = `translate(${(s.ox - RADIUS).toFixed(1)}px, ${(s.oy - RADIUS).toFixed(1)}px)`; (this.stick.firstElementChild as HTMLElement).style.transform = `translate(${(s.x - s.ox).toFixed(1)}px, ${(s.y - s.oy).toFixed(1)}px)`; }
    else if (st.transform) { st.transform = ''; (this.stick.firstElementChild as HTMLElement).style.transform = ''; }
    for (const b of this.pad.buttons) (b.key === 'dodge' ? this.hud.root.querySelector('#dodge')! : this.hud.root.querySelector(`.slot[data-slot="${SLOTS.indexOf(b.key as never)}"]`)!).classList.toggle('held', this.pad.touched(b.key));
  }
}

/**
 * Browsers only make clicks from a finger that is alone on the screen, so a button would ignore the right thumb while the left one steers.
 * This presses buttons from the touches themselves, once each.
 */
export function tapButtons() {
  const from = new Map<number, { x: number; y: number; b: HTMLElement }>();
  addEventListener('touchstart', (e) => { for (const t of e.changedTouches) { const b = (t.target as HTMLElement).closest?.<HTMLElement>('button, [data-tap]'); if (b) from.set(t.identifier, { x: t.clientX, y: t.clientY, b }); } }, { passive: true });
  addEventListener('touchcancel', (e) => { for (const t of e.changedTouches) from.delete(t.identifier); });
  addEventListener('touchend', (e) => {
    for (const t of e.changedTouches) {
      const f = from.get(t.identifier);
      from.delete(t.identifier);
      if (!f || Math.hypot(t.clientX - f.x, t.clientY - f.y) > 14) continue;
      if (e.cancelable) e.preventDefault(); // no second click from the browser
      f.b.click();
    }
  }, { passive: false });
}
