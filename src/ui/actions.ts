import { batch } from 'solid-js';
import { produce } from 'solid-js/store';
import { Engine } from '../engine/engine';
import { Compositor } from '../engine/compositor';
import { ctx2d, makeCanvas, type Page } from '../engine/page';
import type { EngineConfig, ToolId } from '../engine/types';
import { BRUSH_ORDER } from '../brushes/brushes';
import { S, setS, U, setU, setTool, setSize, noteColor, sizeOwner, flash, palette, setArchiveTick } from '../state';
import { Autosave, loadPage } from '../store/autosave';
import { getPage, kvGet, kvSet, listPages, purgeBin } from '../store/db';
import { sfx } from '../fx/audio';
import { copyCanvas } from '../export/export';
import { sendToShiny, outboxCount } from '../export/shiny';
import { rgbToHsv } from '../color/color';
import type { ShapeKind } from '../snap/shape';
import { kickSync, startSync } from '../sync/setup';

export let engine: Engine;
export let autosave: Autosave;

const cfg: EngineConfig = {
  tool: () => S.tool,
  brush: () => S.brush,
  brushSettings: (id) => S.brushes[id],
  eraser: () => ({ settings: S.eraser, hard: S.eraser.hard }),
  primary: () => S.primary,
  secondary: () => S.secondary,
  smoothMode: () => S.smoothMode,
  fill: () => S.fill,
  shape: () => S.shape,
  prefs: () => S.prefs,
  setColor: (which, hex) => setS(which, hex),
  setTool: (t) => setTool(t),
  toolBack: () => setTool(S.prevTool === 'picker' ? 'brush' : S.prevTool),
  setSize: (n) => setSize(n),
  noteColorUsed: (hex) => noteColor(hex),
};

let strokesSaveTimer = 0;
const sessionStart = Date.now();
let milestoneLong = false;

export async function initEngine(stage: HTMLElement) {
  engine = new Engine(stage, cfg);
  autosave = new Autosave(engine);
  const e = engine;

  e.on('view', ({ scale }) => setU('zoom', scale));
  e.on('cursor', (c) => setU('cursor', c));
  e.on('history', (h) => setU({ canUndo: h.canUndo, canRedo: h.canRedo }));
  e.on('layers', syncLayers);
  e.on('page', syncPage);
  e.on('live', ({ kind }) => setU('live', kind));
  e.on('selection', ({ active }) => setU('selection', active));
  e.on('flash', ({ msg }) => {
    flash(msg, 'warn');
    sfx.error();
  });
  e.on('speed', ({ v }) => S.prefs.fxIntensity >= 3 && sfx.brush(v));
  e.on('stroke', () => {
    sfx.brushStop();
    setU('strokes', U.strokes + 1);
    clearTimeout(strokesSaveTimer);
    strokesSaveTimer = window.setTimeout(() => kvSet('strokes', U.strokes), 2000);
    if (!milestoneLong && Date.now() - sessionStart > 2 * 3600e3 && S.prefs.surprises.milestones) {
      milestoneLong = true;
      flash('2H ON THE MACHINE', 'info', 4000);
    }
  });
  e.on('fill', ({ area }) => sfx.fill(area));
  e.on('snap', ({ label }) => {
    sfx.snap();
    flash(label);
  });
  e.on('guide', () => sfx.detent(32));
  e.on('undo', () => sfx.scrub(false));
  e.on('redo', () => sfx.scrub(true));
  e.on('scrub', ({ size }) => sfx.detent(size));
  e.on('clear', () => sfx.powerDown());
  let lastDetent = 0;
  e.on('resizing', (r) => {
    if (!r) return;
    // a soft tick every 100 px of change
    const k = Math.floor((r.w + r.h) / 100);
    if (k !== lastDetent) {
      lastDetent = k;
      sfx.detent(16);
    }
  });

  autosave.onState = (s) => {
    setU('save', s);
    if (s === 'saved') sfx.relay();
  };
  autosave.onSaved = async (rec) => {
    setS('lastPageId', rec.id);
    kickSync();
    setArchiveTick((n) => n + 1);
    if (rec.rev === 1 && S.prefs.surprises.milestones) {
      const n = (await listPages()).length;
      if (n > 0 && n % 100 === 0) flash(`PAGE ${n}`, 'info', 5000);
    }
  };

  setU('strokes', (await kvGet<number>('strokes')) ?? 0);
  purgeBin().catch(() => {});
  outboxCount().then((n) => setU('outbox', n)).catch(() => {});

  // the default is a fresh sheet; the previous page is one key away
  e.applyView();
  (window as any).__sketch = { engine: e, S, U };
  syncLayers();
  syncPage();
  bindPasteDrop();
  startSync(syncHooks).catch((err) => console.warn('sync setup failed', err));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden' || !S.prefs.autoShiny || !engine.history.undoStack.length) return;
    sendToShiny(engine.page, palette().name).catch(() => {});
  });
}

