import { createStore, produce, unwrap } from 'solid-js/store';
import { createEffect, createRoot, createSignal } from 'solid-js';
import { BRUSHES, BRUSH_ORDER, SIZE_PRESETS_DEFAULT, type BrushId, type BrushSettings } from './brushes/brushes';
import { clonePalettes, type Palette } from './color/palettes';
import type { SmoothMode } from './engine/smoothing';
import type { ShapeMode, ToolId } from './engine/types';
import type { ShapeKind } from './snap/shape';
import type { SaveState } from './store/autosave';

export interface Prefs {
  wheel: 'pan' | 'zoom';
  quickShape: boolean;
  holdMs: number;
  holdTolerance: number;
  pixelGrid: boolean;
  pixelPerfect: boolean;
  pressureGamma: number;
  snapping: boolean;
  motion: boolean;
  canvasHandles: boolean;
  fxIntensity: number;
  muted: boolean;
  autoShiny: boolean;
  newW: number;
  newH: number;
  newBg: string;
  surprises: { odometer: boolean; mystery: boolean; stamps: boolean; milestones: boolean; boot: boolean };
}

export interface Persisted {
  v: number;
  tool: ToolId;
  prevTool: ToolId;
  brush: BrushId;
  brushes: Record<BrushId, BrushSettings>;
  eraser: BrushSettings & { hard: boolean };
  primary: string;
  secondary: string;
  palettes: Palette[];
  paletteIndex: number;
  recent: string[];
  sizePresets: number[];
  smoothMode: SmoothMode;
  fill: { tolerance: number; contiguous: boolean; sampleAll: boolean };
  shape: { kind: ShapeKind; mode: ShapeMode; sides: number };
  prefs: Prefs;
  keymap: Record<string, string>;
  lastPageId: string | null;
  sync: { url: string; anonKey: string; email: string };
}

export const DEFAULT_KEYMAP: Record<string, string> = {
  'tool.brush': 'b',
  'tool.eraser': 'e',
  'tool.fill': 'g',
  'tool.picker': 'i',
  'tool.shape': 'u',
  'tool.marquee': 'm',
  'tool.lasso': 'l',
  'tool.move': 'v',
  'tool.text': 't',
  'tool.hand': 'h',
  'size.1': '1',
  'size.2': '2',
  'size.3': '3',
  'size.4': '4',
  'size.5': '5',
  'size.6': '6',
  'size.7': '7',
  'brush.1': 'shift+1',
  'brush.2': 'shift+2',
  'brush.3': 'shift+3',
  'brush.4': 'shift+4',
  'brush.5': 'shift+5',
  'brush.6': 'shift+6',
  'brush.7': 'shift+7',
  'size.down': '[',
  'size.up': ']',
  'smooth.toggle': 's',
  'smooth.mode': 'shift+s',
  'color.swap': 'x',
  'color.reset': 'd',
  'palette.prev': ',',
  'palette.next': '.',
  'chrome.toggle': 'tab',
  'page.new': 'n',
  'view.archive': 'a',
  undo: 'mod+z',
  redo: 'shift+mod+z',
  save: 'mod+s',
  mute: 'shift+m',
  'zoom.in': 'mod+=',
  'zoom.out': 'mod+-',
  'zoom.fit': 'mod+0',
  'zoom.actual': 'mod+1',
  'select.all': 'mod+a',
  'select.none': 'mod+d',
  'select.crop': 'shift+mod+x',
  copy: 'mod+c',
  cut: 'mod+x',
  'flip.h': 'shift+h',
  'flip.v': 'shift+v',
  'grid.toggle': "'",
};

