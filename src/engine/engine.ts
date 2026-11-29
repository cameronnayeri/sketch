import { Bounds, pointInPoly, polyBounds, type Pt, type Rect, unionRect } from './geom';
import { Compositor } from './compositor';
import { History, entryRect } from './history';
import { Layer, Page, makeCanvas, ctx2d, MAX_LAYERS, MAX_SIDE, type Ctx } from './page';
import { Viewport } from './viewport';
import type { EngineConfig, EngineEvents, PointerInfo, ToolId } from './types';
import type { Handle } from './transformbox';
import { snapTargets, type Guide, type SnapTargets } from '../snap/snap';
import { BRUSHES } from '../brushes/brushes';
import { BrushTool } from '../tools/brush';
import { ShapeTool } from '../tools/shape';
import { SelectTool, MoveTool, LiveFloat } from '../tools/select';
import { FillTool, PickerTool, HandTool, TextTool } from '../tools/misc';
import { rgbToHex } from '../color/color';

export interface Tool {
  down(e: PointerInfo): void;
  move(e: PointerInfo): void;
  up(e: PointerInfo): void;
  hover?(e: PointerInfo): void;
  tick?(now: number): boolean | void;
  overlay?(g: CanvasRenderingContext2D, dpr: number): void;
  cancel?(): void;
  cursor(): string;
}

export interface LiveObject {
  kind: 'shape' | 'float' | 'text';
  hit(sx: number, sy: number): Handle | null;
  down(h: Handle, e: PointerInfo): void;
  move(e: PointerInfo): void;
  up(e: PointerInfo): void;
  overlay(g: CanvasRenderingContext2D, dpr: number): void;
  commit(): void;
  cancel(): void;
  nudge?(dx: number, dy: number): void;
  refresh?(): void;
  flip?(axis: 'x' | 'y'): void;
  cursorFor?(h: Handle | null): string;
}

export interface Selection {
  poly: Pt[];
  bounds: Rect;
}

type Listener<T> = (v: T) => void;

/** Owns the page, the canvases and all pointer input. The UI drives it through methods and listens to events. */
export class Engine {
  page: Page;
  vp = new Viewport();
  history = new History();
  comp: Compositor;
  stage: HTMLElement;
  display: HTMLCanvasElement;
  overlayCanvas: HTMLCanvasElement;
  og: CanvasRenderingContext2D;
  dpr = Math.max(1, window.devicePixelRatio || 1);

  buffer: OffscreenCanvas;
  bctx: Ctx;

  tools: Record<ToolId, Tool>;
  live: LiveObject | null = null;
  selection: Selection | null = null;
  guides: Guide[] = [];
  guidePulse = 0;

  private listeners = new Map<keyof EngineEvents, Set<Listener<any>>>();
  private dirty: Rect | null = null;
  private overlayDirty = true;
  private raf = 0;
  private gesture: { kind: 'tool' | 'live' | 'pan' | 'pick' | 'scrub' | 'resize'; data?: any } | null = null;
  private pointerId = -1;
  hover: PointerInfo | null = null;
  spaceHeld = false;
  altHeld = false;
  private useRaw = 'onpointerrawupdate' in window;
  private lastCursorEmit = 0;
  private antsPhase = 0;
  animating = 0;
  /** Screen space covered by the floating panels; fit keeps the page clear of it. */
  insets = { t: 0, l: 0, r: 0, b: 0 };
  /** Mirror view: the stage is flipped with CSS, so pointer x is flipped back here. */
  mirror = false;

  constructor(
    stage: HTMLElement,
    public cfg: EngineConfig,
    page?: Page,
  ) {
    this.stage = stage;
    this.page = page ?? Engine.blankPage(2400, 1600);
    this.display = document.createElement('canvas');
    this.display.className = 'page-canvas';
    this.overlayCanvas = document.createElement('canvas');
    this.overlayCanvas.className = 'overlay-canvas';
    stage.append(this.display, this.overlayCanvas);
    this.og = this.overlayCanvas.getContext('2d')!;
    this.comp = new Compositor(this.display, this.page);
    this.buffer = makeCanvas(this.page.width, this.page.height);
    this.bctx = ctx2d(this.buffer);
    this.tools = {
      brush: new BrushTool(this, false),
      eraser: new BrushTool(this, true),
      fill: new FillTool(this),
      picker: new PickerTool(this),
      shape: new ShapeTool(this),
      marquee: new SelectTool(this, 'rect'),
      lasso: new SelectTool(this, 'lasso'),
      move: new MoveTool(this),
      text: new TextTool(this),
      hand: new HandTool(this),
    };
    this.history.onChange = () => this.emit('history', { canUndo: this.history.undoStack.length > 0, canRedo: this.history.redoStack.length > 0 });
    this.bind();
    this.resizeStage();
    this.fit();
    this.comp.render();
  }

  static blankPage(w: number, h: number, bg = '#FFFFFF') {
    const p = new Page(w, h, bg);
    p.addLayer(0);
    return p;
  }

  // ------------------------------------------------------------------ events

  on<K extends keyof EngineEvents>(k: K, fn: Listener<EngineEvents[K]>) {
    if (!this.listeners.has(k)) this.listeners.set(k, new Set());
    this.listeners.get(k)!.add(fn);
    return () => this.listeners.get(k)!.delete(fn);
  }
  emit<K extends keyof EngineEvents>(k: K, v: EngineEvents[K]) {
    this.listeners.get(k)?.forEach((fn) => fn(v));
  }

  // ------------------------------------------------------------------ setup

  private bind() {
    const s = this.stage;
    s.addEventListener('pointerdown', this.onDown);
    s.addEventListener(this.useRaw ? ('pointerrawupdate' as 'pointermove') : 'pointermove', this.onMove as any);
    if (this.useRaw) s.addEventListener('pointermove', this.onHoverMove);
    s.addEventListener('pointerup', this.onUp);
    s.addEventListener('pointercancel', this.onUp);
    s.addEventListener('pointerleave', () => {
      if (!this.gesture) {
        this.hover = null;
        this.emit('cursor', { x: 0, y: 0, inside: false });
        this.requestOverlay();
      }
    });
    s.addEventListener('wheel', this.onWheel, { passive: false });
    s.addEventListener('contextmenu', (e) => e.preventDefault());
    // Safari trackpad pinch
    let gs = 1;
    s.addEventListener('gesturestart', ((e: any) => {
      e.preventDefault();
      gs = 1;
    }) as any);
    s.addEventListener('gesturechange', ((e: any) => {
      e.preventDefault();
      const r = s.getBoundingClientRect();
      this.vp.zoomAt(e.clientX - r.left, e.clientY - r.top, e.scale / gs);
      gs = e.scale;
      this.applyView();
    }) as any);
    new ResizeObserver(() => this.resizeStage()).observe(s);
    window.addEventListener('keydown', this.onKeyMod, true);
    window.addEventListener('keyup', this.onKeyMod, true);
    window.addEventListener('blur', () => {
      this.spaceHeld = this.altHeld = false;
      this.updateCursor();
    });
  }

