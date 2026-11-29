import type { Engine, LiveObject, Tool } from '../engine/engine';
import type { PointerInfo } from '../engine/types';
import { matApply, polyBounds, unionRect, xformMat, type Pt, type Rect, type Xform } from '../engine/geom';
import type { Layer } from '../engine/page';
import { dragBox, drawBox, hitBox, type Handle } from '../engine/transformbox';
import { snapBox } from '../snap/snap';

/** Pixels lifted off a layer (or pasted) that can be moved, scaled, rotated and flipped. */
export class LiveFloat implements LiveObject {
  kind = 'float' as const;
  private drag: { h: Handle; p0: Pt; xf0: Xform } | null = null;
  private prevRect: Rect | null = null;

  constructor(
    private e: Engine,
    public src: OffscreenCanvas,
    public xf: Xform,
    /** Area the pixels came from; cleared on commit. null for pastes. */
    public hole: Pt[] | null,
    public layer: Layer,
  ) {
    e.comp.beginLive((s, r) => {
      s.drawImage(layer.canvas, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
      if (this.hole) {
        s.save();
        clipPoly(s, this.hole);
        s.clearRect(r.x, r.y, r.w, r.h);
        s.restore();
      }
      s.save();
      s.beginPath();
      s.rect(r.x, r.y, r.w, r.h);
      s.clip();
      this.drawSrc(s);
      s.restore();
    });
    this.repaint();
  }

  private get pure() {
    return this.xf.rot === 0 && Math.abs(this.xf.sx) === 1 && Math.abs(this.xf.sy) === 1;
  }

  private drawSrc(g: OffscreenCanvasRenderingContext2D) {
    const m = xformMat(this.xf);
    g.save();
    if (this.pure) {
      // keep pixel-exact copies when only moved or flipped
      const x = Math.round(this.xf.x - this.src.width / 2),
        y = Math.round(this.xf.y - this.src.height / 2);
      g.translate(x + (this.xf.sx < 0 ? this.src.width : 0), y + (this.xf.sy < 0 ? this.src.height : 0));
      g.scale(this.xf.sx, this.xf.sy);
      g.drawImage(this.src, 0, 0);
    } else {
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
      g.drawImage(this.src, -this.src.width / 2, -this.src.height / 2);
    }
    g.restore();
  }

  corners(): Pt[] {
    const m = xformMat(this.xf);
    const w = this.src.width / 2,
      h = this.src.height / 2;
    return [
      { x: -w, y: -h },
      { x: w, y: -h },
      { x: w, y: h },
      { x: -w, y: h },
    ].map((p) => matApply(m, p));
  }

  private rect(): Rect {
    const b = polyBounds(this.corners());
    return { x: Math.floor(b.x) - 2, y: Math.floor(b.y) - 2, w: Math.ceil(b.w) + 4, h: Math.ceil(b.h) + 4 };
  }

  repaint() {
    const r = this.rect();
    const holeR = this.hole ? polyBounds(this.hole) : null;
    this.e.markDirty(unionRect(unionRect(this.prevRect, r), holeR ? { x: holeR.x - 1, y: holeR.y - 1, w: holeR.w + 2, h: holeR.h + 2 } : null));
    this.prevRect = r;
    this.e.requestOverlay();
  }

  hit(sx: number, sy: number) {
    return hitBox(sx, sy, this.src.width, this.src.height, this.xf, this.e.vp);
  }

  cursorFor(h: Handle | null) {
    return h === 'move' ? 'move' : h === 'rot' ? 'grab' : h ? 'crosshair' : 'default';
  }

  down(h: Handle, ev: PointerInfo) {
    this.drag = { h, p0: { x: ev.x, y: ev.y }, xf0: { ...this.xf } };
  }

  move(ev: PointerInfo) {
    if (!this.drag) return;
    let xf = dragBox(this.drag.h, this.src.width, this.src.height, this.drag.xf0, this.drag.p0, { x: ev.x, y: ev.y }, { shift: ev.shift, alt: ev.alt });
    if (this.drag.h === 'move') {
      if (this.e.cfg.prefs().snapping && !ev.mod) {
        this.xf = xf;
        const b = polyBounds(this.corners());
        const s = snapBox(b, this.e.snapTargets(), this.e.snapThreshold());
        xf = { ...xf, x: xf.x + s.dx, y: xf.y + s.dy };
        this.e.setGuides(s.guides);
      }
      if (this.pure) xf = { ...xf, x: Math.round(xf.x - this.src.width / 2) + this.src.width / 2, y: Math.round(xf.y - this.src.height / 2) + this.src.height / 2 };
    }
    this.xf = xf;
    this.repaint();
  }

  up() {
    this.drag = null;
    this.e.setGuides([]);
  }

  nudge(dx: number, dy: number) {
    this.xf = { ...this.xf, x: this.xf.x + dx, y: this.xf.y + dy };
    this.repaint();
  }

  flip(axis: 'x' | 'y') {
    this.xf = { ...this.xf, sx: axis === 'x' ? -this.xf.sx : this.xf.sx, sy: axis === 'y' ? -this.xf.sy : this.xf.sy };
    this.repaint();
  }

  overlay(g: CanvasRenderingContext2D, dpr: number) {
    drawBox(g, this.src.width, this.src.height, this.xf, this.e.vp, dpr);
  }

  commit() {
    const layer = this.layer;
    const holeR = this.hole ? polyBounds(this.hole) : null;
    const r0 = this.rect();
    const r = unionRect(r0, holeR ? { x: Math.floor(holeR.x) - 1, y: Math.floor(holeR.y) - 1, w: Math.ceil(holeR.w) + 3, h: Math.ceil(holeR.h) + 3 } : null)!;
    const clip = clipRect(r, this.e.page.width, this.e.page.height);
    if (clip) {
      const cap = this.e.history.capture(layer, clip, this.hole ? 'move' : 'paste');
      const g = layer.ctx;
      if (this.hole) {
        g.save();
        clipPoly(g, this.hole);
        g.clearRect(clip.x, clip.y, clip.w, clip.h);
        g.restore();
      }
      this.drawSrc(g);
      if (cap.commit()) this.e.changed();
    }
    this.e.comp.endLive();
    // the selection follows the pixels
    this.e.setSelection(this.corners());
    this.e.markDirty(r);
  }

  cancel() {
    this.e.comp.endLive();
    const holeR = this.hole ? polyBounds(this.hole) : null;
    this.e.markDirty(unionRect(this.rect(), holeR ? { x: holeR.x - 1, y: holeR.y - 1, w: holeR.w + 2, h: holeR.h + 2 } : null));
  }
}

function clipPoly(g: OffscreenCanvasRenderingContext2D, poly: Pt[]) {
  g.beginPath();
  poly.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
  g.closePath();
  g.clip();
}

function clipRect(r: Rect, w: number, h: number): Rect | null {
  const x = Math.max(0, r.x),
    y = Math.max(0, r.y);
  const x1 = Math.min(w, r.x + r.w),
    y1 = Math.min(h, r.y + r.h);
  return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : null;
}

/** Rectangle marquee and freehand lasso. Dragging inside a selection moves its pixels. */
export class SelectTool implements Tool {
  private start: PointerInfo | null = null;
  private pts: Pt[] = [];
  private moved = false;
  private moving: LiveFloat | null = null;

