import { createSignal, For, Show, type JSX } from 'solid-js';
import { S, setS, setU, U, ACTION_LABELS, DEFAULT_KEYMAP, flash } from '../state';
import { comboOf, engine } from './actions';
import { Key, Silk, Scrub, Fader } from './controls';
import { sfx } from '../fx/audio';
import { exportLibrary } from '../export/export';
import { sendLink, signOutSync, startSync, syncNow } from '../sync/setup';
import { syncHooks } from './actions';

function Field(props: { value: string; placeholder: string; onChange: (v: string) => void; secret?: boolean }) {
  return (
    <input
      class="set-input"
      type={props.secret ? 'password' : 'text'}
      value={props.value}
      placeholder={props.placeholder}
      spellcheck={false}
      onKeyDown={(e) => e.stopPropagation()}
      onChange={(e) => props.onChange(e.currentTarget.value.trim())}
    />
  );
}

function Row(props: { label: string; children: JSX.Element; hint?: string }) {
  return (
    <div class="set-row">
      <span class="set-label">{props.label}</span>
      <span class="set-ctl">{props.children}</span>
      <Show when={props.hint}>
        <span class="set-hint">{props.hint}</span>
      </Show>
    </div>
  );
}

function Toggle(props: { on: boolean; set: (v: boolean) => void }) {
  return <Key small legend={props.on ? 'ON' : 'OFF'} lit={props.on} onPress={() => props.set(!props.on)} cluster="panel" />;
}

const prettyCombo = (c: string) =>
  c
    .split('+')
    .map((p) => ({ mod: '⌘/CTRL', shift: '⇧', alt: '⌥', space: 'SPACE', tab: 'TAB' })[p] ?? p.toUpperCase())
    .join(' ');

