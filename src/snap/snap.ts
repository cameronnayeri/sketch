import type { Pt, Rect } from '../engine/geom';

export interface Guide {
  axis: 'x' | 'y';
  /** Page coordinate of the guide line. */
  at: number;
  /** Extent along the other axis to draw. */
  from: number;
  to: number;
  label?: string;
}

export interface SnapTargets {
  xs: number[];
  ys: number[];
  rects: Rect[];
  w: number;
  h: number;
}

export function snapTargets(w: number, h: number, rects: Rect[]): SnapTargets {
  const xs = [0, w / 3, w / 2, (2 * w) / 3, w];
  const ys = [0, h / 3, h / 2, (2 * h) / 3, h];
  for (const r of rects) {
    xs.push(r.x, r.x + r.w / 2, r.x + r.w);
    ys.push(r.y, r.y + r.h / 2, r.y + r.h);
  }
  return { xs, ys, rects, w, h };
}

function nearest(vals: number[], cands: number[], thr: number) {
  let best: { delta: number; at: number } | null = null;
  for (const v of vals)
    for (const c of cands) {
      const d = c - v;
      if (Math.abs(d) <= thr && (!best || Math.abs(d) < Math.abs(best.delta))) best = { delta: d, at: c };
    }
  return best;
}

/** Snap a single point. `thr` in page px. */
export function snapPoint(p: Pt, t: SnapTargets, thr: number): { p: Pt; guides: Guide[] } {
  const gx = nearest([p.x], t.xs, thr);
  const gy = nearest([p.y], t.ys, thr);
  const out = { x: p.x + (gx?.delta ?? 0), y: p.y + (gy?.delta ?? 0) };
  const guides: Guide[] = [];
  if (gx) guides.push({ axis: 'x', at: gx.at, from: 0, to: t.h, label: String(Math.round(gx.at)) });
  if (gy) guides.push({ axis: 'y', at: gy.at, from: 0, to: t.w, label: String(Math.round(gy.at)) });
  return { p: out, guides };
}

/** Snap a moving box by its edges and centre. Returns the offset to apply. */
export function snapBox(r: Rect, t: SnapTargets, thr: number): { dx: number; dy: number; guides: Guide[] } {
  const gx = nearest([r.x, r.x + r.w / 2, r.x + r.w], t.xs, thr);
  const gy = nearest([r.y, r.y + r.h / 2, r.y + r.h], t.ys, thr);
  const guides: Guide[] = [];
  const dx = gx?.delta ?? 0,
    dy = gy?.delta ?? 0;
  if (gx) guides.push({ axis: 'x', at: gx.at, from: 0, to: t.h, label: gapLabel(r, dx, dy, t, 'x') });
  if (gy) guides.push({ axis: 'y', at: gy.at, from: 0, to: t.w, label: gapLabel(r, dx, dy, t, 'y') });
  return { dx, dy, guides };
}

/** Distance from the snapped box to its nearest neighbour along the other axis. */
function gapLabel(r: Rect, dx: number, dy: number, t: SnapTargets, axis: 'x' | 'y'): string {
  const b = { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h };
  let best = Infinity;
  for (const o of t.rects) {
    if (axis === 'x') {
      if (o.y >= b.y + b.h) best = Math.min(best, o.y - (b.y + b.h));
      else if (o.y + o.h <= b.y) best = Math.min(best, b.y - (o.y + o.h));
    } else {
      if (o.x >= b.x + b.w) best = Math.min(best, o.x - (b.x + b.w));
      else if (o.x + o.w <= b.x) best = Math.min(best, b.x - (o.x + o.w));
    }
  }
  return Number.isFinite(best) ? `${Math.round(best)}` : '';
}
