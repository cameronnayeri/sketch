export interface FillParams {
  width: number;
  height: number;
  /** Pixels to match against (active layer, or all layers composited). RGBA. */
  target: Uint8ClampedArray;
  /** Active layer pixels that will receive the fill. RGBA. */
  dest: Uint8ClampedArray;
  x: number;
  y: number;
  color: [number, number, number, number];
  tolerance: number;
  contiguous: boolean;
  /** Grow one pixel under antialiased edges so no halo remains. */
  grow: boolean;
}

export interface FillResult {
  x: number;
  y: number;
  w: number;
  h: number;
  data: Uint8ClampedArray;
  area: number;
}

export function floodFill(p: FillParams): FillResult | null {
  const { width: W, height: H, target: T, dest: D, tolerance: tol } = p;
  const sx = Math.floor(p.x),
    sy = Math.floor(p.y);
  if (sx < 0 || sy < 0 || sx >= W || sy >= H) return null;
  const si = (sy * W + sx) * 4;
  const r0 = T[si],
    g0 = T[si + 1],
    b0 = T[si + 2],
    a0 = T[si + 3];
  const [fr, fg, fb, fa] = p.color;
  if (T === D && r0 === fr && g0 === fg && b0 === fb && a0 === fa) return null;

  const match = (i: number) => {
    const j = i * 4;
    // Fully transparent pixels compare by alpha only; their RGB is meaningless.
    if (a0 === 0 && T[j + 3] <= tol) return true;
    return (
      Math.abs(T[j] - r0) <= tol &&
      Math.abs(T[j + 1] - g0) <= tol &&
      Math.abs(T[j + 2] - b0) <= tol &&
      Math.abs(T[j + 3] - a0) <= tol
    );
  };

  const mask = new Uint8Array(W * H);
  let x0 = sx,
    x1 = sx,
    y0 = sy,
    y1 = sy,
    area = 0;

  if (p.contiguous) {
    const stack: number[] = [sx, sy];
    while (stack.length) {
      const y = stack.pop()!;
      let x = stack.pop()!;
      let i = y * W + x;
      while (x >= 0 && !mask[i] && match(i)) {
        x--;
        i--;
      }
      x++;
      i++;
      let up = false,
        down = false;
      while (x < W && !mask[i] && match(i)) {
        mask[i] = 1;
        area++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (y > 0) {
          const u = i - W;
          if (!mask[u] && match(u)) {
            if (!up) {
              stack.push(x, y - 1);
              up = true;
            }
          } else up = false;
        }
        if (y < H - 1) {
          const d = i + W;
          if (!mask[d] && match(d)) {
            if (!down) {
              stack.push(x, y + 1);
              down = true;
            }
          } else down = false;
        }
        x++;
        i++;
      }
    }
  } else {
    x0 = W;
    y0 = H;
    x1 = y1 = -1;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (match(i)) {
          mask[i] = 1;
          area++;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
  }
  if (!area) return null;

  if (p.grow) {
    x0 = Math.max(0, x0 - 1);
    y0 = Math.max(0, y0 - 1);
    x1 = Math.min(W - 1, x1 + 1);
    y1 = Math.min(H - 1, y1 + 1);
  }
  const w = x1 - x0 + 1,
    h = y1 - y0 + 1;
  const out = new Uint8ClampedArray(w * h * 4);
  const fA = fa / 255;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      const di = i * 4;
      const oi = ((y - y0) * w + (x - x0)) * 4;
      if (mask[i]) {
        out[oi] = fr;
        out[oi + 1] = fg;
        out[oi + 2] = fb;
        out[oi + 3] = fa;
        continue;
      }
      const ring =
        p.grow &&
        ((x > 0 && mask[i - 1]) ||
          (x < W - 1 && mask[i + 1]) ||
          (y > 0 && mask[i - W]) ||
          (y < H - 1 && mask[i + W]) ||
          (x > 0 && y > 0 && mask[i - W - 1]) ||
          (x < W - 1 && y > 0 && mask[i - W + 1]) ||
          (x > 0 && y < H - 1 && mask[i + W - 1]) ||
          (x < W - 1 && y < H - 1 && mask[i + W + 1]));
      if (ring && D[di + 3] < 255) {
        // existing pixel composited over the fill colour
        const dA = D[di + 3] / 255;
        const oA = dA + fA * (1 - dA);
        if (oA > 0) {
          out[oi] = (D[di] * dA + fr * fA * (1 - dA)) / oA;
          out[oi + 1] = (D[di + 1] * dA + fg * fA * (1 - dA)) / oA;
          out[oi + 2] = (D[di + 2] * dA + fb * fA * (1 - dA)) / oA;
        }
        out[oi + 3] = oA * 255;
        area++;
      } else {
        out[oi] = D[di];
        out[oi + 1] = D[di + 1];
        out[oi + 2] = D[di + 2];
        out[oi + 3] = D[di + 3];
      }
    }
  }
  return { x: x0, y: y0, w, h, data: out, area };
}
