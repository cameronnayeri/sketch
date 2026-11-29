import { BRUSHES, type BrushDef, type BrushId, type BrushSettings } from './brushes';
import type { InPt } from '../engine/smoothing';
import type { Bounds } from '../engine/geom';

export interface Stamp {
  x: number;
  y: number;
  size: number;
  alpha: number;
  seed: number;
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

const softCache = new Map<string, OffscreenCanvas>();
function softStamp(d: number, color: string): OffscreenCanvas {
  const key = d + color;
  let c = softCache.get(key);
  if (c) return c;
  if (softCache.size > 48) softCache.clear();
  c = new OffscreenCanvas(d, d);
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(d / 2, d / 2, 0, d / 2, d / 2, d / 2);
  grad.addColorStop(0, color);
  grad.addColorStop(0.45, color + 'B0');
  grad.addColorStop(1, color + '00');
  g.fillStyle = grad;
  g.fillRect(0, 0, d, d);
  softCache.set(key, c);
  return c;
}

let grainBase: OffscreenCanvas | null = null;
const grainPatterns = new Map<string, OffscreenCanvas>();
function grainCanvas(color: string): OffscreenCanvas {
  let c = grainPatterns.get(color);
  if (c) return c;
  if (grainPatterns.size > 32) grainPatterns.clear();
  if (!grainBase) {
    // Paper tooth: clustered value noise, fixed to the page so chalk catches the same grain.
    const N = 192;
    grainBase = new OffscreenCanvas(N, N);
    const g = grainBase.getContext('2d')!;
    const img = g.createImageData(N, N);
    const rnd = mulberry(7);
    const coarse = new Float32Array((N / 4) * (N / 4)).map(() => rnd());
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const c0 = coarse[((y >> 2) % (N / 4)) * (N / 4) + ((x >> 2) % (N / 4))];
        const v = c0 * 0.55 + rnd() * 0.45;
        const a = v > 0.42 ? Math.min(255, (v - 0.42) * 2.4 * 255) : 0;
        img.data[(y * N + x) * 4 + 3] = a;
      }
    g.putImageData(img, 0, 0);
  }
  c = new OffscreenCanvas(grainBase.width, grainBase.height);
  const g = c.getContext('2d')!;
  g.drawImage(grainBase, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  grainPatterns.set(color, c);
  return c;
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
    case 'marker':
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
    case 'nib': {
      ctx.fillStyle = color;
      ctx.beginPath();
      const ang = -Math.PI / 4;
      for (const s of stamps) {
        const rx = Math.max(0.5, s.size / 2),
          ry = Math.max(0.5, s.size * 0.09);
        ctx.moveTo(s.x + rx * Math.cos(ang), s.y + rx * Math.sin(ang));
        ctx.ellipse(s.x, s.y, rx, ry, ang, 0, Math.PI * 2);
        b.add(s.x, s.y, rx + 1);
      }
      ctx.fill();
      break;
    }
    case 'chalk': {
      const pat = ctx.createPattern(grainCanvas(color), 'repeat')!;
      ctx.fillStyle = pat;
      for (const s of stamps) {
        const r = Math.max(0.5, s.size / 2);
        ctx.globalAlpha = BRUSHES.chalk.stampAlpha * s.alpha;
        ctx.beginPath();
        ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
        ctx.fill();
        b.add(s.x, s.y, r + 1);
      }
      break;
    }
    case 'air': {
      for (const s of stamps) {
        const d = Math.max(2, Math.round(s.size));
        ctx.globalAlpha = BRUSHES.air.stampAlpha * s.alpha;
        ctx.drawImage(softStamp(d, color), s.x - d / 2, s.y - d / 2);
        b.add(s.x, s.y, d / 2 + 1);
      }
      break;
    }
    case 'spray': {
      ctx.fillStyle = color;
      for (const s of stamps) {
        const r = s.size / 2;
        const rnd = mulberry(s.seed);
        const n = Math.max(3, Math.round(r * 0.9));
        const dot = r > 30 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          const a = rnd() * Math.PI * 2,
            rr = Math.sqrt(rnd()) * r;
          ctx.fillRect(Math.floor(s.x + Math.cos(a) * rr), Math.floor(s.y + Math.sin(a) * rr), dot, dot);
        }
        b.add(s.x, s.y, r + 2);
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
    const s: Stamp = { x, y, size: this.set.size * sizeK, alpha: alphaK, seed: this.seed++ };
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
      if (size <= 1 && this.pixelPerfect && this.def.id !== 'spray') this.pxPending.push({ x, y });
      else out.push(this.stamp(x + 0.5, y + 0.5, 1));
      return out;
    }
    if (this.def.id === 'spray') return this.addSprayAlong(pt);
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
    if (size <= 1 && this.pixelPerfect) {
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

  private addSprayAlong(pt: InPt): Stamp[] {
    const out: Stamp[] = [];
    const a = this.last!;
    const len = Math.hypot(pt.x - a.x, pt.y - a.y);
    const step = Math.max(1, this.set.size * this.def.spacing);
    let d = this.residual || step;
    while (d <= len) {
      const t = d / len;
      out.push(this.stamp(a.x + (pt.x - a.x) * t, a.y + (pt.y - a.y) * t, 1));
      d += step;
    }
    this.residual = d - len;
    this.last = { x: pt.x, y: pt.y, p: pt.p, t: pt.t };
    this.pxLast = { x: Math.floor(pt.x), y: Math.floor(pt.y) };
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