export const ACTION_LABELS: Record<string, string> = {
  'tool.brush': 'Brush',
  'tool.eraser': 'Eraser',
  'tool.fill': 'Fill',
  'tool.picker': 'Eyedropper',
  'tool.shape': 'Shape (again to cycle)',
  'tool.marquee': 'Marquee',
  'tool.lasso': 'Lasso',
  'tool.move': 'Move',
  'tool.text': 'Text',
  'tool.hand': 'Hand',
  'size.down': 'Size down',
  'size.up': 'Size up',
  'smooth.toggle': 'Smoothing on/off',
  'smooth.mode': 'Smoothing algorithm',
  'color.swap': 'Swap colours',
  'color.reset': 'Reset colours',
  'palette.prev': 'Previous palette',
  'palette.next': 'Next palette',
  'chrome.toggle': 'Hide panel',
  'page.new': 'New page',
  'view.archive': 'Archive',
  undo: 'Undo',
  redo: 'Redo',
  save: 'Save + send to Shiny',
  mute: 'Mute',
  'zoom.in': 'Zoom in',
  'zoom.out': 'Zoom out',
  'zoom.fit': 'Fit page',
  'zoom.actual': 'Actual pixels',
  'select.all': 'Select all',
  'select.none': 'Deselect',
  'select.crop': 'Crop to selection',
  copy: 'Copy',
  cut: 'Cut',
  'flip.h': 'Flip horizontal',
  'flip.v': 'Flip vertical',
  'grid.toggle': 'Pixel grid',
};
for (let i = 1; i <= 7; i++) {
  ACTION_LABELS[`size.${i}`] = `Size preset ${i}`;
  ACTION_LABELS[`brush.${i}`] = `Brush ${i}`;
}

function defaults(): Persisted {
  const brushes = {} as Record<BrushId, BrushSettings>;
  for (const id of BRUSH_ORDER) brushes[id] = { ...BRUSHES[id].defaults };
  return {
    v: STATE_VERSION,
    tool: 'brush',
    prevTool: 'brush',
    brush: 'pixel',
    brushes,
    eraser: { size: 24, opacity: 1, simPressure: false, smoothing: false, smoothAmount: 20, drips: false, hard: false },
    primary: '#000000',
    secondary: '#FFFFFF',
    palettes: clonePalettes(),
    paletteIndex: 0,
    recent: [],
    sizePresets: [...SIZE_PRESETS_DEFAULT],
    smoothMode: 'stabilizer',
    fill: { tolerance: 32, contiguous: true, sampleAll: false },
    shape: { kind: 'rect', mode: 'outline', sides: 5 },
    prefs: {
      wheel: 'pan',
      quickShape: true,
      holdMs: 900,
      holdTolerance: 3,
      pixelGrid: true,
      pixelPerfect: true,
      pressureGamma: 1,
      snapping: true,
      motion: !matchMedia('(prefers-reduced-motion: reduce)').matches,
      canvasHandles: true,
      fxIntensity: 2,
      muted: false,
      autoShiny: true,
      newW: 2400,
      newH: 1600,
      newBg: '#FFFFFF',
      surprises: { odometer: true, mystery: true, stamps: true, milestones: true, boot: true },
    },
    keymap: { ...DEFAULT_KEYMAP },
    lastPageId: null,
    sync: { url: '', anonKey: '', email: '' },
  };
}

const KEY = 'sketch.state.v1';
const STATE_VERSION = 3;

