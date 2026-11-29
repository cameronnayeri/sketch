import type { BrushId, BrushSettings } from '../brushes/brushes';
import type { SmoothMode } from './smoothing';
import type { ShapeKind } from '../snap/shape';

export type ToolId = 'brush' | 'eraser' | 'fill' | 'picker' | 'shape' | 'marquee' | 'lasso' | 'move' | 'text' | 'hand';

export interface PointerInfo {
  /** page coords */
  x: number;
  y: number;
  /** stage-local screen coords (CSS px) */
  sx: number;
  sy: number;
  t: number;
  p: number;
  button: number;
  type: string;
  shift: boolean;
  alt: boolean;
  mod: boolean;
}

export type ShapeMode = 'outline' | 'fill' | 'both';

export interface EngineConfig {
  tool(): ToolId;
  brush(): BrushId;
  brushSettings(id: BrushId): BrushSettings;
  eraser(): { settings: BrushSettings; hard: boolean };
  primary(): string;
  secondary(): string;
  smoothMode(): SmoothMode;
  fill(): { tolerance: number; contiguous: boolean; sampleAll: boolean };
  shape(): { kind: ShapeKind; mode: ShapeMode; sides: number };
  prefs(): {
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
  };
  /** Engine requests to change state owned by the UI. */
  setColor(which: 'primary' | 'secondary', hex: string): void;
  setTool(t: ToolId): void;
  /** Return to the tool used before the current one (after a one-off eyedrop). */
  toolBack(): void;
  setSize(size: number): void;
  noteColorUsed(hex: string): void;
}

export interface EngineEvents {
  view: { scale: number };
  cursor: { x: number; y: number; inside: boolean };
  history: { canUndo: boolean; canRedo: boolean };
  layers: void;
  change: void;
  stroke: { length: number };
  speed: { v: number };
  fill: { area: number };
  snap: { label: string };
  guide: void;
  undo: void;
  redo: void;
  pick: { hex: string };
  live: { kind: 'shape' | 'float' | 'text' | null };
  selection: { active: boolean };
  page: void;
  flash: { msg: string };
  scrub: { size: number };
  clear: void;
  resizing: { w: number; h: number } | null;
}
