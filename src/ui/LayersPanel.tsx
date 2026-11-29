import { createSignal, For, Show } from 'solid-js';
import { U, setU } from '../state';
import { engine } from './actions';
import { Key, Silk, Scrub, useOutside } from './controls';
import { Icon } from './icons';

/** Layer stack, top first. Drag the grip to reorder. */
export function LayersPanel() {
  let el!: HTMLDivElement;
  useOutside(
    () => el,
    () => setU('layersOpen', false),
  );
  const [renaming, setRenaming] = createSignal(-1);
  const [drag, setDrag] = createSignal<{ from: number; to: number } | null>(null);
  let opacityFrom = 1;
  const order = () => U.layers.map((l, i) => ({ l, i })).reverse();

  const startDrag = (i: number, e: PointerEvent) => {
    e.preventDefault();
    const rows = [...el.querySelectorAll<HTMLElement>('.layer-row')];
    const h = rows[0]?.getBoundingClientRect().height ?? 34;
    const y0 = e.clientY;
    setDrag({ from: i, to: i });
    const move = (ev: PointerEvent) => {
      const steps = Math.round((y0 - ev.clientY) / h); // up = higher index
      const to = Math.max(0, Math.min(U.layers.length - 1, i + steps));
      setDrag({ from: i, to });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const d = drag();
      setDrag(null);
      if (d && d.from !== d.to) engine.moveLayer(d.from, d.to);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div class="layers-panel" ref={el}>
      <div class="lp-head">
        <Silk>LAYERS</Silk>
        <span class="spacer" />
        <Key small icon="plus" onPress={() => engine.addLayer()} title="New layer" cluster="layer" disabled={U.layers.length >= 16} />
        <Key small icon="duplicate" onPress={() => engine.duplicateLayer()} title="Duplicate" cluster="layer" disabled={U.layers.length >= 16} />
        <Key small icon="merge" onPress={() => engine.mergeDown()} title="Merge down" cluster="layer" disabled={U.activeLayer === 0} />
        <Key small icon="trash" onPress={() => engine.deleteLayer()} title="Delete (clears if last)" cluster="layer" />
      </div>
      <div class="lp-list">
        <For each={order()}>
          {({ l, i }) => (
            <div
              class="layer-row"
              classList={{ active: i === U.activeLayer, dragging: drag()?.from === i, target: !!drag() && drag()!.to === i && drag()!.from !== i }}
              onPointerDown={() => engine.selectLayer(i)}
            >
              <span class="grip" onPointerDown={(e) => startDrag(i, e)}>
                ⋮⋮
              </span>
              <button
                class="vis"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  engine.setLayerVisible(i, !l.visible);
                }}
              >
                <Icon name={l.visible ? 'eye' : 'eyeOff'} />
              </button>
              <Show
                when={renaming() === i}
                fallback={
                  <span class="lname" onDblClick={() => setRenaming(i)}>
                    {l.name}
                  </span>
                }
              >
                <input
                  class="lname-input"
                  value={l.name}
                  ref={(x) => requestAnimationFrame(() => x.select())}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
                  }}
                  onBlur={(e) => {
                    engine.renameLayer(i, e.currentTarget.value || l.name);
                    setRenaming(-1);
                  }}
                />
              </Show>
              <span onPointerDown={(e) => ((opacityFrom = l.opacity), e.stopPropagation())}>
                <Scrub
                  value={Math.round(l.opacity * 100)}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => engine.setLayerOpacity(i, v / 100)}
                  onCommit={() => engine.commitLayerOpacity(i, opacityFrom)}
                />
              </span>
            </div>
          )}
        </For>
      </div>
      <div class="lp-foot">
        <Key small legend="CLEAR LAYER" onPress={() => engine.clearLayer()} cluster="layer" />
      </div>
    </div>
  );
}
