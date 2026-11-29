import type { Engine, Tool } from '../engine/engine';
import type { PointerInfo } from '../engine/types';
import { Bounds, dist, type Pt } from '../engine/geom';
import { makeSmoother, type Smoother } from '../engine/smoothing';
import { BRUSHES, type BrushId, type BrushSettings } from '../brushes/brushes';
import { StrokeBuilder, renderStamps, drawBlob, type PressureMode } from '../brushes/render';
import { recognize } from '../snap/quickshape';
import { regularize, transformAbout, type Shape } from '../snap/shape';
import { LiveShape, type ShapeStyle } from './shape';
import { Drips } from '../brushes/drips';

/** Freehand brush and eraser, with smoothing and hold-to-snap. */
export class BrushTool implements Tool {
  private builder: StrokeBuilder | null = null;
  private smoother: Smoother | null = null;
  private bounds = new Bounds();
  private renderId: BrushId | 'eraser-hard' | 'eraser-soft' = 'ink';
  private drips: Drips | null = null;
  private lastTick = 0;
  private lastDwellDrip = 0;
  private speed = 0;
  private settling = 0;
  /** Current ink pool (mop): grows while the pen rests in one place. */
  private pool: { x: number; y: number; seed: number; r: number; dripped: number; lastDrip: number } | null = null;
  private pools = false;
  private randomDrips = false;
  private color = '#000000';
  private opacity = 1;
  private raw: Pt[] = [];
  private holdAnchor = { x: 0, y: 0 };
  private holdStart = 0;
  private holdTried = false;
  private lastFlow = 0;
  private lastPt: PointerInfo | null = null;
  private length = 0;
  // hold-to-snap state
  private lastSpeedEmit = 0;
  private snapped: { base: Shape; shape: Shape; anchor: Pt; hold: Pt; style: ShapeStyle; label: string } | null = null;
  private stroking = false;
  private settings!: BrushSettings;

  constructor(
    private e: Engine,
    private eraser: boolean,
  ) {}

  cursor() {
    return 'none';
  }

  private currentSettings(): { id: BrushId; set: BrushSettings; hard: boolean } {
    const cfg = this.e.cfg;
    if (this.eraser) {
      const er = cfg.eraser();
      return { id: er.hard ? 'pixel' : 'ink', set: er.settings, hard: er.hard };
    }
    const id = cfg.brush();
    return { id, set: cfg.brushSettings(id), hard: false };
  }

  down(ev: PointerInfo) {
    if (this.settling) this.finishSettle();
    if (!this.e.canPaint()) return;
    const cfg = this.e.cfg;
    const { id, set, hard } = this.currentSettings();
    this.settings = set;
    this.color = this.eraser ? '#000000' : ev.button === 2 ? cfg.secondary() : cfg.primary();
    this.opacity = set.opacity;
    this.renderId = this.eraser ? (hard ? 'eraser-hard' : 'eraser-soft') : id;
    const pressure: PressureMode = ev.type === 'pen' ? 'real' : set.simPressure ? 'sim' : 'none';
    const prefs = cfg.prefs();
    this.builder = new StrokeBuilder(id, set, pressure, this.e.vp.scale, this.eraser, prefs.pixelPerfect, prefs.pressureGamma);
    this.smoother = makeSmoother(set.smoothing, cfg.smoothMode(), set.smoothAmount, this.e.vp.scale);
    this.bounds.reset();
    this.raw = [{ x: ev.x, y: ev.y }];
    this.holdAnchor = { x: ev.sx, y: ev.sy };
    this.holdStart = ev.t;
    this.holdTried = false;
    this.snapped = null;
    this.length = 0;
    this.lastPt = ev;
    this.lastFlow = performance.now();
    this.stroking = true;
    this.pools = !this.eraser && BRUSHES[id].pools;
    this.randomDrips = !this.eraser && BRUSHES[id].canDrip && set.drips;
    // pools drip on their own when held long enough, whatever the DRIPS toggle says
    this.drips = this.randomDrips || this.pools ? new Drips() : null;
    this.pool = null;
    this.lastTick = performance.now();
    this.lastDwellDrip = 0;
    this.speed = 0;
    this.e.beginBuffer(this.eraser, this.opacity);
    const first = this.smoother.start({ x: ev.x, y: ev.y, t: ev.t, p: ev.p });
    this.draw(this.builder.add(first));
    // the cap touches down: a small splotch where the stroke starts
    if (this.pools) this.growPool(ev.x, ev.y, 1.12);
    if (!this.eraser) cfg.noteColorUsed(this.color);
  }

  private draw(stamps: ReturnType<StrokeBuilder['add']>) {
    if (!stamps.length) return;
    const b = new Bounds();
    renderStamps(this.e.bctx, this.renderId, this.color, stamps, b);
    if (this.drips && this.randomDrips && !this.snapped) {
      const now = performance.now();
      const last = stamps[stamps.length - 1];
      this.drips.maybe(last.x, last.y, last.size, this.speed, now);
    }
    this.bounds.add(b.x0, b.y0);
    this.bounds.add(b.x1, b.y1);
    this.e.markDirty(b);
  }

