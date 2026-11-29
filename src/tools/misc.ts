import type { Engine, LiveObject, Tool } from '../engine/engine';
import type { PointerInfo } from '../engine/types';
import { Compositor } from '../engine/compositor';
import { ctx2d, makeCanvas } from '../engine/page';
import { Bounds, type Rect } from '../engine/geom';
import { hexToRgb } from '../color/color';
import type { FillResult } from './fill';
import type { Handle } from '../engine/transformbox';
import FillWorker from './fill.worker.ts?worker&inline';
import { floodFill } from './fill';

let worker: Worker | null = null;
let workerFailed = false;
let seq = 0;
const pending = new Map<number, (r: FillResult | null) => void>();
/** The fill worker is inlined as a blob so it also runs where only blob: workers are allowed. */
function fillWorker(): Worker | null {
  if (!worker && !workerFailed) {
    try {
      worker = new FillWorker();
      worker.onmessage = (e) => {
        const cb = pending.get(e.data.id);
        pending.delete(e.data.id);
        cb?.(e.data.res);
      };
      worker.onerror = () => {
        workerFailed = true;
        worker = null;
      };
    } catch {
      workerFailed = true;
    }
  }
  return worker;
}

/** Bucket fill: scanline flood in a worker, revealed outward from the click. */
export class FillTool implements Tool {
  private busy = false;
  constructor(private e: Engine) {}
  cursor() {
    return 'crosshair';
  }

  down(ev: PointerInfo) {
    const e = this.e;
    if (this.busy || !e.canPaint()) return;
    const page = e.page;
    if (ev.x < 0 || ev.y < 0 || ev.x >= page.width || ev.y >= page.height) return;
    if (e.selection && !e.inSelection(ev)) return;
    const opts = e.cfg.fill();
    const hex = ev.button === 2 ? e.cfg.secondary() : e.cfg.primary();
    const { r, g, b } = hexToRgb(hex);
    const layer = page.active;
    const W = page.width,
      H = page.height;
    const dest = layer.ctx.getImageData(0, 0, W, H).data;
    let target: Uint8ClampedArray | null = null;
    if (opts.sampleAll) target = ctx2d(Compositor.flatten(page, true), true).getImageData(0, 0, W, H).data;
    this.busy = true;
    const id = ++seq;
    const t0 = performance.now();
    pending.set(id, (res) => {
      this.busy = false;
      if (!res) return;
      this.reveal(res, ev, t0);
    });
    const msg = {
      id,
      same: !target,
      width: W,
      height: H,
      target: target ?? new Uint8ClampedArray(0),
      dest,
      x: ev.x,
      y: ev.y,
      color: [r, g, b, 255],
      tolerance: opts.tolerance,
      contiguous: opts.contiguous,
      grow: true,
    };
    const w = fillWorker();
    if (w) {
      const transfer = [dest.buffer as ArrayBuffer];
      if (target) transfer.push(target.buffer as ArrayBuffer);
      w.postMessage(msg, transfer);
    } else {
      // no worker available: fill on the main thread
      const res = floodFill({ ...msg, target: target ?? dest, color: [r, g, b, 255] });
      pending.get(id)?.(res);
      pending.delete(id);
    }
    e.cfg.noteColorUsed(hex);
  }

  private reveal(res: FillResult, ev: PointerInfo, _t0: number) {
    const e = this.e;
    const layer = e.page.active;
    const temp = makeCanvas(res.w, res.h);
    ctx2d(temp).putImageData(new ImageData(new Uint8ClampedArray(res.data), res.w, res.h), 0, 0);
    const rect: Rect = { x: res.x, y: res.y, w: res.w, h: res.h };
    const cx = ev.x,
      cy = ev.y;
    const maxR = Math.max(
      Math.hypot(rect.x - cx, rect.y - cy),
      Math.hypot(rect.x + rect.w - cx, rect.y - cy),
      Math.hypot(rect.x - cx, rect.y + rect.h - cy),
      Math.hypot(rect.x + rect.w - cx, rect.y + rect.h - cy),
    );
    const apply = (g: OffscreenCanvasRenderingContext2D, radius: number) => {
      g.save();
      e.selectionClip(g);
      if (radius < maxR) {
        g.beginPath();
        g.arc(cx, cy, radius, 0, Math.PI * 2);
        g.clip();
      }
      g.clearRect(rect.x, rect.y, rect.w, rect.h);
      g.drawImage(temp, rect.x, rect.y);
      g.restore();
    };
    const finish = () => {
      e.comp.endLive();
      const cap = e.history.capture(layer, rect, 'fill');
      apply(layer.ctx, Infinity);
      if (cap.commit()) e.changed();
      e.markDirty(rect);
      e.emit('fill', { area: res.area });
    };
    const motion = e.cfg.prefs().motion;
    if (!motion || res.area < 64) return finish();
    const dur = 150;
    const start = performance.now();
    let radius = 0;
    e.comp.beginLive((s, r) => {
      s.drawImage(layer.canvas, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
      apply(s, radius);
    });
    e.animating++;
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / dur);
      radius = maxR * (1 - Math.pow(1 - t, 3));
      e.markDirty(rect);
      if (t < 1) requestAnimationFrame(step);
      else {
        e.animating--;
        finish();
      }
    };
    requestAnimationFrame(step);
  }

  move() {}
  up() {}
}

