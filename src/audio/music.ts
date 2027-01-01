/**
 * The score. Like every other sound it is synthesised: a slow tune in D minor
 * for lute, strings and a low whistle, with war drums underneath while there
 * is fighting. One bar is written at a time, a little ahead of the music.
 */
import { MAP } from '../core/maps';
import type { Bus } from './recipes';

/** The same tune wears another coat in every land: beats a minute, how far it is moved up or down, and drums that never quite rest. */
const COAT = {
  vale: { pace: 66, key: 0, drums: 0 },
  frost: { pace: 58, key: 5, drums: 0 },
  ash: { pace: 70, key: -3, drums: 0.3 },
  steppe: { pace: 80, key: 2, drums: 0.2 },
}[MAP.id];
const BEAT = 60 / COAT.pace;
export const BAR = BEAT * 4;

const hz = (midi: number) => 440 * 2 ** ((midi + COAT.key - 69) / 12);

/** Eight bars of harmony: the bass note, then four notes for the lute from low to high. */
const CHORDS: [number, number[]][] = [
  [38, [50, 57, 62, 65]], // D minor
  [34, [46, 53, 58, 65]], // B flat
  [41, [53, 57, 60, 65]], // F
  [36, [48, 55, 60, 64]], // C
  [38, [50, 57, 62, 65]], // D minor
  [43, [55, 58, 62, 67]], // G minor
  [33, [45, 52, 57, 61]], // A
  [38, [50, 57, 62, 65]], // D minor
];
/** Which of the four the lute plays on each half beat. */
const PATTERNS = [
  [0, 1, 2, 3, 2, 1, 2, 1],
  [0, 2, 1, 3, 1, 2, 3, 2],
  [0, -1, 1, 2, -1, 3, 2, -1],
];
/** The whistle's two tunes: [bar, beat, note, length in beats]. */
const FIRST: [number, number, number, number][] = [
  [0, 0, 74, 2], [0, 2, 72, 1], [0, 3, 69, 1],
  [1, 0, 70, 3], [1, 3, 69, 0.5], [1, 3.5, 67, 0.5],
  [2, 0, 69, 2], [2, 2, 72, 2],
  [3, 0, 67, 3.5],
  [4, 0, 65, 1], [4, 1, 67, 1], [4, 2, 69, 2],
  [5, 0, 70, 1.5], [5, 1.5, 69, 0.5], [5, 2, 67, 2],
  [6, 0, 64, 1], [6, 1, 65, 1], [6, 2, 64, 1], [6, 3, 61, 1],
  [7, 0, 62, 3.5],
];
const SECOND: [number, number, number, number][] = [
  [0, 0, 69, 2], [0, 2, 74, 2],
  [1, 0, 77, 2], [1, 2, 74, 2],
  [2, 0, 72, 3], [2, 3, 69, 1],
  [3, 0, 76, 2], [3, 2, 74, 1], [3, 3, 72, 1],
  [4, 0, 74, 3], [4, 3, 76, 1],
  [5, 0, 74, 1.5], [5, 1.5, 72, 0.5], [5, 2, 70, 2],
  [6, 0, 69, 2], [6, 2, 73, 2],
  [7, 0, 74, 3.5],
];
/** The tune comes, rests for eight bars, comes back higher, and rests again. */
const TUNES = [FIRST, null, SECOND, null];

/** A note that swells, stays and fades. */
function held({ ctx, out }: Bus, t: number, freq: number, length: number, gain: number, attack: number, release: number, type: OscillatorType, cutoff: number, detune = 0, vibrato = 0) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  osc.detune.value = detune;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  const amp = ctx.createGain();
  const end = Math.max(t + attack, t + length);
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(gain, t + attack);
  amp.gain.setValueAtTime(gain, end);
  amp.gain.linearRampToValueAtTime(0, end + release);
  osc.connect(filter).connect(amp).connect(out);
  osc.start(t);
  osc.stop(end + release + 0.05);
  if (!vibrato) return;
  const wave = ctx.createOscillator();
  const depth = ctx.createGain();
  wave.frequency.value = 4.8;
  depth.gain.setValueAtTime(0, t);
  depth.gain.linearRampToValueAtTime(vibrato, t + Math.min(0.7, length));
  wave.connect(depth).connect(osc.detune);
  wave.start(t);
  wave.stop(end + release + 0.05);
}

function pluck({ ctx, out }: Bus, t: number, freq: number, gain: number) {
  for (const [mult, share, decay] of [[1, 1, 1.5], [2, 0.38, 0.8], [3, 0.14, 0.4]]) {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq * mult;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(gain * share, t + 0.006);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    osc.connect(amp).connect(out);
    osc.start(t);
    osc.stop(t + decay + 0.05);
  }
}

