import type { Bounds } from '../engine/geom';
import { mulberry } from './render';

interface Drip {
  x: number;
  y: number;
  w: number;
  len: number;
  cur: number;
  speed: number;
  done: boolean;
}

/**
 * Paint runs. Each drip is a thin line that grows straight down (page gravity),
 * slowing as it goes, and ends in a small bead.
 */
export class Drips {
  list: Drip[] = [];
  private rnd = mulberry((Math.random() * 1e9) | 0);
  private last = 0;
  max = 14;

  get active() {
    return this.list.some((d) => !d.done);
  }

  /** Start a drip under a stamp of the given size. */
  spawn(x: number, y: number, size: number, heavy = 1) {
    if (this.list.length >= this.max) return;
    const r = size / 2;
    const rnd = this.rnd;
    this.list.push({
      x: x + (rnd() - 0.5) * r * 1.1,
      y: y + r * (0.2 + rnd() * 0.25),
      w: Math.max(1.2, size * (0.06 + rnd() * 0.07) * heavy),
      len: size * (0.9 + rnd() * 2.8) * heavy + 6,
      cur: 0,
      speed: 0.12 + rnd() * 0.18, // page px per ms at start
      done: false,
    });
  }

  /** Maybe spawn while painting: slower strokes and bigger brushes drip more. */
  maybe(x: number, y: number, size: number, speed: number, now: number) {
    if (now - this.last < 90) return;
    this.last = now;
    const slow = Math.max(0, 1 - speed / 1.4);
    const p = 0.025 + slow * 0.09 * Math.min(2, size / 32);
    if (this.rnd() < p) this.spawn(x, y, size);
  }

  /** Advance every running drip by dt ms, drawing the new segment. Returns true while any are running. */
  step(g: OffscreenCanvasRenderingContext2D, color: string, dt: number, b: Bounds, rush = 1): boolean {
    let running = false;
    g.save();
    g.fillStyle = color;
    g.strokeStyle = color;
    g.lineCap = 'round';
    for (const d of this.list) {
      if (d.done) continue;
      const k = 1 - d.cur / d.len;
      const next = Math.min(d.len, d.cur + d.speed * dt * rush * (0.25 + k));
      // taper slightly toward the end
      g.lineWidth = d.w * (0.7 + 0.3 * k);
      g.beginPath();
      g.moveTo(d.x, d.y + d.cur);
      g.lineTo(d.x, d.y + next);
      g.stroke();
      b.add(d.x, d.y + d.cur, d.w);
      b.add(d.x, d.y + next, d.w * 1.6);
      d.cur = next;
      if (d.cur >= d.len - 0.01) {
        d.done = true;
        g.beginPath();
        g.arc(d.x, d.y + d.len, d.w * 0.85, 0, Math.PI * 2);
        g.fill();
        b.add(d.x, d.y + d.len, d.w * 1.8);
      } else running = true;
    }
    g.restore();
    return running;
  }
}
