import { createEffect, createMemo, createSignal, For, Match, on, onMount, Show, Switch } from 'solid-js';
import { S, setS, U, setU, palette, sizeOwner, setSize, noteColor, flash } from '../state';
import { BRUSHES, BRUSH_ORDER } from '../brushes/brushes';
import type { ToolId } from '../engine/types';
import { luma } from '../color/color';
import { Key, Fader, Readout, Lamp, Odometer, Silk, Scrub } from './controls';
import { Icon } from './icons';
import { ColorPicker } from './ColorPicker';
import { actions, chooseTool, chooseBrush, clearPage, engine, initEngine, mystery, newPage, openLastPage, renamePage, setPalette, flipLive, copy, bindKeys } from './actions';
import { Archive } from './Archive';
import { Settings } from './Settings';
import { PagePanel } from './PagePanel';
import { LayersPanel } from './LayersPanel';
import { PaletteMenu } from './PaletteMenu';
import { sfx } from '../fx/audio';
import { exportPng, copyPng } from '../export/export';
import type { ShapeKind } from '../snap/shape';

const TOOLS: { id: ToolId; icon: string; key: string }[] = [
  { id: 'brush', icon: 'brush', key: 'B' },
  { id: 'eraser', icon: 'eraser', key: 'E' },
  { id: 'fill', icon: 'fill', key: 'G' },
  { id: 'picker', icon: 'picker', key: 'I' },
  { id: 'shape', icon: 'shape', key: 'U' },
  { id: 'text', icon: 'text', key: 'T' },
  { id: 'marquee', icon: 'marquee', key: 'M' },
  { id: 'lasso', icon: 'lasso', key: 'L' },
  { id: 'move', icon: 'move', key: 'V' },
  { id: 'hand', icon: 'hand', key: 'H' },
];

const pct = (z: number) => (z >= 10 ? Math.round(z * 100) : Math.round(z * 1000) / 10) + '%';

export function App() {
  let stage!: HTMLDivElement;
  const [pickTarget, setPickTarget] = createSignal<'primary' | 'secondary'>('primary');

  onMount(async () => {
    await initEngine(stage);
    const insets = () => {
      const cs = getComputedStyle(document.querySelector('.chassis')!);
      const px = (n: string) => parseFloat(cs.getPropertyValue(n)) || 0;
      engine.insets = U.chrome ? { t: px('--top-h'), l: px('--left-w'), r: px('--right-w'), b: px('--bottom-h') } : { t: 0, l: 0, r: 0, b: 0 };
    };
    insets();
    engine.fit();
    window.addEventListener('resize', insets);
    createEffect(on(() => U.chrome, () => requestAnimationFrame(insets), { defer: true }));
    bindKeys();
    sfx.intensity = S.prefs.fxIntensity;
    sfx.muted = S.prefs.muted;
    // boot sequence once per day
    const today = new Date().toDateString();
    let last = '';
    try {
      last = localStorage.getItem('sketch.boot') ?? '';
      localStorage.setItem('sketch.boot', today);
    } catch {}
    if (S.prefs.surprises.boot && S.prefs.motion && last !== today) {
      setU('booting', true);
      setTimeout(() => setU('booting', false), 900);
    }
    const skip = () => setU('booting', false);
    window.addEventListener('pointerdown', skip, { once: true });
    // a live shape picks up colour, brush, size and fill-mode changes as they happen
    createEffect(
      on(
        () => [S.primary, S.secondary, S.brush, S.brushes[S.brush].size, S.brushes[S.brush].opacity, S.eraser.size, S.shape.mode],
        () => engine.live?.kind === 'shape' && engine.refreshLive(),
        { defer: true },
      ),
    );
  });

  return (
    <div
      class="chassis"
      classList={{ 'no-chrome': !U.chrome, booting: U.booting, inverted: U.inverted, 'right-closed': !U.rightOpen }}
      onPointerDown={() => sfx.wake()}
    >
      <Show when={U.chrome}>
        <TopStrip />
        <LeftCluster />
      </Show>

      <div class="well">
        <div class="bezel">
          <div class="stage" classList={{ mirror: U.mirror }} ref={stage} tabIndex={-1} />
          <Show when={U.layersOpen}>
            <LayersPanel />
          </Show>
          <Show when={!U.chrome}>
            <div class="chrome-hint" onClick={actions['chrome.toggle']}>
              TAB
            </div>
          </Show>
        </div>
      </div>

      <Show when={U.chrome}>
        <BottomStrip />
        <RightCluster pickTarget={pickTarget()} setPickTarget={setPickTarget} />
      </Show>

      <Switch>
        <Match when={U.view === 'archive'}>
          <Archive />
        </Match>
        <Match when={U.view === 'settings'}>
          <Settings />
        </Match>
        <Match when={U.view === 'page'}>
          <PagePanel />
        </Match>
      </Switch>
    </div>
  );
}

