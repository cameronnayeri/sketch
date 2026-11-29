# Drawing app: build plan

A personal drawing app for one person who draws constantly with a mouse or trackpad and loves MS Paint. It should open instantly, feel like a favourite piece of hardware, and have depth available without getting in the way.

This document is the brief for the implementing model. Decisions marked **Decided** came from the owner's questionnaire and are not open. Where a section says "implementer's call", choose and move on.

## 1. Decisions from the questionnaire

| # | Topic | Decided |
|---|---|---|
| 1 | Platform | Installable web app (PWA), works offline |
| 2 | Shiny (owner's image database) | Stubbed in v1 behind an interface, with a persistent outbox so nothing is lost before it is wired |
| 3 | Archive | Local-first, synced across devices |
| 4 | Page model | Fixed-size pages, with presets, resize and crop |
| 5 | Layers | Simple stack, tucked away; default feels like one sheet |
| 6 | Input priority | 1. mouse and trackpad, 2. stylus pressure, 3. touch (usable, later phase) |
| 7 | Line quality | Per brush: some hard aliased pixels, some antialiased ink |
| 8 | Shapes | Both hold-to-snap and dedicated shape tools with snapping guides |
| 9 | Fun | "Tactile machine": every key clicks, short effects on big actions, occasional surprises, global mute and intensity dial |
| 10 | UI | Dark chassis with cream keys: layout of reference 1, keycaps of reference 2 |

## 2. Principles

1. **The stroke is sacred.** Nothing the UI does may delay ink. If a feature costs input latency, the feature loses.
2. **Fast by default, deep on demand.** Everything needed for a quick doodle is visible and one click or one key away. Everything else is one level down, never two.
3. **It is a machine, not a website.** Keys, readouts, detents. No cards, modals-as-pages, or onboarding.
4. **Built for one person.** Opinionated and odd is fine. Every flourish gets a setting so it can be tuned later.

## 3. Stack

- **Vite + TypeScript (strict)**, **SolidJS** for the chrome. Fine-grained updates suit a panel full of sliders and readouts. If the implementer hits real friction with Solid, Preact with signals is the fallback; do not use a virtual-DOM framework without signals.
- **Canvas 2D** engine with `OffscreenCanvas`, no framework inside it. WebGL is not needed at these page sizes and makes aliased brushes, fill and undo harder. Keep the compositor behind a small interface so it can be swapped later.
- **IndexedDB** via `idb` for local storage. Layer bitmaps stored as PNG blobs.
- **Web Audio** for all sound, synthesised at runtime. No sample files.
- **Workbox** (via `vite-plugin-pwa`) for offline and install.
- **Supabase** for sync: magic-link auth, Postgres for page metadata, Storage for blobs, row-level security scoped to the owner. Only `sync/supabase.ts` may import it.
- **Vitest** for logic, **Playwright** for stroke replay and performance checks.

Suggested layout:

```
src/
  engine/     page, layers, compositor, viewport, history, input, smoothing
  brushes/    brush definitions and stamp generation
  tools/      brush, eraser, fill, picker, shapes, select, text, hand
  snap/       guides, snapping, quick-shape recognition
  color/      palettes, conversions, picker model
  store/      IndexedDB, autosave, thumbnails
  sync/       SyncAdapter interface, supabase adapter
  export/     ExportTarget interface, png, shiny stub + outbox
  fx/         audio synth, visual effects, intensity settings
  ui/         chassis, keys, readouts, panels, icons
```

The engine exposes a plain imperative API and an event emitter. The UI subscribes; the engine never imports from `ui/`.

## 4. Engine

### Page and compositing
- A page has a pixel size (default 2400 × 1600; presets for square, 16:9, A-series portrait, "this window"), a background colour, and 1 to 16 layers. Hard cap 8192 px per side.
- Each layer is an `OffscreenCanvas` at page size. One visible display canvas at page resolution, moved with a CSS transform for pan, zoom and rotate so navigation costs no repaint. `image-rendering: pixelated` above 100% zoom, with an optional pixel grid above 800%.
- At stroke start, cache two composites: everything below the active layer and everything above it. During the stroke, redraw only the dirty rectangle: below-cache, active layer, live stroke buffer, above-cache.
- The live stroke goes to a scratch buffer at full alpha and is composited at brush opacity, so a stroke never darkens where it overlaps itself.

### Input
- Pointer Events only. `setPointerCapture`, `touch-action: none`, `getCoalescedEvents()` for every move, `pointerrawupdate` where available. Request the context with `desynchronized: true`.
- Stamp in the event handler into the scratch buffer; present in `requestAnimationFrame`.
- Left button paints with the primary colour, right button with the secondary (MS Paint behaviour). Suppress the context menu on the canvas.
- Navigation: two-finger scroll pans, pinch (wheel with `ctrlKey`) zooms about the cursor, Space-drag and middle-drag pan, Cmd/Ctrl +, −, 0, 1. A setting chooses whether a plain mouse wheel pans or zooms.
- Mouse and trackpad report no pressure, so each pressure-aware brush has a "simulated pressure" option driven by speed, with taper on start and end.
- Stylus: pressure and tilt mapped per brush with a curve. Touch: phase 9.

### Smoothing
Two algorithms behind one on/off switch and one 0–100 intensity:
- **Stabiliser**: weighted moving average over recent points, with catch-up so the line reaches the cursor on release (Procreate StreamLine feel).
- **String**: the brush is dragged on a string of adjustable length and only moves when the string is taut (Lazy Nezumi pulled-string feel). Draw the string and brush tip while active.

`S` toggles, `Shift+S` switches algorithm, and dragging on the smoothing readout scrubs intensity. Smoothing state is remembered per brush.

### Brushes
Stamp-based, spacing as a fraction of size, sub-pixel placement for antialiased brushes and integer placement for aliased ones. Aliased stamps are precomputed 1-bit masks drawn with smoothing disabled.

| Brush | Edge | Notes |
|---|---|---|
| Pixel | aliased | 1 px upward, the MS Paint pencil; pixel-perfect mode removes corner doubles |
| Marker | antialiased | hard round, constant width |
| Ink | antialiased | width follows pressure or simulated pressure, tapered ends |
| Flat nib | antialiased | angled ellipse, calligraphic |
| Chalk | antialiased | grain texture, builds up |
| Airbrush | antialiased | soft falloff, flow builds while held |
| Spray can | aliased | random dots in a radius, MS Paint spray |
| Eraser | either | toggles hard or soft; erases to transparency |

Each brush is a plain data object, so adding one is a file, not a refactor. Per-brush settings: size, opacity, spacing, pressure curve, smoothing.

**Size**: a slider, a row of preset keys (1, 2, 4, 8, 16, 32, 64, editable), `[` and `]` to step, and Alt+right-drag (or a held key plus drag) to scrub with a live ring preview at the cursor. The cursor always shows the true brush outline.

### Fill, picker, selection
- **Fill**: scanline flood fill on `ImageData` in a worker, tolerance 0–255, contiguous or global, sample current layer or all layers. For antialiased line art, grow the filled region one pixel under the edge so no halo remains.
- **Eyedropper**: `I`, or hold Alt with any paint tool. Magnified loupe with the hex value. Left click sets primary, right click secondary.
- **Selection**: rectangle and lasso; move, scale, rotate, flip; copy, cut, paste, including images pasted from the system clipboard and dropped files. Crop to selection. Resize the page from edge handles or by number.
- **Text**: basic single-style text box that rasterises on commit. Low priority within its phase.

### History
- Tile-based undo (256 px tiles): store before and after tiles for the dirty region of each action. Budget by memory (about 300 MB), not by count. Layer operations and page resizes are also undoable.
- History is per session and not persisted.

## 5. Colour

- A palette grid of square keys is always on the panel, two rows minimum, laid out like the MS Paint colour box. Click sets primary, right-click sets secondary. `X` swaps, `D` resets to black and white.
- **Palettes**: several ship built in (a faithful classic-Paint set, a wide general set, a greyscale ramp, two or three characterful limited sets). `,` and `.` cycle palettes. Create, duplicate, rename, reorder. Import `.hex`, `.gpl` and pasted hex lists.
- **Editing a swatch must take one gesture**: Shift-click a key stores the current colour into it; dragging the current-colour chip onto a key does the same. Edits apply to a personal copy of a built-in palette, with a reset.
- **Recent colours**: an automatic row of the last 12 used.
- **Picker**: permanently docked, never a popup. Saturation/value square, hue strip, hex field, and HSV and RGB numeric fields that scrub on drag.

## 6. Shapes and snapping

- **Tools**: line, rectangle, ellipse, polygon, arrow. Outline, filled, or both. Shift constrains (square, circle, 15° steps), Alt draws from centre.
- **Shapes draw with the current brush**, so a pixel brush gives a crisp rectangle and chalk gives a chalky one.
- **Live until committed**: after the drag the shape keeps handles for move, resize, rotate and corner radius. Enter, or starting anything else, commits it to pixels.
- **Snapping** (Figma-style): page edges, page centre, thirds, and the bounds, centres and edges of shapes placed earlier on this page. The page keeps a lightweight list of committed shape geometry purely for snapping. Show red guide lines and a distance readout while snapped. Hold Cmd/Ctrl to suspend snapping. Draggable ruler guides are a later addition.
- **Hold-to-snap** (Procreate QuickShape): at the end of a freehand stroke, keep the button down and hold still for about 400 ms. The stroke is recognised as a line, arc, ellipse, rectangle, triangle or polyline and replaced with the clean version. Keep dragging to scale and rotate it; Shift regularises it (circle, square, snapped angle). It then becomes a normal live shape. The hold delay is adjustable and the feature can be switched off.

## 7. Layers

Collapsed to a small indicator by default. Expanded: add, delete, duplicate, hide, reorder by drag, opacity, merge down, clear. No blend modes, groups or masks in v1. A new page starts with one layer over a background colour.

## 8. Archive, autosave, sync, Shiny

### Local
- Every page saves itself. After each committed action, a debounced save (about 1.5 s idle) writes changed layers as PNG blobs, a manifest and a thumbnail to IndexedDB. Encoding runs off the main thread. Also save on `visibilitychange` and before unload.
- A save readout on the panel shows state: saved, saving, queued for sync.
- **Archive view**: grid of every page as a thumbnail, newest first, with date and size. Open, duplicate, rename, delete (to a bin that empties after 30 days), multi-select export. Opening the app lands on a fresh blank page; the previous page is one key away.
- Export: PNG (flattened, with or without background), copy to clipboard, and whole-library backup as a zip.

### Sync
- Local is always the source of truth for the session; sync runs in the background and never blocks drawing.
- `SyncAdapter` interface: `push(page)`, `pull(since)`, `delete(id)`. A page carries a revision counter and `updatedAt`. Newer revision wins; if both sides changed since the last common revision, keep both and mark one as a conflicted copy. Deletions are tombstones.
- Only changed layer blobs upload. Retry with backoff, resume when back online.
- The app must be fully usable signed out and with sync unconfigured.

### Shiny stub
- `ExportTarget` interface: `send({ png, thumb, meta })` returning a remote id. `meta` includes page id, title, timestamps, dimensions and palette.
- `ShinyStub` implements it by writing to a persistent **outbox** table in IndexedDB. A setting "send to Shiny automatically" (on page close, or on demand with Cmd/Ctrl+S) is live in v1 and fills the outbox.
- When the real target is written, the outbox flushes and nothing drawn in the meantime is missing. Document in the README exactly what the real adapter must implement.

## 9. Interface

### Direction
Reference 1 supplies the layout language: a near-black instrument panel, key clusters, thin schematic traces, red dotted readouts, most keys unlit and a few lit. Reference 2 supplies the keys: chunky cream caps with small radii, stamped pictograms, tiny printed legends, a few caps in colour.

### Layout
- The canvas takes most of the window, framed as the panel's screen with a thin bezel.
- **Left**: tool keys in a two-column cluster, brush keys beneath.
- **Bottom**: palette keys, recent colours, primary/secondary chips, size preset keys and size slider.
- **Right**: colour picker, smoothing control, layer indicator.
- **Top strip**: page title, readouts (zoom, cursor position, brush size, save state), archive key.
- `Tab` hides all chrome. Panels collapse individually. Minimum supported window 1024 × 640; below that the right cluster folds into the bottom.

### Tokens (starting values, tune by eye against the references)

| Role | Value |
|---|---|
| Chassis | `#0D0C0A` |
| Panel line / trace | `#3B372F` |
| Unlit key | `#4A443A` |
| Lit key (cream) | `#ECE6CC` |
| Key legend on cream | `#16140F` |
| Live red | `#E3241B` |
| Readout teal (screen only) | `#7CC7B6` |
| Cap accents | ochre `#C7A25A`, mint `#62BD8B`, brick `#C4524B`, slate `#2D3237` |

Red means live or destructive and appears on at most two controls at once. Teal appears only inside readout displays.

### Keys
- One `Key` component for everything pressable. States: unlit, lit (active), pressed (cap drops 2 px, shadow shortens), disabled. Hard-edged shadows, no blur glows.
- Radius 3–5 px. Legends are 9–10 px uppercase with wide tracking.
- **Icons are drawn for this app**: a small set of geometric pictograms on a 16 px grid, 1.5 px strokes, in the slightly cryptic spirit of the references. Do not use an icon library.
- Sliders are faders with a cap and tick marks. Numeric values scrub by dragging.

### Type
- **TASA Orbiter** (Local Remote, for the Taiwan Space Agency; SIL OFL): a Swiss-style grotesque with ink traps, designed for an aerospace identity, which suits an instrument panel. Use it for all interface text.
- **Departure Mono** (Helena Zhang; SIL OFL) for numeric readouts only.
- Self-host both as WOFF2 so the app works offline; confirm each `OFL.txt` when vendoring. If TASA Orbiter renders poorly at 9–10 px, fall back to **Aspekta** or **Martian Grotesk**, not to a common default.

### Avoid
Purple or blue gradients, glass blur, soft drop-shadow cards, pill buttons, emoji, sparkle or wand icons, confetti, mascots, Inter, Space Grotesk, DM Sans, Geist, serif-plus-terracotta editorial styling, centred empty states with a friendly sentence, toast notifications for routine events, and tooltips that explain the obvious.

## 10. Sound and effects

All sound is synthesised. One `fx` module owns an intensity setting (0 off, 1 quiet, 2 default, 3 loud) and a separate mute (`Shift+M`). Honour `prefers-reduced-motion` for visuals. Nothing here may run during a stroke on the main thread in a way that costs a frame.

**Sound**
- Key press: short filtered noise click with a low thump; pitch varies slightly by cluster so tools, colours and sizes sound like different parts of the machine. Separate, softer release.
- Size presets and slider: detent ticks pitched by size.
- Fill: a blip that rises with the area filled.
- Undo and redo: a short tape scrub, reversed for redo.
- Palette switch: a cartridge clunk.
- Save: a single relay tick.
- Clear page: a CRT power-down.
- Optional brush noise that follows speed, off unless intensity is 3.

**Visual**
- Fill spreads from the click point over about 150 ms instead of appearing at once.
- Clear page collapses to a horizontal line, then a dot.
- Readouts flicker on change; the save lamp blinks on write.
- Shape snap gives the guide a brief pulse and a tick.
- Boot: on first load of the day, keys light in sequence over about 400 ms. Any input skips it.

**Surprises** (each individually switchable)
- A lifetime stroke odometer on the panel that rolls mechanically.
- An unlabeled key whose effect changes from day to day (mirror the view, invert the panel, play the page's colours as a chord).
- Archive thumbnails carry a small date stamp in the readout font, like a lab print.
- Rare, quiet reactions to milestones (hundredth page, a very long session) as a lamp or a readout message, never a popup.

## 11. Keyboard

| Key | Action |
|---|---|
| `B` `E` `G` `I` | brush, eraser, fill, eyedropper |
| `M` `L` `V` `T` `H` | marquee, lasso, move, text, hand |
| `Shift+M` | mute |
| `U`, then `U` again | shape tool, cycle shape |
| `1`–`7` | size presets |
| `Shift+1`–`8` | brushes |
| `[` `]` | size down, up |
| `S`, `Shift+S` | smoothing on/off, switch algorithm |
| `X`, `D` | swap colours, reset colours |
| `,` `.` | previous, next palette |
| `Alt` (hold) | eyedropper |
| `Space` (hold) | pan |
| `Tab` | hide chrome |
| `N` | new page |
| `A` | archive |
| `Cmd/Ctrl+Z`, `Shift+Cmd/Ctrl+Z` | undo, redo |
| `Cmd/Ctrl+S` | save now and send to Shiny |

All bindings live in one table and are remappable in settings.

## 12. Performance budget

- Pointer event to pixels on screen: within one frame at 120 Hz on a 2400 × 1600 page with a 64 px brush. No dropped frames in a 10-second scribble on a mid-range laptop.
- No framework work, layout or garbage-heavy allocation during a stroke. Pool point and tile objects.
- Cold load to drawable canvas under 1 s on a repeat visit (service worker cache); under 200 KB of JavaScript gzipped before sync code, which loads lazily.
- Autosave never causes a visible hitch.
- A Playwright test replays recorded strokes and fails if frame time regresses.

## 13. Phases

Each phase ends in something the owner can open and draw in. Do not start a phase until the previous one meets its check.

**0. Chassis.** Project scaffold, tokens, fonts, `Key` component, icon set, static panel layout with a blank canvas. *Check: side by side with the references, it reads as the same family.*

**1. Ink.** Page, viewport, input pipeline, compositor, Pixel and Marker brushes, eraser, undo/redo, primary/secondary colour, pan and zoom. *Check: meets the performance budget; drawing with a trackpad feels immediate.*

**2. Brushes and smoothing.** Remaining brushes, size slider, preset keys and scrub, both smoothing algorithms, simulated pressure, brush cursor. *Check: toggling and adjusting smoothing mid-session takes one key or one drag.*

**3. Colour.** Palette grid, palette switching and editing, recent colours, docked picker, eyedropper with loupe, fill with tolerance. *Check: replacing a swatch takes one gesture; fill leaves no halo on antialiased lines.*

**4. Shapes and selection.** Shape tools, live editing, snapping and guides, hold-to-snap, marquee and lasso, transform, clipboard, crop and resize, basic text. *Check: recognition tests pass on recorded strokes; snapping never fights the hand (Cmd/Ctrl suspends it).*

**5. Layers.** Stack, panel, undo integration.

**6. Archive.** IndexedDB store, autosave, thumbnails, archive view, bin, export, Shiny stub and outbox. *Check: kill the tab mid-drawing and reopen with at most the last 2 seconds missing.*

**7. Sound and effects.** `fx` module, all sounds and effects in section 10, intensity and mute, surprises. *Check: at intensity 0 the app is silent and still; at 2 no effect delays an action.*

**8. Install and sync.** PWA manifest, service worker, offline; Supabase adapter, sign-in, background sync, conflict copies. *Check: draw offline on one machine, reconnect, and see the page on another.*

**9. Stylus tuning, then touch.** Pressure curves and tilt; finger drawing, two-finger undo, compact layout.

## 14. Testing

- Unit: smoothing output, snapping, shape recognition, flood fill, palette parsing, sync merge rules, history memory accounting.
- Stroke fixtures: recorded pointer streams replayed against each brush with image snapshots.
- Performance: frame-time assertions on replayed strokes.
- Manual script per phase covering the check above, on mouse and on trackpad.

## 15. Needed from the owner

1. A name for the app (the repo can start as `draw`).
2. A Supabase project URL and anon key before phase 8, or a different backend preference.
3. What Shiny is and how it accepts images, whenever convenient; nothing blocks on it.
4. Where it should be hosted (any static host works).
