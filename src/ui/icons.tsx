import type { JSX } from 'solid-js';

/**
 * Pictograms drawn for this app on a 16px grid, 1.5px strokes, square caps.
 * Slightly cryptic on purpose, like stamped legends on equipment.
 */
const P: Record<string, () => JSX.Element> = {
  brush: () => (
    <>
      <path d="M11.5 2.5l2 2-6 6-2-2z" />
      <path d="M5.5 8.5c-2 0-3 1.2-3 3.2V13.5h1.8c2 0 3.2-1 3.2-3" />
    </>
  ),
  eraser: () => (
    <>
      <path d="M9.5 2.5l4 4-6.5 6.5h-3l-2-2z" />
      <path d="M5 7l4 4" />
      <path d="M8 13.5h5.5" />
    </>
  ),
  fill: () => (
    <>
      <path d="M7 2.5l5.5 5.5-4.5 4.5-5.5-5.5z" />
      <path d="M3 7.5h9" />
      <path d="M13.5 10.5c.8 1.2 1 1.8 1 2.3a1 1 0 01-2 0c0-.5.2-1.1 1-2.3z" fill="currentColor" stroke="none" />
    </>
  ),
  picker: () => (
    <>
      <path d="M10 3.5l2.5 2.5" />
      <path d="M11.5 2l2.5 2.5-1.8 1.8-2.5-2.5z" fill="currentColor" />
      <path d="M9.5 5l1.5 1.5-6 6H3.5V11z" />
    </>
  ),
  shape: () => (
    <>
      <rect x="2.5" y="6.5" width="7" height="7" />
      <circle cx="10.5" cy="5.5" r="3" />
    </>
  ),
  marquee: () => <path d="M2.5 4.5v-2h2M7 2.5h2M11.5 2.5h2v2M13.5 7v2M13.5 11.5v2h-2M9 13.5H7M4.5 13.5h-2v-2M2.5 9V7" />,
  lasso: () => (
    <>
      <path d="M4 10.5C2.5 9.5 2 8.4 2 7.2 2 4.6 4.7 2.5 8 2.5s6 2.1 6 4.7-2.7 4.7-6 4.7c-.9 0-1.7-.1-2.5-.4" />
      <path d="M5 10.5c0 1.5-.6 2.4-1.8 3" />
    </>
  ),
  move: () => <path d="M8 1.5v13M1.5 8h13M8 1.5L6 3.5M8 1.5l2 2M8 14.5l-2-2M8 14.5l2-2M1.5 8l2-2M1.5 8l2 2M14.5 8l-2-2M14.5 8l-2 2" />,
  text: () => <path d="M3 4V2.5h10V4M8 2.5v11M6 13.5h4" />,
  hand: () => (
    <path d="M5 8.5V3.8a1 1 0 012 0V8M7 7.5V2.8a1 1 0 012 0V7.5M9 7.5V3.8a1 1 0 012 0V9M11 8V5.8a1 1 0 012 0v3.7c0 2.5-1.7 4-4 4H8c-1.5 0-2.5-.6-3.4-1.8L2.8 9.3a1 1 0 011.5-1.2L5 9" />
  ),
  undo: () => <path d="M5 3L2 6l3 3M2 6h7.5a4 4 0 010 8H6" />,
  redo: () => <path d="M11 3l3 3-3 3M14 6H6.5a4 4 0 000 8H10" />,
  archive: () => (
    <>
      <rect x="2.5" y="2.5" width="4.5" height="4.5" />
      <rect x="9" y="2.5" width="4.5" height="4.5" />
      <rect x="2.5" y="9" width="4.5" height="4.5" />
      <rect x="9" y="9" width="4.5" height="4.5" fill="currentColor" />
    </>
  ),
  settings: () => <path d="M2 4h6M11 4h3M9.5 2.5v3M2 12h2M7 12h7M5.5 10.5v3M2 8h8M13 8h1M11.5 6.5v3" />,
  plus: () => <path d="M8 3v10M3 8h10" />,
  minus: () => <path d="M3 8h10" />,
  eye: () => (
    <>
      <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="1.8" fill="currentColor" />
    </>
  ),
  eyeOff: () => <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM2.5 13.5l11-11" />,
  layers: () => <path d="M8 2.5l6 3-6 3-6-3zM2 8.5l6 3 6-3M2 11.5l6 3 6-3" />,
  trash: () => <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.8 9.5h6.4L12 4M6.8 6.5v4.5M9.2 6.5v4.5" />,
  duplicate: () => (
    <>
      <rect x="5" y="5" width="8.5" height="8.5" />
      <path d="M11 5V2.5H2.5V11H5" />
    </>
  ),
  merge: () => <path d="M3 2.5v3l5 4 5-4v-3M8 9.5v4M5.5 11l2.5 2.5 2.5-2.5" />,
  up: () => <path d="M8 13V3M4 7l4-4 4 4" />,
  down: () => <path d="M8 3v10M4 9l4 4 4-4" />,
  swap: () => <path d="M3 5.5h9l-2.5-2.5M13 10.5H4l2.5 2.5" />,
  reset: () => (
    <>
      <rect x="2" y="2" width="7" height="7" fill="currentColor" />
      <rect x="7" y="7" width="7" height="7" />
    </>
  ),
  stab: () => <path d="M1.5 11c2-6 3-6 4.5-3s2.5 3 4.5-1 2.5-3 4 0" />,
  string: () => (
    <>
      <circle cx="4" cy="11.5" r="2" fill="currentColor" stroke="none" />
      <path d="M5.5 10l7-6.5" stroke-dasharray="1.5 2" />
      <path d="M12 2.5l2 2" />
    </>
  ),
  smooth: () => <path d="M1.5 12.5C5 12.5 4 3.5 8 3.5s3 9 6.5 9" />,
  sound: () => <path d="M2.5 6h3l3.5-3v10L5.5 10h-3zM11.5 5.5c1 1.3 1 3.7 0 5M13.5 3.5c2 2.5 2 6.5 0 9" />,
  mute: () => <path d="M2.5 6h3l3.5-3v10L5.5 10h-3zM11 6l3.5 4M14.5 6L11 10" />,
  export: () => <path d="M8 10V2M5 5l3-3 3 3M2.5 9v4.5h11V9" />,
  page: () => (
    <>
      <path d="M3.5 1.5h6l3 3v10h-9z" />
      <path d="M9.5 1.5v3h3" />
    </>
  ),
  new: () => (
    <>
      <path d="M3.5 1.5h6l3 3v10h-9z" />
      <path d="M8 7v5M5.5 9.5h5" />
    </>
  ),
  chevL: () => <path d="M10 3L5 8l5 5" />,
  chevR: () => <path d="M6 3l5 5-5 5" />,
  flipH: () => <path d="M8 1.5v13M6 4L2 8l4 4zM10 4l4 4-4 4" />,
  flipV: () => <path d="M1.5 8h13M4 6l4-4 4 4zM4 10l4 4 4-4" />,
  crop: () => <path d="M4.5 1.5v10h10M1.5 4.5h10v10" />,
  check: () => <path d="M2.5 8.5l3.5 3.5 7.5-8" />,
  x: () => <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />,
  copy: () => (
    <>
      <rect x="5.5" y="5.5" width="8" height="8" />
      <path d="M10.5 5.5v-3h-8v8h3" />
    </>
  ),
  paste: () => (
    <>
      <path d="M5.5 2.5h5v2h-5z" />
      <path d="M5.5 3.5h-2v10h9v-10h-2" />
    </>
  ),
  line: () => <path d="M2.5 13.5l11-11" />,
  rect: () => <rect x="2.5" y="3.5" width="11" height="9" />,
  ellipse: () => <ellipse cx="8" cy="8" rx="5.8" ry="4.5" />,
  poly: () => <path d="M8 2l5.7 4.2-2.2 6.8h-7L2.3 6.2z" />,
  arrow: () => <path d="M2.5 13.5l11-11M7 2.5h6.5V9" />,
  outline: () => <rect x="3" y="3" width="10" height="10" />,
  filled: () => <rect x="3" y="3" width="10" height="10" fill="currentColor" />,
  both: () => (
    <>
      <rect x="2.5" y="2.5" width="11" height="11" />
      <rect x="5.5" y="5.5" width="5" height="5" fill="currentColor" />
    </>
  ),
  grid: () => <path d="M2.5 2.5h11v11h-11zM6.2 2.5v11M9.8 2.5v11M2.5 6.2h11M2.5 9.8h11" />,
  pressure: () => <path d="M2 12.5c3 0 4-1.5 6-4.5s3.5-5 6-5M2 12.5h12" />,
  hard: () => <circle cx="8" cy="8" r="5" fill="currentColor" />,
  soft: () => (
    <>
      <circle cx="8" cy="8" r="5.5" stroke-dasharray="1.6 1.8" />
      <circle cx="8" cy="8" r="2.5" fill="currentColor" />
    </>
  ),
  contiguous: () => <path d="M2.5 2.5h6v5h5v6h-11z" />,
  global: () => (
    <>
      <rect x="2.5" y="2.5" width="4.5" height="4.5" fill="currentColor" />
      <rect x="9" y="9" width="4.5" height="4.5" fill="currentColor" />
      <rect x="9" y="2.5" width="4.5" height="4.5" />
    </>
  ),
  allLayers: () => <path d="M8 2.5l6 3-6 3-6-3zM2 8.5l6 3 6-3" />,
  bin: () => <path d="M3 5.5h10l-1 8h-8zM2 3.5h12M6.5 3.5V2h3v1.5" />,
  restore: () => <path d="M3 8a5 5 0 105-5H5M5 3L3 5M5 3L3 1" />,
  zip: () => <path d="M3.5 1.5h9v13h-9zM8 1.5v2M7 3.5h2M8 5.5v2M7 7.5h2M7 9.5h2v2.5H7z" />,
  ship: () => <path d="M2 10.5h12l-2 3H4zM8 2.5v8M8 2.5l4 6H8" />,
  // brushes
  b_pixel: () => <path d="M3 3h3v3H3zM6 6h3v3H6zM9 9h3v3H9z" fill="currentColor" stroke="none" />,
  b_marker: () => <path d="M2.5 11.5c3-4 5-5 11-6" stroke-width="3" />,
  b_ink: () => <path d="M2 12.5c1.5 0 3.5-1 5-3.5S11 3.5 14 3.5c-3 1-4 4.5-6 7s-4 2-6 2z" fill="currentColor" stroke="none" />,
  b_nib: () => <path d="M3 13l2-2M5 11l6-6M11 5l2-2" stroke-width="1" />,
  b_chalk: () => (
    <path
      d="M3 11h1v1H3zM5 10h1v1H5zM4 9h1v1H4zM6 8h1v1H6zM7 9h1v1H7zM8 7h1v1H8zM9 8h1v1H9zM10 6h1v1h-1zM9 5h1v1H9zM11 7h1v1h-1zM12 4h1v1h-1zM11 3h1v1h-1z"
      fill="currentColor"
      stroke="none"
    />
  ),
  b_air: () => (
    <>
      <circle cx="8" cy="8" r="5.5" stroke-width="0.6" stroke-dasharray="0.6 1.4" />
      <circle cx="8" cy="8" r="3.4" stroke-width="0.9" stroke-dasharray="0.8 1.2" />
      <circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  b_spray: () => (
    <path
      d="M7 3h1v1H7zM10 4h1v1h-1zM4 6h1v1H4zM8 6h1v1H8zM12 7h1v1h-1zM6 8h1v1H6zM10 9h1v1h-1zM3 10h1v1H3zM8 11h1v1H8zM11 12h1v1h-1zM5 12h1v1H5z"
      fill="currentColor"
      stroke="none"
    />
  ),
  b_square: () => <path d="M2 10h4v4H2zM6 6h4v4H6zM10 2h4v4h-4z" fill="currentColor" stroke="none" />,
  b_dither: () => (
    <path
      d="M2 2h2v2H2zM6 2h2v2H6zM10 2h2v2h-2zM4 4h2v2H4zM8 4h2v2H8zM12 4h2v2h-2zM2 6h2v2H2zM6 6h2v2H6zM10 6h2v2h-2zM4 8h2v2H4zM8 8h2v2H8zM2 10h2v2H2zM6 10h2v2H6zM4 12h2v2H4z"
      fill="currentColor"
      stroke="none"
    />
  ),
  b_tag: () => (
    <>
      <path d="M2 11c2-1 3-5 5-5s1 4 3 4 2-5 4-6" stroke-width="2.6" stroke-linecap="butt" />
    </>
  ),
  b_mop: () => (
    <>
      <path d="M3.5 11.5c2-5 4-6.5 9-7" stroke-width="2.2" stroke-linecap="round" />
      <circle cx="3.3" cy="11.8" r="2.1" fill="currentColor" stroke="none" />
      <circle cx="12.6" cy="4.4" r="1.9" fill="currentColor" stroke="none" />
    </>
  ),
  b_can: () => (
    <>
      <path d="M3.5 6.5h5v8h-5zM4.5 6.5V5h3v1.5M5.5 5V3.5h1" stroke-width="1.3" />
      <path d="M10.5 3.5h1M12 2h1M12.5 4.5h1M14 3h1M11 6h1M13.5 6h1" stroke-width="1" />
    </>
  ),
  mystery: () => <circle cx="8" cy="8" r="2" fill="currentColor" stroke="none" />,
};

export function Icon(props: { name: string; size?: number; class?: string }) {
  const draw = P[props.name] ?? P.mystery;
  return (
    <svg
      class={'ico ' + (props.class ?? '')}
      width={props.size ?? 16}
      height={props.size ?? 16}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="square"
      stroke-linejoin="miter"
      aria-hidden="true"
    >
      {draw()}
    </svg>
  );
}
