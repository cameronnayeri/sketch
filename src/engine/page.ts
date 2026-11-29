export type Ctx = OffscreenCanvasRenderingContext2D;

export function makeCanvas(w: number, h: number): OffscreenCanvas {
  return new OffscreenCanvas(Math.max(1, w), Math.max(1, h));
}

export function ctx2d(c: OffscreenCanvas, readback = false): Ctx {
  const ctx = c.getContext('2d', { willReadFrequently: readback }) as Ctx;
  return ctx;
}

let layerSeq = 0;
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export class Layer {
  id: string;
  name: string;
  canvas: OffscreenCanvas;
  ctx: Ctx;
  visible = true;
  opacity = 1;
  /** Bumped on every pixel change so autosave knows what to re-encode. */
  version = 0;

  constructor(w: number, h: number, name?: string, id?: string) {
    this.id = id ?? newId();
    this.name = name ?? `LAYER ${++layerSeq}`;
    this.canvas = makeCanvas(w, h);
    this.ctx = ctx2d(this.canvas);
  }

  touch() {
    this.version++;
  }
}

export const MAX_SIDE = 8192;
export const MAX_LAYERS = 16;

export interface PageMeta {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  rev: number;
}

export class Page {
  meta: PageMeta;
  width: number;
  height: number;
  background: string;
  layers: Layer[] = [];
  activeIndex = 0;
  /** Geometry of committed shapes on this page, kept for snapping only. */
  snapRects: { x: number; y: number; w: number; h: number }[] = [];

  constructor(w: number, h: number, background = '#FFFFFF', meta?: Partial<PageMeta>) {
    this.width = Math.min(MAX_SIDE, Math.max(1, Math.round(w)));
    this.height = Math.min(MAX_SIDE, Math.max(1, Math.round(h)));
    this.background = background;
    const now = Date.now();
    this.meta = { id: newId(), title: defaultTitle(now), createdAt: now, updatedAt: now, rev: 0, ...meta };
  }

  get active(): Layer {
    return this.layers[this.activeIndex];
  }

  addLayer(index = this.activeIndex + 1, layer?: Layer): Layer {
    const l = layer ?? new Layer(this.width, this.height);
    this.layers.splice(index, 0, l);
    this.activeIndex = index;
    return l;
  }
}

function defaultTitle(t: number) {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear() % 100}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}