  move(ev: PointerInfo) {
    if (!this.stroking || !this.builder || !this.smoother) return;
    if (this.snapped) return this.moveSnapped(ev);
    if (this.lastPt) {
      const d = dist(this.lastPt, ev);
      this.length += d;
      this.speed = this.speed * 0.7 + 0.3 * ((d * this.e.vp.scale) / Math.max(1, ev.t - this.lastPt.t));
      if (ev.t - this.lastSpeedEmit > 30) {
        this.e.emit('speed', { v: (d * this.e.vp.scale) / Math.max(1, ev.t - this.lastPt.t) });
        this.lastSpeedEmit = ev.t;
      }
    }
    this.lastPt = ev;
    this.raw.push({ x: ev.x, y: ev.y });
    if (Math.hypot(ev.sx - this.holdAnchor.x, ev.sy - this.holdAnchor.y) > this.e.cfg.prefs().holdTolerance) {
      this.holdAnchor = { x: ev.sx, y: ev.sy };
      this.holdStart = ev.t;
      this.holdTried = false;
      this.lastFlow = performance.now();
    }
    for (const p of this.smoother.push({ x: ev.x, y: ev.y, t: ev.t, p: ev.p })) this.draw(this.builder.add(p));
  }

  tick(now: number) {
    if (!this.stroking || !this.builder) return false;
    const prefs = this.e.cfg.prefs();
    const dt = Math.min(64, now - this.lastTick);
    this.lastTick = now;
    if (this.pools && !this.snapped) {
      // ink pools while the marker rests; the splotch grows with the wait
      const still = performance.now() - this.holdStart;
      // pool where the pointer actually stopped (not where the smoothed line lags)
      const last = this.lastPt;
      if (still > 140 && last) {
        const t = still - 140;
        // quick bloom in the first few hundred ms, then a very slow creep
        this.growPool(last.x, last.y, 1.1 + 0.36 * (1 - Math.exp(-t / 260)) + Math.min(0.3, t / 12000));
        const p = this.pool;
        // keep holding and the pool overflows into a drip, then another
        if (p && this.drips && p.dripped < 3 && t > 1100 + p.dripped * 1500 && now - p.lastDrip > 900) {
          p.dripped++;
          p.lastDrip = now;
          this.drips.spawn(p.x, p.y + p.r * 0.3, p.r * 1.5, 1);
        }
      }
    }
    if (this.drips && !this.snapped) {
      // paint pools where the can lingers
      const still = performance.now() - this.holdStart;
      if (this.randomDrips && !this.pools && still > 380 && now - this.lastDwellDrip > 520 && this.lastPt) {
        this.lastDwellDrip = now;
        this.drips.spawn(this.lastPt.x, this.lastPt.y, this.settings.size, 1.15);
      }
      this.stepDrips(dt, 1);
    }
    // flow brushes deposit while still
    if (!this.snapped && BRUSHES[this.builder.brush].flow && !this.eraser) {
      if (now - this.lastFlow > 24) {
        this.lastFlow = now;
        this.draw(this.builder.flowTick());
      }
    }
    // on Mop, resting makes ink pool and drip, so it doesn't snap
    if (!this.snapped && !this.pools && prefs.quickShape && !this.holdTried && performance.now() - this.holdStart >= prefs.holdMs && this.raw.length > 4) {
      // event timestamps share the performance.now() timeline
      this.holdTried = true;
      const rec = recognize(this.raw);
      if (rec) this.enterSnap(rec.shape, rec.label);
    }
    return true;
  }

  private style(): ShapeStyle {
    return {
      brush: this.builder!.brush,
      renderId: this.renderId,
      settings: { ...this.settings },
      color: this.color,
      fillColor: null,
      mode: 'outline',
      eraser: this.eraser,
      opacity: this.opacity,
    };
  }

  private enterSnap(shape: Shape, label: string) {
    const style = this.style();
    const hold = this.lastPt ? { x: this.lastPt.x, y: this.lastPt.y } : this.raw[this.raw.length - 1];
    this.snapped = { base: shape, shape, anchor: { ...this.raw[0] }, hold, style, label };
    this.drips = null;
    this.pool = null;
    // replace the freehand stroke with the clean shape
    const r = this.bounds.rect(this.e.page.width, this.e.page.height, 4);
    this.e.bctx.clearRect(0, 0, this.e.buffer.width, this.e.buffer.height);
    this.e.markDirty(r);
    this.renderSnapped();
    this.e.emit('snap', { label });
  }

  private snapLive: LiveShape | null = null;
  private renderSnapped() {
    if (!this.snapped) return;
    if (!this.snapLive) this.snapLive = new LiveShape(this.e, this.snapped.shape, this.snapped.style, true);
    this.snapLive.shape = this.snapped.shape;
    this.snapLive.render();
  }

