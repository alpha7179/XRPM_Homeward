import { T } from './adventureConfig';

/* Sound for "바다 냄새를 따라" (Web Audio, all synthesized).
   - One sonic identity: music-box / kalimba keys, soft pad, round bass and brushed percussion in one reverb room,
     every theme quoting the "home" gesture (3rd - 5th - 8th - 6th).
   - Every place, minigame and puzzle has its own tempo, meter, mode, ambience bed and footstep surface.
   - Notes are scheduled ahead on the audio clock (look-ahead scheduler), not on timer ticks. */

type Bus = GainNode;
type Ambience = { alive: boolean; nodes: AudioScheduledSourceNode[]; timers: number[]; gain: GainNode };
type Surface = 'asphalt' | 'grass' | 'platform' | 'path' | 'sand' | 'wood' | 'stone';
type AmbienceKind = 'city' | 'traffic' | 'park' | 'station' | 'field' | 'sea' | 'harbor' | 'night' | 'dusk' | 'sewer' | 'river' | 'wind';
type Voice = 'keys' | 'pick' | 'bell';
type Track = {
  key: string; mode: 'maj' | 'min'; tempo: number; bpb: number; tpb: number; swing?: number; surface: Surface; amb: AmbienceKind | null; st?: boolean; trim: number;
  lead: Voice; chords: string[]; melody: string[]; bass: 'root' | 'rf' | 'pulse' | 'walk' | 'waltz' | 'sync' | 'sparse' | 'none';
  pad: number; arp: 'up' | 'pp' | 'broken' | null; arpV?: number; drums: string[] | null;
};

