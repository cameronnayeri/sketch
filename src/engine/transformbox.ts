import { matApply, xformMat, type Pt, type Xform } from './geom';
import type { Viewport } from './viewport';

export type Handle = 'move' | 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rot' | 'radius' | 'a' | 'b';

const SIGNS: Record<string, [number, number]> = {
  nw: [-1, -1],
  n: [0, -1],
  ne: [1, -1],
  e: [1, 0],
  se: [1, 1],
  s: [0, 1],
  sw: [-1, 1],
  w: [-1, 0],
};

export const HANDLE_PX = 9;

/** Page-space positions of a box's handles. */
export function boxHandles(w: number, h: number, xf: Xform, vp: Viewport) {
  const m = xformMat(xf);
  const out: Record<string, Pt> = {};
  for (const [k, [sx, sy]] of Object.entries(SIGNS)) out[k] = matApply(m, { x: (sx * w) / 2, y: (sy * h) / 2 });
  // rotation knob sits above the top edge at a fixed screen distance
  const top = matApply(m, { x: 0, y: -h / 2 });
  const flip = Math.sign(xf.sy) || 1;
  const off = 26 / vp.scale;
  out.rot = { x: top.x + Math.sin(xf.rot) * off * flip, y: top.y - Math.cos(xf.rot) * off * flip };
  return out;
}

export function hitBox(sx: number, sy: number, w: number, h: number, xf: Xform, vp: Viewport, extra: Record<string, Pt> = {}): Handle | null {
  const hs = boxHandles(w, h, xf, vp);
  const all = { ...extra, ...hs };
  const r = HANDLE_PX + 3;
  for (const [k, p] of Object.entries(all)) {
    const s = vp.toScreen(p.x, p.y);
    if (Math.abs(s.x - sx) <= r && Math.abs(s.y - sy) <= r) return k as Handle;
  }
  // inside?
  const p = vp.toPage(sx, sy);
  const c = Math.cos(-xf.rot),
    s = Math.sin(-xf.rot);
  const dx = p.x - xf.x,
    dy = p.y - xf.y;
  const lx = (dx * c - dy * s) / (xf.sx || 1e-6),
    ly = (dx * s + dy * c) / (xf.sy || 1e-6);
  const pad = 4 / vp.scale;
  if (Math.abs(lx) <= w / 2 + pad / Math.abs(xf.sx || 1) && Math.abs(ly) <= h / 2 + pad / Math.abs(xf.sy || 1)) return 'move';
  return null;
}

/** Compute a new transform for dragging `handle` from `p0` to `p` (page coords). */
export function dragBox(handle: Handle, w: number, h: number, xf0: Xform, p0: Pt, p: Pt, opts: { shift: boolean; alt: boolean }): Xform {
  if (handle === 'move') return { ...xf0, x: xf0.x + p.x - p0.x, y: xf0.y + p.y - p0.y };
  if (handle === 'rot') {
    const a0 = Math.atan2(p0.y - xf0.y, p0.x - xf0.x);
    const a1 = Math.atan2(p.y - xf0.y, p.x - xf0.x);
    let rot = xf0.rot + a1 - a0;
    if (opts.shift) rot = Math.round(rot / (Math.PI / 12)) * (Math.PI / 12);
    return { ...xf0, rot };
  }
  const sg = SIGNS[handle];
  if (!sg) return xf0;
  const [gx, gy] = sg;
  const c = Math.cos(xf0.rot),
    s = Math.sin(xf0.rot);
  // pointer in the box's (unscaled, rotated) local frame relative to the start centre
  const dx = p.x - xf0.x,
    dy = p.y - xf0.y;
  const L = { x: dx * c + dy * s, y: -dx * s + dy * c };
  const hw = (w * xf0.sx) / 2,
    hh = (h * xf0.sy) / 2;
  // opposite anchor (or centre with alt)
  const O = opts.alt ? { x: 0, y: 0 } : { x: -gx * hw, y: -gy * hh };
  let sx = xf0.sx,
    sy = xf0.sy;
  let cx = 0,
    cy = 0;
  const k = opts.alt ? 2 : 1;
  if (gx) {
    sx = ((L.x - O.x) * gx * k) / w;
    cx = opts.alt ? 0 : (L.x + O.x) / 2;
  }
  if (gy) {
    sy = ((L.y - O.y) * gy * k) / h;
    cy = opts.alt ? 0 : (L.y + O.y) / 2;
  }
  if (opts.shift && gx && gy) {
    const r = Math.max(Math.abs(sx / xf0.sx), Math.abs(sy / xf0.sy));
    sx = xf0.sx * r * Math.sign(sx / xf0.sx || 1);
    sy = xf0.sy * r * Math.sign(sy / xf0.sy || 1);
    if (!opts.alt) {
      // centre is halfway between the fixed anchor and the moved corner
      cx = O.x + (gx * w * sx) / 2;
      cy = O.y + (gy * h * sy) / 2;
    }
  } else if (opts.shift && (gx || gy)) {
    // edge handle with shift: scale both axes uniformly
    const r = gx ? sx / xf0.sx : sy / xf0.sy;
    sx = xf0.sx * r;
    sy = xf0.sy * r;
  }
  if (Math.abs(sx) < 1e-3) sx = 1e-3 * (Math.sign(sx) || 1);
  if (Math.abs(sy) < 1e-3) sy = 1e-3 * (Math.sign(sy) || 1);
  return { ...xf0, sx, sy, x: xf0.x + cx * c - cy * s, y: xf0.y + cx * s + cy * c };
}

