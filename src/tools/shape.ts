import type { Engine, LiveObject, Tool } from '../engine/engine';
import type { PointerInfo, ShapeMode } from '../engine/types';
import { Bounds, matApply, matInvert, xformMat, type Pt, type Rect, unionRect, polyBounds } from '../engine/geom';
import { BRUSHES, type BrushId, type BrushSettings } from '../brushes/brushes';
import { StrokeBuilder, renderStamps, stampsAlong } from '../brushes/render';
import { isClosed, isLineLike, shapeBounds, shapeFromDrag, shapeOutline, type Shape } from '../snap/shape';
import { dragBox, drawBox, handleSquare, hitBox, type Handle } from '../engine/transformbox';
import { snapBox, snapPoint } from '../snap/snap';

export interface ShapeStyle {
  brush: BrushId;
  renderId: BrushId | 'eraser-hard' | 'eraser-soft';
  settings: BrushSettings;
  color: string;
  fillColor: string | null;
  mode: ShapeMode;
  eraser: boolean;
  opacity: number;
}

/** Draw a shape into a context using the brush that will commit it. */
export function renderShape(g: OffscreenCanvasRenderingContext2D, shape: Shape, st: ShapeStyle, b: Bounds) {
  const o = shapeOutline(shape);
  const aliased = BRUSHES[st.brush].aliased || st.renderId === 'eraser-hard';
  if ((st.mode === 'fill' || st.mode === 'both') && o.closed && o.pts.length > 2) {
    const fb = new Bounds();
    for (const p of o.pts) fb.add(p.x, p.y);
    g.save();
    g.fillStyle = st.mode === 'fill' ? st.color : (st.fillColor ?? st.color);
    g.beginPath();
    o.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.closePath();
    g.fill();
    g.restore();
    const r = fb.rect(g.canvas.width, g.canvas.height, 2);
    if (r && aliased) {
      // aliased brushes get hard-edged fills: threshold the alpha
      const img = g.getImageData(r.x, r.y, r.w, r.h);
      const d = img.data;
      for (let i = 3; i < d.length; i += 4) d[i] = d[i] >= 128 ? 255 : 0;
      g.putImageData(img, r.x, r.y);
    }
    if (r) b.addRect(r);
  }
  if (st.mode === 'outline' || st.mode === 'both') {
    const lines = [o.pts, ...(o.extra ?? [])];
    lines.forEach((pts, i) => {
      const builder = new StrokeBuilder(st.brush, st.settings, 'none', 1, st.eraser, true, 1);
      const stamps = stampsAlong(builder, pts, i === 0 && o.closed);
      renderStamps(g, st.renderId, st.color, stamps, b);
    });
  }
}

/** A shape that is still editable: handles for move, resize, rotate and corner radius. */
export class LiveShape implements LiveObject {
  kind = 'shape' as const;
  private prev: Rect | null = null;
  private drag: { h: Handle; p0: Pt; s0: Shape } | null = null;

  constructor(
    private e: Engine,
    public shape: Shape,
    public style: ShapeStyle,
    /** While attached, the shape is still being drawn (no handles). */
    public attached = false,
  ) {
    e.beginBuffer(style.eraser, style.opacity);
  }

  render() {
    const g = this.e.bctx;
    if (this.prev) g.clearRect(this.prev.x, this.prev.y, this.prev.w, this.prev.h);
    const b = new Bounds();
    renderShape(g, this.shape, this.style, b);
    const r = b.rect(this.e.page.width, this.e.page.height, 3);
    this.e.markDirty(unionRect(this.prev, r));
    this.prev = r;
    this.e.requestOverlay();
  }

  private radiusHandle(): Pt | null {
    const s = this.shape;
    if (s.kind !== 'rect') return null;
    const r = s.radius ?? 0;
    const inset = Math.max(r, 14 / (this.e.vp.scale * Math.abs(s.xf.sx || 1)));
    const lx = -s.w / 2 + Math.min(inset, s.w / 2),
      ly = -s.h / 2 + Math.min(inset * (Math.abs(s.xf.sx) / Math.abs(s.xf.sy || 1)), s.h / 2);
    return matApply(xformMat(s.xf), { x: lx, y: ly });
  }

