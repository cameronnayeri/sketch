import { dist, polyBounds, segDist, type Pt } from '../engine/geom';
import type { Shape } from './shape';

/** Ramer–Douglas–Peucker simplification. */
export function rdp(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts.slice();
  let maxD = 0,
    idx = 0;
  const a = pts[0],
    b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist(pts[i], a, b);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD <= eps) return [a, b];
  const l = rdp(pts.slice(0, idx + 1), eps);
  const r = rdp(pts.slice(idx), eps);
  return [...l.slice(0, -1), ...r];
}

function pathLength(pts: Pt[]) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]);
  return L;
}

/** Resample to evenly spaced points so fits aren't biased by drawing speed. */
export function resample(pts: Pt[], n: number): Pt[] {
  const L = pathLength(pts);
  if (L === 0 || pts.length < 2) return pts.slice();
  const step = L / (n - 1);
  const out: Pt[] = [pts[0]];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    let a = pts[i - 1];
    const b = pts[i];
    let d = dist(a, b);
    while (acc + d >= step) {
      const t = (step - acc) / d;
      const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      out.push(q);
      a = q;
      d = dist(a, b);
      acc = 0;
    }
    acc += d;
  }
  if (out.length < n) out.push(pts[pts.length - 1]);
  return out;
}

/** Mean distance of closed polygon `poly` outline from points. */
function polyError(pts: Pt[], poly: Pt[], closed: boolean): number {
  let e = 0;
  const segs = closed ? poly.length : poly.length - 1;
  for (const p of pts) {
    let m = Infinity;
    for (let i = 0; i < segs; i++) m = Math.min(m, segDist(p, poly[i], poly[(i + 1) % poly.length]));
    e += m;
  }
  return e / pts.length;
}

/** Fit an ellipse with PCA: centre = mean, axes from covariance. Returns mean radial error. */
function fitEllipse(pts: Pt[]) {
  const n = pts.length;
  let cx = 0,
    cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= n;
  cy /= n;
  let sxx = 0,
    syy = 0,
    sxy = 0;
  for (const p of pts) {
    const dx = p.x - cx,
      dy = p.y - cy;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  sxx /= n;
  syy /= n;
  sxy /= n;
  const rot = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const c = Math.cos(rot),
    s = Math.sin(rot);
  // Use extents along principal axes (robust to uneven sampling of a closed loop).
  let ra = 0,
    rb = 0;
  const loc = pts.map((p) => {
    const dx = p.x - cx,
      dy = p.y - cy;
    return { u: dx * c + dy * s, v: -dx * s + dy * c };
  });
  // Radii as RMS*sqrt2 (exact for uniformly sampled ellipse).
  for (const q of loc) {
    ra += q.u * q.u;
    rb += q.v * q.v;
  }
  ra = Math.sqrt((ra / n) * 2);
  rb = Math.sqrt((rb / n) * 2);
  let err = 0;
  for (const q of loc) {
    const r = Math.hypot(q.u / ra, q.v / rb);
    const ang = Math.atan2(q.v / rb, q.u / ra);
    const ex = Math.cos(ang) * ra,
      ey = Math.sin(ang) * rb;
    err += Math.hypot(q.u - ex, q.v - ey) * (r > 0 ? 1 : 1);
  }
  return { cx, cy, ra, rb, rot, err: err / n };
}

function toPolyShape(verts: Pt[], kind: 'poly' | 'polyline'): Shape {
  const b = polyBounds(verts);
  const w = Math.max(1, b.w),
    h = Math.max(1, b.h);
  const cx = b.x + b.w / 2,
    cy = b.y + b.h / 2;
  return {
    kind,
    w,
    h,
    xf: { x: cx, y: cy, rot: 0, sx: 1, sy: 1 },
    pts: verts.map((p) => ({ x: (p.x - cx) / w, y: (p.y - cy) / h })),
  };
}

/** Circle through three points, or null if collinear. */
function circle3(a: Pt, b: Pt, c: Pt) {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-6) return null;
  const a2 = a.x * a.x + a.y * a.y,
    b2 = b.x * b.x + b.y * b.y,
    c2 = c.x * c.x + c.y * c.y;
  const x = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const y = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  return { x, y, r: Math.hypot(a.x - x, a.y - y) };
}

export type Recognized = { shape: Shape; label: string } | null;

/**
 * Recognise a freehand stroke as a clean shape: line, arc, ellipse, rectangle,
 * triangle or polyline. Returns null if nothing fits well.
 */
