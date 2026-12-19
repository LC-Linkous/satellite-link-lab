// A small canvas plotter: linear or log axes, lines, stems, points, bands, text, heat maps.
// One Plot per canvas; call begin() for every redraw, then add marks in data coordinates.

// Plot palettes for the light and dark themes. COLORS is the live palette: tabs read it at draw
// time, and setPlotTheme() swaps its values when the theme changes.
export const PALETTES = {
  light: {
    bg: '#ffffff', ink: '#1c1c1a', ink2: '#5a5955', grid: '#ebe9e4', axis: '#b9b6ae',
    blue: '#1f5fbf', orange: '#c2570c', gray: '#8a8984', green: '#2d7a3a', purple: '#6344b8', red: '#c0392b', teal: '#1f7a78',
    faint: '#b9b6ae', faint2: '#cfccc4', faint3: '#d0cdc5',
    bandBlue: 'rgba(31,95,191,0.08)', bandBlueStrong: 'rgba(31,95,191,0.35)', bandWarn: 'rgba(179,92,0,0.07)',
    legendBg: 'rgba(255,255,255,0.88)', labelBg: 'rgba(255,255,255,0.8)',
    okBand: 'rgba(45,122,58,0.09)', badBand: 'rgba(192,57,43,0.22)',
  },
  dark: {
    bg: '#1f2024', ink: '#ecebe7', ink2: '#a9a8a2', grid: '#2f3035', axis: '#4b4c52',
    blue: '#74a7ff', orange: '#f29a4a', gray: '#9b9a95', green: '#63c873', purple: '#b79cff', red: '#ff6f6f', teal: '#4fd1c5',
    faint: '#6a6b71', faint2: '#4f5056', faint3: '#45464c',
    bandBlue: 'rgba(116,167,255,0.13)', bandBlueStrong: 'rgba(116,167,255,0.45)', bandWarn: 'rgba(242,154,74,0.11)',
    legendBg: 'rgba(31,32,36,0.9)', labelBg: 'rgba(31,32,36,0.85)',
    okBand: 'rgba(99,200,115,0.10)', badBand: 'rgba(255,111,111,0.28)',
  },
};

export const COLORS = { ...PALETTES.light };

export function setPlotTheme(name) {
  Object.assign(COLORS, PALETTES[name] ?? PALETTES.light);
}

const FONT = '11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export function niceTicks(min, max, count = 6) {
  if (!(max > min)) return [min];
  const span = max - min, raw = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count + 1) ?? 10 * mag;
  const out = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

/** Ticks for a log axis: every decade, plus 2 and 5 when there is room. */
export function logTicks(min, max, widthPx = 400) {
  const out = [], d0 = Math.floor(Math.log10(min)), d1 = Math.ceil(Math.log10(max));
  const perDecade = widthPx / Math.max(1, d1 - d0);
  const mult = perDecade > 140 ? [1, 2, 5] : [1];
  for (let d = d0; d <= d1; d++) for (const m of mult) { const v = m * 10 ** d; if (v >= min * (1 - 1e-9) && v <= max * (1 + 1e-9)) out.push(v); }
  return out;
}

/** Engineering label: 1500 -> 1.5k, 0.002 -> 2m. */
export function fmtEng(v, unit = '') {
  if (v === 0) return `0${unit ? ' ' + unit : ''}`;
  const pre = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
  const a = Math.abs(v);
  const [s, p] = pre.find(([s]) => a >= s * 0.9995) ?? pre[pre.length - 1];
  return `${+(v / s).toPrecision(3)}${unit || p ? ' ' : ''}${p}${unit}`;
}

export function fmtTick(v) {
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e4 || a < 1e-3) return v.toExponential(0).replace('e+', 'e');
  return String(+v.toPrecision(4));
}

