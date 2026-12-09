import { T } from './adventureConfig';

type Chapter = 'market' | 'park' | 'river' | 'construction';
type MusicView = 'game' | 'menu';
type Effect = 'typing' | 'button' | 'pickup' | 'deliver' | 'bump' | 'splash' | 'warning' | 'drop' | 'horn' | 'unlock' | 'memory' | 'door';

const MUTE_KEY = 'little-cats-journey-muted-v1';
// Internal audio constants: musical pitch tables and short sequencer scheduling intervals.
const pentatonic = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99, 880];
const melodyPattern = [5, 7, 8, 7, 5, -1, 7, 8, 9, 8, 7, -1, 5, 7, 8, 5, 3, -1, 5, 7, 8, 7, 5, -1, 3, 5, 7, 5, 3, -1, 2, 3];
const bassRoots = [130.81, 196, 220, 174.61];
const schedulerIntervalMs = 25;
const scheduleAheadSeconds = 0.12;

let context: AudioContext | null = null;
let musicBus: GainNode | null = null;
let effectsBus: GainNode | null = null;
let scheduler: number | undefined;
let musicStep = 0;
let nextNoteTime = 0;
let activeChapter: Chapter = 'market';
let musicView: MusicView = 'menu';
let dialogueDucked = false;
let audioEnabled = false;
let backgroundPaused = false;
let muted = readMute();
let mixFingerprint = '';
const activeSources = new Set<AudioScheduledSourceNode>();

function readMute() {
  try {
    return localStorage.getItem(MUTE_KEY) === 'true';
  } catch {
    return false;
  }
}

function ensureAudio() {
  if (!context) {
    context = new AudioContext();
    musicBus = context.createGain();
    effectsBus = context.createGain();
    musicBus.connect(context.destination);
    effectsBus.connect(context.destination);
  }
  if (context.state === 'suspended') void context.resume();
  return context;
}

function applyMix() {
  if (!context || !musicBus || !effectsBus) return;
  const musicScale = musicView === 'menu' ? T.sound.menuVolume : T.sound.musicVolume;
  const duck = dialogueDucked ? T.sound.dialogueDuck : 1;
  const musicGain = muted ? 0 : T.sound.masterVolume * musicScale * duck;
  const effectsGain = muted ? 0 : T.sound.masterVolume * T.sound.effectVolume;
  const fingerprint = `${musicGain}|${effectsGain}`;
  if (fingerprint === mixFingerprint) return;
  mixFingerprint = fingerprint;
  const now = context.currentTime;
  musicBus.gain.setTargetAtTime(musicGain, now, 0.035);
  effectsBus.gain.setTargetAtTime(effectsGain, now, 0.02);
}

function connectSource(source: AudioScheduledSourceNode, bus: AudioNode) {
  activeSources.add(source);
  source.addEventListener('ended', () => activeSources.delete(source), { once: true });
  source.connect(bus);
}

function scheduleTone(frequency: number, duration: number, wave: OscillatorType, volume: number, at: number, endFrequency?: number, bus: AudioNode | null = effectsBus) {
  const ctx = ensureAudio();
  if (!bus) return;
  const oscillator = ctx.createOscillator();
  const envelope = ctx.createGain();
  oscillator.type = wave;
  oscillator.frequency.setValueAtTime(frequency, at);
  if (endFrequency !== undefined) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, at + duration);
  envelope.gain.setValueAtTime(0.0001, at);
  envelope.gain.linearRampToValueAtTime(Math.max(0.0002, volume), at + Math.min(0.012, duration / 3));
  envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  connectSource(oscillator, envelope);
  envelope.connect(bus);
  oscillator.start(at);
  oscillator.stop(at + duration + 0.01);
}

function scheduleSoftNoise(at: number, bus: AudioNode | null = effectsBus, peak = 0.24) {
  const ctx = ensureAudio();
  if (!bus) return;
  const duration = 0.13;
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * duration), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let index = 0; index < data.length; index += 1) data[index] = (Math.random() * 2 - 1) * (1 - index / data.length);
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const envelope = ctx.createGain();
  source.buffer = buffer;
  filter.type = 'lowpass';
  filter.frequency.value = 820;
  envelope.gain.setValueAtTime(0.0001, at);
  envelope.gain.linearRampToValueAtTime(peak, at + 0.012);
  envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  connectSource(source, filter);
  filter.connect(envelope);
  envelope.connect(bus);
  source.start(at);
  source.stop(at + duration + 0.01);
}