// Internal constants: scheduler look-ahead and tick, bus mix (music / effects / ambience) and their reverb sends.
const LOOKAHEAD = 0.4;
const TICK_MS = 50;
const MUTE_KEY = 'sea-scent-muted';
const SEMI: Record<string, number> = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
const CHORD_QUALITY: Record<string, number[]> = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], sus4: [0, 5, 7], dim: [0, 3, 6] };
const PENTA = { maj: [0, 2, 4, 7, 9, 12, 14, 16, 19, 21], min: [0, 3, 5, 7, 10, 12, 15, 17, 19, 22] };
const DRUM_VOL: Record<string, number> = { k: 0.42, s: 0.16, h: 0.12, o: 0.1, r: 0.14, x: 0.12 };

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <V,>(list: V[]) => list[Math.floor(Math.random() * list.length)];
const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
function noteHz(name: string) {
  const m = /^([A-G][#b]?)(-?\d)$/.exec(name);
  return m ? hz(12 * (parseInt(m[2], 10) + 1) + SEMI[m[1]]) : 0;
}
function chordOf(symbol: string) {
  const m = /^([A-G][#b]?)(maj7|m7|7|m|sus4|dim)?$/.exec(symbol);
  if (!m) throw new Error(`bad chord ${symbol}`);
  return { root: SEMI[m[1]], q: CHORD_QUALITY[m[2] || ''] };
}

/* Tracks. tempo = quarter-note BPM, tpb = tokens per beat (2 = eighths, 3 = 6/8), bpb = tokens per bar.
   melody: one string per bar, tokens = note | "." rest | "-" hold. chords: one symbol per bar.
   drums: pattern per bar (k kick, s brush, h hat, o open hat, r rim, x shaker). */
const TRACKS: Record<string, Track> = {
  title: { key: 'C', mode: 'maj', tempo: 84, bpb: 8, tpb: 2, surface: 'path', amb: 'wind', trim: 1, lead: 'keys', chords: ['C', 'Am', 'F', 'G', 'C', 'Em', 'F', 'G'],
    melody: ['E5 - G5 - C6 - A5 -', 'G5 - E5 - D5 - C5 -', 'A5 - C6 - A5 - F5 -', 'G5 - D5 - . . D5 E5', 'E5 - G5 - C6 - D6 -', 'E6 - D6 - B5 - G5 -', 'A5 - G5 - F5 - A5 -', 'G5 - - - D5 - E5 -'],
    bass: 'root', pad: 1, arp: 'up', arpV: 0.045, drums: null },
  opening: { key: 'A', mode: 'min', tempo: 72, bpb: 8, tpb: 2, surface: 'asphalt', amb: 'dusk', trim: 1, lead: 'keys', chords: ['Am', 'F', 'C', 'G', 'Am', 'F', 'G', 'C'],
    melody: ['C5 - E5 - A5 - G5 -', 'F5 - A5 - C6 - A5 -', 'G5 - E5 - C5 - E5 -', 'D5 - G5 - B5 - . .', 'C5 - E5 - A5 - C6 -', 'A5 - F5 - A5 - C6 -', 'B5 - G5 - D5 - G5 -', 'E5 - G5 - C6 - - -'],
    bass: 'root', pad: 1, arp: null, drums: null },
  travel: { key: 'C', mode: 'maj', tempo: 104, bpb: 8, tpb: 2, surface: 'path', amb: 'wind', trim: 1, lead: 'pick', chords: ['C', 'G', 'Am', 'F', 'C', 'G', 'F', 'G'],
    melody: ['E5 G5 E5 C5 E5 G5 C6 .', 'D5 G5 D5 B4 D5 G5 B5 .', 'C5 E5 C5 A4 C5 E5 A5 .', 'C5 F5 C5 A4 C5 F5 A5 .', 'E5 G5 C6 B5 A5 G5 E5 .', 'D5 G5 B5 A5 G5 F5 D5 .', 'F5 A5 C6 A5 F5 A5 C6 .', 'G5 B5 D6 B5 G5 . . .'],
    bass: 'walk', pad: 0.6, arp: null, drums: ['k.x.s.x.'] },
  ending: { key: 'C', mode: 'maj', tempo: 72, bpb: 8, tpb: 2, surface: 'sand', amb: 'sea', trim: 1, lead: 'keys', chords: ['C', 'G', 'Am', 'F', 'C', 'G', 'F', 'C'],
    melody: ['E5 . G5 . C6 . D6 .', 'D6 . B5 . G5 . B5 .', 'C6 . E6 . A5 . C6 .', 'A5 . C6 . F5 . A5 .', 'E6 . D6 . C6 . G5 .', 'B5 . D6 . G6 . D6 .', 'C6 . A5 . F5 . A5 .', 'E5 . G5 . C6 - - -'],
    bass: 'root', pad: 1.2, arp: 'up', arpV: 0.05, drums: null },
  // the five places
  area0: { key: 'A', mode: 'min', tempo: 92, bpb: 8, tpb: 2, surface: 'asphalt', amb: 'city', st: true, trim: 0.96, lead: 'keys', chords: ['Am', 'F', 'C', 'G', 'Am', 'F', 'Dm', 'E'],
    melody: ['E5 . A5 . C6 . B5 A5', 'A5 . . . F5 . G5 A5', 'G5 . E5 . C5 . D5 E5', 'D5 . . . B4 . D5 .', 'E5 . A5 . C6 . D6 C6', 'A5 . C6 . A5 . F5 .', 'D5 . F5 . A5 . F5 E5', 'E5 . . . G#5 . B5 .'],
    bass: 'rf', pad: 0.9, arp: null, drums: ['k.h.s.h.'] },
  area1: { key: 'C', mode: 'maj', tempo: 108, bpb: 8, tpb: 2, surface: 'grass', amb: 'park', st: true, trim: 0.9, lead: 'keys', chords: ['C', 'G', 'Am', 'F', 'C', 'G', 'F', 'G'],
    melody: ['E5 G5 C6 G5 E5 G5 C6 .', 'D5 G5 B5 G5 D5 G5 B5 .', 'C5 E5 A5 E5 C5 E5 A5 .', 'C5 F5 A5 F5 C5 F5 A5 C6', 'E5 G5 C6 E6 D6 C6 G5 E5', 'D5 G5 B5 D6 C6 B5 G5 D5', 'A5 C6 F6 E6 C6 A5 F5 A5', 'G5 B5 D6 B5 G5 . D5 .'],
    bass: 'rf', pad: 0.45, arp: 'up', arpV: 0.05, drums: ['x.x.x.xr'] },
  area2: { key: 'G', mode: 'maj', tempo: 78, bpb: 6, tpb: 2, surface: 'platform', amb: 'station', st: true, trim: 0.87, lead: 'bell', chords: ['G', 'Em', 'C', 'D', 'G', 'Em', 'Am', 'D'],
    melody: ['B5 - D6 - B5 .', 'G5 - B5 - E6 .', 'E6 - D6 - C6 .', 'A5 - F#5 - D5 .', 'G5 - B5 - D6 .', 'E6 - D6 - B5 .', 'C6 - E6 - A5 .', 'F#5 - A5 - D6 -'],
    bass: 'waltz', pad: 1.2, arp: 'pp', arpV: 0.04, drums: ['k.r.r.'] },
  area3: { key: 'G', mode: 'maj', tempo: 100, bpb: 8, tpb: 2, surface: 'path', amb: 'field', st: true, trim: 1, lead: 'pick', chords: ['G', 'C', 'G', 'D', 'Em', 'C', 'D', 'G'],
    melody: ['B4 . D5 G5 B5 . A5 G5', 'E5 . G5 . C6 . B5 A5', 'G5 . B5 . D6 . B5 G5', 'F#5 . A5 . D6 . C6 B5', 'E5 . G5 B5 E6 . D6 B5', 'C6 . B5 . G5 . E5 .', 'A5 . F#5 . D5 . E5 F#5', 'G5 . B5 . D6 . G6 .'],
    bass: 'rf', pad: 0.35, arp: 'broken', arpV: 0.05, drums: ['k.x.r.x.'] },
  area4: { key: 'F', mode: 'maj', tempo: 64, bpb: 6, tpb: 3, surface: 'sand', amb: 'sea', st: true, trim: 0.84, lead: 'keys', chords: ['F', 'C', 'Dm', 'Bb', 'F', 'C', 'Bb', 'C'],
    melody: ['A5 - - C6 - A5', 'G5 - - E5 - G5', 'F5 - - A5 - D6', 'D6 - - F6 - D6', 'C6 - - A5 - F5', 'E5 - - G5 - C6', 'D6 - - Bb5 - F5', 'G5 - - E5 - C5'],
    bass: 'rf', pad: 1, arp: 'pp', arpV: 0.045, drums: ['k.x.x.'] },
  // minigames: each has its own pulse
  road: { key: 'A', mode: 'min', tempo: 132, bpb: 8, tpb: 2, surface: 'asphalt', amb: 'traffic', st: true, trim: 0.91, lead: 'pick', chords: ['Am', 'Am', 'F', 'G', 'Am', 'Am', 'F', 'E'],
    melody: ['A5 . A5 C6 . A5 E5 .', 'A5 . A5 C6 . D6 C6 .', 'F5 . F5 A5 . C6 A5 .', 'G5 . B5 D6 . B5 G5 .', 'A5 C6 E6 C6 A5 . E5 .', 'A5 C6 E6 D6 C6 . A5 .', 'F5 A5 C6 A5 F5 . C5 .', 'E5 G#5 B5 E6 . B5 G#5 .'],
    bass: 'pulse', pad: 0.2, arp: null, drums: ['k.hhs.hk'] },
  race: { key: 'E', mode: 'min', tempo: 150, bpb: 8, tpb: 2, surface: 'asphalt', amb: null, st: true, trim: 0.84, lead: 'pick', chords: ['Em', 'C', 'G', 'D', 'Em', 'C', 'D', 'Em'],
    melody: ['E6 . B5 E6 . G6 F#6 E6', 'E6 . G5 C6 . E6 D6 C6', 'D6 . B5 G5 . B5 D6 G6', 'F#6 . D6 A5 . D6 F#6 A6', 'E6 G6 B6 G6 E6 . B5 .', 'C6 E6 G6 E6 C6 . G5 .', 'D6 F#6 A6 F#6 D6 . A5 .', 'E6 B5 G5 B5 E6 . . .'],
    bass: 'pulse', pad: 0.12, arp: 'up', arpV: 0.04, drums: ['khhkshhk'] },
  market: { key: 'C', mode: 'maj', tempo: 120, bpb: 8, tpb: 2, swing: 0.22, surface: 'wood', amb: 'harbor', st: true, trim: 1.05, lead: 'pick', chords: ['C', 'F', 'C', 'G', 'C', 'F', 'G', 'C'],
    melody: ['E5 . G5 E5 C6 . G5 .', 'F5 . A5 F5 C6 . A5 .', 'E5 . G5 E5 C6 . D6 E6', 'D6 . B5 G5 D6 . B5 .', 'G5 . C6 G5 E6 . C6 .', 'A5 . C6 A5 F6 . C6 .', 'D6 . B5 D6 G6 . F6 D6', 'C6 . G5 E5 C6 . . .'],
    bass: 'walk', pad: 0.2, arp: null, drums: ['k.h.s.hh'] },
  stealth: { key: 'D', mode: 'min', tempo: 100, bpb: 8, tpb: 2, surface: 'grass', amb: 'night', st: true, trim: 1.3, lead: 'pick', chords: ['Dm', 'Dm', 'Bb', 'A', 'Dm', 'Gm', 'A', 'Dm'],
    melody: ['D5 . . F5 . . A5 .', 'D5 . . F5 . . E5 .', 'Bb4 . . D5 . . F5 .', 'A4 . . C#5 . . E5 .', 'D5 . . F5 . . A5 .', 'G5 . . Bb5 . . D6 .', 'A5 . . E5 . . C#5 .', 'D5 . . . . . . .'],
    bass: 'sparse', pad: 0.4, arp: null, drums: ['r.....r.'] },
  home: { key: 'C', mode: 'maj', tempo: 76, bpb: 8, tpb: 2, surface: 'path', amb: 'wind', st: true, trim: 1.1, lead: 'keys', chords: ['C', 'F', 'G', 'C', 'Am', 'F', 'G', 'C'],
    melody: ['E5 . . G5 . . C6 .', 'A5 . . F5 . . A5 .', 'G5 . . B5 . . D6 .', 'E6 . . C6 . . G5 .', 'C6 . . E6 . . A5 .', 'F5 . . A5 . . C6 .', 'D6 . . B5 . . G5 .', 'E5 . . G5 . . C6 -'],
    bass: 'root', pad: 1, arp: 'up', arpV: 0.05, drums: null },
  sewer: { key: 'E', mode: 'min', tempo: 78, bpb: 8, tpb: 2, surface: 'stone', amb: 'sewer', st: true, trim: 1.13, lead: 'keys', chords: ['Em', 'Em', 'Am', 'D', 'Em', 'Am', 'B7', 'Em'],
    melody: ['E5 . . . G5 . B5 .', 'E5 . . . B5 . G5 .', 'C6 . . . G5 . E5 .', 'D6 . . . A5 . F#5 .', 'E5 . G5 . B5 . E6 .', 'A5 . C6 . E6 . C6 .', 'B5 . D#6 . F#6 . D#6 .', 'E6 . . . . . . .'],
    bass: 'sparse', pad: 0.8, arp: null, drums: null },
  river: { key: 'G', mode: 'maj', tempo: 96, bpb: 8, tpb: 2, surface: 'wood', amb: 'river', st: true, trim: 1.08, lead: 'keys', chords: ['G', 'Em', 'C', 'D', 'G', 'Em', 'Am', 'D'],
    melody: ['D6 . B5 . G5 . B5 .', 'E6 . B5 . G5 . B5 .', 'E6 . G6 . C6 . E6 .', 'F#6 . D6 . A5 . D6 .', 'G6 . D6 . B5 . D6 .', 'B5 . E6 . G6 . E6 .', 'A5 . C6 . E6 . C6 .', 'D6 . A5 . F#5 . A5 .'],
    bass: 'root', pad: 0.5, arp: 'pp', arpV: 0.06, drums: null },
};
export type TrackName = keyof typeof TRACKS;

let ctx: AudioContext | null = null;
let master: GainNode; let bgmBus: Bus; let sfxBus: Bus; let ambBus: Bus; let verbIn: GainNode; let noiseBuf: AudioBuffer;
let muted = (() => { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; } })();
let scale: number[] = [];
let surface: Surface = 'asphalt';
let ambience: Ambience | null = null;
let timer = 0;
type Playing = { key: string; def: Track; bpb: number; bars: number; dt: number; chords: Array<{ root: number; q: number[] }>; lead: string[][]; idx: number; next: number; gain: GainNode };
let current: Playing | null = null;

function setKey(root: string, mode: 'maj' | 'min') {
  let base = 72 + SEMI[root];
  if (SEMI[root] > 6) base -= 12;
  scale = PENTA[mode].map((i) => hz(base + i));
}

function makeBus(gain: number, send: number) {
  const g = ctx!.createGain(); g.gain.value = gain; g.connect(master);
  const s = ctx!.createGain(); s.gain.value = send; g.connect(s); s.connect(verbIn);
  return g;
}

function init() {
  if (ctx) return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    ctx = new AudioCtx();
    // Gentle glue compressor (slow attack keeps short effect transients) and a soft clipper as the safety net.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 14; comp.ratio.value = 2.4; comp.attack.value = 0.02; comp.release.value = 0.25;
    const clip = ctx.createWaveShaper(); const curve = new Float32Array(2048);
    for (let i = 0; i < curve.length; i += 1) { const x = i / (curve.length - 1) * 2 - 1; const ax = Math.abs(x); curve[i] = ax < 0.6 ? x : Math.sign(x) * (0.6 + 0.4 * Math.tanh((ax - 0.6) / 0.4)); }
    clip.curve = curve;
    comp.connect(clip); clip.connect(ctx.destination);
    master = ctx.createGain(); master.gain.value = muted ? 0 : T.seaAudio.masterVolume; master.connect(comp);
    // One shared reverb "room" keeps every place in the same world.
    verbIn = ctx.createGain();
    const conv = ctx.createConvolver(); const len = Math.floor(ctx.sampleRate * 2); const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    const fade = Math.floor(ctx.sampleRate * 0.015);
    for (let c = 0; c < 2; c += 1) { const d = ir.getChannelData(c); for (let i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6) * (i < fade ? i / fade : 1); }
    conv.buffer = ir;
    const verbLp = ctx.createBiquadFilter(); verbLp.type = 'lowpass'; verbLp.frequency.value = 4200;
    verbIn.connect(conv); conv.connect(verbLp); verbLp.connect(master);
    bgmBus = makeBus(T.seaAudio.musicVolume, 0.3);
    sfxBus = makeBus(T.seaAudio.effectVolume, 0.14);
    ambBus = makeBus(T.seaAudio.ambienceVolume, 0.18);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i += 1) nd[i] = Math.random() * 2 - 1;
    setKey('C', 'maj');
  } catch (error) {
    console.warn('Web Audio not supported', error);
    ctx = null;
  }
}

// Browsers only allow audio after a user gesture; call this from input handlers.
export function ensureAudio() {
  if (!ctx) init();
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => undefined);
}

