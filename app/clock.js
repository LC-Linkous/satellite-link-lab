// The one clock every tab shares. Time is `start` (UTC, whole minutes) plus `offset` seconds, and
// both go in the share link, so a link reopens the same moment.

import { el } from './ui.js';
import { local } from './format.js';

export const RATES = [1, 10, 60, 300, 1800];
const DAY = 86400;
export const MAX_OFFSET = 30 * DAY;
const MIN_START = Date.UTC(1960, 0, 1) / 1000, MAX_START = Date.UTC(2055, 0, 1) / 1000;
export const utc = (ms) => `${new Date(ms).toISOString().slice(0, 19).replace('T', ' ')} UTC`;
const span = (s) => { const d = Math.floor(s / DAY), h = Math.floor((s % DAY) / 3600), m = Math.floor((s % 3600) / 60); return `+${d ? `${d} d ` : ''}${h} h ${String(m).padStart(2, '0')} min`; };

export class Clock {
  constructor(state = {}, nowMs = Date.now()) {
    const s = parseInt(state.t0, 10), o = parseFloat(state.dt), r = parseInt(state.rate, 10);
    this.start = Number.isFinite(s) ? Math.min(MAX_START, Math.max(MIN_START, s)) * 1000 : Math.floor(nowMs / 60000) * 60000;
    this.offset = Number.isFinite(o) ? Math.min(MAX_OFFSET, Math.max(0, o)) : 0;
    this.rate = RATES.includes(r) ? r : 60;
    this.playing = false;
  }
  get ms() { return this.start + this.offset * 1000; }
  getState() { return { t0: String(this.start / 1000), dt: String(+this.offset.toFixed(1)), rate: this.rate }; }

  /** Build the bar. onTick: time moved by itself. onSeek: a person moved it. onRestart: `start` changed.
   *  onNext: go to the next pass. */
  mount(host, { onTick, onSeek, onRestart, onNext }) {
    this.cb = { onTick, onSeek, onRestart };
    const b = (text, title, fn) => { const e = el('button', { type: 'button', class: 'btn btn-quiet btn-small', text, title, 'aria-label': title }); e.addEventListener('click', fn); return e; };
    this.playBtn = el('button', { type: 'button', class: 'btn btn-small clock-play', text: '▶ Play', title: 'Play or pause (space bar)' });
    this.playBtn.addEventListener('click', () => (this.playing ? this.pause() : this.play()));
    this.rateSel = el('select', { 'aria-label': 'Playback speed', class: 'clock-rate' }, RATES.map((r) => el('option', { value: r, text: `${r}×` })));
    this.rateSel.addEventListener('change', () => { this.rate = +this.rateSel.value; onSeek(); });
    this.range = el('input', { type: 'range', min: 0, max: DAY - 30, step: 30, 'aria-label': 'Time within the day', class: 'clock-range', title: '← and → move a minute, with Shift an hour' });
    this.range.addEventListener('input', () => { this.offset = Math.floor(this.offset / DAY) * DAY + (+this.range.value); this.sync(); onSeek(); });
    this.label = el('span', { class: 'clock-time' });
    this.here = el('span', { class: 'clock-here', title: 'On this device’s clock' });
    this.ago = el('span', { class: 'clock-offset' });
    const jump = (d) => { this.offset = Math.min(MAX_OFFSET, Math.max(0, this.offset + d)); this.sync(); onSeek(); };
    host.replaceChildren(
      this.playBtn, this.rateSel, Object.assign(b('−1 d', 'Back one day', () => jump(-DAY)), { id: 'clock-back' }), this.range, Object.assign(b('+1 d', 'Forward one day', () => jump(DAY)), { id: 'clock-on' }),
      el('span', { class: 'clock-text' }, this.label, this.here, this.ago),
      b('Next pass', 'Go to the next time the satellite rises here', onNext),
      b('Now', 'Start again from the present moment', () => { this.start = Math.floor(Date.now() / 60000) * 60000; this.offset = (Date.now() - this.start) / 1000; this.sync(); onRestart(); }),
    );
    this.sync();
  }

  /** Go to a moment, in UTC ms. It stays within the clock's reach: start to start + 30 days. */
  seek(ms) {
    this.offset = Math.min(MAX_OFFSET, Math.max(0, (ms - this.start) / 1000));
    this.sync(); this.cb.onSeek();
  }

  /** Move by some seconds, within the clock's reach. */
  step(s) { this.seek(this.ms + s * 1000); }

  /** Start the clock bar afresh at a moment, as a recording from some other day needs. */
  restartAt(ms) {
    const s = Math.min(MAX_START, Math.max(MIN_START, Math.floor(ms / 60000) * 60));
    this.pause();
    this.start = s * 1000; this.offset = Math.min(MAX_OFFSET, Math.max(0, (ms - this.start) / 1000));
    this.sync(); this.cb.onRestart();
  }

  sync() {
    if (!this.range) return;
    this.range.value = this.offset % DAY;
    this.rateSel.value = this.rate;
    this.label.textContent = utc(this.ms);
    const here = local(this.ms);
    this.here.textContent = here ? `${here} your time` : '';
    this.ago.textContent = span(this.offset);
    this.playBtn.textContent = this.playing ? '❚❚ Pause' : '▶ Play';
  }

  play() {
    if (this.playing) return;
    this.playing = true; this.last = null; this.sync();
    const step = (t) => {
      if (!this.playing) return;
      if (this.last !== null) {
        this.offset += Math.min(0.25, (t - this.last) / 1000) * this.rate; // a background tab does not leap ahead
        if (this.offset >= MAX_OFFSET) { this.offset = MAX_OFFSET; this.pause(); return; }
        this.sync(); this.cb.onTick();
      }
      this.last = t;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  pause() { if (!this.playing) return; this.playing = false; this.sync(); this.cb.onSeek(); }
}
