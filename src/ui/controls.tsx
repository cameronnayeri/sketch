import { createEffect, createSignal, For, on, onCleanup, Show, type JSX } from 'solid-js';
import { sfx, type Cluster } from '../fx/audio';
import { Icon } from './icons';

let keyIndex = 0;

export interface KeyProps {
  icon?: string;
  legend?: string;
  /** Tiny printed label in the corner, usually the shortcut. */
  print?: string;
  lit?: boolean;
  dark?: boolean;
  cap?: 'cream' | 'ochre' | 'mint' | 'brick' | 'slate' | 'red' | 'dim';
  cluster?: Cluster;
  class?: string;
  style?: JSX.CSSProperties;
  title?: string;
  disabled?: boolean;
  onPress?: (e: PointerEvent | KeyboardEvent) => void;
  onAlt?: (e: MouseEvent) => void;
  children?: JSX.Element;
  wide?: boolean;
  small?: boolean;
}

/** The one pressable control. Unlit, lit, pressed and disabled states; hard shadows. */
export function Key(props: KeyProps) {
  const i = keyIndex++;
  const [down, setDown] = createSignal(false);
  const press = (e: PointerEvent) => {
    if (props.disabled) return;
    if (e.button === 2) return;
    setDown(true);
    sfx.wake();
    sfx.press(props.cluster ?? 'tool');
    props.onPress?.(e);
  };
  const up = () => {
    if (!down()) return;
    setDown(false);
    sfx.release(props.cluster ?? 'tool');
  };
  return (
    <button
      type="button"
      class={`key ${props.class ?? ''}`}
      classList={{
        lit: !!props.lit,
        down: down(),
        dark: !!props.dark,
        wide: !!props.wide,
        small: !!props.small,
        [`cap-${props.cap}`]: !!props.cap,
      }}
      style={{ '--i': i, ...(props.style ?? {}) }}
      title={props.title}
      disabled={props.disabled}
      onPointerDown={press}
      onPointerUp={up}
      onPointerLeave={up}
      onContextMenu={(e) => {
        e.preventDefault();
        props.onAlt?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          props.onPress?.(e);
        }
      }}
    >
      <span class="cap">
        <Show when={props.icon}>
          <Icon name={props.icon!} />
        </Show>
        <Show when={props.legend}>
          <span class="legend">{props.legend}</span>
        </Show>
        {props.children}
        <Show when={props.print}>
          <span class="print">{props.print}</span>
        </Show>
      </span>
    </button>
  );
}

