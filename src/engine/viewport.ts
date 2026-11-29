import type { Pt } from './geom';

/** Maps page pixels to screen (stage-local CSS px). Rotation is not supported in v1. */
export class Viewport {
  scale = 1;
  tx = 0;
  ty = 0;
  static MIN = 0.05;
  static MAX = 64;

  toPage(sx: number, sy: number): Pt {
    return { x: (sx - this.tx) / this.scale, y: (sy - this.ty) / this.scale };
  }
  toScreen(px: number, py: number): Pt {
    return { x: px * this.scale + this.tx, y: py * this.scale + this.ty };
  }

  zoomAt(sx: number, sy: number, factor: number) {
    const next = Math.min(Viewport.MAX, Math.max(Viewport.MIN, this.scale * factor));
    const k = next / this.scale;
    this.tx = sx - (sx - this.tx) * k;
    this.ty = sy - (sy - this.ty) * k;
    this.scale = next;
  }

  setScaleAt(sx: number, sy: number, scale: number) {
    this.zoomAt(sx, sy, scale / this.scale);
  }

  fit(pageW: number, pageH: number, viewW: number, viewH: number, margin = 32) {
    const s = Math.min((viewW - margin * 2) / pageW, (viewH - margin * 2) / pageH, 1);
    this.scale = Math.max(Viewport.MIN, s);
    this.tx = Math.round((viewW - pageW * this.scale) / 2);
    this.ty = Math.round((viewH - pageH * this.scale) / 2);
  }

  center(pageW: number, pageH: number, viewW: number, viewH: number) {
    this.tx = Math.round((viewW - pageW * this.scale) / 2);
    this.ty = Math.round((viewH - pageH * this.scale) / 2);
  }
}
