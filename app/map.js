// A flat map of the world: longitude across, latitude up, one degree the same size everywhere.
// Drawn on the same dark ground as the globe. No map tiles; the coastline is core/coast.js.

import { LAND } from '../core/coast.js';
import { SKY } from './globe.js';

const FONT = '12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export class WorldMap {
  constructor(canvas) {
    const dpr = window.devicePixelRatio || 1, w = Math.max(50, canvas.clientWidth), h = Math.max(50, canvas.clientHeight);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    const c = (this.ctx = canvas.getContext('2d'));
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w; this.h = h;
    this.X = (lon) => ((lon + 180) / 360) * w;
    this.Y = (lat) => ((90 - lat) / 180) * h;
    c.fillStyle = '#14294d'; c.fillRect(0, 0, w, h);
    c.beginPath();
    for (const turn of [-360, 0, 360]) for (const ring of LAND) { for (let k = 0; k < ring.length; k += 2) { const x = this.X(ring[k] / 10 + turn), y = this.Y(ring[k + 1] / 10); if (k) c.lineTo(x, y); else c.moveTo(x, y); } c.closePath(); }
    c.fillStyle = '#4d6650'; c.fill('evenodd'); c.strokeStyle = 'rgba(233,237,245,0.35)'; c.lineWidth = 0.7; c.stroke();
    c.beginPath();
    for (let lon = -150; lon < 180; lon += 30) { c.moveTo(this.X(lon), 0); c.lineTo(this.X(lon), h); }
    for (let lat = -60; lat < 90; lat += 30) { c.moveTo(0, this.Y(lat)); c.lineTo(w, this.Y(lat)); }
    c.strokeStyle = 'rgba(233,237,245,0.12)'; c.stroke();
    c.beginPath(); c.moveTo(0, this.Y(0)); c.lineTo(w, this.Y(0)); c.strokeStyle = 'rgba(233,237,245,0.3)'; c.stroke();
    this.labels = [];
  }

  /** Shade the night side, given where the Sun is overhead (rad). */
  night(sun) {
    const c = this.ctx, lat = Math.abs(sun.lat) < 1e-4 ? 1e-4 : sun.lat, D = Math.PI / 180;
    c.beginPath(); c.moveTo(0, lat > 0 ? this.h : 0);
    for (let lon = -180; lon <= 180; lon += 2) c.lineTo(this.X(lon), this.Y(Math.atan(-Math.cos(lon * D - sun.lon) / Math.tan(lat)) / D));
    c.lineTo(this.w, lat > 0 ? this.h : 0); c.closePath();
    c.fillStyle = 'rgba(4,8,20,0.5)'; c.fill();
  }

  /** A line through [lat, lon] points, cut cleanly where it crosses the edge of the map. */
  line(lats, lons, { color, width = 2, dash = null, alpha = 1 }) {
    const c = this.ctx;
    c.beginPath();
    let pen = false;
    for (let k = 0; k < lats.length; k++) {
      if (!Number.isFinite(lats[k])) { pen = false; continue; }
      if (pen) {
        const d = lons[k] - lons[k - 1];
        if (Math.abs(d) > 180) {
          const side = d > 0 ? -180 : 180, run = 360 - Math.abs(d), f = run ? Math.abs(side - lons[k - 1]) / run : 0, y = this.Y(lats[k - 1] + f * (lats[k] - lats[k - 1]));
          c.lineTo(this.X(side), y); c.moveTo(this.X(-side), y);
        }
        c.lineTo(this.X(lons[k]), this.Y(lats[k]));
      } else c.moveTo(this.X(lons[k]), this.Y(lats[k]));
      pen = true;
    }
    c.globalAlpha = alpha; c.strokeStyle = color; c.lineWidth = width; c.lineJoin = 'round'; c.setLineDash(dash ?? []); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
  }

  dot(lat, lon, { color, r = 5, hollow = false, label = '', below = false }) {
    const c = this.ctx, x = this.X(lon), y = this.Y(lat);
    c.beginPath(); c.arc(x, y, r, 0, 7);
    if (hollow) { c.strokeStyle = color; c.lineWidth = 1.7; c.stroke(); } else { c.fillStyle = color; c.fill(); c.strokeStyle = SKY.bg; c.lineWidth = 1; c.stroke(); }
    if (label) this.labels.push({ x, y: y + (below ? 14 : 0), r, color, label });
  }

  /** Labels last, on top, kept on the map and off each other. */
  end() {
    const c = this.ctx, placed = [];
    c.font = FONT; c.textBaseline = 'middle'; c.textAlign = 'left'; c.lineJoin = 'round';
    for (const l of this.labels) {
      const w = c.measureText(l.label).width;
      let x = l.x + l.r + 5, y = Math.max(10, Math.min(this.h - 10, l.y));
      if (x + w > this.w - 4) x = l.x - l.r - 5 - w;
      while (placed.some((b) => x < b.x + b.w && b.x < x + w && Math.abs(b.y - y) < 15) && y < this.h - 25) y += 15;
      placed.push({ x, y, w });
      c.strokeStyle = SKY.bg; c.lineWidth = 3.5; c.strokeText(l.label, x, y); c.fillStyle = l.color; c.fillText(l.label, x, y);
    }
  }
}