export const syncHooks = {
  flush: () => autosave.flush(),
  openPageId: () => engine.page.meta.id,
  isDirty: () => autosave.state === 'pending' || autosave.state === 'saving' || !!engine.live,
  reloadOpenPage: async () => {
    const rec = await getPage(engine.page.meta.id);
    if (!rec || rec.deletedAt) return;
    const page = await loadPage(rec);
    engine.setPage(page);
    autosave.reset(page, true);
    flash('UPDATED FROM SYNC');
  },
};

function syncLayers() {
  const p = engine.page;
  setU({
    layers: p.layers.map((l) => ({ id: l.id, name: l.name, visible: l.visible, opacity: l.opacity })),
    activeLayer: p.activeIndex,
  });
}

function syncPage() {
  const p = engine.page;
  setU({ title: p.meta.title, pageW: p.width, pageH: p.height, background: p.background });
  syncLayers();
}

// ------------------------------------------------------------------ pages

async function leavePage() {
  engine.commitLive();
  await autosave.flush();
  if (S.prefs.autoShiny && engine.history.undoStack.length) {
    sendToShiny(engine.page, palette().name)
      .then(() => outboxCount().then((n) => setU('outbox', n)))
      .catch(() => {});
  }
}

export async function newPage(w = S.prefs.newW, h = S.prefs.newH, bg = S.prefs.newBg) {
  await leavePage();
  engine.setPage(Engine.blankPage(w, h, bg));
  autosave.reset(engine.page, false);
  setU('view', 'draw');
}

export async function openPage(id: string) {
  await leavePage();
  const rec = await getPage(id);
  if (!rec) return;
  const page = await loadPage(rec);
  engine.setPage(page);
  autosave.reset(page, true);
  setU('view', 'draw');
  sfx.clunk();
}

export async function openLastPage() {
  const recs = await listPages();
  const id = S.lastPageId && recs.find((r) => r.id === S.lastPageId) ? S.lastPageId : recs.find((r) => r.id !== engine.page.meta.id)?.id;
  if (id && id !== engine.page.meta.id) openPage(id);
}

export async function duplicatePage(id: string) {
  const rec = await getPage(id);
  if (!rec) return;
  const page = await loadPage(rec);
  const copy = Engine.blankPage(page.width, page.height, page.background);
  copy.layers = page.layers;
  copy.meta.title = rec.title + ' COPY';
  copy.snapRects = page.snapRects;
  await leavePage();
  engine.setPage(copy);
  autosave.reset(copy, false);
  engine.changed();
  setU('view', 'draw');
}

export function renamePage(title: string) {
  engine.page.meta.title = title.slice(0, 48);
  setU('title', engine.page.meta.title);
  engine.changed();
}

// ------------------------------------------------------------------ clipboard

let clip: { canvas: OffscreenCanvas; x: number; y: number; t: number } | null = null;

export async function copy(cut = false) {
  const c = engine.copySelection();
  if (!c) return;
  clip = { ...c, t: Date.now() };
  const ok = await copyCanvas(c.canvas);
  flash(cut ? 'CUT' : ok ? 'COPIED' : 'COPIED (LOCAL)');
  if (cut) {
    if (engine.live?.kind === 'float') engine.cancelLive();
    engine.deleteSelection();
  }
}

