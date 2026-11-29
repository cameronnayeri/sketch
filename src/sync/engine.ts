import { allPages, getBlob, getPage, kvGet, kvSet, putBlob, putPage, type PageRecord } from '../store/db';
import { newId } from '../engine/page';
import { decide, type RemotePage, type SyncAdapter } from './types';

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'queued' | 'error' | 'offline';

export function toRemote(r: PageRecord): RemotePage {
  return {
    id: r.id,
    rev: r.rev,
    updatedAt: r.updatedAt,
    deletedAt: r.deletedAt ?? null,
    title: r.title,
    width: r.width,
    height: r.height,
    background: r.background,
    createdAt: r.createdAt,
    layers: r.layers,
    activeIndex: r.activeIndex,
    snapRects: r.snapRects ?? [],
  };
}

/** Storage seam so the engine can be tested without IndexedDB. */
export interface LocalStore {
  all(): Promise<PageRecord[]>;
  get(id: string): Promise<PageRecord | undefined>;
  put(r: PageRecord): Promise<void>;
  getBlob(pageId: string, name: string): Promise<Blob | null>;
  putBlob(pageId: string, name: string, b: Blob): Promise<void>;
  getCursor(): Promise<number>;
  setCursor(n: number): Promise<void>;
}

export const idbStore: LocalStore = {
  all: allPages,
  get: getPage,
  put: putPage,
  getBlob,
  putBlob,
  getCursor: async () => (await kvGet<number>('sync.cursor')) ?? 0,
  setCursor: (n) => kvSet('sync.cursor', n),
};

/**
 * Local-first sync. The open page is always saved locally first; this runs in
 * the background, never blocks drawing, and retries with backoff.
 */
export class SyncEngine {
  status: SyncStatus = 'idle';
  lastError = '';
  lastSync = 0;
  onStatus: (s: SyncStatus) => void = () => {};
  /** Called when a page was replaced by a newer remote version. */
  onPulled: (id: string) => void = () => {};
  /** Runs before each pass (the app flushes autosave here). */
  beforeRun: () => Promise<void> = async () => {};
  private running: Promise<void> | null = null;
  private again = false;
  private backoff = 0;
  private timer = 0;

  constructor(
    public adapter: SyncAdapter,
    private store: LocalStore = idbStore,
  ) {}

  private set(s: SyncStatus) {
    this.status = s;
    this.onStatus(s);
  }

  /** Request a sync soon. Coalesces bursts. */
  kick(delay = 3000) {
    if (this.status === 'idle' || this.status === 'error') this.set('queued');
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.run(), delay);
  }

  async run(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.set('offline');
      return;
    }
    this.set('syncing');
    this.running = this.beforeRun()
      .then(() => this.once())
      .then(() => {
        this.backoff = 0;
        this.lastSync = Date.now();
        this.lastError = '';
        this.set('idle');
      })
      .catch((err) => {
        console.warn('sync failed', err);
        this.lastError = String(err?.message ?? err);
        this.set('error');
        this.backoff = Math.min(300e3, (this.backoff || 4000) * 2);
        clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.run(), this.backoff);
      })
      .finally(() => {
        this.running = null;
        if (this.again) {
          this.again = false;
          this.kick(500);
        }
      });
    return this.running;
  }

  /** One full pass: pull remote changes, then push local ones. Exposed for tests. */
  async once() {
    const cursor = await this.store.getCursor();
    // small overlap so clock skew between devices can't drop an update
    const remotes = await this.adapter.pull(Math.max(0, cursor - 60e3));
    const handled = new Set<string>();
    let maxSeen = cursor;
    for (const rp of remotes) {
      maxSeen = Math.max(maxSeen, rp.updatedAt);
      const local = await this.store.get(rp.id);
      const d = decide(local, rp);
      if (d === 'pull') {
        await this.pullPage(rp);
        handled.add(rp.id);
      } else if (d === 'conflict') {
        await this.forkLocal(local!);
        await this.pullPage(rp);
        handled.add(rp.id);
      } else if (d === 'none' && local && local.rev < rp.rev) {
        await this.pullPage(rp);
        handled.add(rp.id);
      }
    }
    for (const local of await this.store.all()) {
      if (handled.has(local.id)) continue;
      if (local.rev > local.syncedRev) await this.pushPage(local);
    }
    await this.store.setCursor(maxSeen);
  }

  private async pushPage(r: PageRecord) {
    for (const l of r.layers) {
      const lr = r.layerRevs?.[l.id] ?? r.rev;
      if (lr <= r.syncedRev) continue;
      const b = await this.store.getBlob(r.id, l.id);
      if (b) await this.adapter.putBlob(r.id, l.id + '.png', b);
    }
    if (r.thumb) await this.adapter.putBlob(r.id, 'thumb.webp', r.thumb);
    await this.adapter.push(toRemote(r));
    // re-read: autosave may have written meanwhile
    const now = await this.store.get(r.id);
    if (now) {
      now.syncedRev = Math.max(now.syncedRev, r.rev);
      await this.store.put(now);
    }
  }

  private async pullPage(rp: RemotePage) {
    const prev = await this.store.get(rp.id);
    if (!rp.deletedAt) {
      for (const l of rp.layers) {
        const b = await this.adapter.getBlob(rp.id, l.id + '.png');
        if (b) await this.store.putBlob(rp.id, l.id, b);
      }
    }
    const thumb = rp.deletedAt ? (prev?.thumb ?? null) : ((await this.adapter.getBlob(rp.id, 'thumb.webp')) ?? prev?.thumb ?? null);
    const rec: PageRecord = {
      id: rp.id,
      title: rp.title,
      width: rp.width,
      height: rp.height,
      background: rp.background,
      createdAt: rp.createdAt,
      updatedAt: rp.updatedAt,
      rev: rp.rev,
      syncedRev: rp.rev,
      layers: rp.layers,
      activeIndex: rp.activeIndex,
      snapRects: rp.snapRects,
      thumb,
      layerRevs: Object.fromEntries(rp.layers.map((l) => [l.id, rp.rev])),
    };
    if (rp.deletedAt) rec.deletedAt = rp.deletedAt;
    await this.store.put(rec);
    this.onPulled(rp.id);
  }

  /** Both sides changed: keep the local version as a separate conflicted copy. */
  private async forkLocal(local: PageRecord) {
    const id = newId();
    for (const l of local.layers) {
      const b = await this.store.getBlob(local.id, l.id);
      if (b) await this.store.putBlob(id, l.id, b);
    }
    await this.store.put({ ...local, id, title: (local.title + ' (CONFLICT)').slice(0, 48), rev: 1, syncedRev: 0, layerRevs: undefined });
  }
}
