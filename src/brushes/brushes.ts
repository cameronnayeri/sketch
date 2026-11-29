export type BrushId = 'pixel' | 'marker' | 'ink' | 'nib' | 'chalk' | 'air' | 'spray';

export interface BrushDef {
  id: BrushId;
  name: string;
  /** Aliased brushes place stamps on integer pixels and never antialias. */
  aliased: boolean;
  /** Stamp spacing as a fraction of size. */
  spacing: number;
  /** Size responds to pressure (real or simulated). */
  sizePressure: boolean;
  /** Opacity responds to pressure. */
  alphaPressure: boolean;
  /** Taper the start and end of strokes when pressure is simulated. */
  taper: boolean;
  /** Stamps keep flowing while the pointer is held still. */
  flow: boolean;
  /** Per-stamp alpha (build-up brushes use < 1). */
  stampAlpha: number;
  defaults: { size: number; opacity: number; simPressure: boolean; smoothing: boolean; smoothAmount: number };
}

export const BRUSHES: Record<BrushId, BrushDef> = {
  pixel: {
    id: 'pixel',
    name: 'PIXEL',
    aliased: true,
    spacing: 0,
    sizePressure: false,
    alphaPressure: false,
    taper: false,
    flow: false,
    stampAlpha: 1,
    defaults: { size: 1, opacity: 1, simPressure: false, smoothing: false, smoothAmount: 30 },
  },
  marker: {
    id: 'marker',
    name: 'MARKER',
    aliased: false,
    spacing: 0.06,
    sizePressure: false,
    alphaPressure: false,
    taper: false,
    flow: false,
    stampAlpha: 1,
    defaults: { size: 8, opacity: 1, simPressure: false, smoothing: true, smoothAmount: 25 },
  },
  ink: {
    id: 'ink',
    name: 'INK',
    aliased: false,
    spacing: 0.05,
    sizePressure: true,
    alphaPressure: false,
    taper: true,
    flow: false,
    stampAlpha: 1,
    defaults: { size: 8, opacity: 1, simPressure: true, smoothing: true, smoothAmount: 45 },
  },
  nib: {
    id: 'nib',
    name: 'NIB',
    aliased: false,
    spacing: 0.04,
    sizePressure: true,
    alphaPressure: false,
    taper: true,
    flow: false,
    stampAlpha: 1,
    defaults: { size: 16, opacity: 1, simPressure: false, smoothing: true, smoothAmount: 40 },
  },
  chalk: {
    id: 'chalk',
    name: 'CHALK',
    aliased: false,
    spacing: 0.12,
    sizePressure: true,
    alphaPressure: true,
    taper: false,
    flow: false,
    stampAlpha: 0.38,
    defaults: { size: 16, opacity: 1, simPressure: false, smoothing: false, smoothAmount: 20 },
  },
  air: {
    id: 'air',
    name: 'AIR',
    aliased: false,
    spacing: 0.08,
    sizePressure: false,
    alphaPressure: true,
    taper: false,
    flow: true,
    stampAlpha: 0.06,
    defaults: { size: 64, opacity: 1, simPressure: false, smoothing: false, smoothAmount: 20 },
  },
  spray: {
    id: 'spray',
    name: 'SPRAY',
    aliased: true,
    spacing: 0.15,
    sizePressure: false,
    alphaPressure: false,
    taper: false,
    flow: true,
    stampAlpha: 1,
    defaults: { size: 24, opacity: 1, simPressure: false, smoothing: false, smoothAmount: 20 },
  },
};

export const BRUSH_ORDER: BrushId[] = ['pixel', 'marker', 'ink', 'nib', 'chalk', 'air', 'spray'];

export interface BrushSettings {
  size: number;
  opacity: number;
  simPressure: boolean;
  smoothing: boolean;
  smoothAmount: number;
}

export const SIZE_PRESETS_DEFAULT = [1, 2, 4, 8, 16, 32, 64];
export const MAX_SIZE = 500;