/* ---------- voices (one instrument family) ---------- */
function partial(type: OscillatorType, f: number, t: number, peak: number, decay: number, dest: AudioNode, att = 0.004) {
  const c = ctx!; const o = c.createOscillator(); const g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + att);
  g.gain.exponentialRampToValueAtTime(0.0001, t + att + decay);
  o.connect(g); g.connect(dest); o.start(t); o.stop(t + att + decay + 0.05);
}
function noiseBurst(t: number, dur: number, ftype: BiquadFilterType, freq: number, q: number, v: number, dest: AudioNode, freqEnd?: number) {
  const c = ctx!; const src = c.createBufferSource(); src.buffer = noiseBuf;
  const f = c.createBiquadFilter(); f.type = ftype; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(v, 0.0002), t + Math.min(0.01, dur * 0.3));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(dest);
  src.start(t, Math.random() * (noiseBuf.duration - dur - 0.1)); src.stop(t + dur + 0.05);
}
const VOICE: Record<Voice | 'pad' | 'bass', (t: number, f: number, dur: number, v: number, d: AudioNode) => void> = {
  keys(t, f, dur, v, d) { const dc = Math.min(1.4, Math.max(0.45, dur * 1.5)); partial('sine', f, t, v, dc, d); partial('sine', f * 2, t, v * 0.2, dc * 0.45, d); partial('sine', f * 5.4, t, v * 0.05, 0.12, d); },
  pick(t, f, dur, v, d) { const dc = Math.min(0.9, Math.max(0.25, dur * 0.9)); partial('triangle', f, t, v, dc, d, 0.003); partial('sine', f * 2, t, v * 0.35, dc * 0.5, d, 0.003); partial('square', f, t, v * 0.05, 0.04, d, 0.002); },
  bell(t, f, _dur, v, d) { partial('sine', f, t, v, 1.6, d); partial('sine', f * 2.01, t, v * 0.35, 1, d); partial('sine', f * 2.76, t, v * 0.2, 0.5, d); partial('sine', f * 4.07, t, v * 0.1, 0.25, d); },
  pad(t, f, dur, v, d) {
    const c = ctx!; const g = c.createGain(); const lp = c.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = Math.min(1300, f * 3.2); lp.Q.value = 0.4;
    [-6, 6].forEach((cents) => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = cents; o.connect(lp); o.start(t); o.stop(t + dur + 0.9); });
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + Math.min(0.5, dur * 0.4)); g.gain.setValueAtTime(v, t + dur * 0.7); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.8);
    lp.connect(g); g.connect(d);
  },
  bass(t, f, dur, v, d) { const dc = Math.min(1.2, Math.max(0.18, dur * 0.9)); partial('triangle', f, t, v, dc, d, 0.01); partial('sine', f, t, v * 0.7, dc, d, 0.01); },
};
const DRUM: Record<string, (t: number, v: number, d: AudioNode) => void> = {
  k(t, v, d) {
    const c = ctx!; const o = c.createOscillator(); const g = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.12);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    o.connect(g); g.connect(d); o.start(t); o.stop(t + 0.3);
  },
  s(t, v, d) { noiseBurst(t, 0.12, 'bandpass', 2300, 0.6, v * 0.9, d); },
  h(t, v, d) { noiseBurst(t, 0.035, 'highpass', 7000, 0.7, v * 0.5, d); },
  o(t, v, d) { noiseBurst(t, 0.13, 'highpass', 6500, 0.7, v * 0.45, d); },
  r(t, v, d) { partial('triangle', 1650, t, v * 0.5, 0.035, d, 0.002); noiseBurst(t, 0.02, 'highpass', 3500, 0.7, v * 0.2, d); },
  x(t, v, d) { noiseBurst(t, 0.055, 'bandpass', 6000, 0.9, v * 0.5, d); },
};