function scheduleMusicStep() {
  if (!context || !musicBus) return;
  const step = musicStep % 64;
  const bar = Math.floor(step / 8);
  const eighthSeconds = 60 / (activeChapter === 'market' ? T.sound.marketBpm : activeChapter === 'construction' ? T.sound.marketBpm + T.advanced.constructionBpmDelta : T.sound.parkBpm) / 2;
  if (activeChapter === 'market' || activeChapter === 'construction' || step % 2 === 0) {
    const phraseIndex = activeChapter === 'market' || activeChapter === 'construction' ? step % melodyPattern.length : Math.floor(step / 2) % melodyPattern.length;
    const degree = melodyPattern[phraseIndex];
    if (degree >= 0) {
      const noteLength = activeChapter === 'market' || activeChapter === 'construction' ? eighthSeconds * 0.62 : eighthSeconds * 1.72;
      const noteVolume = activeChapter === 'market' ? 0.125 : activeChapter === 'river' ? 0.095 : activeChapter === 'construction' ? 0.115 : 0.105;
      scheduleTone(pentatonic[degree], noteLength, 'square', noteVolume, nextNoteTime, undefined, musicBus);
      if (activeChapter === 'river' && step % 4 === 0) scheduleTone(pentatonic[(degree + 5) % pentatonic.length] * 2, 0.34, 'sine', 0.055, nextNoteTime + 0.025, undefined, musicBus);
      if (activeChapter === 'construction' && step % 2 === 0) scheduleSoftNoise(nextNoteTime, musicBus, 0.035);
    }
  }
  if (step % 4 === 0) {
    const root = bassRoots[bar % bassRoots.length];
    const bassLength = eighthSeconds * (activeChapter === 'market' || activeChapter === 'construction' ? 1.75 : 3.35);
    scheduleTone(root, bassLength, 'triangle', 0.12, nextNoteTime, undefined, musicBus);
  }
  musicStep = (musicStep + 1) % 64;
  nextNoteTime += eighthSeconds;
}

function startScheduler() {
  if (scheduler !== undefined || !context) return;
  nextNoteTime = context.currentTime + 0.04;
  scheduler = window.setInterval(() => {
    if (!context || context.state !== 'running') return;
    applyMix();
    while (nextNoteTime < context.currentTime + scheduleAheadSeconds) scheduleMusicStep();
  }, schedulerIntervalMs);
}

function pauseForBackground() {
  if (!context || backgroundPaused) return;
  backgroundPaused = true;
  if (scheduler !== undefined) window.clearInterval(scheduler);
  scheduler = undefined;
  for (const source of activeSources) {
    try { source.stop(); } catch { /* A note may already have ended. */ }
  }
  activeSources.clear();
  void context.suspend();
}

function resumeFromBackground() {
  if (!backgroundPaused || !context) return;
  backgroundPaused = false;
  void context.resume().then(() => {
    if (audioEnabled) {
      applyMix();
      startScheduler();
    }
  });
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseForBackground();
    else resumeFromBackground();
  });
}

export function startMusic(chapter: Chapter = 'market') {
  audioEnabled = true;
  activeChapter = chapter;
  musicView = 'game';
  musicStep = 0;
  ensureAudio();
  mixFingerprint = '';
  applyMix();
  startScheduler();
}

export function setMusicView(chapter: Chapter, view: MusicView) {
  const selectedChapter = view === 'menu' ? 'market' : chapter;
  if (selectedChapter !== activeChapter) {
    activeChapter = selectedChapter;
    musicStep = 0;
    if (context) nextNoteTime = context.currentTime + 0.04;
  }
  musicView = view;
  mixFingerprint = '';
  applyMix();
}

export function setDialogueDucking(open: boolean) {
  dialogueDucked = open;
  mixFingerprint = '';
  applyMix();
}

export function getMuted() {
  return muted;
}

export function toggleMute() {
  muted = !muted;
  try { localStorage.setItem(MUTE_KEY, String(muted)); } catch { /* Mute still applies for this visit. */ }
  mixFingerprint = '';
  applyMix();
  return muted;
}

export function playEffect(kind: Effect, intensity = 1) {
  if (!audioEnabled || muted) return;
  const ctx = ensureAudio();
  applyMix();
  const start = ctx.currentTime + 0.002;
  if (kind === 'typing') {
    scheduleTone(1320, 0.022, 'sine', T.sound.typingVolume, start);
    return;
  }
  if (kind === 'button') {
    scheduleTone(410, 0.07, 'square', 0.15, start, 280);
    return;
  }
  if (kind === 'pickup') {
    scheduleTone(659.25, 0.12, 'square', 0.2, start);
    scheduleTone(987.77, 0.15, 'square', 0.18, start + 0.09);
    return;
  }
  if (kind === 'deliver') {
    [523.25, 659.25, 783.99].forEach((note, index) => scheduleTone(note, 0.105, 'square', 0.18, start + index * 0.075));
    return;
  }
  if (kind === 'bump') {
    scheduleSoftNoise(start);
    scheduleTone(155, 0.11, 'triangle', 0.12, start);
    return;
  }
  if (kind === 'splash') {
    scheduleSoftNoise(start);
    scheduleTone(520, 0.21, 'sine', 0.11, start, 185);
    return;
  }
  if (kind === 'warning') {
    scheduleTone(920, 0.13, 'square', 0.14, start, 760);
    return;
  }
  if (kind === 'drop') {
    scheduleSoftNoise(start, effectsBus, 0.3);
    scheduleTone(130, 0.18, 'triangle', 0.17, start);
    return;
  }
  if (kind === 'horn') {
    scheduleTone(310, 0.16, 'square', 0.08 + Math.max(0, Math.min(1, intensity)) * 0.18, start, 245);
    return;
  }
  if (kind === 'unlock') {
    [523.25, 659.25, 783.99, 1046.5].forEach((note, index) => scheduleTone(note, 0.16, 'square', 0.17, start + index * 0.085));
    return;
  }
  if (kind === 'memory') {
    scheduleTone(880, 0.34, 'sine', 0.18, start);
    scheduleTone(1318.5, 0.27, 'sine', 0.09, start + 0.045);
    return;
  }
  scheduleTone(260, 0.28, 'sine', 0.16, start, 880);
}