function bindPasteDrop() {
  window.addEventListener('paste', async (ev) => {
    const tgt = ev.target as HTMLElement;
    if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA')) return;
    const item = [...(ev.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
    ev.preventDefault();
    if (item) {
      const file = item.getAsFile();
      if (!file) return;
      const bmp = await createImageBitmap(file);
      // our own copy comes back from the system clipboard: keep its position
      const at = clip && Date.now() - clip.t < 10 * 60e3 && clip.canvas.width === bmp.width && clip.canvas.height === bmp.height ? { x: clip.x + bmp.width / 2, y: clip.y + bmp.height / 2 } : undefined;
      engine.pasteImage(bmp, at);
      setTool('move');
    } else if (clip) {
      engine.pasteImage(clip.canvas, { x: clip.x + clip.canvas.width / 2, y: clip.y + clip.canvas.height / 2 });
      setTool('move');
    }
  });
  const stage = engine.stage.parentElement!;
  stage.addEventListener('dragover', (e) => e.preventDefault());
  stage.addEventListener('drop', async (e) => {
    e.preventDefault();
    const f = [...(e.dataTransfer?.files ?? [])].find((x) => x.type.startsWith('image/'));
    if (!f) return;
    const bmp = await createImageBitmap(f);
    const r = engine.stage.getBoundingClientRect();
    const p = engine.vp.toPage(e.clientX - r.left, e.clientY - r.top);
    engine.pasteImage(bmp, p);
    setTool('move');
  });
}

// ------------------------------------------------------------------ actions

const SHAPE_CYCLE: ShapeKind[] = ['rect', 'ellipse', 'line', 'arrow', 'poly'];

export function chooseTool(t: ToolId) {
  if (t === 'shape' && S.tool === 'shape') {
    const i = SHAPE_CYCLE.indexOf(S.shape.kind);
    setS('shape', 'kind', SHAPE_CYCLE[(i + 1) % SHAPE_CYCLE.length]);
    engine.refreshLive();
    return;
  }
  if (t !== 'marquee' && t !== 'lasso' && t !== 'move') engine.commitLive();
  setTool(t);
  engine.updateCursor();
  engine.requestOverlay();
}

export function chooseBrush(i: number) {
  const id = BRUSH_ORDER[i];
  if (!id) return;
  setS('brush', id);
  if (S.tool !== 'brush' && S.tool !== 'shape' && S.tool !== 'text') setTool('brush');
  engine.refreshLive();
  engine.requestOverlay();
}

export function stepSize(dir: number) {
  const cur = sizeOwner().size;
  const presets = [...new Set([...S.sizePresets, 3, 6, 12, 24, 48, 96, 128, 192, 256, 384, 500])].sort((a, b) => a - b);
  const next = dir > 0 ? presets.find((p) => p > cur) ?? 500 : [...presets].reverse().find((p) => p < cur) ?? 1;
  setSize(next);
  sfx.detent(next);
  engine.refreshLive();
  engine.requestOverlay();
}

export function setPalette(i: number) {
  const n = S.palettes.length;
  setS('paletteIndex', ((i % n) + n) % n);
  sfx.clunk();
  flash(palette().name);
}

export function clearPage() {
  const el = engine.display;
  if (!S.prefs.motion) return engine.clearPage();
  el.classList.add('crt-off');
  sfx.powerDown();
  setTimeout(() => {
    engine.clearPage();
    el.classList.remove('crt-off');
    el.classList.add('crt-on');
    setTimeout(() => el.classList.remove('crt-on'), 260);
  }, 420);
}

export async function saveNow() {
  await autosave.save();
  await sendToShiny(engine.page, palette().name, true);
  setU('outbox', await outboxCount());
  flash('SENT TO SHINY OUTBOX');
}

/** The unlabeled key: does something different each day. */
export function mystery() {
  const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60e3) / 864e5);
  const which = day % 3;
  if (which === 0) {
    setU('mirror', !U.mirror);
    engine.mirror = U.mirror;
    flash(U.mirror ? 'MIRROR' : 'MIRROR OFF');
  } else if (which === 1) {
    setU('inverted', !U.inverted);
    flash(U.inverted ? 'NEGATIVE' : 'POSITIVE');
  } else {
    // play the page's colours as a chord
    const c = Compositor.flatten(engine.page, true, Math.min(1, 64 / engine.page.width));
    const d = ctx2d(c, true).getImageData(0, 0, c.width, c.height).data;
    const buckets = new Map<number, { n: number; h: number; s: number; v: number }>();
    for (let i = 0; i < d.length; i += 4) {
      const hsv = rgbToHsv({ r: d[i], g: d[i + 1], b: d[i + 2] });
      const key = hsv.s < 0.12 ? 100 + Math.round(hsv.v * 3) : Math.floor(hsv.h / 30);
      const b = buckets.get(key) ?? { n: 0, h: 0, s: 0, v: 0 };
      b.n++;
      b.h += hsv.h;
      b.s += hsv.s;
      b.v += hsv.v;
      buckets.set(key, b);
    }
    const top = [...buckets.values()]
      .sort((a, b) => b.n - a.n)
      .slice(0, 4)
      .map((b) => ({ h: b.h / b.n, s: b.s / b.n, v: b.v / b.n }));
    sfx.wake();
    sfx.chord(top);
    flash('CHORD');
  }
}

