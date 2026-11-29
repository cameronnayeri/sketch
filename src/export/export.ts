import { Compositor } from '../engine/compositor';
import type { Page } from '../engine/page';
import { getBlob, listPages } from '../store/db';
import { loadPage } from '../store/autosave';
import { makeZip } from './zip';

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const safeName = (s: string) => s.replace(/[^\w\-. ]+/g, '_').trim() || 'page';

export async function pagePng(page: Page, withBackground = true): Promise<Blob> {
  return Compositor.flatten(page, withBackground).convertToBlob({ type: 'image/png' });
}

export async function exportPng(page: Page, withBackground = true) {
  download(await pagePng(page, withBackground), `${safeName(page.meta.title)}.png`);
}

export async function copyPng(page: Page): Promise<boolean> {
  try {
    const blob = await pagePng(page);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}

export async function copyCanvas(c: OffscreenCanvas): Promise<boolean> {
  try {
    const blob = await c.convertToBlob({ type: 'image/png' });
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}

/** Whole library as a zip: a flattened PNG per page plus raw layers and a manifest. */
export async function exportLibrary(onProgress?: (done: number, total: number) => void) {
  const recs = await listPages();
  const files: { name: string; data: Uint8Array; date?: Date }[] = [];
  const manifest: unknown[] = [];
  let i = 0;
  for (const rec of recs) {
    const base = `${safeName(rec.title)}_${rec.id}`;
    const page = await loadPage(rec);
    const png = await pagePng(page);
    files.push({ name: `pages/${base}.png`, data: new Uint8Array(await png.arrayBuffer()), date: new Date(rec.updatedAt) });
    for (const l of rec.layers) {
      const b = await getBlob(rec.id, l.id);
      if (b) files.push({ name: `layers/${base}/${l.id}.png`, data: new Uint8Array(await b.arrayBuffer()), date: new Date(rec.updatedAt) });
    }
    manifest.push({ ...rec, thumb: undefined });
    onProgress?.(++i, recs.length);
  }
  files.push({ name: 'manifest.json', data: new TextEncoder().encode(JSON.stringify({ app: 'sketch', version: 1, pages: manifest }, null, 2)) });
  const d = new Date();
  download(makeZip(files), `sketch-library-${d.toISOString().slice(0, 10)}.zip`);
}