  private moveSnapped(ev: PointerInfo) {
    const s = this.snapped!;
    this.lastPt = ev;
    const v0 = { x: s.hold.x - s.anchor.x, y: s.hold.y - s.anchor.y };
    const v1 = { x: ev.x - s.anchor.x, y: ev.y - s.anchor.y };
    const l0 = Math.hypot(v0.x, v0.y) || 1;
    const scale = Math.max(0.05, Math.hypot(v1.x, v1.y) / l0);
    const dRot = Math.atan2(v1.y, v1.x) - Math.atan2(v0.y, v0.x);
    let shape = transformAbout(s.base, s.base, s.anchor, scale, dRot);
    if (ev.shift) shape = regularize(shape);
    s.shape = shape;
    this.renderSnapped();
  }

  up(ev: PointerInfo) {
    if (!this.stroking || !this.builder || !this.smoother) return;
    this.stroking = false;
    if (this.snapped && this.snapLive) {
      // becomes a normal live shape with handles
      const live = this.snapLive;
      this.snapLive = null;
      live.attached = false;
      this.snapped = null;
      this.e.setLive(live);
      this.builder = null;
      return;
    }
    this.snapLive = null;
    for (const p of this.smoother.finish()) this.draw(this.builder.add(p));
    const fin = this.builder.finish();
    if (fin.rerender) {
      const r = this.bounds.rect(this.e.page.width, this.e.page.height, 4);
      if (r) this.e.bctx.clearRect(r.x, r.y, r.w, r.h);
      this.draw(this.builder.stamps);
    } else this.draw(fin.extra);
    if (this.pools) {
      // and lifts off: a splotch at the end
      const last = this.builder.stamps[this.builder.stamps.length - 1];
      if (last) this.growPool(last.x, last.y, 1.22);
    }
    this.builder = null;
    void ev;
    if (this.drips?.active) {
      // let running drips finish (quickly) before the stroke becomes one undo step
      const start = performance.now();
      let last = start;
      this.e.animating++;
      const loop = (now: number) => {
        if (!this.settling) return;
        this.stepDrips(Math.min(48, now - last), 3);
        last = now;
        if (this.drips?.active && now - start < 700) this.settling = requestAnimationFrame(loop);
        else this.finishSettle();
      };
      this.settling = requestAnimationFrame(loop);
      return;
    }
    this.commitStroke();
  }

  /** Draw (or enlarge) the ink pool at x,y to `k` times the brush radius. */
  private growPool(x: number, y: number, k: number) {
    const r = (this.settings.size / 2) * k;
    const p = this.pool;
    if (p && Math.hypot(p.x - x, p.y - y) < this.settings.size * 0.5) {
      if (r <= p.r + 0.15) return;
      p.r = r;
    } else this.pool = { x, y, seed: (Math.random() * 1e9) | 0, r, dripped: 0, lastDrip: 0 };
    const q = this.pool!;
    const b = new Bounds();
    drawBlob(this.e.bctx, q.x, q.y, q.r, q.seed, this.color, b);
    this.bounds.add(b.x0, b.y0);
    this.bounds.add(b.x1, b.y1);
    this.e.markDirty(b);
  }

  private stepDrips(dt: number, rush: number) {
    if (!this.drips) return;
    const b = new Bounds();
    this.drips.step(this.e.bctx, this.color, dt, b, rush);
    if (!b.empty) {
      this.bounds.add(b.x0, b.y0);
      this.bounds.add(b.x1, b.y1);
      this.e.markDirty(b);
    }
  }

  private finishSettle() {
    if (!this.settling) return;
    cancelAnimationFrame(this.settling);
    this.settling = 0;
    this.e.animating--;
    // draw whatever is left of the drips at full length
    for (let i = 0; i < 60 && this.drips?.active; i++) this.stepDrips(48, 4);
    this.commitStroke();
  }

  private commitStroke() {
    const r = this.bounds.rect(this.e.page.width, this.e.page.height, 3);
    this.e.commitBuffer(r, this.eraser, this.opacity, this.eraser ? 'erase' : 'stroke');
    this.e.emit('stroke', { length: this.length });
    this.drips = null;
  }

  cancel() {
    if (!this.stroking) return;
    this.stroking = false;
    this.e.endBuffer(this.bounds.rect(this.e.page.width, this.e.page.height, 3));
  }

  hover() {}

  overlay(g: CanvasRenderingContext2D, dpr: number) {
    const { set, id } = this.currentSettings();
    const aliased = this.eraser ? this.e.cfg.eraser().hard : BRUSHES[id].aliased;
    this.e.drawBrushCursor(g, dpr, set.size, aliased, this.eraser ? 'round' : BRUSHES[id].tip);
    // pulled string guide
    if (this.stroking && this.smoother && !this.snapped && set.smoothing && this.e.cfg.smoothMode() === 'string' && this.e.hover) {
      const b = this.smoother.brush();
      if (!b) return;
      const s = this.e.vp.toScreen(b.x, b.y);
      const h = this.e.hover;
      g.save();
      g.scale(dpr, dpr);
      g.strokeStyle = '#E3241B';
      g.lineWidth = 1;
      g.setLineDash([2, 3]);
      g.beginPath();
      g.moveTo(s.x, s.y);
      g.lineTo(h.sx, h.sy);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#E3241B';
      g.beginPath();
      g.arc(s.x, s.y, 2.5, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }
}