export class Plot {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }

  /** Size the backing store to the element and set up axes. */
  begin({ x, y, xLabel = '', yLabel = '', ylog = false, xlog = false, equal = false, xTicks, yTicks, yFmt = fmtTick, xFmt = fmtTick, padRight = 12, padLeft = null } = {}) {
    const c = this.canvas, dpr = window.devicePixelRatio || 1;
    const w = Math.max(50, c.clientWidth), h = Math.max(50, c.clientHeight);
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = COLORS.bg; ctx.fillRect(0, 0, w, h);
    this.w = w; this.h = h; this.ylog = ylog; this.xlog = xlog;
    // padLeft widens the gutter for row labels drawn outside the plot (bar charts)
    const L = padLeft ?? (yLabel ? 58 : 46), B = xLabel ? 36 : 22, T = 10;
    let px = { l: L, r: w - padRight, t: T, b: h - B };
    let [x0, x1] = x, [y0, y1] = y;
    if (equal) {
      // same scale on both axes: widen the narrower span
      const sx = (x1 - x0) / (px.r - px.l), sy = (y1 - y0) / (px.b - px.t);
      if (sx > sy) { const c0 = (y0 + y1) / 2, half = sx * (px.b - px.t) / 2; y0 = c0 - half; y1 = c0 + half; }
      else { const c0 = (x0 + x1) / 2, half = sy * (px.r - px.l) / 2; x0 = c0 - half; x1 = c0 + half; }
    }
    this.xr = [x0, x1]; this.yr = [y0, y1]; this.px = px;
    const ly = (v) => Math.log10(Math.max(v, 1e-300));
    this.X = xlog ? (v) => px.l + (ly(v) - ly(x0)) / (ly(x1) - ly(x0)) * (px.r - px.l)
      : (v) => px.l + (v - x0) / (x1 - x0) * (px.r - px.l);
    this.Y = ylog ? (v) => px.b - (ly(v) - ly(y0)) / (ly(y1) - ly(y0)) * (px.b - px.t)
      : (v) => px.b - (v - y0) / (y1 - y0) * (px.b - px.t);

    ctx.font = FONT; ctx.lineWidth = 1;
    const xt = xTicks ?? (xlog ? logTicks(x0, x1, px.r - px.l) : niceTicks(x0, x1, Math.max(3, Math.floor((px.r - px.l) / 80))));
    let yt = yTicks;
    if (!yt) {
      if (ylog) { yt = []; for (let e = Math.ceil(ly(y0)); e <= Math.floor(ly(y1)); e++) yt.push(Math.pow(10, e)); }
      else yt = niceTicks(y0, y1, Math.max(3, Math.floor((px.b - px.t) / 36)));
    }
    ctx.strokeStyle = COLORS.grid; ctx.fillStyle = COLORS.ink2;
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (const v of xt) {
      const X = Math.round(this.X(v)) + 0.5;
      if (X < px.l - 1 || X > px.r + 1) continue;
      ctx.beginPath(); ctx.moveTo(X, px.t); ctx.lineTo(X, px.b); ctx.stroke();
      // keep the label on the canvas: the one at the right-hand end would otherwise be clipped
      const lbl = xFmt(v), half = ctx.measureText(lbl).width / 2;
      ctx.fillText(lbl, Math.min(Math.max(X, half + 1), w - half - 1), px.b + 4);
    }
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (const v of yt) {
      const Y = Math.round(this.Y(v)) + 0.5;
      if (Y < px.t - 1 || Y > px.b + 1) continue;
      ctx.beginPath(); ctx.moveTo(px.l, Y); ctx.lineTo(px.r, Y); ctx.stroke();
      // a log axis defaults to 1e3 notation, but honours yFmt when the caller supplies one
      ctx.fillText(ylog && yFmt === fmtTick ? `1e${Math.round(Math.log10(v))}` : yFmt(v), px.l - 5, Y);
    }
    ctx.strokeStyle = COLORS.axis;
    ctx.strokeRect(px.l + 0.5, px.t + 0.5, px.r - px.l, px.b - px.t);
    if (xLabel) { ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(xLabel, (px.l + px.r) / 2, h - 3); }
    if (yLabel) {
      ctx.save(); ctx.translate(12, (px.t + px.b) / 2); ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(yLabel, 0, 0); ctx.restore();
    }
    ctx.save();
    ctx.beginPath(); ctx.rect(px.l, px.t, px.r - px.l, px.b - px.t); ctx.clip();
    this.clipped = true;
    return this;
  }

  /** Release the plot-area clip (for drawing labels outside it). */
  end() { if (this.clipped) { this.ctx.restore(); this.clipped = false; } }

  /**
   * Polyline in data coordinates. NaN breaks the line. The full curve is drawn unless there are
   * more than ~6 samples per device pixel; then each device-pixel column keeps its first, lowest,
   * highest and last sample in time order (M4 reduction), which draws the same picture as the
   * full curve, so a 20 000-sample carrier is still quick and a sine is still smooth.
   */
  line(xs, ys, { color = COLORS.blue, width = 1.5, dash = null, alpha = 1 } = {}) {
    const ctx = this.ctx, n = xs.length, dpr = window.devicePixelRatio || 1;
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.globalAlpha = alpha;
    ctx.setLineDash(dash ?? []); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath();
    const cols = Math.ceil((this.px.r - this.px.l) * dpr);
    let pen = false;
    const to = (X, Y) => { if (pen) ctx.lineTo(X, Y); else { ctx.moveTo(X, Y); pen = true; } };
    if (n > 6 * cols) {
      let col = null, fX = 0, fY = 0, lX = 0, lY = 0, mnX = 0, mnY = 0, mxX = 0, mxY = 0, iMn = 0, iMx = 0;
      const flush = () => {
        if (col === null) return;
        to(fX, fY);
        if (iMn < iMx) { to(mnX, mnY); to(mxX, mxY); } else { to(mxX, mxY); to(mnX, mnY); }
        to(lX, lY);
      };
      for (let i = 0; i < n; i++) {
        if (!Number.isFinite(ys[i])) { flush(); col = null; pen = false; continue; }
        const X = this.X(xs[i]), Y = this.Y(ys[i]), c = Math.floor((X - this.px.l) * dpr);
        if (c !== col) { flush(); col = c; fX = lX = mnX = mxX = X; fY = lY = mnY = mxY = Y; iMn = iMx = i; }
        else {
          lX = X; lY = Y;
          if (Y < mnY) { mnY = Y; mnX = X; iMn = i; }
          if (Y > mxY) { mxY = Y; mxX = X; iMx = i; }
        }
      }
      flush();
    } else {
      for (let i = 0; i < n; i++) {
        if (!Number.isFinite(ys[i])) { pen = false; continue; }
        to(this.X(xs[i]), this.Y(ys[i]));
      }
    }
    ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  }

  stems(xs, ys, { color = COLORS.blue, width = 2, base = 0, dot = 3 } = {}) {
    const ctx = this.ctx;
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = width;
    const Yb = this.Y(this.ylog ? Math.max(base, this.yr[0]) : base);
    for (let i = 0; i < xs.length; i++) {
      const X = this.X(xs[i]), Y = this.Y(ys[i]);
      ctx.beginPath(); ctx.moveTo(X, Yb); ctx.lineTo(X, Y); ctx.stroke();
      if (dot) { ctx.beginPath(); ctx.arc(X, Y, dot, 0, 2 * Math.PI); ctx.fill(); }
    }
  }

  points(xs, ys, { color = COLORS.blue, colors = null, r = 2.5, alpha = 1, stroke = null } = {}) {
    const ctx = this.ctx;
    ctx.globalAlpha = alpha;
    for (let i = 0; i < xs.length; i++) {
      ctx.beginPath(); ctx.arc(this.X(xs[i]), this.Y(ys[i]), r, 0, 2 * Math.PI);
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
      else { ctx.fillStyle = colors ? colors[i] : color; ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }

  vline(x, { color = COLORS.ink2, dash = [4, 4], width = 1, label = '', labelY = 'top' } = {}) {
    const ctx = this.ctx, X = this.X(x);
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash ?? []);
    ctx.beginPath(); ctx.moveTo(X, this.px.t); ctx.lineTo(X, this.px.b); ctx.stroke(); ctx.setLineDash([]);
    if (label) {
      ctx.font = FONT; ctx.fillStyle = color; ctx.textBaseline = labelY === 'top' ? 'top' : 'bottom';
      const right = X > (this.px.l + this.px.r) / 2;
      ctx.textAlign = right ? 'right' : 'left';
      ctx.fillText(label, X + (right ? -4 : 4), labelY === 'top' ? this.px.t + 3 : this.px.b - 3);
    }
  }

  hline(y, { color = COLORS.ink2, dash = [4, 4], width = 1 } = {}) {
    const ctx = this.ctx, Y = this.Y(y);
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash ?? []);
    ctx.beginPath(); ctx.moveTo(this.px.l, Y); ctx.lineTo(this.px.r, Y); ctx.stroke(); ctx.setLineDash([]);
  }

  /** Vertical band from x0 to x1. */
  band(x0, x1, { fill = null } = {}) {
    const ctx = this.ctx, a = this.X(x0), b = this.X(x1);
    ctx.fillStyle = fill ?? COLORS.bandBlue; ctx.fillRect(Math.min(a, b), this.px.t, Math.abs(b - a), this.px.b - this.px.t);
  }

  /** Filled rectangle in data coordinates (bars). */
  rect(x0, y0, x1, y1, { fill = COLORS.blue, alpha = 1 } = {}) {
    const ctx = this.ctx, a = this.X(x0), b = this.X(x1), c = this.Y(y0), d = this.Y(y1);
    ctx.globalAlpha = alpha; ctx.fillStyle = fill;
    ctx.fillRect(Math.min(a, b), Math.min(c, d), Math.abs(b - a), Math.abs(d - c));
    ctx.globalAlpha = 1;
  }

  /**
   * Fill between two curves, or between a curve and a constant: terrain under its skyline, a
   * Fresnel zone around a ray, a margin band. `top` and `bottom` are arrays or numbers.
   */
  area(xs, top, bottom, { fill = COLORS.blue, alpha = 0.15 } = {}) {
    const ctx = this.ctx, at = (v, i) => (typeof v === 'number' ? v : v[i]);
    if (!xs.length) return;
    ctx.beginPath();
    for (let i = 0; i < xs.length; i++) {
      const X = this.X(xs[i]), Y = this.Y(at(top, i));
      if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
    }
    for (let i = xs.length - 1; i >= 0; i--) ctx.lineTo(this.X(xs[i]), this.Y(at(bottom, i)));
    ctx.closePath();
    ctx.globalAlpha = alpha; ctx.fillStyle = fill; ctx.fill(); ctx.globalAlpha = 1;
  }

  segment(x0, y0, x1, y1, { color = COLORS.ink2, dash = null, width = 1 } = {}) {
    const ctx = this.ctx;
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash ?? []);
    ctx.beginPath(); ctx.moveTo(this.X(x0), this.Y(y0)); ctx.lineTo(this.X(x1), this.Y(y1)); ctx.stroke(); ctx.setLineDash([]);
  }

  text(x, y, str, { color = COLORS.ink, align = 'left', baseline = 'middle', dx = 0, dy = 0, font = FONT, bg = null } = {}) {
    const ctx = this.ctx;
    ctx.font = font; ctx.textAlign = align; ctx.textBaseline = baseline;
    const X = this.X(x) + dx, Y = this.Y(y) + dy;
    if (bg) {
      const w = ctx.measureText(str).width + 6;
      const x0 = align === 'center' ? X - w / 2 : align === 'right' ? X - w + 3 : X - 3;
      ctx.fillStyle = bg; ctx.fillRect(x0, Y - 8, w, 16);
    }
    ctx.fillStyle = color; ctx.fillText(str, X, Y);
  }

  /** Heat map of rows[col][row] (time × frequency), value range [vmin, vmax], extent in data units. */
  heatmap(columns, { x, y, vmin, vmax }) {
    const nx = columns.length, ny = columns[0]?.length ?? 0;
    if (!nx || !ny) return;
    const img = new ImageData(nx, ny);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const v = Math.max(0, Math.min(1, (columns[i][j] - vmin) / (vmax - vmin)));
      const [r, g, b] = viridis(v), k = ((ny - 1 - j) * nx + i) * 4;
      img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b; img.data[k + 3] = 255;
    }
    const off = document.createElement('canvas'); off.width = nx; off.height = ny;
    off.getContext('2d').putImageData(img, 0, 0);
    const ctx = this.ctx; ctx.imageSmoothingEnabled = true;
    const X0 = this.X(x[0]), X1 = this.X(x[1]), Y0 = this.Y(y[1]), Y1 = this.Y(y[0]);
    ctx.drawImage(off, X0, Y0, X1 - X0, Y1 - Y0);
  }

  legend(items, { corner = 'tr' } = {}) {
    const ctx = this.ctx; ctx.font = FONT;
    const widths = items.map((it) => ctx.measureText(it.label).width + 26);
    const w = Math.max(...widths) + 8, h = items.length * 16 + 6;
    const x0 = corner.includes('r') ? this.px.r - w - 6 : this.px.l + 6, y0 = corner.includes('t') ? this.px.t + 6 : this.px.b - h - 6;
    ctx.fillStyle = COLORS.legendBg; ctx.fillRect(x0, y0, w, h);
    ctx.strokeStyle = COLORS.grid; ctx.strokeRect(x0 + 0.5, y0 + 0.5, w, h);
    items.forEach((it, i) => {
      const yy = y0 + 11 + i * 16;
      ctx.strokeStyle = it.color; ctx.fillStyle = it.color; ctx.lineWidth = it.width ?? 2; ctx.setLineDash(it.dash ?? []);
      if (it.dot) { ctx.beginPath(); ctx.arc(x0 + 14, yy, 3.5, 0, 2 * Math.PI); ctx.fill(); }
      else { ctx.beginPath(); ctx.moveTo(x0 + 6, yy); ctx.lineTo(x0 + 22, yy); ctx.stroke(); }
      ctx.setLineDash([]);
      ctx.fillStyle = COLORS.ink; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(it.label, x0 + 28, yy);
    });
  }
}

// viridis, 9 stops, linear interpolation
const VIR = [[68, 1, 84], [71, 44, 122], [59, 81, 139], [44, 113, 142], [33, 144, 141], [39, 173, 129], [92, 200, 99], [170, 220, 50], [253, 231, 37]];
export function viridis(t) {
  if (!Number.isFinite(t)) t = 0;
  const x = t * (VIR.length - 1), i = Math.min(VIR.length - 2, Math.floor(x)), f = x - i;
  return VIR[i].map((c, k) => Math.round(c + (VIR[i + 1][k] - c) * f));
}
