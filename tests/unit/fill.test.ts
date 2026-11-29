import { describe, expect, it } from 'vitest';
import { floodFill } from '../../src/tools/fill';

function img(w: number, h: number, draw: (x: number, y: number) => [number, number, number, number] | null) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = draw(x, y);
      if (c) d.set(c, (y * w + x) * 4);
    }
  return d;
}

describe('flood fill', () => {
  // 20x20 transparent with a black ring of radius 6 at (10,10), plus a half-alpha edge just inside
  const W = 20,
    H = 20;
  const src = img(W, H, (x, y) => {
    const r = Math.hypot(x - 10, y - 10);
    if (r >= 6 && r < 7) return [0, 0, 0, 255];
    if (r >= 5.4 && r < 6) return [0, 0, 0, 128];
    return null;
  });

  it('fills only the enclosed area', () => {
    const res = floodFill({ width: W, height: H, target: src, dest: src, x: 10, y: 10, color: [255, 0, 0, 255], tolerance: 32, contiguous: true, grow: false })!;
    expect(res).not.toBeNull();
    expect(res.area).toBeGreaterThan(60);
    expect(res.area).toBeLessThan(120);
    // outside the ring untouched (not in rect at all)
    expect(res.x).toBeGreaterThan(2);
  });

  it('grows under antialiased edges so no halo remains', () => {
    const res = floodFill({ width: W, height: H, target: src, dest: src, x: 10, y: 10, color: [255, 0, 0, 255], tolerance: 32, contiguous: true, grow: true })!;
    // find a half-alpha edge pixel and check it became opaque (existing black over red)
    let found = false;
    for (let y = 0; y < res.h; y++)
      for (let x = 0; x < res.w; x++) {
        const gx = x + res.x,
          gy = y + res.y;
        const r = Math.hypot(gx - 10, gy - 10);
        if (r >= 5.4 && r < 5.9) {
          const i = (y * res.w + x) * 4;
          expect(res.data[i + 3]).toBe(255);
          expect(res.data[i]).toBeGreaterThan(80); // some red shows through
          expect(res.data[i]).toBeLessThan(200);
          found = true;
        }
      }
    expect(found).toBe(true);
  });

  it('global mode fills disconnected matches', () => {
    const two = img(10, 1, (x) => (x === 5 ? [0, 0, 0, 255] : null));
    const res = floodFill({ width: 10, height: 1, target: two, dest: two, x: 0, y: 0, color: [0, 0, 255, 255], tolerance: 0, contiguous: false, grow: false })!;
    expect(res.area).toBe(9);
  });

  it('is a no-op when the colour already matches', () => {
    const red = img(4, 4, () => [255, 0, 0, 255]);
    expect(floodFill({ width: 4, height: 4, target: red, dest: red, x: 1, y: 1, color: [255, 0, 0, 255], tolerance: 0, contiguous: true, grow: true })).toBeNull();
  });
});