export function recognize(raw: Pt[]): Recognized {
  if (raw.length < 2) return null;
  const L = pathLength(raw);
  if (L < 12) return null;
  const pts = resample(raw, 96);
  const a = pts[0],
    z = pts[pts.length - 1];
  const bb = polyBounds(pts);
  const diag = Math.hypot(bb.w, bb.h) || 1;

  // Line
  let maxDev = 0;
  for (const p of pts) maxDev = Math.max(maxDev, segDist(p, a, z));
  if (maxDev < Math.max(3, dist(a, z) * 0.07) && dist(a, z) > L * 0.85) {
    return { shape: { kind: 'line', a: { ...a }, b: { ...z }, w: 0, h: 0, xf: { x: 0, y: 0, rot: 0, sx: 1, sy: 1 } }, label: 'LINE' };
  }

  const closed = dist(a, z) < Math.max(14, diag * 0.22);
  if (closed) {
    const loop = pts;
    const e = fitEllipse(loop);
    const ellErr = e.err / diag;
    // Polygon candidate
    const eps = diag * 0.06;
    let verts = rdp([...loop, loop[0]], eps);
    verts = verts.slice(0, -1);
    // merge first/last if close
    if (verts.length > 2 && dist(verts[0], verts[verts.length - 1]) < diag * 0.12) verts.pop();
    const polyErr = verts.length >= 3 ? polyError(loop, verts, true) / diag : Infinity;

    if (verts.length >= 3 && verts.length <= 6 && polyErr < ellErr * 0.85) {
      if (verts.length === 4) {
        // Rectangle: fit an oriented box using the average edge direction.
        let ang = 0,
          wsum = 0;
        for (let i = 0; i < 4; i++) {
          const p = verts[i],
            q = verts[(i + 1) % 4];
          const t = Math.atan2(q.y - p.y, q.x - p.x);
          const l = dist(p, q);
          // fold angle to [-45°,45°) so all four edges vote for one orientation
          let f = t % (Math.PI / 2);
          if (f >= Math.PI / 4) f -= Math.PI / 2;
          if (f < -Math.PI / 4) f += Math.PI / 2;
          ang += f * l;
          wsum += l;
        }
        ang /= wsum;
        if (Math.abs(ang) < (4 * Math.PI) / 180) ang = 0;
        const c = Math.cos(-ang),
          s = Math.sin(-ang);
        const loc = loop.map((p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }));
        // trimmed extents to ignore overshoot at corners
        const xs = loc.map((p) => p.x).sort((m, n) => m - n);
        const ys = loc.map((p) => p.y).sort((m, n) => m - n);
        const q = (arr: number[], f: number) => arr[Math.floor(f * (arr.length - 1))];
        const x0 = q(xs, 0.03),
          x1 = q(xs, 0.97),
          y0 = q(ys, 0.03),
          y1 = q(ys, 0.97);
        const lc = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
        const cw = Math.cos(ang),
          sw = Math.sin(ang);
        const ctr = { x: lc.x * cw - lc.y * sw, y: lc.x * sw + lc.y * cw };
        return {
          shape: { kind: 'rect', w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0), xf: { x: ctr.x, y: ctr.y, rot: ang, sx: 1, sy: 1 }, radius: 0 },
          label: 'RECT',
        };
      }
      return { shape: toPolyShape(verts, 'poly'), label: verts.length === 3 ? 'TRI' : 'POLY' };
    }
    if (ellErr < 0.06) {
      let rot = e.rot;
      const near = Math.round(rot / (Math.PI / 2)) * (Math.PI / 2);
      if (Math.abs(rot - near) < (6 * Math.PI) / 180) rot = near;
      const circle = Math.abs(e.ra - e.rb) / Math.max(e.ra, e.rb) < 0.1;
      const ra = circle ? (e.ra + e.rb) / 2 : e.ra;
      const rb = circle ? ra : e.rb;
      return {
        shape: { kind: 'ellipse', w: ra * 2, h: rb * 2, xf: { x: e.cx, y: e.cy, rot, sx: 1, sy: 1 } },
        label: circle ? 'CIRCLE' : 'ELLIPSE',
      };
    }
    return null;
  }

  // Open: polyline with few corners, or an arc.
  const verts = rdp(pts, diag * 0.05);
  const pErr = polyError(pts, verts, false) / diag;
  const m = pts[Math.floor(pts.length / 2)];
  const c = circle3(a, m, z);
  let arcErr = Infinity;
  if (c && c.r < diag * 4) {
    let e = 0;
    for (const p of pts) e += Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - c.r);
    arcErr = e / pts.length / diag;
  }
  if (arcErr < 0.025 && arcErr < pErr) {
    // sample the arc from a through m to z
    const a0 = Math.atan2(a.y - c!.y, a.x - c!.x);
    const am = Math.atan2(m.y - c!.y, m.x - c!.x);
    let a1 = Math.atan2(z.y - c!.y, z.x - c!.x);
    // choose direction passing through m
    const norm = (t: number) => ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    const ccw = norm(am - a0) < norm(a1 - a0);
    let sweep = ccw ? norm(a1 - a0) : -norm(a0 - a1);
    if (sweep === 0) sweep = 2 * Math.PI;
    a1 = a0 + sweep;
    const n = Math.max(12, Math.ceil(Math.abs(sweep) * c!.r * 0.3));
    const arc: Pt[] = [];
    for (let i = 0; i <= n; i++) {
      const t = a0 + (sweep * i) / n;
      arc.push({ x: c!.x + Math.cos(t) * c!.r, y: c!.y + Math.sin(t) * c!.r });
    }
    return { shape: toPolyShape(arc, 'polyline'), label: 'ARC' };
  }
  if (verts.length <= 6 && pErr < 0.03) return { shape: toPolyShape(verts, 'polyline'), label: 'POLYLINE' };
  return null;
}