/* ---------- ambience beds (the "place" under the music) ---------- */
function panner(v: number) { if (!ctx!.createStereoPanner) return null; const p = ctx!.createStereoPanner(); p.pan.value = v; return p; }
function out(node: AudioNode, dest: AudioNode, panValue?: number) { const p = panValue === undefined ? null : panner(panValue); if (p) { node.connect(p); p.connect(dest); } else node.connect(dest); }
function blip(f0: number, f1: number, t: number, dur: number, v: number, dest: AudioNode, panValue?: number) {
  const c = ctx!; const o = c.createOscillator(); const g = c.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(v, 0.0002), t + dur * 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); out(g, dest, panValue); o.start(t); o.stop(t + dur + 0.05);
}
function swell(t: number, dur: number, ftype: BiquadFilterType, f0: number, f1: number, v: number, dest: AudioNode, panValue?: number) {
  const c = ctx!; const src = c.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = c.createBiquadFilter(); f.type = ftype; f.frequency.setValueAtTime(f0, t); f.frequency.linearRampToValueAtTime(f1, t + dur * 0.5); f.frequency.linearRampToValueAtTime(f0, t + dur);
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + dur * 0.45); g.gain.linearRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); out(g, dest, panValue); src.start(t); src.stop(t + dur + 0.1);
}
const EVENTS: Record<string, (d: AudioNode) => void> = {
  bird(d) { const t = ctx!.currentTime; const p = rnd(-0.8, 0.8); const base = rnd(2600, 3900); const n = 2 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i += 1) blip(base * rnd(0.92, 1.08), base * rnd(1.15, 1.45), t + i * 0.11, 0.08, 0.035, d, p); },
  cricket(d) { const t = ctx!.currentTime; const p = rnd(-0.9, 0.9); for (let i = 0; i < 3; i += 1) blip(4400, 4300, t + i * 0.06, 0.03, 0.018, d, p); },
  gull(d) { const t = ctx!.currentTime; const p = rnd(-0.8, 0.8); blip(1300, 2300, t, 0.2, 0.045, d, p); blip(2300, 1000, t + 0.2, 0.34, 0.04, d, p); },
  drip(d) { const t = ctx!.currentTime; const p = rnd(-0.6, 0.6); const f = rnd(1100, 1700); blip(f, f * 0.5, t, 0.12, 0.06, d, p); blip(f * 0.9, f * 0.45, t + 0.2, 0.12, 0.025, d, p); },
  plink(d) { VOICE.keys(ctx!.currentTime, pick(scale.slice(2, 8)), 0.4, 0.03, d); },
  carPass(d) {
    const c = ctx!; const t = c.currentTime; const dir = Math.random() < 0.5 ? -1 : 1; const src = c.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.7; f.frequency.setValueAtTime(260, t); f.frequency.linearRampToValueAtTime(640, t + 1.5); f.frequency.linearRampToValueAtTime(240, t + 3);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.07, t + 1.4); g.gain.linearRampToValueAtTime(0.0001, t + 3);
    src.connect(f); f.connect(g);
    const p = panner(-0.7 * dir); if (p) { p.pan.linearRampToValueAtTime(0.7 * dir, t + 3); g.connect(p); p.connect(d); } else g.connect(d);
    src.start(t); src.stop(t + 3.1);
  },
  trainPass(d) { const t = ctx!.currentTime; swell(t, 7, 'lowpass', 140, 260, 0.13, d, rnd(-0.5, 0.5)); for (let i = 0; i < 14; i += 1) noiseBurst(t + 1.2 + i * 0.28, 0.025, 'highpass', 2500, 0.6, 0.025 * Math.sin(Math.PI * (i + 1) / 15), d); },
  stationBell(d) { const t = ctx!.currentTime; VOICE.bell(t, noteHz('G5'), 1, 0.05, d); VOICE.bell(t + 0.85, noteHz('D5'), 1, 0.05, d); },
  wave(d) { swell(ctx!.currentTime, rnd(5, 7), 'lowpass', 320, 1300, 0.09, d, rnd(-0.6, 0.6)); },
  heart(d) { const t = ctx!.currentTime; partial('sine', 56, t, 0.13, 0.13, d); partial('sine', 52, t + 0.17, 0.1, 0.13, d); },
};
function bed(a: Ambience, ftype: BiquadFilterType, freq: number, q: number, v: number, lfoRate: number, lfoDepth: number) {
  const c = ctx!; const src = c.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = c.createBiquadFilter(); f.type = ftype; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain(); g.gain.value = v;
  src.connect(f); f.connect(g); g.connect(a.gain); src.start();
  a.nodes.push(src);
  if (lfoRate) { const l = c.createOscillator(); const ld = c.createGain(); l.frequency.value = lfoRate; ld.gain.value = lfoDepth; l.connect(ld); ld.connect(g.gain); l.start(); a.nodes.push(l); }
}
function every(a: Ambience, lo: number, hi: number, event: (d: AudioNode) => void) {
  const loop = () => { if (!a.alive) return; try { event(a.gain); } catch { /* one missed ambience event is harmless */ } a.timers.push(window.setTimeout(loop, rnd(lo, hi) * 1000)); };
  a.timers.push(window.setTimeout(loop, rnd(0.3, 1.2) * 1000));
}
const AMBIENCE: Record<AmbienceKind, (a: Ambience) => void> = {
  city(a) { bed(a, 'lowpass', 220, 0.7, 0.1, 0.07, 0.03); bed(a, 'bandpass', 900, 1, 0.012, 0.11, 0.008); every(a, 6, 13, EVENTS.carPass); },
  traffic(a) { bed(a, 'lowpass', 400, 0.7, 0.13, 0.3, 0.05); every(a, 1.8, 4.5, EVENTS.carPass); },
  park(a) { bed(a, 'bandpass', 700, 0.5, 0.03, 0.12, 0.02); every(a, 1.2, 3.5, EVENTS.bird); },
  station(a) { bed(a, 'lowpass', 160, 0.7, 0.09, 0.05, 0.02); every(a, 12, 22, EVENTS.trainPass); every(a, 15, 30, EVENTS.stationBell); },
  field(a) { bed(a, 'bandpass', 500, 0.6, 0.05, 0.09, 0.035); every(a, 0.6, 1.6, EVENTS.cricket); },
  sea(a) { bed(a, 'lowpass', 500, 0.6, 0.03, 0.08, 0.015); every(a, 4.5, 7.5, EVENTS.wave); every(a, 8, 16, EVENTS.gull); },
  harbor(a) { bed(a, 'bandpass', 600, 0.6, 0.03, 0.2, 0.01); every(a, 5, 8, EVENTS.wave); every(a, 3, 7, EVENTS.gull); },
  night(a) { bed(a, 'lowpass', 120, 0.7, 0.05, 0.05, 0.02); every(a, 1.1, 1.1, EVENTS.heart); every(a, 0.9, 2.2, EVENTS.cricket); },
  dusk(a) { bed(a, 'lowpass', 160, 0.7, 0.06, 0.06, 0.02); every(a, 1.4, 3.2, EVENTS.cricket); },
  sewer(a) { bed(a, 'lowpass', 180, 0.8, 0.08, 0.05, 0.03); every(a, 1.4, 3.6, EVENTS.drip); },
  river(a) { bed(a, 'bandpass', 1100, 0.4, 0.06, 0.3, 0.03); bed(a, 'highpass', 3500, 0.5, 0.012, 0.17, 0.006); every(a, 1.5, 4, EVENTS.plink); },
  wind(a) { bed(a, 'bandpass', 450, 0.5, 0.04, 0.08, 0.03); every(a, 8, 16, EVENTS.bird); },
};
function stopAmbience() {
  const a = ambience; if (!a || !ctx) return;
  ambience = null; a.alive = false;
  a.timers.forEach((id) => clearTimeout(id));
  const now = ctx.currentTime;
  a.gain.gain.cancelScheduledValues(now); a.gain.gain.setValueAtTime(a.gain.gain.value, now); a.gain.gain.linearRampToValueAtTime(0.0001, now + 0.8);
  window.setTimeout(() => { a.nodes.forEach((n) => { try { n.stop(); } catch { /* already stopped */ } }); try { a.gain.disconnect(); } catch { /* already disconnected */ } }, 1000);
}
function startAmbience(kind: AmbienceKind | null) {
  stopAmbience();
  if (!ctx || !kind) return;
  const a: Ambience = { alive: true, nodes: [], timers: [], gain: ctx.createGain() };
  a.gain.gain.setValueAtTime(0.0001, ctx.currentTime); a.gain.gain.linearRampToValueAtTime(1, ctx.currentTime + 1.5);
  a.gain.connect(ambBus);
  ambience = a;
  AMBIENCE[kind](a);
}

