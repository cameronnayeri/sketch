import { describe, expect, it, vi } from 'vitest';
import { decide, type RemotePage, type SyncAdapter } from '../../src/sync/types';
import { SyncEngine, type LocalStore } from '../../src/sync/engine';
import type { PageRecord } from '../../src/store/db';

vi.stubGlobal('window', globalThis);

describe('decide', () => {
  it('follows newer-revision-wins with conflict copies', () => {
    expect(decide({ rev: 3, syncedRev: 3 }, { rev: 3 })).toBe('none');
    expect(decide({ rev: 4, syncedRev: 3 }, { rev: 3 })).toBe('push');
    expect(decide({ rev: 3, syncedRev: 3 }, { rev: 5 })).toBe('pull');
    expect(decide({ rev: 4, syncedRev: 3 }, { rev: 5 })).toBe('conflict');
    expect(decide(undefined, { rev: 1 })).toBe('pull');
    expect(decide({ rev: 1, syncedRev: 0 }, undefined)).toBe('push');
  });
});

class Server implements SyncAdapter {
  pages = new Map<string, RemotePage>();
  blobs = new Map<string, Blob>();
  clock = 1000;
  async pull(since: number) {
    return [...this.pages.values()].filter((p) => p.updatedAt > since);
  }
  async push(p: RemotePage) {
    this.pages.set(p.id, { ...p, updatedAt: ++this.clock + p.updatedAt * 0 });
  }
  async putBlob(id: string, name: string, b: Blob) {
    this.blobs.set(id + '/' + name, b);
  }
  async getBlob(id: string, name: string) {
    return this.blobs.get(id + '/' + name) ?? null;
  }
}

function device(): LocalStore & { pages: Map<string, PageRecord>; blobs: Map<string, Blob> } {
  const pages = new Map<string, PageRecord>();
  const blobs = new Map<string, Blob>();
  let cursor = 0;
  return {
    pages,
    blobs,
    all: async () => [...pages.values()].map((p) => structuredClone(p)),
    get: async (id) => (pages.has(id) ? structuredClone(pages.get(id)!) : undefined),
    put: async (r) => void pages.set(r.id, structuredClone(r)),
    getBlob: async (id, n) => blobs.get(id + '/' + n) ?? null,
    putBlob: async (id, n, b) => void blobs.set(id + '/' + n, b),
    getCursor: async () => cursor,
    setCursor: async (n) => void (cursor = n),
  };
}

const rec = (id: string, rev: number, title = 'A'): PageRecord => ({
  id,
  title,
  width: 10,
  height: 10,
  background: '#FFFFFF',
  createdAt: 1,
  updatedAt: rev,
  rev,
  syncedRev: 0,
  layers: [{ id: 'L1', name: 'LAYER 1', visible: true, opacity: 1 }],
  activeIndex: 0,
  snapRects: [],
  thumb: null,
  layerRevs: { L1: rev },
});

describe('sync engine', () => {
  it('moves a page from one device to another, then an edit back', async () => {
    const server = new Server();
    const a = device(),
      b = device();
    await a.put(rec('p1', 2, 'first'));
    await a.putBlob('p1', 'L1', new Blob(['pixels-v2']));
    await new SyncEngine(server, a).once();
    expect(server.pages.get('p1')?.rev).toBe(2);
    expect((await a.get('p1'))!.syncedRev).toBe(2);

    await new SyncEngine(server, b).once();
    const onB = await b.get('p1');
    expect(onB?.title).toBe('first');
    expect(onB?.syncedRev).toBe(2);
    expect(await (await b.getBlob('p1', 'L1'))!.text()).toBe('pixels-v2');

    // edit on B
    await b.put({ ...onB!, rev: 3, title: 'edited', layerRevs: { L1: 3 } });
    await b.putBlob('p1', 'L1', new Blob(['pixels-v3']));
    await new SyncEngine(server, b).once();
    await new SyncEngine(server, a).once();
    expect((await a.get('p1'))!.title).toBe('edited');
    expect(await (await a.getBlob('p1', 'L1'))!.text()).toBe('pixels-v3');
  });

  it('keeps both versions when both sides changed', async () => {
    const server = new Server();
    const a = device(),
      b = device();
    await a.put(rec('p1', 1));
    await a.putBlob('p1', 'L1', new Blob(['base']));
    await new SyncEngine(server, a).once();
    await new SyncEngine(server, b).once();
    // both edit offline
    const pa = (await a.get('p1'))!;
    await a.put({ ...pa, rev: 2, title: 'from A', layerRevs: { L1: 2 } });
    await a.putBlob('p1', 'L1', new Blob(['A']));
    const pb = (await b.get('p1'))!;
    await b.put({ ...pb, rev: 2, title: 'from B', layerRevs: { L1: 2 } });
    await b.putBlob('p1', 'L1', new Blob(['B']));
    await new SyncEngine(server, a).once(); // A wins the race
    await new SyncEngine(server, b).once(); // B sees a conflict
    const titles = [...b.pages.values()].map((p) => p.title).sort();
    expect(titles).toEqual(['from A', 'from B (CONFLICT)']);
    // the conflicted copy is pushed on the next pass and reaches A
    await new SyncEngine(server, b).once();
    await new SyncEngine(server, a).once();
    expect([...a.pages.values()].map((p) => p.title).sort()).toEqual(['from A', 'from B (CONFLICT)']);
  });

  it('propagates bin tombstones', async () => {
    const server = new Server();
    const a = device(),
      b = device();
    await a.put(rec('p1', 1));
    await new SyncEngine(server, a).once();
    await new SyncEngine(server, b).once();
    const pa = (await a.get('p1'))!;
    await a.put({ ...pa, rev: 2, deletedAt: 99 });
    await new SyncEngine(server, a).once();
    await new SyncEngine(server, b).once();
    expect((await b.get('p1'))!.deletedAt).toBe(99);
  });
});
