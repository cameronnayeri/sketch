import { createSignal, For } from 'solid-js';
import { S, setU, U } from '../state';
import { engine } from './actions';
import { Key, Silk, Scrub } from './controls';

const PRESETS: { name: string; w: number; h: number }[] = [
  { name: '3:2', w: 2400, h: 1600 },
  { name: 'SQUARE', w: 2048, h: 2048 },
  { name: '16:9', w: 1920, h: 1080 },
  { name: 'A4 ↕', w: 2480, h: 3508 },
  { name: 'A5 ↔', w: 2480, h: 1748 },
  { name: 'PIXEL', w: 256, h: 256 },
];

/** Canvas size (not image scale), anchored, plus paper colour. */
export function PagePanel() {
  const [w, setW] = createSignal(U.pageW);
  const [h, setH] = createSignal(U.pageH);
  const [anchor, setAnchor] = createSignal(4);
  const apply = () => {
    const ax = anchor() % 3,
      ay = Math.floor(anchor() / 3);
    const ox = Math.round(((w() - U.pageW) * ax) / 2);
    const oy = Math.round(((h() - U.pageH) * ay) / 2);
    engine.resizePage(w(), h(), ox, oy);
    engine.fit();
    setU('view', 'draw');
  };
  return (
    <div class="door page-door">
      <div class="door-head">
        <Silk>PAGE</Silk>
        <span class="spacer" />
        <Key small icon="x" onPress={() => setU('view', 'draw')} cluster="panel" />
      </div>
      <div class="page-body">
        <div class="set-row">
          <span class="set-label">SIZE</span>
          <span class="set-ctl">
            <Scrub value={w()} min={1} max={8192} onChange={setW} />
            <span>×</span>
            <Scrub value={h()} min={1} max={8192} onChange={setH} />
          </span>
        </div>
        <div class="set-row">
          <span class="set-label">PRESET</span>
          <span class="set-ctl wrap">
            <For each={PRESETS}>
              {(p) => (
                <Key
                  small
                  legend={p.name}
                  lit={w() === p.w && h() === p.h}
                  onPress={() => {
                    setW(p.w);
                    setH(p.h);
                  }}
                  cluster="panel"
                />
              )}
            </For>
            <Key
              small
              legend="WINDOW"
              onPress={() => {
                const r = engine.stage.getBoundingClientRect();
                setW(Math.round(r.width * engine.dpr));
                setH(Math.round(r.height * engine.dpr));
              }}
              cluster="panel"
            />
          </span>
        </div>
        <div class="set-row">
          <span class="set-label">ANCHOR</span>
          <span class="set-ctl">
            <div class="anchor-grid">
              <For each={[0, 1, 2, 3, 4, 5, 6, 7, 8]}>{(i) => <button classList={{ on: anchor() === i }} onClick={() => setAnchor(i)} />}</For>
            </div>
          </span>
        </div>
        <div class="row">
          <Key legend="APPLY" cap="red" onPress={apply} cluster="panel" wide />
        </div>
        <div class="set-row">
          <span class="set-label">PAPER</span>
          <span class="set-ctl">
            <Key small legend="WHITE" lit={U.background === '#FFFFFF'} onPress={() => (engine.setBackground('#FFFFFF'), setU('background', '#FFFFFF'))} cluster="panel" />
            <Key small legend="CREAM" lit={U.background === '#F4EEDB'} onPress={() => (engine.setBackground('#F4EEDB'), setU('background', '#F4EEDB'))} cluster="panel" />
            <Key small legend="PRIMARY" onPress={() => (engine.setBackground(S.primary), setU('background', S.primary))} cluster="panel" />
            <Key small legend="CLEAR" lit={U.background === 'transparent'} onPress={() => (engine.setBackground('transparent'), setU('background', 'transparent'))} cluster="panel" />
          </span>
        </div>
      </div>
    </div>
  );
}