export function Settings() {
  const [listening, setListening] = createSignal<string | null>(null);
  const capture = (e: KeyboardEvent) => {
    const a = listening();
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    if (['Shift', 'Alt', 'Meta', 'Control'].includes(e.key)) return;
    if (e.key === 'Escape') return setListening(null);
    const combo = comboOf(e);
    // unbind any action that already uses it
    for (const [k, v] of Object.entries(S.keymap)) if (v === combo && k !== a) setS('keymap', k, '');
    setS('keymap', a, combo);
    setListening(null);
    sfx.press('panel');
  };

  return (
    <div class="door settings" onKeyDown={capture} tabIndex={-1} ref={(el) => requestAnimationFrame(() => el.focus())}>
      <div class="door-head">
        <Silk>SETTINGS</Silk>
        <span class="spacer" />
        <Key small icon="x" onPress={() => setU('view', 'draw')} title="Close (Esc)" cluster="panel" />
      </div>
      <div class="set-cols">
        <section>
          <Silk>INPUT</Silk>
          <Row label="WHEEL" hint="Two-finger scroll; pinch always zooms">
            <Key small legend="PAN" lit={S.prefs.wheel === 'pan'} onPress={() => setS('prefs', 'wheel', 'pan')} cluster="panel" />
            <Key small legend="ZOOM" lit={S.prefs.wheel === 'zoom'} onPress={() => setS('prefs', 'wheel', 'zoom')} cluster="panel" />
          </Row>
          <Row label="PRESSURE CURVE" hint="Stylus only. <1 softer, >1 firmer">
            <Scrub value={S.prefs.pressureGamma} min={0.3} max={3} step={0.05} digits={2} onChange={(v) => setS('prefs', 'pressureGamma', v)} />
          </Row>
          <Row label="PIXEL-PERFECT" hint="1px pixel brush drops doubled corners">
            <Toggle on={S.prefs.pixelPerfect} set={(v) => setS('prefs', 'pixelPerfect', v)} />
          </Row>
          <Row label="CANVAS HANDLES" hint="Drag the squares around the page edge to expand or crop it">
            <Toggle
              on={S.prefs.canvasHandles}
              set={(v) => {
                setS('prefs', 'canvasHandles', v);
                engine.requestOverlay();
              }}
            />
          </Row>
          <Row label="PIXEL GRID" hint="Shown at 800% and above">
            <Toggle
              on={S.prefs.pixelGrid}
              set={(v) => {
                setS('prefs', 'pixelGrid', v);
                engine.requestOverlay();
              }}
            />
          </Row>

          <Silk>SHAPES</Silk>
          <Row label="HOLD TO SNAP" hint="Pause at the end of a stroke">
            <Toggle on={S.prefs.quickShape} set={(v) => setS('prefs', 'quickShape', v)} />
          </Row>
          <Row label="HOLD DELAY" hint="How long to hold still before it snaps. Also on the panel under SNAP">
            <Fader value={S.prefs.holdMs} min={200} max={2500} ticks={10} onChange={(v) => setS('prefs', 'holdMs', Math.round(v / 50) * 50)} />
            <span class="readout-val">{S.prefs.holdMs}MS</span>
          </Row>
          <Row label="HOLD STILLNESS" hint="Screen px the pointer may drift while holding. Lower = harder to trigger by accident">
            <Fader value={S.prefs.holdTolerance} min={1} max={12} ticks={11} onChange={(v) => setS('prefs', 'holdTolerance', Math.round(v))} />
            <span class="readout-val">{S.prefs.holdTolerance}PX</span>
          </Row>
          <Row label="SNAPPING" hint="Hold ⌘/Ctrl to suspend">
            <Toggle on={S.prefs.snapping} set={(v) => setS('prefs', 'snapping', v)} />
          </Row>

          <Silk>NEW PAGE</Silk>
          <Row label="SIZE">
            <Scrub value={S.prefs.newW} min={16} max={8192} onChange={(v) => setS('prefs', 'newW', v)} />
            <span>×</span>
            <Scrub value={S.prefs.newH} min={16} max={8192} onChange={(v) => setS('prefs', 'newH', v)} />
          </Row>
          <Row label="PAPER">
            <Key small legend="WHITE" lit={S.prefs.newBg === '#FFFFFF'} onPress={() => setS('prefs', 'newBg', '#FFFFFF')} cluster="panel" />
            <Key small legend="CREAM" lit={S.prefs.newBg === '#F4EEDB'} onPress={() => setS('prefs', 'newBg', '#F4EEDB')} cluster="panel" />
            <Key small legend="CLEAR" lit={S.prefs.newBg === 'transparent'} onPress={() => setS('prefs', 'newBg', 'transparent')} cluster="panel" />
          </Row>
        </section>

        <section>
          <Silk>FX</Silk>
          <Row label="INTENSITY" hint="0 silent and still · 3 loud">
            <For each={[0, 1, 2, 3]}>
              {(n) => (
                <Key
                  small
                  legend={String(n)}
                  lit={S.prefs.fxIntensity === n}
                  onPress={() => {
                    setS('prefs', 'fxIntensity', n);
                    sfx.intensity = n;
                    if (n === 0) setS('prefs', 'motion', false);
                  }}
                  cluster="panel"
                />
              )}
            </For>
          </Row>
          <Row label="MUTE" hint="Shift+M">
            <Toggle
              on={S.prefs.muted}
              set={(v) => {
                setS('prefs', 'muted', v);
                sfx.muted = v;
              }}
            />
          </Row>
          <Row label="MOTION" hint="Fill reveal, CRT clear, boot">
            <Toggle on={S.prefs.motion} set={(v) => setS('prefs', 'motion', v)} />
          </Row>
          <Row label="ODOMETER">
            <Toggle on={S.prefs.surprises.odometer} set={(v) => setS('prefs', 'surprises', 'odometer', v)} />
          </Row>
          <Row label="UNLABELED KEY" hint="Bottom of the brush rack; changes daily">
            <Toggle on={S.prefs.surprises.mystery} set={(v) => setS('prefs', 'surprises', 'mystery', v)} />
          </Row>
          <Row label="DATE STAMPS">
            <Toggle on={S.prefs.surprises.stamps} set={(v) => setS('prefs', 'surprises', 'stamps', v)} />
          </Row>
          <Row label="MILESTONES">
            <Toggle on={S.prefs.surprises.milestones} set={(v) => setS('prefs', 'surprises', 'milestones', v)} />
          </Row>
          <Row label="BOOT SEQUENCE" hint="First open of the day">
            <Toggle on={S.prefs.surprises.boot} set={(v) => setS('prefs', 'surprises', 'boot', v)} />
          </Row>

          <Silk>SHINY</Silk>
          <Row label="AUTO-SEND" hint="On leaving a page, and ⌘S">
            <Toggle on={S.prefs.autoShiny} set={(v) => setS('prefs', 'autoShiny', v)} />
          </Row>
          <Row label="OUTBOX">
            <span class="readout-val">{U.outbox} WAITING</span>
          </Row>

          <Silk>SYNC</Silk>
          <Row label="STATUS" hint={U.syncError || (U.syncUser ? 'Signed in as ' + U.syncUser : 'Local only. See docs/supabase.sql to set up')}>
            <span class="readout-val">{U.sync.toUpperCase()}</span>
            <Show when={U.syncUser}>
              <Key small legend="SYNC NOW" onPress={() => syncNow()} cluster="panel" />
              <Key small legend="SIGN OUT" onPress={() => signOutSync()} cluster="panel" />
            </Show>
          </Row>
          <Row label="SUPABASE URL">
            <Field value={S.sync.url} placeholder="https://xxxx.supabase.co" onChange={(v) => setS('sync', 'url', v)} />
          </Row>
          <Row label="ANON KEY" hint="Public key; data is protected by row-level security">
            <Field value={S.sync.anonKey} placeholder="eyJ…" secret onChange={(v) => setS('sync', 'anonKey', v)} />
          </Row>
          <Show when={!U.syncUser}>
            <Row label="EMAIL" hint="A sign-in link arrives by email and returns here">
              <Field value={S.sync.email} placeholder="you@…" onChange={(v) => setS('sync', 'email', v)} />
              <Key
                small
                legend="SEND LINK"
                disabled={!S.sync.url || !S.sync.anonKey || !S.sync.email}
                onPress={() =>
                  sendLink(S.sync.email)
                    .then(() => flash('LINK SENT'))
                    .catch(() => flash('LINK FAILED', 'warn'))
                }
                cluster="panel"
              />
              <Key small legend="RETRY" onPress={() => startSync(syncHooks)} cluster="panel" />
            </Row>
          </Show>

          <Silk>DATA</Silk>
          <Row label="LIBRARY" hint="Every page as PNG + layers + manifest">
            <Key small icon="zip" legend="BACKUP" onPress={() => exportLibrary()} cluster="panel" />
          </Row>
        </section>

        <section class="keys-section">
          <Silk>KEYS</Silk>
          <div class="keymap">
            <For each={Object.keys(DEFAULT_KEYMAP)}>
              {(a) => (
                <div class="km-row" classList={{ listening: listening() === a }}>
                  <span class="km-label">{ACTION_LABELS[a] ?? a}</span>
                  <button class="km-key" onClick={() => setListening(a)}>
                    {listening() === a ? 'PRESS…' : prettyCombo(S.keymap[a] || '—')}
                  </button>
                </div>
              )}
            </For>
          </div>
          <div class="row">
            <Key
              small
              legend="RESET KEYS"
              onPress={() => {
                setS('keymap', { ...DEFAULT_KEYMAP });
                flash('KEYS RESET');
              }}
              cluster="panel"
            />
          </div>
          <div class="fixed-keys readout-label">
            FIXED: SPACE PAN · ALT PICK · ALT+RIGHT-DRAG SIZE · ENTER APPLY · ESC CANCEL · ARROWS NUDGE · DEL CLEAR SELECTION
          </div>
        </section>
      </div>
      <div class="door-foot readout-label">TYPE: TASA ORBITER (LOCAL REMOTE) · DEPARTURE MONO (HELENA ZHANG) · BOTH SIL OFL</div>
    </div>
  );
}
