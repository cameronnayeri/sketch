# sketch

A drawing machine. Installable web app, works offline, built for drawing with a mouse or trackpad first.

Live at **https://cameronnayeri.github.io/sketch/** once GitHub Pages is enabled (see Deploy).

## Use

| Key | Action |
|---|---|
| `B` `E` `G` `I` | brush, eraser, fill, eyedropper |
| `U` (again to cycle) | shape tool: rect → ellipse → line → arrow → polygon |
| `M` `L` `V` `T` `H` | marquee, lasso, move, text, hand |
| `1`–`7` / `Shift+1`–`7` | size presets / brushes |
| `[` `]` | size down / up |
| `S` / `Shift+S` | smoothing on/off / stabiliser ↔ pulled string |
| `X` / `D` | swap / reset colours |
| `,` `.` | previous / next palette |
| `Alt` (hold) | eyedropper with loupe; `Alt`+right-drag scrubs brush size |
| `Space` (hold) | pan |
| `Tab` | hide the panel |
| `N` / `A` | new page / archive |
| `⌘/Ctrl Z`, `⇧⌘/Ctrl Z` | undo / redo |
| `⌘/Ctrl S` | save now and send to Shiny |
| `Shift+M` | mute |

All of these are remappable in Settings → Keys.

- **Left click paints with the primary colour, right click with the secondary.** Same for fill and shapes (outline = primary, fill = secondary in "both" mode).
- **Hold to snap:** finish a stroke and keep the button down for ~0.4 s. It becomes a clean line, arc, circle, ellipse, rectangle, triangle or polyline. Keep dragging to scale/rotate; Shift makes it regular. Release and it has handles until you press Enter or do something else.
- **Snapping:** shapes and moved selections snap to page edges, centre, thirds and earlier shapes. Hold ⌘/Ctrl to suspend.
- **Palettes:** Shift-click a swatch (or drag the colour chip onto it) to store the current colour. Click the palette name for new / duplicate / rename / reorder / import (.gpl, .hex, pasted hex).
- **Canvas size:** drag the small squares around the page edge to expand or crop it, like MS Paint. New space takes the paper colour; dragging the left or top edge keeps the drawing in place. Undoable.
- **Size presets:** right-click a preset key to store the current size in it.
- **Pages save themselves** about 1.5 s after you stop. The archive holds every page; binned pages empty after 30 days.
- The unlabeled key under the brushes does something different each day.

## Shiny

Shiny isn't connected yet. Every send (leaving a page, hiding the tab, `⌘S`) goes into a persistent IndexedDB **outbox**, so nothing is lost. To connect it, implement `ExportTarget` in `src/export/shiny.ts`:

```ts
interface ExportTarget {
  name: string;
  send(item: { png: Blob; thumb: Blob | null; meta: ShinyMeta }): Promise<string>; // returns a remote id
}
// meta: { pageId, title, createdAt, updatedAt, width, height, palette }
```

then call `setShinyTarget(new YourTarget())` at startup. That flushes the outbox in order.

## Sync across devices (optional)

Local-first; the app is fully usable without it.

1. Create a Supabase project. Run `docs/supabase.sql` in its SQL editor.
2. In Supabase → Authentication → URL Configuration, add the app URL to Redirect URLs.
3. In sketch → Settings → Sync, paste the project URL and anon key, enter your email, press SEND LINK, and open the link.

Sync pulls then pushes in the background, uploads only changed layers, and if both devices edited the same page it keeps both (one is marked CONFLICT). The Supabase adapter talks plain REST (`src/sync/supabase.ts`); the sync logic is tested against an in-memory server, but the adapter itself has not been run against a live project yet.

## Develop

```bash
npm install
```

```bash
npm run dev
```

```bash
npm test
```

```bash
npm run e2e
```

(`e2e` builds and drives the app in Chromium; set `PW_CHROMIUM=/path/to/chrome` to use an existing browser.)

## Deploy

`.github/workflows/deploy.yml` tests, builds and publishes to GitHub Pages on every push to `main`. One-time setup: repo **Settings → Pages → Source: GitHub Actions**. For another host, build with `BASE=/ npm run build` and serve `dist/`.

## Layout

```
src/engine   page, layers, compositor, viewport, history, smoothing, transform handles
src/brushes  brush definitions, stamping, stroke building (pressure, taper, pixel-perfect)
src/tools    brush/eraser, shapes, select/move, fill (+ worker), picker, text, hand
src/snap     shape model, hold-to-snap recognition, snapping guides
src/color    conversions, palettes
src/store    IndexedDB, autosave
src/sync     sync engine + Supabase adapter (lazy-loaded)
src/export   PNG, clipboard, zip, Shiny outbox
src/fx       synthesised sound
src/ui       panel, keys, picker, archive, settings
```

## Not done yet

- Touch (finger drawing works; pinch and two-finger undo don't) and stylus tilt.
- Canvas rotation, draggable ruler guides.

Type: TASA Orbiter (Local Remote) and Departure Mono (Helena Zhang), both SIL OFL.