export function flipLive(axis: 'x' | 'y') {
  if (!engine.live && engine.selection) engine.liftSelection();
  engine.live?.flip?.(axis);
}

export function nudge(dx: number, dy: number) {
  if (!engine.live && engine.selection) engine.liftSelection();
  engine.live?.nudge?.(dx, dy);
}

export const actions: Record<string, () => void> = {
  'tool.brush': () => chooseTool('brush'),
  'tool.eraser': () => chooseTool('eraser'),
  'tool.fill': () => chooseTool('fill'),
  'tool.picker': () => chooseTool('picker'),
  'tool.shape': () => chooseTool('shape'),
  'tool.marquee': () => chooseTool('marquee'),
  'tool.lasso': () => chooseTool('lasso'),
  'tool.move': () => chooseTool('move'),
  'tool.text': () => chooseTool('text'),
  'tool.hand': () => chooseTool('hand'),
  'size.down': () => stepSize(-1),
  'size.up': () => stepSize(1),
  'smooth.toggle': () => {
    const k = S.tool === 'eraser' ? null : S.brush;
    if (k) setS('brushes', k, 'smoothing', (v) => !v);
    else setS('eraser', 'smoothing', (v) => !v);
    flash(sizeOwner().smoothing ? 'SMOOTH ON' : 'SMOOTH OFF');
  },
  'smooth.mode': () => {
    setS('smoothMode', (m) => (m === 'stabilizer' ? 'string' : 'stabilizer'));
    flash(S.smoothMode === 'string' ? 'STRING' : 'STABILISER');
  },
  'color.swap': () => {
    batch(() => {
      const p = S.primary;
      setS('primary', S.secondary);
      setS('secondary', p);
    });
    engine.refreshLive();
  },
  'color.reset': () => {
    setS(produce((s) => ((s.primary = '#000000'), (s.secondary = '#FFFFFF'))));
    engine.refreshLive();
  },
  'palette.prev': () => setPalette(S.paletteIndex - 1),
  'palette.next': () => setPalette(S.paletteIndex + 1),
  'chrome.toggle': () => {
    setU('chrome', !U.chrome);
    requestAnimationFrame(() => engine.resizeStage());
  },
  'page.new': () => newPage(),
  'view.archive': () => setU('view', U.view === 'archive' ? 'draw' : 'archive'),
  undo: () => engine.undo(),
  redo: () => engine.redo(),
  save: () => saveNow(),
  mute: () => {
    setS('prefs', 'muted', (m) => !m);
    sfx.muted = S.prefs.muted;
    flash(S.prefs.muted ? 'MUTED' : 'SOUND ON');
  },
  'zoom.in': () => engine.zoomStep(1),
  'zoom.out': () => engine.zoomStep(-1),
  'zoom.fit': () => engine.fit(),
  'zoom.actual': () => engine.actualSize(),
  'select.all': () => engine.selectAll(),
  'select.none': () => engine.deselect(),
  'select.crop': () => engine.cropToSelection(),
  copy: () => copy(false),
  cut: () => copy(true),
  'flip.h': () => flipLive('x'),
  'flip.v': () => flipLive('y'),
  'grid.toggle': () => {
    setS('prefs', 'pixelGrid', (v) => !v);
    engine.requestOverlay();
  },
};
for (let i = 1; i <= 7; i++) {
  actions[`size.${i}`] = () => {
    const v = S.sizePresets[i - 1];
    if (!v) return;
    setSize(v);
    sfx.detent(v);
    engine.refreshLive();
    engine.requestOverlay();
  };
  actions[`brush.${i}`] = () => chooseBrush(i - 1);
}

