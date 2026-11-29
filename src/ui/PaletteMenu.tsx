import { createSignal, Show } from 'solid-js';
import { produce } from 'solid-js/store';
import { S, setS, palette, flash } from '../state';
import { parsePalette } from '../color/color';
import { newId } from '../engine/page';
import { Key, useOutside } from './controls';
import { sfx } from '../fx/audio';

/** New, duplicate, rename, reorder, reset, delete, import. */
export function PaletteMenu(props: { onClose: () => void }) {
  let el!: HTMLDivElement;
  let file!: HTMLInputElement;
  useOutside(() => el, props.onClose);
  const [paste, setPaste] = createSignal(false);
  const [renaming, setRenaming] = createSignal(false);

  const add = (name: string, colors: string[]) => {
    const cols = colors.slice(0, 64);
    while (cols.length < 2) cols.push('#000000');
    setS(produce((s) => {
      s.palettes.splice(s.paletteIndex + 1, 0, { id: newId(), name: name.toUpperCase().slice(0, 14), colors: cols });
      s.paletteIndex++;
    }));
    sfx.clunk();
  };
  const move = (d: number) => {
    const i = S.paletteIndex,
      j = i + d;
    if (j < 0 || j >= S.palettes.length) return;
    setS(produce((s) => {
      const [p] = s.palettes.splice(i, 1);
      s.palettes.splice(j, 0, p);
      s.paletteIndex = j;
    }));
  };
  const importText = (text: string, fallback: string) => {
    const r = parsePalette(text);
    if (!r.colors.length) return flash('NO COLOURS FOUND', 'warn');
    add(r.name ?? fallback, r.colors);
    flash(`${r.colors.length} COLOURS`);
    props.onClose();
  };

  return (
    <div class="pal-menu" ref={el}>
      <Show
        when={renaming()}
        fallback={
          <div class="pm-grid">
            <Key small legend="NEW" onPress={() => add('MINE', Array(28).fill('#FFFFFF').map((_, i) => (i === 0 ? S.primary : i === 1 ? S.secondary : '#FFFFFF')))} cluster="panel" />
            <Key small legend="DUPLICATE" onPress={() => add(palette().name + ' 2', [...palette().colors])} cluster="panel" />
            <Key small legend="RENAME" onPress={() => setRenaming(true)} cluster="panel" />
            <Key small icon="chevL" onPress={() => move(-1)} title="Move left" cluster="panel" />
            <Key small icon="chevR" onPress={() => move(1)} title="Move right" cluster="panel" />
            <Key
              small
              legend="RESET"
              disabled={!palette().original}
              onPress={() => {
                setS('palettes', S.paletteIndex, 'colors', [...palette().original!]);
                flash('RESET');
              }}
              cluster="panel"
            />
            <Key
              small
              legend="DELETE"
              cap="brick"
              disabled={S.palettes.length <= 1 || !!palette().builtin}
              onPress={() => {
                setS(produce((s) => {
                  s.palettes.splice(s.paletteIndex, 1);
                  s.paletteIndex = Math.max(0, s.paletteIndex - 1);
                }));
                props.onClose();
              }}
              cluster="panel"
            />
            <Key small legend="IMPORT FILE" onPress={() => file.click()} cluster="panel" />
            <Key small legend="PASTE HEX" lit={paste()} onPress={() => setPaste(!paste())} cluster="panel" />
          </div>
        }
      >
        <input
          class="pm-input"
          value={palette().name}
          ref={(x) => requestAnimationFrame(() => x.select())}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
          }}
          onBlur={(e) => {
            setS('palettes', S.paletteIndex, 'name', (e.currentTarget.value || palette().name).toUpperCase().slice(0, 14));
            setRenaming(false);
          }}
        />
      </Show>
      <Show when={paste()}>
        <textarea
          class="pm-paste"
          placeholder="#E3241B, #ECE6CC …"
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) importText(e.currentTarget.value, 'PASTED');
          }}
        />
        <Key small legend="ADD" onPress={() => importText((el.querySelector('.pm-paste') as HTMLTextAreaElement).value, 'PASTED')} cluster="panel" />
      </Show>
      <div class="pm-hint readout-label">SHIFT-CLICK A SWATCH OR DRAG THE COLOUR CHIP ONTO IT TO STORE</div>
      <input
        type="file"
        accept=".gpl,.hex,.txt"
        ref={file}
        style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.currentTarget.files?.[0];
          if (!f) return;
          importText(await f.text(), f.name.replace(/\.[^.]+$/, ''));
        }}
      />
    </div>
  );
}
