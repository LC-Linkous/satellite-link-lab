// The 3D view, in plain canvas 2D: an orthographic camera, a shaded Earth, and orbits that pass
// behind it. Nothing needs a depth buffer. The Earth is a sphere, and nothing drawn goes inside
// it, so whatever is farther away than its centre is drawn before it and the rest after.
//
// World coordinates are km. The scene is always drawn on a dark sky, in both themes.

import { LAND } from '../core/coast.js';
import { RE, DEG, cross } from '../core/const.js';

export const SKY = { bg: '#0b1020', ink: '#e9edf5', dim: '#93a0b8', full: '#ffd166', simple: '#ff7b72', station: '#7ee2a8', link: '#7ee2a8',
  raan: '#ff9e4a', i: '#6fd3ff', argp: '#d7a6ff', nu: '#ffd166', equator: '#5b6b8c' };
const FONT = '12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** Camera looking at the Earth's centre. P(p) → [x, y, depth]; depth grows away from the viewer. */
export function camera(w, h, { az, el, span }) {
  const s = Math.min(w, h) / span, ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
  const right = [ca, -sa, 0], up = [sa * se, ca * se, ce], into = [sa * ce, ca * ce, -se];
  const P = ([x, y, z]) => [w / 2 + s * (x * right[0] + y * right[1]), h / 2 - s * (x * up[0] + y * up[1] + z * up[2]), x * into[0] + y * into[1] + z * into[2]];
  return { P, s, w, h, right, up, into };
}

// ---- the Earth ---------------------------------------------------------------------------------

const MW = 1440, MH = 720;
let mask = null;
/** Land mask, one byte per quarter degree, painted once from the coastline. */
function landMask() {
  if (mask) return mask;
  const c = document.createElement('canvas'); c.width = MW; c.height = MH;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.beginPath();
  for (const turn of [-360, 0, 360]) for (const ring of LAND) { // see core/coast.js
    for (let k = 0; k < ring.length; k += 2) { const X = (ring[k] / 10 + 180 + turn) * 4, Y = (90 - ring[k + 1] / 10) * 4; if (k) x.lineTo(X, Y); else x.moveTo(X, Y); }
    x.closePath();
  }
  x.fill('evenodd');
  const d = x.getImageData(0, 0, MW, MH).data;
  mask = new Uint8Array(MW * MH);
  for (let k = 0; k < mask.length; k++) mask[k] = d[4 * k + 3] > 127 ? 1 : 0;
  return mask;
}

let tile = null;
/** Paint the sphere: land and sea, lit from the Sun. `spin` is how far east the Earth has turned. */
function paintEarth(ctx, cam, spin, sun) {
  const R = RE * cam.s, dpr = window.devicePixelRatio || 1, cx = cam.w / 2, cy = cam.h / 2;
  const x0 = Math.max(0, cx - R), x1 = Math.min(cam.w, cx + R), y0 = Math.max(0, cy - R), y1 = Math.min(cam.h, cy + R);
  const q = Math.min(dpr, 440 / Math.max(x1 - x0, y1 - y0)); // at most about 440 px across, then scaled up
  const W = Math.max(2, Math.round((x1 - x0) * q)), H = Math.max(2, Math.round((y1 - y0) * q));
  if (!tile || tile.c.width !== W || tile.c.height !== H) {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d'); tile = { c, x, img: x.createImageData(W, H) };
  }
  const d = tile.img.data, land = landMask(), { right: r, up: u, into: n } = cam;
  let k = 0;
  for (let j = 0; j < H; j++) {
    const v = -((y0 + (j + 0.5) / q) - cy) / R;
    for (let i = 0; i < W; i++, k += 4) {
      const t = ((x0 + (i + 0.5) / q) - cx) / R, rr = t * t + v * v;
      if (rr >= 1) { d[k + 3] = 0; continue; }
      const z = -Math.sqrt(1 - rr); // towards the viewer
      const X = t * r[0] + v * u[0] + z * n[0], Y = t * r[1] + v * u[1] + z * n[1], Z = v * u[2] + z * n[2];
      let lon = (Math.atan2(Y, X) - spin) / (2 * Math.PI) + 0.5; lon -= Math.floor(lon);
      const row = Math.min(MH - 1, Math.max(0, ((0.5 - Math.asin(Math.max(-1, Math.min(1, Z))) / Math.PI) * MH) | 0));
      const on = land[row * MW + Math.min(MW - 1, (lon * MW) | 0)];
      const day = Math.min(1, Math.max(0, (X * sun[0] + Y * sun[1] + Z * sun[2]) * 5 + 0.5)); // a soft terminator
      const g = (0.3 + 0.7 * day) * (0.78 + 0.22 * -z);
      d[k] = (on ? 118 : 38) * g; d[k + 1] = (on ? 148 : 86) * g; d[k + 2] = (on ? 112 : 142) * g + 8;
      d[k + 3] = 255 * Math.min(1, (1 - Math.sqrt(rr)) * R * q + 0.3);
    }
  }
  tile.x.putImageData(tile.img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(tile.c, x0, y0, W / q, H / q);
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, 2 * Math.PI); ctx.strokeStyle = 'rgba(150,190,255,0.35)'; ctx.lineWidth = 1; ctx.stroke();
}