/** Draw box outline and handles in screen space. */
export function drawBox(g: CanvasRenderingContext2D, w: number, h: number, xf: Xform, vp: Viewport, dpr: number, opts: { rotate?: boolean; extra?: Record<string, Pt> } = {}) {
  const m = xformMat(xf);
  const corners = [
    { x: -w / 2, y: -h / 2 },
    { x: w / 2, y: -h / 2 },
    { x: w / 2, y: h / 2 },
    { x: -w / 2, y: h / 2 },
  ].map((p) => {
    const q = matApply(m, p);
    return vp.toScreen(q.x, q.y);
  });
  g.save();
  g.scale(dpr, dpr);
  g.lineWidth = 1;
  g.strokeStyle = '#ECE6CC';
  g.setLineDash([4, 3]);
  g.beginPath();
  corners.forEach((c, i) => (i ? g.lineTo(c.x, c.y) : g.moveTo(c.x, c.y)));
  g.closePath();
  g.stroke();
  g.strokeStyle = '#0D0C0A';
  g.lineDashOffset = 3.5;
  g.stroke();
  g.setLineDash([]);
  const hs = boxHandles(w, h, xf, vp);
  if (opts.rotate !== false) {
    const tp = matApply(m, { x: 0, y: -h / 2 });
    const top = vp.toScreen(tp.x, tp.y);
    const r = vp.toScreen(hs.rot.x, hs.rot.y);
    g.strokeStyle = '#ECE6CC';
    g.beginPath();
    g.moveTo(top.x, top.y);
    g.lineTo(r.x, r.y);
    g.stroke();
    g.fillStyle = '#E3241B';
    g.beginPath();
    g.arc(r.x, r.y, 5, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#0D0C0A';
    g.stroke();
  }
  for (const k of Object.keys(SIGNS)) {
    const p = vp.toScreen(hs[k].x, hs[k].y);
    handleSquare(g, p.x, p.y);
  }
  for (const p of Object.values(opts.extra ?? {})) {
    const s = vp.toScreen(p.x, p.y);
    g.fillStyle = '#C7A25A';
    g.strokeStyle = '#0D0C0A';
    g.beginPath();
    g.moveTo(s.x, s.y - 5);
    g.lineTo(s.x + 5, s.y);
    g.lineTo(s.x, s.y + 5);
    g.lineTo(s.x - 5, s.y);
    g.closePath();
    g.fill();
    g.stroke();
  }
  g.restore();
}

export function handleSquare(g: CanvasRenderingContext2D, x: number, y: number) {
  const s = 7;
  g.fillStyle = '#0D0C0A';
  g.fillRect(Math.round(x - s / 2) - 1, Math.round(y - s / 2) - 1, s + 2, s + 2);
  g.fillStyle = '#ECE6CC';
  g.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s);
}