// ---------------------------------------------------------------- top

function TopStrip() {
  const [editing, setEditing] = createSignal(false);
  const saveLabel = () => ({ idle: 'NEW', pending: 'WAIT', saving: 'WRITE', saved: 'SAVED', error: 'ERROR' })[U.save];
  return (
    <header class="top floating">
      <div class="mark">
        <span class="mark-word">sketch</span>
        <span class="mark-serial">MK·1</span>
      </div>
      <div class="title-slot">
        <Show
          when={editing()}
          fallback={
            <span class="page-title" onDblClick={() => setEditing(true)} title="Double-click to rename">
              {U.title}
            </span>
          }
        >
          <input
            class="page-title-input"
            value={U.title}
            ref={(el) => requestAnimationFrame(() => el.select())}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
            }}
            onBlur={(e) => {
              renamePage(e.currentTarget.value.trim() || U.title);
              setEditing(false);
            }}
          />
        </Show>
        <span class="page-dims">
          {U.pageW}×{U.pageH}
        </span>
      </div>
      <div class="screen top-screen">
        <Show when={U.message} fallback={<Readout label="ZOOM" value={pct(U.zoom)} width="5ch" />}>
          <span class="readout msg" classList={{ warn: U.messageKind === 'warn' }}>
            <span class="readout-val flick">{U.message}</span>
          </span>
        </Show>
        <Readout label="X" still value={U.cursor.inside ? String(U.cursor.x).padStart(4, '0') : '----'} width="4ch" />
        <Readout label="Y" still value={U.cursor.inside ? String(U.cursor.y).padStart(4, '0') : '----'} width="4ch" />
        <Readout label="SZ" value={String(sizeOwner().size).padStart(3, '0')} width="3ch" />
        <span class="save-slot" title={`Autosave: ${U.save}`}>
          <Lamp on={U.save === 'saving' || U.save === 'saved'} color={U.save === 'error' ? 'red' : U.save === 'pending' ? 'amber' : 'teal'} blink={U.save === 'saved' ? Date.now() : 0} />
          <span class="readout-label">{saveLabel()}</span>
        </span>
        <Show when={S.prefs.surprises.odometer}>
          <Odometer value={U.strokes} />
        </Show>
      </div>
      <div class="top-keys">
        <Key icon="undo" print="⌘Z" small disabled={!U.canUndo} onPress={() => engine.undo()} title="Undo" />
        <Key icon="redo" print="⇧⌘Z" small disabled={!U.canRedo} onPress={() => engine.redo()} title="Redo" />
        <span class="gap" />
        <Key icon="new" print="N" small onPress={() => newPage()} title="New page" cluster="panel" />
        <Key icon="chevL" print="" small onPress={() => openLastPage()} title="Previous page" cluster="panel" />
        <Key icon="archive" print="A" small lit={U.view === 'archive'} onPress={actions['view.archive']} title="Archive" cluster="panel" />
        <Key icon="page" small lit={U.view === 'page'} onPress={() => setU('view', U.view === 'page' ? 'draw' : 'page')} title="Page size" cluster="panel" />
        <Key icon="export" small onPress={() => exportPng(engine.page)} onAlt={() => copyPng(engine.page).then((ok) => flash(ok ? 'PAGE COPIED' : 'COPY FAILED'))} title="Export PNG (right-click: copy)" cluster="panel" />
        <Key icon="settings" small lit={U.view === 'settings'} onPress={() => setU('view', U.view === 'settings' ? 'draw' : 'settings')} title="Settings" cluster="panel" />
      </div>
    </header>
  );
}

// ---------------------------------------------------------------- left

