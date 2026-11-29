/**
 * Every sound is synthesised at runtime: filtered noise, a few oscillators, short
 * envelopes. Nothing is sampled. Intensity: 0 off, 1 quiet, 2 default, 3 loud.
 */
export type Cluster = 'tool' | 'brush' | 'color' | 'size' | 'panel' | 'layer';

const CLUSTER_PITCH: Record<Cluster, number> = {
  tool: 1900,
  brush: 2400,
  color: 3100,
  size: 1500,
  panel: 1200,
  layer: 2000,
};

class Synth {
  ctx: AudioContext | null = null;
  out: GainNode | null = null;
  noise: AudioBuffer | null = null;
  intensity = 2;
  muted = false;
  private brushSrc: { src: AudioBufferSourceNode; filt: BiquadFilterNode; gain: GainNode } | null = null;

  private get level() {
    return this.muted ? 0 : [0, 0.35, 0.7, 1.15][this.intensity] ?? 0.7;
  }

  /** Must be called from a user gesture at least once. */
  wake() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return;
    }
    this.out = this.ctx.createGain();
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 4;
    this.out.connect(comp).connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  private ready() {
    if (!this.ctx || !this.out || this.level === 0) return false;
    this.out.gain.value = this.level;
    return true;
  }

  private noiseBurst(t: number, dur: number, freq: number, q: number, gain: number, type: BiquadFilterType = 'bandpass') {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.out!);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
    return { src, f, g };
  }

  private tone(t: number, freq: number, dur: number, gain: number, type: OscillatorType = 'sine', toFreq?: number) {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (toFreq) o.frequency.exponentialRampToValueAtTime(toFreq, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** Key press: a short click with a low thump; each cluster sits at its own pitch. */
  press(cluster: Cluster = 'tool') {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    const p = CLUSTER_PITCH[cluster] * (0.96 + Math.random() * 0.08);
    this.noiseBurst(t, 0.018, p, 4, 0.5);
    this.tone(t, 95 + Math.random() * 10, 0.05, 0.35, 'sine', 55);
  }

  release(cluster: Cluster = 'tool') {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.noiseBurst(t, 0.01, CLUSTER_PITCH[cluster] * 1.6, 6, 0.16);
  }

  /** Detent tick, pitched by size. */
  detent(size: number) {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    const f = 600 + Math.log2(Math.max(1, size)) * 260;
    this.tone(t, f, 0.025, 0.18, 'triangle');
    this.noiseBurst(t, 0.006, f * 3, 8, 0.12);
  }

  /** Fill blip rising with area. */
  fill(area: number) {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    const k = Math.min(1, Math.log10(Math.max(10, area)) / 6.5);
    this.tone(t, 180 + k * 120, 0.16, 0.3, 'square', 420 + k * 900);
    this.noiseBurst(t + 0.02, 0.12, 900 + k * 2000, 1.2, 0.08, 'highpass');
  }

  /** Tape scrub: noise through a sweeping filter. Reversed for redo. */
  scrub(reverse = false) {
    if (!this.ready()) return;
    const c = this.ctx!;
    const t = c.currentTime;
    const { f, g } = this.noiseBurst(t, 0.12, reverse ? 500 : 2600, 3, 0.4);
    f.frequency.setValueAtTime(reverse ? 500 : 2600, t);
    f.frequency.exponentialRampToValueAtTime(reverse ? 2600 : 500, t + 0.11);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.4, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    this.tone(t, reverse ? 70 : 110, 0.1, 0.12, 'sawtooth', reverse ? 110 : 70);
  }

  /** Palette swap: a cartridge seating. */
  clunk() {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone(t, 140, 0.09, 0.5, 'sine', 60);
    this.noiseBurst(t, 0.04, 700, 2, 0.35);
    this.noiseBurst(t + 0.05, 0.03, 1600, 5, 0.25);
  }

  /** Save: a single relay tick. */
  relay() {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.noiseBurst(t, 0.008, 4200, 10, 0.18);
  }

  /** Snap into place. */
  snap() {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone(t, 1320, 0.05, 0.16, 'triangle');
    this.tone(t + 0.035, 1980, 0.06, 0.12, 'triangle');
  }

  /** Clear page: CRT power-down. */
  powerDown() {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone(t, 15600 / 4, 0.45, 0.08, 'sine', 120);
    this.tone(t, 220, 0.5, 0.3, 'sawtooth', 30);
    this.noiseBurst(t, 0.35, 3000, 0.7, 0.2, 'lowpass');
  }

  boot() {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    [0, 0.07, 0.14].forEach((d, i) => this.tone(t + d, [392, 523, 784][i], 0.08, 0.1, 'square'));
  }

  error() {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    this.tone(t, 160, 0.12, 0.25, 'square');
  }

  /** Play a set of colours as a chord: hue → pitch class, value → octave. */
  chord(hsvs: { h: number; s: number; v: number }[]) {
    if (!this.ready()) return;
    const t = this.ctx!.currentTime;
    const scale = [0, 2, 4, 7, 9]; // pentatonic, so any mix is consonant
    hsvs.slice(0, 5).forEach((c, i) => {
      const step = scale[Math.floor((c.h / 360) * 5) % 5];
      const oct = 3 + Math.round(c.v * 2);
      const f = 440 * Math.pow(2, (step + 12 * (oct - 4)) / 12);
      this.tone(t + i * 0.06, f, 1.4, 0.12 * (0.4 + c.s), 'triangle');
    });
  }

  /** Continuous brush noise following speed (intensity 3 only). */
  brush(speed: number) {
    if (!this.ready() || this.intensity < 3) return this.brushStop();
    const c = this.ctx!;
    if (!this.brushSrc) {
      const src = c.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const filt = c.createBiquadFilter();
      filt.type = 'bandpass';
      filt.Q.value = 0.8;
      const gain = c.createGain();
      gain.gain.value = 0;
      src.connect(filt).connect(gain).connect(this.out!);
      src.start();
      this.brushSrc = { src, filt, gain };
    }
    const v = Math.min(1, speed / 3);
    const t = c.currentTime;
    this.brushSrc.gain.gain.setTargetAtTime(v * 0.12, t, 0.03);
    this.brushSrc.filt.frequency.setTargetAtTime(800 + v * 3500, t, 0.05);
  }

  brushStop() {
    if (!this.brushSrc || !this.ctx) return;
    const b = this.brushSrc;
    this.brushSrc = null;
    b.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    b.src.stop(this.ctx.currentTime + 0.3);
  }
}

export const sfx = new Synth();
