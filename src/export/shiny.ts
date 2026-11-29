import type { Page } from '../engine/page';
import { outboxAdd, outboxAll, outboxRemove } from '../store/db';
import { pagePng } from './export';
import { thumbnail } from '../store/autosave';

/**
 * Something that receives finished images. The real Shiny integration only needs
 * to implement `send`; until then, ShinyStub parks everything in an IndexedDB
 * outbox so nothing drawn in the meantime is lost.
 */
export interface ExportTarget {
  name: string;
  send(item: { png: Blob; thumb: Blob | null; meta: ShinyMeta }): Promise<string>;
}

export interface ShinyMeta {
  pageId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  width: number;
  height: number;
  palette: string;
}

/** Writes to the outbox and reports success. Replace with a real target to deliver. */
export class ShinyStub implements ExportTarget {
  name = 'shiny (outbox)';
  async send(item: { png: Blob; thumb: Blob | null; meta: ShinyMeta }) {
    await outboxAdd({ pageId: item.meta.pageId, png: item.png, thumb: item.thumb, meta: { ...item.meta }, createdAt: Date.now() });
    return 'outbox';
  }
}

export let shinyTarget: ExportTarget = new ShinyStub();

/** Swap in the real Shiny target and deliver everything waiting in the outbox. */
export async function setShinyTarget(t: ExportTarget) {
  shinyTarget = t;
  await flushOutbox();
}

export async function flushOutbox() {
  if (shinyTarget instanceof ShinyStub) return 0;
  let n = 0;
  for (const item of await outboxAll()) {
    await shinyTarget.send({ png: item.png, thumb: item.thumb, meta: item.meta as unknown as ShinyMeta });
    await outboxRemove(item.id!);
    n++;
  }
  return n;
}

const lastSent = new Map<string, number>();

/** Send the page if it changed since it was last sent. */
export async function sendToShiny(page: Page, palette: string, force = false) {
  if (!force && lastSent.get(page.meta.id) === page.meta.updatedAt) return false;
  lastSent.set(page.meta.id, page.meta.updatedAt);
  const [png, thumb] = await Promise.all([pagePng(page), thumbnail(page)]);
  await shinyTarget.send({
    png,
    thumb,
    meta: {
      pageId: page.meta.id,
      title: page.meta.title,
      createdAt: page.meta.createdAt,
      updatedAt: page.meta.updatedAt,
      width: page.width,
      height: page.height,
      palette,
    },
  });
  return true;
}

export async function outboxCount() {
  return (await outboxAll()).length;
}