/** Eyedropper. Left sets primary, right sets secondary; returns to the previous tool. */
export class PickerTool implements Tool {
  private which: 'primary' | 'secondary' = 'primary';
  constructor(private e: Engine) {}
  cursor() {
    return 'none';
  }
  down(ev: PointerInfo) {
    this.which = ev.button === 2 ? 'secondary' : 'primary';
    this.e.pickAt(ev, this.which);
  }
  move(ev: PointerInfo) {
    this.e.pickAt(ev, this.which);
  }
  up() {
    this.e.cfg.toolBack();
  }
}

export class HandTool implements Tool {
  constructor(private e: Engine) {}
  cursor() {
    return this.e.spaceHeld ? 'grab' : 'grab';
  }
  down() {}
  move() {}
  up() {}
}

/** Single-style text box, rasterised on commit. */
export class LiveText implements LiveObject {
  kind = 'text' as const;
  el: HTMLTextAreaElement;
  constructor(
    private e: Engine,
    public x: number,
    public y: number,
    public px: number,
    public color: string,
  ) {
    const el = document.createElement('textarea');
    el.className = 'text-entry';
    el.spellcheck = false;
    el.rows = 1;
    this.el = el;
    e.stage.parentElement!.append(el);
    el.addEventListener('input', () => this.fit());
    el.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Escape') {
        ev.preventDefault();
        e.cancelLive();
      } else if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) {
        ev.preventDefault();
        e.commitLive();
      }
    });
    this.place();
    requestAnimationFrame(() => el.focus());
  }

  private font() {
    return `500 ${this.px}px "TASA Orbiter Variable", sans-serif`;
  }

  private place() {
    const s = this.e.vp.toScreen(this.x, this.y);
    const sc = this.e.vp.scale;
    Object.assign(this.el.style, {
      left: s.x + 'px',
      top: s.y + 'px',
      font: `500 ${this.px * sc}px "TASA Orbiter Variable", sans-serif`,
      lineHeight: '1.2',
      color: this.color,
    });
    this.fit();
  }

  private fit() {
    const el = this.el;
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
    el.style.width = 'auto';
    el.style.width = Math.max(40, el.scrollWidth + 8) + 'px';
  }

  hit(): Handle | null {
    return null;
  }
  down() {}
  move() {}
  up() {}
  overlay() {
    this.place();
  }

  commit() {
    const text = this.el.value.replace(/\s+$/, '');
    this.el.remove();
    if (!text) return;
    const e = this.e;
    e.beginBuffer(false, 1);
    const g = e.bctx;
    g.save();
    g.font = this.font();
    g.fillStyle = this.color;
    g.textBaseline = 'top';
    const b = new Bounds();
    text.split('\n').forEach((line, i) => {
      const y = this.y + i * this.px * 1.2 + this.px * 0.1;
      g.fillText(line, this.x, y);
      const m = g.measureText(line);
      b.add(this.x - 2, y - this.px * 0.3);
      b.add(this.x + m.width + 4, y + this.px * 1.3);
    });
    g.restore();
    e.commitBuffer(b.rect(e.page.width, e.page.height, 4), false, 1, 'text');
  }

  cancel() {
    this.el.remove();
  }
}

export class TextTool implements Tool {
  constructor(private e: Engine) {}
  cursor() {
    return 'text';
  }
  down(ev: PointerInfo) {
    if (!this.e.canPaint()) return;
    const size = this.e.cfg.brushSettings(this.e.cfg.brush()).size;
    const px = Math.max(10, Math.round(size * 3));
    const color = ev.button === 2 ? this.e.cfg.secondary() : this.e.cfg.primary();
    this.e.setLive(new LiveText(this.e, ev.x, ev.y - px * 0.6, px, color));
  }
  move() {}
  up() {}
}
