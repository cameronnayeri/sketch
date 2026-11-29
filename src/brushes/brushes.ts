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
    defaults: { ...base, size: 16 },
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
    defaults: { ...base, size: 16 },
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
    defaults: { ...base, size: 32 },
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
    defaults: { ...base, size: 8, simPressure: true, smoothing: true, smoothAmount: 45 },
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
    defaults: { ...base, size: 20, smoothing: true, smoothAmount: 20 },
  },
  mop: {
    id: 'mop',
    name: 'MOP',
    aliased: false,
    tip: 'round',
    spacing: 0.06,
    sizePressure: false,
    alphaPressure: false,
    taper: false,
    flow: false,
    canDrip: true,
    defaults: { ...base, size: 40, smoothing: true, smoothAmount: 15, drips: true },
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
    defaults: { ...base, size: 48, drips: true },
  },
};

export const BRUSH_ORDER: BrushId[] = ['pixel', 'square', 'dither', 'ink', 'tag', 'mop', 'can'];

export const SIZE_PRESETS_DEFAULT = [1, 2, 4, 8, 16, 32, 64];
export const MAX_SIZE = 500;