function LeftCluster() {
  return (
    <aside class="left floating">
      <Silk>TOOL</Silk>
      <div class="tool-grid">
        <For each={TOOLS}>
          {(t) => <Key icon={t.icon} print={t.key} lit={S.tool === t.id} onPress={() => chooseTool(t.id)} title={t.id} cluster="tool" />}
        </For>
      </div>
      <Silk>BRUSH</Silk>
      <div class="brush-grid">
        <For each={BRUSH_ORDER}>
          {(id, i) => (
            <Key
              icon={'b_' + id}
              legend={BRUSHES[id].name}
              print={String(i() + 1)}
              lit={S.brush === id && S.tool !== 'eraser'}
              onPress={() => chooseBrush(i())}
              cluster="brush"
              class="brush-key"
            />
          )}
        </For>
        <Key class="brush-key mystery" cap="dim" onPress={() => mystery()} title="" cluster="panel">
          <span class="mystery-dot" />
        </Key>
      </div>
      <div class="left-foot">
        <Key small icon="trash" cap="red" onPress={() => clearPage()} title="Clear page" cluster="panel" />
        <Key small icon={S.prefs.muted ? 'mute' : 'sound'} onPress={actions.mute} title="Mute (Shift+M)" cluster="panel" />
        <Key small icon="grid" lit={S.prefs.pixelGrid} onPress={actions['grid.toggle']} title="Pixel grid" cluster="panel" />
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------- bottom

function BottomStrip() {
  const [menu, setMenu] = createSignal(false);
  const [dragOver, setDragOver] = createSignal(-1);
  const pal = () => palette();
  const setSwatch = (i: number, hex: string) => {
    setS('palettes', S.paletteIndex, 'colors', i, hex);
    sfx.press('color');
    flash('SWATCH ' + String(i + 1).padStart(2, '0'));
  };
  const pick = (hex: string, which: 'primary' | 'secondary') => {
    setS(which, hex);
    noteColor(hex);
    engine.refreshLive();
  };
  return (
    <footer class="bottom floating">
      <div class="chips">
        <div
          class="chip chip-secondary"
          style={{ background: S.secondary }}
          draggable={true}
          onDragStart={(e) => e.dataTransfer!.setData('text/x-color', S.secondary)}
          onPointerDown={() => sfx.press('color')}
          title="Secondary (right click)"
        />
        <div
          class="chip chip-primary"
          style={{ background: S.primary }}
          draggable={true}
          onDragStart={(e) => e.dataTransfer!.setData('text/x-color', S.primary)}
          onPointerDown={() => sfx.press('color')}
          title="Primary — drag onto a swatch to store it"
        />
        <button class="chip-swap" onClick={actions['color.swap']} title="Swap (X)">
          <Icon name="swap" size={12} />
        </button>
        <button class="chip-reset" onClick={actions['color.reset']} title="Reset (D)">
          <Icon name="reset" size={10} />
        </button>
      </div>

      <div class="palette-block">
        <div class="palette-head">
          <button class="pal-step" onClick={() => setPalette(S.paletteIndex - 1)} title="Previous palette (,)">
            <Icon name="chevL" size={12} />
          </button>
          <button class="pal-name" onClick={() => setMenu(!menu())}>
            {pal().name}
          </button>
          <button class="pal-step" onClick={() => setPalette(S.paletteIndex + 1)} title="Next palette (.)">
            <Icon name="chevR" size={12} />
          </button>
          <span class="pal-count">
            {S.paletteIndex + 1}/{S.palettes.length}
          </span>
        </div>
        <div class="palette-grid" style={{ '--cols': Math.ceil(pal().colors.length / 2) }}>
          <For each={pal().colors}>
            {(c, i) => (
              <button
                class="swatch"
                classList={{ on: c === S.primary, on2: c === S.secondary, over: dragOver() === i() }}
                style={{ background: c, '--legend': luma(c) > 0.55 ? '#16140F' : '#ECE6CC' }}
                onPointerDown={(e) => {
                  sfx.wake();
                  if (e.shiftKey) return setSwatch(i(), e.button === 2 ? S.secondary : S.primary);
                  sfx.press('color');
                  pick(c, e.button === 2 ? 'secondary' : 'primary');
                }}
                onContextMenu={(e) => e.preventDefault()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(i());
                }}
                onDragLeave={() => setDragOver(-1)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(-1);
                  const hex = e.dataTransfer?.getData('text/x-color');
                  if (hex) setSwatch(i(), hex);
                }}
                title={c}
              />
            )}
          </For>
        </div>
        <Show when={menu()}>
          <PaletteMenu onClose={() => setMenu(false)} />
        </Show>
      </div>

      <div class="recent-block">
        <Silk>RECENT</Silk>
        <div class="recent-grid">
          <For each={Array.from({ length: 12 }, (_, i) => S.recent[i])}>
            {(c) => (
              <button
                class="swatch small"
                classList={{ empty: !c }}
                style={{ background: c ?? 'transparent' }}
                disabled={!c}
                onPointerDown={(e) => c && (sfx.press('color'), pick(c, e.button === 2 ? 'secondary' : 'primary'))}
                onContextMenu={(e) => e.preventDefault()}
                title={c}
              />
            )}
          </For>
        </div>
      </div>

      <div class="size-block">
        <div class="size-presets">
          <For each={S.sizePresets}>
            {(n, i) => (
              <Key
                small
                class="size-key"
                lit={sizeOwner().size === n}
                print={String(i() + 1)}
                onPress={() => {
                  setSize(n);
                  sfx.detent(n);
                  engine.refreshLive();
                  engine.requestOverlay();
                }}
                onAlt={() => {
                  setS('sizePresets', i(), sizeOwner().size);
                  flash('PRESET ' + (i() + 1) + ' = ' + sizeOwner().size);
                }}
                cluster="size"
                title="Right-click: store current size"
              >
                <span class="size-dot" style={{ width: Math.min(14, Math.max(2, Math.sqrt(n) * 1.8)) + 'px', height: Math.min(14, Math.max(2, Math.sqrt(n) * 1.8)) + 'px' }} />
                <span class="size-num">{n}</span>
              </Key>
            )}
          </For>
        </div>
        <div class="size-fader-row">
          <Fader
            value={sizeOwner().size}
            min={1}
            max={500}
            log
            ticks={20}
            detents={S.sizePresets}
            onChange={(v) => {
              setSize(v);
              engine.requestOverlay();
            }}
            onCommit={() => engine.refreshLive()}
          />
          <Scrub value={sizeOwner().size} min={1} max={500} onChange={(v) => setSize(v)} onCommit={() => engine.refreshLive()} class="size-scrub" />
        </div>
      </div>
    </footer>
  );
}

