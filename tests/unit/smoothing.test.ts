import { describe, expect, it } from 'vitest';
import { Stabilizer, StringSmoother, makeSmoother } from '../../src/engine/smoothing';

const pt = (x: number, y: number, t: number) => ({ x, y, t, p: 0.5 });

describe('stabiliser', () => {
  it('lags behind the input and catches up on release', () => {
    const s = new Stabilizer(80);
    s.start(pt(0, 0, 0));
    let last = { x: 0, y: 0 };
    for (let i = 1; i <= 10; i++) last = s.push(pt(i * 10, 0, i * 8))[0];
    expect(last.x).toBeLessThan(100);
    expect(last.x).toBeGreaterThan(0);
    const tail = s.finish();
    expect(tail[tail.length - 1].x).toBeCloseTo(100, 5);
  });

  it('is independent of event rate', () => {
    const run = (n: number) => {
      const s = new Stabilizer(60);
      s.start(pt(0, 0, 0));
      let out = { x: 0, y: 0 };
      for (let i = 1; i <= n; i++) out = s.push(pt((i / n) * 200, 0, (i / n) * 200))[0];
      return out.x;
    };
    expect(Math.abs(run(25) - run(200))).toBeLessThan(6);
  });
});

describe('pulled string', () => {
  it('does not move until the string is taut', () => {
    const s = new StringSmoother(20);
    s.start(pt(0, 0, 0));
    expect(s.push(pt(10, 0, 1))).toHaveLength(0);
    const out = s.push(pt(50, 0, 2));
    expect(out[0].x).toBeCloseTo(30, 5);
  });
});

describe('factory', () => {
  it('passes through when disabled', () => {
    const s = makeSmoother(false, 'stabilizer', 80, 1);
    s.start(pt(0, 0, 0));
    expect(s.push(pt(5, 5, 1))[0]).toMatchObject({ x: 5, y: 5 });
  });
  it('scales string length with zoom', () => {
    const s = makeSmoother(true, 'string', 100, 2) as StringSmoother;
    s.start(pt(0, 0, 0));
    // 80 screen px at 2x zoom = 40 page px
    expect(s.push(pt(39, 0, 1))).toHaveLength(0);
    expect(s.push(pt(45, 0, 2))).toHaveLength(1);
  });
});