  hit(sx: number, sy: number): Handle | null {
    if (this.attached) return null;
    const s = this.shape;
    const vp = this.e.vp;
    if (isLineLike(s)) {
      for (const k of ['a', 'b'] as const) {
        const p = vp.toScreen(s[k]!.x, s[k]!.y);
        if (Math.hypot(p.x - sx, p.y - sy) <= 10) return k;
      }
      const a = vp.toScreen(s.a!.x, s.a!.y),
        b = vp.toScreen(s.b!.x, s.b!.y);
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((sx - a.x) * dx + (sy - a.y) * dy) / l2));
      if (Math.hypot(sx - (a.x + t * dx), sy - (a.y + t * dy)) <= 8 + (this.style.settings.size * vp.scale) / 2) return 'move';
      return null;
    }
    const extra: Record<string, Pt> = {};
    const rh = this.radiusHandle();
    if (rh) extra.radius = rh;
    return hitBox(sx, sy, s.w, s.h, s.xf, vp, extra);
  }

  cursorFor(h: Handle | null) {
    if (!h) return 'default';
    if (h === 'move') return 'move';
    if (h === 'rot') return 'grab';
    return 'crosshair';
  }

  down(h: Handle, ev: PointerInfo) {
    this.drag = { h, p0: { x: ev.x, y: ev.y }, s0: structuredClone(this.shape) };
  }

  move(ev: PointerInfo) {
    if (!this.drag) return;
    const { h, p0, s0 } = this.drag;
    const snapOn = this.e.cfg.prefs().snapping && !ev.mod;
    const T = this.e.snapTargets();
    const thr = this.e.snapThreshold();
    let p: Pt = { x: ev.x, y: ev.y };
    let guides: ReturnType<typeof snapPoint>['guides'] = [];
    if (snapOn && h !== 'move' && h !== 'rot' && h !== 'radius') {
      const sp = snapPoint(p, T, thr);
      p = sp.p;
      guides = sp.guides;
    }
    let next: Shape;
    if (isLineLike(s0)) {
      if (h === 'a' || h === 'b') {
        let q = p;
        if (ev.shift) {
          const other = h === 'a' ? s0.b! : s0.a!;
          const ang = Math.round(Math.atan2(q.y - other.y, q.x - other.x) / (Math.PI / 12)) * (Math.PI / 12);
          const len = Math.hypot(q.x - other.x, q.y - other.y);
          q = { x: other.x + Math.cos(ang) * len, y: other.y + Math.sin(ang) * len };
        }
        next = { ...s0, [h]: q };
      } else {
        let dx = p.x - p0.x,
          dy = p.y - p0.y;
        if (snapOn) {
          const bb = polyBounds([s0.a!, s0.b!]);
          const sb = snapBox({ x: bb.x + dx, y: bb.y + dy, w: bb.w, h: bb.h }, T, thr);
          dx += sb.dx;
          dy += sb.dy;
          guides = sb.guides;
        }
        next = { ...s0, a: { x: s0.a!.x + dx, y: s0.a!.y + dy }, b: { x: s0.b!.x + dx, y: s0.b!.y + dy } };
      }
    } else if (h === 'radius') {
      const inv = matInvert(xformMat(s0.xf));
      const l = matApply(inv, p);
      const r = Math.max(0, Math.min(Math.min(s0.w, s0.h) / 2, (l.x + s0.w / 2 + (l.y + s0.h / 2)) / 2));
      next = { ...s0, radius: r };
    } else {
      const xf = dragBox(h, s0.w, s0.h, s0.xf, p0, p, { shift: ev.shift, alt: ev.alt });
      next = { ...s0, xf };
      if (h === 'move' && snapOn) {
        const bb = shapeBounds(next);
        const sb = snapBox(bb, T, thr);
        next.xf = { ...xf, x: xf.x + sb.dx, y: xf.y + sb.dy };
        guides = sb.guides;
      }
    }
    this.e.setGuides(guides);
    this.shape = next;
    this.render();
  }

  up() {
    this.drag = null;
    this.e.setGuides([]);
  }

  nudge(dx: number, dy: number) {
    const s = this.shape;
    if (isLineLike(s)) this.shape = { ...s, a: { x: s.a!.x + dx, y: s.a!.y + dy }, b: { x: s.b!.x + dx, y: s.b!.y + dy } };
    else this.shape = { ...s, xf: { ...s.xf, x: s.xf.x + dx, y: s.xf.y + dy } };
    this.render();
  }

  flip(axis: 'x' | 'y') {
    const s = this.shape;
    if (isLineLike(s)) {
      const c = { x: (s.a!.x + s.b!.x) / 2, y: (s.a!.y + s.b!.y) / 2 };
      const f = (p: Pt) => (axis === 'x' ? { x: 2 * c.x - p.x, y: p.y } : { x: p.x, y: 2 * c.y - p.y });
      this.shape = { ...s, a: f(s.a!), b: f(s.b!) };
    } else this.shape = { ...s, xf: { ...s.xf, sx: axis === 'x' ? -s.xf.sx : s.xf.sx, sy: axis === 'y' ? -s.xf.sy : s.xf.sy } };
    this.render();
  }

  /** Pick up the current brush, colours and fill mode. */
  refresh() {
    const cfg = this.e.cfg;
    if (this.style.eraser) {
      const er = cfg.eraser();
      this.style = { ...this.style, settings: { ...er.settings }, opacity: er.settings.opacity };
    } else {
      const id = cfg.brush();
      const set = cfg.brushSettings(id);
      const keepMode = this.style.mode;
      const isShapeTool = cfg.tool() === 'shape';
      const mode = isShapeTool ? cfg.shape().mode : keepMode;
      this.style = {
        ...this.style,
        brush: id,
        renderId: id,
        settings: { ...set },
        color: cfg.primary(),
        fillColor: mode === 'both' ? cfg.secondary() : null,
        mode,
        opacity: set.opacity,
      };
    }
    // opacity is applied when compositing the buffer, so restart it
    this.e.beginBuffer(this.style.eraser, this.style.opacity);
    this.prev = null;
    this.render();
  }

  overlay(g: CanvasRenderingContext2D, dpr: number) {
    if (this.attached) return;
    const s = this.shape;
    const vp = this.e.vp;
    if (isLineLike(s)) {
      g.save();
      g.scale(dpr, dpr);
      const a = vp.toScreen(s.a!.x, s.a!.y),
        b = vp.toScreen(s.b!.x, s.b!.y);
      g.setLineDash([4, 3]);
      g.strokeStyle = '#ECE6CC';
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.stroke();
      g.setLineDash([]);
      handleSquare(g, a.x, a.y);
      handleSquare(g, b.x, b.y);
      g.restore();
      return;
    }
    const extra: Record<string, Pt> = {};
    const rh = this.radiusHandle();
    if (rh) extra.radius = rh;
    drawBox(g, s.w, s.h, s.xf, vp, dpr, { extra });
  }

  commit() {
    const r = this.prev;
    this.e.commitBuffer(r, this.style.eraser, this.style.opacity, 'shape');
    const bb = shapeBounds(this.shape);
    if (bb.w > 2 || bb.h > 2) this.e.page.snapRects.push(bb);
    if (this.e.page.snapRects.length > 200) this.e.page.snapRects.shift();
  }

  cancel() {
    this.e.endBuffer(this.prev);
  }
}

