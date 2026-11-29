import { matApply, xformMat, type Pt, type Xform, polyBounds, type Rect } from '../engine/geom';

export type ShapeKind = 'line' | 'arrow' | 'rect' | 'ellipse' | 'poly' | 'polyline';

/**
 * A shape before it is committed to pixels. Lines and arrows store endpoints in
 * page space; everything else has local geometry in a w×h box centred on the
 * origin, placed by `xf`.
 */
export interface Shape {
  kind: ShapeKind;
  a?: Pt;
  b?: Pt;
  w: number;
  h: number;
  xf: Xform;
  radius?: number;
  /** Local points for poly (closed) / polyline (open), in box units centred on 0. */
  pts?: Pt[];
}

export const isLineLike = (s: Shape) => s.kind === 'line' || s.kind === 'arrow';
export const isClosed = (s: Shape) => s.kind === 'rect' || s.kind === 'ellipse' || s.kind === 'poly';

/** Sample the shape outline into page-space points. */
export function shapeOutline(s: Shape): { pts: Pt[]; closed: boolean; extra?: Pt[][] } {
  if (isLineLike(s)) {
    const a = s.a!,
      b = s.b!;
    if (s.kind === 'line') return { pts: [a, b], closed: false };
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const hl = Math.min(len * 0.35, Math.max(10, len * 0.12) + 6);
    const wing = (d: number) => ({ x: b.x - hl * Math.cos(ang + d), y: b.y - hl * Math.sin(ang + d) });
    return { pts: [a, b], closed: false, extra: [[wing(0.45), b, wing(-0.45)]] };
  }
  const m = xformMat(s.xf);
  let local: Pt[] = [];
  const hw = s.w / 2,
    hh = s.h / 2;
  const scale = Math.max(Math.abs(s.xf.sx), Math.abs(s.xf.sy));
  if (s.kind === 'rect') {
    const r = Math.min(s.radius ?? 0, hw, hh);
    if (r <= 0.5) local = [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh }];
    else {
      const seg = Math.max(4, Math.ceil(r * scale * 0.4));
      const corner = (cx: number, cy: number, a0: number) => {
        for (let i = 0; i <= seg; i++) {
          const a = a0 + (i / seg) * (Math.PI / 2);
          local.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
        }
      };
      corner(hw - r, -hh + r, -Math.PI / 2);
      corner(hw - r, hh - r, 0);
      corner(-hw + r, hh - r, Math.PI / 2);
      corner(-hw + r, -hh + r, Math.PI);
    }
  } else if (s.kind === 'ellipse') {
    const circ = Math.PI * (hw + hh) * scale;
    const n = Math.max(24, Math.min(720, Math.ceil(circ / 3)));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      local.push({ x: Math.cos(a) * hw, y: Math.sin(a) * hh });
    }
  } else {
    local = (s.pts ?? []).map((p) => ({ x: p.x * s.w, y: p.y * s.h }));
  }
  return { pts: local.map((p) => matApply(m, p)), closed: s.kind !== 'polyline' };
}

export function shapeBounds(s: Shape): Rect {
  const o = shapeOutline(s);
  return polyBounds(o.extra ? [...o.pts, ...o.extra.flat()] : o.pts);
}

/** Build a shape from a drag (shape tools). */
export function shapeFromDrag(kind: ShapeKind, a: Pt, b: Pt, opts: { shift: boolean; alt: boolean; sides?: number }): Shape {
  if (kind === 'line' || kind === 'arrow') {
    let end = b;
    if (opts.shift) {
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      const step = Math.PI / 12;
      const sn = Math.round(ang / step) * step;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      end = { x: a.x + Math.cos(sn) * len, y: a.y + Math.sin(sn) * len };
    }
    const start = opts.alt ? { x: 2 * a.x - end.x, y: 2 * a.y - end.y } : a;
    return { kind, a: start, b: end, w: 0, h: 0, xf: { x: 0, y: 0, rot: 0, sx: 1, sy: 1 } };
  }
  let dx = b.x - a.x,
    dy = b.y - a.y;
  if (opts.shift) {
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * m;
    dy = Math.sign(dy || 1) * m;
  }
  let cx: number, cy: number, w: number, h: number;
  if (opts.alt) {
    cx = a.x;
    cy = a.y;
    w = Math.abs(dx) * 2;
    h = Math.abs(dy) * 2;
  } else {
    cx = a.x + dx / 2;
    cy = a.y + dy / 2;
    w = Math.abs(dx);
    h = Math.abs(dy);
  }
  const s: Shape = { kind, w: Math.max(1, w), h: Math.max(1, h), xf: { x: cx, y: cy, rot: 0, sx: 1, sy: 1 }, radius: 0 };
  if (kind === 'poly') s.pts = regularPolygon(opts.sides ?? 3);
  return s;
}

/** Regular n-gon fitted to a unit box centred on 0. */
export function regularPolygon(n: number): Pt[] {
  const raw: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
    raw.push({ x: Math.cos(a), y: Math.sin(a) });
  }
  const b = polyBounds(raw);
  return raw.map((p) => ({ x: (p.x - b.x) / b.w - 0.5, y: (p.y - b.y) / b.h - 0.5 }));
}

/** Rotate+scale a shape about an anchor point (used after hold-to-snap). */
export function transformAbout(s: Shape, base: Shape, anchor: Pt, scale: number, dRot: number): Shape {
  const c = Math.cos(dRot),
    sn = Math.sin(dRot);
  const tp = (p: Pt): Pt => {
    const x = (p.x - anchor.x) * scale,
      y = (p.y - anchor.y) * scale;
    return { x: anchor.x + x * c - y * sn, y: anchor.y + x * sn + y * c };
  };
  if (isLineLike(base)) return { ...s, a: tp(base.a!), b: tp(base.b!) };
  const ctr = tp({ x: base.xf.x, y: base.xf.y });
  return { ...s, xf: { ...base.xf, x: ctr.x, y: ctr.y, rot: base.xf.rot + dRot, sx: base.xf.sx * scale, sy: base.xf.sy * scale } };
}

/** Make a snapped shape regular: circle, square, 15° line. */
export function regularize(s: Shape): Shape {
  if (isLineLike(s)) {
    const a = s.a!,
      b = s.b!;
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const step = Math.PI / 12;
    const sn = Math.round(ang / step) * step;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    return { ...s, b: { x: a.x + Math.cos(sn) * len, y: a.y + Math.sin(sn) * len } };
  }
  if (s.kind === 'rect' || s.kind === 'ellipse') {
    const m = (s.w * Math.abs(s.xf.sx) + s.h * Math.abs(s.xf.sy)) / 2;
    const step = Math.PI / 12;
    return { ...s, w: m, h: m, xf: { ...s.xf, sx: Math.sign(s.xf.sx) || 1, sy: Math.sign(s.xf.sy) || 1, rot: Math.round(s.xf.rot / step) * step } };
  }
  if (s.kind === 'poly' && s.pts && s.pts.length >= 3) {
    const m = (s.w * Math.abs(s.xf.sx) + s.h * Math.abs(s.xf.sy)) / 2;
    return { ...s, pts: regularPolygon(s.pts.length), w: m, h: m, xf: { ...s.xf, sx: 1, sy: 1 } };
  }
  return s;
}