/** Drag a number. Shift for fine steps. Double-click to type. */
export function Scrub(props: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  onCommit?: () => void;
  label?: string;
  digits?: number;
  suffix?: string;
  class?: string;
}) {
  const [editing, setEditing] = createSignal(false);
  let start = 0,
    v0 = 0,
    moved = false;
  const down = (e: PointerEvent) => {
    if (editing()) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start = e.clientX;
    v0 = props.value;
    moved = false;
  };
  const move = (e: PointerEvent) => {
    if (!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) return;
    const dx = e.clientX - start;
    if (Math.abs(dx) > 2) moved = true;
    const range = props.max - props.min;
    const per = e.shiftKey ? range / 2000 : range / 300;
    const step = props.step ?? 1;
    let v = v0 + dx * per;
    v = Math.round(v / step) * step;
    props.onChange(Math.max(props.min, Math.min(props.max, v)));
  };
  const up = (e: PointerEvent) => {
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    if (moved) props.onCommit?.();
  };
  const fmt = () => {
    const d = props.digits ?? 0;
    return props.value.toFixed(d);
  };
  return (
    <span class={`scrub ${props.class ?? ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onDblClick={() => setEditing(true)}>
      <Show when={props.label}>
        <span class="scrub-label">{props.label}</span>
      </Show>
      <Show
        when={editing()}
        fallback={
          <span class="scrub-val">
            {fmt()}
            {props.suffix ?? ''}
          </span>
        }
      >
        <input
          class="scrub-input"
          value={fmt()}
          ref={(el) => requestAnimationFrame(() => el.select())}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
            if (e.key === 'Escape') setEditing(false);
          }}
          onBlur={(e) => {
            const n = parseFloat(e.currentTarget.value);
            if (Number.isFinite(n)) {
              props.onChange(Math.max(props.min, Math.min(props.max, n)));
              props.onCommit?.();
            }
            setEditing(false);
          }}
        />
      </Show>
    </span>
  );
}

/** Fader with a cap and tick marks. `curve` maps 0..1 track position to value. */
export function Fader(props: {
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  onCommit?: () => void;
  log?: boolean;
  ticks?: number;
  class?: string;
  detents?: number[];
}) {
  let track!: HTMLDivElement;
  const toT = (v: number) =>
    props.log ? Math.log(v / props.min) / Math.log(props.max / props.min) : (v - props.min) / (props.max - props.min);
  const fromT = (t: number) => (props.log ? props.min * Math.pow(props.max / props.min, t) : props.min + t * (props.max - props.min));
  let lastDetent = -1;
  const set = (e: PointerEvent) => {
    const r = track.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    let v = fromT(t);
    if (props.detents) {
      for (const d of props.detents) {
        if (Math.abs(toT(d) - t) < 0.015) {
          v = d;
          if (d !== lastDetent) {
            lastDetent = d;
            sfx.detent(d);
          }
        }
      }
    }
    props.onChange(v);
  };
  return (
    <div
      class={`fader ${props.class ?? ''}`}
      ref={track}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        sfx.wake();
        set(e);
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && set(e)}
      onPointerUp={(e) => {
        e.currentTarget.releasePointerCapture(e.pointerId);
        props.onCommit?.();
      }}
    >
      <div class="fader-slot" />
      <div class="fader-ticks">
        <For each={Array.from({ length: (props.ticks ?? 10) + 1 })}>{() => <i />}</For>
      </div>
      <div class="fader-fill" style={{ width: `${toT(props.value) * 100}%` }} />
      <div class="fader-cap" style={{ left: `${toT(props.value) * 100}%` }} />
    </div>
  );
}

/** Teal readout on a dark screen, flickers when its value changes. */
export function Readout(props: { label?: string; value: string | number; class?: string; width?: string; title?: string; still?: boolean }) {
  let el!: HTMLSpanElement;
  createEffect(
    on(
      () => props.value,
      () => {
        if (!el || props.still) return;
        el.classList.remove('flick');
        void el.offsetWidth;
        el.classList.add('flick');
      },
      { defer: true },
    ),
  );
  return (
    <span class={`readout ${props.class ?? ''}`} title={props.title}>
      <Show when={props.label}>
        <span class="readout-label">{props.label}</span>
      </Show>
      <span class="readout-val" ref={el} style={{ 'min-width': props.width }}>
        {props.value}
      </span>
    </span>
  );
}

export function Lamp(props: { on?: boolean; color?: 'red' | 'teal' | 'amber'; blink?: number; title?: string }) {
  let el!: HTMLSpanElement;
  createEffect(
    on(
      () => props.blink,
      () => {
        if (!el) return;
        el.classList.remove('blink');
        void el.offsetWidth;
        el.classList.add('blink');
      },
      { defer: true },
    ),
  );
  return <span ref={el} class={`lamp lamp-${props.color ?? 'red'}`} classList={{ on: !!props.on }} title={props.title} />;
}

/** Mechanical rolling counter. */
export function Odometer(props: { value: number; digits?: number }) {
  const digits = () => String(Math.max(0, Math.floor(props.value))).padStart(props.digits ?? 7, '0').slice(-(props.digits ?? 7)).split('');
  return (
    <span class="odometer" title="Lifetime strokes">
      <For each={digits()}>
        {(d) => (
          <span class="odo-digit">
            <span class="odo-strip" style={{ transform: `translateY(${-Number(d) * 10}%)` }}>
              <For each={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]}>{(n) => <span>{n}</span>}</For>
            </span>
          </span>
        )}
      </For>
    </span>
  );
}

/** Header label printed on the panel above a cluster. */
export function Silk(props: { children: JSX.Element; class?: string }) {
  return <div class={`silk ${props.class ?? ''}`}>{props.children}</div>;
}

export function useOutside(el: () => HTMLElement | undefined, fn: () => void) {
  const h = (e: PointerEvent) => {
    const n = el();
    if (n && !n.contains(e.target as Node)) fn();
  };
  document.addEventListener('pointerdown', h, true);
  onCleanup(() => document.removeEventListener('pointerdown', h, true));
}
