import { describe, expect, it } from 'vitest';
import { recognize } from '../../src/snap/quickshape';

const jitter = (seed: number) => {
  let a = seed;
  return () => {
    a = (a * 16807) % 2147483647;
    return (a / 2147483647 - 0.5) * 2;
  };
};

describe('hold-to-snap recognition', () => {
  it('recognises a wobbly line', () => {
    const r = jitter(1);
    const pts = Array.from({ length: 60 }, (_, i) => ({ x: i * 5, y: i * 2 + r() * 2 }));
    const res = recognize(pts);
    expect(res?.shape.kind).toBe('line');
  });

  it('recognises a rough circle', () => {
    const r = jitter(2);
    const pts = Array.from({ length: 80 }, (_, i) => {
      const a = (i / 79) * Math.PI * 2.05;
      const rad = 100 + r() * 4;
      return { x: 200 + Math.cos(a) * rad, y: 200 + Math.sin(a) * rad };
    });
    const res = recognize(pts);
    expect(res?.shape.kind).toBe('ellipse');
    expect(res?.label).toBe('CIRCLE');
    expect(res!.shape.w).toBeGreaterThan(180);
    expect(res!.shape.w).toBeLessThan(220);
  });

  it('recognises a flat ellipse', () => {
    const pts = Array.from({ length: 80 }, (_, i) => {
      const a = (i / 79) * Math.PI * 2;
      return { x: Math.cos(a) * 150, y: Math.sin(a) * 60 };
    });
    expect(recognize(pts)?.label).toBe('ELLIPSE');
  });

  it('recognises a hand-drawn rectangle', () => {
    const r = jitter(3);
    const corners = [
      [0, 0],
      [200, 0],
      [200, 120],
      [0, 120],
      [0, 0],
    ];
    const pts: { x: number; y: number }[] = [];
    for (let k = 0; k < 4; k++) {
      const [x0, y0] = corners[k],
        [x1, y1] = corners[k + 1];
      for (let i = 0; i < 20; i++) pts.push({ x: x0 + ((x1 - x0) * i) / 20 + r() * 2, y: y0 + ((y1 - y0) * i) / 20 + r() * 2 });
    }
    pts.push({ x: 3, y: 4 });
    const res = recognize(pts);
    expect(res?.shape.kind).toBe('rect');
    expect(res!.shape.w).toBeGreaterThan(185);
    expect(res!.shape.h).toBeGreaterThan(105);
  });

  it('recognises a triangle', () => {
    const v = [
      [0, 100],
      [60, 0],
      [120, 100],
      [0, 100],
    ];
    const pts: { x: number; y: number }[] = [];
    for (let k = 0; k < 3; k++) for (let i = 0; i < 25; i++) pts.push({ x: v[k][0] + ((v[k + 1][0] - v[k][0]) * i) / 25, y: v[k][1] + ((v[k + 1][1] - v[k][1]) * i) / 25 });
    expect(recognize(pts)?.label).toBe('TRI');
  });

  it('recognises an arc', () => {
    const pts = Array.from({ length: 50 }, (_, i) => {
      const a = Math.PI + (i / 49) * Math.PI * 0.7;
      return { x: Math.cos(a) * 120, y: Math.sin(a) * 120 };
    });
    expect(recognize(pts)?.label).toBe('ARC');
  });

  it('leaves scribbles alone', () => {
    const r = jitter(9);
    const pts = Array.from({ length: 120 }, (_, i) => ({ x: i * 3 + r() * 40, y: Math.sin(i / 3) * 50 + r() * 40 }));
    expect(recognize(pts)).toBeNull();
  });
});