/* ---------- scheduler ---------- */
function bassEvent(style: Track['bass'], pos: number, bpb: number, ch: { root: number; q: number[] }): [number, number, number] | null {
  const r = 36 + ch.root; const q = ch.q;
  switch (style) {
    case 'root': return pos === 0 ? [r, bpb * 0.9, 1] : null;
    case 'rf': if (pos === 0) return [r, bpb / 2 - 0.5, 1]; if (pos === (bpb === 6 ? 3 : 4)) return [r + q[2], bpb / 2 - 0.5, 0.8]; return null;
    case 'pulse': return [r + (pos % 4 === 2 ? 12 : 0), 0.9, pos % 2 ? 0.55 : 0.9];
    case 'walk': if (pos % 2) return null; return [r + [0, q[1], q[2], q[1]][(pos / 2) % 4 | 0], 1.8, pos === 0 ? 1 : 0.8];
    case 'waltz': if (pos === 0) return [r, 1.9, 1]; if (pos === 2 || pos === 4) return [48 + ch.root + (pos === 2 ? q[1] : q[2]), 1.2, 0.45]; return null;
    case 'sparse': return pos === 0 ? [r, 3.2, 1] : (pos === 5 ? [r + q[2], 1.6, 0.6] : null);
    default: return null;
  }
}
function arpEvent(style: Track['arp'], pos: number, ch: { root: number; q: number[] }) {
  const tones = ch.q.concat([ch.q[0] + 12]).map((i) => 60 + ch.root + i);
  if (style === 'up') return pos % 2 === 0 ? tones[(pos / 2) % tones.length | 0] + 12 : null;
  if (style === 'pp') { const seq = [0, 1, 2, 3, 2, 1]; return pos % 2 === 0 ? tones[seq[(pos / 2) % seq.length | 0] % tones.length] + 12 : null; }
  if (style === 'broken') { const seq = [0, 2, 1, 2]; return pos % 2 === 1 ? tones[seq[(pos / 2) % 4 | 0] % tones.length] : null; }
  return null;
}
function playStep(p: Playing, when: number) {
  const d = p.def; const g = p.gain; const pos = p.idx % p.bpb; const bar = Math.floor(p.idx / p.bpb) % p.bars; const ch = p.chords[bar]; const dt = p.dt;
  const t = when + ((d.swing && pos % 2 === 1) ? d.swing * dt : 0);
  if (pos === 0 && d.pad > 0) ch.q.map((i) => 48 + ch.root + i).forEach((m) => VOICE.pad(when, hz(m), p.bpb * dt, 0.02 * d.pad, g));
  const token = p.lead[bar][pos];
  if (token && token !== '.' && token !== '-') {
    let hold = 1; while (p.lead[bar][pos + hold] === '-') hold += 1;
    VOICE[d.lead](t + rnd(-0.005, 0.005), noteHz(token), hold * dt, 0.15 * rnd(0.9, 1.05), g);
  }
  const be = bassEvent(d.bass, pos, p.bpb, ch);
  if (be) VOICE.bass(t, hz(be[0]), be[1] * dt, 0.2 * be[2], g);
  if (d.arp) { const am = arpEvent(d.arp, pos, ch); if (am) VOICE[d.lead === 'pick' ? 'pick' : 'keys'](t, hz(am), 0.6, (d.arpV || 0.05) * rnd(0.85, 1.05), g); }
  const patterns = d.drums ?? [];
  if (patterns.length) { const pattern = patterns[bar % patterns.length]; const c = pattern[pos % pattern.length]; if (c !== '.' && DRUM[c]) DRUM[c](t, DRUM_VOL[c] * rnd(0.85, 1.05), g); }
}
function pump() {
  if (!ctx || !current) return;
  const until = ctx.currentTime + LOOKAHEAD;
  let guard = 0;
  while (current.next < until && guard < 400) { guard += 1; playStep(current, current.next); current.next += current.dt; current.idx += 1; }
}
// A short bell arpeggio in the new key when the music changes place.
function stinger(def: Track) {
  const base = 72 + SEMI[def.key] - (SEMI[def.key] > 6 ? 12 : 0); const third = def.mode === 'min' ? 3 : 4; const t = ctx!.currentTime + 0.05;
  [0, third, 7, 12].forEach((iv, i) => VOICE.bell(t + i * 0.09, hz(base + iv), 1, 0.07, bgmBus));
}

