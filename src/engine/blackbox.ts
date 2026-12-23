const RUN = 'harrowtide_run', ERR = 'harrowtide_error';
const read = <T>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') as T; } catch { return null; } };

interface Note { cls: string; time: number; hidden: boolean; at: number; build: string }
export interface Fault { text: string; at: number; build: string }

/**
 * iOS ends a page that uses too much memory without an error, then loads it again. The only trace is a run that was never closed,
 * so one is noted while it is going on and crossed out when it ends or the page is left on purpose.
 */
export class BlackBox {
  /** The run that was going on when the last visit stopped without a goodbye. */
  readonly broken = read<Note>(RUN);
  fault = read<Fault>(ERR);
  private open: Note | null = null; private next = 0;

  constructor(private build: string) {
    localStorage.removeItem(RUN);
    addEventListener('error', (e) => this.blame(e.message));
    addEventListener('unhandledrejection', (e) => this.blame(String((e.reason as Error)?.message ?? e.reason)));
    addEventListener('pagehide', () => this.close());
    document.addEventListener('visibilitychange', () => { if (this.open) { this.open.hidden = document.hidden; this.write(); } });
  }
  blame(text: string) { this.fault = { text: text.slice(0, 220), at: Date.now(), build: this.build }; localStorage.setItem(ERR, JSON.stringify(this.fault)); }
  private write() { localStorage.setItem(RUN, JSON.stringify(this.open)); }
  running(cls: string, time: number, now: number) {
    if (this.open && now < this.next) return;
    this.next = now + 4000;
    this.open = { cls, time, hidden: document.hidden, at: Date.now(), build: this.build };
    this.write();
  }
  close() { if (this.open) { this.open = null; localStorage.removeItem(RUN); } }
}
