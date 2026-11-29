import { createEffect, createSignal, on } from 'solid-js';
import { hexToHsv, hexToRgb, hsvToHex, normalizeHex, rgbToHex, type HSV } from '../color/color';
import { S, setS, noteColor } from '../state';
import { Scrub } from './controls';

/** Docked colour picker: SV square, hue strip, hex, and scrubbable HSV/RGB fields. */
export function ColorPicker(props: { target: 'primary' | 'secondary' }) {
  const current = () => (props.target === 'primary' ? S.primary : S.secondary);
  const [hsv, setHsv] = createSignal<HSV>(hexToHsv(current()));
  let sv!: HTMLDivElement;
  let hue!: HTMLDivElement;

  // keep hue when external changes land on greys
  createEffect(
    on(current, (hex) => {
      if (hsvToHex(hsv()) === hex) return;
      const n = hexToHsv(hex);
      if (n.s === 0 || n.v === 0) n.h = hsv().h;
      if (n.v === 0) n.s = hsv().s;
      setHsv(n);
    }),
  );

  const apply = (n: HSV) => {
    setHsv(n);
    setS(props.target, hsvToHex(n));
  };

  const dragSV = (e: PointerEvent) => {
    const r = sv.getBoundingClientRect();
    const s = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const v = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    apply({ ...hsv(), s, v });
  };
  const dragHue = (e: PointerEvent) => {
    const r = hue.getBoundingClientRect();
    const h = Math.max(0, Math.min(359.9, ((e.clientX - r.left) / r.width) * 360));
    apply({ ...hsv(), h });
  };
  const bind = (fn: (e: PointerEvent) => void) => ({
    onPointerDown: (e: PointerEvent) => {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      fn(e);
    },
    onPointerMove: (e: PointerEvent) => (e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId) && fn(e),
    onPointerUp: () => noteColor(current()),
  });

  const rgb = () => hexToRgb(current());
  const setRgb = (k: 'r' | 'g' | 'b', v: number) => {
    const n = { ...rgb(), [k]: v };
    const hex = rgbToHex(n);
    const h = hexToHsv(hex);
    if (h.s === 0) h.h = hsv().h;
    setHsv(h);
    setS(props.target, hex);
  };

  return (
    <div class="picker">
      <div class="picker-sv-wrap">
        <div class="picker-sv" ref={sv} style={{ 'background-color': hsvToHex({ h: hsv().h, s: 1, v: 1 }) }} {...bind(dragSV)} />
        <span class="picker-sv-dot" style={{ left: `${hsv().s * 100}%`, top: `${(1 - hsv().v) * 100}%` }} />
      </div>
      <div class="picker-hue-wrap">
        <div class="picker-hue" ref={hue} {...bind(dragHue)} />
        <span class="picker-hue-dot" style={{ left: `${(hsv().h / 360) * 100}%` }} />
      </div>
      <div class="picker-fields">
        <label class="hex-field">
          <span>#</span>
          <input
            value={current().slice(1)}
            maxLength={7}
            spellcheck={false}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            onChange={(e) => {
              const n = normalizeHex(e.currentTarget.value);
              if (n) {
                setS(props.target, n);
                noteColor(n);
              } else e.currentTarget.value = current().slice(1);
            }}
          />
        </label>
        <Scrub label="H" value={Math.round(hsv().h)} min={0} max={359} onChange={(v) => apply({ ...hsv(), h: v })} onCommit={() => noteColor(current())} />
        <Scrub label="S" value={Math.round(hsv().s * 100)} min={0} max={100} onChange={(v) => apply({ ...hsv(), s: v / 100 })} onCommit={() => noteColor(current())} />
        <Scrub label="V" value={Math.round(hsv().v * 100)} min={0} max={100} onChange={(v) => apply({ ...hsv(), v: v / 100 })} onCommit={() => noteColor(current())} />
        <Scrub label="R" value={Math.round(rgb().r)} min={0} max={255} onChange={(v) => setRgb('r', v)} onCommit={() => noteColor(current())} />
        <Scrub label="G" value={Math.round(rgb().g)} min={0} max={255} onChange={(v) => setRgb('g', v)} onCommit={() => noteColor(current())} />
        <Scrub label="B" value={Math.round(rgb().b)} min={0} max={255} onChange={(v) => setRgb('b', v)} onCommit={() => noteColor(current())} />
      </div>
    </div>
  );
}