const onEarth = (latDeg, lonRad) => { const c = Math.cos(latDeg * DEG); return [RE * c * Math.cos(lonRad), RE * c * Math.sin(lonRad), RE * Math.sin(latDeg * DEG)]; };
function lines(ctx, cam, spin) {
  const run = (pts) => { let pen = false; for (const p of pts) { const [x, y, d] = cam.P(p); if (d > 0) { pen = false; continue; } if (pen) ctx.lineTo(x, y); else ctx.moveTo(x, y); pen = true; } };
  ctx.strokeStyle = 'rgba(233,237,245,0.13)'; ctx.lineWidth = 1; ctx.beginPath();
  for (let lat = -60; lat <= 60; lat += 30) run(Array.from({ length: 91 }, (_, k) => onEarth(lat, k * 4 * DEG)));
  for (let lon = 0; lon < 360; lon += 30) run(Array.from({ length: 46 }, (_, k) => onEarth(-90 + 4 * k, lon * DEG + spin)));
  ctx.stroke();
  if (RE * cam.s < 60) return; // too small for a coastline to read
  ctx.strokeStyle = 'rgba(233,237,245,0.45)'; ctx.lineWidth = 0.8; ctx.beginPath();
  for (const ring of LAND) { const pts = []; for (let k = 0; k < ring.length; k += 2) if (ring[k + 1] > -900) pts.push(onEarth(ring[k + 1] / 10, (ring[k] / 10) * DEG + spin)); run(pts); }
  ctx.stroke();
}