function load(): Persisted {
  const d = defaults();
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return d;
    const s = JSON.parse(raw) as Partial<Persisted>;
    // shallow-merge so new settings get defaults
    const merged: Persisted = {
      ...d,
      ...s,
      brushes: { ...d.brushes, ...(s.brushes ?? {}) },
      eraser: { ...d.eraser, ...(s.eraser ?? {}) },
      fill: { ...d.fill, ...(s.fill ?? {}) },
      shape: { ...d.shape, ...(s.shape ?? {}) },
      prefs: { ...d.prefs, ...(s.prefs ?? {}), surprises: { ...d.prefs.surprises, ...(s.prefs?.surprises ?? {}) } },
      keymap: { ...d.keymap, ...(s.keymap ?? {}) },
      sync: { ...d.sync, ...(s.sync ?? {}) },
      palettes: s.palettes?.length ? s.palettes : d.palettes,
    };
    // keep only brushes that still exist
    for (const k of Object.keys(merged.brushes)) if (!(k in BRUSHES)) delete (merged.brushes as Record<string, unknown>)[k];
    for (const id of BRUSH_ORDER) merged.brushes[id] = { ...BRUSHES[id].defaults, ...merged.brushes[id] };
    if (!(merged.brush in BRUSHES)) merged.brush = 'pixel';
    if ((s.v ?? 1) < 2) {
      // v2: pixel brush at 16 on the WIDE palette, slower hold-to-snap
      merged.brush = 'pixel';
      merged.brushes.pixel = { ...BRUSHES.pixel.defaults };
      const wide = merged.palettes.findIndex((p) => p.id === 'wide');
      if (wide >= 0) merged.paletteIndex = wide;
      merged.prefs.holdMs = d.prefs.holdMs;
      if (merged.tool === 'eraser') merged.tool = 'brush';
    }
    if ((s.v ?? 1) < 3) {
      // v3: middle-sized defaults (20) and a preset ladder weighted to the middle
      for (const id of BRUSH_ORDER) merged.brushes[id] = { ...BRUSHES[id].defaults };
      merged.sizePresets = [...SIZE_PRESETS_DEFAULT];
    }
    merged.v = STATE_VERSION;
    return merged;
  } catch {
    return d;
  }
}

export const [S, setS] = createStore<Persisted>(load());

export interface LayerView {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
}

export type View = 'draw' | 'archive' | 'settings' | 'page';

/** Volatile UI state (not persisted). */
export const [U, setU] = createStore({
  view: 'draw' as View,
  chrome: true,
  zoom: 1,
  cursor: { x: 0, y: 0, inside: false },
  save: 'idle' as SaveState,
  canUndo: false,
  canRedo: false,
  layers: [] as LayerView[],
  activeLayer: 0,
  layersOpen: false,
  live: null as null | 'shape' | 'float' | 'text',
  selection: false,
  message: '',
  messageKind: '' as '' | 'warn' | 'info',
  title: '',
  pageW: 0,
  pageH: 0,
  background: '#FFFFFF',
  strokes: 0,
  outbox: 0,
  booting: false,
  mirror: false,
  inverted: false,
  rightOpen: true,
  sync: 'off' as 'off' | 'idle' | 'syncing' | 'queued' | 'error' | 'offline',
  syncUser: '',
  syncError: '',
});

export const [archiveTick, setArchiveTick] = createSignal(0);

createRoot(() => {
  let t = 0;
  createEffect(() => {
    const snapshot = JSON.stringify(S);
    clearTimeout(t);
    t = window.setTimeout(() => {
      try {
        localStorage.setItem(KEY, snapshot);
      } catch {}
    }, 300);
  });
});

export const palette = () => S.palettes[S.paletteIndex] ?? S.palettes[0];
export const brushSet = () => S.brushes[S.brush];

/** Settings for whichever tool owns size/opacity right now. */
export function sizeOwner(): BrushSettings {
  return S.tool === 'eraser' ? S.eraser : S.brushes[S.brush];
}

export function setSize(size: number) {
  const v = Math.max(1, Math.min(500, Math.round(size)));
  if (S.tool === 'eraser') setS('eraser', 'size', v);
  else setS('brushes', S.brush, 'size', v);
}

export function setTool(t: ToolId) {
  if (t === S.tool) return;
  setS(produce((s) => {
    if (s.tool !== 'picker') s.prevTool = s.tool;
    s.tool = t;
  }));
}

export function noteColor(hex: string) {
  const r = S.recent.filter((c) => c !== hex);
  r.unshift(hex);
  setS('recent', r.slice(0, 12));
}

let msgTimer = 0;
export function flash(msg: string, kind: '' | 'warn' | 'info' = 'info', ms = 1600) {
  setU({ message: msg, messageKind: kind });
  clearTimeout(msgTimer);
  msgTimer = window.setTimeout(() => setU({ message: '', messageKind: '' }), ms);
}

export const raw = () => unwrap(S);
