import type { Rect } from './geom';
import { makeCanvas, ctx2d, type Page, type Ctx } from './page';

/** Draws the active layer's region with something live on top (stroke, fill reveal, floating pixels). */
export type LiveDraw = (ctx: Ctx, r: Rect) => void;

/**
 * Composites the page into the display canvas. During live operations the layers
 * below and above the active one are cached so a stroke only re-blends three images
 * inside its dirty rectangle.
 */
export class Compositor {
  display: HTMLCanvasElement;
  dctx: CanvasRenderingContext2D;
  below: OffscreenCanvas | null = null;
  above: OffscreenCanvas | null = null;
  /** Scratch for composing active layer + live op. */
  scratch: OffscreenCanvas;
  sctx: Ctx;
  live: LiveDraw | null = null;
  private checker: CanvasPattern | null = null;

  constructor(
    display: HTMLCanvasElement,
    public page: Page,
  ) {
    this.display = display;
    this.dctx = display.getContext('2d', { alpha: false, desynchronized: true }) as CanvasRenderingContext2D;
    this.scratch = makeCanvas(page.width, page.height);
    this.sctx = ctx2d(this.scratch);
    this.resize();
  }

  setPage(page: Page) {
    this.page = page;
    this.resize();
  }

  resize() {
    const { width, height } = this.page;
    if (this.display.width !== width || this.display.height !== height) {
      this.display.width = width;
      this.display.height = height;
    }
    if (this.scratch.width !== width || this.scratch.height !== height) {
      this.scratch = makeCanvas(width, height);
      this.sctx = ctx2d(this.scratch);
    }
    // allocate the stroke caches now so the first stroke doesn't pay for it
    this.below = makeCanvas(width, height);
    this.above = makeCanvas(width, height);
    ctx2d(this.below).clearRect(0, 0, 1, 1);
    ctx2d(this.above).clearRect(0, 0, 1, 1);
  }

  private checkerPattern(ctx: CanvasRenderingContext2D) {
    if (this.checker) return this.checker;
    const c = makeCanvas(16, 16);
    const g = ctx2d(c);
    g.fillStyle = '#D9D4C2';
    g.fillRect(0, 0, 16, 16);
    g.fillStyle = '#ECE6CC';
    g.fillRect(0, 0, 8, 8);
    g.fillRect(8, 8, 8, 8);
    this.checker = ctx.createPattern(c, 'repeat');
    return this.checker!;
  }

  /** Cache layers under/over the active one. Call when a live operation starts. */
  beginLive(live: LiveDraw) {
    const p = this.page;
    const { width: w, height: h } = p;
    if (!this.below || this.below.width !== w || this.below.height !== h) {
      this.below = makeCanvas(w, h);
      this.above = makeCanvas(w, h);
    }
    const b = ctx2d(this.below),
      a = ctx2d(this.above!);
    b.clearRect(0, 0, w, h);
    a.clearRect(0, 0, w, h);
    p.layers.forEach((l, i) => {
      if (!l.visible || i === p.activeIndex) return;
      const g = i < p.activeIndex ? b : a;
      g.globalAlpha = l.opacity;
      g.drawImage(l.canvas, 0, 0);
    });
    b.globalAlpha = a.globalAlpha = 1;
    this.live = live;
  }

  endLive() {
    this.live = null;
  }

  invalidateCaches() {
    if (this.live) this.beginLive(this.live);
  }

  render(r?: Rect | null) {
    const p = this.page;
    const rect = r ?? { x: 0, y: 0, w: p.width, h: p.height };
    const x = Math.max(0, Math.floor(rect.x)),
      y = Math.max(0, Math.floor(rect.y));
    const w = Math.min(p.width, Math.ceil(rect.x + rect.w)) - x;
    const h = Math.min(p.height, Math.ceil(rect.y + rect.h)) - y;
    if (w <= 0 || h <= 0) return;
    const d = this.dctx;
    d.globalAlpha = 1;
    d.globalCompositeOperation = 'source-over';
    if (p.background === 'transparent') {
      d.fillStyle = this.checkerPattern(d);
    } else d.fillStyle = p.background;
    d.fillRect(x, y, w, h);

    if (this.live && this.below) {
      d.drawImage(this.below, x, y, w, h, x, y, w, h);
      const al = p.active;
      if (al.visible) {
        const s = this.sctx;
        s.clearRect(x, y, w, h);
        this.live(s, { x, y, w, h });
        d.globalAlpha = al.opacity;
        d.drawImage(this.scratch, x, y, w, h, x, y, w, h);
        d.globalAlpha = 1;
      }
      d.drawImage(this.above!, x, y, w, h, x, y, w, h);
      return;
    }
    for (const l of p.layers) {
      if (!l.visible) continue;
      d.globalAlpha = l.opacity;
      d.drawImage(l.canvas, x, y, w, h, x, y, w, h);
    }
    d.globalAlpha = 1;
  }

  /** Flatten the page into a new canvas (for export, thumbnails, picking). */
  static flatten(page: Page, withBackground = true, scale = 1): OffscreenCanvas {
    const w = Math.max(1, Math.round(page.width * scale)),
      h = Math.max(1, Math.round(page.height * scale));
    const c = makeCanvas(w, h);
    const g = ctx2d(c);
    g.imageSmoothingQuality = 'high';
    if (withBackground && page.background !== 'transparent') {
      g.fillStyle = page.background;
      g.fillRect(0, 0, w, h);
    }
    for (const l of page.layers) {
      if (!l.visible) continue;
      g.globalAlpha = l.opacity;
      g.drawImage(l.canvas, 0, 0, w, h);
    }
    return c;
  }
}
