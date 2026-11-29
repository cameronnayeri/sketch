import type { Engine } from '../engine/engine';
import { Compositor } from '../engine/compositor';
import { Layer, Page } from '../engine/page';
import { deleteBlobsExcept, getBlob, getPage, putBlob, putPage, type PageRecord } from './db';

export type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

export async function thumbnail(page: Page, width = 360): Promise<Blob> {
  const scale = Math.min(1, width / page.width);
  const c = Compositor.flatten(page, true, scale);
  return c.convertToBlob({ type: 'image/webp', quality: 0.82 });
}

/**
 * Saves the open page to IndexedDB about 1.5 s after the last committed change,
 * re-encoding only layers whose pixels changed. Never runs mid-stroke.
 */
export class Autosave {
  private timer = 0;
  private saved = new Map<string, number>();
  private savingPromise: Promise<void> | null = null;
  private dirty = false;
  state: SaveState = 'idle';
  onState: (s: SaveState) => void = () => {};
  onSaved: (rec: PageRecord) => void = () => {};

  constructor(private e: Engine) {
    e.on('change', () => this.schedule());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.flush();
    });
    window.addEventListener('pagehide', () => this.flush());
  }

  /** Forget saved versions (call after loading a different page). */
  reset(page: Page, alreadySaved: boolean) {
    this.saved.clear();
    if (alreadySaved) for (const l of page.layers) this.saved.set(l.id, l.version);
    this.dirty = false;
    this.set('idle');
  }

  private set(s: SaveState) {
    this.state = s;
    this.onState(s);
  }

  schedule() {
    this.dirty = true;
    this.set('pending');
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.save(), 1500);
  }

  async flush() {
    clearTimeout(this.timer);
    if (this.dirty) await this.save();
    else if (this.savingPromise) await this.savingPromise;
  }

  async save(): Promise<void> {
    if (this.savingPromise) {
      await this.savingPromise;
      if (!this.dirty) return;
    }
    if (this.e.live) {
      // wait for live shapes/floats to settle
      this.timer = window.setTimeout(() => this.save(), 800);
      return;
    }
    this.dirty = false;
    this.savingPromise = this.doSave().finally(() => (this.savingPromise = null));
    return this.savingPromise;
  }

  private async doSave() {
    const page = this.e.page;
    this.set('saving');
    try {
      const writes: Promise<void>[] = [];
      const written: string[] = [];
      for (const l of page.layers) {
        if (this.saved.get(l.id) === l.version) continue;
        const v = l.version;
        writes.push(
          l.canvas.convertToBlob({ type: 'image/png' }).then(async (blob) => {
            await putBlob(page.meta.id, l.id, blob);
            this.saved.set(l.id, v);
            written.push(l.id);
          }),
        );
      }
      await Promise.all(writes);
      await deleteBlobsExcept(
        page.meta.id,
        page.layers.map((l) => l.id),
      );
      const prev = await getPage(page.meta.id);
      page.meta.rev = Math.max(page.meta.rev, prev?.rev ?? 0) + 1;
      const layerRevs: Record<string, number> = {};
      for (const l of page.layers) layerRevs[l.id] = written.includes(l.id) ? page.meta.rev : (prev?.layerRevs?.[l.id] ?? page.meta.rev);
      const rec: PageRecord = {
        id: page.meta.id,
        title: page.meta.title,
        width: page.width,
        height: page.height,
        background: page.background,
        createdAt: page.meta.createdAt,
        updatedAt: page.meta.updatedAt,
        rev: page.meta.rev,
        syncedRev: prev?.syncedRev ?? 0,
        layers: page.layers.map((l) => ({ id: l.id, name: l.name, visible: l.visible, opacity: l.opacity })),
        activeIndex: page.activeIndex,
        snapRects: page.snapRects.slice(-200),
        thumb: await thumbnail(page),
        layerRevs,
      };
      await putPage(rec);
      this.set(this.dirty ? 'pending' : 'saved');
      this.onSaved(rec);
    } catch (err) {
      console.error('autosave failed', err);
      this.dirty = true;
      this.set('error');
    }
  }
}

/** Rebuild a Page from its stored record and layer blobs. */
export async function loadPage(rec: PageRecord): Promise<Page> {
  const page = new Page(rec.width, rec.height, rec.background, {
    id: rec.id,
    title: rec.title,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    rev: rec.rev,
  });
  for (const lr of rec.layers) {
    const l = new Layer(rec.width, rec.height, lr.name, lr.id);
    l.visible = lr.visible;
    l.opacity = lr.opacity;
    const blob = await getBlob(rec.id, lr.id);
    if (blob) {
      const bmp = await createImageBitmap(blob);
      l.ctx.drawImage(bmp, 0, 0);
      bmp.close();
    }
    page.layers.push(l);
  }
  if (!page.layers.length) page.addLayer(0);
  page.activeIndex = Math.min(rec.activeIndex, page.layers.length - 1);
  page.snapRects = rec.snapRects ?? [];
  return page;
}
