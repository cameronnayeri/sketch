import { expect, test, type Page } from '@playwright/test';

const ink = (p: Page) =>
  p.evaluate(() => {
    const e = (window as any).__sketch.engine;
    const l = e.page.active;
    const d = l.ctx.getImageData(0, 0, l.canvas.width, l.canvas.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  });

async function centre(p: Page) {
  const b = (await p.locator('.stage').boundingBox())!;
  return { cx: b.x + b.width / 2, cy: b.y + b.height / 2 };
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !!(window as any).__sketch);
});

test('draws, undoes and redoes a stroke', async ({ page }) => {
  const { cx, cy } = await centre(page);
  await page.mouse.move(cx - 200, cy);
  await page.mouse.down();
  for (let i = 0; i <= 30; i++) await page.mouse.move(cx - 200 + i * 10, cy + Math.sin(i / 4) * 40);
  await page.mouse.up();
  const n = await ink(page);
  expect(n).toBeGreaterThan(1000);
  await page.keyboard.press('Control+z');
  expect(await ink(page)).toBe(0);
  await page.keyboard.press('Control+Shift+z');
  expect(await ink(page)).toBe(n);
});

test('hold-to-snap turns a rough circle into an ellipse', async ({ page }) => {
  const { cx, cy } = await centre(page);
  const R = 100;
  await page.mouse.move(cx + R, cy);
  await page.mouse.down();
  for (let i = 1; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2.03;
    await page.mouse.move(cx + Math.cos(a) * R * (1 + 0.03 * Math.sin(i * 1.7)), cy + Math.sin(a) * R);
  }
  await page.waitForTimeout(1200);
  await page.mouse.up();
  expect(await page.evaluate(() => (window as any).__sketch.engine.live?.kind)).toBe('shape');
  await page.keyboard.press('Enter');
  expect(await ink(page)).toBeGreaterThan(1000);
});

test('fill stays inside a closed shape', async ({ page }) => {
  const { cx, cy } = await centre(page);
  await page.keyboard.press('u');
  await page.mouse.move(cx - 100, cy - 80);
  await page.mouse.down();
  await page.mouse.move(cx + 100, cy + 80, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press('Enter');
  const outline = await ink(page);
  await page.keyboard.press('g');
  await page.mouse.click(cx, cy);
  await page.waitForTimeout(500);
  const filled = await ink(page);
  const total = await page.evaluate(() => (window as any).__sketch.engine.page.width * (window as any).__sketch.engine.page.height);
  expect(filled).toBeGreaterThan(outline * 3);
  expect(filled).toBeLessThan(total / 2);
});

test('autosaves into the archive', async ({ page }) => {
  const { cx, cy } = await centre(page);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 120, cy + 60, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as any).__sketch.U.save), { timeout: 6000 }).toBe('saved');
  await page.keyboard.press('a');
  await expect(page.locator('.card')).toHaveCount(1);
});

test('stroke handling stays inside a frame budget', async ({ page }) => {
  await page.keyboard.press('Control+1');
  await page.keyboard.press('7');
  const t = await page.evaluate(() => {
    const e = (window as any).__sketch.engine;
    const tool = e.tools.brush;
    const mk = (x: number, y: number, t: number) => ({ x, y, sx: x, sy: y, t, p: 0.5, button: 0, type: 'mouse', shift: false, alt: false, mod: false });
    tool.down(mk(100, 500, 0));
    const per: number[] = [];
    for (let i = 1; i < 300; i++) {
      const a = performance.now();
      tool.move(mk(100 + i * 5, 500 + Math.sin(i / 10) * 200, i * 4));
      e.comp.render({ x: 0, y: 0, w: 1, h: 1 });
      per.push(performance.now() - a);
    }
    tool.up(mk(1600, 500, 1300));
    per.sort((x, y) => x - y);
    return per[Math.floor(per.length * 0.95)];
  });
  // generous: headless software rendering is far slower than a real GPU
  expect(t).toBeLessThan(16);
});
