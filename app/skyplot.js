// The view looking straight up: the middle is overhead, the rim is the horizon, north is at the
// top and east is on the LEFT, as it is when you lie on your back.

import { COLORS } from './plot.js';
import { DEG } from '../core/const.js';

const FONT = '12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export function drawSkyPlot(canvas, { paths, dots, mask = 0 }) {
  const dpr = window.devicePixelRatio || 1, w = Math.max(50, canvas.clientWidth), h = Math.max(50, canvas.clientHeight);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const c = canvas.getContext('2d'), R = Math.max(10, Math.min(w, h) / 2 - 20), cx = w / 2, cy = h / 2;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = COLORS.bg; c.fillRect(0, 0, w, h);
  const at = (az, el) => { const q = R * (1 - el / (90 * DEG)); return [cx - q * Math.sin(az), cy - q * Math.cos(az)]; };
  const ring = (el) => { c.beginPath(); c.arc(cx, cy, R * (1 - el / 90), 0, 7); };
  if (mask > 0) { const q = R * (1 - mask / 90); c.beginPath(); c.arc(cx, cy, R, 0, 2 * Math.PI); c.moveTo(cx + q, cy); c.arc(cx, cy, q, 0, 2 * Math.PI); c.fillStyle = COLORS.badBand; c.fill('evenodd'); }
  c.lineWidth = 1; c.strokeStyle = COLORS.grid;
  for (const e of [30, 60]) { ring(e); c.stroke(); }
  c.beginPath(); c.moveTo(cx - R, cy); c.lineTo(cx + R, cy); c.moveTo(cx, cy - R); c.lineTo(cx, cy + R); c.stroke();
  ring(0); c.strokeStyle = COLORS.axis; c.stroke();
  c.font = FONT; c.fillStyle = COLORS.ink2; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const [t, az] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]]) { const a = az * DEG; c.fillText(t, cx - (R + 11) * Math.sin(a), cy - (R + 11) * Math.cos(a)); }
  for (const e of [30, 60]) { const [x, y] = at(135 * DEG, e * DEG); c.fillText(`${e}°`, x, y); }
  for (const p of paths) {
    c.beginPath(); let pen = false;
    p.az.forEach((az, k) => { if (p.el[k] < 0) { pen = false; return; } const [x, y] = at(az, p.el[k]); if (pen) c.lineTo(x, y); else c.moveTo(x, y); pen = true; });
    c.strokeStyle = p.color; c.lineWidth = p.width ?? 2.4; c.setLineDash(p.dash ?? []); c.lineJoin = 'round'; c.stroke(); c.setLineDash([]);
  }
  const taken = [];
  for (const d of dots) {
    if (d.el < -0.001) continue;
    const [x, y] = at(d.az, Math.max(0, d.el));
    c.beginPath(); c.arc(x, y, d.r ?? 4, 0, 7);
    if (d.hollow) { c.strokeStyle = d.color; c.lineWidth = 1.6; c.stroke(); } else { c.fillStyle = d.color; c.fill(); }
    if (d.label) {
      const right = x < cx, tw = c.measureText(d.label).width, X = Math.max(tw / 2 + 2, Math.min(w - tw / 2 - 2, x + (right ? 1 : -1) * (tw / 2 + 8)));
      let Y = y;
      while (taken.some((b) => Math.abs(b[0] - X) < (b[2] + tw) / 2 + 4 && Math.abs(b[1] - Y) < 16)) Y += 4;
      taken.push([X, Y, tw]);
      c.fillStyle = COLORS.labelBg; c.fillRect(X - tw / 2 - 2, Y - 8, tw + 4, 16); c.fillStyle = COLORS.ink; c.fillText(d.label, X, Y);
    }
  }
}