/** Normalise a keyboard event into a combo string like "shift+mod+z". */
export function comboOf(e: KeyboardEvent): string {
  let k = e.key.toLowerCase();
  if (e.code.startsWith('Digit')) k = e.code.slice(5);
  else if (e.code.startsWith('Key')) k = e.code.slice(3).toLowerCase();
  else if (e.code === 'Equal') k = '=';
  else if (e.code === 'Minus') k = '-';
  else if (e.code === 'BracketLeft') k = '[';
  else if (e.code === 'BracketRight') k = ']';
  else if (e.code === 'Comma') k = ',';
  else if (e.code === 'Period') k = '.';
  else if (e.code === 'Quote') k = "'";
  if (k === ' ') k = 'space';
  const parts: string[] = [];
  if (e.shiftKey) parts.push('shift');
  if (e.altKey) parts.push('alt');
  if (e.metaKey || e.ctrlKey) parts.push('mod');
  parts.push(k);
  return parts.join('+');
}

export function bindKeys() {
  window.addEventListener('keydown', (e) => {
    const tgt = e.target as HTMLElement;
    if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.isContentEditable)) return;
    if (['shift', 'alt', 'meta', 'control'].includes(e.key.toLowerCase())) return;
    sfx.wake();
    if (U.booting) setU('booting', false);
    const combo = comboOf(e);
    if (U.view !== 'draw' && e.key === 'Escape') {
      setU('view', 'draw');
      return;
    }
    if (U.view === 'settings') return;
    if (U.layersOpen && e.key === 'Escape') {
      setU('layersOpen', false);
      return;
    }
    // fixed keys
    const step = e.shiftKey ? 10 : 1;
    switch (e.key) {
      case 'Enter':
        if (engine.live) {
          e.preventDefault();
          engine.commitLive();
          return;
        }
        break;
      case 'Escape':
        e.preventDefault();
        if (!engine.cancelLive()) engine.deselect();
        return;
      case 'Delete':
      case 'Backspace':
        e.preventDefault();
        engine.deleteSelection();
        return;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown':
        if (engine.live || engine.selection) {
          e.preventDefault();
          const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]!;
          nudge(d[0], d[1]);
          return;
        }
    }
    if (combo === 'mod+y') combosHit('redo', e);
    for (const [action, keys] of Object.entries(S.keymap)) {
      if (keys === combo) return combosHit(action, e);
    }
  });
}

function combosHit(action: string, e: KeyboardEvent) {
  const fn = actions[action];
  if (!fn) return;
  if (action === 'copy' || action === 'cut') {
    // let the native copy event happen for text inputs; we handle canvas copy
    if (!engine.selection && !engine.live) return;
  }
  e.preventDefault();
  fn();
}

export function makeCanvasThumb(page: Page, w: number) {
  const c = makeCanvas(w, Math.round((page.height / page.width) * w));
  ctx2d(c).drawImage(Compositor.flatten(page, true, w / page.width), 0, 0);
  return c;
}