let stars = null;
function drawStars(ctx, cam, spin) {
  if (!stars) { // seeded, so every export looks the same; they are decoration, not a star catalogue
    let a = 7; const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
    stars = Array.from({ length: 260 }, () => { const z = 2 * rnd() - 1, t = 2 * Math.PI * rnd(), c = Math.sqrt(1 - z * z); return [c * Math.cos(t), c * Math.sin(t), z, rnd()]; });
  }
  const c = Math.cos(spin), s = Math.sin(spin), F = 0.75 * Math.hypot(cam.w, cam.h);
  ctx.fillStyle = '#cdd8f0';
  for (const [x0, y0, z, m] of stars) {
    const x = c * x0 - s * y0, y = s * x0 + c * y0, d = x * cam.into[0] + y * cam.into[1] + z * cam.into[2];
    if (d < 0.35) continue;
    ctx.globalAlpha = 0.15 + 0.5 * m * m;
    const r = 0.5 + m * 0.7;
    ctx.beginPath(); ctx.arc(cam.w / 2 + F * (x * cam.right[0] + y * cam.right[1]) / d, cam.h / 2 - F * (x * cam.up[0] + y * cam.up[1] + z * cam.up[2]) / d, r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---- the scene ---------------------------------------------------------------------------------

/**
 * A list of things to draw. Each is added once and drawn in two passes, behind the Earth and in
 * front of it, so paths are split where they cross the plane through its centre.
 */
export class Scene {
  constructor(canvas, view) {
    const dpr = window.devicePixelRatio || 1, w = Math.max(50, canvas.clientWidth), h = Math.max(50, canvas.clientHeight);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    this.ctx = canvas.getContext('2d');
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.cam = camera(w, h, view);
    this.items = [];
    this.labels = [];
  }

  /** solid: leave out the parts below ground, for an orbit that runs into the Earth. */
  path(pts, { color, width = 1.5, dash = null, alpha = 1, solid = false }) {
    const under = solid ? pts.map((p) => Math.hypot(...p) < RE) : null;
    this.items.push({ k: 'path', pts: pts.map(this.cam.P), under, color, width, dash, alpha });
    return this;
  }
  dot(p, { color, r = 4, hollow = false, label = '', ring = false, dy = 0 }) {
    const q = this.cam.P(p);
    this.items.push({ k: 'dot', q, color, r, hollow, ring });
    if (label) this.labels.push({ q, text: label, color, dx: r + 6, dy });
    return this;
  }
  label(p, text, color) { this.labels.push({ q: this.cam.P(p), text, color, dx: 5, dy: 0 }); return this; }
  arrow(p, dir, len, opts) {
    const tip = p.map((x, k) => x + dir[k] * len);
    this.path([p, tip], opts);
    this.items.push({ k: 'head', a: this.cam.P(p), q: this.cam.P(tip), color: opts.color });
    return this;
  }

  pass(behind) {
    const { ctx } = this, side = (q) => q[2] > 0 === behind;
    for (const it of this.items) {
      ctx.globalAlpha = (it.alpha ?? 1) * (behind ? 0.55 : 1);
      ctx.strokeStyle = ctx.fillStyle = it.color;
      if (it.k === 'path') {
        ctx.lineWidth = it.width; ctx.setLineDash(it.dash ?? []); ctx.beginPath();
        let pen = false;
        for (let j = 1; j < it.pts.length; j++) {
          const a = it.pts[j - 1], b = it.pts[j];
          if (it.under && (it.under[j - 1] || it.under[j])) { pen = false; continue; }
          const sa = side(a), sb = side(b);
          if (!sa && !sb) { pen = false; continue; }
          // cut a segment that crosses the plane at the crossing
          const f = sa !== sb ? a[2] / (a[2] - b[2]) : 0, cut = [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
          const from = sa ? a : cut, to = sb ? b : cut;
          if (!pen) ctx.moveTo(from[0], from[1]);
          ctx.lineTo(to[0], to[1]);
          pen = sb;
        }
        ctx.stroke(); ctx.setLineDash([]);
      } else if (side(it.q)) {
        if (it.k === 'head') {
          const t = Math.atan2(it.q[1] - it.a[1], it.q[0] - it.a[0]);
          if (Math.hypot(it.q[1] - it.a[1], it.q[0] - it.a[0]) < 6) continue;
          ctx.beginPath(); ctx.moveTo(it.q[0], it.q[1]);
          for (const s of [2.65, -2.65]) ctx.lineTo(it.q[0] + 9 * Math.cos(t + s), it.q[1] + 9 * Math.sin(t + s));
          ctx.closePath(); ctx.fill();
        } else {
          ctx.beginPath(); ctx.arc(it.q[0], it.q[1], it.r, 0, 7);
          if (it.hollow) { ctx.lineWidth = 1.6; ctx.stroke(); } else ctx.fill();
          if (it.ring) { ctx.globalAlpha *= 0.4; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(it.q[0], it.q[1], it.r + 4, 0, 7); ctx.stroke(); }
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Draw everything. spin: the Earth's turn in this frame. starSpin: the stars'. sun: unit vector. */
  render({ spin, starSpin, sun }) {
    const { ctx, cam } = this;
    ctx.fillStyle = SKY.bg; ctx.fillRect(0, 0, cam.w, cam.h);
    drawStars(ctx, cam, starSpin);
    this.pass(true);
    paintEarth(ctx, cam, spin, sun);
    lines(ctx, cam, spin);
    this.pass(false);
    const R2 = (RE * cam.s) ** 2;
    ctx.font = FONT; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.lineJoin = 'round';
    const placed = [];
    for (const l of this.labels) {
      const [x, y, d] = l.q;
      if (d > 0 && (x - cam.w / 2) ** 2 + (y - cam.h / 2) ** 2 < R2) continue; // hidden by the Earth
      const w = ctx.measureText(l.text).width;
      let X = x + l.dx, Y = y + l.dy;
      if (X + w > cam.w - 4) X = x - l.dx - w;
      X = Math.max(4, Math.min(cam.w - w - 4, X));
      for (let t = 0; t < 4 && placed.some((b) => X < b.X + b.w + 4 && b.X < X + w + 4 && Math.abs(b.Y - Y) < 15); t++) Y += 15;
      Y = Math.max(10, Math.min(cam.h - 10, Y));
      placed.push({ X, Y, w });
      ctx.strokeStyle = SKY.bg; ctx.lineWidth = 3.5; ctx.strokeText(l.text, X, Y);
      ctx.fillStyle = l.color; ctx.fillText(l.text, X, Y);
    }
  }
}

/** Points along an arc of radius `rad` from unit vector u, turning `angle` about unit normal n. */
export function arc(u, n, angle, rad, steps = 48) {
  const v = cross(n, u);
  return Array.from({ length: steps + 1 }, (_, k) => { const t = (angle * k) / steps, c = Math.cos(t), s = Math.sin(t); return u.map((x, j) => rad * (c * x + s * v[j])); });
}

/** Drag, wheel, pinch and arrow keys. view = { az, el, zoom }; onChange after each change. */
export function bindView(canvas, view, onChange) {
  const clamp = () => { view.el = Math.min(1.57, Math.max(-1.57, view.el)); view.zoom = Math.min(8, Math.max(0.4, view.zoom)); onChange(); };
  const at = new Map();
  canvas.tabIndex = 0;
  canvas.addEventListener('pointerdown', (e) => { at.set(e.pointerId, [e.clientX, e.clientY]); canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    const p = at.get(e.pointerId); if (!p) return;
    if (at.size === 1) { view.az += (e.clientX - p[0]) * 0.008; view.el += (e.clientY - p[1]) * 0.008; }
    if (at.size === 2) {
      const o = [...at].find(([id]) => id !== e.pointerId)[1];
      view.zoom *= Math.hypot(e.clientX - o[0], e.clientY - o[1]) / Math.max(20, Math.hypot(p[0] - o[0], p[1] - o[1]));
    }
    at.set(e.pointerId, [e.clientX, e.clientY]);
    clamp();
  });
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, (e) => at.delete(e.pointerId));
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); view.zoom *= Math.exp(-e.deltaY * 0.0012); clamp(); }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: ['az', -0.1], ArrowRight: ['az', 0.1], ArrowUp: ['el', 0.1], ArrowDown: ['el', -0.1] }[e.key];
    if (k) view[k[0]] += k[1]; else if (e.key === '+' || e.key === '=') view.zoom *= 1.15; else if (e.key === '-') view.zoom /= 1.15; else return;
    e.preventDefault(); clamp();
  });
}