export function playMusic(name: TrackName) {
  ensureAudio();
  if (!ctx || current?.key === name) return;
  const def = TRACKS[name];
  if (!def) return;
  const hadTrack = !!current;
  if (current) {
    const old = current.gain; const now = ctx.currentTime;
    old.gain.cancelScheduledValues(now); old.gain.setValueAtTime(old.gain.value, now); old.gain.linearRampToValueAtTime(0.0001, now + 0.6);
    window.setTimeout(() => { try { old.disconnect(); } catch { /* already disconnected */ } }, 1500);
  }
  const lead = def.melody.map((bar) => bar.trim().split(/\s+/));
  const now = ctx.currentTime; const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now); gain.gain.linearRampToValueAtTime(def.trim || 1, now + 0.6);
  gain.connect(bgmBus);
  current = { key: name, def, bpb: def.bpb, bars: def.chords.length, dt: 60 / (def.tempo * def.tpb), chords: def.chords.map(chordOf), lead, idx: 0, next: now + 0.08, gain };
  surface = def.surface;
  setKey(def.key, def.mode);
  startAmbience(def.amb);
  if (def.st && hadTrack) stinger(def);
  if (!timer) timer = window.setInterval(pump, TICK_MS);
  pump();
}

export function stopMusic() {
  if (current && ctx) {
    const g = current.gain; const now = ctx.currentTime;
    g.gain.cancelScheduledValues(now); g.gain.setValueAtTime(g.gain.value, now); g.gain.linearRampToValueAtTime(0.0001, now + 0.5);
    window.setTimeout(() => { try { g.disconnect(); } catch { /* already disconnected */ } }, 800);
  }
  current = null;
  if (timer) { clearInterval(timer); timer = 0; }
  stopAmbience();
}

