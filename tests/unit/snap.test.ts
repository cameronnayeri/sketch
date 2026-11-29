import { describe, expect, it } from 'vitest';
import { snapBox, snapPoint, snapTargets } from '../../src/snap/snap';
import { tilesFor } from '../../src/engine/history';

describe('snapping', () => {
  const t = snapTargets(1000, 600, [{ x: 100, y: 100, w: 200, h: 100 }]);
  it('snaps points to page centre and edges', () => {
    const r = snapPoint({ x: 497, y: 4 }, t, 6);
    expect(r.p).toEqual({ x: 500, y: 0 });
    expect(r.guides).toHaveLength(2);
  });
  it('leaves far points alone', () => {
    expect(snapPoint({ x: 470, y: 250 }, t, 6).guides).toHaveLength(0);
  });
  it('snaps a moving box by its edges to other shapes', () => {
    const r = snapBox({ x: 304, y: 400, w: 50, h: 50 }, t, 6);
    expect(r.dx).toBe(-4);
  });
});

describe('history tiles', () => {
  it('splits rects into 256px tiles clipped to the layer', () => {
    const tiles = tilesFor({ x: 250, y: 0, w: 20, h: 10 }, 300, 300);
    expect(tiles).toEqual([
      { x: 0, y: 0, w: 256, h: 256 },
      { x: 256, y: 0, w: 44, h: 256 },
    ]);
  });
});