  private onKeyMod = (e: KeyboardEvent) => {
    const tgt = e.target as HTMLElement;
    if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.isContentEditable)) return;
    const down = e.type === 'keydown';
    if (e.code === 'Space') {
      this.spaceHeld = down;
      e.preventDefault();
      this.updateCursor();
    }
    if (e.key === 'Alt') {
      this.altHeld = down;
      e.preventDefault();
      this.updateCursor();
      this.requestOverlay();
    }
  };

  resizeStage() {
    const r = this.stage.getBoundingClientRect();
    this.dpr = Math.max(1, window.devicePixelRatio || 1);
    this.overlayCanvas.width = Math.max(1, Math.round(r.width * this.dpr));
    this.overlayCanvas.height = Math.max(1, Math.round(r.height * this.dpr));
    this.overlayCanvas.style.width = r.width + 'px';
    this.overlayCanvas.style.height = r.height + 'px';
    this.requestOverlay();
  }

  get stageSize() {
    const r = this.stage.getBoundingClientRect();
    return { w: r.width, h: r.height };
  }

  fit() {
    const { w, h } = this.stageSize;
    const i = this.insets;
    this.vp.fit(this.page.width, this.page.height, Math.max(80, w - i.l - i.r), Math.max(80, h - i.t - i.b), 24);
    this.vp.tx += i.l;
    this.vp.ty += i.t;
    this.applyView();
  }

  actualSize() {
    const { w, h } = this.stageSize;
    const i = this.insets;
    this.vp.scale = 1;
    this.vp.center(this.page.width, this.page.height, w - i.l - i.r, h - i.t - i.b);
    this.vp.tx += i.l;
    this.vp.ty += i.t;
    this.applyView();
  }

  zoomStep(dir: number) {
    const { w, h } = this.stageSize;
    const steps = [0.05, 0.1, 0.125, 0.25, 0.333, 0.5, 0.667, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
    const cur = this.vp.scale;
    let next = cur;
    if (dir > 0) next = steps.find((s) => s > cur * 1.001) ?? cur;
    else next = [...steps].reverse().find((s) => s < cur * 0.999) ?? cur;
    const c = this.hover ? { x: this.hover.sx, y: this.hover.sy } : { x: w / 2, y: h / 2 };
    this.vp.setScaleAt(c.x, c.y, next);
    this.applyView();
  }

  applyView() {
    const { scale, tx, ty } = this.vp;
    const rx = Math.round(tx),
      ry = Math.round(ty);
    this.vp.tx = rx;
    this.vp.ty = ry;
    this.display.style.transform = `translate(${rx}px, ${ry}px) scale(${scale})`;
    this.display.style.imageRendering = scale >= 1 ? 'pixelated' : 'auto';
    this.emit('view', { scale });
    this.requestOverlay();
  }

  // ------------------------------------------------------------------ frame loop

  markDirty(r: Rect | Bounds | null) {
    if (!r) return;
    const rect = r instanceof Bounds ? r.rect(this.page.width, this.page.height, 2) : r;
    this.dirty = unionRect(this.dirty, rect);
    this.schedule();
  }

  renderAll() {
    this.dirty = { x: 0, y: 0, w: this.page.width, h: this.page.height };
    this.schedule();
  }

  requestOverlay() {
    this.overlayDirty = true;
    this.schedule();
  }

  schedule() {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    this.raf = 0;
    let keep = false;
    const tool = this.gesture?.kind === 'tool' ? this.tools[this.cfg.tool()] : null;
    if (tool?.tick) keep = !!tool.tick(now) || keep;
    if (this.animating > 0) keep = true;
    if (this.dirty) {
      this.comp.render(this.dirty);
      this.dirty = null;
    }
    if (this.selection || this.guidePulse > 0) {
      const phase = Math.floor(now / 90);
      if (phase !== this.antsPhase) {
        this.antsPhase = phase;
        this.overlayDirty = true;
      }
      keep = true;
    }
    if (this.overlayDirty) {
      this.overlayDirty = false;
      this.drawOverlay(now);
    }
    if (this.gesture) keep = true;
    if (keep) this.schedule();
  };

  // ------------------------------------------------------------------ input

  private info(e: PointerEvent): PointerInfo {
    const r = this.stage.getBoundingClientRect();
    const sx = this.mirror ? r.right - e.clientX : e.clientX - r.left,
      sy = e.clientY - r.top;
    const p = this.vp.toPage(sx, sy);
    return {
      x: p.x,
      y: p.y,
      sx,
      sy,
      t: e.timeStamp,
      p: e.pointerType === 'pen' ? e.pressure || 0.5 : 0.5,
      button: e.button,
      type: e.pointerType,
      shift: e.shiftKey,
      alt: e.altKey,
      mod: e.metaKey || e.ctrlKey,
    };
  }

  private onDown = (e: PointerEvent) => {
    if (this.gesture) return;
    if (e.pointerType === 'touch' && !e.isPrimary) return;
    const info = this.info(e);
    if (document.activeElement instanceof HTMLElement && document.activeElement !== this.stage && !(this.live?.kind === 'text')) document.activeElement.blur();
    this.pointerId = e.pointerId;
    try {
      this.stage.setPointerCapture(e.pointerId);
    } catch {}
    e.preventDefault();
    const tool = this.cfg.tool();

    if (e.button === 1 || this.spaceHeld || (tool === 'hand' && e.button !== 2)) {
      this.gesture = { kind: 'pan', data: { sx: info.sx, sy: info.sy, tx: this.vp.tx, ty: this.vp.ty } };
      this.updateCursor(true);
      return;
    }
    const liveHit = this.live ? this.live.hit(info.sx, info.sy) : null;
    const ph = !liveHit && e.button === 0 ? this.pageHandleAt(info.sx, info.sy) : null;
    if (ph) {
      this.commitLive();
      this.gesture = { kind: 'resize', data: { h: ph, x0: 0, y0: 0, x1: this.page.width, y1: this.page.height } };
      this.requestOverlay();
      return;
    }
    const paintish = tool === 'brush' || tool === 'eraser' || tool === 'fill' || tool === 'shape' || tool === 'text';
    if (e.altKey && paintish && !this.live) {
      if (e.button === 2) {
        const set = this.currentSizeOwner();
        this.gesture = { kind: 'scrub', data: { sx: info.sx, sy: info.sy, size: set, moved: false, info } };
      } else {
        this.gesture = { kind: 'pick', data: { which: 'primary' } };
        this.pickAt(info, 'primary');
      }
      this.schedule();
      return;
    }
    if (this.live) {
      const h = this.live.hit(info.sx, info.sy);
      if (h && e.button === 0) {
        this.gesture = { kind: 'live' };
        this.live.down(h, info);
        this.schedule();
        return;
      }
      const wasText = this.live.kind === 'text';
      this.commitLive();
      if (wasText && tool === 'text') {
        this.gesture = null;
        return;
      }
    }
    this.gesture = { kind: 'tool' };
    this.tools[tool].down(info);
    this.schedule();
  };

  private currentSizeOwner() {
    const tool = this.cfg.tool();
    if (tool === 'eraser') return this.cfg.eraser().settings.size;
    return this.cfg.brushSettings(this.cfg.brush()).size;
  }

  private onMove = (e: PointerEvent) => {
    if (this.gesture && e.pointerId === this.pointerId) {
      const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      const evs = list.length ? list : [e];
      for (const ce of evs) this.gestureMove(this.info(ce as PointerEvent), e);
      this.hover = this.info(e);
      this.requestOverlay();
      return;
    }
    if (!this.useRaw) this.onHoverMove(e);
  };

  private onHoverMove = (e: PointerEvent) => {
    if (this.gesture) return;
    const info = this.info(e);
    this.hover = info;
    this.tools[this.cfg.tool()].hover?.(info);
    this.updateCursor();
    this.emitCursor(info);
    this.requestOverlay();
  };

  private emitCursor(info: PointerInfo) {
    const now = performance.now();
    if (now - this.lastCursorEmit < 30) return;
    this.lastCursorEmit = now;
    const inside = info.x >= 0 && info.y >= 0 && info.x < this.page.width && info.y < this.page.height;
    this.emit('cursor', { x: Math.floor(info.x), y: Math.floor(info.y), inside });
  }

  private gestureMove(info: PointerInfo, raw: PointerEvent) {
    const g = this.gesture!;
    switch (g.kind) {
      case 'pan':
        this.vp.tx = g.data.tx + info.sx - g.data.sx;
        this.vp.ty = g.data.ty + info.sy - g.data.sy;
        this.applyView();
        break;
      case 'pick':
        this.pickAt(info, g.data.which);
        break;
      case 'scrub': {
        const d = info.sx - g.data.sx + (g.data.sy - info.sy) * 0.5;
        if (Math.abs(d) > 3) g.data.moved = true;
        if (g.data.moved) {
          const size = Math.max(1, Math.min(500, Math.round(g.data.size * Math.pow(1.012, d))));
          this.cfg.setSize(size);
          this.emit('scrub', { size });
          this.requestOverlay();
        }
        break;
      }
      case 'live':
        this.live?.move(info);
        break;
      case 'tool':
        this.tools[this.cfg.tool()].move(info);
        break;
      case 'resize': {
        const d = g.data,
          h: string = d.h;
        const { width: W, height: H } = this.page;
        const x = Math.round(info.x),
          y = Math.round(info.y);
        if (h.includes('e')) d.x1 = Math.max(1, Math.min(MAX_SIDE, x));
        if (h.includes('s')) d.y1 = Math.max(1, Math.min(MAX_SIDE, y));
        if (h.includes('w')) d.x0 = Math.min(W - 1, Math.max(W - MAX_SIDE, x));
        if (h.includes('n')) d.y0 = Math.min(H - 1, Math.max(H - MAX_SIDE, y));
        this.emit('resizing', { w: d.x1 - d.x0, h: d.y1 - d.y0 });
        this.requestOverlay();
        break;
      }
    }
    void raw;
  }

  private onUp = (e: PointerEvent) => {
    if (!this.gesture || e.pointerId !== this.pointerId) return;
    const info = this.info(e);
    const g = this.gesture;
    this.gesture = null;
    try {
      this.stage.releasePointerCapture(e.pointerId);
    } catch {}
    switch (g.kind) {
      case 'tool':
        this.tools[this.cfg.tool()].up(info);
        break;
      case 'live':
        this.live?.up(info);
        break;
      case 'scrub':
        if (!g.data.moved) this.pickAt(g.data.info, 'secondary');
        break;
      case 'resize': {
        const d = g.data;
        const w = d.x1 - d.x0,
          h = d.y1 - d.y0;
        if (w !== this.page.width || h !== this.page.height || d.x0 || d.y0) {
          this.resizePage(w, h, -d.x0, -d.y0, w * h > this.page.width * this.page.height ? 'expand canvas' : 'crop canvas');
          // keep the drawing where it was on screen
          this.vp.tx += d.x0 * this.vp.scale;
          this.vp.ty += d.y0 * this.vp.scale;
          this.applyView();
        }
        this.emit('resizing', null);
        break;
      }
    }
    this.guides = [];
    this.updateCursor();
    this.requestOverlay();
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = this.stage.getBoundingClientRect();
    const sx = e.clientX - r.left,
      sy = e.clientY - r.top;
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const dx = e.deltaX * k,
      dy = e.deltaY * k;
    const zoom = e.ctrlKey || e.metaKey || (this.cfg.prefs().wheel === 'zoom' && !e.shiftKey);
    if (zoom) {
      // pinch arrives as ctrl+wheel with small deltas; mouse wheels with large ones
      const f = Math.exp(-dy * (e.ctrlKey && Math.abs(dy) < 50 ? 0.012 : 0.0025));
      this.vp.zoomAt(sx, sy, f);
    } else {
      this.vp.tx -= e.shiftKey && !dx ? dy : dx;
      this.vp.ty -= e.shiftKey && !dx ? 0 : dy;
    }
    this.applyView();
    if (this.hover) {
      const p = this.vp.toPage(this.hover.sx, this.hover.sy);
      this.hover.x = p.x;
      this.hover.y = p.y;
    }
  };

  updateCursor(grabbing = false) {
    let c = 'default';
    const tool = this.tools[this.cfg.tool()];
    if (grabbing || this.gesture?.kind === 'pan') c = 'grabbing';
    else if (this.spaceHeld) c = 'grab';
    else if (this.altHeld && this.isPaintish()) c = 'none';
    else if (this.gesture?.kind === 'resize') c = HANDLE_CURSOR[this.gesture.data.h];
    else if (this.hover && !this.gesture && !(this.live && this.live.hit(this.hover.sx, this.hover.sy)) && this.pageHandleAt(this.hover.sx, this.hover.sy))
      c = HANDLE_CURSOR[this.pageHandleAt(this.hover.sx, this.hover.sy)!];
    else if (this.live && this.hover) {
      const h = this.live.hit(this.hover.sx, this.hover.sy);
      c = h ? (this.live.cursorFor?.(h) ?? 'move') : tool.cursor();
    } else c = tool.cursor();
    if (this.stage.style.cursor !== c) this.stage.style.cursor = c;
  }

  /** Screen positions of the canvas-size handles, just outside the page edge. */
  pageHandles(): Record<string, { x: number; y: number }> {
    const vp = this.vp;
    const a = vp.toScreen(0, 0),
      b = vp.toScreen(this.page.width, this.page.height);
    const o = 6,
      mx = (a.x + b.x) / 2,
      my = (a.y + b.y) / 2;
    return {
      nw: { x: a.x - o, y: a.y - o },
      n: { x: mx, y: a.y - o },
      ne: { x: b.x + o, y: a.y - o },
      e: { x: b.x + o, y: my },
      se: { x: b.x + o, y: b.y + o },
      s: { x: mx, y: b.y + o },
      sw: { x: a.x - o, y: b.y + o },
      w: { x: a.x - o, y: my },
    };
  }

  pageHandleAt(sx: number, sy: number): string | null {
    if (!this.cfg.prefs().canvasHandles) return null;
    for (const [k, p] of Object.entries(this.pageHandles())) if (Math.abs(p.x - sx) <= 7 && Math.abs(p.y - sy) <= 7) return k;
    return null;
  }

  private drawPageHandles(g: CanvasRenderingContext2D, dpr: number) {
    const resizing = this.gesture?.kind === 'resize' ? this.gesture.data : null;
    if (!this.cfg.prefs().canvasHandles && !resizing) return;
    g.save();
    g.scale(dpr, dpr);
    const hot = this.hover && !this.gesture ? this.pageHandleAt(this.hover.sx, this.hover.sy) : null;
    for (const [k, p] of Object.entries(this.pageHandles())) {
      const on = k === hot || resizing?.h === k;
      g.fillStyle = '#0D0C0A';
      g.fillRect(Math.round(p.x) - 4, Math.round(p.y) - 4, 8, 8);
      g.fillStyle = on ? '#E3241B' : '#ECE6CC';
      g.fillRect(Math.round(p.x) - 3, Math.round(p.y) - 3, 6, 6);
    }
    if (resizing) {
      const a = this.vp.toScreen(resizing.x0, resizing.y0),
        b = this.vp.toScreen(resizing.x1, resizing.y1);
      g.setLineDash([5, 4]);
      g.lineWidth = 1;
      g.strokeStyle = '#0D0C0A';
      g.strokeRect(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5, Math.round(b.x - a.x), Math.round(b.y - a.y));
      g.strokeStyle = '#E3241B';
      g.lineDashOffset = 4.5;
      g.strokeRect(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5, Math.round(b.x - a.x), Math.round(b.y - a.y));
      g.setLineDash([]);
      const label = `${resizing.x1 - resizing.x0} × ${resizing.y1 - resizing.y0}`;
      g.font = '11px "Departure Mono", monospace';
      const tw = g.measureText(label).width;
      const lx = Math.round(b.x) + 10,
        ly = Math.round(b.y) + 10;
      g.fillStyle = '#0D0C0A';
      g.fillRect(lx - 4, ly - 12, tw + 8, 17);
      g.fillStyle = '#7CC7B6';
      g.fillText(label, lx, ly);
    }
    g.restore();
  }

  isPaintish() {
    const t = this.cfg.tool();
    return t === 'brush' || t === 'eraser' || t === 'fill' || t === 'shape' || t === 'text';
  }

  // ------------------------------------------------------------------ picking

  /** Composite of all visible layers in an n×n block centred on (x,y). */
  sampleBlock(x: number, y: number, n: number): ImageData {
    const c = makeCanvas(n, n);
    const g = ctx2d(c, true);
    const x0 = Math.floor(x) - (n >> 1),
      y0 = Math.floor(y) - (n >> 1);
    if (this.page.background !== 'transparent') {
      g.fillStyle = this.page.background;
      g.fillRect(0, 0, n, n);
    }
    for (const l of this.page.layers) {
      if (!l.visible) continue;
      g.globalAlpha = l.opacity;
      g.drawImage(l.canvas, x0, y0, n, n, 0, 0, n, n);
    }
    return g.getImageData(0, 0, n, n);
  }

  pickAt(info: PointerInfo, which: 'primary' | 'secondary') {
    if (info.x < 0 || info.y < 0 || info.x >= this.page.width || info.y >= this.page.height) return;
    const d = this.sampleBlock(info.x, info.y, 1).data;
    if (d[3] === 0) return;
    const hex = rgbToHex({ r: d[0], g: d[1], b: d[2] });
    this.cfg.setColor(which, hex);
    this.emit('pick', { hex });
  }

  // ------------------------------------------------------------------ stroke buffer

  selectionClip(g: Ctx) {
    if (!this.selection) return;
    g.beginPath();
    this.selection.poly.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.closePath();
    g.clip();
  }

  /** Start compositing the stroke buffer over the active layer. */
  beginBuffer(erase: boolean, opacity: number) {
    const b = this.bctx;
    b.restore();
    b.save();
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.clearRect(0, 0, this.buffer.width, this.buffer.height);
    this.selectionClip(b);
    const layer = this.page.active;
    this.comp.beginLive((s, r) => {
      s.drawImage(layer.canvas, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
      s.globalAlpha = opacity;
      s.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
      s.drawImage(this.buffer, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
      s.globalAlpha = 1;
      s.globalCompositeOperation = 'source-over';
    });
  }

  /** Merge the stroke buffer into the active layer as one undo step. */
  commitBuffer(rect: Rect | null, erase: boolean, opacity: number, label: string) {
    const layer = this.page.active;
    if (rect) {
      const cap = this.history.capture(layer, rect, label);
      const g = layer.ctx;
      g.globalAlpha = opacity;
      g.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
      g.drawImage(this.buffer, rect.x, rect.y, rect.w, rect.h, rect.x, rect.y, rect.w, rect.h);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      if (cap.commit()) this.changed();
    }
    this.endBuffer(rect);
  }

  endBuffer(rect: Rect | null) {
    const b = this.bctx;
    b.restore();
    b.save();
    b.clearRect(0, 0, this.buffer.width, this.buffer.height);
    this.comp.endLive();
    if (rect) this.markDirty(rect);
  }

  canPaint(): boolean {
    const l = this.page.active;
    if (!l.visible) {
      this.emit('flash', { msg: 'LAYER HIDDEN' });
      return false;
    }
    return true;
  }

  changed() {
    this.page.meta.updatedAt = Date.now();
    this.emit('change', undefined);
  }

  // ------------------------------------------------------------------ live objects

  setLive(obj: LiveObject | null) {
    this.live = obj;
    this.emit('live', { kind: obj?.kind ?? null });
    this.requestOverlay();
    this.updateCursor();
  }

  commitLive() {
    const l = this.live;
    if (!l) return;
    this.live = null;
    l.commit();
    this.emit('live', { kind: null });
    this.requestOverlay();
  }

  cancelLive() {
    const l = this.live;
    if (!l) return false;
    this.live = null;
    l.cancel();
    this.emit('live', { kind: null });
    this.requestOverlay();
    return true;
  }

  refreshLive() {
    this.live?.refresh?.();
  }

  // ------------------------------------------------------------------ snapping

  snapTargets(): SnapTargets {
    return snapTargets(this.page.width, this.page.height, this.page.snapRects);
  }

  snapThreshold() {
    return 7 / this.vp.scale;
  }

  setGuides(g: Guide[]) {
    const had = this.guides.length;
    this.guides = g;
    if (g.length && !had) {
      this.guidePulse = performance.now();
      this.emit('guide', undefined);
    }
    this.requestOverlay();
  }

  // ------------------------------------------------------------------ selection

  setSelection(poly: Pt[] | null) {
    if (poly && poly.length >= 3) {
      const b = polyBounds(poly);
      if (b.w < 1 || b.h < 1) poly = null;
      else this.selection = { poly, bounds: b };
    }
    if (!poly || poly.length < 3) this.selection = null;
    this.emit('selection', { active: !!this.selection });
    this.requestOverlay();
  }

  selectAll() {
    this.commitLive();
    const { width: w, height: h } = this.page;
    this.setSelection([
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
    ]);
  }

  deselect() {
    this.commitLive();
    this.setSelection(null);
  }

  inSelection(p: Pt) {
    return !!this.selection && pointInPoly(p, this.selection.poly);
  }

  /** Lift the selected pixels (or whole layer) into a floating, transformable object. */
  liftSelection(): LiveFloat | null {
    if (!this.canPaint()) return null;
    const layer = this.page.active;
    const poly = this.selection?.poly ?? [
      { x: 0, y: 0 },
      { x: this.page.width, y: 0 },
      { x: this.page.width, y: this.page.height },
      { x: 0, y: this.page.height },
    ];
    const b = polyBounds(poly);
    const x = Math.max(0, Math.floor(b.x)),
      y = Math.max(0, Math.floor(b.y));
    const w = Math.min(this.page.width, Math.ceil(b.x + b.w)) - x;
    const h = Math.min(this.page.height, Math.ceil(b.y + b.h)) - y;
    if (w <= 0 || h <= 0) return null;
    const src = makeCanvas(w, h);
    const g = ctx2d(src);
    g.save();
    g.translate(-x, -y);
    g.beginPath();
    poly.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.closePath();
    g.clip();
    g.drawImage(layer.canvas, 0, 0);
    g.restore();
    const f = new LiveFloat(this, src, { x: x + w / 2, y: y + h / 2, rot: 0, sx: 1, sy: 1 }, poly, layer);
    this.setLive(f);
    return f;
  }

  /** Copy selection (or layer) pixels to a canvas. */
  copySelection(): { canvas: OffscreenCanvas; x: number; y: number } | null {
    if (this.live?.kind === 'float') {
      const f = this.live as LiveFloat;
      return { canvas: f.src, x: Math.round(f.xf.x - f.src.width / 2), y: Math.round(f.xf.y - f.src.height / 2) };
    }
    const poly = this.selection?.poly;
    const layer = this.page.active;
    const b = poly ? polyBounds(poly) : { x: 0, y: 0, w: this.page.width, h: this.page.height };
    const x = Math.max(0, Math.floor(b.x)),
      y = Math.max(0, Math.floor(b.y));
    const w = Math.min(this.page.width, Math.ceil(b.x + b.w)) - x;
    const h = Math.min(this.page.height, Math.ceil(b.y + b.h)) - y;
    if (w <= 0 || h <= 0) return null;
    const c = makeCanvas(w, h);
    const g = ctx2d(c);
    g.save();
    g.translate(-x, -y);
    if (poly) {
      g.beginPath();
      poly.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.closePath();
      g.clip();
    }
    g.drawImage(layer.canvas, 0, 0);
    g.restore();
    return { canvas: c, x, y };
  }

  /** Clear the selected area on the active layer. */
  deleteSelection() {
    if (this.live) {
      this.cancelLive();
      if (!this.selection) return;
    }
    if (!this.selection || !this.canPaint()) return;
    const layer = this.page.active;
    const b = this.selection.bounds;
    const r = { x: Math.floor(b.x), y: Math.floor(b.y), w: Math.ceil(b.w) + 1, h: Math.ceil(b.h) + 1 };
    const cap = this.history.capture(layer, r, 'delete');
    layer.ctx.save();
    this.selectionClip(layer.ctx);
    layer.ctx.clearRect(r.x, r.y, r.w, r.h);
    layer.ctx.restore();
    if (cap.commit()) this.changed();
    this.markDirty(r);
  }

  pasteImage(img: CanvasImageSource & { width: number; height: number }, at?: Pt) {
    this.commitLive();
    if (!this.canPaint()) return;
    const w = img.width as number,
      h = img.height as number;
    const src = makeCanvas(w, h);
    ctx2d(src).drawImage(img, 0, 0);
    let pos = at;
    if (!pos) {
      const { w: vw, h: vh } = this.stageSize;
      const c = this.vp.toPage(vw / 2, vh / 2);
      pos = { x: c.x, y: c.y };
    }
    const f = new LiveFloat(this, src, { x: Math.round(pos.x - w / 2) + w / 2, y: Math.round(pos.y - h / 2) + h / 2, rot: 0, sx: 1, sy: 1 }, null, this.page.active);
    this.setSelection(null);
    this.setLive(f);
    this.emit('snap', { label: 'PASTE' });
  }

  // ------------------------------------------------------------------ history

  undo() {
    if (this.cancelLive()) return;
    const e = this.history.undo();
    if (!e) return;
    this.afterHistory(e);
    this.emit('undo', undefined);
  }

  redo() {
    this.commitLive();
    const e = this.history.redo();
    if (!e) return;
    this.afterHistory(e);
    this.emit('redo', undefined);
  }

  private afterHistory(e: ReturnType<History['undo']>) {
    if (!e) return;
    const r = entryRect(e);
    this.comp.invalidateCaches();
    if (r) this.markDirty(r);
    else this.renderAll();
    if (e.kind === 'struct') this.emit('layers', undefined);
    this.changed();
  }

  // ------------------------------------------------------------------ layers

  private layerStruct(label: string, mutate: () => void) {
    const before = { layers: [...this.page.layers], active: this.page.activeIndex };
    mutate();
    const after = { layers: [...this.page.layers], active: this.page.activeIndex };
    this.history.pushStruct(
      label,
      () => {
        this.page.layers = [...before.layers];
        this.page.activeIndex = before.active;
      },
      () => {
        this.page.layers = [...after.layers];
        this.page.activeIndex = after.active;
      },
    );
    this.comp.invalidateCaches();
    this.renderAll();
    this.emit('layers', undefined);
    this.changed();
  }

  addLayer() {
    this.commitLive();
    if (this.page.layers.length >= MAX_LAYERS) return this.emit('flash', { msg: 'MAX 16 LAYERS' });
    this.layerStruct('add layer', () => this.page.addLayer());
  }

  duplicateLayer() {
    this.commitLive();
    if (this.page.layers.length >= MAX_LAYERS) return this.emit('flash', { msg: 'MAX 16 LAYERS' });
    const src = this.page.active;
    const l = new Layer(this.page.width, this.page.height, src.name + ' COPY');
    l.ctx.drawImage(src.canvas, 0, 0);
    l.opacity = src.opacity;
    l.visible = src.visible;
    this.layerStruct('duplicate layer', () => this.page.addLayer(this.page.activeIndex + 1, l));
  }

  deleteLayer() {
    this.commitLive();
    if (this.page.layers.length <= 1) return this.clearLayer();
    this.layerStruct('delete layer', () => {
      this.page.layers.splice(this.page.activeIndex, 1);
      this.page.activeIndex = Math.max(0, this.page.activeIndex - 1);
    });
  }

  moveLayer(from: number, to: number) {
    if (from === to || to < 0 || to >= this.page.layers.length) return;
    this.commitLive();
    this.layerStruct('move layer', () => {
      const [l] = this.page.layers.splice(from, 1);
      this.page.layers.splice(to, 0, l);
      this.page.activeIndex = to;
    });
  }

  selectLayer(i: number) {
    this.commitLive();
    this.page.activeIndex = Math.max(0, Math.min(this.page.layers.length - 1, i));
    this.emit('layers', undefined);
  }

  setLayerVisible(i: number, v: boolean) {
    this.page.layers[i].visible = v;
    this.comp.invalidateCaches();
    this.renderAll();
    this.emit('layers', undefined);
    this.changed();
  }

  /** Live opacity update while dragging; call commitLayerOpacity when released. */
  setLayerOpacity(i: number, o: number) {
    this.page.layers[i].opacity = o;
    this.comp.invalidateCaches();
    this.renderAll();
    this.emit('layers', undefined);
  }

  commitLayerOpacity(i: number, from: number) {
    const l = this.page.layers[i];
    const to = l.opacity;
    if (from === to) return;
    this.history.pushStruct(
      'opacity',
      () => (l.opacity = from),
      () => (l.opacity = to),
    );
    this.changed();
  }

  renameLayer(i: number, name: string) {
    this.page.layers[i].name = name.slice(0, 24).toUpperCase();
    this.emit('layers', undefined);
    this.changed();
  }

  mergeDown() {
    this.commitLive();
    const i = this.page.activeIndex;
    if (i <= 0) return;
    const top = this.page.layers[i],
      below = this.page.layers[i - 1];
    const snap = makeCanvas(below.canvas.width, below.canvas.height);
    ctx2d(snap).drawImage(below.canvas, 0, 0);
    const merged = makeCanvas(below.canvas.width, below.canvas.height);
    const doMerge = () => {
      below.ctx.globalAlpha = top.visible ? top.opacity : 0;
      below.ctx.drawImage(top.canvas, 0, 0);
      below.ctx.globalAlpha = 1;
      ctx2d(merged).drawImage(below.canvas, 0, 0);
    };
    doMerge();
    this.page.layers.splice(i, 1);
    this.page.activeIndex = i - 1;
    below.touch();
    const restore = (src: OffscreenCanvas) => {
      below.ctx.clearRect(0, 0, below.canvas.width, below.canvas.height);
      below.ctx.drawImage(src, 0, 0);
      below.touch();
    };
    this.history.pushStruct(
      'merge',
      () => {
        restore(snap);
        this.page.layers.splice(i, 0, top);
        this.page.activeIndex = i;
      },
      () => {
        restore(merged);
        this.page.layers.splice(i, 1);
        this.page.activeIndex = i - 1;
      },
      snap.width * snap.height * 8,
    );
    this.comp.invalidateCaches();
    this.renderAll();
    this.emit('layers', undefined);
    this.changed();
  }

  clearLayer() {
    this.commitLive();
    const l = this.page.active;
    const r = { x: 0, y: 0, w: this.page.width, h: this.page.height };
    const cap = this.history.capture(l, r, 'clear layer');
    l.ctx.clearRect(0, 0, r.w, r.h);
    if (cap.commit()) this.changed();
    this.renderAll();
  }

  /** Clear every layer (the CRT power-down). */
  clearPage() {
    this.commitLive();
    this.setSelection(null);
    const snaps = this.page.layers.map((l) => {
      const c = makeCanvas(l.canvas.width, l.canvas.height);
      ctx2d(c).drawImage(l.canvas, 0, 0);
      return c;
    });
    const layers = [...this.page.layers];
    const rects = [...this.page.snapRects];
    const wipe = () => {
      for (const l of layers) {
        l.ctx.clearRect(0, 0, l.canvas.width, l.canvas.height);
        l.touch();
      }
      this.page.snapRects = [];
    };
    wipe();
    this.history.pushStruct(
      'clear page',
      () => {
        layers.forEach((l, i) => {
          l.ctx.clearRect(0, 0, l.canvas.width, l.canvas.height);
          l.ctx.drawImage(snaps[i], 0, 0);
          l.touch();
        });
        this.page.snapRects = rects;
      },
      wipe,
      snaps.reduce((a, c) => a + c.width * c.height * 4, 0),
    );
    this.comp.invalidateCaches();
    this.renderAll();
    this.changed();
    this.emit('clear', undefined);
  }

  // ------------------------------------------------------------------ page

  setPage(page: Page) {
    this.cancelLive();
    this.page = page;
    this.selection = null;
    this.comp.setPage(page);
    this.buffer = makeCanvas(page.width, page.height);
    this.bctx = ctx2d(this.buffer);
    this.bctx.save();
    this.history.clear();
    this.fit();
    this.renderAll();
    this.emit('layers', undefined);
    this.emit('page', undefined);
    this.emit('selection', { active: false });
  }

  setBackground(bg: string) {
    const from = this.page.background;
    if (from === bg) return;
    this.page.background = bg;
    this.history.pushStruct(
      'background',
      () => (this.page.background = from),
      () => (this.page.background = bg),
    );
    this.renderAll();
    this.changed();
  }

  /** Resize the canvas (not the image). `ox, oy` shift existing content. */
  resizePage(w: number, h: number, ox = 0, oy = 0, label = 'resize') {
    this.commitLive();
    w = Math.max(1, Math.min(MAX_SIDE, Math.round(w)));
    h = Math.max(1, Math.min(MAX_SIDE, Math.round(h)));
    const page = this.page;
    const before = { w: page.width, h: page.height, canvases: page.layers.map((l) => l.canvas), rects: page.snapRects };
    const after = page.layers.map((l) => {
      const c = makeCanvas(w, h);
      ctx2d(c).drawImage(l.canvas, ox, oy);
      return c;
    });
    const afterRects = page.snapRects.map((r) => ({ ...r, x: r.x + ox, y: r.y + oy }));
    const apply = (W: number, H: number, cs: OffscreenCanvas[], rects: Rect[]) => {
      page.width = W;
      page.height = H;
      page.layers.forEach((l, i) => {
        l.canvas = cs[i];
        l.ctx = ctx2d(cs[i]);
        l.touch();
      });
      page.snapRects = rects;
      this.comp.setPage(page);
      this.buffer = makeCanvas(W, H);
      this.bctx = ctx2d(this.buffer);
      this.bctx.save();
      this.selection = null;
      this.emit('selection', { active: false });
      this.renderAll();
      this.emit('page', undefined);
      this.applyView();
    };
    apply(w, h, after, afterRects);
    this.history.pushStruct(
      label,
      () => apply(before.w, before.h, before.canvases, before.rects),
      () => apply(w, h, after, afterRects),
      (before.w * before.h + w * h) * 4 * page.layers.length,
    );
    this.changed();
  }

  cropToSelection() {
    const sel = this.selection;
    if (!sel) return;
    const b = sel.bounds;
    const x = Math.max(0, Math.floor(b.x)),
      y = Math.max(0, Math.floor(b.y));
    const w = Math.min(this.page.width, Math.ceil(b.x + b.w)) - x;
    const h = Math.min(this.page.height, Math.ceil(b.y + b.h)) - y;
    if (w < 1 || h < 1) return;
    this.resizePage(w, h, -x, -y, 'crop');
    this.fit();
  }

  // ------------------------------------------------------------------ overlay

  private drawOverlay(now: number) {
    const g = this.og;
    const dpr = this.dpr;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
    const vp = this.vp;
    const prefs = this.cfg.prefs();

    // pixel grid at high zoom
    if (prefs.pixelGrid && vp.scale >= 8) {
      g.save();
      g.scale(dpr, dpr);
      const { w, h } = this.stageSize;
      const p0 = vp.toPage(0, 0),
        p1 = vp.toPage(w, h);
      const x0 = Math.max(0, Math.floor(p0.x)),
        x1 = Math.min(this.page.width, Math.ceil(p1.x));
      const y0 = Math.max(0, Math.floor(p0.y)),
        y1 = Math.min(this.page.height, Math.ceil(p1.y));
      g.strokeStyle = 'rgba(13,12,10,0.18)';
      g.lineWidth = 1;
      g.beginPath();
      for (let x = x0; x <= x1; x++) {
        const s = Math.round(vp.toScreen(x, 0).x) + 0.5;
        g.moveTo(s, vp.toScreen(0, y0).y);
        g.lineTo(s, vp.toScreen(0, y1).y);
      }
      for (let y = y0; y <= y1; y++) {
        const s = Math.round(vp.toScreen(0, y).y) + 0.5;
        g.moveTo(vp.toScreen(x0, 0).x, s);
        g.lineTo(vp.toScreen(x1, 0).x, s);
      }
      g.stroke();
      g.restore();
    }

    // selection marching ants
    if (this.selection && !(this.live?.kind === 'float')) {
      g.save();
      g.scale(dpr, dpr);
      g.beginPath();
      this.selection.poly.forEach((p, i) => {
        const s = vp.toScreen(p.x, p.y);
        if (i) g.lineTo(Math.round(s.x) + 0.5, Math.round(s.y) + 0.5);
        else g.moveTo(Math.round(s.x) + 0.5, Math.round(s.y) + 0.5);
      });
      g.closePath();
      g.lineWidth = 1;
      g.strokeStyle = '#0D0C0A';
      g.setLineDash([]);
      g.stroke();
      g.strokeStyle = '#ECE6CC';
      g.setLineDash([5, 4]);
      g.lineDashOffset = -this.antsPhase;
      g.stroke();
      g.restore();
    }

    // snap guides
    if (this.guides.length) {
      const pulse = Math.max(0, 1 - (now - this.guidePulse) / 260);
      if (pulse <= 0 && this.guidePulse) this.guidePulse = 0;
      g.save();
      g.scale(dpr, dpr);
      g.strokeStyle = '#E3241B';
      g.fillStyle = '#E3241B';
      g.lineWidth = 1 + pulse * 2;
      g.font = '10px "Departure Mono", monospace';
      for (const gd of this.guides) {
        g.beginPath();
        if (gd.axis === 'x') {
          const a = vp.toScreen(gd.at, gd.from),
            b = vp.toScreen(gd.at, gd.to);
          const x = Math.round(a.x) + 0.5;
          g.moveTo(x, a.y);
          g.lineTo(x, b.y);
          g.stroke();
          if (gd.label && this.hover) g.fillText(gd.label, x + 4, this.hover.sy - 8);
        } else {
          const a = vp.toScreen(gd.from, gd.at),
            b = vp.toScreen(gd.to, gd.at);
          const y = Math.round(a.y) + 0.5;
          g.moveTo(a.x, y);
          g.lineTo(b.x, y);
          g.stroke();
          if (gd.label && this.hover) g.fillText(gd.label, this.hover.sx + 8, y - 4);
        }
      }
      g.restore();
    }

    this.drawPageHandles(g, dpr);
    this.live?.overlay(g, dpr);
    this.tools[this.cfg.tool()].overlay?.(g, dpr);

    // Alt-picker loupe
    if (this.hover && ((this.altHeld && this.isPaintish()) || this.cfg.tool() === 'picker' || this.gesture?.kind === 'pick') && this.gesture?.kind !== 'scrub') {
      this.drawLoupe(g, dpr, this.hover);
    } else if (this.hover && this.gesture?.kind === 'scrub') {
      const size = this.currentSizeOwner();
      const d = this.gesture.data;
      g.save();
      g.scale(dpr, dpr);
      ring(g, d.sx, d.sy, (size * vp.scale) / 2);
      g.font = '11px "Departure Mono", monospace';
      g.fillStyle = '#ECE6CC';
      g.fillText(String(size), d.sx + (size * vp.scale) / 2 + 8, d.sy + 4);
      g.restore();
    }
  }

  private drawLoupe(g: CanvasRenderingContext2D, dpr: number, h: PointerInfo) {
    const n = 11,
      cell = 9;
    const data = this.sampleBlock(h.x, h.y, n);
    const c = makeCanvas(n, n);
    ctx2d(c).putImageData(data, 0, 0);
    const size = n * cell;
    let x = h.sx + 22,
      y = h.sy - size - 22;
    const { w } = this.stageSize;
    if (x + size + 8 > w) x = h.sx - size - 22;
    if (y < 8) y = h.sy + 22;
    g.save();
    g.scale(dpr, dpr);
    g.fillStyle = '#0D0C0A';
    g.fillRect(x - 4, y - 4, size + 8, size + 26);
    g.imageSmoothingEnabled = false;
    // checker under transparent
    g.fillStyle = '#4A443A';
    g.fillRect(x, y, size, size);
    g.drawImage(c, x, y, size, size);
    const mid = (n >> 1) * cell;
    g.strokeStyle = '#E3241B';
    g.lineWidth = 1.5;
    g.strokeRect(x + mid + 0.5, y + mid + 0.5, cell - 1, cell - 1);
    const i = ((n >> 1) * n + (n >> 1)) * 4;
    const hex = data.data[i + 3] ? rgbToHex({ r: data.data[i], g: data.data[i + 1], b: data.data[i + 2] }) : '------';
    g.fillStyle = data.data[i + 3] ? hex : '#4A443A';
    g.fillRect(x, y + size + 4, 14, 14);
    g.fillStyle = '#7CC7B6';
    g.font = '11px "Departure Mono", monospace';
    g.fillText(hex, x + 20, y + size + 15);
    g.restore();
  }

  /** Brush outline at the cursor. */
  drawBrushCursor(g: CanvasRenderingContext2D, dpr: number, size: number, aliased: boolean, tip: 'round' | 'square' = 'round') {
    const h = this.hover;
    if (!h || this.altHeld || this.spaceHeld) return;
    g.save();
    g.scale(dpr, dpr);
    const vp = this.vp;
    const r = (size * vp.scale) / 2;
    if (aliased && size <= 2 && vp.scale >= 4) {
      const px = Math.floor(h.x) - (size > 1 ? 1 : 0),
        py = Math.floor(h.y) - (size > 1 ? 1 : 0);
      const s = vp.toScreen(px, py);
      g.strokeStyle = '#0D0C0A';
      g.strokeRect(Math.round(s.x) - 0.5, Math.round(s.y) - 0.5, size * vp.scale + 1, size * vp.scale + 1);
      g.strokeStyle = '#ECE6CC';
      g.strokeRect(Math.round(s.x) + 0.5, Math.round(s.y) + 0.5, size * vp.scale - 1, size * vp.scale - 1);
    } else if (tip === 'square' && r >= 3) {
      const d = Math.round(size) * vp.scale;
      const px = Math.floor(h.x) - (Math.round(size) >> 1);
      const py = Math.floor(h.y) - (Math.round(size) >> 1);
      const s = aliased ? vp.toScreen(px, py) : { x: h.sx - d / 2, y: h.sy - d / 2 };
      g.strokeStyle = 'rgba(13,12,10,0.9)';
      g.strokeRect(Math.round(s.x) - 0.5, Math.round(s.y) - 0.5, d + 1, d + 1);
      g.strokeStyle = 'rgba(236,230,204,0.95)';
      g.strokeRect(Math.round(s.x) + 0.5, Math.round(s.y) + 0.5, Math.max(1, d - 1), Math.max(1, d - 1));
    } else if (r < 3) {
      // crosshair for tiny brushes
      g.strokeStyle = '#0D0C0A';
      g.lineWidth = 3;
      cross(g, h.sx, h.sy);
      g.strokeStyle = '#ECE6CC';
      g.lineWidth = 1;
      cross(g, h.sx, h.sy);
    } else {
      ring(g, h.sx, h.sy, r);
    }
    g.restore();
  }
}

const HANDLE_CURSOR: Record<string, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
};

function ring(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.lineWidth = 1;
  g.strokeStyle = 'rgba(13,12,10,0.9)';
  g.beginPath();
  g.arc(x, y, r + 0.5, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = 'rgba(236,230,204,0.95)';
  g.beginPath();
  g.arc(x, y, Math.max(0.5, r - 0.5), 0, Math.PI * 2);
  g.stroke();
}

function cross(g: CanvasRenderingContext2D, x: number, y: number) {
  g.beginPath();
  g.moveTo(x - 7, y);
  g.lineTo(x - 2, y);
  g.moveTo(x + 2, y);
  g.lineTo(x + 7, y);
  g.moveTo(x, y - 7);
  g.lineTo(x, y - 2);
  g.moveTo(x, y + 2);
  g.lineTo(x, y + 7);
  g.stroke();
}

export { BRUSHES };
