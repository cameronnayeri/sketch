import { BRUSHES, type BrushDef, type BrushId, type BrushSettings } from './brushes';
import type { InPt } from '../engine/smoothing';
import type { Bounds } from '../engine/geom';

export interface Stamp {
  x: number;
  y: number;
  size: number;
  alpha: number;
  seed: number;
  /** Per-stroke key (mop bristle layout). */
  key?: number;
}

type C2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

// ---------------------------------------------------------------- caches

const maskCache = new Map<string, OffscreenCanvas>();
function aliasedMask(d: number, color: string): OffscreenCanvas {
  const key = d + color;
  let c = maskCache.get(key);
  if (c) return c;
  if (maskCache.size > 96) maskCache.clear();
  c = new OffscreenCanvas(d, d);
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  const r = d / 2;
  for (let j = 0; j < d; j++) {
    // run-length fill each scanline of the disc
    const dy = j + 0.5 - r;
    const half = Math.sqrt(Math.max(0, r * r - dy * dy));
    const x0 = Math.round(r - half),
      x1 = Math.round(r + half);
    if (x1 > x0) g.fillRect(x0, j, x1 - x0, 1);
  }
  maskCache.set(key, c);
  return c;
}

const ditherCache = new Map<string, OffscreenCanvas>();
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Disc of ordered-dither pixels, phase-locked to the page grid so overlaps stay clean. */
function ditherMask(d: number, color: string, level: number, px: number, py: number): OffscreenCanvas {
  const key = `${d}|${color}|${level}|${px}|${py}`;
  let c = ditherCache.get(key);
  if (c) return c;
  if (ditherCache.size > 160) ditherCache.clear();
  c = new OffscreenCanvas(d, d);
  const g = c.getContext('2d')!;
  const img = g.createImageData(d, d);
  const rgb = parseInt(color.slice(1, 7), 16);
  const r = d / 2;
  for (let j = 0; j < d; j++)
    for (let i = 0; i < d; i++) {
      const dx = i + 0.5 - r,
        dy = j + 0.5 - r;
      if (dx * dx + dy * dy > r * r && d > 2) continue;
      if (BAYER[((j + py) & 3) * 4 + ((i + px) & 3)] >= level) continue;
      const o = (j * d + i) * 4;
      img.data[o] = (rgb >> 16) & 255;
      img.data[o + 1] = (rgb >> 8) & 255;
      img.data[o + 2] = rgb & 255;
      img.data[o + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  ditherCache.set(key, c);
  return c;
}

/** Fixed bristle layout for a mop stroke: offsets in units of radius, plus thickness. */
function bristles(key: number) {
  const rnd = mulberry(key || 1);
  const out: { u: number; v: number; w: number }[] = [];
  // a few fat tufts and many thin hairs; gaps between them read as streaks
  for (let i = 0; i < 24; i++) {
    // stratified around the disc so streaks spread across the whole width
    const a = ((i + rnd() * 0.8) / 24) * Math.PI * 2,
      rr = 0.25 + 0.75 * Math.pow(rnd(), 0.6);
    const fat = rnd() < 0.2;
    out.push({ u: Math.cos(a) * rr, v: Math.sin(a) * rr, w: fat ? 0.14 + rnd() * 0.1 : 0.03 + rnd() * 0.07 });
  }
  return out;
}

function gauss(rnd: () => number) {
  return Math.sqrt(-2 * Math.log(rnd() || 1e-6)) * Math.cos(2 * Math.PI * rnd());
}

export function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- stamping

/** Render stamps into ctx (the stroke buffer). Accumulates touched area into `b`. */
export function renderStamps(ctx: C2D, id: BrushId | 'eraser-hard' | 'eraser-soft', color: string, stamps: Stamp[], b: Bounds) {
  if (!stamps.length) return;
  ctx.save();
  switch (id) {
    case 'pixel':
    case 'eraser-hard': {
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = color;
      for (const s of stamps) {
        const d = Math.max(1, Math.round(s.size));
        const x = Math.floor(s.x) - (d >> 1),
          y = Math.floor(s.y) - (d >> 1);
        if (d <= 2) ctx.fillRect(x, y, d, d);
        else ctx.drawImage(aliasedMask(d, color), x, y);
        b.add(x, y);
        b.add(x + d, y + d);
      }
      break;
    }
    case 'square': {
      ctx.fillStyle = color;
      for (const s of stamps) {
        const d = Math.max(1, Math.round(s.size));
        const x = Math.floor(s.x) - (d >> 1),
          y = Math.floor(s.y) - (d >> 1);
        ctx.fillRect(x, y, d, d);
        b.add(x, y);
        b.add(x + d, y + d);
      }
      break;
    }
    case 'dither': {
      ctx.imageSmoothingEnabled = false;
      for (const s of stamps) {
        const d = Math.max(2, Math.round(s.size));
        const x = Math.floor(s.x) - (d >> 1),
          y = Math.floor(s.y) - (d >> 1);
        const level = Math.max(1, Math.min(16, Math.round(8 * s.alpha)));
        ctx.drawImage(ditherMask(d, color, level, ((x % 4) + 4) % 4, ((y % 4) + 4) % 4), x, y);
        b.add(x, y);
        b.add(x + d, y + d);
      }
      break;
    }
    case 'ink':
    case 'eraser-soft': {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const s of stamps) {
        const r = Math.max(0.35, s.size / 2);
        ctx.moveTo(s.x + r, s.y);
        ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
        b.add(s.x, s.y, r + 1);
      }
      ctx.fill();
      break;
    }
    case 'tag': {
      // chisel-tip marker held at a fixed 40° angle
      ctx.fillStyle = color;
      ctx.beginPath();
      const c = Math.cos(-0.7),
        sn = Math.sin(-0.7);
      for (const s of stamps) {
        const hw = Math.max(0.6, s.size / 2),
          hh = Math.max(0.6, s.size * 0.16);
        const pts = [
          [-hw, -hh],
          [hw, -hh],
          [hw, hh],
          [-hw, hh],
        ].map(([u, v]) => [s.x + u * c - v * sn, s.y + u * sn + v * c]);
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.closePath();
        b.add(s.x, s.y, hw + 1);
      }
      ctx.fill();
      break;
    }
    case 'mop': {
      // solid core plus fixed bristles: the gaps between bristles leave streaks
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const s of stamps) {
        const r = Math.max(1, s.size / 2);
        const core = r * 0.22;
        ctx.moveTo(s.x + core, s.y);
        ctx.arc(s.x, s.y, core, 0, Math.PI * 2);
        for (const br of bristles(s.key ?? 1)) {
          const bx = s.x + br.u * r * 0.92,
            by = s.y + br.v * r * 0.92;
          const w = Math.max(0.5, br.w * r);
          ctx.moveTo(bx + w, by);
          ctx.arc(bx, by, w, 0, Math.PI * 2);
        }
        b.add(s.x, s.y, r + 2);
      }
      ctx.fill();
      break;
    }
    case 'can': {
      // gaussian particle cloud with a little overspray
      ctx.fillStyle = color;
      for (const s of stamps) {
        const r = s.size / 2;
        const rnd = mulberry(s.seed * 7919 + 13);
        const n = Math.min(320, Math.round(8 + r * 3.2 * (0.35 + 0.65 * s.alpha)));
        const dot = Math.max(0.6, Math.min(2.2, r / 22));
        ctx.globalAlpha = 0.55 + 0.45 * s.alpha;
        for (let i = 0; i < n; i++) {
          const far = rnd() < 0.08;
          const k = far ? 0.75 : 0.36;
          const x = s.x + gauss(rnd) * r * k,
            y = s.y + gauss(rnd) * r * k;
          const dd = dot * (0.5 + rnd());
          ctx.fillRect(x - dd / 2, y - dd / 2, dd, dd);
        }
        b.add(s.x, s.y, r * 1.6 + 3);
      }
      break;
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- stroke building

export type PressureMode = 'real' | 'sim' | 'none';

/**
 * Turns smoothed input points into evenly spaced stamps, handling pressure
 * (real or simulated from speed), tapering and pixel-perfect lines.
 */
export class StrokeBuilder {
  stamps: Stamp[] = [];
  private def: BrushDef;
  private last: { x: number; y: number; p: number; t: number } | null = null;
  private residual = 0;
  private travelled = 0;
  private simP = 0.5;
  private seed = 1;
  private key = (Math.random() * 1e9) | 0;
  // pixel-perfect state
  private pxLast: { x: number; y: number } | null = null;
  private pxPending: { x: number; y: number }[] = [];

  constructor(
    public brush: BrushId,
    public set: BrushSettings,
    public pressure: PressureMode,
    private scale: number,
    public eraser = false,
    private pixelPerfect = true,
    private pressureGamma = 1,
  ) {
    this.def = BRUSHES[brush];
  }

  get aliased() {
    return this.def.aliased || (this.eraser && this.brush === 'pixel');
  }

  private pressureAt(p: number) {
    const pr = this.pressure === 'none' ? 1 : Math.pow(Math.max(0.02, p), this.pressureGamma);
    const sizeK = this.def.sizePressure && this.pressure !== 'none' ? 0.12 + 0.88 * pr : 1;
    const alphaK = this.def.alphaPressure && this.pressure !== 'none' ? 0.15 + 0.85 * pr : 1;
    return { sizeK, alphaK };
  }

  /** Feed a smoothed point. Returns stamps that are ready to draw. */
  add(pt: InPt): Stamp[] {
    let p = pt.p;
    if (this.pressure === 'sim') {
      // Faster → thinner, like a real brush lifting. Speed in screen px/ms.
      if (this.last) {
        const dt = Math.max(1, pt.t - this.last.t);
        const v = (Math.hypot(pt.x - this.last.x, pt.y - this.last.y) * this.scale) / dt;
        const target = Math.max(0.25, Math.min(1, 1.1 - v * 0.28));
        this.simP += (target - this.simP) * Math.min(1, dt / 40);
      } else this.simP = 0.7;
      const taperLen = Math.max(6, this.set.size * 2.2);
      const ramp = this.def.taper ? Math.min(1, 0.2 + (0.8 * this.travelled) / taperLen) : 1;
      p = this.simP * ramp;
    }
    if (this.aliased) return this.addAliased(pt);

    const out: Stamp[] = [];
    if (!this.last) {
      this.last = { x: pt.x, y: pt.y, p, t: pt.t };
      out.push(this.stamp(pt.x, pt.y, p));
      return out;
    }
    const a = this.last;
    const dx = pt.x - a.x,
      dy = pt.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return out;
    let d = this.residual;
    while (true) {
      const t0 = d / len;
      const pp = a.p + (p - a.p) * Math.min(1, t0);
      const size = this.set.size * this.pressureAt(pp).sizeK;
      const step = Math.max(0.4, size * this.def.spacing);
      if (d === 0) d = step;
      if (d > len) {
        this.residual = d - len;
        break;
      }
      const t = d / len;
      out.push(this.stamp(a.x + dx * t, a.y + dy * t, a.p + (p - a.p) * t));
      d += step;
    }
    this.travelled += len;
    this.last = { x: pt.x, y: pt.y, p, t: pt.t };
    return out;
  }

  private stamp(x: number, y: number, p: number): Stamp {
    const { sizeK, alphaK } = this.pressureAt(p);
    const s: Stamp = { x, y, size: this.set.size * sizeK, alpha: alphaK, seed: this.seed++, key: this.key };
    this.stamps.push(s);
    return s;
  }

  /** Bresenham between integer positions; pixel-perfect drops L-shaped corners. */
  private addAliased(pt: InPt): Stamp[] {
    const x = Math.floor(pt.x),
      y = Math.floor(pt.y);
    const out: Stamp[] = [];
    const size = this.set.size;
    if (!this.pxLast) {
      this.pxLast = { x, y };
      this.last = { x: pt.x, y: pt.y, p: pt.p, t: pt.t };
      if (size <= 1 && this.pixelPerfect && this.def.id === 'pixel') this.pxPending.push({ x, y });
      else out.push(this.stamp(x + 0.5, y + 0.5, 1));
      return out;
    }
    let x0 = this.pxLast.x,
      y0 = this.pxLast.y;
    const dx = Math.abs(x - x0),
      dy = -Math.abs(y - y0);
    const sx = x0 < x ? 1 : -1,
      sy = y0 < y ? 1 : -1;
    let err = dx + dy;
    const step = Math.max(1, Math.round(size * 0.2));
    let n = 0;
    const pts: { x: number; y: number }[] = [];
    while (x0 !== x || y0 !== y) {
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
      if (++n % step === 0 || (x0 === x && y0 === y)) pts.push({ x: x0, y: y0 });
    }
    this.pxLast = { x, y };
    this.last = { x: pt.x, y: pt.y, p: pt.p, t: pt.t };
    if (size <= 1 && this.pixelPerfect && this.def.id === 'pixel') {
      for (const q of pts) {
        this.pxPending.push(q);
        // If the pending trio forms an L, drop the corner pixel.
        while (this.pxPending.length >= 3) {
          const [a, b, c] = this.pxPending;
          const ab = Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;
          const bc = Math.abs(b.x - c.x) + Math.abs(b.y - c.y) === 1;
          const diag = Math.abs(a.x - c.x) === 1 && Math.abs(a.y - c.y) === 1;
          if (ab && bc && diag) this.pxPending.splice(1, 1);
          else {
            const q0 = this.pxPending.shift()!;
            out.push(this.stamp(q0.x + 0.5, q0.y + 0.5, 1));
          }
          if (this.pxPending.length < 3) break;
        }
      }
      return out;
    }
    for (const q of pts) out.push(this.stamp(q.x + 0.5, q.y + 0.5, 1));
    return out;
  }

  /** Flow brushes keep depositing while held still. */
  flowTick(): Stamp[] {
    if (!this.def.flow || !this.last) return [];
    return [this.stamp(this.last.x, this.last.y, this.last.p || 1)];
  }

  /** Flush pending pixels and apply the end taper. Returns true if the whole buffer should be re-rendered. */
  finish(): { extra: Stamp[]; rerender: boolean } {
    const extra: Stamp[] = [];
    for (const q of this.pxPending) extra.push(this.stamp(q.x + 0.5, q.y + 0.5, 1));
    this.pxPending = [];
    if (this.pressure === 'sim' && this.def.taper && this.stamps.length > 3) {
      const taperLen = Math.max(6, this.set.size * 2.2);
      let acc = 0;
      for (let i = this.stamps.length - 1; i > 0; i--) {
        const s = this.stamps[i],
          prev = this.stamps[i - 1];
        const k = acc / taperLen;
        if (k >= 1) break;
        s.size *= 0.2 + 0.8 * k;
        acc += Math.hypot(s.x - prev.x, s.y - prev.y);
      }
      return { extra, rerender: true };
    }
    return { extra, rerender: false };
  }
}

/** Convert a polyline into stamps for the current brush (used for shapes). */
export function stampsAlong(builder: StrokeBuilder, pts: { x: number; y: number }[], closed: boolean): Stamp[] {
  const seq = closed && pts.length > 2 ? [...pts, pts[0]] : pts;
  let t = 0;
  const all: Stamp[] = [];
  for (const p of seq) {
    t += 4;
    all.push(...builder.add({ x: p.x, y: p.y, t, p: 1 }));
  }
  all.push(...builder.finish().extra);
  return builder.stamps;
}
