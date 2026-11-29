import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Rect } from '../engine/geom';

export interface LayerRecord {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
}

export interface PageRecord {
  id: string;
  title: string;
  width: number;
  height: number;
  background: string;
  createdAt: number;
  updatedAt: number;
  rev: number;
  /** Last revision confirmed by the sync backend. */
  syncedRev: number;
  layers: LayerRecord[];
  activeIndex: number;
  snapRects: Rect[];
  thumb: Blob | null;
  /** Revision at which each layer's blob was last written (sync uploads only newer ones). */
  layerRevs?: Record<string, number>;
  /** Set when moved to the bin. */
  deletedAt?: number;
}

export interface OutboxItem {
  id?: number;
  pageId: string;
  png: Blob;
  thumb: Blob | null;
  meta: Record<string, unknown>;
  createdAt: number;
}

interface Schema extends DBSchema {
  pages: { key: string; value: PageRecord; indexes: { updatedAt: number } };
  blobs: { key: string; value: { blob: Blob } };
  outbox: { key: number; value: OutboxItem };
  kv: { key: string; value: unknown };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;

export function db() {
  if (!dbp)
    dbp = openDB<Schema>('sketch', 1, {
      upgrade(d) {
        const pages = d.createObjectStore('pages', { keyPath: 'id' });
        pages.createIndex('updatedAt', 'updatedAt');
        d.createObjectStore('blobs');
        d.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true });
        d.createObjectStore('kv');
      },
    });
  return dbp;
}

export const blobKey = (pageId: string, layerId: string) => `${pageId}/${layerId}`;

export async function allPages(): Promise<PageRecord[]> {
  return (await db()).getAll('pages');
}

export async function listPages(includeDeleted = false): Promise<PageRecord[]> {
  const all = await (await db()).getAllFromIndex('pages', 'updatedAt');
  return all.filter((p) => includeDeleted || !p.deletedAt).reverse();
}

export async function listBin(): Promise<PageRecord[]> {
  const all = await (await db()).getAll('pages');
  return all.filter((p) => p.deletedAt).sort((a, b) => b.deletedAt! - a.deletedAt!);
}

export async function getPage(id: string) {
  return (await db()).get('pages', id);
}

export async function putPage(rec: PageRecord) {
  await (await db()).put('pages', rec);
}

export async function getBlob(pageId: string, layerId: string) {
  return (await (await db()).get('blobs', blobKey(pageId, layerId)))?.blob ?? null;
}

export async function putBlob(pageId: string, layerId: string, blob: Blob) {
  await (await db()).put('blobs', { blob }, blobKey(pageId, layerId));
}

export async function deleteBlobsExcept(pageId: string, keep: string[]) {
  const d = await db();
  const keys = await d.getAllKeys('blobs', IDBKeyRange.bound(pageId + '/', pageId + '/￿'));
  const keepSet = new Set(keep.map((l) => blobKey(pageId, l)));
  const tx = d.transaction('blobs', 'readwrite');
  await Promise.all(keys.filter((k) => !keepSet.has(k)).map((k) => tx.store.delete(k)));
  await tx.done;
}

export async function binPage(id: string) {
  const p = await getPage(id);
  if (!p) return;
  p.deletedAt = Date.now();
  p.rev++;
  await putPage(p);
}

export async function restorePage(id: string) {
  const p = await getPage(id);
  if (!p) return;
  delete p.deletedAt;
  p.rev++;
  p.updatedAt = Date.now();
  await putPage(p);
}

export async function destroyPage(id: string) {
  const d = await db();
  await deleteBlobsExcept(id, []);
  await d.delete('pages', id);
}

/** Empty bin entries older than 30 days. */
export async function purgeBin(maxAgeMs = 30 * 864e5) {
  const now = Date.now();
  for (const p of await listBin()) if (now - p.deletedAt! > maxAgeMs) await destroyPage(p.id);
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('kv', key)) as T | undefined;
}
export async function kvSet(key: string, v: unknown) {
  await (await db()).put('kv', v, key);
}

export async function outboxAdd(item: OutboxItem) {
  await (await db()).add('outbox', item);
}
export async function outboxAll() {
  return (await db()).getAll('outbox');
}
export async function outboxRemove(id: number) {
  await (await db()).delete('outbox', id);
}