  constructor(
    private e: Engine,
    private mode: 'rect' | 'lasso',
  ) {}

  cursor() {
    return 'crosshair';
  }

  down(ev: PointerInfo) {
    this.moved = false;
    if (this.e.selection && this.e.inSelection(ev) && ev.button === 0) {
      const f = this.e.liftSelection();
      if (f) {
        this.moving = f;
        f.down('move', ev);
        return;
      }
    }
    this.start = ev;
    this.pts = [{ x: ev.x, y: ev.y }];
  }

  move(ev: PointerInfo) {
    if (this.moving) return this.moving.move(ev);
    if (!this.start) return;
    if (Math.hypot(ev.sx - this.start.sx, ev.sy - this.start.sy) > 2) this.moved = true;
    if (this.mode === 'lasso') this.pts.push({ x: ev.x, y: ev.y });
    else {
      let x1 = ev.x,
        y1 = ev.y;
      const a = this.start;
      if (ev.shift) {
        const m = Math.max(Math.abs(x1 - a.x), Math.abs(y1 - a.y));
        x1 = a.x + Math.sign(x1 - a.x || 1) * m;
        y1 = a.y + Math.sign(y1 - a.y || 1) * m;
      }
      const x0 = Math.round(a.x),
        y0 = Math.round(a.y);
      x1 = Math.round(x1);
      y1 = Math.round(y1);
      this.pts = [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ];
    }
    this.e.setSelection(this.pts.length >= 3 ? this.pts : null);
  }

  up() {
    if (this.moving) {
      this.moving.up();
      this.moving = null;
      return;
    }
    if (!this.moved) this.e.setSelection(null);
    this.start = null;
  }
}

/** Move tool: drags the selection's pixels, or the whole layer. */
export class MoveTool implements Tool {
  private f: LiveFloat | null = null;
  constructor(private e: Engine) {}
  cursor() {
    return 'move';
  }
  down(ev: PointerInfo) {
    const f = this.e.liftSelection();
    if (!f) return;
    this.f = f;
    f.down('move', ev);
  }
  move(ev: PointerInfo) {
    this.f?.move(ev);
  }
  up() {
    this.f?.up();
    this.f = null;
  }
}