/** Drag-out line / rect / ellipse / polygon / arrow with snapping. */
export class ShapeTool implements Tool {
  private live: LiveShape | null = null;
  private a: Pt = { x: 0, y: 0 };
  private start = { sx: 0, sy: 0 };

  constructor(private e: Engine) {}

  cursor() {
    return 'crosshair';
  }

  private style(button: number): ShapeStyle {
    const cfg = this.e.cfg;
    const id = cfg.brush();
    const set = cfg.brushSettings(id);
    const { mode } = cfg.shape();
    const primary = button === 2 ? cfg.secondary() : cfg.primary();
    const secondary = button === 2 ? cfg.primary() : cfg.secondary();
    return {
      brush: id,
      renderId: id,
      settings: { ...set },
      color: primary,
      fillColor: mode === 'both' ? secondary : null,
      mode,
      eraser: false,
      opacity: set.opacity,
    };
  }

  private snap(ev: PointerInfo): Pt {
    const p = { x: ev.x, y: ev.y };
    if (!this.e.cfg.prefs().snapping || ev.mod) {
      this.e.setGuides([]);
      return p;
    }
    const s = snapPoint(p, this.e.snapTargets(), this.e.snapThreshold());
    this.e.setGuides(s.guides);
    return s.p;
  }

  down(ev: PointerInfo) {
    if (!this.e.canPaint()) return;
    this.a = this.snap(ev);
    this.start = { sx: ev.sx, sy: ev.sy };
    const { kind, sides } = this.e.cfg.shape();
    const st = this.style(ev.button);
    this.live = new LiveShape(this.e, shapeFromDrag(kind, this.a, this.a, { shift: false, alt: false, sides }), st, true);
    this.e.cfg.noteColorUsed(st.color);
  }

  move(ev: PointerInfo) {
    if (!this.live) return;
    const b = this.snap(ev);
    const { kind, sides } = this.e.cfg.shape();
    this.live.shape = shapeFromDrag(kind, this.a, b, { shift: ev.shift, alt: ev.alt, sides });
    this.live.render();
  }

  up(ev: PointerInfo) {
    const live = this.live;
    this.live = null;
    this.e.setGuides([]);
    if (!live) return;
    if (Math.hypot(ev.sx - this.start.sx, ev.sy - this.start.sy) < 3) {
      live.cancel();
      return;
    }
    live.attached = false;
    this.e.setLive(live);
    this.e.emit('snap', { label: 'SHAPE' });
  }

  cancel() {
    this.live?.cancel();
    this.live = null;
  }

  overlay(g: CanvasRenderingContext2D, dpr: number) {
    if (this.live) return;
    void g;
    void dpr;
  }
}

export { isClosed };
