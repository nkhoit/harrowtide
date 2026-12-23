import * as THREE from 'three';

const CODES: Record<string, string> = { KeyQ: 'Q', KeyE: 'E', KeyR: 'R', KeyT: 'T', KeyF: 'F', Space: 'dodge', KeyG: 'grab', Escape: 'pause' };
const BTN = ['LMB', 'MMB', 'RMB'];

/** Raw keyboard and mouse. Presses are buffered briefly so inputs made mid-swing are not lost. */
export class Input {
  moveX = 0; moveZ = 0;
  mx = innerWidth / 2; my = innerHeight / 2;
  overUi = false;
  enabled = true;
  onKey?: (k: string, e: KeyboardEvent) => void;
  /** Set on touch devices, where the aim is chosen rather than pointed. */
  point: THREE.Vector3 | null = null;
  onCast?: (id: string) => void;
  onRelease?: () => void;
  private down = new Map<string, number>(); // key -> press order
  private tapped = new Map<string, number>(); // key -> time of last press
  private dirs = new Set<string>();
  private seq = 0;
  private ray = new THREE.Raycaster(); private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); private hit = new THREE.Vector3(0, 0, 1); private ndc = new THREE.Vector2();

  constructor(canvas: HTMLElement) {
    const press = (k: string) => this.press(k);
    addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.code === 'Tab' || (e.ctrlKey && ['KeyS', 'KeyD', 'KeyF', 'KeyR'].includes(e.code) && this.enabled)) e.preventDefault();
      if (e.repeat) return;
      this.onKey?.(e.code, e);
      const m = /^(KeyW|KeyA|KeyS|KeyD|Arrow\w+)$/.exec(e.code);
      if (m) { this.dirs.add(e.code); this.axes(); }
      if (CODES[e.code]) press(CODES[e.code]);
    });
    addEventListener('keyup', (e) => { this.dirs.delete(e.code); this.axes(); if (CODES[e.code]) this.down.delete(CODES[e.code]); });
    canvas.addEventListener('pointerdown', (e) => { if (BTN[e.button]) press(BTN[e.button]); if (e.button === 1) e.preventDefault(); });
    canvas.addEventListener('mousedown', (e) => e.preventDefault());
    // Additional buttons arrive as mouse events once the first is held.
    addEventListener('mousedown', (e) => { if (e.target === canvas && BTN[e.button]) press(BTN[e.button]); if (e.button === 1) e.preventDefault(); });
    addEventListener('mouseup', (e) => this.down.delete(BTN[e.button]));
    addEventListener('pointerup', (e) => this.down.delete(BTN[e.button]));
    addEventListener('mousemove', (e) => { this.mx = e.clientX; this.my = e.clientY; this.overUi = e.target !== canvas; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('auxclick', (e) => e.preventDefault());
    addEventListener('blur', () => this.release());
  }
  /** `ago` makes a press count as older than it is, so that others come first. */
  press(k: string, ago = 0) { if (!this.down.has(k)) { this.down.set(k, ++this.seq); this.tapped.set(k, performance.now() - ago); } }
  lift(k: string) { this.down.delete(k); }
  axes() {
    const h = (a: string, b: string) => +(this.dirs.has(a) || this.dirs.has(b));
    this.moveX = h('KeyD', 'ArrowRight') - h('KeyA', 'ArrowLeft');
    this.moveZ = h('KeyS', 'ArrowDown') - h('KeyW', 'ArrowUp');
  }
  release() { this.down.clear(); this.tapped.clear(); this.dirs.clear(); this.axes(); this.onRelease?.(); }
  held(k: string) { return this.down.has(k) || performance.now() - (this.tapped.get(k) ?? -1e9) < 170; }
  /** True once per press. */
  take(k: string) { const t = this.tapped.get(k); if (t === undefined || performance.now() - t > 200) return false; this.tapped.delete(k); return true; }
  order(): string[] {
    const now = performance.now(), keys = new Set([...this.down.keys(), ...[...this.tapped].filter(([, t]) => now - t < 170).map(([k]) => k)]);
    return [...keys].sort((a, b) => (this.tapped.get(b) ?? 0) - (this.tapped.get(a) ?? 0));
  }
  aimOn(cam: THREE.Camera): THREE.Vector3 {
    if (this.point) return this.point;
    this.ndc.set((this.mx / innerWidth) * 2 - 1, -(this.my / innerHeight) * 2 + 1);
    this.ray.setFromCamera(this.ndc, cam);
    // Aim at chest height so the cursor lands on bodies rather than behind them.
    this.plane.constant = -0.6;
    this.ray.ray.intersectPlane(this.plane, this.hit);
    return this.hit;
  }
}
