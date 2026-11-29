/** Input sample in page coordinates. t in ms, p pressure 0..1. */
export interface InPt {
  x: number;
  y: number;
  t: number;
  p: number;
}

export type SmoothMode = 'stabilizer' | 'string';

export interface Smoother {
  start(p: InPt): InPt;
  push(p: InPt): InPt[];
  /** Points to append on release (catch-up). */
  finish(): InPt[];
  /** Current brush position, for drawing the string guide. */
  brush(): InPt | null;
}

class Passthrough implements Smoother {
  last: InPt | null = null;
  start(p: InPt) {
    this.last = p;
    return p;
  }
  push(p: InPt) {
    this.last = p;
    return [p];
  }
  finish() {
    return [];
  }
  brush() {
    return this.last;
  }
}

/**
 * Two-pole exponential smoothing in the time domain, so behaviour doesn't depend on
 * the device's event rate. On release the brush glides the rest of the way to the
 * cursor, like a stabiliser that catches up.
 */
export class Stabilizer implements Smoother {
  private a: InPt = { x: 0, y: 0, t: 0, p: 0 };
  private b: InPt = { x: 0, y: 0, t: 0, p: 0 };
  private raw: InPt = { x: 0, y: 0, t: 0, p: 0 };
  constructor(private tau: number) {}

  start(p: InPt) {
    this.a = { ...p };
    this.b = { ...p };
    this.raw = p;
    return p;
  }

  private step(target: InPt, dt: number) {
    const k = 1 - Math.exp(-Math.max(dt, 0.5) / this.tau);
    const a = this.a,
      b = this.b;
    a.x += (target.x - a.x) * k;
    a.y += (target.y - a.y) * k;
    a.p += (target.p - a.p) * k;
    b.x += (a.x - b.x) * k;
    b.y += (a.y - b.y) * k;
    b.p += (a.p - b.p) * k;
    b.t = a.t = target.t;
  }

  push(p: InPt) {
    const dt = p.t - this.raw.t;
    this.raw = p;
    this.step(p, dt);
    return [{ ...this.b }];
  }

  finish() {
    const out: InPt[] = [];
    let t = this.raw.t;
    for (let i = 0; i < 120; i++) {
      t += 8;
      this.step({ ...this.raw, t }, 8);
      out.push({ ...this.b });
      if (Math.hypot(this.b.x - this.raw.x, this.b.y - this.raw.y) < 0.35) break;
    }
    out.push({ ...this.raw, t: t + 8 });
    return out;
  }

  brush() {
    return this.b;
  }
}

/** Pulled-string ("lazy brush"): the tip only moves once the string is taut. */
export class StringSmoother implements Smoother {
  private tip: InPt = { x: 0, y: 0, t: 0, p: 0 };
  constructor(private radius: number) {}

  start(p: InPt) {
    this.tip = { ...p };
    return p;
  }

  push(p: InPt) {
    const dx = p.x - this.tip.x,
      dy = p.y - this.tip.y;
    const d = Math.hypot(dx, dy);
    this.tip.p = p.p;
    this.tip.t = p.t;
    if (d <= this.radius) return [];
    const k = (d - this.radius) / d;
    this.tip.x += dx * k;
    this.tip.y += dy * k;
    return [{ ...this.tip }];
  }

  finish() {
    return [];
  }

  brush() {
    return this.tip;
  }
}

/**
 * Build a smoother. `intensity` 0..100. `scale` is screen px per page px, so the
 * string length is constant on screen regardless of zoom.
 */
export function makeSmoother(enabled: boolean, mode: SmoothMode, intensity: number, scale: number): Smoother {
  if (!enabled || intensity <= 0) return new Passthrough();
  const i = intensity / 100;
  if (mode === 'string') return new StringSmoother((4 + i * 76) / scale);
  return new Stabilizer(4 + Math.pow(i, 1.6) * 160);
}
