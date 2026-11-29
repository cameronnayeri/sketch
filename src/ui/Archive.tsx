import { createResource, createSignal, For, onCleanup, Show } from 'solid-js';
import { archiveTick, S, setU, flash, U } from '../state';
import { binPage, destroyPage, getPage, listBin, listPages, putPage, restorePage, type PageRecord } from '../store/db';
import { duplicatePage, engine, openPage, autosave } from './actions';
import { Key, Silk } from './controls';
import { download, exportLibrary, pagePng, safeName } from '../export/export';
import { loadPage } from '../store/autosave';
import { makeZip } from '../export/zip';
import { sfx } from '../fx/audio';
import { kickSync } from '../sync/setup';

const urls = new Map<string, { url: string; blob: Blob }>();
function thumbUrl(r: PageRecord) {
  if (!r.thumb) return '';
  const c = urls.get(r.id);
  if (c && c.blob === r.thumb) return c.url;
  if (c) URL.revokeObjectURL(c.url);
  const url = URL.createObjectURL(r.thumb);
  urls.set(r.id, { url, blob: r.thumb });
  return url;
}

function stamp(t: number) {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}·${p(d.getMonth() + 1)}·${String(d.getFullYear()).slice(2)} ${p(d.getHours())}${p(d.getMinutes())}`;
}

/** Every page, newest first. Open, duplicate, rename, bin, export. */
export function Archive() {
  const [tab, setTab] = createSignal<'pages' | 'bin'>('pages');
  const [sel, setSel] = createSignal<Set<string>>(new Set());
  const [renaming, setRenaming] = createSignal<string | null>(null);
  const [busy, setBusy] = createSignal('');
  // destroy needs a second press (no browser dialogs)
  const [arming, setArming] = createSignal<string | null>(null);
  const [pages, { refetch }] = createResource(
    () => [archiveTick(), tab()] as const,
    async ([, t]) => {
      await autosave.flush();
      return t === 'pages' ? listPages() : listBin();
    },
  );
  onCleanup(() => {
    for (const v of urls.values()) URL.revokeObjectURL(v.url);
    urls.clear();
  });

  const toggle = (id: string, e: MouseEvent) => {
    const s = new Set(sel());
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      s.has(id) ? s.delete(id) : s.add(id);
      setSel(s);
      return true;
    }
    return false;
  };

  const exportSelected = async () => {
    const ids = [...sel()];
    if (!ids.length) return;
    setBusy('EXPORTING');
    if (ids.length === 1) {
      const rec = await getPage(ids[0]);
      if (rec) download(await pagePng(await loadPage(rec)), `${safeName(rec.title)}.png`);
    } else {
      const files = [];
      for (const id of ids) {
        const rec = await getPage(id);
        if (!rec) continue;
        const png = await pagePng(await loadPage(rec));
        files.push({ name: `${safeName(rec.title)}_${rec.id}.png`, data: new Uint8Array(await png.arrayBuffer()), date: new Date(rec.updatedAt) });
      }
      download(makeZip(files), `sketch-${files.length}-pages.zip`);
    }
    setBusy('');
  };

  const binSelected = async () => {
    for (const id of sel()) {
      if (id === engine.page.meta.id) continue;
      await binPage(id);
    }
    kickSync();
    sfx.powerDown();
    setSel(new Set<string>());
    refetch();
  };

  return (
    <div class="door archive">
      <div class="door-head">
        <Silk>ARCHIVE</Silk>
        <div class="tabs">
          <Key small legend="PAGES" lit={tab() === 'pages'} onPress={() => (setTab('pages'), setSel(new Set<string>()))} cluster="panel" />
          <Key small icon="bin" legend="BIN" lit={tab() === 'bin'} onPress={() => (setTab('bin'), setSel(new Set<string>()))} cluster="panel" />
        </div>
        <span class="door-count readout">
          <span class="readout-val">{String(pages()?.length ?? 0).padStart(4, '0')}</span>
        </span>
        <span class="spacer" />
        <Show when={sel().size}>
          <span class="readout-label">{sel().size} SELECTED</span>
          <Show when={tab() === 'pages'}>
            <Key small icon="export" onPress={exportSelected} title="Export selected" cluster="panel" />
            <Key small icon="bin" cap="brick" onPress={binSelected} title="Move to bin" cluster="panel" />
          </Show>
        </Show>
        <Key
          small
          icon="zip"
          legend="BACKUP"
          onPress={async () => {
            setBusy('PACKING');
            await exportLibrary((d, t) => setBusy(`PACKING ${d}/${t}`));
            setBusy('');
          }}
          title="Whole library as .zip"
          cluster="panel"
        />
        <Key small icon="x" onPress={() => setU('view', 'draw')} title="Close (Esc)" cluster="panel" />
      </div>
      <Show when={busy()}>
        <div class="busy readout">
          <span class="readout-val flick">{busy()}</span>
        </div>
      </Show>
      <div class="archive-grid">
        <Show when={pages() && !pages()!.length}>
          <div class="empty-slot readout">
            <span class="readout-val">{tab() === 'pages' ? 'NO PAGES · DRAW SOMETHING' : 'BIN EMPTY'}</span>
          </div>
        </Show>
        <For each={pages()}>
          {(r) => (
            <div
              class="card"
              classList={{ sel: sel().has(r.id), current: r.id === engine.page.meta.id }}
              onClick={(e) => {
                if (toggle(r.id, e)) return;
                if (tab() === 'pages') openPage(r.id);
              }}
            >
              <div class="card-img" style={{ 'aspect-ratio': `${r.width} / ${r.height}` }}>
                <Show when={thumbUrl(r)}>
                  <img src={thumbUrl(r)} alt="" draggable={false} />
                </Show>
                <Show when={S.prefs.surprises.stamps}>
                  <span class="date-stamp">{stamp(r.updatedAt)}</span>
                </Show>
              </div>
              <div class="card-foot">
                <Show
                  when={renaming() === r.id}
                  fallback={
                    <span
                      class="card-title"
                      onDblClick={(e) => {
                        e.stopPropagation();
                        setRenaming(r.id);
                      }}
                    >
                      {r.title}
                    </span>
                  }
                >
                  <input
                    class="card-title-input"
                    value={r.title}
                    onClick={(e) => e.stopPropagation()}
                    ref={(el) => requestAnimationFrame(() => el.select())}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
                    }}
                    onBlur={async (e) => {
                      const v = e.currentTarget.value.trim();
                      setRenaming(null);
                      if (!v || v === r.title) return;
                      const rec = await getPage(r.id);
                      if (!rec) return;
                      rec.title = v.slice(0, 48);
                      rec.rev++;
                      await putPage(rec);
                      kickSync();
                      if (r.id === engine.page.meta.id) {
                        engine.page.meta.title = rec.title;
                        setU('title', rec.title);
                      }
                      refetch();
                    }}
                  />
                </Show>
                <span class="card-dims">
                  {r.width}×{r.height}
                </span>
                <span class="card-acts" onClick={(e) => e.stopPropagation()}>
                  <Show
                    when={tab() === 'pages'}
                    fallback={
                      <>
                        <Key
                          small
                          icon="restore"
                          onPress={async () => {
                            await restorePage(r.id);
                            kickSync();
                            refetch();
                          }}
                          title="Restore"
                          cluster="panel"
                        />
                        <Key
                          small
                          icon="x"
                          legend={arming() === r.id ? 'SURE?' : undefined}
                          cap={arming() === r.id ? 'red' : 'brick'}
                          onPress={async () => {
                            if (arming() !== r.id) {
                              setArming(r.id);
                              setTimeout(() => setArming((a) => (a === r.id ? null : a)), 2500);
                              return;
                            }
                            setArming(null);
                            await destroyPage(r.id);
                            refetch();
                          }}
                          title="Destroy now (press twice)"
                          cluster="panel"
                        />
                      </>
                    }
                  >
                    <Key small icon="duplicate" onPress={() => duplicatePage(r.id)} title="Duplicate" cluster="panel" />
                    <Key
                      small
                      icon="export"
                      onPress={async () => {
                        const rec = await getPage(r.id);
                        if (rec) download(await pagePng(await loadPage(rec)), `${safeName(rec.title)}.png`);
                      }}
                      title="Export PNG"
                      cluster="panel"
                    />
                    <Key
                      small
                      icon="bin"
                      disabled={r.id === engine.page.meta.id}
                      onPress={async () => {
                        await binPage(r.id);
                        kickSync();
                        sfx.powerDown();
                        flash('BINNED');
                        refetch();
                      }}
                      title="Move to bin"
                      cluster="panel"
                    />
                  </Show>
                </span>
              </div>
            </div>
          )}
        </For>
      </div>
      <Show when={tab() === 'bin'}>
        <div class="door-foot readout-label">BIN EMPTIES ITSELF AFTER 30 DAYS</div>
      </Show>
      <Show when={U.outbox > 0}>
        <div class="door-foot readout-label">SHINY OUTBOX · {U.outbox} WAITING</div>
      </Show>
    </div>
  );
}