// ---------------------------------------------------------------- right

function RightCluster(props: { pickTarget: 'primary' | 'secondary'; setPickTarget: (t: 'primary' | 'secondary') => void }) {
  const owner = () => sizeOwner();
  const setOwner = (k: 'smoothing' | 'smoothAmount' | 'opacity' | 'simPressure', v: any) => {
    if (S.tool === 'eraser') setS('eraser', k, v);
    else setS('brushes', S.brush, k, v);
  };
  const shapeKinds: { k: ShapeKind; icon: string }[] = [
    { k: 'rect', icon: 'rect' },
    { k: 'ellipse', icon: 'ellipse' },
    { k: 'line', icon: 'line' },
    { k: 'arrow', icon: 'arrow' },
    { k: 'poly', icon: 'poly' },
  ];
  const layerLabel = createMemo(() => `${String(U.activeLayer + 1).padStart(2, '0')}/${String(U.layers.length).padStart(2, '0')}`);
  return (
    <aside class="right floating">
      <div class="right-head">
        <Silk>COLOUR</Silk>
        <div class="pick-target">
          <button classList={{ on: props.pickTarget === 'primary' }} onClick={() => props.setPickTarget('primary')} style={{ background: S.primary }} title="Edit primary" />
          <button classList={{ on: props.pickTarget === 'secondary' }} onClick={() => props.setPickTarget('secondary')} style={{ background: S.secondary }} title="Edit secondary" />
        </div>
      </div>
      <ColorPicker target={props.pickTarget} />

      <Silk>SMOOTH</Silk>
      <div class="row smooth-row">
        <Key small legend={owner().smoothing ? 'ON' : 'OFF'} cap={owner().smoothing ? 'red' : undefined} print="S" onPress={actions['smooth.toggle']} cluster="panel" />
        <Key small icon="stab" lit={S.smoothMode === 'stabilizer'} onPress={() => setS('smoothMode', 'stabilizer')} title="Stabiliser" cluster="panel" />
        <Key small icon="string" lit={S.smoothMode === 'string'} onPress={() => setS('smoothMode', 'string')} title="Pulled string" cluster="panel" />
        <Scrub value={owner().smoothAmount} min={0} max={100} onChange={(v) => setOwner('smoothAmount', v)} class="smooth-scrub" />
      </div>
      <Fader value={owner().smoothAmount} min={0} max={100} ticks={10} onChange={(v) => setOwner('smoothAmount', Math.round(v))} class={owner().smoothing ? '' : 'dimmed'} />

      <Silk>SNAP</Silk>
      <div class="row smooth-row">
        <Key small legend={S.prefs.quickShape ? 'ON' : 'OFF'} cap={S.prefs.quickShape ? 'red' : undefined} onPress={() => setS('prefs', 'quickShape', !S.prefs.quickShape)} title="Hold at the end of a stroke to snap it to a clean shape" cluster="panel" />
        <span class="opt-label">HOLD</span>
        <Scrub value={S.prefs.holdMs} min={200} max={2500} step={50} suffix="MS" onChange={(v) => setS('prefs', 'holdMs', v)} class="smooth-scrub" />
      </div>
      <Fader value={S.prefs.holdMs} min={200} max={2500} ticks={10} onChange={(v) => setS('prefs', 'holdMs', Math.round(v / 50) * 50)} class={S.prefs.quickShape ? '' : 'dimmed'} />

      <Silk>{toolLabel(S.tool)}</Silk>
      <div class="tool-opts">
        <Switch>
          <Match when={S.tool === 'brush' || S.tool === 'eraser' || S.tool === 'shape' || S.tool === 'text'}>
            <div class="row">
              <span class="opt-label">OPACITY</span>
              <Fader value={owner().opacity * 100} min={1} max={100} ticks={10} onChange={(v) => setOwner('opacity', Math.round(v) / 100)} onCommit={() => engine.refreshLive()} />
              <Scrub value={Math.round(owner().opacity * 100)} min={1} max={100} onChange={(v) => setOwner('opacity', v / 100)} suffix="%" class="opt-scrub" />
            </div>
            <Show when={S.tool === 'eraser'}>
              <div class="row">
                <Key small icon="hard" legend="HARD" lit={S.eraser.hard} onPress={() => setS('eraser', 'hard', true)} cluster="panel" />
                <Key small icon="soft" legend="SOFT" lit={!S.eraser.hard} onPress={() => setS('eraser', 'hard', false)} cluster="panel" />
              </div>
            </Show>
            <Show when={S.tool === 'brush' && BRUSHES[S.brush].canDrip}>
              <div class="row">
                <Key small legend={'DRIPS ' + (owner().drips ? 'ON' : 'OFF')} wide lit={owner().drips} onPress={() => setS('brushes', S.brush, 'drips', !owner().drips)} title="Paint runs where the brush lingers" cluster="panel" />
              </div>
            </Show>
            <Show when={S.tool === 'brush' && BRUSHES[S.brush].sizePressure}>
              <div class="row">
                <Key small icon="pressure" legend="SIM PRESSURE" wide lit={owner().simPressure} onPress={() => setOwner('simPressure', !owner().simPressure)} cluster="panel" />
              </div>
            </Show>
            <Show when={S.tool === 'shape'}>
              <div class="row">
                <For each={shapeKinds}>
                  {(s) => (
                    <Key
                      small
                      icon={s.icon}
                      lit={S.shape.kind === s.k}
                      onPress={() => {
                        setS('shape', 'kind', s.k);
                      }}
                      cluster="panel"
                    />
                  )}
                </For>
              </div>
              <div class="row">
                <Key small icon="outline" lit={S.shape.mode === 'outline'} onPress={() => (setS('shape', 'mode', 'outline'), engine.refreshLive())} title="Outline" cluster="panel" />
                <Key small icon="filled" lit={S.shape.mode === 'fill'} onPress={() => (setS('shape', 'mode', 'fill'), engine.refreshLive())} title="Filled" cluster="panel" />
                <Key small icon="both" lit={S.shape.mode === 'both'} onPress={() => (setS('shape', 'mode', 'both'), engine.refreshLive())} title="Outline + secondary fill" cluster="panel" />
                <Show when={S.shape.kind === 'poly'}>
                  <Scrub label="N" value={S.shape.sides} min={3} max={12} onChange={(v) => setS('shape', 'sides', v)} class="opt-scrub" />
                </Show>
              </div>
            </Show>
          </Match>
          <Match when={S.tool === 'fill'}>
            <div class="row">
              <span class="opt-label">TOL</span>
              <Fader value={S.fill.tolerance} min={0} max={255} ticks={8} onChange={(v) => setS('fill', 'tolerance', Math.round(v))} />
              <Scrub value={S.fill.tolerance} min={0} max={255} onChange={(v) => setS('fill', 'tolerance', v)} class="opt-scrub" />
            </div>
            <div class="row">
              <Key small icon="contiguous" lit={S.fill.contiguous} onPress={() => setS('fill', 'contiguous', true)} title="Contiguous" cluster="panel" />
              <Key small icon="global" lit={!S.fill.contiguous} onPress={() => setS('fill', 'contiguous', false)} title="Global" cluster="panel" />
              <Key small icon="allLayers" legend="ALL" lit={S.fill.sampleAll} onPress={() => setS('fill', 'sampleAll', !S.fill.sampleAll)} title="Sample all layers" cluster="panel" />
            </div>
          </Match>
          <Match when={S.tool === 'marquee' || S.tool === 'lasso' || S.tool === 'move'}>
            <div class="row">
              <Key small icon="flipH" onPress={() => flipLive('x')} title="Flip horizontal (Shift+H)" cluster="panel" />
              <Key small icon="flipV" onPress={() => flipLive('y')} title="Flip vertical (Shift+V)" cluster="panel" />
              <Key small icon="crop" disabled={!U.selection} onPress={() => engine.cropToSelection()} title="Crop to selection" cluster="panel" />
              <Key small icon="copy" onPress={() => copy(false)} title="Copy" cluster="panel" />
            </div>
            <div class="row">
              <Key small legend="ALL" onPress={() => engine.selectAll()} cluster="panel" />
              <Key small legend="NONE" disabled={!U.selection} onPress={() => engine.deselect()} cluster="panel" />
              <Key small icon="check" disabled={!U.live} onPress={() => engine.commitLive()} title="Apply (Enter)" cluster="panel" />
            </div>
          </Match>
          <Match when={S.tool === 'picker'}>
            <div class="hint-line">LEFT → PRIMARY · RIGHT → SECONDARY</div>
          </Match>
          <Match when={S.tool === 'hand'}>
            <div class="row">
              <Key small legend="FIT" onPress={() => engine.fit()} cluster="panel" />
              <Key small legend="1:1" onPress={() => engine.actualSize()} cluster="panel" />
              <Key small icon="minus" onPress={() => engine.zoomStep(-1)} cluster="panel" />
              <Key small icon="plus" onPress={() => engine.zoomStep(1)} cluster="panel" />
            </div>
          </Match>
        </Switch>
        <Show when={U.live === 'shape' || (U.live === 'float' && S.tool !== 'marquee' && S.tool !== 'lasso' && S.tool !== 'move')}>
          <div class="row">
            <Key small icon="check" legend="APPLY" onPress={() => engine.commitLive()} cluster="panel" />
            <Key small icon="x" onPress={() => engine.cancelLive()} cluster="panel" />
          </div>
        </Show>
      </div>

      <div class="right-foot">
        <button class="layer-ind" classList={{ on: U.layersOpen }} onClick={() => (sfx.press('layer'), setU('layersOpen', !U.layersOpen))}>
          <Icon name="layers" />
          <span class="readout-label">LAYER</span>
          <span class="readout-val">{layerLabel()}</span>
        </button>
        <div class="fx-dial" title="Effects intensity">
          <span class="readout-label">FX</span>
          <For each={[0, 1, 2, 3]}>
            {(n) => (
              <button
                class="fx-step"
                classList={{ on: S.prefs.fxIntensity >= n && n > 0, cur: S.prefs.fxIntensity === n }}
                onClick={() => {
                  setS('prefs', 'fxIntensity', n);
                  sfx.intensity = n;
                  sfx.wake();
                  sfx.detent(4 << n);
                }}
              />
            )}
          </For>
        </div>
      </div>
    </aside>
  );
}

function toolLabel(t: ToolId) {
  return (
    {
      brush: 'BRUSH',
      eraser: 'ERASER',
      fill: 'FILL',
      picker: 'PICKER',
      shape: 'SHAPE',
      marquee: 'SELECT',
      lasso: 'LASSO',
      move: 'MOVE',
      text: 'TEXT',
      hand: 'VIEW',
    } as Record<ToolId, string>
  )[t];
}
