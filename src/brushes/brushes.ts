export type BrushId = 'pixel' | 'square' | 'dither' | 'ink' | 'tag' | 'mop' | 'can';

export interface BrushDef {
  id: BrushId;
  name: string;
  /** Aliased brushes place stamps on integer pixels and never antialias. */
  aliased: boolean;
  /** Cursor outline shape. */
  tip: 'round' | 'square';
  /** Stamp spacing as a fraction of size. */
  spacing: number;
  /** Size responds to pressure (real or simulated). */
  sizePressure: boolean;
  /** Opacity / density responds to pressure. */
  alphaPressure: boolean;
  /** Taper the start and end of strokes when pressure is simulated. */
  taper: boolean;
  /** Stamps keep flowing while the pointer is held still. */
  flow: boolean;
  /** Paint can run: drips form where the brush lingers. */
  canDrip: boolean;
  /** Ink pools into round splotches where the stroke starts, rests and ends. */
  pools: boolean;
  defaults: BrushSettings;
}

export interface BrushSettings {
  size: number;
  opacity: number;
  simPressure: boolean;
  smoothing: boolean;
  smoothAmount: number;
  drips: boolean;
}

const base = { simPressure: false, smoothing: false, smoothAmount: 25, opacity: 1, drips: false };

export const BRUSHES: Record<BrushId, BrushDef> = {
  pixel: {
    id: 'pixel',
    name: 'PIXEL',
    aliased: true,
    tip: 'round',
    spacing: 0,
    sizePressure: false,
    alphaPressure: false,
    taper: false,
    flow: false,
    canDrip: false,
    pools: false,
    defaults: { ...base, size: 20 },
  },
  square: {
    id: 'square',
    name: 'SQUARE',
    aliased: true,
    tip: 'square',
    spacing: 0,
    sizePressure: false,
    alphaPressure: false,
    taper: false,
    flow: false,
    canDrip: false,
    pools: false,
    defaults: { ...base, size: 20 },
  },
  dither: {
    id: 'dither',
    name: 'DITHER',
    aliased: true,
    tip: 'square',
    spacing: 0,
    sizePressure: false,
    alphaPressure: true,
    taper: false,
    flow: false,
    canDrip: false,
    pools: false,
    defaults: { ...base, size: 20 },
  },
  ink: {
    id: 'ink',
    name: 'INK',
    aliased: false,
    tip: 'round',
    spacing: 0.05,
    sizePressure: true,
    alphaPressure: false,
    taper: true,
    flow: false,
    canDrip: false,
    pools: false,
    defaults: { ...base, size: 20, simPressure: true, smoothing: true, smoothAmount: 45 },
  },
  tag: {
    id: 'tag',
    name: 'TAG',
    aliased: false,
    tip: 'square',
    spacing: 0.04,
    sizePressure: true,
    alphaPressure: false,
    taper: false,
    flow: false,
    canDrip: true,
    pools: false,
    defaults: { ...base, size: 20, smoothing: true, smoothAmount: 20 },
  },
  mop: {
    id: 'mop',
    name: 'MOP',
    aliased: false,
    tip: 'round',
    spacing: 0.05,
    sizePressure: false,
    alphaPressure: false,
    taper: false,
    flow: false,
    canDrip: true,
    pools: true,
    defaults: { ...base, size: 20, smoothing: true, smoothAmount: 20 },
  },
  can: {
    id: 'can',
    name: 'CAN',
    aliased: false,
    tip: 'round',
    spacing: 0.1,
    sizePressure: false,
    alphaPressure: true,
    taper: false,
    flow: true,
    canDrip: true,
    pools: false,
    defaults: { ...base, size: 20, drips: true },
  },
};

export const BRUSH_ORDER: BrushId[] = ['pixel', 'square', 'dither', 'ink', 'tag', 'mop', 'can'];

export const SIZE_PRESETS_DEFAULT = [2, 6, 12, 20, 28, 40, 64];
export const MAX_SIZE = 500;
