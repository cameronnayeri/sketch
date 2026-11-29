import type { LayerRecord } from '../store/db';
import type { Rect } from '../engine/geom';

/** What the backend stores per page. Layer pixels travel separately as PNG blobs. */
export interface RemotePage {
  id: string;
  rev: number;
  updatedAt: number;
  deletedAt: number | null;
  title: string;
  width: number;
  height: number;
  background: string;
  createdAt: number;
  layers: LayerRecord[];
  activeIndex: number;
  snapRects: Rect[];
}

export interface SyncAdapter {
  /** Pages changed on the server since `since` (ms epoch). */
  pull(since: number): Promise<RemotePage[]>;
  /** Upsert page metadata (after its blobs are uploaded). */
  push(page: RemotePage): Promise<void>;
  putBlob(pageId: string, name: string, blob: Blob): Promise<void>;
  getBlob(pageId: string, name: string): Promise<Blob | null>;
}

export type SyncDecision = 'none' | 'push' | 'pull' | 'conflict';

/**
 * Newer revision wins; if both sides changed since the last common revision,
 * keep both. `syncedRev` is the revision both sides last agreed on.
 */
export function decide(local: { rev: number; syncedRev: number } | undefined, remote: { rev: number } | undefined): SyncDecision {
  if (!local && !remote) return 'none';
  if (!remote) return 'push';
  if (!local) return 'pull';
  const localChanged = local.rev > local.syncedRev;
  const remoteChanged = remote.rev > local.syncedRev;
  if (localChanged && remoteChanged) return 'conflict';
  if (localChanged) return 'push';
  if (remoteChanged) return 'pull';
  return 'none';
}