function drum({ ctx, out }: Bus, t: number, gain: number) {
  const osc = ctx.createOscillator();
  osc.frequency.setValueAtTime(105, t);
  osc.frequency.exponentialRampToValueAtTime(46, t + 0.16);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(gain, t + 0.005);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
  osc.connect(amp).connect(out);
  osc.start(t);
  osc.stop(t + 0.8);
}

/** Writes one bar. `heat` 0..1 is how much fighting there is. */
export function writeBar(bus: Bus, t: number, bar: number, fighting: number) {
  const heat = Math.max(fighting, COAT.drums);
  const [bass, notes] = CHORDS[bar % 8];
  const part = Math.floor(bar / 8) % 4;

  // Strings, each bar leaning into the next.
  held(bus, t, hz(bass), BAR * 0.92, 0.07, 0.5, 0.9, 'sine', 400);
  for (const n of [notes[0], notes[1], notes[3]]) {
    held(bus, t, hz(n), BAR * 0.9, 0.011, 1, 1.2, 'sawtooth', 720, -5);
    held(bus, t, hz(n), BAR * 0.9, 0.011, 1.2, 1.2, 'sawtooth', 640, 6);
  }

  const pattern = PATTERNS[(bar + part) % 3];
  pattern.forEach((n, i) => {
    if (n < 0) return;
    // A player's hand is never quite even.
    pluck(bus, t + i * (BEAT / 2) + Math.random() * 0.014, hz(notes[n] + (part === 3 && i % 4 === 3 ? 12 : 0)), (i % 4 ? 0.026 : 0.038) * (0.85 + Math.random() * 0.3));
  });

  for (const [b, beat, note, length] of TUNES[part] ?? [])
    if (b === bar % 8) {
      held(bus, t + beat * BEAT, hz(note), length * BEAT * 0.94, 0.034, 0.09, 0.28, 'triangle', 1700, 0, 14);
      held(bus, t + beat * BEAT, hz(note) * 2, length * BEAT * 0.94, 0.005, 0.12, 0.25, 'sine', 4000, 0, 14);
    }

  if (heat > 0.12) {
    const beats: [number, number][] = [[0, 1], [1.5, 0.5], [2, 0.8], [3, 0.55], [3.5, 0.7]];
    for (const [beat, force] of beats) drum(bus, t + beat * BEAT, 0.3 * force * heat);
    held(bus, t, hz(bass), BAR * 0.8, 0.02 * heat, 0.08, 0.5, 'sawtooth', 260, 3);
  }
}

/** A stone hall for the music to sound in. */
export function hall(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 2.4);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    let soft = 0;
    for (let i = 0; i < length; i++) {
      soft += (Math.random() * 2 - 1 - soft) * 0.35;
      data[i] = soft * (1 - i / length) ** 3.2;
    }
  }
  return buffer;
}

export class Music {
  private readonly level: GainNode;
  private readonly bus: Bus;
  private next = 0;
  private heat = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly ctx: AudioContext,
    out: AudioNode,
    on: boolean,
    /** The bar to begin with, when the music goes on from an earlier player. */
    private bar = 0,
  ) {
    this.level = ctx.createGain();
    this.level.gain.value = on ? 1 : 0;
    const dry = ctx.createGain();
    const room = ctx.createConvolver();
    room.buffer = hall(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    dry.connect(this.level);
    dry.connect(room).connect(wet).connect(this.level);
    this.level.connect(out);
    this.bus = { ctx, out: dry };
    if (on) this.run();
  }

  /** There is fighting: the drums come in with the next bar and die away again by themselves. */
  stir(heat: number) {
    this.heat = Math.max(this.heat, heat);
  }

  setOn(on: boolean) {
    this.level.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.25);
    if (on) this.run();
    else this.stop();
  }

  /** Ends this player and says at which bar the next one may go on. */
  stop(): number {
    clearInterval(this.timer);
    this.timer = undefined;
    return this.bar;
  }

  private run() {
    if (this.timer !== undefined) return;
    this.next = Math.max(this.next, this.ctx.currentTime + 0.4);
    this.timer = setInterval(() => {
      if (this.ctx.state !== 'running') return;
      if (this.next < this.ctx.currentTime) this.next = this.ctx.currentTime + 0.1;
      if (this.next > this.ctx.currentTime + 1.1) return;
      writeBar(this.bus, this.next, this.bar++, this.heat);
      this.next += BAR;
      this.heat = this.heat < 0.13 ? 0 : this.heat * 0.72;
    }, 300);
  }
}