export function isMuted() { return muted; }

export function toggleMute() {
  ensureAudio();
  muted = !muted;
  try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch { /* the choice just won't persist */ }
  if (master && ctx) master.gain.setValueAtTime(muted ? 0 : T.seaAudio.masterVolume, ctx.currentTime);
  return muted;
}

/* ---------- sound effects (same voices and room, pitched into the current place's key) ---------- */
const ready = () => { ensureAudio(); return !!ctx && !muted; };
const note = (i: number) => scale[Math.min(i, scale.length - 1)] || 523.25;
const STEP: Record<Surface, (t: number) => void> = {
  asphalt(t) { noiseBurst(t, 0.03, 'bandpass', 2200, 1, 0.28, sfxBus); partial('sine', 170 * rnd(0.9, 1.1), t, 0.2, 0.03, sfxBus, 0.002); },
  grass(t) { noiseBurst(t, 0.07, 'highpass', 2600, 0.5, 0.2 * rnd(0.8, 1.1), sfxBus); },
  platform(t) { partial('triangle', 430 * rnd(0.92, 1.08), t, 0.2, 0.02, sfxBus, 0.002); noiseBurst(t, 0.02, 'highpass', 3000, 0.7, 0.2, sfxBus); },
  path(t) { noiseBurst(t, 0.055, 'lowpass', 900, 0.6, 0.3 * rnd(0.8, 1.1), sfxBus); },
  sand(t) { noiseBurst(t, 0.04, 'bandpass', 3000, 0.8, 0.18, sfxBus); noiseBurst(t + 0.035, 0.05, 'bandpass', 2400, 0.8, 0.16, sfxBus); },
  wood(t) { partial('sine', 230 * rnd(0.9, 1.1), t, 0.26, 0.05, sfxBus, 0.002); noiseBurst(t, 0.02, 'lowpass', 1500, 0.6, 0.14, sfxBus); },
  stone(t) { noiseBurst(t, 0.03, 'bandpass', 1800, 1, 0.22, sfxBus); partial('sine', 1250 * rnd(0.95, 1.05), t + 0.05, 0.05, 0.1, sfxBus); },
};

