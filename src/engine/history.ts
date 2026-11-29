import type { Rect } from './geom';
import type { Layer } from './page';

export const TILE = 256;

interface Tile {
  x: number;
  y: number;
  before: ImageData;
  after: ImageData | null;
}

export interface PixelEntry {
  kind: 'pixels';
  layer: Layer;
  tiles: Tile[];
  bytes: number;
  label: string;
}

export interface StructEntry {
  kind: 'struct';
  undo: () => void;
  redo: () => void;
  bytes: number;
  label: string;
}

export type Entry = PixelEntry | StructEntry;

/** Split a rect into the TILE-aligned tiles it touches, clipped to the layer. */
export function tilesFor(r: Rect, w: number, h: number): Rect[] {
  const out: Rect[] = [];
  const tx0 = Math.floor(r.x / TILE),
    ty0 = Math.floor(r.y / TILE);
  const tx1 = Math.floor((r.x + r.w - 1) / TILE),
    ty1 = Math.floor((r.y + r.h - 1) / TILE);
  for (let ty = ty0; ty <= ty1; ty++)
    for (let tx = tx0; tx <= tx1; tx++) {
      const x = tx * TILE,
        y = ty * TILE;
      if (x >= w || y >= h || x < 0 || y < 0) continue;
      out.push({ x, y, w: Math.min(TILE, w - x), h: Math.min(TILE, h - y) });
    }
  return out;
}

function sameData(a: ImageData, b: ImageData) {
  const x = new Uint32Array(a.data.buffer),
    y = new Uint32Array(b.data.buffer);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/** Tile-based undo, budgeted by memory rather than step count. */
export class History {
  undoStack: Entry[] = [];
  redoStack: Entry[] = [];
  budget = 300 * 1024 * 1024;
  bytes = 0;
  onChange: () => void = () => {};

  /** Snapshot the tiles under `rect` before modifying `layer`. Call `.commit()` after drawing. */
  capture(layer: Layer, rect: Rect, label = 'paint') {
    const { width: w, height: h } = layer.canvas;
    const tiles: Tile[] = tilesFor(rect, w, h).map((t) => ({
      x: t.x,
      y: t.y,
      before: layer.ctx.getImageData(t.x, t.y, t.w, t.h),
      after: null,
    }));
    return {
      commit: () => {
        const kept: Tile[] = [];
        let bytes = 0;
        for (const t of tiles) {
          t.after = layer.ctx.getImageData(t.x, t.y, t.before.width, t.before.height);
          if (sameData(t.before, t.after)) continue;
          kept.push(t);
          bytes += t.before.data.byteLength * 2;
        }
        if (!kept.length) return false;
        layer.touch();
        this.push({ kind: 'pixels', layer, tiles: kept, bytes, label });
        return true;
      },
    };
  }

  pushStruct(label: string, undo: () => void, redo: () => void, bytes = 64) {
    this.push({ kind: 'struct', label, undo, redo, bytes });
  }

  private push(e: Entry) {
    this.undoStack.push(e);
    this.bytes += e.bytes;
    for (const r of this.redoStack) this.bytes -= r.bytes;
    this.redoStack = [];
    while (this.bytes > this.budget && this.undoStack.length > 1) {
      const old = this.undoStack.shift()!;
      this.bytes -= old.bytes;
    }
    this.onChange();
  }

  undo(): Entry | null {
    const e = this.undoStack.pop();
    if (!e) return null;
    if (e.kind === 'pixels') {
      for (const t of e.tiles) e.layer.ctx.putImageData(t.before, t.x, t.y);
      e.layer.touch();
    } else e.undo();
    this.redoStack.push(e);
    this.onChange();
    return e;
  }

  redo(): Entry | null {
    const e = this.redoStack.pop();
    if (!e) return null;
    if (e.kind === 'pixels') {
      for (const t of e.tiles) e.layer.ctx.putImageData(t.after!, t.x, t.y);
      e.layer.touch();
    } else e.redo();
    this.undoStack.push(e);
    this.onChange();
    return e;
  }

  clear() {
    this.undoStack = [];
    this.redoStack = [];
    this.bytes = 0;
    this.onChange();
  }
}

/** Union rect of tiles touched by an entry (for repaint after undo). */
export function entryRect(e: Entry): Rect | null {
  if (e.kind !== 'pixels') return null;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const t of e.tiles) {
    x0 = Math.min(x0, t.x);
    y0 = Math.min(y0, t.y);
    x1 = Math.max(x1, t.x + t.before.width);
    y1 = Math.max(y1, t.y + t.before.height);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