export const sfx = {
  meow(happy = false) {
    if (!ready()) return;
    const c = ctx!; const now = c.currentTime; const o = c.createOscillator(); const g = c.createGain(); const lp = c.createBiquadFilter();
    o.type = 'sine'; lp.type = 'lowpass'; lp.frequency.value = 3200;
    const s = happy ? 640 : 490; const m = happy ? 960 : 810; const e = happy ? 730 : 540; const dur = happy ? 0.26 : 0.32;
    o.frequency.setValueAtTime(s, now); o.frequency.linearRampToValueAtTime(m, now + 0.11); o.frequency.linearRampToValueAtTime(e, now + dur);
    g.gain.setValueAtTime(0.001, now); g.gain.linearRampToValueAtTime(0.4, now + 0.06); g.gain.linearRampToValueAtTime(0.001, now + dur);
    o.connect(lp); lp.connect(g); g.connect(sfxBus); o.start(now); o.stop(now + dur + 0.04);
  },
  step() { if (ready()) STEP[surface](ctx!.currentTime); },
  jump() {
    if (!ready()) return;
    const c = ctx!; const now = c.currentTime; const o = c.createOscillator(); const g = c.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(240, now); o.frequency.exponentialRampToValueAtTime(690, now + 0.15);
    g.gain.setValueAtTime(0.5, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    o.connect(g); g.connect(sfxBus); o.start(now); o.stop(now + 0.17);
  },
  land() { if (!ready()) return; const t = ctx!.currentTime; partial('triangle', 125, t, 0.55, 0.07, sfxBus, 0.005); STEP[surface](t); },
  hit() { if (!ready()) return; const t = ctx!.currentTime; partial('sawtooth', 85, t, 0.65, 0.18, sfxBus, 0.01); noiseBurst(t, 0.18, 'lowpass', 420, 0.7, 0.55, sfxBus); },
  pickup() { if (!ready()) return; const t = ctx!.currentTime; [2, 4, 7].forEach((i, k) => VOICE.keys(t + k * 0.055, note(i), 0.3, 0.22, sfxBus)); },
  talk() { if (!ready()) return; partial('sine', note(2 + Math.floor(Math.random() * 5)) * 1.2, ctx!.currentTime, T.seaAudio.talkVolume, 0.03, sfxBus, 0.004); },
  click() { if (!ready()) return; partial('triangle', note(2) * 1.2, ctx!.currentTime, 0.6, 0.04, sfxBus, 0.003); },
  horn() {
    if (!ready()) return;
    const t = ctx!.currentTime; const lp = ctx!.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800; lp.connect(sfxBus);
    partial('sawtooth', 350, t, 0.36, 0.22, lp, 0.01); partial('sawtooth', 440, t, 0.36, 0.22, lp, 0.01);
  },
  bark() {
    if (!ready()) return;
    const c = ctx!; const t = c.currentTime; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1300; lp.connect(sfxBus);
    const o = c.createOscillator(); const g = c.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(300, t); o.frequency.exponentialRampToValueAtTime(170, t + 0.14);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g); g.connect(lp); o.start(t); o.stop(t + 0.22);
    noiseBurst(t, 0.09, 'bandpass', 900, 0.8, 0.25, sfxBus);
  },
  splash() { if (!ready()) return; const t = ctx!.currentTime; noiseBurst(t, 0.24, 'lowpass', 1800, 0.6, 0.5, sfxBus); partial('sine', 190, t, 0.36, 0.14, sfxBus, 0.005); },
  whoosh() { if (ready()) noiseBurst(ctx!.currentTime, 0.14, 'bandpass', 400, 0.9, 0.6, sfxBus, 1600); },
  chime() { if (!ready()) return; const t = ctx!.currentTime; [0, 2, 4, 7].forEach((i, k) => VOICE.bell(t + k * 0.075, note(i), 1, 0.14, sfxBus)); },
  fanfare() {
    if (!ready()) return;
    const t = ctx!.currentTime;
    [0, 2, 4, 7].forEach((i, k) => VOICE.keys(t + k * 0.105, note(i), k === 3 ? 0.8 : 0.2, 0.27, sfxBus));
    [0, 4, 7].forEach((i) => VOICE.pad(t, note(i) / 2, 0.9, 0.035, sfxBus));
    VOICE.bell(t + 0.32, note(9), 1, 0.12, sfxBus);
  },
};

// Sound for an on-screen sound word (cutscene captions, countdowns, stage callouts).
export function sfxForCaption(text: string) {
  if (/덜컹|털썩|쾅/.test(text)) { sfx.hit(); return 'hit'; }
  if (text.includes('멍!')) { sfx.bark(); return 'bark'; }
  if (text === '3' || text === '2' || text === '1') { sfx.click(); return 'count'; }
  if (/출발|시작/.test(text)) { sfx.chime(); return 'go'; }
  if (text.includes('야옹')) { sfx.meow(true); return 'meow'; }
  return null;
}
