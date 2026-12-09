/* Game script of 집으로 가는 길 (바다 냄새를 따라 -> 기획서 스토리 반영). This file is now maintained by hand: it started as the unpacked v7 single-file game, and scripts/sync-game.mjs no longer regenerates it. */
/* ==================== V6 SOUND ENGINE (WEB AUDIO API) ====================
   One sonic identity for the whole game, a different character for every place.
   - UNITY:  one instrument family (music-box / kalimba keys, soft pad, round bass, brushed percussion),
             one reverb room + master compressor, one musical family (C major / A minor / G major / F lydian),
             and every theme quotes the "home" gesture: 3rd - 5th - 8th - 6th (E G C A in C major).
   - PLACES: every area / minigame / puzzle has its own tempo, meter (4/4, 3/4 waltz, 6/8), mode, groove,
             ambience bed (city, park, station, field, sea, harbor, sewer, river ...) and footstep surface.
   - TIMING: look-ahead scheduler (notes are scheduled on the audio clock, not on setInterval ticks). */
const AudioEngine = (function(){
  "use strict";
  let ctx = null, master = null, bgmBus = null, sfxBus = null, ambBus = null, verbIn = null, noiseBuf = null;
  let isMuted = false;
  let cur = null, timer = null, ambState = null;
  let curSurface = "asphalt", curScale = [];
  const LOOKAHEAD = 0.4, TICK = 50;
  const MASTER_VOL = 1.0;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const choice = a => a[Math.floor(Math.random() * a.length)];

  /* ---------- notes & chords ---------- */
  const SEMI = {C:0,"C#":1,Db:1,D:2,"D#":3,Eb:3,E:4,F:5,"F#":6,Gb:6,G:7,"G#":8,Ab:8,A:9,"A#":10,Bb:10,B:11};
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  function noteHz(name){
    const m = /^([A-G][#b]?)(-?\d)$/.exec(name);
    return m ? hz(12 * (parseInt(m[2], 10) + 1) + SEMI[m[1]]) : 0;
  }
  const CQ = {"":[0,4,7], m:[0,3,7], "7":[0,4,7,10], m7:[0,3,7,10], maj7:[0,4,7,11], sus4:[0,5,7], dim:[0,3,6]};
  function chordOf(sym){
    const m = /^([A-G][#b]?)(maj7|m7|7|m|sus4|dim)?$/.exec(sym);
    if(!m) throw new Error("bad chord " + sym);
    return { root: SEMI[m[1]], q: CQ[m[2] || ""] };
  }
  const PENTA = { maj: [0,2,4,7,9,12,14,16,19,21], min: [0,3,5,7,10,12,15,17,19,22] };
  function setKey(root, mode){
    let base = 72 + SEMI[root];
    if(SEMI[root] > 6) base -= 12;
    curScale = PENTA[mode || "maj"].map(i => hz(base + i));
  }

  /* ---------- graph ---------- */
  function makeBus(gain, send){
    const g = ctx.createGain(); g.gain.value = gain; g.connect(master);
    const s = ctx.createGain(); s.gain.value = send; g.connect(s); s.connect(verbIn);
    return g;
  }
  function init(){
    if(ctx) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      ctx = new AudioCtx();
      // gentle glue compressor (slow attack keeps short SFX transients alive) + a soft clipper as the safety net
      // (a second compressor used as a limiter ate the front of every short sound effect)
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 14; comp.ratio.value = 2.4; comp.attack.value = 0.02; comp.release.value = 0.25;
      const clip = ctx.createWaveShaper(), curve = new Float32Array(2048);
      for(let i = 0; i < curve.length; i++){ const x = i / (curve.length - 1) * 2 - 1, ax = Math.abs(x);
        curve[i] = ax < 0.6 ? x : Math.sign(x) * (0.6 + 0.4 * Math.tanh((ax - 0.6) / 0.4)); }
      clip.curve = curve;
      comp.connect(clip); clip.connect(ctx.destination);
      master = ctx.createGain(); master.gain.value = MASTER_VOL; master.connect(comp);
      // shared "room": one reverb for everything keeps all places in the same world
      verbIn = ctx.createGain();
      const conv = ctx.createConvolver(), len = Math.floor(ctx.sampleRate * 2.0), ir = ctx.createBuffer(2, len, ctx.sampleRate);
      const fade = Math.floor(ctx.sampleRate * 0.015);
      for(let c = 0; c < 2; c++){ const d = ir.getChannelData(c); for(let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6) * (i < fade ? i / fade : 1); }
      conv.buffer = ir;
      const vlp = ctx.createBiquadFilter(); vlp.type = "lowpass"; vlp.frequency.value = 4200;
      verbIn.connect(conv); conv.connect(vlp); vlp.connect(master);
      bgmBus = makeBus(0.78, 0.30);
      sfxBus = makeBus(0.95, 0.14);
      ambBus = makeBus(0.55, 0.18);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const nd = noiseBuf.getChannelData(0); for(let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      setKey("C", "maj");
    } catch(e) {
      console.warn("Web Audio not supported", e);
      ctx = null;
    }
  }
  function ensure(){
    if(!ctx) init();
    if(ctx && ctx.state === "suspended" && ctx.resume){
      const p = ctx.resume();
      if(p && p.then) p.then(function(){
        if(!ctx || ctx.state !== "running") return;
        if(cur && cur.waitingResume){
          const now = ctx.currentTime;
          cur.waitingResume = false;
          cur.next = now + 0.06;
          cur.gain.gain.cancelScheduledValues(now);
          cur.gain.gain.setValueAtTime(0.0001, now);
          cur.gain.gain.linearRampToValueAtTime(cur.def.trim || 1, now + 0.45);
          if(cur.def.amb) ambStart(cur.def.amb);
          pump();
        }
      }).catch(function(){});
    }
  }

  /* ---------- voices (one instrument family) ---------- */
  function partial(type, f, t, peak, decay, dest, att){
    att = att || 0.004;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t + att + decay);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + att + decay + 0.05);
    return o;
  }
  function noiseBurst(t, dur, ftype, freq, q, v, dest, freqEnd){
    const src = ctx.createBufferSource(); src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = ftype; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if(freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(v, 0.0002), t + Math.min(0.01, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest);
    src.start(t, Math.random() * (noiseBuf.duration - dur - 0.1)); src.stop(t + dur + 0.05);
  }
  const VOICE = {
    keys(t, f, dur, v, d){            // music box / kalimba: the signature voice
      const dc = Math.min(1.4, Math.max(0.45, dur * 1.5));
      partial("sine", f, t, v, dc, d);
      partial("sine", f * 2, t, v * 0.2, dc * 0.45, d);
      partial("sine", f * 5.4, t, v * 0.05, 0.12, d);
    },
    pick(t, f, dur, v, d){            // warm pluck (guitar / marimba-ish)
      const dc = Math.min(0.9, Math.max(0.25, dur * 0.9));
      partial("triangle", f, t, v, dc, d, 0.003);
      partial("sine", f * 2, t, v * 0.35, dc * 0.5, d, 0.003);
      partial("square", f, t, v * 0.05, 0.04, d, 0.002);
    },
    bell(t, f, dur, v, d){            // soft bell for sparkles, stingers, station
      partial("sine", f, t, v, 1.6, d);
      partial("sine", f * 2.01, t, v * 0.35, 1.0, d);
      partial("sine", f * 2.76, t, v * 0.2, 0.5, d);
      partial("sine", f * 4.07, t, v * 0.1, 0.25, d);
    },
    pad(t, f, dur, v, d){             // soft sustained chord tone
      const g = ctx.createGain(), lp = ctx.createBiquadFilter();
      lp.type = "lowpass"; lp.frequency.value = Math.min(1300, f * 3.2); lp.Q.value = 0.4;
      [-6, 6].forEach(c => { const o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.value = f; o.detune.value = c; o.connect(lp); o.start(t); o.stop(t + dur + 0.9); });
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(v, t + Math.min(0.5, dur * 0.4));
      g.gain.setValueAtTime(v, t + dur * 0.7);
      g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.8);
      lp.connect(g); g.connect(d);
    },
    bass(t, f, dur, v, d){            // round bass
      const dc = Math.min(1.2, Math.max(0.18, dur * 0.9));
      partial("triangle", f, t, v, dc, d, 0.01);
      partial("sine", f, t, v * 0.7, dc, d, 0.01);
    },
  };
  const DRUM = {                       // brushed / soft percussion (no harsh hits)
    k(t, v, d){ const o = ctx.createOscillator(), g = ctx.createGain(); o.type = "sine"; o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(46, t + 0.12);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      o.connect(g); g.connect(d); o.start(t); o.stop(t + 0.3); },
    s(t, v, d){ noiseBurst(t, 0.12, "bandpass", 2300, 0.6, v * 0.9, d); },
    h(t, v, d){ noiseBurst(t, 0.035, "highpass", 7000, 0.7, v * 0.5, d); },
    o(t, v, d){ noiseBurst(t, 0.13, "highpass", 6500, 0.7, v * 0.45, d); },
    r(t, v, d){ partial("triangle", 1650, t, v * 0.5, 0.035, d, 0.002); noiseBurst(t, 0.02, "highpass", 3500, 0.7, v * 0.2, d); },
    x(t, v, d){ noiseBurst(t, 0.055, "bandpass", 6000, 0.9, v * 0.5, d); },
  };
  const DRUM_VOL = { k: 0.42, s: 0.16, h: 0.12, o: 0.1, r: 0.14, x: 0.12 };

  /* ---------- ambience beds (the "place" under the music) ---------- */
  function pan(v){ if(!ctx.createStereoPanner) return null; const p = ctx.createStereoPanner(); p.pan.value = v; return p; }
  function out(node, dest, panV){ const p = panV === undefined ? null : pan(panV); if(p){ node.connect(p); p.connect(dest); } else node.connect(dest); }
  function blip(f0, f1, t, dur, v, dest, panV){
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine"; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(v, 0.0002), t + dur * 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); out(g, dest, panV); o.start(t); o.stop(t + dur + 0.05);
  }
  function swell(t, dur, ftype, f0, f1, v, dest, panV){
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = ftype; f.frequency.setValueAtTime(f0, t); f.frequency.linearRampToValueAtTime(f1, t + dur * 0.5); f.frequency.linearRampToValueAtTime(f0, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + dur * 0.45); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); out(g, dest, panV); src.start(t); src.stop(t + dur + 0.1);
  }
  const EV = {
    bird(d){ const t = ctx.currentTime, p = rnd(-0.8, 0.8), base = rnd(2600, 3900), n = 2 + Math.floor(Math.random() * 3);
      for(let i = 0; i < n; i++) blip(base * rnd(0.92, 1.08), base * rnd(1.15, 1.45), t + i * 0.11, 0.08, 0.035, d, p); },
    cricket(d){ const t = ctx.currentTime, p = rnd(-0.9, 0.9); for(let i = 0; i < 3; i++) blip(4400, 4300, t + i * 0.06, 0.03, 0.018, d, p); },
    gull(d){ const t = ctx.currentTime, p = rnd(-0.8, 0.8); blip(1300, 2300, t, 0.2, 0.045, d, p); blip(2300, 1000, t + 0.2, 0.34, 0.04, d, p); },
    drip(d){ const t = ctx.currentTime, p = rnd(-0.6, 0.6), f = rnd(1100, 1700); blip(f, f * 0.5, t, 0.12, 0.06, d, p); blip(f * 0.9, f * 0.45, t + 0.2, 0.12, 0.025, d, p); },
    plink(d){ const t = ctx.currentTime; VOICE.keys(t, choice(curScale.slice(2, 8)), 0.4, 0.03, d); },
    carPass(d){ const t = ctx.currentTime, dir = Math.random() < 0.5 ? -1 : 1, src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 0.7; f.frequency.setValueAtTime(260, t); f.frequency.linearRampToValueAtTime(640, t + 1.5); f.frequency.linearRampToValueAtTime(240, t + 3);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.07, t + 1.4); g.gain.linearRampToValueAtTime(0.0001, t + 3);
      src.connect(f); f.connect(g);
      const p = pan(-0.7 * dir); if(p){ p.pan.linearRampToValueAtTime(0.7 * dir, t + 3); g.connect(p); p.connect(d); } else g.connect(d);
      src.start(t); src.stop(t + 3.1); },
    trainPass(d){ const t = ctx.currentTime; swell(t, 7, "lowpass", 140, 260, 0.13, d, rnd(-0.5, 0.5));
      for(let i = 0; i < 14; i++) noiseBurst(t + 1.2 + i * 0.28, 0.025, "highpass", 2500, 0.6, 0.025 * Math.sin(Math.PI * (i + 1) / 15), d); },
    stationBell(d){ const t = ctx.currentTime; VOICE.bell(t, noteHz("G5"), 1, 0.05, d); VOICE.bell(t + 0.85, noteHz("D5"), 1, 0.05, d); },
    wave(d){ swell(ctx.currentTime, rnd(5, 7), "lowpass", 320, 1300, 0.09, d, rnd(-0.6, 0.6)); },
    heart(d){ const t = ctx.currentTime; partial("sine", 56, t, 0.13, 0.13, d); partial("sine", 52, t + 0.17, 0.1, 0.13, d); },
  };
  function bed(A, ftype, freq, q, v, lfoRate, lfoDepth){
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = ftype; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = v;
    src.connect(f); f.connect(g); g.connect(A.gain); src.start();
    A.nodes.push(src);
    if(lfoRate){ const l = ctx.createOscillator(), ld = ctx.createGain(); l.frequency.value = lfoRate; ld.gain.value = lfoDepth; l.connect(ld); ld.connect(g.gain); l.start(); A.nodes.push(l); }
  }
  function every(A, lo, hi, fn){
    const loop = () => { if(!A.alive) return; try { fn(A.gain); } catch(e) {} A.timers.push(setTimeout(loop, rnd(lo, hi) * 1000)); };
    A.timers.push(setTimeout(loop, rnd(0.3, 1.2) * 1000));
  }
  const AMB = {
    city(A){ bed(A, "lowpass", 220, 0.7, 0.10, 0.07, 0.03); bed(A, "bandpass", 900, 1, 0.012, 0.11, 0.008); every(A, 6, 13, EV.carPass); },
    traffic(A){ bed(A, "lowpass", 400, 0.7, 0.13, 0.3, 0.05); every(A, 1.8, 4.5, EV.carPass); },
    park(A){ bed(A, "bandpass", 700, 0.5, 0.03, 0.12, 0.02); every(A, 1.2, 3.5, EV.bird); },
    station(A){ bed(A, "lowpass", 160, 0.7, 0.09, 0.05, 0.02); every(A, 12, 22, EV.trainPass); every(A, 15, 30, EV.stationBell); },
    field(A){ bed(A, "bandpass", 500, 0.6, 0.05, 0.09, 0.035); every(A, 0.6, 1.6, EV.cricket); },
    sea(A){ bed(A, "lowpass", 500, 0.6, 0.03, 0.08, 0.015); every(A, 4.5, 7.5, EV.wave); every(A, 8, 16, EV.gull); },
    harbor(A){ bed(A, "bandpass", 600, 0.6, 0.03, 0.2, 0.01); every(A, 5, 8, EV.wave); every(A, 3, 7, EV.gull); },
    night(A){ bed(A, "lowpass", 120, 0.7, 0.05, 0.05, 0.02); every(A, 1.1, 1.1, EV.heart); every(A, 0.9, 2.2, EV.cricket); },
    dusk(A){ bed(A, "lowpass", 160, 0.7, 0.06, 0.06, 0.02); every(A, 1.4, 3.2, EV.cricket); },
    sewer(A){ bed(A, "lowpass", 180, 0.8, 0.08, 0.05, 0.03); every(A, 1.4, 3.6, EV.drip); },
    river(A){ bed(A, "bandpass", 1100, 0.4, 0.06, 0.3, 0.03); bed(A, "highpass", 3500, 0.5, 0.012, 0.17, 0.006); every(A, 1.5, 4, EV.plink); },
    wind(A){ bed(A, "bandpass", 450, 0.5, 0.04, 0.08, 0.03); every(A, 8, 16, EV.bird); },
  };
  function ambStop(){
    const A = ambState; if(!A) return; ambState = null; A.alive = false;
    A.timers.forEach(clearTimeout);
    const now = ctx.currentTime;
    A.gain.gain.cancelScheduledValues(now); A.gain.gain.setValueAtTime(A.gain.gain.value, now); A.gain.gain.linearRampToValueAtTime(0.0001, now + 0.8);
    setTimeout(() => { A.nodes.forEach(n => { try { n.stop(); } catch(e) {} }); try { A.gain.disconnect(); } catch(e) {} }, 1000);
  }
  function ambStart(type){
    ambStop();
    if(!ctx || !type || !AMB[type]) return;
    const A = { alive: true, nodes: [], timers: [], gain: ctx.createGain() };
    A.gain.gain.setValueAtTime(0.0001, ctx.currentTime); A.gain.gain.linearRampToValueAtTime(1, ctx.currentTime + 1.5);
    A.gain.connect(ambBus);
    ambState = A;
    AMB[type](A);
  }

  /* ---------- tracks ----------
     tempo = quarter-note BPM, tpb = tokens per beat (2 = eighths, 3 = 6/8), bpb = tokens per bar.
     lead = voice name (keys | pick | bell), melody = one string per bar, tokens: note | "." rest | "-" hold. chords: one symbol per bar.
     bass: root | rf | pulse | walk | waltz | sync | sparse | none.   arp: up | pp | broken | none.
     drums: one pattern string per bar (k kick, s brush, h hat, o open hat, r rim, x shaker).   */
  const TRACKS = {
    /* --- story & world --- */
    title: { key:"C", mode:"maj", tempo:84, bpb:8, tpb:2, surface:"path", amb:"wind", trim:1,
      lead:"keys", chords:["C","Am","F","G","C","Em","F","G"],
      melody:["E5 - G5 - C6 - A5 -","G5 - E5 - D5 - C5 -","A5 - C6 - A5 - F5 -","G5 - D5 - . . D5 E5","E5 - G5 - C6 - D6 -","E6 - D6 - B5 - G5 -","A5 - G5 - F5 - A5 -","G5 - - - D5 - E5 -"],
      bass:"root", pad:1, arp:"up", arpV:0.045, drums:null },
    title0: { key:"A", mode:"min", tempo:76, bpb:8, tpb:2, surface:"asphalt", amb:"city", trim:0.96,      // Ch.1 night rooftop title
      lead:"keys", chords:["Am","F","Dm","E","Am","G","F","E"],
      melody:["E5 - C5 - A4 - E5 -","F5 - A5 - C6 - A5 -","D5 - F5 - A5 - F5 -","E5 - G#5 - B5 - . .","A5 - E5 - C5 - E5 -","G5 - D5 - B4 - D5 -","F5 - A5 - C6 - A5 -","E5 - G#5 - B5 - - -"],
      bass:"root", pad:0.9, arp:"pp", arpV:0.035, drums:null },
    title1: { key:"F", mode:"maj", tempo:92, bpb:8, tpb:2, surface:"grass", amb:"park", trim:0.94,        // Ch.2 morning park hill title
      lead:"keys", chords:["F","C","Dm","Bb","F","C","Gm","C"],
      melody:["A5 - C6 - F6 - C6 -","G5 - E5 - C5 - E5 -","D5 - F5 - A5 - D6 -","Bb5 - D6 - F5 - . .","A5 - C6 - A5 - F5 -","G5 - C6 - E6 - C6 -","D6 - Bb5 - G5 - Bb5 -","C6 - G5 - E5 - - -"],
      bass:"rf", pad:0.65, arp:"up", arpV:0.045, drums:null },
    title2: { key:"G", mode:"maj", tempo:80, bpb:6, tpb:2, surface:"platform", amb:"station", trim:0.9,    // Ch.3 sunset railway hill title (waltz)
      lead:"bell", chords:["G","D","Em","Bm","C","G","Am","D"],
      melody:["B5 - D6 - G6 .","F#6 - D6 - A5 .","E6 - B5 - G5 .","D6 - B5 - F#5 .","E6 - C6 - G5 .","D6 - B5 - G5 .","C6 - E6 - A5 .","F#5 - A5 - D6 -"],
      bass:"waltz", pad:1.0, arp:"pp", arpV:0.04, drums:null },
    title3: { key:"G", mode:"maj", tempo:96, bpb:8, tpb:2, surface:"path", amb:"field", trim:0.98,       // Ch.4 golden sunflower hill title
      lead:"pick", chords:["G","C","G","D","Em","C","D","G"],
      melody:["D5 - G5 - B5 - D6 -","E6 - C6 - G5 - E5 -","D5 - G5 - B5 - G5 -","A5 - F#5 - D5 - . .","E5 - G5 - B5 - E6 -","C6 - E6 - G5 - C6 -","A5 - F#5 - D5 - F#5 -","G5 - B5 - D6 - - -"],
      bass:"rf", pad:0.5, arp:"broken", arpV:0.045, drums:null },
    title4: { key:"C", mode:"maj", tempo:84, bpb:8, tpb:2, surface:"sand", amb:"sea", trim:1,            // Ch.5 seaside lighthouse title (default)
      lead:"keys", chords:["C","Am","F","G","C","Em","F","G"],
      melody:["E5 - G5 - C6 - A5 -","G5 - E5 - D5 - C5 -","A5 - C6 - A5 - F5 -","G5 - D5 - . . D5 E5","E5 - G5 - C6 - D6 -","E6 - D6 - B5 - G5 -","A5 - G5 - F5 - A5 -","G5 - - - D5 - E5 -"],
      bass:"root", pad:1, arp:"up", arpV:0.045, drums:null },
    opening: { key:"A", mode:"min", tempo:72, bpb:8, tpb:2, surface:"asphalt", amb:"dusk", trim:1,
      lead:"keys", chords:["Am","F","C","G","Am","F","G","C"],
      melody:["C5 - E5 - A5 - G5 -","F5 - A5 - C6 - A5 -","G5 - E5 - C5 - E5 -","D5 - G5 - B5 - . .","C5 - E5 - A5 - C6 -","A5 - F5 - A5 - C6 -","B5 - G5 - D5 - G5 -","E5 - G5 - C6 - - -"],
      bass:"root", pad:1, arp:null, drums:null },
    travel: { key:"C", mode:"maj", tempo:104, bpb:8, tpb:2, surface:"path", amb:"wind", trim:1,
      lead:"pick", chords:["C","G","Am","F","C","G","F","G"],
      melody:["E5 G5 E5 C5 E5 G5 C6 .","D5 G5 D5 B4 D5 G5 B5 .","C5 E5 C5 A4 C5 E5 A5 .","C5 F5 C5 A4 C5 F5 A5 .","E5 G5 C6 B5 A5 G5 E5 .","D5 G5 B5 A5 G5 F5 D5 .","F5 A5 C6 A5 F5 A5 C6 .","G5 B5 D6 B5 G5 . . ."],
      bass:"walk", pad:0.6, arp:null, drums:["k.x.s.x."] },
    ending: { key:"C", mode:"maj", tempo:72, bpb:8, tpb:2, surface:"sand", amb:"sea", trim:1.0,
      lead:"keys", chords:["C","G","Am","F","C","G","F","C"],
      melody:["E5 . G5 . C6 . D6 .","D6 . B5 . G5 . B5 .","C6 . E6 . A5 . C6 .","A5 . C6 . F5 . A5 .","E6 . D6 . C6 . G5 .","B5 . D6 . G6 . D6 .","C6 . A5 . F5 . A5 .","E5 . G5 . C6 - - -"],
      bass:"root", pad:1.2, arp:"up", arpV:0.05, drums:null },

    /* --- the five places --- */
    area0: { key:"A", mode:"min", tempo:92, bpb:8, tpb:2, surface:"asphalt", amb:"city", st:true, trim:0.96,       // starlit crossing, night
      lead:"keys", chords:["Am","F","C","G","Am","F","Dm","E"],
      melody:["E5 . A5 . C6 . B5 A5","A5 . . . F5 . G5 A5","G5 . E5 . C5 . D5 E5","D5 . . . B4 . D5 .","E5 . A5 . C6 . D6 C6","A5 . C6 . A5 . F5 .","D5 . F5 . A5 . F5 E5","E5 . . . G#5 . B5 ."],
      bass:"rf", pad:0.9, arp:null, drums:["k.h.s.h."] },
    area1: { key:"C", mode:"maj", tempo:108, bpb:8, tpb:2, surface:"grass", amb:"park", st:true, trim:0.9,        // bright morning park
      lead:"keys", chords:["C","G","Am","F","C","G","F","G"],
      melody:["E5 G5 C6 G5 E5 G5 C6 .","D5 G5 B5 G5 D5 G5 B5 .","C5 E5 A5 E5 C5 E5 A5 .","C5 F5 A5 F5 C5 F5 A5 C6","E5 G5 C6 E6 D6 C6 G5 E5","D5 G5 B5 D6 C6 B5 G5 D5","A5 C6 F6 E6 C6 A5 F5 A5","G5 B5 D6 B5 G5 . D5 ."],
      bass:"rf", pad:0.45, arp:"up", arpV:0.05, drums:["x.x.x.xr"] },
    area2: { key:"G", mode:"maj", tempo:78, bpb:6, tpb:2, surface:"platform", amb:"station", st:true, trim:0.87,    // sunset station, waltz
      lead:"bell", chords:["G","Em","C","D","G","Em","Am","D"],
      melody:["B5 - D6 - B5 .","G5 - B5 - E6 .","E6 - D6 - C6 .","A5 - F#5 - D5 .","G5 - B5 - D6 .","E6 - D6 - B5 .","C6 - E6 - A5 .","F#5 - A5 - D6 -"],
      bass:"waltz", pad:1.2, arp:"pp", arpV:0.04, drums:["k.r.r."] },
    area3: { key:"G", mode:"maj", tempo:100, bpb:8, tpb:2, surface:"path", amb:"field", st:true, trim:1,       // sunflower path, folk
      lead:"pick", chords:["G","C","G","D","Em","C","D","G"],
      melody:["B4 . D5 G5 B5 . A5 G5","E5 . G5 . C6 . B5 A5","G5 . B5 . D6 . B5 G5","F#5 . A5 . D6 . C6 B5","E5 . G5 B5 E6 . D6 B5","C6 . B5 . G5 . E5 .","A5 . F#5 . D5 . E5 F#5","G5 . B5 . D6 . G6 ."],
      bass:"rf", pad:0.35, arp:"broken", arpV:0.05, drums:["k.x.r.x."] },
    area4: { key:"F", mode:"maj", tempo:64, bpb:6, tpb:3, surface:"sand", amb:"sea", st:true, trim:0.84,          // seaside village, 6/8
      lead:"keys", chords:["F","C","Dm","Bb","F","C","Bb","C"],
      melody:["A5 - - C6 - A5","G5 - - E5 - G5","F5 - - A5 - D6","D6 - - F6 - D6","C6 - - A5 - F5","E5 - - G5 - C6","D6 - - Bb5 - F5","G5 - - E5 - C5"],
      bass:"rf", pad:1, arp:"pp", arpV:0.045, drums:["k.x.x."] },

    /* --- minigames: each has its own pulse --- */
    road: { key:"A", mode:"min", tempo:132, bpb:8, tpb:2, surface:"asphalt", amb:"traffic", st:true, trim:0.91,   // STAGE 01 crossing the road: tense
      lead:"pick", chords:["Am","Am","F","G","Am","Am","F","E"],
      melody:["A5 . A5 C6 . A5 E5 .","A5 . A5 C6 . D6 C6 .","F5 . F5 A5 . C6 A5 .","G5 . B5 D6 . B5 G5 .","A5 C6 E6 C6 A5 . E5 .","A5 C6 E6 D6 C6 . A5 .","F5 A5 C6 A5 F5 . C5 .","E5 G#5 B5 E6 . B5 G#5 ."],
      bass:"pulse", pad:0.2, arp:null, drums:["k.hhs.hk"] },
    race: { key:"E", mode:"min", tempo:150, bpb:8, tpb:2, surface:"asphalt", amb:null, st:true, trim:0.84,        // STAGE 03 alley race: driving
      lead:"pick", chords:["Em","C","G","D","Em","C","D","Em"],
      melody:["E6 . B5 E6 . G6 F#6 E6","E6 . G5 C6 . E6 D6 C6","D6 . B5 G5 . B5 D6 G6","F#6 . D6 A5 . D6 F#6 A6","E6 G6 B6 G6 E6 . B5 .","C6 E6 G6 E6 C6 . G5 .","D6 F#6 A6 F#6 D6 . A5 .","E6 B5 G5 B5 E6 . . ."],
      bass:"pulse", pad:0.12, arp:"up", arpV:0.04, drums:["khhkshhk"] },
    market: { key:"C", mode:"maj", tempo:120, bpb:8, tpb:2, swing:0.22, surface:"wood", amb:"harbor", st:true, trim:1.05,  // STAGE 04 fish rush: bouncy swing
      lead:"pick", chords:["C","F","C","G","C","F","G","C"],
      melody:["E5 . G5 E5 C6 . G5 .","F5 . A5 F5 C6 . A5 .","E5 . G5 E5 C6 . D6 E6","D6 . B5 G5 D6 . B5 .","G5 . C6 G5 E6 . C6 .","A5 . C6 A5 F6 . C6 .","D6 . B5 D6 G6 . F6 D6","C6 . G5 E5 C6 . . ."],
      bass:"walk", pad:0.2, arp:null, drums:["k.h.s.hh"] },
    stealth: { key:"D", mode:"min", tempo:100, bpb:8, tpb:2, surface:"grass", amb:"night", st:true, trim:1.3,    // STAGE 05 hide & seek: sneaky
      lead:"pick", chords:["Dm","Dm","Bb","A","Dm","Gm","A","Dm"],
      melody:["D5 . . F5 . . A5 .","D5 . . F5 . . E5 .","Bb4 . . D5 . . F5 .","A4 . . C#5 . . E5 .","D5 . . F5 . . A5 .","G5 . . Bb5 . . D6 .","A5 . . E5 . . C#5 .","D5 . . . . . . ."],
      bass:"sparse", pad:0.4, arp:null, drums:["r.....r."] },
    home: { key:"C", mode:"maj", tempo:76, bpb:8, tpb:2, surface:"path", amb:"wind", st:true, trim:1.1,         // STAGE 07 which one is home: tender
      lead:"keys", chords:["C","F","G","C","Am","F","G","C"],
      melody:["E5 . . G5 . . C6 .","A5 . . F5 . . A5 .","G5 . . B5 . . D6 .","E6 . . C6 . . G5 .","C6 . . E6 . . A5 .","F5 . . A5 . . C6 .","D6 . . B5 . . G5 .","E5 . . G5 . . C6 -"],
      bass:"root", pad:1, arp:"up", arpV:0.05, drums:null },
    sewer: { key:"E", mode:"min", tempo:78, bpb:8, tpb:2, surface:"stone", amb:"sewer", st:true, trim:1.13,      // STAGE 02 sewer lock: dark, curious
      lead:"keys", chords:["Em","Em","Am","D","Em","Am","B7","Em"],
      melody:["E5 . . . G5 . B5 .","E5 . . . B5 . G5 .","C6 . . . G5 . E5 .","D6 . . . A5 . F#5 .","E5 . G5 . B5 . E6 .","A5 . C6 . E6 . C6 .","B5 . D#6 . F#6 . D#6 .","E6 . . . . . . ."],
      bass:"sparse", pad:0.8, arp:null, drums:null },
    river: { key:"G", mode:"maj", tempo:96, bpb:8, tpb:2, surface:"wood", amb:"river", st:true, trim:1.08,       // STAGE 06 river ferry: flowing
      lead:"keys", chords:["G","Em","C","D","G","Em","Am","D"],
      melody:["D6 . B5 . G5 . B5 .","E6 . B5 . G5 . B5 .","E6 . G6 . C6 . E6 .","F#6 . D6 . A5 . D6 .","G6 . D6 . B5 . D6 .","B5 . E6 . G6 . E6 .","A5 . C6 . E6 . C6 .","D6 . A5 . F#5 . A5 ."],
      bass:"root", pad:0.5, arp:"pp", arpV:0.06, drums:null },
  };

  /* ---------- scheduler ---------- */
  const DRUM_NONE = [];
  function build(key, def){
    const lead = def.melody.map(s => s.trim().split(/\s+/));
    lead.forEach((b, i) => { if(b.length !== def.bpb) console.warn("AudioEngine: bar " + i + " of " + key + " has " + b.length + " tokens (expected " + def.bpb + ")"); });
    return { key, def, bpb: def.bpb, bars: def.chords.length, dt: 60 / (def.tempo * def.tpb),
             chords: def.chords.map(chordOf), lead, idx: 0, next: 0, gain: null };
  }
  function bassEvent(style, pos, bpb, ch, tpb){
    const r = 36 + ch.root, q = ch.q;
    switch(style){
      case "root":   return pos === 0 ? [r, bpb * 0.9, 1] : null;
      case "rf":     if(pos === 0) return [r, bpb / 2 - 0.5, 1]; if(pos === (bpb === 6 ? 3 : 4)) return [r + q[2], bpb / 2 - 0.5, 0.8]; return null;
      case "pulse":  return [r + (pos % 4 === 2 ? 12 : 0), 0.9, pos % 2 ? 0.55 : 0.9];
      case "walk":   if(pos % 2) return null; return [r + [0, q[1], q[2], q[1]][(pos / 2) % 4 | 0], 1.8, pos === 0 ? 1 : 0.8];
      case "waltz":  if(pos === 0) return [r, 1.9, 1]; if(pos === 2 || pos === 4) return [48 + ch.root + (pos === 2 ? q[1] : q[2]), 1.2, 0.45]; return null;
      case "sparse": return pos === 0 ? [r, 3.2, 1] : (pos === 5 ? [r + q[2], 1.6, 0.6] : null);
      default: return null;
    }
  }
  function arpEvent(style, pos, ch, T){
    const tones = ch.q.concat([ch.q[0] + 12]).map(i => 60 + ch.root + i);
    switch(style){
      case "up":     return pos % 2 === 0 ? tones[(pos / 2) % tones.length | 0] + 12 : null;
      case "pp":     { const seq = [0, 1, 2, 3, 2, 1]; return pos % 2 === 0 ? tones[seq[(pos / 2) % seq.length | 0] % tones.length] + 12 : null; }
      case "broken": { const seq = [0, 2, 1, 2]; return pos % 2 === 1 ? tones[seq[(pos / 2) % 4 | 0] % tones.length] : null; }
      default: return null;
    }
  }
  function playStep(T, when){
    const d = T.def, g = T.gain, pos = T.idx % T.bpb, bar = Math.floor(T.idx / T.bpb) % T.bars, ch = T.chords[bar], dt = T.dt;
    const t = when + ((d.swing && pos % 2 === 1) ? d.swing * dt : 0);
    // pad (one chord per bar)
    if(pos === 0 && d.pad > 0){
      const base = 48 + ch.root, tones = ch.q.map(i => base + i);
      tones.forEach(m => VOICE.pad(when, hz(m), T.bpb * dt, 0.02 * d.pad, g));
    }
    // lead
    const tok = T.lead[bar][pos];
    if(tok && tok !== "." && tok !== "-"){
      let h = 1; while(T.lead[bar][pos + h] === "-") h++;
      VOICE[d.lead](t + rnd(-0.005, 0.005), noteHz(tok), h * dt, 0.15 * rnd(0.9, 1.05), g);
    }
    // bass
    const be = bassEvent(d.bass, pos, T.bpb, ch, d.tpb);
    if(be) VOICE.bass(t, hz(be[0]), be[1] * dt, 0.20 * be[2], g);
    // arp
    if(d.arp){ const am = arpEvent(d.arp, pos, ch, T); if(am) VOICE[d.lead === "pick" ? "pick" : "keys"](t, hz(am), 0.6, (d.arpV || 0.05) * rnd(0.85, 1.05), g); }
    // drums
    const pats = d.drums || DRUM_NONE;
    if(pats.length){
      const pat = pats[bar % pats.length], c = pat[pos % pat.length];
      if(c !== "." && DRUM[c]) DRUM[c](t, DRUM_VOL[c] * rnd(0.85, 1.05), g);
    }
  }
  function scheduleUntil(until){
    if(!ctx || !cur) return;
    let guard = 0;
    while(cur.next < until && guard++ < 400){
      playStep(cur, cur.next);
      cur.next += cur.dt; cur.idx++;
    }
  }
  function pump(){ if(ctx && cur && ctx.state === "running") scheduleUntil(ctx.currentTime + LOOKAHEAD); }
  function stinger(def){
    const base = 72 + SEMI[def.key] - (SEMI[def.key] > 6 ? 12 : 0), third = def.mode === "min" ? 3 : 4, t = ctx.currentTime + 0.05;
    [0, third, 7, 12].forEach((iv, i) => VOICE.bell(t + i * 0.09, hz(base + iv), 1, 0.07, bgmBus));
  }

  function playBGM(trackKey){
    ensure();
    if(!ctx) return;
    if(cur && cur.key === trackKey) return;
    const def = TRACKS[trackKey];
    if(!def) return;
    const hadTrack = !!cur;
    if(cur){
      const old = cur.gain, now = ctx.currentTime;
      old.gain.cancelScheduledValues(now); old.gain.setValueAtTime(old.gain.value, now); old.gain.linearRampToValueAtTime(0.0001, now + 0.6);
      setTimeout(() => { try { old.disconnect(); } catch(e) {} }, 1500);
    }
    const T = build(trackKey, def), now = ctx.currentTime;
    T.gain = ctx.createGain();
    T.gain.gain.setValueAtTime(0.0001, now);
    if(ctx.state === "running") T.gain.gain.linearRampToValueAtTime(def.trim || 1, now + 0.6);
    else T.waitingResume = true;
    T.gain.connect(bgmBus);
    T.next = now + 0.08;
    cur = T;
    curSurface = def.surface || "asphalt";
    setKey(def.key, def.mode);
    if(ctx.state === "running") ambStart(def.amb);
    if(def.st && hadTrack && ctx.state === "running") stinger(def);
    if(!timer) timer = setInterval(pump, TICK);
    pump();
  }
  function stopBGM(){
    if(cur && ctx){ const g = cur.gain, now = ctx.currentTime; g.gain.cancelScheduledValues(now); g.gain.setValueAtTime(g.gain.value, now); g.gain.linearRampToValueAtTime(0.0001, now + 0.5); setTimeout(() => { try { g.disconnect(); } catch(e) {} }, 800); }
    cur = null;
    if(timer){ clearInterval(timer); timer = null; }
    if(ctx) ambStop();
  }
  function toggleMute(){
    ensure();
    isMuted = !isMuted;
    if(master && ctx) master.gain.setValueAtTime(isMuted ? 0 : MASTER_VOL, ctx.currentTime);
    return isMuted;
  }

  /* ---------- SFX (same voices, same room, pitched into the current place's key) ---------- */
  function sfxOk(){ ensure(); return !!ctx && !isMuted; }
  const SCALE = i => curScale[Math.min(i, curScale.length - 1)] || 523.25;
  const STEP = {   // footsteps change with the ground of the current place
    asphalt(t){ noiseBurst(t, 0.03, "bandpass", 2200, 1, 0.28, sfxBus); partial("sine", 170 * rnd(0.9, 1.1), t, 0.2, 0.03, sfxBus, 0.002); },
    grass(t){ noiseBurst(t, 0.07, "highpass", 2600, 0.5, 0.2 * rnd(0.8, 1.1), sfxBus); },
    platform(t){ partial("triangle", 430 * rnd(0.92, 1.08), t, 0.2, 0.02, sfxBus, 0.002); noiseBurst(t, 0.02, "highpass", 3000, 0.7, 0.2, sfxBus); },
    path(t){ noiseBurst(t, 0.055, "lowpass", 900, 0.6, 0.3 * rnd(0.8, 1.1), sfxBus); },
    sand(t){ noiseBurst(t, 0.04, "bandpass", 3000, 0.8, 0.18, sfxBus); noiseBurst(t + 0.035, 0.05, "bandpass", 2400, 0.8, 0.16, sfxBus); },
    wood(t){ partial("sine", 230 * rnd(0.9, 1.1), t, 0.26, 0.05, sfxBus, 0.002); noiseBurst(t, 0.02, "lowpass", 1500, 0.6, 0.14, sfxBus); },
    stone(t){ noiseBurst(t, 0.03, "bandpass", 1800, 1, 0.22, sfxBus); partial("sine", 1250 * rnd(0.95, 1.05), t + 0.05, 0.05, 0.1, sfxBus); },
  };
  const SFX = {
    meow(happy = false){
      if(!sfxOk()) return;
      const now = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
      o.type = "sine"; lp.type = "lowpass"; lp.frequency.value = 3200;
      const s = happy ? 640 : 490, m = happy ? 960 : 810, e = happy ? 730 : 540, dur = happy ? 0.26 : 0.32;
      o.frequency.setValueAtTime(s, now); o.frequency.linearRampToValueAtTime(m, now + 0.11); o.frequency.linearRampToValueAtTime(e, now + dur);
      g.gain.setValueAtTime(0.001, now); g.gain.linearRampToValueAtTime(0.4, now + 0.06); g.gain.linearRampToValueAtTime(0.001, now + dur);
      o.connect(lp); lp.connect(g); g.connect(sfxBus); o.start(now); o.stop(now + dur + 0.04);
    },
    purr(){
      if(!sfxOk()) return;
      const t = ctx.currentTime, src = ctx.createBufferSource(); src.buffer = noiseBuf;
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 240;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.3, t + 0.08); g.gain.linearRampToValueAtTime(0.0001, t + 0.5);
      const l = ctx.createOscillator(), ld = ctx.createGain(); l.frequency.value = 24; ld.gain.value = 0.2; l.connect(ld); ld.connect(g.gain);
      src.connect(lp); lp.connect(g); g.connect(sfxBus); src.start(t); src.stop(t + 0.55); l.start(t); l.stop(t + 0.55);
    },
    step(){ if(!sfxOk()) return; (STEP[curSurface] || STEP.asphalt)(ctx.currentTime); },
    jump(){
      if(!sfxOk()) return;
      const now = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "triangle"; o.frequency.setValueAtTime(240, now); o.frequency.exponentialRampToValueAtTime(690, now + 0.15);
      g.gain.setValueAtTime(0.5, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      o.connect(g); g.connect(sfxBus); o.start(now); o.stop(now + 0.17);
    },
    land(){ if(!sfxOk()) return; const t = ctx.currentTime; partial("triangle", 125, t, 0.55, 0.07, sfxBus, 0.005); (STEP[curSurface] || STEP.asphalt)(t); },
    hit(){ if(!sfxOk()) return; const t = ctx.currentTime; partial("sawtooth", 85, t, 0.65, 0.18, sfxBus, 0.01); noiseBurst(t, 0.18, "lowpass", 420, 0.7, 0.55, sfxBus); },
    pickup(){ if(!sfxOk()) return; const t = ctx.currentTime; [2, 4, 7].forEach((i, k) => VOICE.keys(t + k * 0.055, SCALE(i), 0.3, 0.22, sfxBus)); },
    talk(){ if(!sfxOk()) return; partial("sine", SCALE(2 + Math.floor(Math.random() * 5)) * 1.2, ctx.currentTime, 0.45, 0.03, sfxBus, 0.004); },
    click(){ if(!sfxOk()) return; partial("triangle", SCALE(2) * 1.2, ctx.currentTime, 0.6, 0.04, sfxBus, 0.003); },
    horn(){
      if(!sfxOk()) return;
      const t = ctx.currentTime, lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1800; lp.connect(sfxBus);
      partial("sawtooth", 350, t, 0.36, 0.22, lp, 0.01); partial("sawtooth", 440, t, 0.36, 0.22, lp, 0.01);
    },
    bark(){
      if(!sfxOk()) return;
      const t = ctx.currentTime, lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1300; lp.connect(sfxBus);
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = "sawtooth"; o.frequency.setValueAtTime(300, t); o.frequency.exponentialRampToValueAtTime(170, t + 0.14);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      o.connect(g); g.connect(lp); o.start(t); o.stop(t + 0.22);
      noiseBurst(t, 0.09, "bandpass", 900, 0.8, 0.25, sfxBus);
    },
    splash(){ if(!sfxOk()) return; const t = ctx.currentTime; noiseBurst(t, 0.24, "lowpass", 1800, 0.6, 0.5, sfxBus); partial("sine", 190, t, 0.36, 0.14, sfxBus, 0.005); },
    whoosh(){ if(!sfxOk()) return; noiseBurst(ctx.currentTime, 0.14, "bandpass", 400, 0.9, 0.6, sfxBus, 1600); },
    chime(){ if(!sfxOk()) return; const t = ctx.currentTime; [0, 2, 4, 7].forEach((i, k) => VOICE.bell(t + k * 0.075, SCALE(i), 1, 0.14, sfxBus)); },
    fanfare(){
      if(!sfxOk()) return;
      const t = ctx.currentTime;
      [0, 2, 4, 7].forEach((i, k) => VOICE.keys(t + k * 0.105, SCALE(i), k === 3 ? 0.8 : 0.2, 0.27, sfxBus));
      [0, 4, 7].forEach(i => VOICE.pad(t, SCALE(i) / 2, 0.9, 0.035, sfxBus));
      VOICE.bell(t + 0.32, SCALE(9), 1, 0.12, sfxBus);
    },
  };

  return { init, ensure, playBGM, stopBGM, toggleMute, getMuted: () => isMuted, sfx: SFX,
           tracks: () => Object.keys(TRACKS), debug: { scheduleUntil, ctx: () => ctx } };
})();

/* ==================== V4 GAME FEEL & JUICE ENGINE ==================== */
const Juice = (function(){
  let trauma = 0;
  let shakeOffset = { x: 0, y: 0 };

  function shake(amount){
    trauma = Math.min(1.0, trauma + amount);
  }

  function updateCamera(dt){
    if(trauma > 0){
      trauma = Math.max(0, trauma - dt * 2.8);
      const p = trauma * trauma;
      shakeOffset.x = (Math.random() * 2 - 1) * p * 7;
      shakeOffset.y = (Math.random() * 2 - 1) * p * 7;
    } else {
      shakeOffset.x = 0; shakeOffset.y = 0;
    }
  }

  function applyCamera(ctx){
    if(trauma > 0.01){
      ctx.translate(Math.round(shakeOffset.x), Math.round(shakeOffset.y));
    }
  }

  function restoreCamera(ctx){}

  const particles = [];

  function spawnRipple(x, y, color='#5effb1'){
    particles.push({
      type: 'ripple',
      x, y,
      vx: 0, vy: 0,
      r: 2,
      maxR: 13,
      color,
      alpha: 0.9,
      decay: 0.055
    });
  }

  function spawnDust(x, y, count=3){
    for(let i=0; i<count; i++){
      particles.push({
        type: 'circle',
        x: x + (Math.random()*6 - 3),
        y: y + (Math.random()*3 - 1),
        vx: (Math.random()*1.4 - 0.7),
        vy: -(Math.random()*0.7 + 0.25),
        size: Math.random()*1.8 + 1.2,
        color: '#dfd3c3',
        alpha: 0.78,
        decay: 0.038 + Math.random()*0.02
      });
    }
  }

  function spawnSparkles(x, y, color='#ffcf3d', count=10){
    for(let i=0; i<count; i++){
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 2.4 + 0.8;
      particles.push({
        type: 'sparkle',
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.7,
        size: Math.random()*2.2 + 1.5,
        color,
        alpha: 1.0,
        decay: 0.026 + Math.random()*0.018,
        rot: Math.random() * Math.PI
      });
    }
  }

  // V7 wide world: the main script tells Juice how far the canvas extends past the authored 180px world.
  let wideOX = 0, wideVW = 180;
  function setWide(ox, vw){ wideOX = ox; wideVW = vw; }

  function spawnLeaves(areaIdx){
    if(areaIdx !== 1 && areaIdx !== 3 && areaIdx !== 4) return;
    if(Math.random() > 0.07) return;
    const colors = areaIdx===1 ? ['#ff9eb5','#ffd1dc','#98d868'] : areaIdx===3 ? ['#ffcf3d','#ffa847','#8fcb52'] : ['#d8f4ff','#ffffff'];
    particles.push({
      type: 'leaf',
      x: Math.random() * (wideVW + 10) - 10 - wideOX,
      y: -8,
      vx: (Math.random()*0.6 + 0.25),
      vy: (Math.random()*0.7 + 0.45),
      size: Math.random()*1.5 + 1.5,
      color: colors[Math.floor(Math.random()*colors.length)],
      alpha: 0.85,
      decay: 0.0025,
      wobble: Math.random()*10
    });
  }

  function spawnFireflies(areaIdx){
    if(areaIdx !== 0 && areaIdx !== 2) return;
    if(particles.filter(p => p.type==='firefly').length >= 10) return;
    if(Math.random() > 0.06) return;
    particles.push({
      type: 'firefly',
      x: Math.random() * wideVW - wideOX,
      y: Math.random() * 270 + 25,
      vx: (Math.random()*0.3 - 0.15),
      vy: (Math.random()*0.3 - 0.15),
      size: 1.4,
      color: areaIdx===0 ? '#ffe066' : '#ffb86c',
      alpha: 0.2,
      maxAlpha: 0.75 + Math.random()*0.25,
      phase: Math.random()*Math.PI*2,
      decay: 0.002
    });
  }

  function spawnSweat(x, y){
    for(let i=0; i<4; i++){
      particles.push({
        type: 'circle',
        x: x + (Math.random()*6 - 3),
        y: y - 6,
        vx: (Math.random()*1.8 - 0.9),
        vy: -(Math.random()*1.6 + 0.6),
        size: 1.6,
        color: '#63d2ff',
        alpha: 0.95,
        decay: 0.042
      });
    }
  }

  function spawnHeart(x, y){
    for(let i=0; i<4; i++){
      particles.push({
        type: 'heart',
        x: x + (Math.random()*10 - 5),
        y: y - 6,
        vx: (Math.random()*0.6 - 0.3),
        vy: -(Math.random()*1.1 + 0.7),
        size: 3.5,
        color: '#ff6b8b',
        alpha: 1.0,
        decay: 0.022
      });
    }
  }

  function spawnSpeedlines(){
    // Spread crisp wind speedlines across the entire visible left & right margins (wide-mode aware!)
    const cnt = wideOX > 40 ? 4 : 2;
    const span = 28 + wideOX;
    for(let i=0; i<cnt; i++){
      const left = Math.random() < 0.5;
      particles.push({
        type: 'line',
        x: left ? (-wideOX + 4 + Math.random()*span) : (148 + Math.random()*span),
        y: -48,
        vx: 0,
        vy: Math.random()*8 + 16,
        len: Math.random()*24 + 28,
        color: 'rgba(220,235,255,0.30)',
        alpha: 0.48,
        decay: 0.055
      });
    }
  }

  function updateParticles(dt){
    for(let i=particles.length-1; i>=0; i--){
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      if(p.type === 'ripple'){
        p.r += (p.maxR - p.r) * 0.22;
        p.alpha -= p.decay;
      } else if(p.type === 'leaf'){
        p.wobble += 0.06;
        p.x += Math.sin(p.wobble) * 0.45;
        p.alpha -= p.decay;
      } else if(p.type === 'firefly'){
        p.phase += 0.05;
        p.alpha = Math.max(0, Math.sin(p.phase) * p.maxAlpha);
        if(p.phase > Math.PI*4) p.alpha = 0;
      } else {
        p.alpha -= p.decay;
      }
      if(p.alpha <= 0 || p.y > 340 || p.x < -25 || p.x > 205){
        particles.splice(i, 1);
      }
    }
  }

  function drawParticles(ctx){
    for(const p of particles){
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha));
      if(p.type === 'ripple'){
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, p.r, p.r * 0.55, 0, 0, Math.PI*2);
        ctx.stroke();
      } else if(p.type === 'circle'){
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI*2);
        ctx.fill();
      } else if(p.type === 'sparkle'){
        ctx.fillStyle = p.color;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot || 0);
        ctx.fillRect(-p.size, -0.6, p.size*2, 1.2);
        ctx.fillRect(-0.6, -p.size, 1.2, p.size*2);
      } else if(p.type === 'leaf'){
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, p.size, p.size*0.55, p.wobble, 0, Math.PI*2);
        ctx.fill();
      } else if(p.type === 'firefly'){
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI*2);
        ctx.fill();
        ctx.globalAlpha = p.alpha * 0.35;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size*2.8, 0, Math.PI*2);
        ctx.fill();
      } else if(p.type === 'heart'){
        ctx.fillStyle = p.color;
        ctx.translate(p.x, p.y);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(-2, -3, -4, 0, 0, 3);
        ctx.bezierCurveTo(4, 0, 2, -3, 0, 0);
        ctx.fill();
      } else if(p.type === 'line'){
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x, p.y + p.len);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  const floats = [];

  function spawnFloat(x, y, text, color='#fff', scale=1){
    floats.push({ x, y, text, color, scale, alpha: 1.0, vy: -0.9, life: 1.0 });
  }

  function updateFloats(dt){
    for(let i=floats.length-1; i>=0; i--){
      const f = floats[i];
      f.y += f.vy;
      f.life -= dt * 1.35;
      f.alpha = Math.max(0, Math.min(1, f.life * 1.5));
      if(f.life <= 0) floats.splice(i, 1);
    }
  }

  function drawFloats(ctx){
    for(const f of floats){
      ctx.save();
      ctx.globalAlpha = f.alpha;
      ctx.font = 'bold ' + Math.round(8 * f.scale) + 'px Galmuri11, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#2b2140';
      ctx.lineWidth = 2.5;
      ctx.strokeText(f.text, Math.round(f.x), Math.round(f.y));
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, Math.round(f.x), Math.round(f.y));
      ctx.restore();
    }
  }

  let squashX = 1.0, squashY = 1.0;
  let bounceY = 0;
  let tiltAngle = 0;
  let blinkTimer = 0;
  let isBlinking = false;
  let invincTimer = 0;

  function triggerSquash(sx, sy){ squashX = sx; squashY = sy; }
  function triggerInvincible(dur=1.5){ invincTimer = dur; }

  function updateCatMotion(dt, isMoving, walkProgress){
    squashX += (1.0 - squashX) * 0.2;
    squashY += (1.0 - squashY) * 0.2;
    if(isMoving){
      bounceY = Math.abs(Math.sin(walkProgress * 2.2)) * 2.2;
      tiltAngle = Math.sin(walkProgress * 1.1) * 0.08;
    } else {
      bounceY = Math.sin(Date.now() * 0.004) * 0.5;
      tiltAngle = 0;
    }
    blinkTimer += dt;
    if(blinkTimer > 3.2){
      isBlinking = true;
      if(blinkTimer > 3.35){ isBlinking = false; blinkTimer = 0; }
    }
    if(invincTimer > 0) invincTimer -= dt;
  }

  function drawLighting(ctx, areaIdx, t){
    ctx.save();
    if(areaIdx === 0){
      const lamps = [[22, 92], [158, 92], [22, 232], [158, 232], [132, 120]];
      for(const [lx, ly] of lamps){
        const rad = ctx.createRadialGradient(lx, ly, 2, lx, ly, 34);
        rad.addColorStop(0, 'rgba(255, 235, 150, 0.26)');
        rad.addColorStop(0.5, 'rgba(255, 200, 100, 0.09)');
        rad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = rad;
        ctx.beginPath();
        ctx.arc(lx, ly, 34, 0, Math.PI*2);
        ctx.fill();
      }
    } else if(areaIdx === 1){
      const grad = ctx.createLinearGradient(-wideOX, 0, 180 + wideOX, 180);
      grad.addColorStop(0, 'rgba(255, 255, 210, 0.14)');
      grad.addColorStop(0.6, 'rgba(255, 245, 180, 0.04)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(-wideOX, 0, wideVW, 320);
    } else if(areaIdx === 2){
      const grad = ctx.createLinearGradient(0, 0, 0, 320);
      grad.addColorStop(0, 'rgba(255, 130, 80, 0.14)');
      grad.addColorStop(0.5, 'rgba(220, 90, 120, 0.1)');
      grad.addColorStop(1, 'rgba(60, 30, 90, 0.14)');
      ctx.fillStyle = grad;
      ctx.fillRect(-wideOX, 0, wideVW, 320);
    } else if(areaIdx === 4){
      const beamAngle = Math.sin(t * 0.9) * 0.55 + 0.4;
      const lx = 117, ly = 24;
      ctx.translate(lx, ly);
      ctx.rotate(beamAngle);
      const beam = ctx.createRadialGradient(0, 0, 3, 70, 0, 85);
      beam.addColorStop(0, 'rgba(255, 252, 190, 0.38)');
      beam.addColorStop(0.6, 'rgba(255, 252, 160, 0.12)');
      beam.addColorStop(1, 'rgba(255, 252, 120, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 85, -0.26, 0.26);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  return {
    shake, updateCamera, applyCamera, restoreCamera,
    setWide, spawnRipple, spawnDust, spawnSparkles, spawnLeaves, spawnFireflies, spawnSweat, spawnHeart, spawnSpeedlines,
    updateParticles, drawParticles, spawnFloat, updateFloats, drawFloats,
    triggerSquash, triggerInvincible, updateCatMotion, drawLighting,
    getSquashX: () => squashX, getSquashY: () => squashY,
    getBounceY: () => bounceY, getTiltAngle: () => tiltAngle,
    isBlinking: () => isBlinking, isInvincible: () => invincTimer > 0
  };
})();

(() => {
"use strict";
const $ = id => document.getElementById(id);
const W = 180, H = 320, TOP = 26;
/* V7 WIDE WORLD: the authored world is still 180x320. In landscape the canvas becomes VW wide (VW = W + 2*OX) and the authored world
   is drawn OX pixels in from the left. Scenes extend into x in [-OX, 0) and [W, W+OX); in portrait VW=W, OX=0 and nothing changes. */
const WIDE_MAX = 720;
let VW = W, OX = 0;
const cv = $("game"), ctx = cv.getContext("2d");
ctx.imageSmoothingEnabled = false;
function setWorldWidth(vw){
  if(vw===VW) return;
  VW=vw; OX=(vw-W)/2; cv.width=vw; cv.height=H; ctx.imageSmoothingEnabled=false;
  Juice.setWide(OX,VW);
  if(Object.keys(extCache).length>60) for(const k in extCache) delete extCache[k];
  if(curL) paintNow();                       // assigning cv.width clears the canvas: draw the new size now, not on the next game frame
}
// the cat must stay inside the world when the world gets narrower (window shrinks, leaving full-width scenes)
function keepCatInWorld(){
  const i=S.area, xo=OX?extFor(i).obs:[], lo=-OX+8, hi=W+OX-8;
  const x0=Math.min(hi,Math.max(lo,P.x)), y0=P.y;
  if(!walkBlocked(i,x0,y0,xo)){ P.x=x0; return; }
  // pushed onto something solid: take the nearest spot the cat can actually stand on (ring search, nearest first)
  let best=null, bd=1e9;
  for(let dy=-48; dy<=48; dy+=2) for(let dx=-140; dx<=140; dx+=2){
    const x=x0+dx, y=y0+dy; if(x<lo||x>hi) continue;
    const d=dx*dx+dy*dy*1.5; if(d>=bd) continue;
    if(!walkBlocked(i,x,y,xo)){ bd=d; best=[x,y]; }
  }
  if(best){ P.x=best[0]; P.y=best[1]; } else P.x=x0;
}

/* ---------- sprites ---------- */
function sprite(rows, pal) {
  const c = document.createElement("canvas");
  c.width = rows[0].length; c.height = rows.length;
  const g = c.getContext("2d");
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (pal[ch]) { g.fillStyle = pal[ch]; g.fillRect(x, y, 1, 1); } }));
  return c;
}
const CAT_ROWS = [
"................","..oo........oo..",".ofpo......opfo.",".offfoooooofffo.",".offffddddffffo.",
"offffffffffffffo","offweeffffeewffo","offeeeffffeeeffo","ofpffffppffffpfo",".offrrrrrrrrffo.",
"..oRRRRrrRRRRo..","..ofwwwwwwrrfo..",".offwwffffwwffo.",".offfffddfffffo.",".owwoffffffowwo.","..oo.oooooo.oo.."];
const CAT_PAL = {o:"#352328",f:"#f6b96e",d:"#d9853b",w:"#fff8ee",p:"#ff9eb5",e:"#24192b",r:"#e84848",R:"#b82828"};
const CAT2_ROWS = [
"................","..oo........oo..",".ofpo......opfo.",".offfoooooofffo.",".offffddddffffo.",
"offffffffffffffo","offweeffffeewffo","offeeeffffeeeffo","ofpffffppffffpfo",".offrrrrrrrrffo.",
"..oRRRRrrRRRRo..","..ofrrwwwwwwfo..",".offwwffffwwffo.",".offfffddfffffo.","..owwoffffowwo..","...oo.oooo.oo..."];
const CAT_SIDE_ROWS = [
"................",
"........oo..oo..",
".......ofpoofpo.",
".......offfofffo",
"......offfddfffo",
"......offffweffo",
"......offfffeefo",
"..oooo.offpfwwfo",
".offffoorrrrrro.",
"offddffoRRRRRro.",
"offffffffwwwffo.",
"offddfffffwwffo.",
".offffffffffffo.",
"..offo....offo..",
"..owwo....owwo..",
"...oo......oo..."
];
const CAT_SIDE2_ROWS = [
"................",
"........oo..oo..",
".......ofpoofpo.",
".......offfofffo",
"......offfddfffo",
"......offffweffo",
"......offfffeefo",
"..oooo.offpfwwfo",
".offffoorrrrrro.",
"offddffoRRRRRro.",
"offffffffwwwffo.",
"offddfffffwwffo.",
".offffffffffffo.",
".offo......offo.",
".owwo......owwo.",
"..oo........oo.."
];
const SPR = {
  cat: sprite(CAT_ROWS, CAT_PAL), cat2: sprite(CAT2_ROWS, CAT_PAL),
  catSleep: sprite(CAT_ROWS.map((r,i)=>i===6?"offffffffffffffo":i===7?"offoooffffoooffo":r), CAT_PAL),
  catBack: sprite(CAT_ROWS.map((r,i)=>({6:"offffffddffffffo",7:"offffffffffffffo",8:"offfffddddfffffo",9:".offrrrrrrrrffo.",10:"..oRRRRRRRRRRo..",11:"..offffddffffo..",12:".offffffffffffo."})[i]||r), CAT_PAL),
  catSide: sprite(CAT_ROWS, CAT_PAL),
  catSideB: sprite(CAT2_ROWS, CAT_PAL),
  catSideJump: sprite(CAT2_ROWS, CAT_PAL),
  gugu: sprite([
    "................",
    ".....ooooo......",
    "....ollllgo.....",
    "...olllWegoYo...",
    "...olgggeeoyyo..",
    "....onmvmnoo....",
    "...onvmnvmgo....",
    "..oglgggggggo...",
    ".oglGGgllggggo..",
    ".ogGGGGglggggo..",
    "oGGGGGGgggggo...",
    "ooGGGGgggggo....",
    "...oGGgggoo.....",
    "....oooooo......",
    ".....Y..Y.......",
    "....yy..yy......"
  ], {o:"#2b2538",l:"#cfd2e8",g:"#9fa3c2",G:"#6d7094",n:"#43bf9e",m:"#72e0be",v:"#9270d4",e:"#231b2b",W:"#ffffff",y:"#f5ab45",Y:"#cc7d23"}),
  mongsil: sprite([
    "................",
    "..ooo......ooo..",
    ".olbboooooobblo.",
    ".obBwwwwwwwwBbo.",
    ".obwWewwwwWewbo.",
    ".oBweewnnweeBbo.",
    "..owrwwppwwrwo..",
    "..oowcwwwwcwoo..",
    "....oggggggo....",
    "...oGGgyygGGo...",
    "..owwwwwwwwwwo..",
    ".owwccwwwwccwwo.",
    ".owwwwwwwwwwwwo.",
    "..ocwwwwwwwwco..",
    "...owwo..owwo...",
    "....oo....oo...."
  ], {o:"#3d2c2e",w:"#fff4e0",W:"#ffffff",c:"#ebd7b7",b:"#c9854a",l:"#e0a268",B:"#965c2c",e:"#2b1d24",n:"#3a262c",p:"#f5879a",r:"#f7b2bf",g:"#4b965a",G:"#347041",y:"#ffd35c"}),
  chizu: sprite([
    "................",
    ".oooo....oooo...",
    ".opPro..orPpo...",
    ".opProoooorPpo..",
    "..orllrrrrllro..",
    "..orWerllrWero..",
    "..orreennreero..",
    "..orkrwwwwrkro..",
    "...ooorbbrooo...",
    "..oRRrBbbBrRRo..",
    "..oRRrwwwwrRRo..",
    "..oRrwwccwwrRo..",
    "..oRRrwwwwrRRo..",
    "...oRRrrrrRRo.pp",
    "....oooooooo.p..",
    "....pp....pp.p.."
  ], {o:"#332936",l:"#d6c7be",r:"#b5a29a",R:"#87736e",p:"#f7a8ba",P:"#de7c95",e:"#241b29",W:"#ffffff",w:"#fff9f0",c:"#eadcc8",n:"#ed6d82",k:"#f7b5c4",b:"#e05a54",B:"#b33c38"}),
  kkwak: sprite([
    "................",
    "....ooooo.......",
    "...owllllo......",
    "...owWewwwoyYo..",
    "...oweewwyyyyo..",
    "...owrkwwwooo...",
    "...obBbbBbo.....",
    "..owwbbwwwwoo...",
    ".owlllwwwwwwwo..",
    "owllcccwwwwwwwo.",
    "owwcccccwwwwwwo.",
    "owwccCccwwwwwo..",
    ".owwcccwwwwwo...",
    "..occwwwwcco....",
    "...oooooooo.....",
    "....yY..yY......"
  ], {o:"#38303d",l:"#ffffff",w:"#fff8e8",c:"#e6dbc3",C:"#c9bba0",y:"#f7ad2b",Y:"#d48315",e:"#241c2b",W:"#ffffff",r:"#f7b2bf",k:"#fff8e8",b:"#528be0",B:"#3566b5"}),
  kkiruk: sprite([
    "................",
    "...ooooo........",
    "..owllllo.......",
    "..owwWewwoyyY...",
    "..owweewwoyyro..",
    "...owwwwwoooo...",
    "...oorbbroo.....",
    "..ogglwwwwwo....",
    ".oGggllwwwwwwo..",
    "oGGgggllwwwwwwo.",
    "oGGGgggwwwwwwwo.",
    "oGGGggggwwwwwo..",
    ".oGGGGggwwwwo...",
    "..ooGGoooooo....",
    "....Y....Y......",
    "...yy...yy......"
  ], {o:"#2b3040",l:"#ffffff",w:"#f2f5fa",g:"#9fb2c9",G:"#5c6f8a",y:"#f7c548",Y:"#d49922",r:"#e34f48",e:"#221c2b",W:"#ffffff",b:"#3e78c9"}),
  suah: sprite([
    "....ooooooo.....",
    "...ohHhhhhhor...",
    "..ohHhHhhhhhorr.",
    "..ohhhhhhhhho...",
    "..ohssllsssho...",
    "..ohsWssWssho...",
    "..ohksmmskkho...",
    "...ohsssssho....",
    "...oobwwwwboo...",
    "..osbbBwwBbbso..",
    "..osbbbbbbbbso..",
    "..osbBbbbbBbso..",
    "...oBBBBBBBBo...",
    "..oBBbBBBBbBBo..",
    "....oso..oso....",
    "....oBo..oBo...."
  ], {o:"#2e2433",h:"#5e3b2e",H:"#825643",s:"#ffd5b0",l:"#ffe6cc",k:"#f7a3b5",e:"#241b29",W:"#241b29",b:"#4c93db",B:"#2d68a8",w:"#ffffff",r:"#e6504d",m:"#c74d4a"}),
  cap: sprite(["..oooo..",".oyYyyo.","oyrRrryo","oyrWrrRo","oyrrrRyo",".oyYYyo.","..oooo..","........"],{o:"#3a262c",r:"#e34b4b",R:"#b82d32",y:"#ffd35c",Y:"#e0a32b",W:"#ffffff"}),
  ball: sprite(["..oooo..",".olttwo.","oltWttto","otttwttO","otwttTtO",".oTtTTo.","..oooo..","........"],{o:"#2a361d",l:"#e0f774",t:"#c4e344",T:"#96b828",O:"#76941b",w:"#fffbe8",W:"#ffffff"}),
  cheese: sprite(["........",".....oo.","...oolYo",".oolyYYo","olyYyyYo","oyyYYyYo","oYyyYyyo","oooooooo"],{o:"#5e3f18",l:"#fff099",y:"#ffd35c",Y:"#d99824"}),
  duck: sprite(["..oooo..",".olyyob.",".oyeyoBb","..oyyo..",".olyyyo.","oyyYyyyo",".oyYYyo.","..oooo.."],{o:"#694914",l:"#fff3a6",y:"#ffe05c",Y:"#e3b42b",e:"#261c2b",b:"#f7a528",B:"#d17b12"}),
  shell: sprite(["...oo...","..olPo..",".olPpPo.","olPpPpPo","opPpPPPo",".oPPpPo.","..oPPo..","...oo..."],{o:"#6e314c",l:"#ffe8f0",p:"#ffc4d8",P:"#e87ca5"}),
};

/* ---------- drawing helpers ---------- */
function R(g,x,y,w,h,c){g.fillStyle=c;g.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h));}
function circ(g,cx,cy,r,c){g.fillStyle=c;for(let y=-r;y<=r;y++){const w=Math.floor(Math.sqrt(r*r-y*y));g.fillRect(cx-w,cy+y,w*2+1,1);}}
function ell(g,cx,cy,rx,ry,c){g.fillStyle=c;for(let y=-ry;y<=ry;y++){const w=Math.floor(rx*Math.sqrt(1-(y/ry)*(y/ry)));g.fillRect(cx-w,cy+y,w*2+1,1);}}
/* --- left/right walk without a side sprite: front sprite + forward lean (row shear), head leads, tail trails --- */
function drawCatLean(g,spr,x,y,lean,look,hb){
  // lean: top-row shift in px (row shear), look: extra px for head rows, hb: head rows pushed down (landing / breathing)
  const w=spr.width,h=spr.height,headEnd=Math.floor(h*0.58);
  for(let r=0;r<h;r++){
    let off=Math.round(lean*(h-1-r)/(h-1));
    if(look && r<=headEnd) off+=look;
    g.drawImage(spr,0,r,w,1,x+off,y+r+((hb && r<=headEnd)?hb:0),w,1);
  }
}
/* --- ONE tail for every view (front / back / side / minigames): light-orange 9-segment J-curl with a dark tip.
       Root = rump centre. Front/side view: drawn BEFORE the body (root hidden behind it, the tail leaves at the left hip and curls up).
       Back view: drawn AFTER the body (see drawBackCat) so it visibly grows from the rump centre.
       idle: slow sway of the curl, walking: quick flick, side-walk (side=true): trails low and straight behind.
       Segments lag each other (ribbon motion). Same shape and colours everywhere. --- */
function catTail(g,stray,moving,side,ox,oy){
  const base = side ? 0.05 : 0.18;
  const curl = side ? 0.03 : moving ? 0.15 + 0.07*Math.sin(t*9) : 0.17 + 0.10*Math.sin(t*3.2);
  const spd = moving ? 9 : 3.2;
  const pts = []; let x = -1 + (ox||0), y = -4 + (oy||0);   // rump centre
  for(let i=0;i<9;i++){
    pts.push([Math.round(x), Math.round(y)]);
    const ang = Math.min(1.45, base + i*curl + Math.sin(t*spd - i*0.7)*0.16*(i/8));
    x -= Math.cos(ang)*1.2; y -= Math.sin(ang)*1.2;
  }
  for(const [px,py] of pts) R(g, px-1, py-1, 4, 4, stray ? "#26232e" : "#352328");
  pts.forEach(([px,py],i) => R(g, px, py, 2, 2, stray ? (i >= 7 ? "#5d5f6e" : "#8e909e") : (i >= 7 ? "#d9853b" : "#f6b96e")));
}
// back view: tail-less back body first, then the same tail on top of it (so it starts at the rump centre).
function drawBackCat(g,body,moving,side,lean,look,hb,oy,stray){
  drawCatLean(g, body, -Math.floor(body.width/2), -body.height, lean, look, hb);
  catTail(g, stray, moving, side, Math.round(lean*2/15), oy||0);
}
/* --- Baduki the dog: front sprite + the same tricks as the cat (forward lean, head leads / bobs, wagging tail) --- */
function dogTail(g,mode,ox){          // mode: 0 still (asleep), 1 relaxed wag, 2 excited wag
  const w = mode === 0 ? 0 : Math.sin(t*(mode === 2 ? 24 : 7));
  const pts = []; let x = -7 + ox, y = -6, ang = 1.15 + w*0.5;
  for(let i=0;i<5;i++){ pts.push([Math.round(x), Math.round(y)]); x -= Math.cos(ang)*1.4; y -= Math.sin(ang)*1.4; ang += 0.12; }
  for(const [px,py] of pts) R(g, px-1, py-1, 5, 5, "#352328");
  pts.forEach(([px,py],i) => R(g, px, py, 3, 3, i >= 4 ? "#8a5a3a" : "#fff8ee"));
}
function drawDogActor(g,x,y,o){        // o: {dir, moving, sprint, bark, rest}
  const moving = !!o.moving, fast = !!o.sprint, ph = t*(fast ? 16 : 10);
  const lift = moving && Math.abs(Math.sin(ph)) > 0.45 ? 1 : 0;
  const hb = ((moving && !lift) || (!moving && Math.sin(t*2.2) > 0.5)) ? 1 : 0;
  const fr = moving && Math.sin(ph) > 0;
  const spr = o.rest ? SPR.dogSleep : o.bark ? SPR.dogBark : (fr ? SPR.dogB : SPR.dog);
  const lean = o.rest ? 0 : (moving ? (fast ? 2.6 : 1.8) + Math.sin(ph*2)*0.6 : 0.6);
  shadow(x, y, Math.max(8, 10 - lift));
  g.save(); g.translate(Math.round(x), Math.round(y - lift));
  if((o.dir||1) < 0) g.scale(-1, 1);
  dogTail(g, o.rest ? 0 : (fast || o.bark) ? 2 : 1, Math.round(lean*3/17));
  drawCatLean(g, spr, -10, -spr.height, lean, o.rest ? 0 : 1, o.bark ? -1 : hb);   // bark: head thrown back 1px
  g.restore();
}
/* --- shared cat actor (explore player + minigames): front / back / side, the last vertical view is remembered ---
       o = {facing:"down"|"up"|"side", dir:1|-1, vface:"down"|"up", moving, walk (+= dt*9 while moving), eat (seconds)} */
function catFace(o,dx,dy){
  if(Math.abs(dy) > Math.abs(dx)*0.85){ if(dy < -0.2) o.facing = "up"; else if(dy > 0.2) o.facing = "down"; }
  else if(dx < -0.15){ o.facing = "side"; o.dir = -1; }
  else if(dx > 0.15){ o.facing = "side"; o.dir = 1; }
  if(o.facing === "up" || o.facing === "down") o.vface = o.facing;
}
function drawCatActor(g,x,y,o,stray,squash,blink){
  const moving = !!o.moving, facing = o.facing || "down", ph = o.walk || 0, side = facing === "side";
  const back = (side ? (o.vface || "down") : facing) === "up";
  // body is lowest on foot contact (leg frame swap) and highest mid-stride; the head squashes into the body on landing / breathing / turns / munching
  const lift = moving && Math.abs(Math.sin(ph)) > 0.45 ? 1 : 0;
  const breath = !moving && Math.sin(t*2.4) > 0.55;
  const munch = o.eat > 0 && Math.sin(t*34) > 0;
  const hb = ((moving && !lift) || breath || munch || squash) ? 1 : 0;
  const fr = moving && Math.sin(ph) > 0;
  shadow(x, y, Math.max(side ? 6 : 4, (side ? 8 : 6) - lift), stray ? 1 : catShadow());
  g.save(); g.translate(Math.round(x), Math.round(y - lift));
  if((o.dir||1) < 0 && (side || !back)) g.scale(-1, 1);
  // waddle (front/back): head sways with each step. side: lean forward, head leads
  const lean = side ? (moving ? 1.4 + Math.sin(ph*2)*0.6 : 0.6) : (moving ? Math.sin(ph) : 0);
  const look = side ? 1 : 0;
  if(back) drawBackCat(g, stray ? (fr ? SPR.strayBackNTB : SPR.strayBackNT) : (fr ? SPR.catBackNTB : SPR.catBackNT), moving, side && moving, lean, look, hb, 0, stray);
  else {
    catTail(g, stray, moving, side && moving, Math.round(lean*3/15));
    const spr = stray ? (fr ? SPR.stray2 : SPR.stray) : ((blink && !moving && Juice.isBlinking()) ? SPR.catSleep : (fr ? SPR.cat2 : SPR.cat));
    drawCatLean(g, spr, -Math.floor(spr.width/2), -spr.height, lean, look, hb);
  }
  g.restore();
}
function rng(seed){return()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function pave(g, x0, y0, w, h, base, seam, speck){
  R(g, x0, y0, w, h, base);
  const tw = 26, th = 13;
  const startRow = Math.floor(y0 / th), endRow = Math.ceil((y0 + h) / th);
  for(let row = startRow; row <= endRow; row++){
    const y = row * th;
    if(y >= y0 && y < y0 + h){ g.globalAlpha = 0.45; R(g, x0, y, w, 1, seam); g.globalAlpha = 1; }
    const shift = (row % 2) * (tw / 2);
    const startCol = Math.floor((x0 - shift) / tw), endCol = Math.ceil((x0 + w - shift) / tw);
    for(let col = startCol; col <= endCol; col++){
      const x = col * tw + shift;
      const hash = ((col * 37 + row * 17) ^ (col * 13)) & 15;
      if(speck && hash < 3){
        const sx = Math.max(x0, x + 1), sy = Math.max(y0, y + 1);
        const sw = Math.min(x + tw - 1, x0 + w) - sx, sh = Math.min(y + th - 1, y0 + h) - sy;
        if(sw > 0 && sh > 0){ g.globalAlpha = 0.22; R(g, sx, sy, sw, sh, speck); g.globalAlpha = 1; }
      }
      if(x >= x0 && x < x0 + w){
        g.globalAlpha = 0.45;
        R(g, x, Math.max(y0, y), 1, Math.min(y + th, y0 + h) - Math.max(y0, y), seam);
        g.globalAlpha = 1;
      }
    }
  }
}
function bench(g, x, y, w){
  w = w || 26;
  // Grounded oval shadow
  ell(g, x + w/2, y + 8, w/2 + 2, 2, "rgba(18,14,34,0.24)");
  // Wrought-iron legs & scrolled side brackets
  R(g, x + 2, y + 5, 2, 4, "#2c283d"); R(g, x + w - 4, y + 5, 2, 4, "#2c283d");
  R(g, x + 1, y + 8, 4, 1, "#1e1b2b"); R(g, x + w - 5, y + 8, 4, 1, "#1e1b2b");
  // Upper backrest slats (3-tone warm cedar wood)
  R(g, x + 1, y - 1, w - 2, 2, "#d9a266"); R(g, x + 1, y - 1, w - 2, 1, "#edc087");
  R(g, x + 1, y + 1, w - 2, 1, "#7d5029");
  R(g, x + 1, y + 2, w - 2, 2, "#c2884c"); R(g, x + 1, y + 3, w - 2, 1, "#8f5c30");
  // Seat plank with sunlit front bevel & dark under-shadow
  R(g, x, y + 4, w, 2, "#e0aa6e"); R(g, x, y + 4, w, 1, "#f2cb96");
  R(g, x, y + 6, w, 1, "#6b4322");
  // Wrought-iron armrests + brass bolt rivets
  R(g, x, y, 2, 6, "#3a3552"); R(g, x, y, 1, 5, "#5a5478");
  R(g, x + w - 2, y, 2, 6, "#3a3552"); R(g, x + w - 1, y, 1, 5, "#5a5478");
  R(g, x + 4, y, 1, 1, "#4a3322"); R(g, x + w - 5, y, 1, 1, "#4a3322");
  R(g, x + 4, y + 4, 1, 1, "#7d5029"); R(g, x + w - 5, y + 4, 1, 1, "#7d5029");
}
function benchV(g, x, y, h){
  // Vertical east-facing station bench (backrest on left, seat facing right toward the train!)
  h = h || 28;
  ell(g, x + 5, y + h/2 + 2, 7, h/2 + 1, "rgba(18,14,34,0.22)");
  // Backrest slats on the left (3-tone warm cedar)
  R(g, x, y + 1, 3, h - 2, "#b87f47"); R(g, x, y + 1, 1, h - 2, "#8a5a30"); R(g, x + 2, y + 1, 1, h - 2, "#e0aa6e");
  // Seat planks facing right toward the train
  R(g, x + 3, y + 1, 5, h - 2, "#d9a266"); R(g, x + 4, y + 1, 2, h - 2, "#edc087");
  R(g, x + 7, y + 1, 1, h - 2, "#7d5029");
  // Wrought-iron top & bottom armrests + legs + rivets
  R(g, x - 1, y, 10, 2, "#3a3552"); R(g, x, y, 8, 1, "#5a5478");
  R(g, x - 1, y + h - 2, 10, 2, "#3a3552"); R(g, x, y + h - 2, 8, 1, "#5a5478");
  R(g, x + 1, y + 4, 1, 1, "#5a3a20"); R(g, x + 1, y + h - 5, 1, 1, "#5a3a20");
  R(g, x + 5, y + 4, 1, 1, "#7d5029"); R(g, x + 5, y + h - 5, 1, 1, "#7d5029");
}
function bush(g, x, y, r){
  r = r || 7;
  ell(g, x + 1, y + 2, r + 2, Math.max(2, Math.round(r * 0.45)), "rgba(18,30,16,0.24)");
  circ(g, x - Math.round(r*0.45), y, Math.round(r*0.78), "#2c6e3b");
  circ(g, x + Math.round(r*0.45), y, Math.round(r*0.78), "#2c6e3b");
  circ(g, x, y - Math.round(r*0.2), r, "#3f8e4d");
  circ(g, x - Math.round(r*0.3), y - Math.round(r*0.35), Math.round(r*0.7), "#5cb05c");
  circ(g, x + Math.round(r*0.25), y - Math.round(r*0.25), Math.round(r*0.5), "#5cb05c");
  R(g, x - Math.round(r*0.4), y - Math.round(r*0.6), 3, 2, "#89d47e");
  R(g, x + Math.round(r*0.1), y - Math.round(r*0.45), 2, 1, "#9be082");
}
function rockCluster(g, x, y){
  ell(g, x + 1, y + 2, 8, 3, "rgba(18,26,18,0.22)");
  ell(g, x - 2, y, 6, 4, "#5d6270"); ell(g, x - 2, y - 1, 5, 3, "#7e8494"); ell(g, x - 3, y - 2, 3, 2, "#a5abb8");
  R(g, x - 5, y - 2, 2, 1, "#cfd4e0");
  ell(g, x + 4, y + 1, 4, 3, "#545966"); ell(g, x + 4, y, 3, 2, "#787e8f"); R(g, x + 3, y - 1, 2, 1, "#a2a8b5");
  R(g, x - 1, y + 2, 2, 1, "#4b8c42"); // tiny moss tuft
}
function hayBale(g, x, y){
  ell(g, x + 8, y + 10, 11, 3, "rgba(24,28,16,0.24)");
  R(g, x, y + 1, 16, 9, "#b8882e"); R(g, x + 1, y, 14, 10, "#dba942");
  R(g, x + 1, y, 14, 3, "#f0c862"); R(g, x + 2, y, 11, 1, "#ffe596");
  R(g, x + 1, y + 8, 14, 2, "#9c6f22");
  R(g, x + 4, y, 1, 10, "#7d521b"); R(g, x + 11, y, 1, 10, "#7d521b");
  R(g, x + 2, y + 3, 2, 1, "#fff0a8"); R(g, x + 7, y + 5, 3, 1, "#f2cf6d"); R(g, x + 6, y + 2, 2, 1, "#fff0a8");
}
function stump(g, x, y){
  ell(g, x, y + 3, 8, 3, "rgba(20,28,16,0.24)");
  R(g, x - 5, y - 3, 10, 6, "#6b4528"); R(g, x - 4, y - 3, 2, 6, "#855835"); R(g, x - 6, y + 1, 12, 2, "#4f311b");
  ell(g, x, y - 3, 5, 2, "#d4a66e"); ell(g, x, y - 3, 3, 1, "#b0824a"); R(g, x - 1, y - 3, 2, 1, "#8c6132");
  R(g, x + 4, y, 2, 2, "#4f9648"); R(g, x + 5, y - 1, 1, 1, "#7fd18b");
}
function flowerClump(g, x, y, seed){
  const r = rng(seed);
  ell(g, x, y + 1, 9, 5, "rgba(62,122,46,0.28)");
  const cols = ["#fff5b8","#ff9fc0","#ffffff","#ffd25a","#b5e2ff"];
  for(let i = 0; i < 6; i++){
    const fx = x + Math.round((r() - 0.5) * 14), fy = y + Math.round((r() - 0.5) * 8);
    R(g, fx, fy + 1, 1, 2, "#3c7a2c"); R(g, fx - 1, fy + 2, 1, 1, "#579e43");
    const c = cols[Math.floor(r() * cols.length)];
    R(g, fx - 1, fy, 3, 2, c); R(g, fx, fy, 1, 1, "#ffe066");
  }
}
function bld(g,x,y,w,h,body,dark,seed,roofDeco){
  const r=rng(seed);
  const topOff = roofDeco !== false ? 4 + (seed % 3) * 4 : 0;
  const topY = y + topOff;
  if(roofDeco !== false){
    R(g,x,y,w,topOff,"#16122c");
    if(r()<.7) R(g,x+Math.floor(r()*(w-4))+2,y+1+Math.floor(r()*Math.max(1,topOff-2)),1,1,"#fff6c8");
    R(g,x+1,topY-2,w-2,2,dark); R(g,x+2,topY-2,w-4,1,"rgba(255,255,255,0.10)");
    if(seed%3===0){ R(g,x+Math.floor(w/2)-1,Math.max(y,topY-7),1,5,"#8a83b8"); R(g,x+Math.floor(w/2)-3,Math.max(y,topY-6),5,1,"#8a83b8"); R(g,x+Math.floor(w/2)-1,Math.max(y,topY-7),1,1,"#ff7a8a"); }
    else if(seed%3===1 && w>=34){ R(g,x+8,Math.max(y,topY-6),11,4,"#7a5138"); R(g,x+7,Math.max(y,topY-7),13,1,"#a87452"); R(g,x+10,Math.max(y,topY-5),3,2,"#593825"); }
    else if(w>=34){ R(g,x+w-16,Math.max(y,topY-5),9,3,"#4d496e"); R(g,x+w-15,Math.max(y,topY-4),7,1,"#78749e"); R(g,x+w-11,Math.max(y,topY-4),2,1,"#2e2a45"); }
  }
  R(g,x,topY,w,h-topOff,body);
  // Subtle horizontal masonry/brick bands & cornice molding
  R(g,x,topY,w,2,dark);
  R(g,x,topY+2,w,1,"rgba(255,255,255,0.12)");
  R(g,x,topY,2,h-topOff,"rgba(255,255,255,0.06)");
  R(g,x+w-2,topY,2,h-topOff,"rgba(0,0,0,0.14)");
  g.globalAlpha=0.10;
  for(let my=topY+6;my<y+h-8;my+=6) R(g,x+2,my,w-4,1,dark);
  g.globalAlpha=1;
  // Stone plinth foundation + cast ground shadow
  R(g,x,y+h-6,w,6,dark); R(g,x,y+h-6,w,1,"rgba(255,255,255,0.08)");
  R(g,x,y+h,w,4,"rgba(12,9,28,0.28)");
  // Detailed paned windows with frames, sills, curtains & warm highlights
  for(let wy=topY+8;wy<y+h-13;wy+=13)for(let wx=x+5;wx<x+w-9;wx+=11){
    const v=r();
    const lit = v<.38 ? "#ffd778" : v<.52 ? "#92e0ff" : v<.58 ? "#ffb0c4" : "#221d40";
    R(g,wx-1,wy-1,8,10,"rgba(14,10,28,0.42)");
    R(g,wx,wy,6,8,lit);
    if(v<.58){
      R(g,wx,wy,6,2,"rgba(255,255,255,0.32)");
      R(g,wx,wy+5,6,3,"rgba(0,0,0,0.14)");
      R(g,wx+2,wy,1,8,"rgba(40,30,60,0.35)"); // window mullion
      R(g,wx,wy+4,6,1,"rgba(40,30,60,0.30)");
    } else {
      R(g,wx+1,wy+1,2,2,"rgba(120,130,180,0.18)"); // subtle dark glass reflection
    }
    R(g,wx-1,wy+8,8,1,dark); R(g,wx-1,wy+9,8,1,"rgba(0,0,0,0.22)");
  }
}
const TREE_PALS = [
  ["#2c6e3b","#3f8e4d","#5cb05c","#89d47e"],
  ["#336e38","#4b9648","#6cb85c","#9be082"],
  ["#286342","#3a8558","#54a86c","#7fd18b"],
  ["#4d6b34","#6c8f43","#8cb558","#b5d979"]
];
function tree(g,x,y,v){
  const p = TREE_PALS[Math.abs(Math.round((v==null?(x*7+y*3):v))) % TREE_PALS.length];
  const sz = (Math.abs(Math.round(x+y)) % 3) - 1; // -1, 0, +1 size variety
  ell(g,x+1,y,11+sz,4,"rgba(18,26,20,0.22)");
  R(g,x-2,y-8,4,9,"#6b4528");
  R(g,x-1,y-8,1,8,"#855835");
  R(g,x-3,y-1,6,2,"#54351d");
  circ(g,x,y-15,10+sz,p[0]);
  circ(g,x-4,y-14,7+sz,p[0]);
  circ(g,x+4,y-14,7+sz,p[0]);
  circ(g,x-1,y-17,9+sz,p[1]);
  circ(g,x-5,y-16,6+sz,p[1]);
  circ(g,x+3,y-16,6+sz,p[1]);
  circ(g,x-3,y-20,5+sz,p[2]);
  circ(g,x+2,y-19,4+sz,p[2]);
  R(g,x-5,y-22,3,2,p[3]);
  R(g,x+1,y-20,2,2,p[3]);
}
function sunflower(g,x,y){
  R(g,x,y,1,6,"#3c7a2c");
  R(g,x-2,y+3,2,1,"#579e43"); R(g,x+1,y+2,2,1,"#579e43");
  R(g,x-1,y-4,3,7,"#ffd247"); R(g,x-3,y-2,7,3,"#ffd247"); R(g,x-2,y-3,5,5,"#f2b229");
  R(g,x-1,y-2,3,3,"#5c351c"); R(g,x,y-1,1,1,"#3b1f0e");
}
function patch(g,x,y,w,h,seed){
  const r=rng(seed);
  // Organic feathered meadow bed instead of a harsh rectangular sticker
  ell(g, x+w/2, y+h/2, Math.round(w/2+1), Math.round(h/2+1), "#8bc45a");
  ell(g, x+w/2, y+h/2, Math.round(w/2-2), Math.round(h/2-2), "#78b34d");
  for(let k=0;k<8;k++){
    const cx = x + 6 + Math.floor(r()*(Math.max(4,w-12)));
    const cy = y + 6 + Math.floor(r()*(Math.max(4,h-12)));
    ell(g, cx, cy, 8+Math.floor(r()*5), 6+Math.floor(r()*4), k%2 ? "#72ab48" : "#82bd54");
  }
  for(let yy=y+6;yy<y+h-5;yy+=9){
    for(let xx=x+6;xx<x+w-5;xx+=8){
      const dx = (xx - (x+w/2)) / (w/2), dy = (yy - (y+h/2)) / (h/2);
      if(dx*dx + dy*dy > 1.08) continue;
      const ox=Math.floor((r()-0.5)*4), oy=Math.floor((r()-0.5)*3);
      sunflower(g,xx+ox,yy+oy);
    }
  }
  for(let k=0;k<5;k++){
    R(g,x+4+Math.floor(r()*Math.max(2,w-8)),y+4+Math.floor(r()*Math.max(2,h-8)),2,2,r()<.5?"#ffffff":"#ff9fc0");
  }
}
function grass(g,c1,c2,seed,x0,w,h){
  x0 = x0 || 0; w = w || W; h = h || H;
  R(g,x0,0,w,h,c1);
  const r=rng(seed);
  // Soft sunlit meadow patches inset from edges so core/extension borders stay seamless
  const pad = 26, span = Math.max(0, w - pad*2);
  const blobs = span > 0 ? Math.max(3, Math.round(w*h/9000)) : 0;
  for(let b=0;b<blobs;b++){
    const bx = x0 + pad + Math.floor(r()*span), by = Math.floor(r()*h);
    g.globalAlpha = 0.08;
    ell(g, bx, by, 12+Math.floor(r()*12), 8+Math.floor(r()*8), b%2 ? "#e8ffb8" : "#4e9444");
    g.globalAlpha = 1;
  }
  for(let i=0;i<Math.round(w*h*0.0045);i++){
    const gx = x0+Math.floor(r()*w), gy = Math.floor(r()*h);
    R(g,gx,gy,2,1,c2);
    if(r()<.25) R(g,gx+1,gy-1,1,1,c2);
  }
}

/* ---------- new characters ---------- */
const BACK_ROWS = [
  "................",
  "..oo........oo..",
  ".odfo......ofdo.",
  ".offfoooooofffo.",
  ".offffddddffffo.",
  "offfffddddfffffo",
  "offffffffffffffo",
  ".offffddddffffo.",
  ".offrrrrrrrrffo.",
  "..oRRRRrrRRRRro.",
  "oo.offfddffrrfo.",
  "ofoofffddfffffo.",
  ".oofffffffffffo.",
  "..offfffddffffo.",
  "..owwwo..offwwo.",
  "..ooooo...oooo.."
];
const BACK2_ROWS = [
  "................",
  "..oo........oo..",
  ".odfo......ofdo.",
  ".offfoooooofffo.",
  ".offffddddffffo.",
  "offfffddddfffffo",
  "offffffffffffffo",
  ".offffddddffffo.",
  ".offrrrrrrrrffo.",
  ".orRRRRrrRRRRo..",
  ".ofrrffddfffo.oo",
  ".offfffddfffoofo",
  ".offfffffffffoo.",
  "..offfffddffffo.",
  "..owwffo..owwwo.",
  "...oooo...ooooo."
];
const BACK_JUMP_ROWS = [
  "..oo........oo..",
  ".odfo......ofdo.",
  ".offfoooooofffo.",
  ".offffddddffffo.",
  "offfffddddfffffo",
  "offffffffffffffo",
  ".offffddddffffo.",
  ".offrrrrrrrrffo.",
  ".orRRRRrrRRRRro.",
  ".ofrrffddffrrfo.",
  "..offffoooffffo.",
  "..offffofoofffo.",
  ".offfffofooffffo",
  "owwffffooofffwwo",
  "oooo..oooo..oooo",
  "................"
];
const SLEEP_ROWS = CAT_ROWS.map((r,i)=>i===6?"offffffffffffffo":i===7?"offoooffffoooffo":r);
const STRAY_PAL = {o:"#26232e",f:"#8e909e",d:"#5d5f6e",w:"#f4f1ea",p:"#f59bb0",e:"#2a1f2f",r:"#3d7fd6",R:"#2658a6"};
const NEIGHBOR_PAL = {o:"#3b2a2a",f:"#e8e0d0",d:"#b8a890",w:"#ffffff",p:"#f59bb0",e:"#2a1f2f",r:"#5ab552",R:"#3c8736"};
/* Baduki the dog, drawn in the cat's sprite language (same outline colour, shiny eyes, collar where the cat has its scarf)
   with dog traits: floppy brown ears, caramel eye patches, cream muzzle + big nose, tongue, white chest. 20x18, feet on the bottom row. */
const DOG_FRONT = [
  "....................",
  "....oooooooooooo....",
  "..ooowwwwwwwwwwooo..",
  ".obbbwwwwwwwwwwbbbo.",
  ".oBbbPPPPwwPPPPbbBo.",
  ".oBbbPwePwwPewPbbBo.",
  ".obbbPeePwwPeePbbbo.",
  ".obbbPPPwnnwPPPbbbo.",
  ".obbbtwwccccwwtbbbo.",
  ".ooobwwwoppowwwbooo.",
  "...oowwwoccowwwoo...",
  "....orrrrrrrrrro....",
  "....oRRRRyyRRRRo....",
  "...owwwwwwwwwwwwo...",
  "..owwwwwccccwbbwwo..",
  "..owwwwwwwwwwbwwwo..",
  "..owwoowwwwwwoowwo..",
  "...oo.oooooooo.oo..."
];
const DOG_WALK_B = [
  "....................",
  "....oooooooooooo....",
  "..ooowwwwwwwwwwooo..",
  ".obbbwwwwwwwwwwbbbo.",
  ".oBbbPPPPwwPPPPbbBo.",
  ".oBbbPwePwwPewPbbBo.",
  ".obbbPeePwwPeePbbbo.",
  ".obbbPPPwnnwPPPbbbo.",
  ".obbbtwwccccwwtbbbo.",
  ".ooobwwwoppowwwbooo.",
  "...oowwwoccowwwoo...",
  "....orrrrrrrrrro....",
  "....oRRRRyyRRRRo....",
  "...owwwwwwwwwwwwo...",
  "..owwwwwccccwbbwwo..",
  "..owwwwwwwwwwbwwwo..",
  "..ooooowwwwwwoowwo..",
  "......oooooooo.oo..."
];
const DOG_BARK = [
  "....................",
  "....oooooooooooo....",
  "..ooowwwwwwwwwwooo..",
  ".obbbwwwwwwwwwwbbbo.",
  ".oBbbPPPPwwPPPPbbBo.",
  ".oBbbPwePwwPewPbbBo.",
  ".obbbPeePwwPeePbbbo.",
  ".obbbPPPwnnwPPPbbbo.",
  ".obbbtwwnnnnwwtbbbo.",
  ".ooobwwwnppnwwwbooo.",
  "...oowwwoppowwwoo...",
  "....orrrrrrrrrro....",
  "....oRRRRyyRRRRo....",
  "...owwwwwwwwwwwwo...",
  "..owwwwwccccwbbwwo..",
  "..owwwwwwwwwwbwwwo..",
  "..owwoowwwwwwoowwo..",
  "...oo.oooooooo.oo..."
];
const DOG_SLEEP = [
  "....................",
  "....oooooooooooo....",
  "..ooowwwwwwwwwwooo..",
  ".obbbwwwwwwwwwwbbbo.",
  ".oBbbPPPPwwPPPPbbBo.",
  ".oBbbPPPPwwPPPPbbBo.",
  ".obbbPooPwwPooPbbbo.",
  ".obbbPPPwnnwPPPbbbo.",
  ".obbbtwwccccwwtbbbo.",
  ".ooobwwwoppowwwbooo.",
  "...oowwwoccowwwoo...",
  "....orrrrrrrrrro....",
  "....oRRRRyyRRRRo....",
  "...owwwwwwwwwwwwo...",
  "..owwwwwccccwbbwwo..",
  "..owwwwwwwwwwbwwwo..",
  "..owwoowwwwwwoowwo..",
  "...oo.oooooooo.oo..."
];
const DOG_PAL = {o:"#352328", w:"#fff8ee", c:"#ecd9bd", b:"#8a5a3a", B:"#b07a4e", P:"#d29a62", e:"#24192b", n:"#1d1621", p:"#ff8fa8", t:"#ff9eb5", r:"#4a8fd6", R:"#2f6aa8", y:"#ffd35c"};

/* 1:1 Pixel Sprites for Ferry Puzzle & Items (Scale-matched to 1px texel) */
const DUCK_SIDE_ROWS = [
  "....oooo....",
  "...oyyyyo...",
  "..oyweyyo...",
  "..oyyyyobbb.",
  "..oyyyyoBBB.",
  "...oyyyyooo.",
  "..oyyyyyyyyy.",
  ".oyyyyYYyyyo",
  ".oyyyYYYyyyo",
  "..oyyyyyyyo.",
  "...o.b..b...",
  "...obb.obb.."
];
const DUCK_PAL = {o:"#3a2c14",y:"#ffe266",Y:"#f0b830",b:"#ff9224",B:"#d96b14",e:"#241820",w:"#ffffff"};

const SACK_ROWS = [
  ".....ooo.....",
  "....ohshso...",
  ".....orooo...",
  "...oohssshoo.",
  "..ohhhhhssso.",
  ".ohhsshGssso.",
  ".ohhssgGggso.",
  ".ohhsssGgsso.",
  ".ohssssSssso.",
  ".ohsssSSSSso.",
  "..osssSSSSo..",
  "...ooooooo...",
  "............."
];
const SACK_PAL = {o:"#2c1c10",s:"#d4a36a",S:"#b8824a",h:"#ebd09e",r:"#704422",g:"#5aa846",G:"#3e7a2e"};

const BASKET_ROWS = [
  "....ooo..o....",
  "...obbeoobb...",
  "..oblbeobBbo..",
  ".oowwwwwwwwoo.",
  ".owWwWwWwWwWo.",
  ".oWwWwWwWwWwo.",
  ".owWwWwWwWwWo.",
  ".oWwWwWwWwWwo.",
  "..oWWWWWWWWo..",
  "...oooooooo...",
  ".............."
];
const BASKET_PAL = {o:"#241e30",w:"#cca06a",W:"#966632",b:"#3f7cc4",B:"#26528c",l:"#d8eef8",e:"#ffffff"};

const FISH_ROWS = ["...oooo...",".oobbbbo.o","oebbbbbbob","obbllllbob",".ooblllo.o","...oooo..."];
const FISH = [
  {key:"f1",name:"멸치",pts:1,b:"#b8c4d0",l:"#e6eef5"},
  {key:"f3",name:"고등어",pts:3,b:"#3f7cc4",l:"#d8eef8"},
  {key:"f5",name:"도미",pts:5,b:"#ff7a8a",l:"#ffd6dc"},
  {key:"f10",name:"황금 생선",pts:10,b:"#ffcf3d",l:"#fff3a0"},
];
Object.assign(SPR, {
  catBack: sprite(BACK_ROWS, CAT_PAL),
  catBack2: sprite(BACK2_ROWS, CAT_PAL),
  catBackJump: sprite(BACK_JUMP_ROWS, CAT_PAL),
  catSide: SPR.cat, catSideB: SPR.cat2, catSideJump: SPR.cat2,   // left/right = front sprite + lean animation
  stray: sprite(CAT_ROWS, STRAY_PAL), stray2: sprite(CAT2_ROWS, STRAY_PAL),
  strayBack: sprite(BACK_ROWS, STRAY_PAL), strayBack2: sprite(BACK2_ROWS, STRAY_PAL),
  strayBackJump: sprite(BACK_JUMP_ROWS, STRAY_PAL),
  straySide: sprite(CAT_ROWS, STRAY_PAL), straySideB: sprite(CAT2_ROWS, STRAY_PAL),
  straySideJump: sprite(CAT2_ROWS, STRAY_PAL),
  neighborSleep: sprite(SLEEP_ROWS, NEIGHBOR_PAL),
  dog: sprite(DOG_FRONT, DOG_PAL), dogB: sprite(DOG_WALK_B, DOG_PAL), dogBark: sprite(DOG_BARK, DOG_PAL), dogSleep: sprite(DOG_SLEEP, DOG_PAL),
  duckSide: sprite(DUCK_SIDE_ROWS, DUCK_PAL),
  sack: sprite(SACK_ROWS, SACK_PAL),
  basket: sprite(BASKET_ROWS, BASKET_PAL),
});
// Compose back-view variants: rows r0..r1 taken from alt. WalkB = back sprite with swapped legs (tail stays behind), Idle = tail flicked.
function composeSprite(base, alt, r0, r1){
  const c = document.createElement("canvas"); c.width = base.width; c.height = base.height;
  const g = c.getContext("2d"); g.drawImage(base, 0, 0);
  g.clearRect(0, r0, base.width, r1 - r0 + 1);
  g.drawImage(alt, 0, r0, alt.width, r1 - r0 + 1, 0, r0, alt.width, r1 - r0 + 1);
  return c;
}
// Tail-less back body: the baked tail pixels are erased and the hip outline straightened; the tail is animated in code (drawBackCat).
function editSprite(base, ops, pal){
  pal = pal || CAT_PAL;
  const c = document.createElement("canvas"); c.width = base.width; c.height = base.height;
  const g = c.getContext("2d"); g.drawImage(base, 0, 0);
  for(const [x, y, ch] of ops){ g.clearRect(x, y, 1, 1); if(ch !== "."){ g.fillStyle = pal[ch]; g.fillRect(x, y, 1, 1); } }
  return c;
}
SPR.catBackNT  = editSprite(SPR.catBack, [[0,10,"."],[1,10,"."],[0,11,"."],[1,11,"."],[1,12,"."],[2,10,"o"],[3,10,"f"],[3,11,"f"]]);
SPR.catBackNTB = composeSprite(SPR.catBackNT, SPR.catBack2, 14, 15);   // same body, legs swapped
SPR.strayBackNT  = editSprite(SPR.strayBack, [[0,10,"."],[1,10,"."],[0,11,"."],[1,11,"."],[1,12,"."],[2,10,"o"],[3,10,"f"],[3,11,"f"]], STRAY_PAL);
SPR.strayBackNTB = composeSprite(SPR.strayBackNT, SPR.strayBack2, 14, 15);

FISH.forEach(f => SPR[f.key] = sprite(FISH_ROWS, {o:"#2b2140", e:"#ffffff", b:f.b, l:f.l}));
// ice fish (fish stage, from the third try on): only OUR cat gets its effect (it freezes the rival for a few seconds); for the rival it is a plain +5 fish
const ICE_FISH = {key:"fi", name:"얼음 생선", pts:5, b:"#7fd8ff", l:"#e8fbff"};
SPR[ICE_FISH.key] = sprite(FISH_ROWS, {o:"#2b2140", e:"#ffffff", b:ICE_FISH.b, l:ICE_FISH.l});

/* ---------- shared helpers (minigames) ---------- */
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
const esc = s => String(s).replace(/[&<>"]/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const jo = (n,a,b) => { const c=n.charCodeAt(n.length-1); return n + (c>=0xAC00&&c<=0xD7A3&&(c-0xAC00)%28>0 ? a : b); };
let pops=[];
function pop(x,y,txt,c){ pops.push({x,y,txt,c,life:.9}); }
function stepPops(dt){ for(const p of pops){ p.y-=18*dt; p.life-=dt; } pops=pops.filter(p=>p.life>0); }
function drawParts(ox){
  ox=ox||0;
  for(const p of parts){ ctx.globalAlpha=Math.max(0,p.life/.7); R(ctx,p.x-ox,p.y,2,2,p.c); }
  for(const p of pops){ ctx.globalAlpha=Math.min(1,p.life*2); pxText(p.txt,Math.round(p.x-ox-p.txt.length*2),Math.round(p.y),p.c,1,true); }
  ctx.globalAlpha=1;
  ctx.save();
  if(ox) ctx.translate(-Math.round(ox), 0);
  Juice.drawParticles(ctx);
  Juice.drawFloats(ctx);
  ctx.restore();
}
// tiny 3x5 pixel digits for score pops and on-canvas counters
const DIG={"0":"111101101101111","1":"010110010010111","2":"111001111100111","3":"111001111001111","4":"101101111001001",
  "5":"111100111001111","6":"111100111101111","7":"111001010010010","8":"111101111101111","9":"111101111001111","+":"000010111010000","m":"000000111111101"};
function pxText(str,x,y,c,s,outline){
  s=s||1;
  const pass=(ox,oy,col)=>{ let cx=x; for(const ch of str){ const m=DIG[ch]; if(m) for(let i=0;i<15;i++) if(m[i]==="1") R(ctx,cx+(i%3)*s+ox,y+Math.floor(i/3)*s+oy,s,s,col); cx+=4*s; } };
  if(outline){ pass(-1,0,"#2b2140"); pass(1,0,"#2b2140"); pass(0,-1,"#2b2140"); pass(0,1,"#2b2140"); }
  pass(0,0,c);
}
const hudCache={};
function setHTML(id,html){ if(id==="chapter") html=html.replace("</b> · ",'</b><span class="cs"> · </span>'); if(hudCache[id]!==html){ hudCache[id]=html; $(id).innerHTML=html; } }
function bar(label,frac,color){
  return `<div class="meter"><span>${label}</span><div class="track"><i style="width:${Math.round(clamp(frac,0,1)*100)}%;background:${color}"></i></div></div>`;
}

/* ---------- world ---------- */
const NPCS = {
  gugu:{name:"구구",species:"도시 비둘기",persona:"수다스럽고 반짝이는 물건을 모으는 게 취미인 골목 정보통",voice:"말끝에 '~구구', '~라구'를 붙이는 빠르고 수다스러운 반말",
    quest:"자동차가 쌩쌩 달리는 5차선 큰길을 건너 길 건너편까지 와 보라는 시험",done:"무시무시한 5차선 큰길을 무사히 건너왔다",item:"",
    clue:"이삿날 파란 트럭이 소금 냄새 나는 상자를 싣고 공원 쪽으로 갔다. 공원의 늙은 개 몽실 할아버지가 그 트럭을 봤을 것이다."},
  mongsil:{name:"몽실",species:"늙은 동네 개",persona:"느긋하고 지혜로운 공원 터줏대감. 아직도 노는 걸 좋아한다",voice:"'허허', '~구먼', '~라네' 같은 느릿한 할아버지 말투",
    quest:"공원 골목대장 길고양이 깜냥과 골목길 달리기 시합을 해서 이기라는 것",done:"깜냥과의 달리기 시합에서 이겼다",item:"",
    clue:"파란 트럭의 짐은 기차역에서 남쪽 바닷가 '해솔'로 가는 화물기차에 옮겨졌다. 역에 사는 쥐 치즈가 기차 일을 훤히 안다."},
  chizu:{name:"치즈",species:"기차역 쥐",persona:"겁이 많지만 셈이 빠른 꼬마 장사꾼 쥐",voice:"놀라면 '찍!' 하고, 손님을 대하듯 공손한 존댓말",
    quest:"화물칸에서 쏟아진 생선을, 생선을 노리는 길고양이 깜냥보다 더 많이 주워 달라는 것",done:"생선 줍기 시합에서 깜냥을 이기고 승강장을 말끔히 치웠다",item:"",
    clue:"해솔행 화물칸 문이 지금 열려 있다. 바다 냄새가 날 때까지 타고 가다 해바라기 들판 간이역에서 내려라. 들판의 엄마 오리 꽥순이 길을 안다."},
  kkwak:{name:"꽥순",species:"엄마 오리",persona:"걱정 많고 정 많은 엄마 오리. 아기 오리 셋이 들판 건너편 둥지에 있는데 사나운 개 바둑이 때문에 가지 못한다",voice:"다급하지만 다정한 말투, 감탄할 때 '꽥!'",
    quest:"사나운 개 바둑이를 피해 숨어 가며 들판 건너편 둥지의 아기 오리들을 데려와 달라는 것",done:"바둑이를 따돌리고 아기 오리 셋을 데려왔다",item:"",
    clue:"언덕 너머 해솔마을에 새로 이사 온 소녀가 매일 저녁 바닷가를 돌며 누군가의 이름을 부른다. 갈매기 끼룩에게 물어봐라."},
  kkiruk:{name:"끼룩",species:"바닷가 갈매기",persona:"허세가 있지만 의리 있는 바닷가 비행사",voice:"말끝에 '끼룩!'을 붙이는 호탕한 반말",
    quest:"비슷하게 생긴 집이 많은 해솔마을을 둘러보며 단서를 모아 기억 속 빨간 지붕 집을 직접 찾아내라는 것",done:"기억 속 집을 찾아냈다",item:"",
    clue:"수아의 새 집은 마을 어딘가에 있다. 기억 속 집의 특징과 하나하나 맞춰 봐라."},
  suah:{name:"수아",species:"열 살 소녀, 고양이의 주인",persona:"이사 온 새 집 마당에 매일 밥그릇을 채워 두고, 저녁마다 바닷가에서 누군가의 이름을 부르던 아이",voice:"울먹이다 웃는 열 살 아이의 다정한 반말"},
  stray:{name:"깜냥",species:"골목 길고양이",persona:"골목 대장을 자처하는 장난기 많고 승부욕 강한 회색 길고양이. 속은 다정하다",voice:"능청스럽고 자신만만한 반말, 가끔 말끝에 '냥'을 붙인다"},
  dog:{name:"바둑이",species:"들판 지킴이 개",persona:"낯선 동물만 보면 쫓아가는 혈기왕성한 개",voice:"'멍!'을 섞은 우렁찬 반말"},
};
const AREAS = [
  {ch:"1장",name:"별빛 사거리",card:"눈을 떠 보니 낯선 밤의 사거리였다.\n이름도, 어떻게 여기까지 왔는지도 흐릿하다.\n다만 바람에 소금 냄새가 아주 희미하게 섞여 있다.",
   desc:"밤의 도시 한복판 사거리. 네온사인, 자동차, 골목",
   npc:"gugu",nx:132,ny:126,item:"cap",items:[[62,224],[22,130],[164,116]],start:[90,300],exit:[78,22,24,16],exitHint:"위쪽 골목",
   obs:[[0,0,75,96],[105,0,75,96],[0,232,40,88],[140,244,40,76],[118,208,20,13],[48,292,28,7]]},
  {ch:"2장",name:"중앙공원",card:"아침 햇살이 내려앉은 공원. 늙은 개 한 마리가 꼬리를 느긋하게 흔들고 있다.",
   desc:"아침의 도시 공원. 연못, 나무, 벤치",
   npc:"mongsil",nx:136,ny:152,item:"ball",items:[[30,206],[160,288],[60,84]],start:[90,300],exit:[76,22,28,16],exitHint:"북쪽 길",
   obs:[[16,134,60,34],[146,74,8,8],[21,49,8,8],[156,199,8,8],[24,244,8,8],[121,24,8,8],[118,262,26,8]]},
  {ch:"3장",name:"노을 기차역",card:"해 질 녘 기차역. '해솔행' 화물기차가 칙칙 숨을 고르고 있다.",
   desc:"노을 지는 기차역 승강장. 남쪽 해솔행 화물기차가 서 있다",
   npc:"chizu",nx:74,ny:240,item:"cheese",items:[[14,102],[104,196],[50,150]],start:[60,300],exit:[110,44,22,30],exitHint:"열린 화물칸 문",
   obs:[[132,0,48,320],[16,62,10,10],[16,172,10,10],[86,112,10,10],[34,226,26,18],[56,34,10,28]]},
  {ch:"4장",name:"해바라기 들길",card:"기차에서 내리자 바람에 짠 내가 섞여 있었다. 이 들판 너머 어딘가에 바다가 있다.",
   desc:"바다 근처 시골 해바라기 들판과 시냇물, 나무다리",
   npc:"kkwak",nx:70,ny:166,item:"duck",items:[[24,292],[162,172],[116,84]],start:[95,300],exit:[82,22,26,16],exitHint:"들길 북쪽",
   obs:[[0,128,82,20],[108,128,72,20],[0,176,56,52],[132,196,48,60],[0,30,50,60],[136,24,44,66]]},
  {ch:"5장",name:"해솔마을",card:"언덕을 넘자 눈앞에 바다가 펼쳐졌다. 저 멀리 하얀 등대가 보인다.",
   desc:"바다가 보이는 작은 시골 마을. 모래사장, 등대, 비슷하게 생긴 집들",
   npc:"kkiruk",nx:118,ny:176,item:"shell",items:[[112,262],[126,108],[104,302]],start:[60,305],exit:[34,60,24,10],exitHint:"마을",
   obs:[[8,16,74,44],[8,150,44,36],[108,20,18,40],[136,0,44,320]]},
];
const CLUE_SHORT = [
  "파란 이삿짐 트럭이 공원 쪽으로 갔다",
  "짐은 기차역에서 남쪽 '해솔'행 화물기차로",
  "해바라기 들판 간이역에서 내려라",
  "해솔마을 소녀가 매일 저녁 바닷가에서 누군가를 부른다",
  "기억 속 빨간 지붕 집을 찾아냈다",
];
const TONES = {kind:"다정",brave:"용감",playful:"장난",curious:"호기심"};
const TONE_COLORS = {kind:"#e36f8f",brave:"#e0823a",playful:"#7a6ad8",curious:"#1f7f8a"};

function passengerCar(g, x, y, w, h, body, dark, light, stripe, hasCab){
  // Deep cast shadow onto gravel track bed
  R(g,x-3,y+2,3,h-2,"rgba(15,10,22,0.34)");
  // Accordion rubber coupler at top connecting to previous car
  R(g,x+11,y-6,w-22,6,"#252030");
  for(let cy=y-5;cy<y;cy+=2) R(g,x+12,cy,w-24,1,"#3d364d");
  // Main 3D rounded top-down passenger carriage roof (4-tone cylindrical shading)
  R(g,x,y,w,h,dark);
  R(g,x+2,y+1,w-4,h-2,body);
  R(g,x+7,y+2,w-14,h-4,light);
  R(g,x+14,y+2,w-28,h-4,"rgba(255,255,255,0.22)"); // sunlit roof crown spine
  // Accent livery stripes along left & right roof shoulders
  R(g,x+4,y+2,2,h-4,stripe); R(g,x+w-6,y+2,2,h-4,stripe);
  // Beveled left & right passenger windows (warm amber cabin glow) & boarding doors
  for(let wy=y+10; wy<y+h-16; wy+=16){
    const isDoor = ((wy-y)/16|0)===1 || ((wy-y)/16|0)===4;
    if(isDoor){
      R(g,x,wy,3,10,"#242038"); R(g,x+1,wy+1,2,8,"#ffe4ad"); R(g,x,wy+5,3,1,"#242038");
      R(g,x+w-3,wy,3,10,"#242038"); R(g,x+w-3,wy+1,2,8,"#ffe4ad"); R(g,x+w-3,wy+5,3,1,"#242038");
    } else {
      R(g,x,wy,3,11,"#242038"); R(g,x+1,wy+1,2,9,"#ffd984"); R(g,x+1,wy+1,1,3,"#fff8d4");
      R(g,x+w-3,wy,3,11,"#242038"); R(g,x+w-3,wy+1,2,9,"#ffd984");
    }
  }
  // Rooftop HVAC air-conditioning units & vent grilles
  for(let ay=y+18; ay<y+h-30; ay+=44){
    R(g,x+11,ay+1,w-22,20,"rgba(18,14,30,0.28)");
    R(g,x+10,ay,w-20,18,"#8c92ab"); R(g,x+11,ay+1,w-22,16,"#b8bfd6"); R(g,x+12,ay+1,w-24,2,"#e2e7f5");
    for(let vy=ay+4;vy<ay+14;vy+=3) R(g,x+14,vy,w-28,1,"#5e6580");
  }
  // Diamond pantograph (집전기) on upper roof section
  if(h>=110){
    const py=y+46, cx=x+Math.floor(w/2);
    R(g,cx-9,py,18,1,"#3a354d"); R(g,cx-9,py+10,18,1,"#3a354d");
    R(g,cx-7,py+1,1,9,"#5c5678"); R(g,cx+6,py+1,1,9,"#5c5678");
    R(g,cx-5,py+4,10,2,"#2a2538"); R(g,cx-1,py+2,2,6,"#8c92ab");
  }
  // Rounded cab nose with front windshield & headlights/taillights
  if(hasCab){
    R(g,x+2,y+h-12,w-4,12,dark); R(g,x+4,y+h-10,w-8,8,body);
    R(g,x+6,y+h-7,w-12,4,"#1f1b38"); R(g,x+8,y+h-6,8,2,"#8fd3ff");
    R(g,x+7,y+h-2,4,2,"#fff6a0"); R(g,x+w-11,y+h-2,4,2,"#fff6a0");
  }
}
function stationCrate(g, x, y, w, h){
  R(g,x-1,y+h,w+2,3,"rgba(30,20,16,0.24)");
  R(g,x,y,w,h,"#7d542d"); R(g,x+1,y+1,w-2,h-2,"#ba8850");
  R(g,x+1,y+1,w-2,2,"#dfa96e"); R(g,x+1,y+h-3,w-2,2,"#996c3d");
  // Horizontal plank seams + center vertical brace + iron corner brackets
  R(g,x+2,y+Math.floor(h/2),w-4,1,"#8f6234");
  R(g,x+Math.floor(w/2)-1,y+1,2,h-2,"#8f6234");
  [[x,y],[x+w-3,y],[x,y+h-3],[x+w-3,y+h-3]].forEach(([bx,by])=>R(g,bx,by,3,3,"#4d465e"));
}
function stationPillar(g, x, y){
  g.globalAlpha=0.22; R(g,x-15,y+3,17,9,"#3d2c28"); g.globalAlpha=1;
  R(g,x-1,y-1,12,12,"#4f443b"); R(g,x,y,10,10,"#857566");
  R(g,x+1,y+1,8,3,"#c9b8a3"); R(g,x+1,y+4,8,4,"#6e6052");
  R(g,x+2,y+2,2,2,"#ebe0cf"); R(g,x,y+8,10,2,"#594d42");
}
function bowl(g,x,y,full){   // detailed 4-tone ceramic pet bowl; empty ones are a quiet clue in chapters 1-4
  ell(g,x,y,6,2,"rgba(18,14,28,0.24)");
  R(g,x-5,y-4,10,4,"#b8885a"); R(g,x-4,y-4,8,4,"#cfa172");
  R(g,x-5,y-1,10,1,"#875d39"); R(g,x-3,y-3,2,2,"#e8c69b"); // ceramic glaze highlight
  R(g,x-6,y-5,12,2,"#edd0a6"); R(g,x-5,y-5,10,1,"#fff0d4");
  R(g,x-4,y-4,8,1,full?"#9e5b27":"#523828");
  if(full){ R(g,x-3,y-5,6,1,"#c97b3a"); R(g,x-2,y-6,4,1,"#e09a52"); R(g,x-1,y-6,1,1,"#ffd38a"); }
}
function streetLamp(g, x, y, drawHalo){
  // Soft dual-layer warm ground light pool + lantern halo (when static extLamp)
  if(drawHalo){
    g.globalAlpha=.10; ell(g,x+1,y+25,18,7,"#ffe9a8");
    g.globalAlpha=.14; ell(g,x+1,y+25,10,4,"#fff4c2");
    g.globalAlpha=.16; circ(g,x+1,y-1,9,"#ffe9a8");
    g.globalAlpha=1;
  }
  // Tiered cast-iron base plinth
  R(g,x-3,y+23,8,2,"#25203b"); R(g,x-2,y+21,6,3,"#47416b"); R(g,x-2,y+21,2,2,"#746da3");
  R(g,x-1,y+19,4,2,"#5c5587");
  // Fluted iron pole with left highlight & mid decorative collar
  R(g,x,y+3,2,17,"#5e578c"); R(g,x,y+3,1,17,"#9c95cc"); R(g,x+2,y+4,1,16,"#2a2542");
  R(g,x-1,y+11,4,1,"#7f78b0"); R(g,x-1,y+12,4,1,"#373154");
  // Scroll cross-bar & ornate 4-tone glowing glass lantern cage
  R(g,x-3,y+2,8,1,"#3a3459"); R(g,x-2,y+3,6,1,"#26213d");
  R(g,x-3,y-4,8,6,"#26213d"); // lantern iron cage outline
  R(g,x-2,y-3,6,4,"#ffd066"); R(g,x-1,y-3,4,4,"#fff6c4"); R(g,x,y-2,2,2,"#ffffff");
  R(g,x-1,y-3,1,4,"rgba(42,35,66,0.38)"); R(g,x+2,y-3,1,4,"rgba(42,35,66,0.38)"); // glass cage mullions
  // Peaked iron lantern roof + finial spire
  R(g,x-4,y-5,10,2,"#342e52"); R(g,x-3,y-6,8,1,"#575080");
  R(g,x-1,y-7,4,1,"#47416b"); R(g,x,y-9,2,2,"#7f78b0");
}
function planterBox(g, x, y){
  R(g,x-1,y+12,22,2,"rgba(14,10,28,0.28)");
  R(g,x-1,y,22,13,"#3d3859"); R(g,x,y+1,20,11,"#5c5580"); R(g,x,y+1,20,2,"#847cb0");
  R(g,x+1,y+2,18,8,"#2c6e3b"); R(g,x+2,y+2,16,6,"#3f8e4d");
  R(g,x+3,y+3,6,4,"#5cb05c"); R(g,x+11,y+3,6,4,"#5cb05c");
  R(g,x+4,y+3,2,2,"#89d47e"); R(g,x+12,y+4,2,1,"#89d47e");
  R(g,x+8,y+5,2,1,"#ff9fc0"); R(g,x+15,y+3,1,1,"#fff3a0");
}
function shopBld(g, x, y, w, h, wall, aw1, aw2){
  // Warm storefront light spilling onto sidewalk
  g.globalAlpha=0.13; ell(g,x+w/2,y+2,w/2+6,8,"#ffd36b"); g.globalAlpha=1;
  // Brick/stucco shop facade with corner pilasters & subtle masonry lines
  R(g,x,y,w,h,wall);
  R(g,x,y,3,h,"rgba(255,255,255,0.08)"); R(g,x+w-3,y,3,h,"rgba(0,0,0,0.16)");
  g.globalAlpha=0.10; for(let by=y+14;by<y+h;by+=7) R(g,x+3,by,w-6,1,"#1a1026"); g.globalAlpha=1;
  // Scalloped 3D striped awning + deep fold shadow
  R(g,x,y+9,w,4,"rgba(16,10,26,0.34)");
  for(let sx=0;sx<w;sx+=6){
    const w1=Math.min(3,w-sx), w2=Math.min(3,Math.max(0,w-sx-3));
    if(w1>0){ R(g,x+sx,y,w1,9,aw1); R(g,x+sx,y,w1,2,"rgba(255,255,255,0.22)"); R(g,x+sx,y+8,w1,2,"rgba(0,0,0,0.18)"); }
    if(w2>0){ R(g,x+sx+3,y,w2,9,aw2); R(g,x+sx+3,y+8,w2,2,"rgba(0,0,0,0.14)"); }
  }
  R(g,x,y,w,1,"rgba(255,255,255,0.25)");
  // Detailed display window with dark timber frame, mullions, backlit interior shelves & glass sheen
  const wx=x+4, wy=y+16, ww=w-8, wh=23;
  R(g,wx-1,wy-1,ww+2,wh+2,"#2d1929");
  R(g,wx,wy,ww,wh,"#f5c45e");
  R(g,wx,wy,ww,7,"#ffdf8a"); // warm top interior glow
  R(g,wx+Math.floor(ww/2)-2,wy+1,4,2,"#fff7d1"); // hanging pendant lamp
  // Backlit bakery/café shelf & pastry/plant silhouettes
  R(g,wx+1,wy+15,ww-2,2,"#9e6438");
  R(g,wx+3,wy+12,5,3,"#c97b3a"); R(g,wx+10,wy+11,6,4,"#d98d48");
  if(ww>=26){ R(g,wx+19,wy+12,4,3,"#598c4a"); R(g,wx+20,wy+10,2,2,"#ff9fc0"); }
  // Diagonal glass reflection glint & window mullions
  g.globalAlpha=0.28; R(g,wx+2,wy+2,4,14,"#ffffff"); R(g,wx+7,wy+2,2,10,"#ffffff"); g.globalAlpha=1;
  R(g,wx+Math.floor(ww/2),wy,1,wh,"#3b2134"); R(g,wx,wy+9,ww,1,"#3b2134");
  // Projecting brick windowsill
  R(g,wx-2,wy+wh+1,ww+4,2,"#42273a"); R(g,wx-1,wy+wh+1,ww+2,1,"#91617c");
  // Paneled wooden shop door + glass transom + brass doorknob + warm side sconce
  const dw=14, dx=x+Math.floor((w-dw)/2), dy=y+h-32;
  if(dy > wy+wh+4){
    R(g,dx-1,dy-1,dw+2,33,"#2b1626");
    R(g,dx,dy,dw,32,"#4a283e"); R(g,dx+2,dy+2,dw-4,9,"#ffdf8a"); R(g,dx+3,dy+3,dw-6,7,"#fff4c2");
    R(g,dx+2,dy+14,dw-4,7,"#381d30"); R(g,dx+2,dy+23,dw-4,7,"#381d30");
    R(g,dx+dw-3,dy+17,2,2,"#ffd36b");
    // Tiny glowing wall sconce beside door
    if(dx-x>=6){
      g.globalAlpha=0.22; circ(g,dx-4,dy+7,5,"#ffd97a"); g.globalAlpha=1;
      R(g,dx-5,dy+6,2,3,"#fff4c2");
    }
  }
}
function aptBld(g, x, y, w, h, wall, dark){
  // Roof parapet cornice + subtle masonry courses
  R(g,x,y,w,h,wall);
  R(g,x,y,w,3,dark); R(g,x,y+3,w,1,"rgba(255,255,255,0.14)");
  R(g,x,y,2,h,"rgba(255,255,255,0.08)"); R(g,x+w-2,y,2,h,"rgba(0,0,0,0.16)");
  g.globalAlpha=0.10; for(let by=y+8;by<y+h;by+=7) R(g,x+2,by,w-4,1,dark); g.globalAlpha=1;
  // Detailed paned windows with mullions, curtains & wrought-iron Juliet balconies
  const cols = w >= 36 ? [x+5, x+w-16] : [x+Math.floor((w-11)/2)];
  for(let wy=y+11, row=0; wy<y+h-8; wy+=16, row++){
    cols.forEach((wx, ci)=>{
      const lit = (ci===0) ? (row%3!==2 ? "#8fd9ff" : "#ffd678") : (row%2===1 ? "#ffd678" : "#221d40");
      R(g,wx-1,wy-1,13,11,"rgba(14,10,28,0.45)");
      R(g,wx,wy,11,9,lit);
      if(lit!=="#221d40"){
        R(g,wx,wy,11,2,"rgba(255,255,255,0.32)");
        R(g,wx,wy+6,11,3,"rgba(0,0,0,0.14)");
        R(g,wx+5,wy,1,9,"rgba(36,28,58,0.38)"); R(g,wx,wy+4,11,1,"rgba(36,28,58,0.32)");
      } else {
        R(g,wx+2,wy+1,3,2,"rgba(130,145,195,0.22)");
      }
      // Wrought-iron Juliet balcony rail + sill
      R(g,wx-1,wy+9,13,2,dark);
      R(g,wx-1,wy+7,13,1,"#241f3d");
      for(let rx=wx;rx<=wx+10;rx+=3) R(g,rx,wy+7,1,3,"#241f3d");
    });
  }
}
const BG = [
  g => { // city night
    pave(g, 0, 96, W, 52, "#383260", "#29244a", "#4a4378");
    pave(g, 0, 202, W, 118, "#383260", "#29244a", "#4a4378");
    R(g,0,150,W,50,"#221f3a");
    R(g,0,148,W,2,"#68609e"); R(g,0,150,W,1,"#847cb8"); R(g,0,151,W,2,"rgba(12,9,26,0.35)");
    R(g,0,200,W,2,"#68609e"); R(g,0,199,W,1,"#847cb8"); R(g,0,202,W,2,"rgba(12,9,26,0.32)");
    for(let x=0;x<W;x+=16) R(g,x+2,174,8,2,"#645e91");
    for(let x=70;x<110;x+=8) R(g,x,153,5,44,"#cbc5e8");
    // Alley opening with deep night sky & warm floor glow
    R(g,75,0,30,96,"#1b1736");
    R(g,75,0,3,96,"rgba(10,8,22,0.4)"); R(g,102,0,3,96,"rgba(10,8,22,0.4)");
    ell(g,90,72,8,3,"#2c2752");
    bld(g,0,0,75,96,"#443a73","#302854",7);
    bld(g,105,0,75,96,"#573b6b","#3e294f",11);
    // Detailed lower bakery shop & blue apartment
    shopBld(g,0,232,40,88,"#704462","#e86675","#fff0de");
    aptBld(g,140,244,40,76,"#38517d","#293c61");
    planterBox(g,118,208);
    bench(g,48,292,28);
    // Ornate vintage cast-iron streetlamps (dynamic halo drawn by animLayer(0) — no double circle!)
    streetLamp(g,62,100,false);
    streetLamp(g,152,206,false);
    bowl(g,104,312,false);
  },
  g => { // park
    grass(g,"#7ec86b","#69b358",3,0,W,H);
    // Pass 1: Draw ALL outer sand borders first so the T-junction merges seamlessly with zero internal seams!
    ell(g,96,151,21,17,"#d9c084");
    for(let y=0;y<H;y+=2){
      const cx = 91 + Math.round(Math.sin(y*0.025)*5);
      const pw = 24 + Math.round(Math.cos(y*0.03)*2);
      R(g, cx - pw/2 - 2, y, pw + 4, 2, "#d9c084");
    }
    for(let x=96;x<W;x+=2){
      const cy = 151 + Math.round(Math.sin(x*0.03)*3);
      R(g, x, cy-10, 2, 20, "#d9c084");
    }
    // Pass 2: Draw ALL inner warm sand fills on top -> clean seamless curved T-junction!
    ell(g,96,151,18,14,"#efdba6");
    for(let y=0;y<H;y+=2){
      const cx = 91 + Math.round(Math.sin(y*0.025)*5);
      const pw = 24 + Math.round(Math.cos(y*0.03)*2);
      R(g, cx - pw/2, y, pw, 2, "#efdba6");
      if((y*11&7)===0) R(g, cx - pw/2 + 3 + (y*7)%18, y, 2, 1, "#ccb072");
    }
    for(let x=96;x<W;x+=2){
      const cy = 151 + Math.round(Math.sin(x*0.03)*3);
      R(g, x, cy-8, 2, 16, "#efdba6");
      if((x*9&7)===0) R(g, x, cy-4+(x*5)%9, 2, 1, "#ccb072");
    }
    // Layered serene pond with stone/sand bank & lotuses
    ell(g,46,150,36,23,"#b8ad8c");
    ell(g,46,150,34,21,"#2a6e96");
    ell(g,46,150,30,18,"#3d95c4");
    ell(g,46,150,25,14,"#5ec0e4");
    ell(g,40,145,8,3,"#a8e8fa");
    circ(g,60,157,3,"#3b8a4b"); R(g,60,156,2,2,"#ff9fc0");
    circ(g,30,156,3,"#3b8a4b"); R(g,30,155,2,2,"#fff3a0");
    circ(g,48,142,2,"#3b8a4b");
    const f=rng(9);
    for(let i=0;i<36;i++){
      const x=f()*W, y=TOP+f()*(H-TOP);
      if(x>76&&x<106) continue;
      if(x>12&&x<82&&y>126&&y<174) continue;
      R(g,x,y,2,2,f()<.45?"#ff9fc0":f()<.8?"#fff3a0":"#ffffff");
    }
    [[150,80,0],[25,55,1],[160,205,2],[28,250,3],[125,30,1]].forEach(([x,y,v])=>tree(g,x,y,v));
    bench(g,118,262,26);
    bowl(g,30,296,false);
  },
  g => { // station dusk
    pave(g,0,0,128,H,"#d6c1aa","#baa188","#e6d3be");
    // Warm golden-hour diagonal sunset sheen across platform
    g.globalAlpha=0.10;
    for(let sy=20;sy<H;sy+=70) R(g,0,sy,118,24,"#ff9e5c");
    g.globalAlpha=1;
    // Painted platform boarding queue zones along the safety line
    [48, 148, 212].forEach(by=>{
      g.globalAlpha=0.35;
      R(g,100,by,15,2,"#2f5f9a"); R(g,100,by+18,15,2,"#2f5f9a");
      R(g,106,by+7,6,1,"#fff4dc"); R(g,108,by+5,4,5,"#fff4dc");
      g.globalAlpha=1;
    });
    // Yellow tactile safety strip & dark stone platform edge
    R(g,118,0,6,H,"#f2c94c");
    for(let y=1;y<H;y+=4) R(g,119,y,4,2,"#d6a329");
    R(g,124,0,4,H,"#857462"); R(g,127,0,1,H,"#5c4e40");
    // Track ballast, sleepers & sunlit steel rails
    R(g,128,0,52,H,"#52463d");
    const r=rng(33);
    for(let i=0;i<180;i++) R(g,129+Math.floor(r()*50),Math.floor(r()*H),2,1,r()<.5?"#695a4e":"#40362f");
    for(let y=0;y<H;y+=10){ R(g,130,y,48,4,"#38291e"); R(g,130,y,48,1,"#4d392b"); }
    R(g,138,0,2,H,"#b8b8c8"); R(g,139,0,1,H,"#ffd8a8");
    R(g,170,0,2,H,"#b8b8c8"); R(g,171,0,1,H,"#ffd8a8");
    // Detailed red freight/luggage car with 3D beveled roof, vent hatches & glowing open doorway
    R(g,129,8,3,114,"rgba(15,10,22,0.34)");
    R(g,132,6,46,116,"#963a30"); R(g,134,7,42,114,"#bf5547"); R(g,140,8,30,112,"#d46959"); R(g,148,8,14,112,"#e37c6b");
    for(let y=14;y<114;y+=8) R(g,134,y,42,1,"rgba(90,28,22,0.45)");
    [20, 92].forEach(hy=>{ R(g,142,hy,26,8,"#8a342a"); R(g,143,hy+1,24,6,"#a84336"); R(g,144,hy+2,22,1,"#d46959"); });
    // Warm open sliding cargo door spilling golden light onto platform
    g.globalAlpha=0.18; ell(g,122,59,12,18,"#ffcf78"); g.globalAlpha=1;
    R(g,128,42,10,34,"#241818"); R(g,130,45,7,28,"#ffb76b"); R(g,131,46,5,26,"#ffdf9e");
    R(g,131,61,5,7,"#b98a52"); R(g,131,61,5,1,"#e0b07a"); // stacked crate inside car
    // Detailed blue express passenger car (3D rounded roof, AC pods, pantograph, glowing windows & cab nose!)
    passengerCar(g, 132, 128, 46, 126, "#3c76bd", "#254c82", "#5590d6", "#ffd35c", true);
    // Station canopy pillars with long dusk cast shadows
    [[16,62],[16,172],[86,112]].forEach(([x,y])=>stationPillar(g,x,y));
    // Detailed wooden cargo crate with corner iron brackets
    stationCrate(g,34,226,26,18);
    benchV(g,56,34,28);
    // Vintage station signboard + classic round station clock
    R(g,7,7,46,16,"#1e3b63"); R(g,8,8,44,14,"#2f5f9a"); R(g,10,10,40,10,"#fff4dc");
    R(g,12,12,6,6,"#2f5f9a"); R(g,14,13,2,4,"#fff4dc");
    R(g,21,12,26,2,"#2f5f9a"); R(g,21,16,18,2,"#7a8ca8");
    // Round hanging station clock next to signboard
    circ(g,63,15,7,"#2a2438"); circ(g,63,15,5,"#fff8e8");
    R(g,63,11,1,4,"#2a2438"); R(g,63,15,3,1,"#e04848");
    bowl(g,96,300,false);
  },
  g => { // sunflower fields
    grass(g,"#99ce63","#81b84d",21,0,W,H);
    // Warm countryside dirt road with organic grass-to-dirt overhanging edges & wheel ruts
    for(let y=0;y<H;y+=2){
      const cx=95+Math.round(Math.sin(y*0.02)*4);
      R(g,cx-15,y,30,2,"#bfa065");
      R(g,cx-13,y,26,2,"#dab680");
      // Subtle cart wheel ruts
      R(g,cx-7,y,2,2,"#cca46c"); R(g,cx+5,y,2,2,"#cca46c");
      // Overhanging grass tufts breaking up the straight border
      if((y*7&7)===0) R(g,cx-15,y,2,2,"#81b84d");
      if((y*11&7)===0) R(g,cx+13,y,2,2,"#81b84d");
      if((y*9&15)===0) R(g,cx-10+(y*5)%20,y,2,1,"#b38b54");
    }
    // 3/4 Top-down creek with visible earthen north bank, deep-to-shallow water & reeds
    for(let x=0;x<W;x+=2){
      const cy=138+Math.round(Math.sin(x*0.035)*3);
      R(g,x,cy-12,2,2,"#68a33e");           // overhanging grass lip
      R(g,x,cy-10,2,3,"#8c6642");           // visible earthy vertical bank
      R(g,x,cy-7,2,2,"#3482b0");            // deep shaded water under north bank
      R(g,x,cy-5,2,11,"#5bbce6");           // sunlit clear creek water
      R(g,x,cy+6,2,3,"#4298c4");            // south edge water
      R(g,x,cy+9,2,2,"#7bb34b");            // south mossy bank
      if((x*5&7)===0) R(g,x,cy-1,3,1,"#b5ebfc");
    }
    // Riverbank stones & reeds
    [[14,126],[58,125],[124,126],[164,125],[28,151],[142,150]].forEach(([rx,ry],i)=>{
      R(g,rx,ry-5,1,6,"#3e7a34"); R(g,rx+2,ry-4,1,5,"#549644");
      if(i%2===0) R(g,rx,ry-6,2,2,"#784828");
    });
    // Detailed wooden footbridge with pilings, shadow on water, shaded planks & handrails
    g.globalAlpha=0.26; R(g,80,148,30,5,"#1a3f57"); g.globalAlpha=1;
    R(g,80,124,30,28,"#7a4d27");
    for(let bx=82;bx<108;bx+=5){ R(g,bx,126,4,24,"#ba8a52"); R(g,bx,126,4,1,"#deb076"); R(g,bx,148,4,2,"#8f6234"); }
    R(g,80,124,30,2,"#59381c"); R(g,80,150,30,2,"#59381c");
    R(g,80,123,3,4,"#472b14"); R(g,107,123,3,4,"#472b14"); R(g,80,149,3,4,"#472b14"); R(g,107,149,3,4,"#472b14");
    // Sunflower groves (feathered organic meadow beds)
    patch(g,0,176,56,52,1);
    patch(g,132,196,48,60,2);
    patch(g,0,30,50,60,3);
    patch(g,136,24,44,66,4);
    // Cozy bottom-left & bottom-right countryside details (eliminates bare corners, keeps item at 24,292 accessible!)
    bush(g,10,256,7); bush(g,60,270,6);
    flowerClump(g,44,252,71); flowerClump(g,54,304,72); flowerClump(g,18,274,73);
    rockCluster(g,66,242);
    stump(g,152,276); flowerClump(g,134,290,74); bush(g,170,284,6);
    // Wooden countryside signpost near bridge east
    R(g,116,154,2,10,"#6e4726"); R(g,112,152,11,5,"#c9965c"); R(g,113,153,9,1,"#7a4d27");
    // Connected 2-rail wooden fence along dirt road with soft ground shadow
    g.globalAlpha=0.18; R(g,113,162,3,156,"#2a3d1c"); g.globalAlpha=1;
    R(g,112,160,1,158,"#b8864f"); R(g,113,160,1,158,"#8c5e32");
    for(let y=160;y<320;y+=16){ R(g,111,y,3,6,"#80522a"); R(g,111,y,3,1,"#d4a26a"); }
    bowl(g,150,310,false);
  },
  g => { // seaside village
    grass(g,"#92cf7e","#7dbd6a",31,0,120,H);
    for(let y=0;y<H;y+=2){
      const bx=100+Math.round(Math.sin(y*0.03)*4);
      const sx=136+Math.round(Math.sin(y*0.03)*3);
      R(g,bx-2,y,3,2,"#dfd096");
      R(g,bx,y,sx-bx,2,"#f2dba3");
      R(g,sx-3,y,3,2,"#dec07e");
      R(g,sx,y,W-sx,2,"#42aad9");
      if(sx+22<W) R(g,sx+22,y,W-(sx+22),2,"#2d82bf");
      if((y*7&7)===0) R(g,sx,y,2,2,"#ffffff");
    }
    // Warm cobblestone village lane
    pave(g,38,60,20,260,"#e3dac7","#c4baa4","#efe7d6");
    R(g,37,60,1,260,"#b5ab94"); R(g,58,60,1,260,"#b5ab94");
    cottage(g,8,16,74,"#e36556","#bf4d43","#fff2d9");
    for(let x=8;x<82;x+=5){ if(x>34&&x<58) continue; R(g,x,58,2,5,"#fff8ec"); }
    R(g,8,59,26,1,"#fff8ec"); R(g,58,59,24,1,"#fff8ec");
    cottage(g,8,150,44,"#3d7fd6","#2c5fa6","#fff2d9");
    // Tapered 4-tone coastal lighthouse with stone plinth, gallery railing & Fresnel lantern
    ell(g,117,63,13,4,"rgba(30,25,20,0.24)");
    R(g,106,57,22,5,"#8c8a96"); R(g,106,57,22,1,"#b5b3bf"); R(g,122,57,6,5,"#6c6a78");
    R(g,108,20,18,38,"#f5f2eb"); R(g,108,20,4,38,"#ffffff"); R(g,122,20,4,38,"#d4cfc5");
    for(let i=0;i<3;i++){
      R(g,108,24+i*11,18,5,"#e04f4c");
      R(g,108,24+i*11,4,5,"#f5726e");
      R(g,122,24+i*11,4,5,"#b53634");
    }
    // Small arched lighthouse windows & doorway
    R(g,115,31,4,5,"#3b354a"); R(g,116,32,2,3,"#8fd3ff");
    R(g,114,50,6,8,"#593825"); R(g,115,51,4,7,"#7a4f36"); R(g,118,54,1,1,"#ffd35c");
    // Gallery deck & iron railing posts
    R(g,105,17,24,4,"#383140"); R(g,105,17,24,1,"#645c73");
    for(let rx=106;rx<=127;rx+=3) R(g,rx,15,1,2,"#4f475c");
    R(g,106,15,22,1,"#645c73");
    // Lantern glass room & domed copper roof with finial
    R(g,110,9,14,7,"#383140"); R(g,112,10,10,5,"#fff6a0"); R(g,115,10,4,5,"#ffffff");
    R(g,114,10,1,5,"#383140"); R(g,119,10,1,5,"#383140");
    R(g,111,7,12,2,"#bf4d43"); R(g,113,5,8,2,"#e36556"); R(g,116,2,2,3,"#ffd35c");
    // Cozy coastal beach & village details (pier, beach umbrella, seashells, bushes, flower clumps)
    // Wooden fishing pier jutting into the sea
    R(g,122,216,38,4,"rgba(16,44,70,0.28)");
    R(g,122,200,38,16,"#8c5e32");
    for(let px=124;px<158;px+=4){ R(g,px,201,3,14,"#ba8850"); R(g,px,201,3,1,"#dfa96e"); }
    R(g,122,200,38,2,"#6b4420"); R(g,122,214,38,2,"#6b4420");
    [[124,198],[140,198],[156,198],[124,213],[140,213],[156,213]].forEach(([mx,my])=>{ R(g,mx,my,3,5,"#59381a"); R(g,mx,my,3,1,"#8f6036"); });
    // Striped beach umbrella + towel on the warm sand
    R(g,107,122,12,18,"#7fd4e6"); R(g,108,123,10,16,"#fff6e3"); R(g,108,126,10,2,"#ff8a96"); R(g,108,134,10,2,"#ff8a96");
    ell(g,117,124,10,7,"rgba(40,30,18,0.18)");
    circ(g,116,120,9,"#e35d54"); circ(g,116,120,7,"#fff4dc"); circ(g,116,120,4,"#e35d54");
    R(g,115,112,2,16,"#e35d54"); R(g,108,119,16,2,"#e35d54"); R(g,115,119,2,2,"#ffd35c");
    // Scattered seashells & starfish on the sand
    [[112,86,"#ffafc6"],[124,158,"#fff4dc"],[114,244,"#ff8a70"],[122,282,"#ffafc6"],[108,176,"#fff4dc"]].forEach(([sx,sy,sc])=>{
      R(g,sx,sy,3,2,sc); R(g,sx+1,sy-1,1,1,"#ffffff");
    });
    // Lush seaside bushes, flower clumps & bench on the village lawn
    bush(g,14,116,7); bush(g,78,108,6); bush(g,18,226,7);
    flowerClump(g,76,158,51); flowerClump(g,20,270,52); flowerClump(g,78,242,53);
    bench(g,66,278,24);
    const f=rng(13);
    for(let i=0;i<34;i++){
      const x=f()*94, y=70+f()*240;
      if(x>34&&x<62) continue;
      R(g,x,y,2,2,f()<.4?"#ff9fc0":f()<.75?"#8fd3ff":"#ffffff");
    }
  },
];
const bgCache = [];
function bgFor(i){ if(!bgCache[i]){const c=document.createElement("canvas");c.width=W;c.height=H;const g=c.getContext("2d");BG[i](g);bgCache[i]=c;} return bgCache[i]; }

/* ---------- V7 wide world: extension art ----------
   Each area continues past both edges of its authored 180px world. The functions draw in the same coordinates as BG[i]
   (core = [0,W)), cover [-OX, W+OX), and push a collision box for anything solid into `obs` (same [x,y,w,h] form as AREAS[i].obs).
   Everything is generated outward from the core edges with seeded randomness, so any canvas width up to WIDE_MAX gives a consistent world. */
const extCache = {};
function extFor(i){
  const key = i+":"+VW;
  if(!extCache[key]){
    const c = document.createElement("canvas"); c.width = VW; c.height = H;
    const g = c.getContext("2d"); g.imageSmoothingEnabled = false;
    const obs = [];
    g.translate(OX, 0);
    EXT[i](g, obs);
    g.drawImage(bgFor(i), 0, 0);                 // the authored world goes on top, untouched
    extCache[key] = {canvas:c, obs, secrets:placeSecrets(i, obs)};
  }
  return extCache[key];
}
// Walk outward from a core edge (side -1 = left, +1 = right). cb(x, side, index) gets the current edge x and returns how far to advance.
function outward(side, cb){
  let x = side<0 ? 0 : W, i = 0;
  const limit = side<0 ? -OX : W+OX;
  while((side<0 ? x>limit : x<limit) && i<80) x += side*cb(x, side, i++);
}
function extSpeck(g,c,seed,dens){ const r=rng(seed); for(let i=0;i<VW*H*dens/100;i++) R(g,-OX+Math.floor(r()*VW),Math.floor(r()*H),2,1,c); }
function extLamp(g,x,y){
  streetLamp(g,x,y,true);
}
const CITY_BODY = [["#443a73","#302854"],["#573b6b","#3e294f"],["#38517d","#293c61"],["#633b56","#482a40"]];

function extCity(g, obs){
  const x0=-OX, wT=VW, r=rng(101);
  pave(g, x0, 96, wT, 52, "#383260", "#29244a", "#4a4378");
  pave(g, x0, 202, wT, 118, "#383260", "#29244a", "#4a4378");
  R(g,x0,150,wT,50,"#221f3a");
  R(g,x0,148,wT,2,"#68609e"); R(g,x0,150,wT,1,"#847cb8"); R(g,x0,151,wT,2,"rgba(12,9,26,0.35)");
  R(g,x0,200,wT,2,"#68609e"); R(g,x0,199,wT,1,"#847cb8"); R(g,x0,202,wT,2,"rgba(12,9,26,0.32)");
  for(let x=-16*Math.ceil(OX/16); x<W+OX; x+=16) R(g,x+2,174,8,2,"#645e91");
  R(g,x0,0,wT,96,"#1b1736");
  for(const side of [-1,1]){
    let k=0;
    outward(side,(x)=>{
      const al=14+Math.floor(r()*10), bw=52+Math.floor(r()*26), pal=CITY_BODY[(k++)%CITY_BODY.length];
      const ax = side<0 ? x-al : x;
      R(g,ax,0,al,96,"#1b1736"); if(al>=16) ell(g,ax+al/2,70,Math.min(7,al/2-2),3,"#2c2752");
      bld(g,side<0 ? x-al-bw : x+al,0,bw,96,pal[0],pal[1],Math.floor(r()*1e6));
      return al+bw;
    });
  }
  obs.push([x0,0,OX,96],[W,0,OX,96]);
  for(const side of [-1,1]) outward(side,(x,s,i)=>{ extLamp(g,x+s*(34+(i%2)*6),100); return 56+Math.floor(r()*20); });
  for(const side of [-1,1]){
    let n=0;
    outward(side,(x)=>{
      const gap=16+Math.floor(r()*14), bw=38+Math.floor(r()*16), top=232+Math.floor(r()*28), bx = side<0 ? x-gap-bw : x+gap;
      if(n%2===0){
        const wall=["#704462","#614473","#7d5244"][n%3];
        const aws=[["#e86675","#fff0de"],["#38998f","#fff0de"],["#d99a3b","#fff0de"]][n%3];
        shopBld(g,bx,top,bw,H-top,wall,aws[0],aws[1]);
      } else {
        const pals=[["#38517d","#293c61"],["#443a73","#302854"],["#365e61","#244245"]][n%3];
        aptBld(g,bx,top,bw,H-top,pals[0],pals[1]);
      }
      obs.push([bx,top,bw,H-top]);
      const px = side<0 ? bx-30 : bx+bw+10;
      if(n%3===0){ bench(g,px,H-28,22); obs.push([px,H-30,22,8]); }
      else if(n%3===1){ planterBox(g,px,214); obs.push([px,214,20,13]); }
      else extLamp(g,px+6,208);
      n++;
      return gap+bw+34;
    });
  }
}

function extPark(g, obs){
  const x0=-OX, wT=VW, r=rng(202);
  grass(g,"#7ec86b","#69b358",11,x0,wT,H);
  for(let x=W;x<W+OX;x+=2){
    const cy = 151 + Math.round(Math.sin(x*0.03)*3);
    R(g, x, cy-10, 2, 20, "#d9c084");
    R(g, x, cy-8, 2, 16, "#efdba6");
    if((x*9&7)===0) R(g, x, cy-4+(x*5)%9, 2, 1, "#ccb072");
  }
  for(let i=0;i<VW*.42;i++){ const x=x0+r()*wT, y=TOP+r()*(H-TOP); if(x>=76&&x<=106) continue; if(x>=W&&y>134&&y<168) continue; R(g,x,y,2,2,r()<.45?"#ff9fc0":r()<.8?"#fff3a0":"#ffffff"); }
  for(const side of [-1,1]) outward(side,(x,s,i)=>{
    const tx=Math.round(x+s*(18+r()*14));
    [[58,72],[202,228],[260,285]].forEach(([a,b],k)=>{
      if((i+k)%2===0 || k===1){ const ty=a+Math.floor(r()*(b-a)); if(!(s>0&&ty>130&&ty<172)){ tree(g,tx,ty,i+k); obs.push([tx-4,ty-6,8,8]); } }
    });
    if(i%3===1){ const by=100+Math.floor(r()*30); bench(g,tx-12,by,26); obs.push([tx-12,by,26,8]); }
    return 40+Math.floor(r()*14);
  });
  if(OX>90){ const px=-70; ell(g,px,230,24,14,"#b8ad8c"); ell(g,px,230,22,12,"#2a6e96"); ell(g,px,230,19,10,"#3d95c4"); ell(g,px-4,227,5,2,"#a8e8fa"); obs.push([px-22,217,44,26]); }
}

function extStation(g, obs){
  const x0=-OX, r=rng(303);
  pave(g, x0, 0, OX, H, "#d6c1aa", "#baa188", "#e6d3be");
  g.globalAlpha=0.10;
  for(let sy=20;sy<H;sy+=70) R(g,x0,sy,OX,24,"#ff9e5c");
  g.globalAlpha=1;
  outward(-1,(x,s,i)=>{
    const px=x-40-Math.floor(r()*8), kind=i%4;
    if(kind===0){
      benchV(g,px+10,68,28); obs.push([px+9,68,12,28]);
      stationCrate(g,px+2,276,18,14); obs.push([px+2,276,18,14]);
    } else if(kind===1){
      // Cozy station ticket kiosk / waiting booth with striped awning & glowing service window
      R(g,px-2,230,30,4,"rgba(30,20,16,0.24)");
      R(g,px,190,26,40,"#2f5f9a"); R(g,px+1,191,24,38,"#3c76bd");
      for(let sx=0;sx<26;sx+=6){ R(g,px+sx,190,3,5,"#e35d54"); R(g,px+sx+3,190,Math.min(3,26-sx-3),5,"#fff4dc"); }
      R(g,px+3,199,20,13,"#231e38"); R(g,px+4,200,18,11,"#ffe4ad"); R(g,px+5,201,16,3,"#fff8db");
      R(g,px+12,200,1,11,"#231e38"); R(g,px+2,212,22,2,"#c9b8a3");
      R(g,px+5,217,16,9,"#234675"); R(g,px+7,219,12,2,"#fff4dc"); R(g,px+7,223,8,1,"#8fd3ff");
      obs.push([px,190,26,40]);
      stationPillar(g,px+4,62); obs.push([px+4,62,10,10]);
    } else if(kind===2){
      // Vintage station platform lamp + departure board
      streetLamp(g,px+8,144,true);
      R(g,px-2,132,22,9,"#1e3b63"); R(g,px-1,133,20,7,"#2f5f9a"); R(g,px+1,135,16,3,"#fff4dc");
      obs.push([px+6,164,6,6]);
      benchV(g,px+8,266,28); obs.push([px+7,266,12,28]);
    } else {
      benchV(g,px+10,236,28); obs.push([px+9,236,12,28]);
      planterBox(g,px+4,88);
    }
    return 48+Math.floor(r()*14);
  });
  // Ballast gravel bed + aligned parallel tracks (70px pitch, rails centered cleanly at tx+6 and tx+38 under each 46px train!)
  R(g,W,0,OX,H,"#52463d");
  outward(1,(x,s,i)=>{
    const tx=x+22;
    // Wooden crossties & twin steel rails centered directly beneath this track
    for(let y=0;y<H;y+=10) R(g,tx+1,y,44,4,"#38291e");
    R(g,tx+6,0,2,H,"#b8b8c8"); R(g,tx+7,0,1,H,"#ffd8a8");
    R(g,tx+38,0,2,H,"#b8b8c8"); R(g,tx+39,0,1,H,"#ffd8a8");
    if(i%2===0){
      // Detailed golden-amber express passenger train centered cleanly on its rails!
      passengerCar(g, tx, 20, 46, 118, "#c79438", "#8f651d", "#dea94b", "#fff4dc", false);
      passengerCar(g, tx, 144, 46, 118, "#c79438", "#8f651d", "#dea94b", "#fff4dc", true);
    }
    return 70;
  });
  R(g,W+OX-6,0,6,H,"#383140"); for(let y=0;y<H;y+=10) R(g,W+OX-8,y,2,6,"#58526e");
  obs.push([W,0,OX,H]);
}

function extField(g, obs){
  const x0=-OX, wT=VW, r=rng(404);
  grass(g,"#99ce63","#81b84d",21,x0,wT,H);
  for(let x=x0;x<x0+wT;x+=2){
    const cy=138+Math.round(Math.sin(x*0.035)*3);
    R(g,x,cy-12,2,2,"#68a33e");
    R(g,x,cy-10,2,3,"#8c6642");
    R(g,x,cy-7,2,2,"#3482b0");
    R(g,x,cy-5,2,11,"#5bbce6");
    R(g,x,cy+6,2,3,"#4298c4");
    R(g,x,cy+9,2,2,"#7bb34b");
    if((x*5&7)===0) R(g,x,cy-1,3,1,"#b5ebfc");
  }
  obs.push([x0,128,OX,20],[W,128,OX,20]);
  for(const side of [-1,1]) outward(side,(x,s,i)=>{
    const w=44+Math.floor(r()*18), h=46+Math.floor(r()*20), px = s<0 ? x-w-6 : x+6;
    const isTop = (i%2===0);
    const top = isTop ? 26+Math.floor(r()*10) : 176+Math.floor(r()*26);
    patch(g,px,top,w,h,Math.floor(r()*99999)); obs.push([px,top,w,h]);
    const midX = Math.round(px + w/2);
    if(isTop){
      if(i%4===0){
        hayBale(g, px+6, 232); hayBale(g, px+24, 238);
        obs.push([px+6,232,34,16]);
        flowerClump(g, midX, 276, 800+i);
        bush(g, px+8, 294, 7);
      } else {
        tree(g, midX, 246, i); obs.push([midX-4,240,8,8]);
        bench(g, midX-12, 268, 24);
        flowerClump(g, px+10, 290, 900+i);
        rockCluster(g, px+w-10, 220);
      }
      R(g, midX-8, 146, 1, 6, "#3e7a34"); R(g, midX-6, 147, 1, 5, "#549644"); R(g, midX-8, 145, 2, 2, "#784828");
    } else {
      tree(g, midX, 66, i+1); obs.push([midX-4,60,8,8]);
      stump(g, px+10, 96);
      flowerClump(g, px+w-12, 92, 700+i);
      bush(g, midX+12, 110, 6);
      flowerClump(g, midX, 276, 600+i);
      rockCluster(g, px+10, 294);
    }
    const fx = s<0 ? px-14 : px+w+10;
    if(i%3===1){
      ell(g,fx+1,190,6,2,"rgba(20,30,15,0.22)");
      R(g,fx,168,2,22,"#7d5029"); R(g,fx-7,172,16,2,"#7d5029");
      R(g,fx-3,170,8,7,"#4a7ec4"); R(g,fx-2,162,6,6,"#f2d28b");
      R(g,fx-4,160,10,2,"#c9963a"); R(g,fx-2,158,6,2,"#d9aa4e");
      obs.push([fx-3,184,8,6]);
    }
    return w+24+Math.floor(r()*10);
  });
}

function cottage(g,x,y,w,roof,roofDark,wall){
  const rh = w < 54 ? 16 : 20, wh = w < 54 ? 20 : 24;
  // Soft ground shadow
  R(g,x+2,y+rh+wh,w-4,4,"rgba(20,25,20,0.24)");
  // Brick chimney with mortar cap
  R(g,x+w-15,y-5,7,9,"#8f7768"); R(g,x+w-15,y-5,2,9,"#ab9180"); R(g,x+w-16,y-6,9,2,"#66544a");
  // Shingled pitched roof with eaves highlight & cast shadow onto wall
  R(g,x,y,w,rh,roof);
  R(g,x,y,w,2,roofDark); R(g,x+1,y+2,w-2,1,"rgba(255,255,255,0.22)");
  for(let k=y+4;k<y+rh-1;k+=4){
    R(g,x,k,w,1,roofDark);
    for(let sx=x+((k&4)?2:5);sx<x+w-2;sx+=6) R(g,sx,k-2,1,2,roofDark);
  }
  R(g,x,y+rh-1,w,2,roofDark);
  // Cream stucco wall with timber corner posts & stone plinth
  R(g,x+4,y+rh,w-8,wh,wall);
  R(g,x+4,y+rh,w-8,3,"rgba(0,0,0,0.15)");
  R(g,x+4,y+rh,2,wh,"#d9ccb4"); R(g,x+w-6,y+rh,2,wh,"#cfc0a5");
  R(g,x+4,y+rh+wh-3,w-8,3,"#cfc5b0");
  if(w < 54){
    // Paned windows with wooden sills & tiny flower boxes
    [x+7, x+w-14].forEach(wx=>{
      R(g,wx,y+rh+5,7,7,"#594857"); R(g,wx+1,y+rh+6,5,5,"#8fd3ff");
      R(g,wx+1,y+rh+6,5,1,"#c7eeff"); R(g,wx+3,y+rh+6,1,5,"#594857");
      R(g,wx-1,y+rh+12,9,2,"#8a5a30"); R(g,wx+1,y+rh+11,2,1,"#4f9648"); R(g,wx+4,y+rh+11,2,1,"#ff9fc0");
    });
    const dx=x+Math.floor(w/2)-5;
    R(g,dx,y+rh+6,10,wh-6,"#9e6b3b"); R(g,dx,y+rh+6,10,2,"#754c24"); R(g,dx+2,y+rh+9,6,4,"#b8814d");
    R(g,dx+7,y+rh+13,1,2,"#ffd36b"); R(g,dx-1,y+rh+wh-1,12,2,"#cfc5b0");
  } else {
    // Wide seaside home: paned windows with shutters & flower boxes + paneled blue door
    [x+9, x+w-23].forEach(wx=>{
      R(g,wx-2,y+rh+4,2,10,roofDark); R(g,wx+14,y+rh+4,2,10,roofDark);
      R(g,wx,y+rh+4,14,10,"#594857"); R(g,wx+1,y+rh+5,12,8,"#8fd3ff");
      R(g,wx+1,y+rh+5,12,2,"#c7eeff");
      R(g,wx+1,y+rh+8,12,1,wall); R(g,wx+6,y+rh+5,2,8,wall);
      R(g,wx,y+rh+14,14,2,"#8a5a30"); R(g,wx+2,y+rh+13,3,1,"#4f9648"); R(g,wx+6,y+rh+13,2,1,"#ff9fc0"); R(g,wx+9,y+rh+13,3,1,"#4f9648");
    });
    const dx=x+Math.floor(w/2)-9;
    R(g,dx,y+rh+8,18,wh-8,"#3d7fd6"); R(g,dx,y+rh+8,18,2,"#254f8c");
    for(let k=dx+3;k<dx+17;k+=4) R(g,k,y+rh+10,2,wh-10,"#2c5fa6");
    R(g,dx+14,y+rh+16,2,2,"#ffd36b");
    R(g,dx-2,y+rh+wh-1,22,2,"#cfc5b0"); R(g,dx-2,y+rh+wh-1,22,1,"#ebe2ce");
  }
}
function extSea(g, obs){
  const x0=-OX, r=rng(505);
  grass(g,"#92cf7e","#7dbd6a",31,x0,OX,H);
  const roofs=[["#e36556","#bf4d43"],["#3d7fd6","#2c5fa6"],["#e3a252","#bf8236"],["#8464cf","#6546ad"]];
  outward(-1,(x,s,i)=>{
    const w=60+Math.floor(r()*18), px=x-w-14, ro=roofs[i%roofs.length], top=(i%2===0)?16+Math.floor(r()*10):156+Math.floor(r()*16);
    cottage(g,px,top,w,ro[0],ro[1],"#fff2d9"); obs.push([px,top,w,44]);
    for(let k=px;k<px+w;k+=5) R(g,k,top+46,2,5,"#fff8ec"); R(g,px,top+47,w,1,"#fff8ec");
    const fy=(i%2===0)?100:218; for(let k=0;k<8;k++) R(g,px-10+Math.floor(r()*(w+20)),fy+Math.floor(r()*24),2,2,r()<.4?"#ff9fc0":r()<.75?"#8fd3ff":"#ffffff");
    if(i%2===1){ const ty=250+Math.floor(r()*30); tree(g,px-14,ty,i); obs.push([px-18,ty-6,8,8]); }
    return w+34;
  });
  R(g,W,0,OX,H,"#2d82bf");
  for(let y=0;y<H;y+=2){
    const sx=W;
    R(g,sx,y,OX,2,"#2d82bf");
    if(OX>40) R(g,sx+40,y,OX-40,2,"#2368a3");
    if((y*11&7)===0) R(g,sx+Math.floor(rng(y)()*OX),y,6,1,"#7cc8ea");
  }
  obs.push([W,0,OX,H]);
}
const EXT = [extCity, extPark, extStation, extField, extSea];

/* ---------- V7 hidden stories: two small stories per area lie out in the wide part of the world ----------
   side/d/y = where on the extension to look (side -1 left, +1 right; d px beyond the authored edge); the spot is snapped to the nearest
   place the cat can actually walk to. Found stories are saved in S.found and go into the notebook and the final list of memories. */
const SECRETS = [
  [ {side:-1,d:60,y:262,k:"flyer",tone:"kind",title:"찢어진 전단지",text:"‘고양이를 찾습니다 — 빨간 스카프, 겁이 많지만 다정해요.’\n전단지 끝에 작은 글씨가 있다.\n‘매일 밤 이 골목에서 기다릴게.’",mem:"골목 끝에서 수아가 붙인 전단지를 발견했다"},
    {side:1,d:90,y:125,k:"bell",tone:"curious",title:"구구의 보물 상자",text:"깨진 유리조각, 병뚜껑, 반짝이는 포장지…\n구구가 모은 보물 사이에 작은 방울이 하나 있다.\n이사하던 날 내 목에서 빠졌던 바로 그 방울이다!",mem:"구구의 보물 상자에서 잃어버린 방울을 찾았다"} ],
  [ {side:-1,d:70,y:232,k:"ball",tone:"playful",title:"벤치 밑 낡은 공",text:"몽실 할아버지가 아끼던 낡은 공이다.\n‘젊을 땐 이걸 물고 공원 끝까지 달렸지, 허허.’\n공 위에 작은 발자국이 찍혀 있다.",mem:"몽실 할아버지의 낡은 공을 발견했다"},
    {side:1,d:60,y:110,k:"paw",tone:"curious",title:"연못가 발자국",text:"젖은 흙 위에 작은 고양이 발자국이 줄지어 있다.\n발자국은 기차역 쪽으로 이어졌다.\n누군가 이 길을 먼저 지나간 것 같다.",mem:"연못가에서 누군가 먼저 지나간 발자국을 보았다"} ],
  [ {side:-1,d:80,y:120,k:"ticket",tone:"kind",title:"잃어버린 승차권",text:"‘해솔행 · 어른 1 · 고양이 1’\n승차권 뒷면에 아이 글씨로 적혀 있다.\n‘우리 고양이랑 같이 갈 거야.’",mem:"역 바닥에서 수아의 승차권을 주웠다"},
    {side:-1,d:140,y:270,k:"cheese",tone:"playful",title:"치즈의 비밀 창고",text:"치즈가 몰래 모아 둔 치즈 조각이 상자 뒤에 숨겨져 있다.\n쪽지가 붙어 있다.\n‘손님이 오시면 나눠 드릴 것! — 치즈’",mem:"치즈의 비밀 창고를 구경했다"} ],
  [ {side:-1,d:80,y:105,k:"pouch",tone:"kind",title:"허수아비의 주머니",text:"허수아비 주머니에 해바라기 씨앗이 가득하다.\n‘수아가 좋아하는 간식이에요. 만나면 전해 주세요.’\n라고 적힌 쪽지가 있다.",mem:"허수아비 주머니에서 해바라기 씨앗을 찾았다"},
    {side:1,d:90,y:255,k:"bottle",tone:"brave",title:"개울가의 병 편지",text:"물가에 병이 하나 걸려 있다. 안에는 접힌 쪽지.\n‘바다는 이 들길을 따라가면 나와요.\n— 지나가던 갈매기’",mem:"개울가에서 병 편지를 발견했다"} ],
  [ {side:-1,d:70,y:120,k:"sand",tone:"kind",title:"모래 위의 글씨",text:"풀밭에 큼직한 글씨가 쓰여 있다.\n‘어디 있니? 기다릴게.’\n파도가 지워도 매일 새로 쓴 흔적이 보인다.",mem:"해변에서 수아가 매일 쓴 글씨를 보았다"},
    {side:-1,d:150,y:290,k:"gift",tone:"brave",title:"등대지기의 선물",text:"작은 상자 안에 새 방울과 쪽지가 있다.\n‘언젠가 이 아이를 만나면 전해 주렴.\n수아가 맡기고 갔단다.’",mem:"등대 아래에서 수아가 맡긴 방울을 찾았다"} ],
];
function walkBlocked(i,x,y,xo){
  const b={x:x-5,y:y-4,w:10,h:5}, a=AREAS[i];
  if(b.x<-OX||b.x+b.w>W+OX||b.y<TOP-4||b.y+b.h>H) return true;
  for(const o of a.obs) if(hit(b,o)) return true;
  for(const o of xo) if(hit(b,o)) return true;
  return hit(b,[a.nx-6,a.ny-4,12,5]);
}
// Snap each story to the nearest spot in the extension that the cat can really walk to (flood fill from where the cat starts).
function placeSecrets(i,xo){
  const res=[]; if(OX<36) return res;
  const a=AREAS[i], st=4, cols=Math.ceil(VW/st)+1, rows=Math.ceil(H/st)+1, seen=new Uint8Array(cols*rows);
  const idx=(x,y)=>Math.floor(y/st)*cols+Math.floor((x+OX)/st);
  const q=[[a.start[0],a.start[1]]], reach=[]; seen[idx(q[0][0],q[0][1])]=1;
  while(q.length){
    const [x,y]=q.pop(); reach.push([x,y]);
    for(const [dx,dy] of [[st,0],[-st,0],[0,st],[0,-st]]){
      const nx=x+dx, ny=y+dy; if(nx<-OX||nx>=W+OX||ny<0||ny>=H) continue;
      const k=idx(nx,ny); if(seen[k]) continue; seen[k]=1;
      if(!walkBlocked(i,nx,ny,xo)) q.push([nx,ny]);
    }
  }
  SECRETS[i].forEach((sp,j)=>{
    const px = sp.side<0 ? -Math.min(sp.d,OX-14) : W+Math.min(sp.d,OX-14);
    let best=null, bd=1e9;
    for(const [x,y] of reach){ if(sp.side<0 ? x>-8 : x<W+8) continue; const d=Math.hypot(x-px,y-sp.y); if(d<bd){ bd=d; best=[x,y]; } }
    if(best) res.push({x:best[0],y:best[1],spec:sp,key:i+":"+j});
  });
  return res;
}
function drawSecret(sc){
  const g=ctx, x=Math.round(sc.x), bob=Math.round(Math.sin(t*3+sc.x*.3)), y=Math.round(sc.y)-6+bob, k=sc.spec.k;
  shadow(sc.x,sc.y,4);
  const cur=perkTier("curious");
  g.globalAlpha=(cur>=2?.44:cur===1?.34:.22)+.08*Math.sin(t*4+sc.y); circ(g,x,y,cur>=2?18:cur===1?13:9,"#fff6a0"); g.globalAlpha=1;
  if(k==="flyer"){ // 찢어진 전단지 (빨간 스카프 표시 + 테이프)
    R(g,x-4,y-5,9,11,"#2b2140"); R(g,x-3,y-4,7,9,"#fff4dc"); R(g,x-2,y-5,5,2,"#ffd35c");
    R(g,x-2,y-2,5,3,"#e8a56a"); R(g,x-2,y+1,5,1,"#e04848"); R(g,x-2,y+3,4,1,"#8c6b4a");
  } else if(k==="bell"){ // 작은 금색 방울 + 빨간 리본
    R(g,x-2,y-5,5,2,"#e04848"); circ(g,x,y,5,"#2b2140"); circ(g,x,y,4,"#ffcf3d");
    R(g,x-2,y-2,2,2,"#fff9cc"); R(g,x-3,y+1,7,1,"#b87c24"); R(g,x,y+1,1,2,"#2b2140");
  } else if(k==="ball"){ // 몽실 할아버지의 낡은 테니스공
    circ(g,x,y,5,"#2b2140"); circ(g,x,y,4,"#9be04a"); R(g,x-2,y-3,1,7,"#fff8dc"); R(g,x+2,y-3,1,7,"#fff8dc"); R(g,x-2,y-2,2,2,"#d4ff8f");
  } else if(k==="paw"){ // 연못가 고양이 발자국
    circ(g,x,y+1,4,"#594235"); circ(g,x,y+1,3,"#e898a8");
    R(g,x-4,y-3,2,2,"#e898a8"); R(g,x-1,y-4,2,2,"#e898a8"); R(g,x+2,y-3,2,2,"#e898a8");
  } else if(k==="ticket"){ // 해솔행 승차권
    R(g,x-6,y-3,13,7,"#2b2140"); R(g,x-5,y-2,11,5,"#fff4dc"); R(g,x-5,y-2,4,5,"#4a8fe6");
    R(g,x,y-1,4,1,"#2b2140"); R(g,x,y+1,3,1,"#8c6b4a");
  } else if(k==="cheese"){ // 치즈의 삼각 치즈 조각
    R(g,x-5,y-2,11,7,"#2b2140"); R(g,x-4,y-1,9,5,"#ffcf3d"); R(g,x-3,y-3,7,2,"#ffe680");
    R(g,x-2,y,2,2,"#d99520"); R(g,x+2,y+1,2,2,"#d99520");
  } else if(k==="pouch"){ // 허수아비의 해바라기 씨앗 주머니
    R(g,x-4,y-3,9,8,"#2b2140"); R(g,x-3,y-2,7,6,"#b8824d"); R(g,x-2,y-4,5,2,"#e04848");
    R(g,x-2,y-5,2,1,"#ffcf3d"); R(g,x+1,y-5,2,1,"#ffcf3d"); R(g,x-1,y,3,2,"#7a4a2a");
  } else if(k==="bottle"){ // 개울가의 병 편지
    R(g,x-3,y-2,7,9,"#2b2140"); R(g,x-2,y-1,5,7,"#8fd3ff"); R(g,x-1,y-5,3,4,"#2b2140");
    R(g,x,y-5,1,2,"#c4864b"); R(g,x-1,y+1,3,3,"#fff4dc");
  } else if(k==="sand"){ // 모래 위의 글씨 + 작은 하트
    ell(g,x,y+1,6,4,"#f2dfa8"); ell(g,x,y+1,5,3,"#fff0c7");
    R(g,x-3,y-1,2,1,"#e06c75"); R(g,x+1,y-1,2,1,"#e06c75"); R(g,x-2,y,5,1,"#e06c75"); R(g,x-1,y+1,3,1,"#e06c75"); R(g,x,y+2,1,1,"#e06c75");
  } else { // gift: 등대지기의 리본 선물 상자
    R(g,x-5,y-4,11,9,"#2b2140"); R(g,x-4,y-3,9,7,"#fff4dc");
    R(g,x-1,y-3,3,7,"#e04848"); R(g,x-4,y-1,9,2,"#e04848");
    R(g,x-3,y-5,3,2,"#ff7a8a"); R(g,x+1,y-5,3,2,"#ff7a8a");
  }
  if(Math.sin(t*5+sc.x)>.1) sparkle(x+7,y-7,1);
  if(Math.sin(t*4+sc.y)>.3) sparkle(x-7,y+4,1);
}
let secretBusy=false;
async function foundSecret(sc){
  secretBusy=true; target=null; pendingTalk=false; mode="cards";
  const sp=sc.spec;
  (S.found||(S.found={}))[sc.key]=1;
  const cnt=Object.keys(S.found).length;
  if(!S.memories.includes(sp.mem)) S.memories.push(sp.mem);
  if(sp.tone) addTrait(sp.tone, 1, false);
  save();
  if(cnt>=10) AudioEngine.sfx.fanfare(); else AudioEngine.sfx.chime();
  burst(sc.x,sc.y-6,"#ffcf3d",cnt>=10?26:18);
  Juice.spawnFloat(sc.x,sc.y-16,sp.tone?`숨은 이야기! ${TONES[sp.tone]} +1`:"숨은 이야기 발견!","#ffcf3d",1.2);
  const bonusLine=sp.tone?`\n\n✦ [${TONES[sp.tone]}] 마음이 조금 더 깊어졌다 (+1)`:"";
  await showCards([{title:`숨은 이야기 (${cnt}/10) · `+sp.title,text:sp.text+bonusLine}]);
  if(cnt===10) toast("★ 숨은 이야기 10개를 모두 찾았어요! 엔딩 일기장에 특별한 기억이 남아요");
  mode="explore"; secretBusy=false;
}

/* ---------- state ---------- */
const SAVE_KEY = "sea-scent-save-v3";
const fresh = name => ({cat:name||"보리",named:false,clear:{},top:0,area:0,quest:["new","new","new","new","new"],taken:[[],[],[],[],[]],memories:[],journal:[],
  traits:{kind:0,brave:0,playful:0,curious:0},instinct:{},routeDiff:{},inter:null,slideProg:null,riverProg:null,convo:{},px:null,py:null,hits:0,race:0,fish:[0,0],caught:0,wrong:0,slide:[0,0],river:[0,0],stars:0,found:{}});
let S = fresh("보리");
let mode = "title";
var tut = {step:-1,x0:0,y0:0,opened:false,timer:0,top:true};   // first-scene tutorial state (see startTutorial)
const P = {x:90,y:300,walk:0,moving:false,dir:1,facing:"down",vface:"down"};   // vface = last vertical facing (down=front, up=back)
let target=null, pendingTalk=false, stuck=0, trail=[], parts=[], t=0;
const keys = {};
let cars = [{x:-30,y:156,w:30,h:14,v:42,c:"#ff7a59"},{x:200,y:180,w:30,h:14,v:-58,c:"#4fc3f7"}];

function save(){ try{ S.px=P.x; S.py=P.y; localStorage.setItem(SAVE_KEY, JSON.stringify(S)); }catch(e){} }
function loadSave(){ try{ const s=JSON.parse(localStorage.getItem(SAVE_KEY)||"null"); if(s&&s.quest){ if(!s.found) s.found={}; if(!s.routeDiff) s.routeDiff={}; if(s.instinct===true) s.instinct={kind:true,brave:true,playful:true,curious:true}; else if(!s.instinct||typeof s.instinct!=="object") s.instinct={}; return s; } return null; }catch(e){ return null; } }
function clearSave(){ try{ localStorage.removeItem(SAVE_KEY); }catch(e){} }

/* ---------- scripted dialogue (hard-coded; no AI) ---------- */
// FB[npc][stage] = [lines, emotion, choices, memory]; choice = "tone:text|reaction" (the reaction opens the NPC's next reply, so every pick gets an answer)
const FB = {
 gugu:{
  greet:[["구구! 거기 꼬마 고양이, 처음 보는 얼굴이라구?","이 골목 소식은 이 구구가 다 안다구. 너, 뭘 찾는 눈치인데?"],"surprised",["kind:어딘가 돌아가야 하는데, 어디였는지 모르겠어|저런, 길을 잃었구나? 걱정 말라구.","curious:골목 소식을 다 안다고?|그럼! 누가 어디로 이사 갔는지까지 다 안다구.","playful:구구구! 나도 따라 해 볼래|푸하하, 제법인데? 마음에 든다구."]],
  react:[["그러고 보니 너한테서 소금 냄새가 난다구. 이삿짐 상자 냄새랑, 바다 냄새랑…","그 파란 이삿짐 트럭이 어디로 갔는지 나는 봤다구. 그런데 그 얘긴 저 큰길 건너편에서 해 줄 거라구."],"neutral",["brave:큰길쯤이야, 건널 수 있어!|오, 배짱 있는데? 그 기세라구!","curious:왜 꼭 길 건너편에서야?|거기가 내 비밀 아지트거든! 구구.","kind:위험하지 않을까?|맞아, 저 길은 차가 무서워서 아무나 못 건넌다구."]],
  ask:[["그러니까 시험이라구! 저 5차선 큰길을 건너 맞은편 인도까지 오라구.","무사히 오면 트럭 얘기, 내가 아는 건 다 알려 줄게."],"neutral",["brave:좋아, 금방 건너갈게|그 기세라구!","kind:구구도 위에서 봐 줘|당연하지, 하늘에서 지켜본다구.","playful:내가 더 빨리 도착할걸?|푸하하, 날개를 이길 순 없다구!"]],
  accept:[["차가 지나간 틈을 노려야 한다구.","가운데 안전지대에서 숨 고르는 것도 잊지 말고! 자, 출발이라구!"],"happy",[]],
  again:["어라, 아직 도전 중이었구나? 큰길은 서두르면 큰일 난다구.","준비됐으면 다시 시작해 보자구!"],
  thanks:[["우와, 진짜 건너왔구구! 심장이 콩닥콩닥했다구.","그런데 너, 발소리도 없이 건너더라구. 날쌔도 너무 날쌔다구!"],"happy",["kind:구구가 응원해 준 덕분이야|헤헤, 그 말 듣기 좋다구.","curious:이제 트럭 얘기 해 줄래?|물론이지, 약속은 약속!","playful:생각보다 쉬웠는데?|어휴, 큰소리는! 그래도 멋졌다구."]],
  clue:[["자, 잘 들으라구. 이삿날, 파란 트럭이 소금 냄새 나는 상자를 싣고 공원 쪽으로 갔다구.","공원 터줏대감 몽실 할아버지가 그 트럭을 봤을 거야.","공원까지 지름길은 하수구 터널이라구. 이 반짝이 병뚜껑을 철문 자물쇠에 끼우면 열릴 거야!"],"neutral",["kind:고마워, 구구. 잊지 않을게|나도 안 잊는다구!","brave:좋아, 공원으로 출발!|그 기세라구!","playful:다음엔 같이 놀자|약속이다구, 반짝이 친구!"]],
  bye:[["꼭 집에 가라구. 골목에서 응원할게!"],"happy",[],"구구의 시험을 통과해 큰길을 건너고 첫 단서를 얻었다"],
  after:["저 위쪽 골목 끝에 하수구 터널이 있다구.","철문 앞에서 병뚜껑 잊지 말라구!"]},
 mongsil:{
  greet:[["허허, 작은 손님이구먼. 비둘기 녀석이 보냈나?","이 늙은 개는 몽실이라네. 앉아서 숨 좀 돌리게나."],"happy",["kind:안녕하세요, 할아버지|허허, 예의 바른 고양이구먼.","curious:제가 올 줄 아셨어요?|비둘기 녀석 수다가 공원까지 들리더구먼, 허허.","playful:털이 진짜 폭신해 보여요|허허, 한번 기대 보게나. 늙어도 털은 자랑이라네."]],
  react:[["자네, 파란 이삿짐 트럭을 찾는다지? 그 트럭이라면 이 늙은 개가 똑똑히 봤다네.","허나 공짜로 알려 줄 수는 없지. 이 공원엔 골목대장 깜냥이라는 녀석이 있는데, 낯선 고양이만 보면 시합을 걸거든."],"neutral",["brave:시합이라면 자신 있어요!|허허, 패기가 좋구먼!","curious:깜냥은 어떤 고양이예요?|장난꾸러기지만 속은 착한 녀석이라네.","kind:싸우는 건 싫은데…|걱정 말게, 그냥 즐거운 달리기라네."]],
  ask:[["그 깜냥과 골목 달리기 시합을 해서 이겨 보게나.","이기면 파란 트럭 이야기를 해 주지."],"neutral",["brave:꼭 이기고 올게요|허허, 기대하겠네.","kind:할아버지가 응원해 주세요|암, 목청껏 응원하지.","playful:이기면 같이 놀아 줘요!|허허, 그거 약속이라네!"]],
  accept:[["허허, 저기 깜냥이 벌써 오는구먼.","상자는 뛰어넘고, 쓰레기통은 피해 가게나."],"happy",[]],
  again:["허허, 아직 시합 전이구먼? 깜냥은 골목 끝에서 기다리고 있다네.","준비되면 말하게나."],
  thanks:[["허허! 깜냥을 이기다니, 대단하구먼!","자네 덕분에 이 늙은 개도 신이 났다네."],"happy",["kind:할아버지가 응원해 준 덕분이에요|허허, 기특하기도 하지.","curious:트럭 이야기 해 주세요|그래, 약속을 지켜야지.","playful:다음엔 할아버지랑 달려요!|허허, 무릎이 허락하면 말일세."]],
  clue:[["그 파란 트럭 말일세. 짐을 기차역으로 옮기더구먼. 남쪽 바닷가 '해솔'로 가는 화물기차라네.","역에 사는 쥐 치즈가 기차 일이라면 훤하지. 공원 북쪽 길로 가면 기차역이 나온다네."],"neutral",["kind:고마워요, 건강하세요|허허, 자네도 몸조심하게.","brave:기차역으로 가 볼게요!|그래, 그 걸음이면 금방이라네.","curious:해솔은 어떤 곳이에요?|바람에서 소금 냄새가 나는 마을이라 들었네."]],
  bye:[["바다 냄새를 따라가게나. 자넨 분명 집에 닿을 걸세.","하고 싶은 말이 있거든, 닿기 전에 잘 챙겨 두게나. 허허."],"happy",[],"깜냥과의 달리기에서 이기고 해솔행 기차를 알았다"],
  after:["기차역은 공원 북쪽 길 너머라네, 허허.","자네는 참 가볍구먼. 바람이 지나가는 것 같다네."]},
 chizu:{
  greet:[["찍! 깜짝이야! 고, 고양이… 잡아먹으러 오신 건 아니죠?","저는 치즈. 이 역에서 장사하는 쥐랍니다."],"surprised",["kind:걱정 마, 친구 하러 왔어|치, 친구요? 고양이 친구는 처음이에요!","playful:음~ 맛있는 냄새가 나는데?|찍!! *꼬리를 감싼다* 노, 농담이시죠…?","curious:쥐가 무슨 장사를 해?|치즈 장사요! 승객들이 흘린 걸 모아서… 찍."]],
  react:[["그나저나 손님, 사실 지금 큰일이 났어요, 찍.","해솔행 화물칸에서 생선 상자가 와르르 쏟아졌거든요!"],"sad",["brave:내가 주워 줄게|정말요? 찍, 고마워요!","kind:많이 놀랐겠다|네… 심장이 아직도 콩닥거려요.","curious:생선이 얼마나 쏟아졌는데?|승강장이 온통 생선 바다예요!"]],
  ask:[["그런데 아까부터 회색 고양이 하나가 생선을 노리고 있어요…","그 고양이보다 많이 주워 주시면, 화물기차에 타는 비밀을 알려 드릴게요!"],"neutral",["brave:좋아, 내가 더 많이 주울게|찍! 든든한 손님이에요!","kind:거래 아니어도 도와줄게|그, 그래도 장사꾼은 꼭 갚아요!","playful:한 마리만 먹어도 돼?|찍! 시합 끝나면 생각해 볼게요!"]],
  accept:[["찍찍! 앗, 저기 그 회색 고양이가 와요!"],"surprised",[]],
  again:["찍! 아직 생선이 승강장에 남아 있어요.","준비되면 말씀하세요, 손님!"],
  thanks:[["찍! 승강장이 깨끗해졌어요!","그 회색 고양이가 생선을 맛있게 먹는 걸 가만히 지켜보시더라고요. 손님은 정말 다정한 분이에요."],"happy",["kind:깜냥이랑 친구가 됐어|찍! 멋진 일이에요!","curious:이제 기차 비밀 알려 줘|네, 거래는 거래니까요.","playful:생선 맛있더라|찍! 그 정도는 수고비예요."]],
  clue:[["해솔행 화물칸 문이 지금 열려 있어요. 바다 냄새가 날 때까지 타고 가세요.","해바라기 들판 간이역에서 내리면, 꽥순 아줌마가 길을 알 거예요."],"neutral",["kind:고마워, 치즈. 잘 지내|손님도요, 찍!","brave:좋아, 기차에 올라탈게!|문 닫히기 전에 어서요!","playful:다음엔 손님으로 올게|최고급 치즈 준비해 둘게요!"]],
  bye:[["좋은 여행 되세요, 단골 고양이님!"],"happy",[],"생선 시합에서 깜냥을 이기고 해솔행 화물칸에 올랐다"],
  after:["화물칸 문은 오른쪽이에요, 찍! 서두르세요!","손님은 발자국도 안 남기시네요. 참 가벼운 손님이에요, 찍."]},
 kkwak:{
  greet:[["꽥! 거기 고양이야, 잠깐 나 좀 도와줄 수 있니?","노란 솜뭉치 같은 우리 아가들 때문에 그래… 꽥."],"surprised",["kind:진정하세요, 제가 도울게요|꽥… 고마워, 조금 진정됐어.","curious:아가들한테 무슨 일 있어요?|*날개를 파닥이며* 꽥, 그게 말이야…","brave:무슨 일인지 말해 주세요|씩씩한 고양이구나! 잘 들어 봐."]],
  react:[["아가들이 들판 건너편 둥지에 있는데…","사나운 개 바둑이가 들판을 지키고 있어서 갈 수가 없어, 꽥."],"sad",["brave:내가 대신 다녀올게요|정말? 꽥, 고마워!","kind:아가들은 무사할 거예요|그렇게 말해 주니 힘이 나.","curious:바둑이는 어떤 개예요?|낯선 동물만 보면 쫓아오는 개야!"]],
  ask:[["바둑이를 피해 둥지까지 가서 아가들을 데려와 줄래?","데려오면 언덕 너머 마을 이야기를 해 줄게. 너, 바다 냄새를 따라왔지?"],"neutral",["brave:꼭 데려올게요|믿을게!","kind:아가들 놀라지 않게 할게요|어쩜 이렇게 다정하니.","playful:숨바꼭질이라면 자신 있어요!|꽥꽥! 그럼 딱이구나!"]],
  accept:[["볏짚 더미나 해바라기 덤불 뒤에 숨으면 바둑이가 못 찾을 거야.","조심해, 꽥!"],"happy",[]],
  again:["꽥! 아직 아가들을 못 데려왔구나.","바둑이는 볏짚이랑 덤불 근처가 약점이야. 준비되면 다시 가 보렴!"],
  thanks:[["꽥! 우리 아가들! 하나, 둘, 셋… 다 있어!","바둑이를 따돌리다니, 정말 용감하구나."],"happy",["kind:아가들이 엄마를 많이 찾았어요|꽥… 엄마도 얼마나 찾았는지 몰라.","curious:마을 이야기 해 주세요|그래, 약속했지.","playful:바둑이가 날 못 찾더라고요|꽥꽥! 정말 숨바꼭질 대장이네!"]],
  clue:[["언덕 너머 해솔마을에 새로 이사 온 소녀가 있어. 매일 저녁 바닷가를 돌며 누군가의 이름을 부른대.","바람이 그 이름을 여기까지 실어다 줬는데… 너도 어디선가 들어 본 이름 아니니?","마을 가는 길엔 큰 강이 있는데, 나루터 수달 물결이 뗏목으로 건너 줄 거야.","바닷가 갈매기 끼룩한테 물어보면 더 자세히 알 거야!"],"surprised",["kind:고마워요, 행복하세요|너도 꼭 행복해야 해!","brave:지금 바로 갈게요!|조심히 가, 꽥!","curious:그 소녀가 수아일까요?|그럴지도 몰라! 어서 가 보렴."]],
  bye:[["꽥꽥! 아가들아, 고양이 친구한테 인사해야지!"],"happy",[],"바둑이를 따돌리고 아기 오리 셋을 엄마 품에 데려왔다"],
  after:["북쪽 들길로 가면 나루터야. 수달 물결이 기다릴 거야!","이상하지? 아가들이 네 곁에선 유난히 얌전하더라. 고마웠어, 꽥."]},
 kkiruk:{
  greet:[["끼룩! 드디어 왔구나! 먼 길 오느라 고생했어.","이 바다는 내 구역이야. 난 끼룩, 바닷가 최고 비행사지. 하늘에서 네 걸음이 다 보였다고, 끼룩."],"happy",["kind:반가워, 끼룩!|나도 반갑다, 끼룩!","curious:혹시 고양이 찾는 소녀 봤어?|소녀? 음, 알 것 같기도 하고…","playful:나도 날 수 있다면 좋겠다|끼룩! 하늘은 내 몫이지, 하하."]],
  react:[["참, 꽥순한테 들었지? 매일 저녁 바닷가에서 누군가를 부르는 소녀 말이야.","그 아이 이름은 수아, 이 마을에 새로 이사 온 건 맞아. 그런데 이 동네 집들이 다 비슷비슷해서 나도 헷갈려, 끼룩."],"neutral",["brave:내가 직접 찾아볼게!|오, 의리 있는데!","curious:어떤 집들이 있는데?|빨간 지붕, 파란 지붕… 아주 가지각색이야!","kind:끼룩도 같이 찾아 줄래?|당연하지! 하늘에서 지켜볼게."]],
  ask:[["마을을 둘러보며 단서를 모아 봐. 네가 기억하는 집이랑 딱 맞는 집이 있을 거야.","찾으면 내가 하늘에서 축하 비행을 해 줄게, 끼룩!"],"neutral",["brave:꼭 찾아낼게!|그래, 그게 바닷가 의리지!","kind:수아 그림을 떠올려 볼게|좋은 생각이야, 끼룩.","playful:축하 비행 약속이다!|끼룩! 공중제비도 돌아 줄게!"]],
  accept:[["빨간 지붕 집이 한둘이 아니니까 꼼꼼히 봐야 해, 끼룩!"],"happy",[]],
  again:["끼룩! 아직 집을 못 찾았구나?","수아 그림 속 지붕, 현관문, 화분을 떠올려 봐!"],
  after:["빨간 지붕 집이 한둘이 아니야. 잘 찾아봐, 끼룩!"]},
 suah:{}
};
function ya(n){const c=n.charCodeAt(n.length-1);return n+(c>=0xAC00&&c<=0xD7A3&&(c-0xAC00)%28?"아":"야");}
const catName = () => S.named ? S.cat : "…";   // the cat has lost its name; it only comes back in Suah's yard
const bookTitle = () => S.named ? S.cat+"의 모험 수첩" : "이름 없는 고양이의 모험 수첩";
const fill = s => String(s).replaceAll("{catya}", ya(catName())).replaceAll("{cat}", catName());
function fallback(npcId, key){
  const f = FB[npcId][key];
  return {lines:f[0].map(fill), emotion:f[1], choices:f[2].map(s=>{const i=s.indexOf(":"), [tx,re]=s.slice(i+1).split("|");return{tone:s.slice(0,i),text:fill(tx),react:re?fill(re):null};}),
    memory:f[3]?fill(f[3]):null};
}

/* 깜냥's two scripted exchanges: spec opener -> your answer -> reaction -> lead into the match */
const CHATS = {
  race:{
    opener:["못 보던 얼굴인데? 나랑 달리기 시합 한 판 할래?","neutral"],
    choices:["brave:좋아, 한 판 붙자!|좋았어! 그 눈빛, 마음에 드는데?","playful:나 엄청 빠른데, 괜찮겠어?|하하! 큰소리는 결승선에서 쳐 보시지!","kind:집에 가는 길인데… 딱 한 판만!|그래, 딱 한 판! 끝나면 길도 알려 줄게."],
    lines:["골목 끝 결승선까지 먼저 가는 쪽이 이기는 거다냥!","상자랑 쓰레기통 조심하라고!"], emotion:"happy"},
  fish:{
    opener:["달리기는 제법 하는데? 이번엔 누가 생선을 더 많이 모으나 해보자!","surprised"],
    choices:["brave:좋아, 이번에도 내가 이길걸?|흥, 이번엔 안 봐준다냥!","curious:너 여기까지 따라왔어?|헤헤, 생선 냄새를 따라왔지! 저기 승강장에 잔뜩 쏟아졌다고.","kind:재밌겠다! 같이 하자|그치? 너 은근 나랑 잘 맞는다냥."],
    lines:["황금 생선은 10점짜리니까 꼭 노려 봐!","자, 시작한다냥!"], emotion:"happy"},
};
const parseChoice = s => { const i=s.indexOf(":"), [tx,re]=s.slice(i+1).split("|"); return {tone:s.slice(0,i), text:fill(tx), react:fill(re||"")}; };
async function chat(npcId, key){
  const ch=CHATS[key], name=NPCS[npcId].name;
  mode="dialogue"; openVN(npcId);
  setSpeaker("npc", name, ch.opener[1]); await typeLine(ch.opener[0]);
  const pick = await askChoice(ch.choices.map(parseChoice));
  S.journal.push({npc:name,text:pick.text,tone:pick.tone}); addTrait(pick.tone);
  setSpeaker("cat", catName(), ""); await typeLine(pick.text); await sleep(350);
  await speak(name, [pick.react, ...ch.lines], ch.emotion, false);
  closeVN();
}
// scripted scene: lines = [[who("cat"|"npc"), text, emotion]]
async function story(npcId, lines){
  mode="dialogue"; openVN(npcId);
  for(const [who,text,emo] of lines){
    setSpeaker(who, who==="cat"?catName():NPCS[npcId].name, emo||"");
    await typeLine(fill(text)); await waitTap();
  }
  closeVN();
}
// after Kkiruk's last stage: pays off the "celebration flight" promised in the ask
const KKIRUK_CLEAR=[
  ["npc","끼룩! 진짜로 찾아냈구나! 빨간 지붕, 파란 현관문, 해바라기 화분… 틀림없어!","surprised"],
  ["cat","야옹! (끼룩 덕분이야!)",""],
  ["npc","약속대로 축하 비행이다! 끼룩끼룩~! *하늘로 휘익 날아올라 공중제비를 돈다*","happy"],
  ["npc","수아는 지금 저 집 마당에 있을 거야. 어서 가 봐. 하고 싶은 말, 잊지 말고. 끼룩.","happy"],
];
const TRAIT_REQ1 = 3, TRAIT_REQ2 = 6, TRAIT_MAX = 8;
const TRAIT_PERKS = {
  kind: {
    t1: { name:"친구들의 응원", desc:"길 건너기 경직↓ · 깜냥 감속(-10%) · 은신 여유↑" },
    t2: { name:"마음의 공명",   desc:"경직 대폭↓ · 깜냥 감속(-20%) · 은신 여유↑↑ · 바둑이 시야↓" },
  },
  brave: {
    t1: { name:"씩씩한 발걸음",     desc:"길 건너기 목숨+1 · 달리기 충돌↓ · 숨참기+1.2초" },
    t2: { name:"두려움 없는 발걸음", desc:"길 건너기 목숨+2 · 달리기 속도+4·충돌↓↓ · 숨참기+2.4초" },
  },
  playful: {
    t1: { name:"날렵한 몸놀림",   desc:"달리기 속도+5 · 생선 이속+12 · 희귀 생선+1점" },
    t2: { name:"바람 같은 발놀림", desc:"달리기 속도+10·점프↑ · 생선 이속+22 · 희귀+2점·황금↑" },
  },
  curious: {
    t1: { name:"예리한 육감",   desc:"숨은 이야기 감지↑ · 자물쇠 60회 · 마을 이속↑" },
    t2: { name:"진실을 보는 눈", desc:"감지 대폭↑ · 자물쇠 35회 · 집 단서+1 & 오답 제외" },
  },
};
function hasInstinct(k){ return !!(S && S.instinct && (S.instinct === true || S.instinct[k])); }
function perkTier(k){
  if(!S || !S.traits || topTrait() !== k) return 0;
  const v = S.traits[k] || 0;
  if(hasInstinct(k) && v >= TRAIT_REQ2) return 2;
  if(v >= TRAIT_REQ1) return 1;
  return 0;
}
function hasPerk(k){ return perkTier(k) >= 1; }
function addTrait(tone, amt=1, decay=true){
  if(!tone || !S || !S.traits || S.traits[tone]==null) return;
  const prevKey = topTrait(), prevTier = prevKey ? perkTier(prevKey) : 0;
  S.traits[tone] = Math.min(TRAIT_MAX, (S.traits[tone]||0) + amt);
  if(decay){
    for(const k of Object.keys(TRAIT_PERKS)){
      if(k !== tone) S.traits[k] = Math.max(0, (S.traits[k]||0) - 1);
    }
  }
  const nextKey = topTrait(), nextTier = nextKey ? perkTier(nextKey) : 0;
  if(nextKey && nextTier > 0 && (nextKey !== prevKey || nextTier > prevTier) && TRAIT_PERKS[nextKey]){
    const pk = nextTier === 2 ? TRAIT_PERKS[nextKey].t2 : TRAIT_PERKS[nextKey].t1;
    const tag = nextTier === 2 ? "★★ 타고난 본능 발동!" : "★ 작은 습관 발동!";
    AudioEngine.sfx.chime();
    toast(`${tag} [${TONES[nextKey]}] ${pk.name} · ${pk.desc}`);
  }
}
function unlockInstinct(fallbackTone){
  if(!S) return;
  const k = topTrait() || fallbackTone;
  if(!k || !TRAIT_PERKS[k]) return;
  if(!S.instinct || typeof S.instinct !== "object") S.instinct = {};
  const was = !!S.instinct[k];
  S.instinct[k] = true;
  if(!was && perkTier(k) === 2){
    const pk = TRAIT_PERKS[k].t2;
    AudioEngine.sfx.fanfare();
    toast(`★★ 타고난 본능 발동! [${TONES[k]}] ${pk.name} · ${pk.desc}`);
  } else if(!was){
    AudioEngine.sfx.chime();
    toast(`★★ [${TONES[k]}] ‘타고난 본능’ 해금! ${TRAIT_REQ2}점 달성 시 발동`);
  }
}
const DIFF_LABEL = { easy:"쉬움", normal:"보통", hard:"어려움" };
function routeDiff(k){ return (S && S.routeDiff && S.routeDiff[k]) || "normal"; }
function recordHardWin(k, stageName){
  if(routeDiff(k) !== "hard") return;
  const mem = `★ [도전 완료] ${stageName} (어려움) 돌파!`;
  if(!S.memories.includes(mem)){ S.memories.push(mem); save(); }
}
const ROUTE_BUFFS = [
  // TRAVEL[0] (공원 가는 길) -> ST2 (STAGE 03 달리기 대결)
  [
    { name:"뒷골목 순발력", desc:"장애물 감속 시간 단축" },
    { name:"횡단보도 스퍼트", desc:"출발 직후 가속 부스트" },
    { name:"담장 위 점프력", desc:"점프 체공 시간 증가" },
  ],
  // TRAVEL[1] (기차역 가는 길) -> ST3 (STAGE 04 생선 모으기)
  [
    { name:"버스 지붕 속도감", desc:"고양이 이동 속도 +8" },
    { name:"지하도 집중력", desc:"생선 유지 시간 +1.2초" },
    { name:"강변 나비의 행운", desc:"도미·황금 생선 등장률↑" },
  ],
  // TRAVEL[2] (해솔행 열차) -> ST4 (STAGE 05 강아지 숨바꼭질)
  [
    { name:"창밖 지형 파악", desc:"바둑이 시야 거리 감소" },
    { name:"화물칸 꿀잠", desc:"숨 참기 시간 +1.5초" },
    { name:"기차 지붕 발놀림", desc:"고양이 이동 속도↑" },
  ],
  // TRAVEL[3] (해솔마을 언덕) -> ST5 (STAGE 07 진짜 우리 집은?)
  [
    { name:"언덕 위 시야", desc:"단서 1개 자동 발견!" },
    { name:"들꽃 후각 집중", desc:"마을 탐색 속도↑" },
    { name:"까마귀의 귀띔", desc:"오답 집 1곳 미리 제외!" },
  ],
];
function routeBuff(k){
  const idx = S && S.routes && S.routes[k];
  return (idx!=null && ROUTE_BUFFS[k] && ROUTE_BUFFS[k][idx]) ? { idx, ...ROUTE_BUFFS[k][idx] } : null;
}
/* ending text that reflects the way the player talked (traits) */
function topTrait(){ const e=Object.entries(S.traits).sort((a,b)=>b[1]-a[1]); return e[0][1]>0 && e[0][1]>e[1][1] ? e[0][0] : null; }
const TRAIT_TITLE={kind:"다정한 고양이의 귀갓길", brave:"용감한 고양이, 집에 가다", playful:"장난꾸러기의 바다 냄새", curious:"호기심 고양이의 큰 모험"};
function endingTitle(){ return TRAIT_TITLE[topTrait()] || "집으로 가는 길"; }
function endingText(){
  const c=S.cat, tp=jo(c,"은","는"), tr=topTrait();
  const mid={
    kind:`${tp} 어느 친구에게나 먼저 다정한 말을 건넸고, 그 마음 덕분에 친구들은 기꺼이 단서를 나누어 주었지요.`,
    brave:`${tp} 어떤 도전 앞에서도 먼저 앞으로 나섰고, 그 용기가 닫힌 길을 하나씩 열어 주었지요.`,
    playful:`${tp} 장난기 가득한 발걸음으로 걸었고, 그 웃음소리가 친구들의 마음을 활짝 열어 주었지요.`,
    curious:`${tp} 궁금한 것마다 코를 킁킁거렸고, 그 호기심이 숨어 있던 단서를 찾아냈지요.`,
  }[tr] || `${tp} 만나는 친구마다 서두르지 않고 귀를 기울였고, 그 덕분에 단서가 하나둘 모였지요.`;
  const foundCnt = Object.keys(S.found||{}).length;
  const post = foundCnt>=10
    ? `\n\n[숨은 기억 10/10] 골목 끝 전단지부터 등대 아래 선물까지, 길 위에 남아 있던 열 개의 작은 흔적을 모두 주워 담았기에 — 수아와 함께했던 모든 계절이 하나도 빠짐없이 다시 빛나기 시작했습니다.`
    : foundCnt>=5
    ? `\n\n[숨은 기억 ${foundCnt}/10] 길모퉁이마다 남겨진 작은 흔적들을 잊지 않고 주워 담은 덕분에, 돌아오는 길은 한결 따뜻하고 선명했습니다.`
    : foundCnt>=1
    ? `\n\n[숨은 기억 ${foundCnt}/10] 길 위에서 우연히 마주친 작은 흔적들도 소중한 기억으로 남았습니다.`
    : "";
  return `이삿날 밤, 트럭에서 떨어져 낯선 사거리에서 눈을 뜬 고양이 ${tp} 이름도 기억도 흐릿한 채로 바다 냄새를 따라 걸었습니다. 무서운 큰길을 건너고, 어두운 하수구 터널을 지나, 깜냥과 달리기와 생선 시합을 벌였지요. 바둑이를 따돌리고, 나루터에서 뗏목을 저어 강도 건넜습니다. ${mid} 마침내 닿은 빨간 지붕 집 마당에서, 수아는 ${c}의 이름을 수놓은 스카프를 안고 빈 밥그릇을 채워 주었습니다. ${tp} 사랑받았던 곳에 마지막 인사를 하고 왔어요.${post}`;
}

/* ---------- VN dialogue UI ---------- */
const vn=$("vn"), box=$("box"), lineEl=$("line"), plate=$("plate"), nextEl=$("next"), choicesEl=$("choices"), emoteEl=$("emote");
const chCat=$("chCat"), chNpc=$("chNpc");
let typing=null, waiter=null;
function paintPortrait(el, key){ const c=el.querySelector("canvas"), spr=SPR[key], g=c.getContext("2d"); if(spr){ c.width=spr.width; c.height=spr.height; } g.imageSmoothingEnabled=false; g.clearRect(0,0,c.width,c.height); if(spr) g.drawImage(spr,0,0); }
const EMOTE_SVG = {
  surprised: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#2b2140" d="M5 1h6v9H5zM5 11h6v4H5z"/><path fill="#ff6b52" d="M6 2h4v7H6zM6 12h4v2H6z"/><path fill="#ffcf3d" d="M6 2h3v5H6zM6 12h3v1H6z"/><path fill="#fff6c4" d="M6 2h1v3H6zM6 12h1v1H6z"/></svg>',
  happy: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#2b2140" d="M5 2h9v5h-1v6H8V9h2V7H7v7H2V9h3V2z"/><path fill="#f29b24" d="M6 3h7v3H7v7H3v-3h3V3zm5 3h1v6H9v-2h2V6z"/><path fill="#ffcf3d" d="M6 3h6v2H6zM3 10h3v2H3zM9 10h3v1H9z"/><path fill="#fff6c4" d="M6 3h2v1H6zM3 10h1v1H3z"/></svg>',
  shy: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#2b2140" d="M3 2h4v1h2V2h4v1h1v5h-1v1h-1v1h-1v1h-1v1H9v1H7v-1H6v-1H5v-1H4V9H3V8H2V3h1V2z"/><path fill="#ff5e8e" d="M3 3h4v1h2V3h4v5h-1v1h-1v1h-1v1H9v1H7v-1H6v-1H5V9H4V8H3V3z"/><path fill="#ff9cb8" d="M4 4h2v2H4zM10 4h2v1h-2z"/><path fill="#ffffff" d="M4 4h1v1H4z"/></svg>',
  sad: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#2b2140" d="M6 1h4v2h1v2h1v3h1v3h-1v2h-1v1H5v-1H4v-2H3V8h1V5h1V3h1V1z"/><path fill="#45a8f5" d="M7 2h2v2h1v2h1v2h1v3h-1v1h-1v1H6v-1H5v-1H4V8h1V6h1V4h1V2z"/><path fill="#8fd6ff" d="M6 7h2v4H6z"/><path fill="#ffffff" d="M6 7h1v2H6z"/></svg>',
  angry: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#2b2140" d="M2 2h4v2h1v3H4V6H2V2zm8 0h4v4h-2v1H9V4h1V2zM2 10h2V9h3v3H6v2H2v-4zm7-1h3v1h2v4h-4v-2H9V9z"/><path fill="#ff4d4d" d="M3 3h2v2h1v1H4V5H3V3zm8 0h2v2h-1v1h-2V5h1V3zM4 10h2v1H5v2H3v-2h1v-1zm6 0h2v1h1v2h-2v-2h-1v-1z"/><path fill="#ffa69e" d="M3 3h1v1H3zm9 0h1v1h-1z"/></svg>',
};
function openVN(npcId){
  if(npcId && S){ (S.convo||(S.convo={}))[npcId]=1; }
  paintPortrait(chCat,"cat"); paintPortrait(chNpc,npcId);
  vn.hidden=false; choicesEl.hidden=true; lineEl.textContent=""; emoteEl.innerHTML=""; emoteEl.className="emote";
  $("talkBtn").hidden=true;
  $("stage").classList.add("vn-open");
}
function closeVN(){
  vn.hidden=true; choicesEl.hidden=true; typing=null; waiter=null;
  $("stage").classList.remove("vn-open");
}
function setSpeaker(who, name, emotion){
  plate.textContent=name; plate.className = who==="cat" ? "cat" : "";
  if(who==="cat" && Math.random()<0.45) AudioEngine.sfx.meow(emotion==="happy");
  chCat.className = "ch" + (who==="cat" ? " talk" : " dim");
  chNpc.className = "ch" + (who==="npc" ? (emotion==="happy"||emotion==="surprised" ? " "+emotion : " talk") : " dim");
  const svg = (who==="npc" && EMOTE_SVG[emotion]) ? EMOTE_SVG[emotion] : "";
  emoteEl.innerHTML = svg;
  emoteEl.className = "emote" + (svg ? " show " + emotion : "");
}
const clean = s => s.replace(/\*([^*]+)\*/g,"($1)");
function typeLine(text){
  return new Promise(res=>{
    lineEl.classList.remove("thinking");
    const chars=[...clean(text)]; let i=0; lineEl.textContent=""; AudioEngine.sfx.click();
    const id=setInterval(()=>{ i++; lineEl.textContent=chars.slice(0,i).join(""); if(i%2===1) AudioEngine.sfx.talk(); if(i>=chars.length) done(); }, 28);
    function done(){ clearInterval(id); lineEl.textContent=chars.join(""); typing=null; res(); }
    typing={finish:done};
  });
}
function waitTap(){ return new Promise(res=>{ nextEl.hidden=false; waiter=()=>{ nextEl.hidden=true; waiter=null; res(); }; }); }
function advance(){ if(typing) typing.finish(); else if(waiter) waiter(); }
box.addEventListener("click", advance);
async function speak(name, lines, emotion, holdLast){
  for(let i=0;i<lines.length;i++){
    setSpeaker("npc", name, i===0?emotion:emotion);
    await typeLine(lines[i]);
    if(!(holdLast && i===lines.length-1)) await waitTap();
  }
}
function askChoice(choices){
  return new Promise(res=>{
    choicesEl.innerHTML="";
    const hint=document.createElement("div");
    hint.className="choice-hint";
    hint.innerHTML=inputMode==="keys" ? "말투 선택 · <kbd>↑</kbd><kbd>↓</kbd> 이동 · <kbd>Enter</kbd> 또는 <kbd>1</kbd>~<kbd>"+choices.length+"</kbd>" : "원하는 말투를 탭해 대답해 보세요";
    choicesEl.append(hint);
    choices.forEach((c,i)=>{
      const b=document.createElement("button"); b.type="button"; b.className="choice px"; b.id="choice"+i;
      if(c.tone && TONES[c.tone]){
        const tg=document.createElement("span"); tg.className="tone-tag tone-"+c.tone; tg.textContent=TONES[c.tone];
        b.append(tg);
      } else {
        const kb=document.createElement("kbd"); kb.className="num-key"; kb.textContent=String(i+1);
        b.append(kb);
      }
      const tx=document.createElement("span"); tx.className="choice-txt"; tx.textContent=c.text;
      b.append(tx);
      b.onclick=()=>{ AudioEngine.sfx.click(); finish(c); };
      choicesEl.append(b);
    });
    choicesEl.hidden=false;
    setTimeout(()=>{ const b=$("choice0"); if(b && matchMedia("(hover:hover)").matches) b.focus({preventScroll:true}); },30);
    function finish(c){ choicesEl.hidden=true; choicesEl.innerHTML=""; res(c); }
  });
}
async function converse(npcId, stages, opt){
  opt=opt||{}; mode="dialogue"; openVN(npcId);
  const name=NPCS[npcId].name, extras={}; let react=null;
  for(const [who,text,emo] of (opt.pre||[])){ setSpeaker(who, who==="cat"?catName():name, emo||""); await typeLine(fill(text)); await waitTap(); }
  for(let i=0;i<stages.length;i++){
    const res=fallback(npcId,stages[i]); if(res.memory) extras.memory=res.memory;
    const hasNext=i<stages.length-1;
    await speak(name, react?[react,...res.lines]:res.lines, res.emotion, hasNext);
    if(!hasNext) break;
    const pick=await askChoice(res.choices);
    S.journal.push({npc:name,text:pick.text,tone:pick.tone}); addTrait(pick.tone);
    react=pick.react||null;
    setSpeaker("cat",catName(),""); await typeLine(pick.text); await sleep(350);
  }
  if(opt.keep) return extras;   // stay in the same dialogue window (the next scene continues it)
  closeVN(); mode="explore"; save();
  return extras;
}
async function quickTalk(npcId, lines, emotion){
  mode="dialogue"; openVN(npcId);
  await speak(NPCS[npcId].name, lines, emotion||"neutral", false);
  closeVN(); mode="explore";
}

/* ---------- toast, cards, fade ---------- */
let toastTimer=null;
function clearToast(){ clearTimeout(toastTimer); $("toast").classList.remove("show"); }
/* the top menu grows and shrinks (minigame meters add rows): floating messages (toast, banner, tutorial) start below its bottom edge */
let hudBottomGameY=0;
function syncHudBottom(){
  const h=$("hud");
  if(!h || h.hidden || stage.classList.contains("panels") || typeof h.getBoundingClientRect!=="function"){ stage.style.setProperty("--hudb","0px"); hudBottomGameY=0; return; }
  const hb=h.getBoundingClientRect(), sb=stage.getBoundingClientRect(), cb=cv.getBoundingClientRect();
  stage.style.setProperty("--hudb", Math.max(0,hb.bottom-sb.top).toFixed(1)+"px");
  hudBottomGameY = cb.height>0 ? Math.max(0, Math.ceil((hb.bottom-cb.top)/cb.height*H)) : 0;
}
if(typeof ResizeObserver!=="undefined") new ResizeObserver(syncHudBottom).observe($("hud"));
function toast(msg){ syncHudBottom(); const el=$("toast"); el.textContent=msg; el.classList.add("show"); clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove("show"),2600); }
function showCards(list){
  return new Promise(res=>{
    const card=$("card"); let i=0; mode="cards";
    const paint=()=>{ $("cardTitle").textContent=list[i].title||""; $("cardTitle").hidden=!list[i].title; { const NL=String.fromCharCode(10); $("cardText").innerHTML=fill(list[i].text).split(NL).map(l=>l.trim()?'<span class="cl">'+esc(l)+'</span>':'<span class="cl gap"></span>').join(""); } };
    paint(); card.hidden=false;
    cardNext = ()=>{ i++; if(i<list.length) paint(); else { card.hidden=true; cardNext=null; res(); } };
  });
}
let cardNext=null;
$("card").addEventListener("click", ()=>cardNext&&cardNext());
const fadeEl=$("fade");
function fade(on){ return new Promise(r=>{ fadeEl.classList.toggle("on",on); setTimeout(r,470); }); }

// each stop on the way is its chapter's emblem (traffic light, tree, train, sunflower); only the last stop, home, is a house
const JP_ICONS=[
  '<svg viewBox="0 0 9 9" shape-rendering="crispEdges" aria-hidden="true"><path class="hs" d="M2 0h5v8H2zM4 8h1v1H4z"/><path class="hd" d="M4 1h1v1H4zM4 3h1v1H4zM4 5h1v1H4z"/></svg>',
  '<svg viewBox="0 0 9 9" shape-rendering="crispEdges" aria-hidden="true"><path class="hs" d="M3 0h3v1H3zM2 1h5v1H2zM1 2h7v3H1zM3 5h3v1H3zM4 5h1v4H4z"/></svg>',
  '<svg viewBox="0 0 9 9" shape-rendering="crispEdges" aria-hidden="true"><path class="hs" d="M3 0h3v1H3zM1 1h7v6H1zM1 7h2v2H1zM6 7h2v2H6z"/><path class="hd" d="M2 2h5v2H2zM2 5h1v1H2zM6 5h1v1H6z"/></svg>',
  '<svg viewBox="0 0 9 9" shape-rendering="crispEdges" aria-hidden="true"><path class="hs" d="M3 0h3v1H3zM1 1h7v1H1zM0 2h9v3H0zM1 5h7v1H1zM3 6h3v1H3zM4 7h1v2H4z"/><path class="hd" d="M3 2h3v3H3z"/></svg>',
];
const HOUSE_SVG='<svg viewBox="0 0 9 9" shape-rendering="crispEdges" aria-hidden="true"><path class="hs" d="M4 0h1v1H4zM3 1h3v1H3zM2 2h5v1H2zM1 3h7v1H1zM0 4h9v1H0zM1 5h7v4H1z"/><path class="hd" d="M4 6h2v3H4z"/></svg>';

/* ---------- HUD ---------- */
function paintHud(){
  const a=AREAS[S.area], n=NPCS[a.npc], q=S.quest[S.area], got=S.taken[S.area].length;
  setHTML("chapter",`<b>${a.ch}</b> · ${a.name}`);
  const paws=$("paws"); paws.innerHTML="";
  S.quest.forEach((s,k)=>{
    const p=document.createElement("span");
    const isHome=k===AREAS.length-1;
    p.className="paw"+(s==="done"?" on":"")+(isHome?" home":"")+(k===S.area?" cur":"");
    p.title=`${AREAS[k].ch} · ${AREAS[k].name}`;
    p.innerHTML=isHome?HOUSE_SVG:JP_ICONS[k];
    paws.append(p);
  });
  setHTML("quest", esc(q==="new" ? `${n.name}에게 말을 걸어 보자` : q==="active" ? `${n.name}의 도전 중!` : `길이 열렸어 · ${a.exitHint}로`));
}

/* V7 wide panels: the right-hand notebook mirrors the journal (traits, clues, latest memories) and repaints only when something changed */
let panelSig="";
function paintPanel(){
  const on=stage.classList.contains("panels") && !$("hud").hidden;
  $("panelR").hidden=!on; if(!on) return;
  const a=AREAS[S.area], n=NPCS[a.npc], met=S.quest[S.area]!=="new" || !!(S.convo && S.convo[a.npc]);
  const sig=JSON.stringify([S.cat,S.traits,S.instinct,S.quest,S.memories.length,S.journal.length,S.area,S.found,met]);
  if(sig===panelSig) return; panelSig=sig;
  $("pTitle").textContent=bookTitle();
  const dom=topTrait(); $("pBadge").textContent = dom ? TRAIT_BADGES[dom] : "성향 탐색 중";
  paintTraits($("pTraits")); paintCluesList($("pClues"));
  paintList($("pMem"), S.memories.slice(-3).reverse(), "친구를 도우면 기억이 쌓여요");
  const total=SECRETS.reduce((n,arr)=>n+arr.length,0), fs2=S.found||{}, list=$("pSecrets"); list.innerHTML="";
  $("pSecretCount").textContent=`${Object.keys(fs2).length} / ${total}`;
  SECRETS.forEach((arr,ai)=>arr.forEach((sp,j)=>{ if(fs2[ai+":"+j]){ const li=document.createElement("li"); li.className="j-row mem"; li.textContent=`${AREAS[ai].ch} · ${sp.title}`; list.append(li); } }));
  if(!list.children.length){ const li=document.createElement("li"); li.className="j-empty"; li.textContent="넓은 화면 양쪽 끝에서 반짝이는 것을 찾아보세요"; list.append(li); }
  const pCv=$("pNpcCv"), pSpr=SPR[a.npc], c=pCv.getContext("2d");
  c.imageSmoothingEnabled=false;
  if(met){
    if(pSpr){ pCv.width=pSpr.width; pCv.height=pSpr.height; }
    c.clearRect(0,0,pCv.width,pCv.height); if(pSpr) c.drawImage(pSpr,0,0);
    $("pNpcName").textContent=n.name; $("pNpcSp").textContent=n.species; $("pNpcTxt").textContent=n.persona;
  } else {
    pCv.width=16; pCv.height=16; c.clearRect(0,0,16,16);
    // Crisp 16x16 pixel-art "?" portrait before meeting this NPC
    const Q=(x,y,w,h,col)=>{ c.fillStyle=col; c.fillRect(x,y,w,h); };
    Q(4,2,8,2,"#2b2140"); Q(3,3,2,3,"#2b2140"); Q(11,3,2,4,"#2b2140"); Q(9,6,3,2,"#2b2140");
    Q(7,7,3,3,"#2b2140"); Q(7,12,3,2,"#2b2140");
    Q(5,3,6,1,"#7a6a8c"); Q(4,4,1,2,"#7a6a8c"); Q(11,4,1,2,"#7a6a8c"); Q(8,8,1,2,"#7a6a8c"); Q(8,12,1,1,"#7a6a8c");
    $("pNpcName").textContent="???"; $("pNpcSp").textContent="???"; $("pNpcTxt").textContent="아직 만나지 못한 친구예요. 다가가서 말을 걸어 보세요!";
  }
  $("pNpc").hidden=false;
}

/* ---------- flow ---------- */
const MEET=["greet","react","ask","accept"], DONE=["thanks","clue","bye"];
function npcNear(){ const a=AREAS[S.area]; return Math.hypot(P.x-a.nx, P.y-a.ny) < 24; }
const SHARDS = [
  {title:"상자 속 햇볕", text:"따뜻한 햇볕이 드는 거실 바닥.\n수아가 짐 상자 안에 나를 넣어 주며 웃었다.\n‘여기가 제일 따뜻해. 잠깐만 기다려.’"},
  {title:"서툰 매듭", text:"수아가 내 목에 빨간 스카프를 묶어 주었다.\n매듭이 서툴러서 자꾸 풀렸다.\n그래도 수아는 몇 번이고 다시 묶어 주었다."},
  {title:"기차 소리", text:"저녁이면 멀리서 기차 소리가 들렸다.\n수아는 창가에서 ‘바다에 가면 더 크게 들릴 거야’ 하고 속삭였다.\n나는 그 무릎 위에서 그르릉거렸다."},
  {title:"해바라기 화분", text:"수아가 화분에 해바라기 씨앗을 심었다.\n‘새 집 현관엔 이 화분을 놓을 거야.’\n나는 그 옆에서 싹이 나기를 하루 종일 기다렸다."},
];
async function memoryShard(i){
  const sh=SHARDS[i]; if(!sh) return;
  S.memories.push("기억 조각 · "+sh.title); save();
  AudioEngine.sfx.chime(); $("card").classList.add("sepia");
  await showCards([{title:"기억 조각 · "+sh.title, text:sh.text}]);
  $("card").classList.remove("sepia"); mode="explore";
}
/* "집까지": right after a chapter's favour is done, a small banner shows how far the way home has come. The new stop pops in, the
   line fills up to it and the percentage counts up; it fades by itself (no tap needed). */
function journeyPop(doneCount){
  return new Promise(res=>{
    const el=$("journeyPop"), n=AREAS.length, pct0=Math.round((doneCount-1)/n*100), pct1=Math.round(doneCount/n*100);
    $("jpTitle").textContent="집까지 "+doneCount+" / "+n;
    $("jpNodes").innerHTML=AREAS.map((a,k)=>'<span class="jn'+(k<doneCount-1?' on':'')+(k===doneCount-1?' next':'')+(k===AREAS.length-1?' home':'')+'">'+(k===AREAS.length-1?HOUSE_SVG:JP_ICONS[k])+'<u>'+a.ch+'</u></span>').join("");
    const fill=$("jpFill"), pct=$("jpPct");
    fill.style.transition="none"; fill.style.width=((doneCount-2)/(n-1)*100).toFixed(1)+"%"; pct.textContent=pct0+"%";
    el.hidden=false; void el.offsetWidth; el.classList.add("show");
    setTimeout(()=>{   // the line runs on to the new stop, then the stop lights up with a chime
      fill.style.transition="width .8s cubic-bezier(.37,0,.63,1)"; fill.style.width=((doneCount-1)/(n-1)*100).toFixed(1)+"%";
      const t0=performance.now(), tick=()=>{ const k=Math.min(1,(performance.now()-t0)/800); pct.textContent=Math.round(pct0+(pct1-pct0)*k)+"%"; if(k<1) requestAnimationFrame(tick); };
      tick();
    },500);
    setTimeout(()=>{ const nx=el.querySelector(".jn.next"); if(nx) nx.classList.add("pop"); AudioEngine.sfx.chime(); },1250);
    setTimeout(()=>{ el.classList.remove("show"); setTimeout(()=>{ el.hidden=true; res(); },450); },3300);
  });
}
async function tryTalk(){
  if(mode!=="explore" || !npcNear()) return;
  target=null; pendingTalk=false;
  const i=S.area, a=AREAS[i], id=a.npc, q=S.quest[i];
  if(q==="done"){ await quickTalk(id, FB[id].after.map(fill), "happy"); return; }
  if(q==="active") await quickTalk(id, FB[id].again.map(fill), "neutral");   // came back mid-challenge: no second greeting
  else { await converse(id, MEET, {keep:true}); S.quest[i]="active"; save(); paintHud(); }
  await challenge(i);
  if(i===AREAS.length-1){
    await story(id, KKIRUK_CLEAR);
    S.memories.push("끼룩과 함께 기억 속 빨간 지붕 집을 찾아냈다"); S.quest[i]="done"; save(); paintHud();
    startEnding(); return;
  }
  const ex = await converse(id, DONE);
  S.memories.push(ex.memory || fallback(id,"bye").memory);
  S.quest[i]="done"; save(); paintHud();
  await memoryShard(i);
  await journeyPop(S.quest.filter(q=>q==="done").length);
  AudioEngine.sfx.fanfare(); Juice.spawnHeart(a.nx, a.ny-14); Juice.spawnFloat(a.nx, a.ny-18, "단서 획득! ♥", "#ffcf3d", 1.2);
  burst(a.nx, a.ny-10, "#ffcf3d", 20);
  toast(`단서를 얻었다! ${a.exitHint}로 가 보자`);
}
async function goArea(i){
  mode="cards"; await fade(true);
  if(i>=1 && INTER[i-1] && !(S.clear && S.clear["i"+(i-1)])){
    S.inter={k:i-1,nextArea:i,phase:"inter"}; save();
    await playInterlude(i-1);
  }
  if(i>=1 && TRAVEL[i-1]){
    S.inter={k:i-1,nextArea:i,phase:"travel"}; save();
    await playTravel(i-1);
  }
  S.area=i; S.top=Math.max(S.top||0,i); S.inter=null; S.slideProg=null; S.riverProg=null;
  const a=AREAS[i]; P.x=a.start[0]; P.y=a.start[1]; target=null; trail=[]; parts=[];
  AudioEngine.playBGM("area" + i);
  save(); paintHud(); $("hud").hidden=false;
  await fade(false);
  await showCards([{title:`${a.ch} · ${a.name}`, text:a.card}]);
  mode="explore";
}
const YARD_1=[
  ["npc","…오늘도 바닷가를 한 바퀴 돌았어. 해솔마을은 바다가 코앞이라 참 좋은데, 네가 없으니까 조용하다.","sad"],
  ["cat","야옹! (나 여기 있어, 수아!)",""],
  ["npc","새 집 마당에도 네 밥그릇을 놓아뒀어. 매일 채워 두는데, 저녁이면 늘 그대로야. …바보 같지?","sad"],
  ["cat","(빈 밥그릇… 발소리도, 그림자도 없던 길.)","sad"],
  ["cat","(아, 그랬구나. 나는 그날 밤, 이 집까지 오지 못했구나. 그래서 마지막 인사를 하러 온 거야.)","sad"],
  ["npc","스카프에 네 이름을 수놓고 있었어. 네가 제일 좋아하던 빨간 스카프니까. 그런데 이름을 소리 내려니 목이 메네.","sad"],
  ["cat","(내 이름… 나는 뭐라고 불렸더라.)",""],
];
const YARD_2=[
  ["npc","…다 됐다. 빨간 스카프에 이름이 예쁘게 새겨졌어.","happy"],
  ["npc","이 이름 부르는 거, 정말 오랜만이다. {catya}.","sad"],
  ["cat","야옹… (응, 나 여기 있어.)","happy"],
];
const YARD_PICKS=["kind:그르릉… (얼굴을 비빈다)|…어? 바람이 따뜻하네. 꼭 네가 비비는 것 같아.","curious:냐? (모험 얘기를 하듯 운다)|바다가 오늘따라 조용해. 네가 이야기를 들려주는 것 같아.","playful:냥! (밥그릇 쪽을 본다)|…맞다, 밥그릇. 오늘 것도 채워 놓을게."];
// the player gives the cat its name (default 보리) while Suah stitches it onto the scarf
function askName(){
  return new Promise(res=>{
    const box=$("nameAsk"), inp=$("catName"), ok=$("nameOk"); mode="cards";
    inp.value=S.cat||"보리"; box.hidden=false;
    setTimeout(()=>{ try{ inp.focus({preventScroll:true}); inp.select(); }catch(e){} },80);
    const go=()=>{ S.cat=(inp.value||"").trim().slice(0,6)||"보리"; S.named=true; box.hidden=true; ok.onclick=null; inp.onkeydown=null; AudioEngine.sfx.chime(); res(); };
    ok.onclick=go;
    inp.onkeydown=e=>{ e.stopPropagation(); if(e.key==="Enter"){ e.preventDefault(); go(); } };
  });
}
async function yardReply(){
  const name=NPCS.suah.name;
  mode="dialogue"; openVN("suah");
  await speak(name, ["…있잖아, 지금 어디선가 듣고 있다면 대답해 줘. 바람이라도 좋으니까."], "sad", true);
  const pick=await askChoice(YARD_PICKS.map(parseChoice));
  S.journal.push({npc:name,text:pick.text,tone:pick.tone}); addTrait(pick.tone);
  setSpeaker("cat",catName(),""); await typeLine(pick.text); await sleep(350);
  await speak(name, [pick.react], "happy", false);
  closeVN();
}
async function startEnding(){
  AudioEngine.playBGM("ending");
  mode="cards"; target=null; await fade(true);
  await playCut(REUNION);
  $("hud").hidden=true; bg=()=>REUNION.draw(REUNION.len-.6);
  await fade(false);
  await story("suah", YARD_1);
  await askName();
  mode="cards"; await fade(true); bg=null;
  await playCut(STITCH);
  $("hud").hidden=true; bg=()=>REUNION.draw(REUNION.len-.6);
  await fade(false);
  await story("suah", YARD_2);
  await yardReply();
  bg=null; mode="cards"; await fade(true);
  await playCut(FAREWELL);
  await playCut(FINALE);
  S.memories.push("새 집 마당의 빈 밥그릇 앞에서 마지막 인사를 했다");
  mode="ending";
  $("eTitle").textContent = endingTitle();
  $("epilogue").textContent = endingText();
  paintTraits($("eTraits")); paintList($("eMem"), S.memories, "기억이 비어 있어요");
  $("hud").hidden=true; $("ending").hidden=false; $("ending").scrollTop=0;
  clearSave(); fade(false);
}
let showSuah=false;

/* ---------- journal ---------- */
const TRAIT_BADGES = {kind:"다정한 고양이", brave:"용감한 고양이", playful:"장난꾸러기 고양이", curious:"호기심 고양이"};
let curJTab = "status";

function setJournalTab(tab){
  curJTab = tab;
  document.querySelectorAll(".j-tab").forEach(b => b.classList.toggle("on", b.dataset.jtab === tab));
  const pStatus = $("jPaneStatus"), pLog = $("jPaneLog");
  if(pStatus) pStatus.hidden = (tab !== "status");
  if(pLog) pLog.hidden = (tab !== "log");
  const jb = $("jBody"); if(jb) jb.scrollTop = 0;
}

document.querySelectorAll(".j-tab").forEach(b => {
  b.onclick = () => {
    AudioEngine.sfx.click();
    setJournalTab(b.dataset.jtab);
  };
});

function paintTraits(el){
  el.innerHTML=""; const max=TRAIT_MAX;
  Object.entries(TONES).forEach(([k,label])=>{
    const val=S.traits[k]||0, tier=perkTier(k), pk=TRAIT_PERKS[k];
    const l=document.createElement("span"); l.className="t-label"+(tier>0?" on":""); l.style.background=TONE_COLORS[k]; l.textContent=label;
    const b=document.createElement("div"); b.className="bar"; const i=document.createElement("i"); i.style.width=Math.max(4,(Math.min(val,max)/max*100))+"%"; i.style.background=TONE_COLORS[k]; b.append(i);
    const n=document.createElement("span"); n.className="num"; n.textContent=`${val}/${max}`;
    el.append(l,b,n);
    if(pk){
      const d=document.createElement("div"); d.className="t-perk"+(tier>0?" on":"");
      if(tier===2) d.textContent=`★★ [타고난 본능] ${pk.t2.name}`;
      else if(tier===1) d.textContent=`★ [작은 습관] ${pk.t1.name}`;
      else d.textContent=`🔒 ${TRAIT_REQ1}점 작은 습관 · ${pk.t1.name}`;
      el.append(d);
    }
  });
}
function paintList(el, items, empty){
  el.innerHTML="";
  if(!items.length){ const li=document.createElement("li"); li.className="j-empty"; li.textContent=empty; el.append(li); return; }
  items.forEach(s=>{ const li=document.createElement("li"); li.className="j-row mem"; li.textContent=s; el.append(li); });
}
function paintCluesList(el){
  el.innerHTML="";
  let doneCount = 0;
  S.quest.forEach((q, i) => {
    const li = document.createElement("li");
    const isDone = (q === "done");
    if(isDone) doneCount++;
    li.className = "j-row " + (isDone ? "done" : "locked");
    const badge = document.createElement("span");
    badge.className = "j-step-badge";
    badge.textContent = AREAS[i].ch;
    const txt = document.createElement("span");
    txt.textContent = isDone ? CLUE_SHORT[i] : `${AREAS[i].name}에서 단서를 찾아보자`;
    li.append(badge, txt);
    el.append(li);
  });
  const cc = $("jClueCount"); if(cc) cc.textContent = `${doneCount} / ${AREAS.length}`;
  return doneCount;
}
function paintPicksList(el){
  el.innerHTML="";
  const picks = S.journal.slice(-10).reverse();
  const pc = $("jPickCount"); if(pc) pc.textContent = picks.length ? `최근 ${picks.length}건` : "기록 없음";
  if(!picks.length){
    const li = document.createElement("li");
    li.className = "j-empty";
    li.textContent = "아직 나눈 대화가 없어요";
    el.append(li);
    return;
  }
  picks.forEach(j => {
    const li = document.createElement("li");
    li.className = "j-row pick";
    const meta = document.createElement("div");
    meta.className = "j-pick-meta";
    const npcSpan = document.createElement("span");
    npcSpan.className = "j-pick-npc";
    npcSpan.textContent = j.npc === "길 위에서" ? "갈림길 선택" : `${j.npc}에게`;
    meta.append(npcSpan);
    if(j.tone && TONES[j.tone]){
      const toneSpan = document.createElement("span");
      toneSpan.className = "j-pick-tone";
      toneSpan.style.background = TONE_COLORS[j.tone];
      toneSpan.textContent = TONES[j.tone];
      meta.append(toneSpan);
    }
    const txt = document.createElement("div");
    txt.className = "j-pick-txt";
    txt.textContent = `“${j.text}”`;
    li.append(meta, txt);
    el.append(li);
  });
}
function openJournal(){
  if(mode==="journal"){ closeJournal(); return; }
  if(mode!=="explore") return;
  AudioEngine.sfx.click();
  mode="journal";
  const jc = $("jCatCanvas");
  if(jc){
    const g = jc.getContext("2d");
    g.imageSmoothingEnabled = false;
    g.clearRect(0,0,16,16);
    g.drawImage(SPR.cat,0,0);
  }
  $("jTitle").textContent = bookTitle();
  const dom = topTrait();
  const tb = $("jTraitBadge");
  if(tb) tb.textContent = dom ? TRAIT_BADGES[dom] : "성향 탐색 중";
  paintTraits($("jTraits"));
  const doneCount = paintCluesList($("jClues"));
  const a = AREAS[S.area];
  const js = $("jSub");
  if(js) js.textContent = `${a.ch} · ${a.name} | 단서 ${doneCount} / ${AREAS.length}`;
  const mc = $("jMemCount"); if(mc) mc.textContent = `${S.memories.length}개`;
  paintList($("jMem"), S.memories, "친구를 도우면 소중한 기억이 쌓여요");
  paintPicksList($("jPicks"));
  setJournalTab("status");
  $("journal").hidden=false;
  $("jClose").focus({preventScroll:true});
}
function closeJournal(){
  if($("journal").hidden) return;
  AudioEngine.sfx.click();
  $("journal").hidden=true;
  if(mode==="journal") mode="explore";
}
$("journalBtn").onclick=openJournal;
$("jClose").onclick=closeJournal;
if($("jTopClose")) $("jTopClose").onclick=closeJournal;
$("journal").addEventListener("click", e=>{ if(e.target===$("journal")) closeJournal(); });

/* ---------- input ---------- */
const KEYMAP={ArrowLeft:"l",ArrowRight:"r",ArrowUp:"u",ArrowDown:"d",a:"l",d:"r",w:"u",s:"d",A:"l",D:"r",W:"u",S:"d",ㅁ:"l",ㅇ:"r",ㅈ:"u",ㄴ:"d"};
const CODEMAP={KeyA:"l",KeyD:"r",KeyW:"u",KeyS:"d"};
const kdir=e=>CODEMAP[e.code]||KEYMAP[e.key];
/* ---------- input mode: keyboard hints on desktop, touch controls on phones (switches on first real input) ---------- */
let inputMode = matchMedia("(pointer:coarse)").matches ? "touch" : "keys";
const keyHint = s => inputMode==="keys" ? s : "";
const EXPLORE_CHIP = {
  keys: "<kbd>방향키</kbd> 이동 · <kbd>클릭</kbd> 길찾기 · <kbd>Space</kbd> 대화 · <kbd>J</kbd> 수첩",
  touch: "화면을 탭해 이동 · 동물 친구에게 다가가 대화"
};
function updatePuzLabels(){
  $("pzReset").innerHTML = "다시하기<kbd>R</kbd>";
  $("pzHint").innerHTML = "힌트<kbd>H</kbd>";
  $("pzGo").innerHTML = "건너기<kbd>Space</kbd>";
}
function refreshControls(){
  $("stage").classList.toggle("touch",inputMode==="touch");
  // each hint is its own unbreakable item: lines only ever wrap between items (one per line in the side panel), never inside a key + label
  $("ctrl").innerHTML = ((G && G.chip) ? G.chip[inputMode] : EXPLORE_CHIP[inputMode]).split(" · ").map(x=>'<span class="ci">'+x+'</span>').join("");
  if(G && G.pad==="puz") updatePuzLabels();
  const sm=$("card").querySelector("small");
  if(sm) sm.innerHTML = inputMode==="keys" ? "클릭 또는 <kbd>Space</kbd> 계속 ▸" : "화면을 탭하여 계속 ▸";
  const nx=$("next");
  if(nx) nx.innerHTML = inputMode==="keys" ? "<kbd>Space</kbd> / 클릭 ▾" : "탭하여 계속 ▾";
}
function setInputMode(m){ if(m!==inputMode){ inputMode=m; refreshControls(); } }
addEventListener("keydown",e=>{
  if(e.target && (e.target.tagName==="INPUT")) return;
  setInputMode("keys");
  // Global quick shortcuts: V = Mute toggle, M = Stage select modal, Esc = close modal
  if(!e.repeat && (e.code==="KeyV"||e.key==="v"||e.key==="V")){
    const sb=$("soundBtn"); if(sb){ e.preventDefault(); sb.click(); return; }
  }
  if(!e.repeat && (e.code==="KeyM"||e.key==="m"||e.key==="M")){
    const sm=$("stageModal"); if(sm){ e.preventDefault(); AudioEngine.sfx.click(); if(typeof paintStageModal==="function" && sm.hidden) paintStageModal(); sm.hidden=!sm.hidden; return; }
  }
  if(e.key==="Escape"){
    if($("stageModal") && !$("stageModal").hidden){ e.preventDefault(); AudioEngine.sfx.click(); $("stageModal").hidden=true; return; }
    if($("journal") && !$("journal").hidden){ e.preventDefault(); closeJournal(); return; }
  }
  if(!$("journal").hidden){
    if(!e.repeat && (e.code==="KeyJ"||e.key==="j"||e.key==="J"||e.key===" "||e.key==="Enter")){
      e.preventDefault(); closeJournal(); return;
    }
    if(e.key==="1" || kdir(e)==="l"){ e.preventDefault(); AudioEngine.sfx.click(); setJournalTab("status"); return; }
    if(e.key==="2" || kdir(e)==="r"){ e.preventDefault(); AudioEngine.sfx.click(); setJournalTab("log"); return; }
    return;
  }
  // Keyboard navigation for active choice lists (#choices or #route)
  const activeChoiceBox = (!choicesEl.hidden) ? choicesEl : (!$("route").hidden ? $("routeOpts") : null);
  if(activeChoiceBox){
    const btns = [...activeChoiceBox.querySelectorAll("button.choice")];
    if(btns.length){
      if(e.key>="1" && e.key<=String(btns.length)){
        e.preventDefault(); btns[parseInt(e.key,10)-1].click(); return;
      }
      const d = kdir(e);
      if(d==="u" || d==="d"){
        e.preventDefault();
        const cur = btns.indexOf(document.activeElement);
        const nxt = d==="d" ? (cur+1)%btns.length : (cur<=0 ? btns.length-1 : cur-1);
        btns[nxt].focus({preventScroll:true});
        AudioEngine.sfx.click();
        return;
      }
      if(e.key==="Enter" || e.key===" "){
        e.preventDefault();
        const targetBtn = btns.includes(document.activeElement) ? document.activeElement : btns[0];
        targetBtn.click();
        return;
      }
    }
  }
  if(mode==="play" && G){
    const k=kdir(e);
    if(k){ e.preventDefault(); if(G.hold) G.hold[k]=true; if(!e.repeat&&G.onSwipe) G.onSwipe(k); return; }
    if(e.key===" "){ e.preventDefault(); if(G.hold) G.hold.hide=true; if(!e.repeat&&G.onSpace) G.onSpace(); if(!e.repeat&&G.onGo) G.onGo(); return; }
    if(e.key==="Enter"&&G.onGo){ e.preventDefault(); G.onGo(); return; }
    if((e.code==="KeyR"||e.key==="r"||e.key==="R")&&G.onReset){ e.preventDefault(); if(!e.repeat) G.onReset(); return; }
    if((e.code==="KeyH"||e.key==="h"||e.key==="H")&&G.onHint){ e.preventDefault(); if(!e.repeat) G.onHint(); return; }
  }
  if(kdir(e) && mode==="explore"){ keys[kdir(e)]=true; target=null; e.preventDefault(); return; }
  if(e.key===" "||e.key==="Enter"||e.key==="z"||e.key==="e"){
    if(e.target && e.target.tagName==="BUTTON" && e.key!==" " ) return;
    if(mode==="explore"){ e.preventDefault(); tryTalk(); }
    else if(mode==="dialogue"){ if(!choicesEl.hidden) return; e.preventDefault(); advance(); }
    else if(mode==="cards" && cardNext){ e.preventDefault(); cardNext(); }
    else if(mode==="intro" || mode==="cut" || (mode==="travel" && travel && travel.phase!=="choose")){ e.preventDefault(); skipScene(); }
  }
  if(e.key==="Escape") skipScene();
  if((e.code==="KeyJ"||e.key==="j"||e.key==="J") && mode==="explore") openJournal();
});
addEventListener("keyup",e=>{ const d=kdir(e); if(d) keys[d]=false; if(G&&G.hold){ if(d) G.hold[d]=false; if(e.key===" ") G.hold.hide=false; } });
addEventListener("blur",()=>{ for(const k in keys) keys[k]=false; if(G&&G.hold) for(const k in G.hold) G.hold[k]=false; });
let pointerDown=false;
function toWorld(e){ const r=cv.getBoundingClientRect(); return {x:(e.clientX-r.left)/r.width*VW-OX, y:(e.clientY-r.top)/r.height*H}; }
cv.addEventListener("pointerdown",e=>{
  if(mode!=="explore") return;
  pointerDown=true; const p=toWorld(e); Juice.spawnRipple(p.x, p.y); const a=AREAS[S.area];
  if(Math.hypot(p.x-a.nx, p.y-(a.ny-8))<14){ if(npcNear()) tryTalk(); else { target={x:a.nx,y:a.ny+10}; pendingTalk=true; } }
  else { target=p; pendingTalk=false; }
  stuck=0;
});
cv.addEventListener("pointermove",e=>{ if(pointerDown && mode==="explore" && !pendingTalk) target=toWorld(e); });
addEventListener("pointerup",()=>{ pointerDown=false; });
$("talkBtn").onclick=tryTalk;

/* ---------- simulation ---------- */
const hit=(a,b)=>a.x<b[0]+b[2]&&a.x+a.w>b[0]&&a.y<b[1]+b[3]&&a.y+a.h>b[1];
function blocked(x,y){
  const b={x:x-5,y:y-4,w:10,h:5}, a=AREAS[S.area];
  if(b.x<-OX||b.x+b.w>W+OX||b.y<TOP-4||b.y+b.h>H) return true;
  for(const o of a.obs) if(hit(b,o)) return true;
  if(OX) for(const o of extFor(S.area).obs) if(hit(b,o)) return true;
  if(hit(b,[a.nx-6,a.ny-4,12,5])) return true;
  return false;
}
function burst(x,y,c,n){ Juice.spawnSparkles(x,y,c,Math.min(18,n)); for(let i=0;i<n;i++){ const an=Math.random()*Math.PI*2, sp=20+Math.random()*30; parts.push({x,y,vx:Math.cos(an)*sp,vy:Math.sin(an)*sp-15,life:.7,c}); } }
function update(dt){
  t+=dt;
  Juice.updateCamera(dt);
  Juice.updateParticles(dt);
  Juice.updateFloats(dt);
  Juice.updateCatMotion(dt, mode==="explore" ? P.moving : false, P.walk);
  if(mode==="explore"){
    Juice.spawnLeaves(S.area);
    Juice.spawnFireflies(S.area);
  }
  if(mode==="play" && G && !G.over) G.update(dt);
  stepPops(dt);
  if(mode==="intro" && intro){ intro.t+=dt; if(intro.t>=INTRO_LEN) endIntro(); }
  if(mode==="travel" && travel){ travel.t+=dt; const T=TRAVEL[travel.k];
    if(travel.phase==="pre" && travel.t>=T.pre.len) enterChoose();
    else if(travel.phase==="branch" && travel.t>=T.opts[travel.pick].len) endTravel(); }
  if(mode==="cut" && cut && !cut.done){ cut.t+=dt; if(cut.t>=cut.sc.len) endCut(); }
  for(const p of parts){ p.x+=p.vx*dt; p.y+=p.vy*dt; p.vy+=60*dt; p.life-=dt; }
  parts=parts.filter(p=>p.life>0);
  if(S.area===0) for(const c of cars){ c.x+=c.v*dt; if(c.v>0&&c.x>W+OX+40)c.x=-OX-40-Math.random()*90; if(c.v<0&&c.x<-OX-40)c.x=W+OX+40+Math.random()*90; }
  if(mode!=="explore"){ P.moving=false; $("talkBtn").hidden=true; return; }
  let dx=(keys.r?1:0)-(keys.l?1:0), dy=(keys.d?1:0)-(keys.u?1:0);
  if(!dx&&!dy&&target){ const ex=target.x-P.x, ey=target.y-P.y, d=Math.hypot(ex,ey); if(d<1.5) target=null; else { dx=ex/d; dy=ey/d; } }
  const len=Math.hypot(dx,dy); P.moving=len>0;
  if(len){
    dx/=len; dy/=len;
    let newFacing = P.facing || "down";
    let newDir = P.dir || 1;
    if(Math.abs(dy) > Math.abs(dx)*0.85){
      if(dy < -0.2) newFacing = "up";
      else if(dy > 0.2) newFacing = "down";
    } else {
      if(dx < -0.15){ newFacing = "side"; newDir = -1; }
      else if(dx > 0.15){ newFacing = "side"; newDir = 1; }
    }
    if(newFacing==="up" || newFacing==="down") P.vface = newFacing;
    if(newFacing !== P.facing || newDir !== P.dir){
      P.facing = newFacing;
      P.dir = newDir;
      Juice.spawnDust(P.x, P.y, 4);
      Juice.triggerSquash(1.12, 0.9);
    }
    const sp=55*dt, ox=P.x, oy=P.y;
    if(!blocked(P.x+dx*sp,P.y)) P.x+=dx*sp;
    if(!blocked(P.x,P.y+dy*sp)) P.y+=dy*sp;
    const moved=Math.hypot(P.x-ox,P.y-oy);
    if(moved<sp*.2){ stuck+=dt; if(stuck>.35){ target=null; stuck=0; } } else stuck=0;
    const prevWalk = P.walk;
    P.walk+=dt*9;
    if(Math.floor(P.walk*1.8) !== Math.floor(prevWalk*1.8)){
      Juice.spawnDust(P.x, P.y+1, 2);
      AudioEngine.sfx.step();
      // Signature cat visual effect based on dominant unlocked trait!
      const dom=topTrait();
      if(dom && hasPerk(dom)){
        if(dom==="kind" && Math.random()<0.22) Juice.spawnHeart(P.x, P.y-12);
        else if(dom==="brave" && Math.random()<0.40) Juice.spawnSparkles(P.x, P.y, "#ffcf3d", 2);
        else if(dom==="playful" && Math.random()<0.40) Juice.spawnSparkles(P.x, P.y-4, "#c9a8ff", 2);
        else if(dom==="curious"){
          const fs=S.found||{}, nearSec=(extFor(S.area).secrets||[]).some(sc=>!fs[sc.key]&&Math.hypot(sc.x-P.x,sc.y-P.y)<75);
          if(nearSec || Math.random()<0.22) Juice.spawnSparkles(P.x, P.y-10, "#7fe3d6", nearSec?3:1);
        }
      }
    }
    if(moved>0){ trail.unshift({x:P.x,y:P.y}); if(trail.length>120) trail.length=120; }
  }
  if(pendingTalk && npcNear()) tryTalk();
  const a=AREAS[S.area], q=S.quest[S.area];
  // cars
  if(S.area===0){
    const b={x:P.x-5,y:P.y-4,w:10,h:5};
    for(const c of cars) if(hit(b,[c.x,c.y,c.w,c.h])){
      // Knock back to the nearest unblocked sidewalk spot so the cat never lands inside a planter/obstacle!
      let sx=P.x, sy=214;
      if(blocked(sx,sy)){
        let found=false;
        for(let r=4;r<=44&&!found;r+=4){
          for(const [tx,ty] of [[P.x,214+r],[P.x-r,214],[P.x+r,214],[P.x-r,214+r],[P.x+r,214+r]]){
            if(!blocked(tx,ty)){ sx=tx; sy=ty; found=true; break; }
          }
        }
        if(!found){ sx=90; sy=214; }
      }
      P.x=sx; P.y=sy; target=null; trail=[];
      AudioEngine.sfx.horn(); AudioEngine.sfx.hit(); Juice.shake(0.65); Juice.triggerSquash(1.35,0.65); Juice.spawnSweat(P.x,P.y); Juice.spawnFloat(P.x,P.y-12,"빵빵! 조심!","#ff7a59",1.1); toast("빵빵! 깜짝이야, 차 조심!"); break;
    }
  }
  // exit
  if(q==="done"){
    const e=a.exit, b={x:P.x-2,y:P.y-2,w:4,h:2};
    if(hit(b,e)){ if(S.area<AREAS.length-1) goArea(S.area+1); else startEnding(); }
  }
  if(OX && !secretBusy){ for(const sc of extFor(S.area).secrets){ if(!(S.found&&S.found[sc.key]) && Math.hypot(P.x-sc.x,P.y-sc.y)<11){ foundSecret(sc); break; } } }
  $("talkBtn").hidden = !npcNear();
}

/* ---------- render ---------- */
function shadow(x,y,w,k){ ctx.globalAlpha=.28*(k==null?1:k); ell(ctx,Math.round(x),Math.round(y),w,2,"#140f28"); ctx.globalAlpha=1; }
const catShadow = () => [1,.75,.5,.25,0][Math.min(4,S.area|0)];   // the cat's own shadow gets paler chapter by chapter
function bubble(x,y,kind){
  x=Math.round(x); y=Math.round(y)+Math.round(Math.sin(t*5));
  const isAlert = kind==="!", isQ = kind==="?";
  const fill = isAlert ? "#ffcf3d" : "#fff6e0";
  const hi   = isAlert ? "#fff2ad" : "#ffffff";
  const lo   = isAlert ? "#d4981a" : "#dfc699";
  // Rounded-corner cozy pixel speech bubble with outline, top highlight, bottom bevel & pointer tail
  R(ctx,x-5,y-12,11,11,"#181229"); R(ctx,x-6,y-11,13,9,"#181229");
  R(ctx,x-5,y-11,11,9,fill); R(ctx,x-5,y-11,11,1,hi); R(ctx,x-5,y-3,11,1,lo);
  R(ctx,x-2,y-1,5,1,"#181229"); R(ctx,x-1,y,3,1,"#181229"); R(ctx,x,y+1,1,1,"#181229");
  R(ctx,x-1,y-2,3,1,lo); R(ctx,x,y-1,1,1,lo);
  if(isAlert){
    // Bold 2px pixel exclamation mark
    R(ctx,x-1,y-10,2,4,"#181229"); R(ctx,x-1,y-5,2,2,"#181229");
  } else if(isQ){
    // Bold pixel question mark
    R(ctx,x-2,y-10,5,1,"#1f7f8a"); R(ctx,x-2,y-9,1,1,"#1f7f8a"); R(ctx,x+1,y-9,2,2,"#1f7f8a");
    R(ctx,x,y-7,2,1,"#1f7f8a"); R(ctx,x,y-5,2,1,"#1f7f8a");
  } else {
    // 3 neat 2px dialogue dots
    R(ctx,x-4,y-7,2,2,"#3d3463"); R(ctx,x-1,y-7,2,2,"#3d3463"); R(ctx,x+2,y-7,2,2,"#3d3463");
  }
}
function animLayer(i){
  const g=ctx;
  if(i===0){
    const pulse = 0.04*Math.sin(t*3);
    g.globalAlpha=.10+pulse; ell(g,63,125,18,7,"#ffe9a8"); ell(g,153,231,18,7,"#ffe9a8");
    g.globalAlpha=.14+pulse; ell(g,63,125,10,4,"#fff4c2"); ell(g,153,231,10,4,"#fff4c2");
    g.globalAlpha=.16+pulse; circ(g,63,99,9,"#ffe9a8"); circ(g,153,205,9,"#ffe9a8"); g.globalAlpha=1;
    for(const c of cars){ drawCar(c.x, c.y, {w:c.w, h:c.h, k:c.w>=34?"bus":"car", col:c.c}, c.v>0?1:-1); }
  } else if(i===1){
    for(let k=0;k<3;k++){ const yy=140+k*8+Math.sin(t*1.5+k)*2; g.globalAlpha=.5; R(g,30+k*6+Math.sin(t+k)*4,yy,8,1,"#d5f3ff"); g.globalAlpha=1; }
    const bx=110+Math.sin(t*.7)*40, by=110+Math.sin(t*1.9)*18, fl=Math.sin(t*14)>0;
    R(g,bx-(fl?2:1),by,fl?2:1,2,"#ff9fc0"); R(g,bx+1,by,fl?2:1,2,"#ff9fc0"); R(g,bx,by,1,2,"#5a3a40");
  } else if(i===2){
    g.globalAlpha=.6+.3*Math.sin(t*6); R(g,130,46,6,26,"#ffd08a"); g.globalAlpha=1;
    for(let k=0;k<3;k++){ const ph=(t*.4+k/3)%1; g.globalAlpha=.5*(1-ph); circ(g,150+k*4,4-ph*10+12,2+Math.round(ph*4),"#f0ebe6"); } g.globalAlpha=1;
  } else if(i===3){
    for(let k=0;k<8;k++){ const xx=((t*14+k*24)%(VW+10))-5-OX; if(xx+5>79 && xx<111) continue; R(g,xx,135+(k%3)*3,5,1,"#bdeaf8"); }
  } else if(i===4){
    for(let y=0;y<H;y+=4){ const x=134+Math.round(Math.sin(t*2+y*.15)*2); R(g,x,y,3,2,"#e9f8ff"); }
    for(let k=0;k<10;k++){ const yy=(k*37+t*6)%H, xx=144+(k*13)%32; R(g,xx,yy,4,1,"#7cc8ea"); }
    const by=236+Math.round(Math.sin(t*1.6)*1.5); R(g,152,by,18,5,"#a8743f"); R(g,154,by+5,14,2,"#7a5230"); R(g,160,by-10,1,10,"#fff"); R(g,161,by-9,6,7,"#fff4dc");
    if(Math.sin(t*2.2)>0){ g.globalAlpha=.35; circ(g,117,13,7,"#fff6a0"); g.globalAlpha=1; } R(g,114,11,6,4,"#fff6a0");
  }
}
/* Wide fallback for scenes that do not draw their own extension: reflect the authored 180px frame outward on both sides
   (the edges meet seamlessly) and darken with distance. Scenes with real extension art set extDone instead. */
let extDone=false;
const coreCv=document.createElement("canvas"); coreCv.width=W; coreCv.height=H; const coreCtx=coreCv.getContext("2d");
function extendMirror(){
  coreCtx.clearRect(0,0,W,H); coreCtx.drawImage(cv,OX,0,W,H,0,0,W,H);
  const tiles=Math.ceil(OX/W);
  for(let k=1;k<=tiles;k++) for(const side of [-1,1]){
    const x0=side<0 ? OX-k*W : OX+W+(k-1)*W, flip=k%2===1;
    ctx.save(); ctx.translate(x0+(flip?W:0),0); ctx.scale(flip?-1:1,1); ctx.drawImage(coreCv,0,0); ctx.restore();
  }
  const sh=ctx.createLinearGradient(0,0,VW,0), cl=v=>Math.min(1,Math.max(0,v)), l=OX/VW, r=(OX+W)/VW, tw=W/VW;
  sh.addColorStop(0,"rgba(13,11,26,.88)"); sh.addColorStop(cl(l-tw),"rgba(13,11,26,.6)"); sh.addColorStop(cl(l),"rgba(13,11,26,.3)");
  sh.addColorStop(cl(r),"rgba(13,11,26,.3)"); sh.addColorStop(cl(r+tw),"rgba(13,11,26,.6)"); sh.addColorStop(1,"rgba(13,11,26,.88)");
  ctx.fillStyle=sh; ctx.fillRect(0,0,OX,H); ctx.fillRect(OX+W,0,OX,H);
}
const DIM_KINDS=[["journal","sheet"],["ending","sheet"],["stageModal","sheet"],["card","card"],["nameAsk","card"],["title","title"],["vn","vn"]];
let dimKind="";
/* a light top and bottom shade over the map (not the UI): gives the scene depth and calms the busy window lights, in every area and in the wide extensions */
function mapGrade(){
  if(mode!=="explore" && mode!=="dialogue" && mode!=="cards") return;
  const gr=ctx.createLinearGradient(0,0,0,H);
  gr.addColorStop(0,"rgba(12,9,30,0.34)"); gr.addColorStop(0.28,"rgba(12,9,30,0)");
  gr.addColorStop(0.7,"rgba(12,9,30,0)"); gr.addColorStop(1,"rgba(12,9,30,0.4)");
  ctx.fillStyle=gr; ctx.fillRect(-OX,0,VW,H);
}
function paintNow(){
  extDone=false;
  ctx.save();
  if(OX){ ctx.clearRect(0,0,VW,H); ctx.translate(OX,0); }
  Juice.applyCamera(ctx);
  renderInner();
  Juice.restoreCamera(ctx);
  mapGrade();
  ctx.restore();
  if(OX && !extDone) extendMirror();
}
function render(){
  extDone=false;
  { const hs=!$("hud").hidden; if(hs!==hudWasShown){ hudWasShown=hs; if(hs) hudRosePending=true; } }   // sees the top menu appear, whatever changed it
  /* hud hidden = panels would be empty: stay full-width until they really appear */
  { const fb=mode==="title"||mode==="intro"||mode==="travel"||mode==="cut"||$("hud").hidden; if(fb!==fullBleed){ fullBleed=fb; fit(); } }
  if(OX){
    const hit2=DIM_KINDS.find(([id])=>!$(id).hidden), kind=hit2?hit2[1]:"";
    if(kind!==dimKind){ for(const [,k] of DIM_KINDS) stage.classList.remove("dim-"+k); if(kind) stage.classList.add("dim-"+kind); stage.classList.toggle("dim",!!kind); dimKind=kind; }
    paintPanel();
  }
  ctx.save();
  if(OX){ ctx.clearRect(0,0,VW,H); ctx.translate(OX,0); }
  Juice.applyCamera(ctx);
  renderInner();
  Juice.restoreCamera(ctx);
  mapGrade();
  ctx.restore();
  if(OX && !extDone) extendMirror();
}
let titleTheme = 4;
function drawTitleCat(cx, cy, night){
  const g = ctx;
  const x = Math.round(cx), y = Math.round(cy);
  // Soft shadow under sitting cat
  g.globalAlpha = night ? 0.42 : 0.28; ell(g, x, y+1, 7, 2, "#140f28"); g.globalAlpha = 1;
  // Gentle breathing bob + swaying tail
  const sway = Math.round(Math.sin(t*2.4)*2);
  const bob = Math.sin(t*2.0) > 0.65 ? -1 : 0;
  // Animated curved tail rising on the right
  R(g, x+5, y-3, 3, 2, "#2b2140"); R(g, x+6, y-3, 2, 1, "#d98d52");
  R(g, x+7+Math.max(0,sway>>1), y-5, 3, 3, "#2b2140"); R(g, x+8+Math.max(0,sway>>1), y-5, 2, 2, "#e8a56a");
  R(g, x+8+sway, y-8, 3, 3, "#2b2140"); R(g, x+9+sway, y-7, 1, 2, "#fff0d6");
  // Cat sitting facing the horizon (catBack 16x16 sprite)
  g.drawImage(SPR.catBack, x-8, y-15+bob);
  // Fluttering red scarf tails blowing in the sea breeze
  const w1 = Math.round(Math.sin(t*4.6)*1.2), w2 = Math.round(Math.sin(t*4.6-1.1)*1.6);
  R(g, x+4, y-8+bob, 4, 3, "#2b2140"); R(g, x+4, y-7+bob, 3, 2, "#d94343");
  R(g, x+7, y-8+bob+w1, 4, 3, "#2b2140"); R(g, x+7, y-7+bob+w1, 3, 2, "#f05a52");
  R(g, x+10, y-7+bob+w2, 3, 2, "#2b2140"); R(g, x+10, y-7+bob+w2, 2, 1, "#ff877a");
}
function drawTitleScene(){
  const g = ctx;
  const th = titleTheme; // 0:밤 옥상, 1:아침 공원 언덕, 2:노을 철길 언덕, 3:황금 해바라기 언덕, 4:노을 바닷가 등대(기본)
  const x0 = -OX - 8, fw = VW + 16;
  // Fixed world-space bounds so portrait <-> landscape transitions never re-roll stars, clouds, buildings, or flowers
  const WX0 = -260, WFW = 700;
  // 1. Sky backdrop
  const skyPal = th===0 ? SKY.night
    : th===1 ? SKY.morn
    : th===2 ? SKY.dusk
    : th===3 ? ["#4a86c6","#73ace0","#a6d1f0","#dfdfb8","#f7d894"]
    : ["#2a2858","#5d3c74","#b85c6c","#eb9460","#f9d086"];
  if(typeof g.moveTo === "function"){
    const grd = g.createLinearGradient(0, 0, 0, 148);
    skyPal.forEach((col,i)=>grd.addColorStop(i/(skyPal.length-1), col));
    g.fillStyle = grd; g.fillRect(x0, 0, fw, 150);
  } else {
    skyPal.forEach((col,i)=>D(x0, i*30, fw, 32, col));
  }
  // Stars + shooting star for night/dusk themes (fixed world-space so layout switches never jump)
  if(th===0 || th===2 || th===4){
    const sr = rng(th===0 ? 101 : th===2 ? 202 : 303);
    const cnt = th===0 ? 110 : 48;
    for(let i=0;i<cnt;i++){
      const sx = WX0 + Math.floor(sr()*WFW), sy = 6 + Math.floor(sr()*(th===0 ? 94 : 56));
      if(sx < x0-2 || sx > x0+fw+2) continue;
      const tw = Math.sin(t*2.5 + i*1.9);
      if(tw > -0.2){
        g.globalAlpha = th===0 ? (0.45+0.5*tw) : (0.3+0.4*tw);
        D(sx, sy, 1, 1, i%3 ? "#fff4cc" : "#cfe0ff");
        if(i%10===0 && tw>0.45){ D(sx-1,sy,3,1,"rgba(255,244,204,0.4)"); D(sx,sy-1,1,3,"rgba(255,244,204,0.4)"); }
      }
    }
    g.globalAlpha = 1;
    // Occasional shooting star on night theme
    if(th===0){
      const cyc = t % 6.5;
      if(cyc < 0.75){
        const p = cyc / 0.75;
        const sx = Math.round(138 - p*72), sy = Math.round(18 + p*28);
        g.globalAlpha = 1 - p;
        D(sx, sy, 2, 1, "#ffffff"); D(sx+2, sy-1, 4, 1, "#ffe8a3"); D(sx+6, sy-2, 5, 1, "rgba(255,232,163,0.45)");
        g.globalAlpha = 1;
      }
    }
  }
  // Sun or Crescent Moon
  if(th===0){
    g.globalAlpha = 0.14; Cc(136, 36, 15, "#fff4c2"); g.globalAlpha = 1;
    Cc(136, 36, 8, "#fff5cc"); Cc(140, 34, 7, skyPal[1]);
  } else if(th===1){
    g.globalAlpha = 0.22; Cc(136, 48, 16, "#fff7c8"); g.globalAlpha = 1;
    Cc(136, 48, 9, "#fff9dc");
  } else if(th===3){
    g.globalAlpha = 0.20; Cc(138, 44, 15, "#ffefa8"); g.globalAlpha = 1;
    Cc(138, 44, 8, "#fff6cc");
  } else if(th===4){
    g.globalAlpha = 0.20; Cc(118, 98, 22, "#ffcf7a");
    g.globalAlpha = 0.34; Cc(118, 98, 14, "#ffe7a8"); g.globalAlpha = 1;
    Cc(118, 98, 9, "#fff4cc");
  }
  // Drifting sculpted clouds (for day/dusk/sunset themes)
  if(th !== 0){
    const cHi = th===1 ? "#ffffff" : th===3 ? "#fffdf0" : "#ffe0b2";
    const cMid = th===1 ? "#e8f4fc" : th===3 ? "#f6ebd0" : "#e59a8c";
    const cLo = th===1 ? "#c6dff0" : th===3 ? "#dcc7a2" : "#9c5d78";
    const span = WFW + 80;
    [[26,34,1.25],[104,24,1.0],[172,40,1.15],[-46,28,1.1],[244,32,1.2],[-140,36,1.15],[320,28,1.05]].forEach(([bx,by,sc],i)=>{
      const cx = WX0 - 40 + (((bx - WX0 + t*(3.2 + (i%2)*1.1)) % span) + span) % span;
      if(cx >= x0-40 && cx <= x0+fw+40) puffCloud(cx, by, sc, cHi, cMid, cLo);
    });
  }
  // 2. Theme-specific midground (sea, lighthouse, city, train, hills)
  if(th===4){
    // Shimmering sunset ocean
    D(x0, 102, fw, 36, "#2c4a70");
    D(x0, 102, fw, 6, "#58668a");
    D(x0, 102, fw, 2, "#b57a82");
    for(let row=0; row<10; row++){
      const wy = 104 + row*3;
      const wlen = Math.max(4, 24 - row*2) + Math.round(Math.sin(t*3.2 + row*1.4)*3);
      const wx = 118 - Math.round(wlen/2) + Math.round(Math.sin(t*2.1 + row)*2);
      D(wx, wy, wlen, 1, row<3 ? "#fff2ba" : "#f5b86e");
    }
    const wr = rng(404);
    for(let i=0;i<64;i++){
      const wx = WX0 + Math.floor(wr()*WFW), wy = 105 + Math.floor(wr()*24);
      if(wx >= x0-4 && wx <= x0+fw+4 && Math.sin(t*2.6 + i*1.7) > 0.25) D(wx, wy, 3 + (i%3), 1, "#d8c4b8");
    }
    // Distant coastal promontory & white-and-red lighthouse
    ell(g, 152, 106, 26, 7, "#2a3552");
    D(146, 79, 8, 22, "#f4f1ea");
    D(146, 85, 8, 4, "#d64e4e"); D(146, 93, 8, 4, "#d64e4e");
    D(145, 76, 10, 3, "#2b2140");
    D(147, 72, 6, 4, "#fff2a8");
    D(146, 70, 8, 2, "#d64e4e"); D(148, 68, 4, 2, "#d64e4e");
    const bp = 0.45 + 0.45*Math.sin(t*1.9);
    g.globalAlpha = 0.26 * bp; Cc(150, 74, 10, "#fff2a8");
    if(typeof g.moveTo === "function"){
      const dir = Math.sin(t*1.9) >= 0 ? -1 : 1;
      g.fillStyle = "rgba(255,242,168,0.16)";
      g.beginPath(); g.moveTo(150, 74); g.lineTo(150 + dir*56, 62); g.lineTo(150 + dir*56, 84); g.closePath(); g.fill();
    }
    g.globalAlpha = 1;
    // Gliding pixel seagulls
    [[42,48],[64,40],[158,52]].forEach(([gx,gy],i)=>{
      const sx = WX0 + (((gx - WX0 + t*(7 + i*1.5)) % (WFW+30)) + WFW+30) % (WFW+30) - 15;
      if(sx < x0-10 || sx > x0+fw+10) return;
      const fl = Math.sin(t*5.5 + i*2) > 0 ? -1 : 1;
      D(Math.round(sx)-2, gy+fl, 2, 1, "#3a2d54"); D(Math.round(sx), gy, 2, 1, "#3a2d54"); D(Math.round(sx)+2, gy+fl, 2, 1, "#3a2d54");
    });
  } else if(th===0){
    // Distant moonlit ocean band far beyond the city
    D(x0, 102, fw, 14, "#1a284d");
    D(x0, 102, fw, 2, "#2c4470");
    for(let r2=0;r2<4;r2++){
      const wl = 14 - r2*3 + Math.round(Math.sin(t*2.6+r2)*2);
      D(136 - (wl>>1), 104 + r2*3, wl, 1, "#9eb8e0");
    }
    const br = rng(109);
    for(let bx = WX0; bx < WX0+WFW; bx += 16){
      const bh = 22 + Math.floor(br()*34), bw = 12 + Math.floor(br()*6);
      const by = 136 - bh;
      const vis = bx+bw >= x0 && bx <= x0+fw;
      if(vis){
        D(bx, by, bw, bh, "#161430");
        D(bx+1, by+1, bw-2, 1, "#24214a");
      }
      for(let wy = by+4; wy < 130; wy += 6){
        for(let wx = bx+2; wx < bx+bw-3; wx += 4){
          const lit = br() < 0.42, col = br()<0.25 ? "#a8d8ff" : "#ffd67a";
          if(vis && lit) D(wx, wy, 2, 3, col);
        }
      }
    }
  } else if(th===1){
    for(let hx = Math.floor(x0/32)*32; hx < x0+fw+32; hx += 30){
      ell(g, hx, 118, 28, 16, "#7ab88f");
      ell(g, hx+12, 124, 24, 14, "#5c9e78");
    }
    for(let tx = Math.floor(x0/22)*22; tx < x0+fw+22; tx += 22){
      const th2 = 10 + (Math.abs(tx*7)%7);
      D(tx-1, 134-th2, 3, th2, "#6e4e3a");
      Cc(tx, 128-th2, 8, "#478c62"); Cc(tx-2, 126-th2, 5, "#6eb57c");
    }
  } else if(th===2){
    for(let hx = Math.floor(x0/40)*40; hx < x0+fw+40; hx += 36){
      ell(g, hx, 122, 34, 18, "#47325e");
    }
    D(x0, 108, fw, 5, "#36274a"); D(x0, 107, fw, 1, "#6c4c7a");
    for(let px = Math.floor(x0/20)*20; px < x0+fw+20; px += 20){
      D(px, 113, 5, 22, "#2c1f3d");
    }
    const tSpan = WFW + 120;
    const trainX = WX0 - 90 + ((t*22) % tSpan);
    for(let c2=0; c2<3; c2++){
      const cx = Math.round(trainX + c2*26);
      D(cx, 99, 23, 8, "#2b2140"); D(cx+1, 100, 21, 6, "#4d6b8e");
      D(cx+1, 104, 21, 1, "#f2b857");
      for(let w2=0; w2<4; w2++) D(cx+3+w2*5, 101, 3, 3, "#ffe89e");
    }
    D(24, 104, 2, 30, "#2b2140"); D(22, 102, 6, 6, "#2b2140");
    D(23, 103, 4, 4, "#ffcf54");
    g.globalAlpha = 0.24 + 0.08*Math.sin(t*3); Cc(25, 105, 9, "#ffd97a"); g.globalAlpha = 1;
  } else if(th===3){
    D(x0, 102, fw, 14, "#4b96c9");
    D(x0, 102, fw, 2, "#8fd0f2");
    for(let i=0;i<14;i++){
      const sx = x0 + ((i*37 + Math.floor(t*4)) % fw);
      if(Math.sin(t*2.4+i)>0.3) D(sx, 106+(i%3)*3, 4, 1, "#d8f2ff");
    }
    for(let hx = Math.floor(x0/38)*38; hx < x0+fw+38; hx += 34){
      ell(g, hx, 124, 34, 16, "#65a366");
      ell(g, hx+16, 130, 30, 14, "#7cb868");
    }
  }
  // 3. Foreground hilltop or rooftop (from y≈130 down to H=320)
  if(th===0){
    D(x0, 134, fw, 186, "#1f1c3a");
    D(x0, 134, fw, 5, "#46426e"); D(x0, 134, fw, 1, "#6c689c");
    D(x0, 139, fw, 2, "#151229");
    D(x0, 125, fw, 1, "#3b3763");
    for(let rx = Math.floor(x0/24)*24; rx < x0+fw+24; rx += 24) D(rx, 125, 2, 9, "#3b3763");
    for(let ry=152; ry<H; ry+=20) D(x0, ry, fw, 1, "rgba(12,10,26,0.35)");
    D(24, 128, 7, 6, "#8c4b3b"); D(23, 127, 9, 2, "#a85d49");
    Cc(27, 124, 4, "#3b7a57"); Cc(29, 123, 3, "#549e6d");
    drawTitleCat(58, 134, true);
  } else {
    const gTop = th===2 ? "#3b5248" : th===4 ? "#436e54" : "#5ca35d";
    const gMid = th===2 ? "#2d403c" : th===4 ? "#325747" : "#4b8c52";
    const gDeep = th===2 ? "#1e2a30" : th===4 ? "#233d38" : "#376b45";
    for(let x = x0; x < x0+fw; x += 2){
      const curve = Math.round(Math.sin((x - 58)*0.014)*6 + Math.cos(x*0.008)*3);
      const hy = 132 + curve;
      D(x, hy, 2, 18, gTop);
      D(x, hy+16, 2, 26, gMid);
      D(x, hy+40, 2, H - hy, gDeep);
    }
    const fCol = th===2 ? "#3b2c38" : th===4 ? "#593c36" : "#8c6244";
    const fHi = th===2 ? "#5e4654" : th===4 ? "#855a4c" : "#b88a64";
    for(let fx = Math.floor(x0/18)*18; fx < x0+fw+18; fx += 18){
      const fy = 132 + Math.round(Math.sin((fx - 58)*0.014)*6 + Math.cos(fx*0.008)*3);
      D(fx, fy-9, 3, 11, fCol); D(fx, fy-9, 1, 10, fHi);
      D(fx+3, fy-6, 15, 2, fCol); D(fx+3, fy-6, 15, 1, fHi);
      D(fx+3, fy-2, 15, 2, fCol);
    }
    const fr = rng(505 + th*17);
    for(let i=0;i<60;i++){
      const fx = WX0 + Math.floor(fr()*WFW);
      const base = 134 + Math.round(Math.sin((fx - 58)*0.014)*6 + Math.cos(fx*0.008)*3);
      const fy = base + 3 + Math.floor(fr()*38);
      if(fx < x0-6 || fx > x0+fw+6) continue;
      if(th===3 && i%2===0){
        const sw = Math.round(Math.sin(t*2.4 + i)*1);
        D(fx, fy-7, 1, 8, "#3e7a42");
        D(fx-2+sw, fy-10, 5, 5, "#f7c93e"); D(fx-1+sw, fy-9, 3, 3, "#6b3f24");
      } else {
        const fcol = th===4 ? (i%2?"#ffe09c":"#ff9eb0") : (i%3===0?"#fff3a8":i%3===1?"#ffb5c8":"#ffffff");
        D(fx, fy, 2, 2, fcol);
      }
    }
    const catY = 132 + Math.round(Math.sin(0)*6 + Math.cos(58*0.008)*3);
    drawTitleCat(58, catY + 2, th===2);
    for(let i=0;i<22;i++){
      const px = WX0 + (((i*53 + t*(9 + (i%3)*3)) % WFW) + WFW) % WFW;
      if(px < x0-4 || px > x0+fw+4) continue;
      const py = 54 + ((i*19)%82) + Math.round(Math.sin(t*2.2 + i*1.5)*5);
      if(th===1){ D(Math.round(px), py, 2, 1, "#fff6f8"); }
      else if(th===3){ const fl=Math.sin(t*9+i)>0?1:0; D(Math.round(px), py, 2, 1+fl, i%2?"#ffe066":"#ffffff"); }
      else if(th===2 || th===4){
        g.globalAlpha = 0.4 + 0.45*Math.sin(t*3.2+i*2.1);
        D(Math.round(px), py, 2, 2, "#ffe699"); g.globalAlpha = 1;
      }
    }
  }
}
function renderInner(){
  // cutscenes and minigames build their own wide backdrops (full-width bands, repeating patterns); anything that does not sets no flag and gets the mirror fallback
  if(mode==="title"){ extDone=true; drawTitleScene(); return; }
  if(mode==="intro" && intro){ extDone=true; frameSfx=null; drawIntro(intro.t); applySfx(frameSfx); return; }
  if(mode==="travel" && travel){ extDone=true; drawTravel(); return; }
  if(mode==="cut" && cut){ extDone=true; drawCut(); return; }
  if(G){ extDone=!!G.wide; frameSfx=null; G.draw(); G.hud(); applySfx(mode==="play"?frameSfx:null); return; }
  applySfx(null);
  if(bg){ extDone=true; bg(); return; }
  const i=S.area, a=AREAS[i], q=S.quest[i];
  if(OX){ ctx.drawImage(extFor(i).canvas,-OX,0); extDone=true; } else ctx.drawImage(bgFor(i),0,0);
  animLayer(i);
  const ents=[];
  const bob = mode==="explore"||mode==="dialogue" ? Math.round(Math.sin(t*3)) : 0;
  ents.push({y:a.ny, draw:()=>{
    const nspr=SPR[a.npc];
    shadow(a.nx,a.ny,7);
    ctx.drawImage(nspr, Math.round(a.nx-nspr.width/2), Math.round(a.ny-nspr.height-bob));
  }});
  if(i===3 && q==="ready") [0,1,2].forEach(k=>{ const p=trail[Math.min(trail.length-1,(k+1)*12)]||P; ents.push({y:p.y, draw:()=>ctx.drawImage(SPR.duck,Math.round(p.x-4),Math.round(p.y-8+(Math.sin(t*8+k)>0?-1:0)))}); });
  if(i===3 && q==="done") [[-12,4],[12,3],[0,8]].forEach(([ox,oy],k)=>{ ents.push({y:a.ny+oy, draw:()=>ctx.drawImage(SPR.duck,a.nx+ox-4,a.ny+oy-8+(Math.sin(t*5+k)>0?-1:0))}); });
  if(i===4 && showSuah) ents.push({y:a.exit[1]+2, draw:()=>{ shadow(46,72,7); ctx.drawImage(SPR.suah,46-Math.round(SPR.suah.width/2),72-SPR.suah.height); }});
  if(OX) for(const sc of extFor(i).secrets) if(!(S.found&&S.found[sc.key])) ents.push({y:sc.y, draw:()=>drawSecret(sc)});
  ents.push({y:P.y, draw:()=>drawCatActor(ctx, P.x, P.y, P, false, Juice.getSquashY() < 0.93, true)});
  ents.sort((p,q2)=>p.y-q2.y).forEach(e=>e.draw());
  Juice.drawLighting(ctx, i, t);
  if(mode==="explore"){
    if(q==="new"||q==="ready") bubble(a.nx,a.ny-19,"!");
    else if(q==="active") bubble(a.nx,a.ny-19,"…");
    if(tut.step===0) tutChevrons(); else if(tut.step===3 && q==="new") tutArrow(a.nx,a.ny-35);
  }
  if(q==="done" && mode==="explore"){
    const e=a.exit, cx=Math.round(e[0]+e[2]/2);
    const pulse = 0.5 + 0.5*Math.sin(t*4.8);
    const bob = Math.round(Math.sin(t*4.5)*2.4);
    if(i===2){
      // Sleek rightward 3-tone shaded golden arrow for train door exit
      const ax = Math.round(cx - 2 + Math.sin(t*4.5)*2.4);
      const ay = Math.round(e[1]+e[3]/2);
      ctx.globalAlpha = 0.18 + 0.12*pulse; ell(ctx, ax-3, ay, 11, 8, "#ffe066"); ctx.globalAlpha = 1;
      R(ctx, ax-11, ay-3, 9, 7, "#2b2140");
      for(let k=0;k<6;k++){
        const h2 = 5-k;
        R(ctx, ax-3+k, ay-h2-1, 2, h2*2+3, "#2b2140");
      }
      R(ctx, ax-10, ay-2, 8, 5, "#e09a2b");
      R(ctx, ax-10, ay-2, 8, 3, "#ffd35c");
      R(ctx, ax-10, ay-2, 8, 1, "#fff8cc");
      for(let k=0;k<5;k++){
        const h2 = 4-k;
        R(ctx, ax-2+k, ay-h2, 1, h2*2+1, k>=3?"#fff8cc":k>=1?"#ffd35c":"#e09a2b");
      }
    } else {
      // North exit: never hide behind top HUD on phone/portrait screens!
      if(hudBottomGameY===0 && !$("hud").hidden && !stage.classList.contains("panels")) syncHudBottom();
      const minY = hudBottomGameY > 0 ? hudBottomGameY + 10 : 8;
      const ay = Math.max(e[1]+4, minY) + bob;
      ctx.globalAlpha = 0.18 + 0.12*pulse; ell(ctx, cx, ay+6, 10, 9, "#ffe066"); ctx.globalAlpha = 1;
      R(ctx, cx-3, ay+5, 7, 7, "#2b2140");
      for(let k=0;k<6;k++) R(ctx, cx-k-1, ay+k-1, k*2+3, 2, "#2b2140");
      R(ctx, cx-2, ay+5, 5, 6, "#e09a2b");
      R(ctx, cx-1, ay+5, 3, 5, "#ffd35c");
      for(let k=0;k<5;k++) R(ctx, cx-k, ay+k, k*2+1, 1, k<=1?"#fff8cc":k<=3?"#ffd35c":"#e09a2b");
    }
  }
  for(const p of parts){ ctx.globalAlpha=Math.max(0,p.life/.7); R(ctx,p.x,p.y,2,2,p.c); } ctx.globalAlpha=1;
  if(i===2){ ctx.globalAlpha=.14; R(ctx,-OX,0,VW,H,"#ff8a4a"); ctx.globalAlpha=1; }
  if(i===0){ ctx.globalAlpha=.12; R(ctx,-OX,0,VW,H,"#1a1440"); ctx.globalAlpha=1; }
  if(i===4 && (mode==="ending"||showSuah)){ ctx.globalAlpha=.18; R(ctx,-OX,0,VW,H,"#ff9a6a"); ctx.globalAlpha=1; }
}
let last=performance.now();
function frame(now){ const dt=Math.min(.05,(now-last)/1000); last=now; update(dt); render(); requestAnimationFrame(frame); }

/* ---------- sizing ---------- */
const app=$("app"), stage=$("stage");
// Desktop: framed 9:16 cartridge. Phone: stage fills the screen, the 9:16 canvas is letterboxed inside it,
// and --u is sized from the screen (UI needs ~560u of height), so text stays ~17px even on an iPhone mini.
let fullBleed=false;   // title + cutscenes: no side panels, the world uses the whole window width
/* Layout tween: fit() works out where everything should be; the window then eases from what is on screen to that target over LAYOUT_MS.
   The canvas keeps ONE internal width for the whole transition (no per-frame reallocation or extension-art rebuilds). Only its CSS scale,
   position and a clip-path change each frame: the world zooms uniformly, the clip opens from the 9:16 column to the full stage, and the
   side panels grow in from the edges over the same curve, so the world is always behind them and no background shows through. */
const LAYOUT_MS = 1200, LAYOUT_KEYS = ["w","h","s","pw","clipL","clipR","u"];   // u = the UI text/size unit: it eases with everything else, so text never jumps when the layout toggles
let curL = null, animFrom = null, animTo = null, animT0 = 0, animRaf = 0, hudWasShown = false, hudRosePending = false;
function layoutTarget(){
  const vw0 = Math.min(app.clientWidth || innerWidth, innerWidth);
  const vh0 = Math.min(app.clientHeight || innerHeight, innerHeight);
  const mobile = vw0<=600 || (matchMedia("(pointer:coarse)").matches && vw0<vh0);
  app.classList.toggle("mobile", mobile);
  stage.classList.toggle("full", mobile);
  const wantWide = document.documentElement.classList.contains("dm-wide") && !mobile && vw0 > vh0*9/16*1.15;
  const cs=getComputedStyle(app);
  const padL = parseFloat(cs.paddingLeft)||0, padR = parseFloat(cs.paddingRight)||0;
  const padT = parseFloat(cs.paddingTop)||0, padB = parseFloat(cs.paddingBottom)||0;
  // Match #stage's exact 8*u outer pixel frame so it sits flush with viewport edges (zero margin, zero clipping)
  const framePad = mobile ? 0 : Math.ceil((Math.min(vw0, vh0*9/16)/360)*8);
  const aw = Math.max(160, vw0 - padL - padR - framePad*2);
  const ah = Math.max(240, vh0 - padT - padB - framePad*2);
  let w, h;
  if(mobile||wantWide){ w=aw; h=ah; } else { h=ah; w=h*9/16; if(w>aw){ w=aw; h=w*16/9; } }
  w=Math.floor(w); h=Math.floor(h);
  const cw=Math.floor(Math.min(w, h*9/16));
  let s, pw=0, ox=0, panels=false, pwFull=0;
  if(wantWide){
    const sp=h/H;                                                       // scale of the panel layout
    pwFull=Math.floor(Math.min(cw*0.62,(w-340*sp)/2)); pw=pwFull; panels=!fullBleed && pw>=cw*0.42; if(!panels) pw=0;   // panels only if the world keeps >= ~340 game px
    s = sp*((fullBleed && mode!=="title") ? 1.15 : 1);                  // full-width scenes sit 15% closer; title stays 1:1 so window frame never crops
    const avail=w-2*pw; ox=Math.min(Math.floor((WIDE_MAX-W)/2), Math.max(0, Math.ceil((Math.ceil(avail/s)-W)/2)));
  } else if(mobile && w > cw){
    // Mobile viewport wider than 9:16 (e.g. mobile browser with address bar): extend world horizontally to fill edge-to-edge with no black bars
    s = h/H;
    ox = Math.min(Math.floor((WIDE_MAX-W)/2), Math.max(0, Math.ceil((Math.ceil(w/s)-W)/2)));
  } else {
    s=Math.floor(cw*16/9)/H;                                          // portrait: the 9:16 canvas, same scale as before
  }
  const u = mobile ? Math.min(w/360, h/560) : cw/360;
  const vw = W+2*Math.ceil(ox/8)*8;                                   // world width, quantized to 8px (ceil avoids 1-4px side gaps)
  const fillX = wantWide || (mobile && w > cw);
  const clipL = fillX ? 0 : (w-cw)/2, clipR = fillX ? w : (w+cw)/2;
  return {w, h, s, pw, u, clipL, clipR, vw, panels, pfinal:pwFull, wide:wantWide, mobile};
}
function applyLayout(v){
  curL = v;
  stage.style.width=v.w+"px"; stage.style.height=v.h+"px";
  const cssW=VW*v.s, cvH=H*v.s, left=(v.w-cssW)/2, top=(v.h-cvH)/2;
  cv.style.width=cssW+"px"; cv.style.height=cvH+"px";
  cv.style.left=left.toFixed(2)+"px"; cv.style.top=top.toFixed(2)+"px";
  const insL=Math.max(0, v.clipL-left), insR=Math.max(0, left+cssW-v.clipR);
  cv.style.clipPath=`inset(0px ${insR.toFixed(2)}px 0px ${insL.toFixed(2)}px)`;
  const cw=Math.min(v.w, v.h*9/16);
  stage.style.setProperty("--colw",cw+"px");   stage.style.setProperty("--panelw",v.pw+"px"); stage.style.setProperty("--hy", (v.hy||0).toFixed(4));
  stage.style.setProperty("--pfinal",v.pfinal+"px"); stage.style.setProperty("--pk", v.pfinal>0 ? Math.min(1, v.pw/v.pfinal).toFixed(4) : "1");
  stage.classList.toggle("panels", v.pw>0.5);
  stage.style.setProperty("--u", v.u+"px");
  syncHudBottom();
}
function stepLayout(now){
  const p=Math.min(1,(now-animT0)/LAYOUT_MS);
  // sine ease-in-out: gentle at both ends. The two movements overlap a little, so there is no stop between them.
  const half=x=>Math.min(1,Math.max(0,x)), ease=x=>-(Math.cos(Math.PI*half(x))-1)/2;
  const e=ease(p);
  // lp = progress of the frame (stage size, world zoom, clip, panels); hy = the top menu's height offset (0 in place, -1 above the edge)
  let lp=e, hy=0;
  if(animTo.panels && !animFrom.panels && animTo.hudRose){ lp=ease(half(p/.6)); hy=-(1-ease(half((p-.6)/.4))); }   // menu appearing from hidden: zoom and panels first, the menu drops in last
  else if(animTo.panels && !animFrom.panels){ hy=-ease(p/.45); lp=ease((p-.45)/.55); }         // opening: the top menu rises completely first, then the zoom and panels start
  else if(!animTo.panels && animFrom.panels){ lp=ease(p/.55); hy=-(1-ease((p-.55)/.45)); } // closing: the zoom and panels finish first, then the top menu drops in
  const v={wide:animTo.wide, mobile:animTo.mobile, panels:animTo.panels, hy,
    // the panels keep the wider of the two widths while they move, so their text never re-wraps (opening or closing)
    pfinal:p>=1 ? animTo.pfinal : Math.max(animFrom.pfinal, animTo.pfinal)};
  for(const k of LAYOUT_KEYS) v[k]=animFrom[k]+(animTo[k]-animFrom[k])*lp;
  if(p>=1 && VW!==animTo.vw){ setWorldWidth(animTo.vw); keepCatInWorld(); }   // settle on the final world width (no visible change: the clip hides the difference)
  applyLayout(v);
  animRaf = p<1 ? requestAnimationFrame(stepLayout) : 0;
}
function fit(instant){
  const T=layoutTarget();
  // the top menu was hidden (chapter card, intro...) and is only now appearing: frame first, then the menu drops in
  T.hudRose = hudRosePending; hudRosePending = false;
  app.classList.toggle("mobile",T.mobile); stage.classList.toggle("full",T.mobile); app.classList.toggle("wide",T.wide); stage.classList.toggle("wide",T.wide);
  if(!curL || instant===true){
    if(animRaf){ cancelAnimationFrame(animRaf); animRaf=0; }
    animTo=null; setWorldWidth(T.vw); applyLayout(T); return;
  }
  if(animTo && T.vw===animTo.vw && LAYOUT_KEYS.every(k=>Math.abs(T[k]-animTo[k])<(k==="u"?0.004:0.5))) return;   // same target as the running tween
  animFrom=curL; animTo=T; animT0=performance.now();
  setWorldWidth(Math.max(VW, T.vw));                                   // one canvas size for the whole transition
  if(!animRaf) animRaf=requestAnimationFrame(stepLayout);
}
const fitSmooth=()=>fit();
addEventListener("resize",fitSmooth); addEventListener("orientationchange",fitSmooth); if(window.visualViewport) visualViewport.addEventListener("resize",fitSmooth); if(typeof ResizeObserver==="function") new ResizeObserver(fitSmooth).observe(app); fit(true);

/* ---------- intro cutscene ---------- */
const INTRO_LEN=9;
let intro=null;
const introSky=(()=>{const c=document.createElement("canvas");c.width=W;c.height=H;const g=c.getContext("2d");
  ["#0e0c26","#151238","#1d184a","#27215c","#332b6b"].forEach((col,i)=>R(g,0,i*44,W,44,col));R(g,0,220,W,100,"#332b6b");
  const r=rng(42);
  for(let i=0;i<54;i++){const sx=Math.floor(r()*W),sy=Math.floor(r()*155);R(g,sx,sy,1,1,r()<.35?"#fff6a0":"#d6d0f5");if(i%11===0){R(g,sx-1,sy,3,1,"rgba(255,246,160,0.45)");R(g,sx,sy-1,1,3,"rgba(255,246,160,0.45)");}}
  // Glowing crescent moon with soft atmospheric halo
  g.globalAlpha=0.14; circ(g,140,40,22,"#ffe9a8"); g.globalAlpha=0.22; circ(g,140,40,14,"#fff4c2"); g.globalAlpha=1;
  circ(g,140,40,10,"#fff3c4"); circ(g,145,36,9,"#0e0c26");
  // Subtle night clouds drifting near moon
  g.globalAlpha=0.28; ell(g,46,64,22,5,"#3b336e"); ell(g,128,82,26,5,"#3b336e"); g.globalAlpha=1;
  return c;})();
const skyline=(()=>{const c=document.createElement("canvas");c.width=360;c.height=110;const g=c.getContext("2d");
  // Distant hazy silhouette layer for urban depth
  const rb=rng(31); let bx=0;
  while(bx<360){
    const bw=Math.min(360-bx,22+Math.floor(rb()*24)), bh=52+Math.floor(rb()*50);
    R(g,bx,110-bh,bw,bh,"#1e193d"); R(g,bx,110-bh,bw,2,"#2c2554");
    if(rb()<.45){ const ax=bx+Math.floor(bw/2); R(g,ax,110-bh-8,1,8,"#2c2554"); R(g,ax,110-bh-9,1,1,"#ff5964"); }
    bx+=bw+3;
  }
  // Foreground detailed city towers with roof parapets, AC/water towers, shaded walls & lit storefronts
  const r=rng(77); let x=0;
  while(x<360){
    const w=Math.min(360-x,20+Math.floor(r()*22)), h=36+Math.floor(r()*64), top=110-h;
    const alt=r()<.5, body=alt?"#29224f":"#352d63", hi=alt?"#3a326b":"#473e7d", sh=alt?"#1c1738":"#251f47";
    R(g,x,top,w,h,body);
    R(g,x,top,2,h,hi); R(g,x+w-2,top,2,h,sh); // left highlight & right shadow edge
    R(g,x-1,top,w+2,2,hi); // roof parapet cornice
    // Rooftop details: water tower, AC unit, or antenna
    const rt=r();
    if(rt<.28 && w>=24){ R(g,x+5,top-6,8,6,"#4a4173"); R(g,x+4,top-8,10,2,"#685e96"); R(g,x+6,top-1,1,2,"#251f47"); R(g,x+11,top-1,1,2,"#251f47"); }
    else if(rt<.58){ R(g,x+4,top-4,7,4,"#3e3866"); R(g,x+5,top-3,5,1,"#5d568c"); }
    else if(rt<.82){ const ax=x+Math.floor(w/2); R(g,ax,top-10,1,10,"#5e578a"); R(g,ax,top-11,1,1,"#ff6b6b"); }
    // Shaded multi-pane windows
    for(let wy=top+6;wy<96;wy+=8){
      for(let wx=x+4;wx<x+w-5;wx+=6){
        const wr=r();
        if(wr<.42){
          const wc=wr<.26?"#ffd36b":(wr<.35?"#ffeb99":"#8fe3ff");
          R(g,wx,wy,3,4,wc); R(g,wx,wy,3,1,"rgba(255,255,255,0.45)");
        } else if(wr<.62){
          R(g,wx,wy,3,4,"#1c1738");
        }
      }
    }
    // Warm lit ground-floor shopfront strip & awning
    if(w>=22 && r()<.65){
      const aw=r()<.5?"#b84a5a":"#3b8a82";
      R(g,x+3,99,w-6,3,aw); R(g,x+3,99,w-6,1,"rgba(255,255,255,0.28)");
      R(g,x+4,102,w-8,8,"#ffcf75"); R(g,x+4,102,w-8,2,"#fff0b8");
      R(g,x+Math.floor(w/2),102,1,8,sh);
    }
    x+=w+2;
  }
  return c;})();
function zz(x,y,a){ctx.globalAlpha=a;R(ctx,x,y,3,1,"#cfc9ee");R(ctx,x+1,y+1,1,1,"#cfc9ee");R(ctx,x,y+2,3,1,"#cfc9ee");ctx.globalAlpha=1;}
function drawTruck(x,y){
  x=Math.round(x); y=Math.round(y);
  const g=ctx;
  // Soft ground shadow beneath chassis
  ell(g,x+35,y+1,38,4,"rgba(10,8,22,0.42)");
  // Smooth volumetric headlight beam cone (no blocky rectangles)
  if(typeof g.moveTo==="function"){
    g.save();
    const grad=g.createLinearGradient(x+70,y-14,x+124,y-14);
    grad.addColorStop(0,"rgba(255,244,176,0.34)");
    grad.addColorStop(0.55,"rgba(255,236,156,0.14)");
    grad.addColorStop(1,"rgba(255,236,156,0.0)");
    g.fillStyle=grad;
    g.beginPath();
    g.moveTo(x+69,y-16); g.lineTo(x+124,y-24); g.lineTo(x+124,y-3); g.lineTo(x+69,y-10);
    g.closePath(); g.fill();
    g.restore();
  }
  // Stacked moving boxes on left & right of the cat's box (outlined kraft cardboard + tape + label)
  R(g,x+1,y-40,14,11,"#59381d"); R(g,x+2,y-39,12,9,"#cf9b61"); R(g,x+2,y-39,12,2,"#edd09e"); R(g,x+7,y-39,2,9,"#9e6e3c"); R(g,x+3,y-35,3,2,"#fff4dc");
  R(g,x+31,y-38,14,9,"#59381d"); R(g,x+32,y-37,12,7,"#bf8c54"); R(g,x+32,y-37,12,2,"#e0bd86"); R(g,x+37,y-37,2,7,"#8c5e30"); R(g,x+40,y-34,3,2,"#fff4dc");
  // Cargo bed: crisp dark pixel outline + 3-tone ribbed blue body + silver latches + rear reflector & taillight
  R(g,x-1,y-31,48,23,"#19142b");
  R(g,x,y-30,46,21,"#3a7bd1"); R(g,x,y-30,46,2,"#7bb8f7"); R(g,x,y-28,46,1,"#5295e8");
  R(g,x,y-13,46,4,"#244d8f"); R(g,x,y-14,46,1,"#1d3e75");
  for(let k=x+6;k<x+44;k+=8){ R(g,k,y-26,1,12,"#265399"); R(g,k+1,y-26,1,12,"#5c9df0"); R(g,k,y-29,2,1,"#d8e6f5"); }
  // Rear taillight + amber blinker + red/white safety strip
  R(g,x,y-18,2,4,"#ff5263"); R(g,x,y-14,2,2,"#ffb84d");
  R(g,x+3,y-12,5,2,"#f5f2eb"); R(g,x+5,y-12,2,2,"#e04848");
  // Sculpted cab with sloped windshield nose, roof marker light, side mirror & radiator grille
  R(g,x+46,y-31,19,2,"#19142b"); // cab roof outline
  R(g,x+46,y-29,22,4,"#19142b"); // upper windshield outline
  R(g,x+46,y-25,24,17,"#19142b"); // lower cab nose outline
  R(g,x+47,y-30,17,2,"#7bb8f7"); // cab roof highlight
  R(g,x+47,y-28,20,4,"#4a8fe6"); // upper cab body
  R(g,x+47,y-24,22,15,"#4a8fe6"); // lower cab body
  R(g,x+47,y-13,22,4,"#2959a3"); // cab rocker panel shade
  R(g,x+54,y-32,4,2,"#ffcf3d"); // amber roof marker light
  // Sloped windshield + side cabin window with glass glint & driver silhouette
  R(g,x+51,y-26,14,9,"#1e2a4a"); R(g,x+52,y-25,12,7,"#82cef7"); R(g,x+52,y-25,12,2,"#c7eeff");
  R(g,x+54,y-22,4,4,"#2e3c5e"); // cozy driver head/shoulder silhouette
  R(g,x+60,y-25,2,6,"#e6f8ff"); // diagonal glass shine
  // Wing side mirror on stalk + door seam + chrome handle
  R(g,x+65,y-23,3,1,"#19142b"); R(g,x+67,y-25,2,5,"#19142b"); R(g,x+68,y-24,1,3,"#9ea8c4");
  R(g,x+50,y-26,1,15,"#244d8f"); R(g,x+52,y-15,3,1,"#e0ecfa");
  // Front radiator grille, glowing headlight, turn signal & metallic front bumper
  R(g,x+66,y-17,3,2,"#ff9f43"); // amber turn signal
  R(g,x+66,y-15,3,4,"#fff6a0"); R(g,x+68,y-14,1,2,"#ffffff"); // bright headlight
  R(g,x+62,y-15,3,4,"#232c45"); R(g,x+62,y-14,3,1,"#6c7899"); R(g,x+62,y-12,3,1,"#6c7899"); // side vent
  R(g,x+68,y-11,4,3,"#241d38"); R(g,x+68,y-10,3,2,"#b8c2db"); R(g,x+68,y-10,3,1,"#e6eefc"); // chrome front bumper
  // Dark undercarriage rail + mudflaps
  R(g,x-1,y-9,70,3,"#1b1630"); R(g,x+1,y-7,2,3,"#1b1630");
  // Wheel arches & 3 animated spinning wheels with alloy rims
  const spn=Math.sin(t*28)>0;
  [10,33,57].forEach(o=>{
    R(g,x+o-6,y-9,12,3,"#110d20"); // wheel well cutout
    circ(g,x+o,y-4,5,"#141024");
    circ(g,x+o,y-4,3,"#59537d");
    circ(g,x+o,y-4,2,"#a6a0cc");
    if(spn){ R(g,x+o-1,y-4,3,1,"#f0ecff"); R(g,x+o,y-5,1,3,"#f0ecff"); }
    else { R(g,x+o-1,y-5,1,1,"#f0ecff"); R(g,x+o+1,y-3,1,1,"#f0ecff"); }
  });
}
function drawIntro(tt){
  const g=ctx, s=Math.min(tt,4.2)*60, ground=262;
  g.save();
  if(tt>3&&tt<3.45){g.translate(Math.round(Math.random()*4-2),Math.round(Math.random()*4-2));}
  if(OX){
    ["#0e0c26","#151238","#1d184a","#27215c","#332b6b"].forEach((col,i)=>R(g,-OX,i*44,VW,44,col)); R(g,-OX,220,VW,100,"#332b6b");
    const sr=rng(43); for(let i=0;i<54*VW/W;i++){const sx=-OX+Math.floor(sr()*VW),sy=Math.floor(sr()*155);R(g,sx,sy,1,1,sr()<.35?"#fff6a0":"#d6d0f5");}
    g.globalAlpha=0.22; ell(g,-48,74,24,5,"#3b336e"); ell(g,232,68,26,5,"#3b336e"); g.globalAlpha=1;
  }
  g.drawImage(introSky,0,0);
  loop(skyline,s*.45,112);
  // Asphalt road with yellow shoulder line & dashed lane divider + staggered stone sidewalk
  R(g,-OX,220,VW,2,"#786fb5"); R(g,-OX,222,VW,40,"#221f3a"); R(g,-OX,223,VW,1,"#322d52");
  R(g,-OX,262,VW,2,"#786fb5"); R(g,-OX,264,VW,56,"#393363");
  for(let x=-(s%24)-24*Math.ceil(OX/24);x<W+OX;x+=24) R(g,x,241,12,2,"#d9c87a");
  for(let row=0;row<4;row++){
    const py=264+row*14; R(g,-OX,py+13,VW,1,"#2f2954");
    const sh=(row&1)*12;
    for(let x=-((s+sh)%24)-24*Math.ceil(OX/24);x<W+OX;x+=24) R(g,x,py,1,14,"#2f2954");
  }
  // Ornate scrolling streetlamps with warm conical pools on asphalt
  for(let x=60-(s%110)-110*Math.ceil(OX/110);x<W+OX+20;x+=110){
    g.globalAlpha=.14; ell(g,x+1,226,22,5,"#ffe9a8"); circ(g,x+1,172,18,"#ffe9a8");
    g.globalAlpha=.22; circ(g,x+1,172,9,"#fff6c8"); g.globalAlpha=1;
    R(g,x-2,217,6,3,"#423b66"); R(g,x,172,2,46,"#7870a8"); R(g,x,172,1,46,"#a8a0d4");
    R(g,x-4,167,10,6,"#2b2542"); R(g,x-3,168,8,4,"#ffd066"); R(g,x-2,168,6,3,"#fff6c4");
    R(g,x-5,165,12,2,"#423b66");
  }
  // truck
  const leaving=tt>4.2, tx=leaving?40+(tt-4.2)*60+(tt-4.2)*(tt-4.2)*40:40;
  let ty=ground-6+(Math.sin(tt*22)>0?0:1); if(tt>3&&tt<3.3) ty-=Math.round(Math.sin((tt-3)/.3*Math.PI)*6);
  for(let k=0;k<3;k++){const ph=(tt*1.6+k/3)%1;g.globalAlpha=.4*(1-ph);circ(g,Math.round(tx-4-ph*24),Math.round(ty-8-ph*8),1+Math.round(ph*3),"#8a83b8");}g.globalAlpha=1;
  if(tt<3.1){ // sleepy cat peeking from the box
    g.drawImage(SPR.catSleep,0,0,SPR.catSleep.width,Math.round(SPR.catSleep.height*0.6),tx+13,ty-52,20,13);
    R(g,tx+14,ty-40,18,10,"#d9a86c");R(g,tx+14,ty-40,18,2,"#f0c890");R(g,tx+22,ty-40,2,10,"#b98a52");
    if(tt>.4&&tt<2.9){for(let k=0;k<2;k++){const ph=((tt-.4)*.7+k*.5)%1;zz(Math.round(tx+30+ph*8),Math.round(ty-50-ph*16),1-ph);}}
  } else {
    R(g,tx+14,ty-40,18,10,"#d9a86c");R(g,tx+14,ty-40,18,2,"#f0c890");R(g,tx+22,ty-40,2,10,"#b98a52");
  }
  drawTruck(tx,ty);
  // lid flaps
  if(tt>3.05&&tt<4.4){const d=tt-3.05;[[-1,0],[1,1]].forEach(([dir,k])=>{const lx=40+22+dir*(8+d*18)-d*30,ly=ground-46-60*d+130*d*d;if(ly<H){g.save();g.translate(lx,ly);g.rotate(dir*d*7);R(g,-4,-1,8,2,"#f0c890");g.restore();}});}
  // flying / landed cat
  if(tt>=3.1){
    const d=tt-3.1, x0=62, y0=ground-52;
    let cx=x0-22*d, cy=y0-70*d+120*d*d, ang=d*9, sq=1;
    const landT=1.046;
    if(d>=landT){cx=x0-22*landT;cy=ground+6;ang=0;const a=d-landT;sq=a<.15?.7:a<.25?1.12:1;}
    // after landing: wander toward the middle, then sniff
    let hop=0, sprKey=(tt>5&&tt<5.9&&Math.sin(tt*14)>0)?"cat2":"cat";
    if(tt>5&&tt<5.9){const k=(tt-5)/.9;cx=cx+(78-cx)*k;hop=Math.abs(Math.sin(tt*12))*2;}
    else if(tt>=5.9){cx=78;}
    if(tt>6.9&&tt<8.4)hop=Math.sin(tt*16)>0?1:0;
    g.globalAlpha=.28;ell(g,Math.round(cx),ground+8,6,2,"#140f28");g.globalAlpha=1;
    g.save();g.translate(Math.round(cx),Math.round(cy-8-hop));g.rotate(ang);g.scale(1,sq);if(d>=landT)catTail(g,false,tt>5&&tt<5.9,false,0,8);g.drawImage(SPR[sprKey],-8,-8+(sq<1?3:0));g.restore();
    if(tt>6&&tt<7.3)bubbleAt(Math.round(cx),Math.round(cy-18),"?");
    if(tt>6.4){ // sea scent wisps drift in from the right
      for(let k=0;k<7;k++){const ph=((tt-6.4)*.45+k/7)%1, wx=W+OX+10-ph*(W+OX-cx+20), wy=ground-14+Math.sin(ph*10+k)*6;
        g.globalAlpha=Math.min(1,(tt-6.4)*1.5)*(.35+.4*Math.sin(ph*Math.PI));R(g,Math.round(wx),Math.round(wy),2,2,k%2?"#7fe3d6":"#bff3ee");}
      g.globalAlpha=1;
    }
  }
  g.restore();
  if(tt<0.35){g.globalAlpha=1-tt/0.35;R(g,-OX,0,VW,H,"#0d0b1a");g.globalAlpha=1;}
  if(tt>INTRO_LEN-.7){g.globalAlpha=Math.min(1,(tt-(INTRO_LEN-.7))/.6);R(g,-OX,0,VW,H,"#0d0b1a");g.globalAlpha=1;}
  // sound words
  const sfx = tt>3&&tt<3.9?["덜컹!","big","52%"]: tt>4.2&&tt<4.9?["털썩","small","70%"]: tt>6.9&&tt<8.5?["킁킁… 바다 냄새?","whisper","62%"]:null;
  if(sfx) frameSfx=sfx;
}
function bubbleAt(x,y,ch){ bubble(x,y,ch||"?"); }
function playIntro(){ return new Promise(res=>{ intro={t:0,res}; mode="intro"; $("skipBtn").hidden=false; }); }
function endIntro(){ if(!intro) return; const r=intro.res; intro=null; $("skipBtn").hidden=true; const el=$("sfx"); el.textContent=""; el.className=""; el.dataset.k=""; r(); }
$("skipBtn").onclick=()=>skipScene();
function skipScene(){ if(mode==="intro") endIntro(); else if(mode==="cut") endCut(); else if(mode==="travel" && travel){ if(travel.phase==="pre") enterChoose(); else if(travel.phase==="branch") endTravel(); } }

/* ---------- travel cutscenes between chapters ---------- */
const GY=240;
const D=(x,y,w,h,c)=>R(ctx,x,y,w,h,c), Cc=(x,y,r,c)=>circ(ctx,Math.round(x),Math.round(y),r,c);
const seg=(tt,a,b)=>Math.max(0,Math.min(1,(tt-a)/(b-a))), inn=(tt,a,b)=>tt>=a&&tt<b, arc=k=>Math.sin(k*Math.PI);
const SKY={dawn:["#2a2150","#3a2a63","#5a3a75","#8a4f7d","#c9727d"],day:["#6fc0ee","#82caf2","#98d4f5","#b0def7","#cbe9f9"],
  dusk:["#3a2f6a","#5e3a7a","#9a4f7a","#d26e6a","#f0a05a"],morn:["#8fd0f2","#a4daf5","#bae3f7","#d0ecf8","#e8f6f6"],night:["#0f0d24","#141233","#1a1740","#211d4b","#29245a"]};
function puffCloud(x,y,sc,hi,mid,lo){
  const s=sc||1, r1=Math.round(7*s), r2=Math.round(5*s), r3=Math.round(4*s);
  x=Math.round(x); y=Math.round(y);
  // Soft flat cloud base + 3 sculpted overlapping puffs
  D(x-r1-r3, y+1, (r1+r3)*2+Math.round(4*s), Math.max(2,Math.round(3*s)), lo);
  Cc(x-r1, y, r3, lo); Cc(x, y-Math.round(2*s), r1, lo); Cc(x+r1+Math.round(2*s), y, r2, lo);
  Cc(x-r1, y-1, r3, mid); Cc(x, y-Math.round(3*s), r1, mid); Cc(x+r1+Math.round(2*s), y-1, r2, mid);
  Cc(x-Math.round(2*s), y-Math.round(4*s), Math.max(2,r1-2), hi); Cc(x+r1, y-Math.round(2*s), Math.max(2,r2-2), hi);
}
function skyB(c){
  if(typeof ctx.moveTo==="function"){
    const grd=ctx.createLinearGradient(0,0,0,240);
    c.forEach((col,i)=>grd.addColorStop(i/(c.length-1),col));
    ctx.fillStyle=grd; ctx.fillRect(-OX,0,VW,240);
  } else {
    c.forEach((col,i)=>{
      D(-OX,i*48,VW,48,col);
      if(i>0){
        ctx.globalAlpha=0.35; D(-OX,i*48-4,VW,4,col);
        ctx.globalAlpha=0.18; D(-OX,i*48-8,VW,4,col);
        ctx.globalAlpha=1;
      }
    });
  }
  const isNight=c===SKY.night, isDawn=c===SKY.dawn, isDusk=c===SKY.dusk;
  if(isNight || isDawn || isDusk){
    const sr=rng(isNight?51:isDawn?61:71), cnt=isNight?38:18;
    for(let i=0;i<cnt;i++){
      const sx=-OX+Math.floor(sr()*VW), sy=6+Math.floor(sr()*(isNight?136:84));
      const tw=Math.sin(t*2.6+i*1.7);
      if(tw>-0.25){
        ctx.globalAlpha=isNight?0.9:0.65;
        D(sx,sy,1,1,i%3?"#fff4cc":"#d2dcff");
        if(i%9===0 && tw>0.4){ D(sx-1,sy,3,1,"rgba(255,244,204,0.45)"); D(sx,sy-1,1,3,"rgba(255,244,204,0.45)"); }
      }
    }
    ctx.globalAlpha=1;
  }
  if(isDawn){
    // Soft crescent moon & sculpted pastel pink-gold dawn clouds
    if(typeof ctx.moveTo==="function"){
      const mr=ctx.createRadialGradient(36,42,4,36,42,20);
      mr.addColorStop(0,"rgba(255,232,185,0.28)"); mr.addColorStop(1,"rgba(255,232,185,0)");
      ctx.fillStyle=mr; ctx.fillRect(16,22,40,40);
    }
    Cc(36,42,7,"#fff2cc"); Cc(39,39,6,c[0]);
    const drift=(t*2.8)%VW;
    [[-64,104,1.1],[48,92,0.9],[152,108,1.2],[252,96,1.0]].forEach(([bx,by,sc])=>{
      const cx=((bx+drift+OX)%VW)-OX;
      ctx.globalAlpha=0.58; puffCloud(cx,by,sc,"#ffd4b8","#e69796","#a6637a");
    });
    ctx.globalAlpha=1;
  } else if(isDusk){
    const drift=(t*3.5)%VW;
    [[-56,92,1.1],[58,80,1.25],[162,96,0.95],[260,86,1.15]].forEach(([bx,by,sc])=>{
      const cx=((bx+drift+OX)%VW)-OX;
      ctx.globalAlpha=0.62; puffCloud(cx,by,sc,"#ffd99e","#eb9278","#9e536d");
    });
    ctx.globalAlpha=1;
  } else if(c===SKY.day || c===SKY.morn){
    // Sculpted fluffy daytime clouds drifting gently
    const drift=(t*3.2)%VW;
    [[-48,60,1.15],[86,48,0.95],[196,64,1.2],[286,52,0.9]].forEach(([bx,by,sc])=>{
      const cx=((bx+drift+OX)%VW)-OX;
      ctx.globalAlpha=0.55; puffCloud(cx,by,sc,"#ffffff","#eef7ff","#c6e0f5");
    });
    ctx.globalAlpha=1;
  }
}
function mkLayer(w,h,fn){const c=document.createElement("canvas");c.width=w;c.height=h;fn(c.getContext("2d"),w,h);return c;}
function loop(img,off,y){const w=img.width,o=Math.round(((off%w)+w)%w);for(let x=-o-Math.ceil(OX/w)*w;x<W+OX;x+=w)ctx.drawImage(img,x,y);}
const LY={
  far:mkLayer(360,60,(g,w,h)=>{
    // Two-layered hazy distant mountain range with sunlit ridges
    for(let x=0;x<w;x++){
      const v1=Math.round(34+12*Math.sin(x/w*Math.PI*2+0.6)+6*Math.sin(x/w*Math.PI*6));
      R(g,x,h-v1,1,v1,"#a8cee0"); R(g,x,h-v1,1,2,"#cbe4f0");
      const v2=Math.round(22+9*Math.sin(x/w*Math.PI*4+2.1)+4*Math.sin(x/w*Math.PI*10));
      R(g,x,h-v2,1,v2,"#7faec9"); R(g,x,h-v2,1,2,"#99c4db");
    }
  }),
  hills:mkLayer(360,60,(g,w,h)=>{
    for(let x=0;x<w;x++){
      const v=Math.round(28+10*Math.sin(x/w*Math.PI*4)+5*Math.sin(x/w*Math.PI*12));
      R(g,x,h-v,1,v,"#5fa85c"); R(g,x,h-v,1,3,"#85cf7c");
      const v2=Math.round(16+6*Math.sin(x/w*Math.PI*6+1.4));
      R(g,x,h-v2,1,v2,"#73bd6a"); R(g,x,h-v2,1,2,"#9ae08f");
    }
    // Distant tiny hillside cottages & hedgerow dots
    [52,188,304].forEach(cx=>{ R(g,cx,h-26,10,7,"#f2e8d5"); R(g,cx-1,h-29,12,3,"#d45b4a"); R(g,cx+4,h-23,2,4,"#6e4a32"); });
  }),
  trees:mkLayer(360,54,(g,w,h)=>{
    // Soft hedge base + varied oaks and tall cypresses with 3-tone foliage
    const r=rng(3);
    for(let x=0;x<w;x+=10){ circ(g,x,h-4,7,"#387a46"); circ(g,x-1,h-6,4,"#4f9959"); }
    for(let x=14;x<w-14;x+=22+Math.floor(r()*12)){
      if(r()<.3){
        // Tall slender cypress
        R(g,x-1,h-12,3,12,"#6b4528");
        ell(g,x,h-26,6,14,"#2e6e40"); ell(g,x-1,h-28,4,10,"#448f52"); ell(g,x-2,h-31,2,5,"#67b86e");
      } else {
        // Lush round oak tree
        R(g,x-2,h-16,4,16,"#6b4528"); R(g,x-1,h-16,1,16,"#8c5e3a");
        circ(g,x,h-24,11,"#2f7842"); circ(g,x-1,h-26,9,"#469952"); circ(g,x-4,h-29,5,"#6ec26b");
      }
    }
  }),
  field:mkLayer(360,64,(g,w,h)=>{
    for(let x=0;x<w;x++){
      const v=Math.round(28+9*Math.sin(x/w*Math.PI*4+2)+4*Math.sin(x/w*Math.PI*12));
      R(g,x,h-v,1,v,"#79ba4e"); R(g,x,h-v,1,3,"#9cd968");
      const v2=Math.round(16+5*Math.sin(x/w*Math.PI*6+0.5));
      R(g,x,h-v2,1,v2,"#8cc95a");
    }
    // Detailed pixel sunflowers with green stems, golden petals & brown centers
    const r=rng(6);
    for(let i=0;i<78;i++){
      const fx=Math.floor(r()*w), fy=h-5-Math.floor(r()*22);
      R(g,fx+1,fy+3,1,4,"#4b8532");
      R(g,fx,fy,3,3,"#ffcf3d"); R(g,fx+1,fy+1,1,1,"#7a4620");
    }
  }),
};
function catSide(x,y,dir,walk,spd,sy){
  const isAir = sy!=null && (sy - y) > 2;
  const bounce = (!isAir && walk && Math.sin(t*(spd||9)*2)>0) ? 1 : 0;
  ctx.globalAlpha=.28*catShadow(); ell(ctx,Math.round(x),Math.round(sy==null?y:sy),Math.max(6,8-Math.round((sy==null?0:sy-y)*0.15)),2,"#140f28"); ctx.globalAlpha=1;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y - bounce));
  if(dir<0) ctx.scale(-1, 1);
  const fr = walk && Math.sin(t*(spd||9))>0;
  const spr = isAir ? SPR.catSideJump : (fr ? SPR.catSideB : SPR.catSide);
  catTail(ctx, false, walk||isAir, !!(walk||isAir), 0);
  drawCatLean(ctx, spr, -8, -16, isAir ? 2 : (walk ? 1.4+Math.sin(t*(spd||9)*2)*0.6 : 0.6), 1);
  ctx.restore();
}
function catFront(x,y,key,moving){ctx.globalAlpha=.28*catShadow();ell(ctx,Math.round(x),Math.round(y),6,2,"#140f28");ctx.globalAlpha=1;
  if(key==="catBack"){ ctx.save(); ctx.translate(Math.round(x),Math.round(y)); drawBackCat(ctx,SPR.catBackNT,true,false,0,0,0,0,false); ctx.restore(); }
  else if(key&&key!=="cat") ctx.drawImage(SPR[key],Math.round(x-8),Math.round(y-16));
  else {   // same living cat as in the game: swaying tail, breathing head, waddle when moving
    const mv=!!moving, ph=t*9, lean=mv?Math.sin(ph):0, fr=mv&&Math.sin(ph)>0, breath=!mv&&Math.sin(t*2.4)>.55, lift=mv&&Math.abs(Math.sin(ph))>.45?1:0;
    ctx.save(); ctx.translate(Math.round(x),Math.round(y-lift));
    catTail(ctx,false,mv,false,0);
    drawCatLean(ctx,fr?SPR.cat2:SPR.cat,-8,-16,lean,0,breath?1:0);
    ctx.restore();
  }}
function street(sc){
  // Raised granite curb + staggered multi-tone sidewalk pavers + storm grate accents
  D(-OX,GY,VW,80,"#36305e");
  D(-OX,GY-2,VW,3,"#7b72b5"); D(-OX,GY+1,VW,2,"#534b85"); D(-OX,GY+3,VW,1,"#262145");
  for(let x=-(sc%20)-20*Math.ceil(OX/20);x<W+OX;x+=20) D(x,GY-2,1,5,"#4a4378");
  const tileW = 28, tileH = 14;
  for(let row = 0; row < 5; row++){
    const y = GY + 4 + row * tileH;
    D(-OX, y + tileH - 1, VW, 1, "#2a254d");
    const shift = (row % 2) * (tileW / 2);
    const startX = -((sc + shift) % tileW) - tileW * Math.ceil(OX / tileW);
    for(let x = startX; x < W + OX; x += tileW){
      const hsh = Math.abs((Math.round(x + sc) * 7 + row * 13)) & 7;
      if(hsh === 1) D(x + 1, y, tileW - 2, tileH - 1, "#3d376b");
      else if(hsh === 4) D(x + 1, y, tileW - 2, tileH - 1, "#302b54");
      D(x, y, 1, tileH - 1, "#2a254d");
      if(hsh === 0) D(x + 4, y + 3, 3, 1, "#4e4782");
    }
  }
}
function park(sc){
  D(-OX,GY,VW,80,"#79c462"); D(-OX,GY+14,VW,66,"#6db557"); D(-OX,GY+44,VW,36,"#61a64c");
  // Sunlit stone-edged sandy park path
  D(-OX,GY-1,VW,9,"#f2dfa8"); D(-OX,GY-1,VW,2,"#fff0c7"); D(-OX,GY+7,VW,2,"#c9ae71");
  for(let x=-(sc%24)-24*Math.ceil(OX/24);x<W+OX;x+=24){
    D(x,GY+2,5,1,"#d9bd80"); D(x+12,GY+4,3,1,"#c7ab6f");
  }
  // Organic world-hashed grass tufts & wildflower clusters (no rigid wallpaper rows!)
  const i0=Math.floor((sc-OX)/18)-1, i1=Math.ceil((sc+W+OX)/18)+1;
  for(let bi=i0;bi<=i1;bi++){
    const h=Math.abs((bi*73856093)^(bi*19349663));
    const gx=Math.round(bi*18-sc)+(h%11), gy=GY+12+((h>>>4)%54);
    D(gx,gy,2,2,"#539941"); D(gx+2,gy-1,1,2,"#8fd973");
    if((h%7)===0){ D(gx+4,gy+1,3,3,"#ff9fc0"); D(gx+5,gy+2,1,1,"#fff3a0"); }
    else if((h%9)===0){ D(gx-3,gy+3,3,3,"#ffffff"); D(gx-2,gy+4,1,1,"#ffcf3d"); }
  }
}
function country(sc){
  D(-OX,GY,VW,80,"#99cc62"); D(-OX,GY+14,VW,66,"#8bbf54"); D(-OX,GY+44,VW,36,"#7eb048");
  // Rustic dirt lane with pebbles & grass verge
  D(-OX,GY-1,VW,8,"#deb680"); D(-OX,GY-1,VW,2,"#f0cca0"); D(-OX,GY+6,VW,2,"#ba9059");
  for(let x=-(sc%18)-18*Math.ceil(OX/18);x<W+OX;x+=18){
    D(x,GY+1,4,1,"#c49a62"); D(x+9,GY+3,3,1,"#b0854d");
  }
  // Organic scattered countryside wildflowers & grass tufts (no rigid grid rows!)
  const i0=Math.floor((sc-OX)/16)-1, i1=Math.ceil((sc+W+OX)/16)+1;
  for(let bi=i0;bi<=i1;bi++){
    const h=Math.abs((bi*83492791)^(bi*2971215073));
    const gx=Math.round(bi*16-sc)+(h%11), gy=GY+11+((h>>>4)%56);
    if((h%5)===0){ D(gx,gy,3,3,"#ff9fc0"); D(gx+1,gy+1,1,1,"#fff3a0"); }
    else if((h%6)===0){ D(gx,gy,3,3,"#ffffff"); D(gx+1,gy+1,1,1,"#ffcf3d"); }
    else if((h%4)===0){ D(gx,gy,2,2,"#6da33b"); D(gx+2,gy-1,1,2,"#a8de6f"); }
  }
}
function lamp(x){
  ctx.globalAlpha=.12; ell(ctx,x+1,GY+2,18,5,"#ffe9a8"); Cc(x+1,171,16,"#ffe9a8");
  ctx.globalAlpha=.18; Cc(x+1,171,8,"#fff6c8"); ctx.globalAlpha=1;
  D(x-3,GY-3,8,3,"#322c4d"); D(x-2,GY-6,6,3,"#524b78");
  D(x,176,2,GY-182,"#686196"); D(x,176,1,GY-182,"#9e97cc");
  D(x-1,206,4,2,"#7f78b0");
  D(x-4,167,10,8,"#2b2542"); D(x-3,168,8,6,"#ffd066"); D(x-2,168,6,5,"#fff6c4");
  D(x-1,168,1,6,"rgba(42,35,66,0.35)"); D(x+2,168,1,6,"rgba(42,35,66,0.35)");
  D(x-5,165,12,2,"#3d375c"); D(x-3,163,8,2,"#5c5587"); D(x,161,2,2,"#8a83b8");
}
function signpost(x){
  ell(ctx,x+1,GY+1,6,2,"rgba(20,16,32,0.24)");
  D(x-1,190,4,50,"#6e4724"); D(x,190,2,50,"#9c6b3b");
  D(x-13,191,26,9,"#1e7d75"); D(x-12,192,24,7,"#2bb3a8"); D(x-12,192,24,1,"#66e3d8");
  D(x-8,195,13,2,"#ffffff"); D(x+5,194,1,4,"#ffffff"); D(x+6,195,1,2,"#ffffff");
  D(x-13,203,26,9,"#a85920"); D(x-12,204,24,7,"#e0823a"); D(x-12,204,24,1,"#ffae66");
  D(x-2,206,2,4,"#ffffff"); D(x-3,207,4,1,"#ffffff"); D(x-4,208,6,1,"#ffffff");
}
function can(x,lid){
  ell(ctx,x,GY+1,9,2,"rgba(20,16,32,0.24)");
  D(x-7,GY-18,14,18,"#6c788f"); D(x-6,GY-18,10,18,"#8592ab"); D(x-5,GY-18,2,18,"#b2bed6");
  D(x-7,GY-12,14,1,"#525d73"); D(x-7,GY-6,14,1,"#525d73");
  if(lid){ D(x-8,GY-20,16,3,"#9aa6bb"); D(x-8,GY-20,16,1,"#c6d0e3"); D(x-3,GY-22,6,2,"#7d8aa0"); }
}
function carTop(x,y,c,dir){ drawCar(x,y,{w:30,h:14,k:"car",col:c},dir); }
function cloud(x,y){
  Cc(x,y+1,6,"#dce8f5"); Cc(x+7,y+2,5,"#dce8f5"); Cc(x-7,y+3,4,"#dce8f5"); D(x-11,y+3,24,4,"#dce8f5");
  Cc(x,y,6,"#ffffff"); Cc(x+7,y+1,5,"#ffffff"); Cc(x-7,y+2,4,"#ffffff"); D(x-11,y+2,24,3,"#ffffff");
}
function busStop(x){
  ell(ctx,x+1,GY+1,6,2,"rgba(20,16,32,0.22)");
  D(x-1,198,4,42,"#5c5580"); D(x,198,2,42,"#8a83b8");
  D(x-7,188,16,12,"#244e8a"); D(x-6,189,14,10,"#3d7fd6"); D(x-6,189,14,2,"#73b4fa");
  D(x-4,193,10,2,"#ffffff"); D(x-4,196,6,1,"#ffe066");
}
function bus(x){
  // Ground shadow + 3-tone yellow-amber city shuttle bus with tinted glass (no daytime headlight box)
  ell(ctx,x+48,238,50,4,"rgba(16,14,28,0.28)");
  D(x+2,191,92,4, "#e08a2a"); D(x,194,96,40,"#ffb347"); D(x+1,194,94,3,"#ffd680"); D(x,229,96,5,"#d47f1e");
  // Rooftop AC pods
  D(x+18,188,18,4,"#9ea6bd"); D(x+20,188,14,2,"#d8e0f0");
  D(x+54,188,18,4,"#9ea6bd"); D(x+56,188,14,2,"#d8e0f0");
  // Tinted passenger windows with sky reflection & mullions
  for(let wx=x+6;wx<x+82;wx+=14){
    D(wx-1,199,12,13,"#38314d"); D(wx,200,10,11,"#7cc8f5"); D(wx,200,10,3,"#c7eeff"); D(wx+1,202,3,6,"rgba(255,255,255,0.28)");
  }
  // Folding front boarding door & front windshield
  D(x+85,199,9,24,"#38314d"); D(x+86,200,7,22,"#5a8fd0"); D(x+86,200,7,4,"#9cd4ff"); D(x+89,200,1,22,"#38314d");
  // Red livery stripe & taillights/headlights
  D(x,216,84,4,"#e3524f"); D(x,216,84,1,"#ff8a84");
  D(x,222,2,5,"#ff5964"); D(x+94,222,2,5,"#fff8c4");
  // Detailed spoked wheels
  [20,74].forEach(o=>{ Cc(x+o,234,6,"#1a1630"); Cc(x+o,234,3,"#78739e"); Cc(x+o,234,1,"#d8d4ed"); });
}
function station(x){
  // Detailed golden-hour brick & cream train station building with clock tower & shingled roof
  D(x-2,238,84,4,"rgba(24,18,16,0.24)");
  D(x,150,80,90,"#ebe0cc"); D(x,150,80,4,"rgba(0,0,0,0.12)"); D(x,232,80,8,"#c9baa0");
  D(x-3,144,86,8,"#bf4d43"); D(x-2,145,84,3,"#e36556"); for(let rx=x;rx<x+80;rx+=8) D(rx,148,1,4,"#8c342b");
  // Central clock gable tower
  D(x+28,118,24,34,"#ebe0cc"); D(x+26,114,28,6,"#bf4d43"); D(x+28,114,24,2,"#e36556");
  Cc(x+40,132,7,"#383140"); Cc(x+40,132,5,"#fff8e8"); D(x+40,128,1,4,"#2b2140"); D(x+40,132,3,1,"#e04848");
  // Paned glowing windows with shutters & stone sills
  [x+10, x+56].forEach(wx=>{
    D(wx-2,176,2,20,"#8c342b"); D(wx+14,176,2,20,"#8c342b");
    D(wx-1,175,16,22,"#4a3c4a"); D(wx,176,14,20,"#8fd3ff"); D(wx,176,14,4,"#c7eeff");
    D(wx+6,176,2,20,"#4a3c4a"); D(wx,185,14,2,"#4a3c4a"); D(wx-2,197,18,2,"#c9baa0");
  });
  // Arched wooden station entrance & stone steps
  D(x+31,198,18,42,"#4a3322"); D(x+33,200,14,40,"#7a5034"); D(x+35,202,10,12,"#ffdf8a"); D(x+39,200,2,40,"#4a3322");
  D(x+28,238,24,3,"#d6ccb8");
}
function windLines(n,sp){ctx.globalAlpha=.7;for(let k=0;k<n;k++){const x=W+OX-((t*sp+k*67)%(VW+30)),y=150+((k*37)%80);D(x,y,12,1,"#ffffff");}ctx.globalAlpha=1;}
function butterfly(x,y){const fl=Math.sin(t*16)>0;D(x-(fl?3:1),y,fl?3:1,3,"#ff9fc0");D(x+1,y,fl?3:1,3,"#ff9fc0");D(x,y,1,3,"#5a3a40");}
function heart(x,y){const c="#ff6f91";D(x,y,2,1,c);D(x+3,y,2,1,c);D(x-1,y+1,7,2,c);D(x,y+3,5,1,c);D(x+1,y+4,3,1,c);D(x+2,y+5,1,1,c);}
function sparkle(x,y,s){D(x-s,y,2*s+1,1,"#ffffff");D(x,y-s,1,2*s+1,"#ffffff");}
function flower(x,y,i){D(x,y-8,1,8,"#4f8f3a");const c=["#ff9fc0","#fff3a0","#c9a8ff"][i%3];D(x-1,y-11,3,3,c);D(x,y-10,1,1,"#ffcf3d");}
function bigFlower(x,y){D(x,y-14,1,14,"#4f8f3a");D(x+1,y-8,3,1,"#5fa84a");D(x-3,y-19,7,5,"#ff9fc0");D(x-2,y-20,5,7,"#ff9fc0");D(x-1,y-18,3,3,"#ffcf3d");}
function bee(x,y){D(x,y,3,2,"#ffcf3d");D(x+1,y,1,2,"#2b2140");D(x,y-1,2,1,"#ffffff");}
function crow(x,y,fly){const fl=fly&&Math.sin(t*14)>0;D(x-3,y,7,3,"#2a2433");D(x+3,y-2,3,3,"#2a2433");D(x+6,y-1,2,1,"#f2a541");
  D(x-6,y+(fl?-2:1),4,1,"#2a2433");D(x,y+(fl?-2:1),4,1,"#2a2433");}
function scarecrow(x,y,a){ctx.save();ctx.translate(x,y);ctx.rotate(a||0);D(-1,-38,2,38,"#8a5a30");D(-14,-30,28,2,"#8a5a30");D(-7,-30,14,13,"#e3524f");D(-4,-26,3,3,"#ffcf3d");
  Cc(0,-42,5,"#f3dca2");D(-2,-43,1,1,"#2b2140");D(2,-43,1,1,"#2b2140");D(-1,-40,3,1,"#c0504d");D(-7,-47,15,3,"#a8743f");D(-3,-52,7,5,"#a8743f");
  D(-16,-30,3,4,"#f3dca2");D(13,-30,3,4,"#f3dca2");ctx.restore();}
function cargo(outside){
  const g=ctx, sh=Math.sin(t*14)>.6?1:0;
  g.save(); g.translate(0,sh);
  // 1. Draw scrolling outside scenery FIRST, then frame it with solid carriage walls around the panoramic windows
  const winW=78, winH=102, winY=82, winStep=96;
  const winXs=[];
  for(let wx=88-winStep*Math.ceil((OX+winStep)/winStep); wx<W+OX; wx+=winStep) winXs.push(wx);
  outside();
  // 2. Solid carriage ceiling, upper wall, vertical mullions between windows & mahogany lower wainscot
  D(-OX,0,VW,winY,"#e8dec9");
  D(-OX,0,VW,54,"#dfd3bc"); D(-OX,0,VW,16,"#cbbda4"); D(-OX,16,VW,2,"#9e8f78");
  for(const wx of winXs){
    // Solid cream wall pillar between adjacent panoramic windows
    const px=wx-18;
    D(px,winY,18,winH,"#e8dec9");
    D(px+6,0,6,GY,"#7a4d2f"); D(px+7,0,2,GY,"#9e6843"); D(px+11,0,1,GY,"#472a18");
  }
  const lastRight=winXs.length?winXs[winXs.length-1]+winW:W+OX;
  if(lastRight<W+OX) D(lastRight,winY,W+OX-lastRight,winH,"#e8dec9");
  // Mahogany wainscot lower wall (y=184..240) with dado rail & vertical wood panels
  D(-OX,winY+winH,VW,GY-(winY+winH),"#6b4228"); D(-OX,winY+winH,VW,3,"#9c6740"); D(-OX,winY+winH+3,VW,2,"#4a2c19");
  for(let x=-12*Math.ceil(OX/12);x<W+OX;x+=12) D(x,winY+winH+5,1,GY-(winY+winH+5),"#54321d");
  // Window frames, half-pulled pleated shades, glass reflection sheen & brass sills
  for(const wx of winXs){
    D(wx,winY,winW,10,"#f0e6d2"); D(wx,winY+10,winW,2,"#c7b89c"); D(wx+Math.floor(winW/2)-3,winY+11,6,2,"#8f6239");
    g.globalAlpha=0.14; D(wx+8,winY+14,8,winH-22,"#ffffff"); D(wx+20,winY+14,3,winH-22,"#ffffff"); g.globalAlpha=1;
    D(wx-3,winY-3,winW+6,3,"#472a18"); D(wx-3,winY+winH,winW+6,4,"#472a18"); D(wx-2,winY+winH+1,winW+4,2,"#9e6843");
    D(wx-3,winY,3,winH,"#472a18"); D(wx+winW,winY,3,winH,"#472a18");
    D(wx-2,winY,1,winH,"#7a4d2f"); D(wx+winW+1,winY,1,winH,"#7a4d2f");
    g.globalAlpha=0.10; D(wx+4,GY+4,winW-8,20,"#ffd98a"); g.globalAlpha=1;
  }
  // Overhead brass luggage rack (y=58) + suitcases resting cleanly on top (no overlap with straps!)
  D(-OX,58,VW,2,"#b8893b"); D(-OX,60,VW,1,"#6e4e1c");
  for(let x=-OX+14;x<W+OX;x+=36) D(x,50,2,10,"#8a6326");
  [[-64,46,24,12,"#8c463c"],[18,46,26,12,"#3d688f"],[124,48,22,10,"#9e703b"],[212,46,24,12,"#594a7a"]].forEach(([sx,sy,sw,sh2,sc])=>{
    D(sx,sy,sw,sh2,sc); D(sx,sy,sw,2,"rgba(255,255,255,0.22)"); D(sx+4,sy,2,sh2,"#3a2518"); D(sx+sw-6,sy,2,sh2,"#3a2518");
    D(sx+Math.floor(sw/2)-3,sy-2,6,2,"#3a2518");
  });
  // Swaying commuter hand-straps hanging cleanly BELOW the luggage rack (y=62..76)
  D(-OX,62,VW,2,"#8c8499");
  const sway=Math.round(Math.sin(t*3.6)*2);
  for(let hx=-OX+26;hx<W+OX;hx+=40){
    D(hx,64,1,6,"#4a4359");
    D(hx-3+sway,70,7,6,"#e8e0cf"); D(hx-2+sway,71,5,4,"#dfd3bc");
  }
  // Warm vintage brass dome ceiling lamps with smooth radial glow
  for(let lx=44-96*Math.ceil((OX+44)/96); lx<W+OX; lx+=96){
    if(typeof g.moveTo==="function"){
      const a=.22+.04*Math.sin(t*3+lx);
      const rad=g.createRadialGradient(lx,24,2,lx,28,28);
      rad.addColorStop(0,`rgba(255,242,185,${a.toFixed(3)})`);
      rad.addColorStop(0.55,`rgba(255,220,140,${(a*.35).toFixed(3)})`);
      rad.addColorStop(1,"rgba(255,210,120,0)");
      g.fillStyle=rad; g.fillRect(lx-30,14,60,44);
    }
    D(lx-7,16,14,3,"#8a6326"); D(lx-5,19,10,5,"#fff3b8"); D(lx-3,20,6,3,"#ffffff");
  }
  // Plush crimson-velvet vintage passenger bench seats along wide walls
  [[-108,200,72],[184,200,72]].forEach(([sx,sy,sw])=>{
    D(sx,sy,sw,38,"#75222e"); D(sx+2,sy+2,sw-4,18,"#b83b4a"); D(sx+2,sy+2,sw-4,3,"#d95b68");
    D(sx+2,sy+22,sw-4,14,"#9e2f3d"); D(sx+2,sy+22,sw-4,2,"#c94957");
    for(let bx=sx+12;bx<sx+sw-8;bx+=14) D(bx,sy+10,2,2,"#75222e");
    D(sx,sy+16,4,24,"#593622"); D(sx+sw-4,sy+16,4,24,"#593622");
  });
  // Polished wooden plank carriage floor
  D(-OX,GY,VW,80,"#4f321e"); D(-OX,GY,VW,2,"#7d5234");
  for(let fy=GY+10;fy<H;fy+=12) D(-OX,fy,VW,1,"#3b2314");
  // Detailed stacked wooden cargo crates beside the cat
  stationCrate(g,6,204,32,36);
  stationCrate(g,12,174,22,30);
  g.restore();
}
function walkIn(tt,to){const sx=-OX-10,x=sx+seg(tt,0,2.4)*(to-sx);catSide(x,GY,1,tt<2.4);if(tt>2.6)bubbleAt(Math.round(x),GY-18,"?");}

const TRAVEL=[
 {q:"구구가 말한 공원 쪽으로… 어느 길로 갈까?",
  pre:{len:3.2,draw(tt){
    skyB(SKY.dawn); loop(skyline,40,130); street(0);
    // Warm sidewalk planters & distant bollards to frame the crossroads
    [-44,186].forEach(bx=>{ D(bx,GY-12,24,12,"#6e4d3a"); D(bx,GY-12,24,2,"#996e54"); ell(ctx,bx+12,GY-14,13,6,"#346b47"); ell(ctx,bx+10,GY-16,8,4,"#529964"); });
    lamp(28); signpost(132); walkIn(tt,76);
  }},
  opts:[
   {label:"오른쪽 뒷골목으로 돈다",tone:"curious",diff:"normal",diffDesc:"흔들림 없는 리듬으로",memory:"어두운 뒷골목에서 깡통 소리에 깜짝 놀랐다",len:5.2,draw(tt){
     const g=ctx, pan=Math.round(seg(tt,3.0,5.1)*96), wallR=156-pan;
     // 1. Real sunlit morning park naturally waiting past the brick alley corner (no artificial fade-over-bricks!)
     skyB(SKY.morn); cloud(210-pan*.2,42); cloud(296-pan*.15,64);
     loop(LY.far,pan*.2,148);
     D(-OX,204,VW,GY-204,"#66ab59"); D(-OX,204,VW,4,"#82c773");
     loop(LY.trees,pan*.6,188);
     park(pan);
     // Cozy park bench waiting in the sunlit park beyond the alley corner
     const bnx=226-pan;
     if(bnx<W+OX+20){ D(bnx,224,28,4,"#9e6b3b"); D(bnx,224,28,1,"#c7935e"); D(bnx+2,229,24,3,"#8a5a30"); D(bnx+3,232,2,8,"#3d3552"); D(bnx+23,232,2,8,"#3d3552"); }
     // 2. Dark brick alley building on the left (-OX .. wallR), cleanly ending at the corner!
     const bw=wallR+OX;
     if(bw>0){
       D(-OX,30,bw,GY-30,"#472533");
       for(let y=34;y<GY;y+=8){
         D(-OX,y,bw,1,"#331824");
         const sh=((y/8)&1)*8;
         for(let x=-((pan+sh)%16)-16*Math.ceil(OX/16);x<wallR;x+=16){
           D(x,y,1,8,"#331824");
           if(((Math.round(x+pan)*7+y*3)&15)===0 && x+14<wallR) D(x+2,y+2,12,5,"#593142");
         }
       }
       // Roof parapet & stone coping ending cleanly at wallR (never floating over the park sky!)
       D(-OX,26,bw+2,5,"#6e3b4c"); D(-OX,26,bw+2,2,"#8f5466"); D(-OX,31,bw+2,2,"#2a1520");
       // Corner stone quoins & downspout pipe framing the alley exit
       D(wallR-2,30,3,GY-30,"#2a1520"); D(wallR-8,33,5,GY-33,"#4a4661"); D(wallR-7,33,2,GY-33,"#757094");
       // Alley props anchored in world coordinates (-pan)
       const wx=22-pan;
       if(wx<wallR-26){
         if(typeof g.moveTo==="function"){
           const rad=g.createRadialGradient(wx+13,99,4,wx+13,99,28);
           rad.addColorStop(0,"rgba(255,218,120,0.28)"); rad.addColorStop(1,"rgba(255,218,120,0)");
           g.fillStyle=rad; g.fillRect(wx-15,71,56,56);
         }
         D(wx,88,26,22,"#2a1520"); D(wx+2,90,22,18,"#ffd36b"); D(wx+2,90,22,4,"#fff0b0");
         D(wx+2,90,5,18,"#b85252"); D(wx+19,90,5,18,"#b85252");
         D(wx+12,90,2,18,"#472533"); D(wx+2,98,22,2,"#472533"); D(wx-2,110,30,3,"#78485a");
       }
       const acx=112-pan;
       if(acx<wallR-24){ D(acx,118,22,14,"#6d768c"); D(acx+1,119,20,2,"#9aa4bd"); Cc(acx+8,126,4,"#3a4052"); D(acx+15,122,4,8,"#4a5266"); }
       const vx=-116-pan, sx=-68-pan;
       if(vx>-OX-20){ D(vx,138,18,12,"#1f1421"); for(let vy=140;vy<149;vy+=3) D(vx+2,vy,14,1,"#524b69"); }
       if(sx>-OX-20){
         D(sx,122,4,10,"#362f4a"); D(sx-4,130,12,6,"#241d33"); D(sx-2,132,8,3,"#ffe08a");
         if(typeof g.moveTo==="function"){
           const lrad=g.createRadialGradient(sx+2,134,2,sx+2,138,24);
           lrad.addColorStop(0,"rgba(255,224,138,0.28)"); lrad.addColorStop(1,"rgba(255,224,138,0)");
           g.fillStyle=lrad; g.fillRect(sx-22,114,48,48);
         }
       }
       stationCrate(g,-104-pan,GY-22,22,22); stationCrate(g,-80-pan,GY-14,16,14);
       // Dark alley asphalt transitioning organically onto the sunlit park path with building cast shadow & corner hedge
       pave(g,-OX,GY,bw+4,80,"#282447","#1e1a38","#332e59"); D(-OX,GY,bw+4,2,"#484073");
       D(wallR+3,GY,4,80,"#7870ab"); D(wallR+4,GY,2,80,"#9e96cc");
       // Soft building shadow falling right across the park path & grass outside the alley corner
       g.globalAlpha=0.22; D(wallR+7,GY-1,26,82,"#1b1633"); g.globalAlpha=0.12; D(wallR+33,GY-1,16,82,"#1b1633"); g.globalAlpha=1;
       // Lush park hedge bush hugging the exterior corner of the brick building
       ell(g,wallR+14,GY-3,13,8,"#377842"); ell(g,wallR+12,GY-5,9,6,"#54a359"); ell(g,wallR+24,GY-2,8,5,"#468f4d");
       D(wallR+10,GY-6,2,2,"#ff9fc0"); D(wallR+18,GY-4,2,2,"#fff3a0");
       D(-44-pan,GY+10,18,8,"#18152b"); for(let gx=-42-pan;gx<-27-pan;gx+=3) D(gx,GY+11,1,6,"#4d4870");
       ell(g,100-pan,GY+14,16,3,"#3d4e80"); ell(g,98-pan,GY+14,9,1,"#84a8db");
       D(78-pan,GY-16,26,16,"#171021"); can(70-pan,tt<1.8); can(110-pan,true);
       if(tt>=1.8){const k=seg(tt,1.8,2.6);g.save();g.translate(Math.round(70-pan-k*26),Math.round(GY-20+Math.min(1,k*3)*18));g.rotate(k*12);D(-7,-1,14,3,"#9aa6bb");g.restore();}
       if(inn(tt,2.3,3.4)&&Math.sin(t*4)>-.7){D(86-pan,GY-11,2,1,"#ffe066");D(92-pan,GY-11,2,1,"#ffe066");}
     }
     let wxCat,hop=0,walk=true,spd=9;
     if(tt<1.8)wxCat=-10+tt*30;else if(tt<3){wxCat=44;walk=false;hop=inn(tt,1.8,2.25)?arc(seg(tt,1.8,2.25))*14:0;}else{wxCat=44+(tt-3)*108;spd=18;}
     const cx=wxCat-pan;
     catSide(cx,GY-hop,1,walk,spd,GY);if(inn(tt,1.9,2.7))bubble(cx,GY-16-hop,"!");
     if(inn(tt,1.8,2.6))sfx("댕그랑!","big","46%");else if(inn(tt,2.6,3.4))sfx("…누구냥?","whisper","62%");else if(inn(tt,3.6,4.8))sfx("저기 초록 나무다!","whisper","30%");}},
   {label:"큰길 횡단보도로 직진한다",tone:"brave",diff:"easy",diffDesc:"한결 가벼운 발걸음으로",memory:"초록불을 기다렸다가 큰길을 씩씩하게 건넜다",len:5.6,draw(tt){
     // Stylish top-down evening intersection with varied city storefronts, street trees, warm light pools & crosswalk
     pave(ctx,-OX,40,VW,68,"#3a3463","#2d2850","#49427a");
     pave(ctx,-OX,202,VW,H-202,"#3a3463","#2d2850","#49427a");
     // Varied city building facades along top edge (different widths, cafes, bakery, convenience store — no copy-paste!)
     D(-OX,0,VW,40,"#282247");
     const shops=[[-180,62,"#483e78","#c94c5a","#ffd36b"],[-114,54,"#3d4e78","#3b8a82","#9ee6ff"],[-56,66,"#57406b","#d98a3b","#ffe299"],
                  [14,58,"#423b70","#3b8a82","#ffd36b"],[76,68,"#523d69","#c94c5a","#ffe9a8"],[148,56,"#3d4e78","#d98a3b","#9ee6ff"],
                  [208,64,"#483e78","#c94c5a","#ffd36b"],[276,84,"#423b70","#3b8a82","#ffe299"]];
     for(const [sx,sw,wall,awn,win] of shops){
       if(sx+sw<-OX || sx>W+OX) continue;
       D(sx,0,sw,38,wall); D(sx,0,2,38,"rgba(255,255,255,0.12)"); D(sx+sw-2,0,2,38,"rgba(0,0,0,0.22)");
       D(sx+6,8,sw-26,18,"#241d3d"); D(sx+8,10,sw-30,14,win); D(sx+8,10,sw-30,3,"#ffffff");
       D(sx+sw-16,14,10,24,"#241d3d"); D(sx+sw-15,16,8,12,"#8fd3ff");
       D(sx+2,29,sw-4,7,awn); D(sx+2,29,sw-4,2,"rgba(255,255,255,0.28)");
       for(let st=sx+6;st<sx+sw-6;st+=8) D(st,31,3,5,"rgba(255,255,255,0.22)");
       // Warm storefront glow spilling onto the top sidewalk
       ctx.globalAlpha=0.10; D(sx+6,40,sw-12,18,win); ctx.globalAlpha=1;
     }
     // Sidewalk street trees & planters flanking the crosswalk on both sides
     [[-92,74],[18,74],[162,74],[264,74],[-74,234],[26,234],[168,234],[252,234]].forEach(([tx,ty])=>{
       D(tx-9,ty-7,18,14,"#59473a"); D(tx-8,ty-6,16,12,"#42352c");
       ell(ctx,tx+1,ty+2,11,9,"rgba(14,12,28,0.34)");
       Cc(tx,ty,9,"#2c6640"); Cc(tx-2,ty-2,6,"#449456"); Cc(tx-3,ty-3,3,"#6dc276");
     });
     D(-OX,110,VW,90,"#221f3a"); D(-OX,108,VW,2,"#7870b3"); D(-OX,200,VW,2,"#7870b3");
     for(let x=0-18*Math.ceil(OX/18);x<W+OX;x+=18) D(x+2,154,10,2,"#d9c87a");
     // Stop bars & bright crisp zebra crosswalk
     D(58,113,2,84,"#9e99c2"); D(120,113,2,84,"#9e99c2");
     for(let x=68;x<112;x+=8){ D(x,113,5,84,"#e6e2fa"); D(x,113,5,2,"#ffffff"); }
     const red=tt<2.6;
     D(128,212,2,20,"#8a83b8"); D(123,195,12,19,"#19162e"); D(124,196,10,17,"#282342");
     Cc(129,200,2,red?"#ff5a5a":"#4a2a2a"); Cc(129,208,2,red?"#2a4a2a":"#5aff8a");
     if(red){ctx.globalAlpha=.22;Cc(129,200,6,"#ff5a5a");ctx.globalAlpha=1;}
     else{ctx.globalAlpha=.28;Cc(129,208,7,"#5aff8a");ctx.globalAlpha=1;}
     const passSpd=(VW+80)/2.1, c1Pass=-OX-36+tt*passSpd, c2Pass=W+OX+36-tt*passSpd;
     const stopK=1-Math.pow(1-seg(tt,1.0,2.55),2);
     const c1Stop=(-OX-36)+stopK*(14-(-OX-36)), c2Stop=(W+OX+36)+stopK*(136-(W+OX+36));
     if(c1Pass<W+OX+40) carTop(c1Pass,124,"#ff7a59",1);
     if(c2Pass>-OX-40) carTop(c2Pass,168,"#4fc3f7",-1);
     if(tt>=1.0){ carTop(c1Stop,124,"#ff7a59",1); carTop(c2Stop,168,"#4fc3f7",-1); }
     const walking=tt>2.9,y=walking?250-(tt-2.9)*58:250,fr=walking&&Math.sin(t*9)>0;
     catFront(90,y-(fr?1:0),walking?"catBack":"cat"); if(inn(tt,2.6,3.1))bubble(90,y-18,"!");
     if(inn(tt,.3,1.5))sfx("빵빵!","small","30%");else if(inn(tt,2.6,3.6))sfx("초록불이다!","whisper","72%");}},
   {label:"담장 위로 폴짝 올라간다",tone:"playful",diff:"hard",diffDesc:"거친 바람을 가르는 질주",memory:"담장 위를 걸으며 도시의 해돋이를 보았다",len:5.4,draw(tt){
     skyB(SKY.dawn);
     const sy=196-seg(tt,0,4.5)*56;
     ctx.globalAlpha=.16; Cc(138,sy,32,"#ffae66"); ctx.globalAlpha=.34; Cc(138,sy,20,"#ffd28a"); ctx.globalAlpha=1; Cc(138,sy,11,"#fff0b8");
     const sc=tt<1.1?0:tt<4.6?(tt-1.1)*42:147; loop(skyline,sc*.4,128);
     // Textured terracotta brick wall with pale stone coping & creeping ivy
     D(-OX,204,VW,36,"#8c4c3b"); D(-OX,201,VW,4,"#c98c6b"); D(-OX,201,VW,1,"#f0bfa0");
     for(let y=206;y<GY;y+=7){
       D(-OX,y,VW,1,"#693529");
       const off=(((y-206)/7)&1)*7;
       for(let x=-((sc+off)%14)-14*Math.ceil(OX/14);x<W+OX;x+=14){
         D(x,y,1,7,"#693529");
         if(((Math.round(x+sc)*5+y)&15)===0) D(x+2,y+2,10,4,"#a15b48");
       }
     }
     // Varied organic ivy tufts (not identical every 64px)
     const iFirst=Math.floor((sc-OX)/96)-1, iLast=Math.ceil((sc+W+OX)/96)+1;
     for(let bi=iFirst;bi<=iLast;bi++){
       if(((bi%3)+3)%3===1) continue;
       const ix=Math.round(bi*96-sc)+((bi*19)&15);
       ell(ctx,ix+12,212+(bi&3)*2,8,4,"#3b7a46"); ell(ctx,ix+17,218+(bi&3)*2,5,5,"#529e5a");
       if(bi&1) D(ix+10,216,2,8,"#3b7a46");
     }
     street(sc);
     for(let k=0;k<3;k++){const bx=W+OX-((t*20+k*78)%(VW+30)),by=66+k*22+Math.sin(t*3+k)*3,fl=Math.sin(t*10+k)>0;D(bx,by,2,1,"#2a2150");D(bx+2,by+(fl?-1:1),2,1,"#2a2150");D(bx-2,by+(fl?-1:1),2,1,"#2a2150");}
     let x,y,walk=false,sh=GY;
     if(tt<.5){x=20+tt*40;y=GY;walk=true;}else if(tt<1.1){const k=seg(tt,.5,1.1);x=40+30*k;y=GY+(202-GY)*k-arc(k)*20;}
     else if(tt<4.6){x=70;y=202;walk=true;sh=202;}else{const k=seg(tt,4.6,5.2);x=70+40*k;y=202+(GY-202)*k-arc(k)*14;}
     catSide(x,y,1,walk,9,sh);
     if(inn(tt,.5,1.2)||inn(tt,4.6,5.2))sfx("폴짝!","small","56%");else if(inn(tt,2.2,4))sfx("해가 뜬다…","whisper","30%");}},
  ]},
 {q:"기차역까지는 꽤 멀다. 어떻게 갈까?",
  pre:{len:3.2,draw(tt){
    skyB(SKY.day); cloud(40,40); cloud(130,66); loop(LY.far,0,148);
    D(-OX,204,VW,GY-204,"#66ab59"); D(-OX,204,VW,4,"#82c773"); // lush parkland behind trees (no sky gap!)
    loop(LY.trees,20,188); park(0);
    // Cozy bus stop shelter & waiting bench beside sign
    D(104,196,32,44,"#d8e6f2"); D(104,196,32,4,"#3d7fd6"); D(104,196,2,44,"#4f5b78"); D(134,196,2,44,"#4f5b78");
    D(108,204,24,22,"rgba(143,211,255,0.45)"); D(110,228,20,4,"#a8743f"); D(112,232,2,8,"#5c3d22"); D(126,232,2,8,"#5c3d22");
    busStop(144); walkIn(tt,70);
  }},
  opts:[
   {label:"버스 지붕에 올라탄다",tone:"brave",diff:"normal",diffDesc:"경쾌한 바람을 타고",memory:"버스 지붕에 올라타 바람을 가르며 달렸다",len:5.6,draw(tt){
     const mv=tt>2.4,d=tt-2.4,sc=mv?d*d*30+d*60:0;
     skyB(SKY.day); cloud(40-sc*.05,40); cloud(130-sc*.05,66); loop(LY.far,sc*.2,148);
     D(-OX,204,VW,GY-204,"#66ab59"); D(-OX,204,VW,4,"#82c773");
     loop(LY.trees,20+sc*.6,188); park(sc); busStop(144-sc);
     if(tt>4.3){ const f=(W+OX-28)/(W-28); station(W+OX+10-(tt-4.3)*80*f); }
     const bx0=-OX-100; bus(tt<1.6?bx0+(1-Math.pow(1-seg(tt,0,1.6),2))*(40-bx0):40);
     let x,y;if(tt<1.8){x=70;y=GY;}else if(tt<2.3){const k=seg(tt,1.8,2.3);x=70+20*k;y=GY+(190-GY)*k-arc(k)*18;}else{x=90;y=190;}
     catSide(x,y,1,false,9,tt<2.3?GY:190); if(mv)windLines(6,160);
     if(inn(tt,1.1,1.8))sfx("끼익","small","40%");else if(inn(tt,1.8,2.4))sfx("폴짝!","small","46%");else if(inn(tt,2.4,3.4))sfx("부릉!","big","38%");else if(inn(tt,4.4,5.4))sfx("기차역이 보인다!","whisper","30%");}},
   {label:"어두운 지하도로 간다",tone:"curious",diff:"hard",diffDesc:"긴장감이 감도는 승부",memory:"메아리가 울리는 어두운 지하도를 혼자 지났다",len:5.4,draw(tt){
     const g=ctx, sc=tt*34, BAY=128;
     // Spacious Korean pedestrian underpass (지하보도): concrete soffit ceiling (0..78) + two-tone tiled wall (78..240)
     D(-OX,0,VW,H,"#141322");
     D(-OX,0,VW,36,"#12101f"); D(-OX,36,VW,24,"#1a182e"); D(-OX,60,VW,18,"#23203b");
     // Overhead steel air duct, copper cable conduit & recessed ceiling lip
     D(-OX,32,VW,10,"#2a2842"); D(-OX,32,VW,2,"#423f66"); D(-OX,40,VW,2,"#181629");
     D(-OX,48,VW,3,"#785138"); D(-OX,48,VW,1,"#b07c58");
     D(-OX,74,VW,5,"#343154"); D(-OX,78,VW,2,"#545080");
     // Two-tone subway tile wall: cool slate-blue upper tiles (80..186) + deeper slate lower dado (186..240)
     D(-OX,80,VW,106,"#34334f"); D(-OX,186,VW,54,"#26253d");
     for(let x=-(sc%16)-16*Math.ceil(OX/16);x<W+OX;x+=16){
       D(x,80,1,106,"#3f3e5e"); D(x,186,1,54,"#2f2e4a");
     }
     for(let y=94;y<186;y+=14) D(-OX,y,VW,1,"#3f3e5e");
     for(let y=200;y<GY;y+=14) D(-OX,y,VW,1,"#2f2e4a");
     // Teal underpass accent stripe + stainless-steel wall handrail + dark tiled baseboard
     D(-OX,182,VW,4,"#2bb3a8"); D(-OX,182,VW,1,"#78ebe0"); D(-OX,186,VW,2,"#19182b");
     D(-OX,198,VW,3,"#8c96b0"); D(-OX,198,VW,1,"#cbd4eb"); D(-OX,201,VW,1,"#1d1c30");
     D(-OX,233,VW,7,"#1d1c30"); D(-OX,233,VW,1,"#383657");
     // Unified 128px bays: concrete columns, varied props & soft tapered fluorescent light cones!
     const firstBay=Math.floor((sc-OX)/BAY)-1, lastBay=Math.ceil((sc+W+OX)/BAY)+1;
     for(let bi=firstBay;bi<=lastBay;bi++){
       const bx=Math.round(bi*BAY-sc);
       // Concrete ceiling beam + tiled structural column + handrail bracket
       D(bx-2,0,12,78,"#1e1c36"); D(bx,36,8,42,"#2d2a4d");
       D(bx,80,8,160,"#444266"); D(bx+1,80,2,160,"#636091"); D(bx+7,80,1,160,"#212036");
       D(bx+32,199,3,4,"#525870"); D(bx+92,199,3,4,"#525870");
       // 5 distinct non-repeating underpass bay details
       const kind=((bi%5)+5)%5;
       if(kind===0){
         // Hanging illuminated green exit sign ("출구 →")
         D(bx+46,78,2,16,"#525870"); D(bx+82,78,2,16,"#525870");
         D(bx+40,94,48,16,"#142620"); D(bx+42,96,44,12,"#228062"); D(bx+42,96,44,2,"#4ed4a6");
         D(bx+48,101,18,2,"#fff8dc"); D(bx+70,101,8,2,"#fff8dc"); D(bx+74,99,2,6,"#fff8dc"); D(bx+76,100,2,4,"#fff8dc");
       } else if(kind===1){
         // Quiet tiled bay with vertical steel drainpipe & damp puddle drip
         D(bx+96,80,4,160,"#4b536e"); D(bx+97,80,1,160,"#7c87ab");
         for(let py=110;py<220;py+=48) D(bx+95,py,6,3,"#31364a");
       } else if(kind===2){
         // Framed backlit seaside lighthouse poster
         D(bx+42,108,38,48,"#1b192e"); D(bx+44,110,34,44,"#dceef8");
         D(bx+44,110,34,15,"#82cef7"); D(bx+44,125,34,13,"#3888bd"); D(bx+44,138,34,16,"#ede0c5");
         D(bx+64,116,4,16,"#ffffff"); D(bx+64,120,4,3,"#e04848"); D(bx+64,127,4,3,"#e04848");
         D(bx+49,143,18,2,"#3d385e"); D(bx+49,148,12,2,"#756e99");
       } else if(kind===3){
         // Overhead vent louver + red fire hydrant cabinet
         D(bx+26,106,28,16,"#1b192e"); for(let gy=108;gy<120;gy+=3) D(bx+28,gy,24,1,"#575e7d");
         D(bx+78,124,20,30,"#8c2229"); D(bx+79,125,18,28,"#d9434b"); D(bx+81,127,14,10,"#ffdede");
         D(bx+86,141,4,8,"#8c2229"); D(bx+87,142,2,6,"#ffd35c");
       } else {
         // Subway route map board + wooden underpass bench
         D(bx+32,110,60,28,"#1b192e"); D(bx+34,112,56,24,"#efe7d8");
         D(bx+38,121,48,2,"#2bb3a8"); D(bx+42,127,36,2,"#e06c65");
         [42,58,74].forEach(sx=>D(bx+sx,120,3,4,"#241d38"));
         D(bx+38,222,48,4,"#8a5e3b"); D(bx+38,222,48,1,"#ba865a"); D(bx+42,226,3,14,"#474566"); D(bx+79,226,3,14,"#474566");
       }
       // Centered fluorescent lamp with smooth trapezoidal glow cone (NO hard grey rectangles!)
       const on=Math.sin(t*19+bi*2.1)>-.82;
       D(bx+50,74,28,4,"#4a466b"); D(bx+52,77,24,3,on?"#fff8d6":"#4d4969");
       if(on && typeof g.moveTo==="function"){
         g.save();
         const grad=g.createLinearGradient(bx+64,80,bx+64,GY+20);
         grad.addColorStop(0,"rgba(255,244,196,0.20)");
         grad.addColorStop(0.55,"rgba(255,240,185,0.08)");
         grad.addColorStop(1,"rgba(255,240,185,0.0)");
         g.fillStyle=grad;
         g.beginPath();
         g.moveTo(bx+52,80); g.lineTo(bx+76,80); g.lineTo(bx+112,GY+18); g.lineTo(bx+16,GY+18);
         g.closePath(); g.fill();
         g.restore();
       }
     }
     // Underpass walkway floor with stone tiles & yellow tactile Braille strip (점자블록)
     pave(g,-OX,GY,VW,80,"#2a2845","#1f1d36","#38355c"); D(-OX,GY,VW,2,"#524e80");
     D(-OX,GY+18,VW,6,"#c4a23b"); D(-OX,GY+18,VW,1,"#ebd06c");
     for(let x=-(sc%12)-12*Math.ceil(OX/12);x<W+OX;x+=12){ D(x+2,GY+20,6,1,"#8f7322"); D(x+2,GY+22,6,1,"#8f7322"); }
     D(60,82+((t*68)%152),1,4,"#8fd3ff");
     // Sunlit exit stairs glowing warmly on right as cat reaches the end
     if(tt>3.5){
       const a=seg(tt,3.5,5.2), ew=Math.round(a*(104+OX)), ex=W+OX-ew;
       g.globalAlpha=a*.92;
       D(ex,80,ew,GY-80,"#fff7db"); D(ex,80,ew,52,"#d8f4ff");
       for(let st=0;st<7;st++){ const sy=GY-st*12; D(ex+st*6,sy-12,ew-st*6,12,"#e8dec8"); D(ex+st*6,sy-12,ew-st*6,2,"#ffffff"); }
       g.globalAlpha=1;
     }
     catSide(80,GY,1,true,9);
     if(inn(tt,.8,1.7))sfx("야옹~","small","44%");else if(inn(tt,1.7,2.5))sfx("…야옹~","whisper","38%");else if(inn(tt,2.5,3.3))sfx("……옹","whisper","32%");else if(inn(tt,4,5))sfx("빛이다!","whisper","62%");}},
   {label:"강변 산책로로 간다",tone:"playful",diff:"easy",diffDesc:"여유롭고 행운 가득한 길",memory:"강변에서 나비와 술래잡기를 했다",len:5.6,draw(tt){
     const sc=tt*20;
     skyB(SKY.day); cloud(60-sc*.1,36); cloud(154-sc*.08,52); loop(LY.far,sc*.2,138); loop(LY.trees,sc*.4,144);
     // Multi-tone sparkling river with grassy opposite bank & reeds
     D(-OX,194,VW,6,"#6db557"); D(-OX,198,VW,2,"#8fd973");
     D(-OX,200,VW,40,"#4ca8d4"); D(-OX,200,VW,14,"#62bce6"); D(-OX,200,VW,2,"#a8e3fa");
     for(let k=0;k<12;k++){const x=((k*37-sc*.8)%VW+VW)%VW-OX,y=205+(k*7)%30;if(Math.sin(t*4+k)>0)D(x,y,5,1,"#e0f7ff");}
     // Wooden riverside promenade railing & stone-tiled boardwalk
     for(let x=-(sc%32)-32*Math.ceil(OX/32);x<W+OX;x+=32){ D(x,226,3,15,"#8c6239"); D(x,226,1,15,"#b58555"); }
     D(-OX,228,VW,2,"#a8794a"); D(-OX,234,VW,2,"#8c6239");
     pave(ctx,-OX,GY,VW,80,"#dfd0ad","#bfa980","#efe3c5"); D(-OX,GY,VW,2,"#b09a72");
     let x,walk=false,hop=0;
     if(tt<1.6){x=40+tt*12;walk=true;}else if(tt<2.1){const k=seg(tt,1.6,2.1);x=59+25*k;hop=arc(k)*16;}else if(tt<3)x=84;else if(tt<3.5){const k=seg(tt,3,3.5);x=84-18*k;hop=arc(k)*12;}else x=66;
     const fx=k=>112+Math.sin(k*1.3)*18+(inn(k,2,3)?20:0),fy=k=>206+Math.sin(k*3)*8-(inn(k,1.9,3.3)?20:0);
     let bx=fx(tt),by=fy(tt);if(tt>=3.9){const k=seg(tt,3.9,4.5);bx=fx(3.89)+(x+2-fx(3.89))*k;by=fy(3.89)+(GY-15-fy(3.89))*k;}
     catSide(x,GY-hop,1,walk,9,GY); butterfly(Math.round(bx),Math.round(by)); if(tt>4.5)heart(Math.round(x-12),Math.round(GY-26-(tt-4.5)*6));
     if(inn(tt,1.6,2.2)||inn(tt,3,3.5))sfx("폴짝!","small","56%");else if(inn(tt,2.2,3))sfx("냥?","small","58%");else if(inn(tt,4.2,5.4))sfx("나비 친구가 생겼다","whisper","30%");}},
  ]},
 {q:"덜컹이는 해솔행 화물칸 안. 무엇을 할까?",
  pre:{len:3.4,draw(tt){cargo(()=>{skyB(SKY.dusk);loop(skyline,tt*70,84);});catFront(64,GY,"cat");if(inn(tt,.3,2.8))sfx("덜컹… 덜컹…","small","30%");if(tt>2.8)bubbleAt(64,GY-20,"?");}},
  opts:[
   {label:"문틈으로 창밖을 본다",tone:"curious",diff:"normal",diffDesc:"멀리 내다보는 차분한 시선",memory:"화물칸 문틈으로 처음 바다의 반짝임을 보았다",len:5.8,draw(tt){
     const sc=tt*90;
     cargo(()=>{if(tt<2){skyB(SKY.dusk);loop(skyline,sc,84);}else if(tt<3.8){skyB(SKY.morn);loop(LY.field,sc,124);D(-OX,180,VW,14,"#79b24f");}
       else{skyB(SKY.morn);D(-OX,130,VW,60,"#3fa7d6");D(-OX,130,VW,2,"#d8f0fa");for(let k=0;k<12;k++){const gx=((k*39-sc*.3)%VW+VW)%VW-OX;if(Math.sin(t*5+k)>.2)D(gx,138+(k*5)%30,4,1,"#ffffff");}loop(LY.field,sc,144);
         if(tt>4){const s=Math.round(1+seg(tt,4,4.4)*3*(Math.sin(t*8)>0?1:.6));sparkle(140,144,s);}}});
     catSide(84,GY,1,false);
     if(inn(tt,2,3.6))sfx("해바라기다…","whisper","30%");else if(inn(tt,4,4.7))sfx("반짝!","small","26%");else if(inn(tt,4.7,5.8))sfx("바다다…!","whisper","74%");}},
   {label:"상자 사이에서 잠을 청한다",tone:"kind",diff:"easy",diffDesc:"고요하고 느긋한 숨결",memory:"흔들리는 화물칸에서 수아 꿈을 꾸었다",len:5.6,draw(tt){
     const wake=tt>4.2;ctx.save();if(inn(tt,4.2,4.6))ctx.translate(Math.round(Math.random()*4-2),Math.round(Math.random()*4-2));
     cargo(()=>{skyB(SKY.night);loop(skyline,tt*70,84);});catFront(64,GY,wake?"cat":"catSleep");
     if(!wake)for(let k=0;k<2;k++){const ph=(tt*.6+k*.5)%1;zz(Math.round(74+ph*8),Math.round(GY-20-ph*14),1-ph);}
     if(inn(tt,1.2,4.1)){const s=seg(tt,1.2,1.7)*(tt>3.8?1-seg(tt,3.8,4.1):1);Cc(78,GY-30,Math.round(2*s),"#ffffff");Cc(88,GY-46,Math.round(3*s),"#ffffff");
       const rr=Math.round(30*s);if(rr>2){Cc(112,124,rr,"#fff4dc");Cc(94,132,Math.round(rr*.7),"#fff4dc");Cc(130,132,Math.round(rr*.7),"#fff4dc");
         if(s>.9){ctx.drawImage(SPR.suah,94,112);ctx.drawImage(SPR.cat,114,114);heart(108,104+Math.round(Math.sin(t*4)));}}}
     if(wake&&tt<5.3)bubble(64,GY-20,"!");ctx.restore();
     if(inn(tt,1.8,3.7))sfx("수아…","whisper","24%");else if(inn(tt,4.2,5.1))sfx("끼익—!","big","40%");}},
   {label:"화물칸 지붕으로 올라간다",tone:"brave",diff:"hard",diffDesc:"아슬아슬한 추격의 밤",memory:"기차 지붕에서 터널을 지나 해바라기 들판을 만났다",len:5.8,draw(tt){
     const sc=tt*150,after=tt>=3.4;skyB(after?SKY.morn:SKY.dusk);
     if(after){ loop(LY.field,sc*.3,178); D(-OX,236,VW,8,"#79ba4e"); }
     else{ loop(LY.far,sc*.15,150); loop(skyline,sc*.35,130); }
     D(-OX,GY,VW,80,"#6d6259");for(let x=-(sc%10)-10*Math.ceil(OX/10);x<W+OX;x+=10)D(x,GY+6,4,3,"#5a4636");D(-OX,GY+4,VW,1,"#b8b8c8");
     // Rear red freight car (-20..98) + middle blue passenger car (102..222) + leading blue car (226..360) so wide mode never has floating windows!
     D(-20,196,118,40,"#ba4f41"); D(-20,194,118,4,"#e07563"); D(-20,228,118,8,"#8c342b"); D(-20,224,118,2,"#ffd35c");
     for(let rx=-14;rx<94;rx+=12) D(rx,198,1,26,"#9c3d32");
     D(98,204,4,28,"#241e33");
     [102, 226, 350].forEach(cx=>{
       D(cx,196,120,40,"#3c76bd"); D(cx,194,120,4,"#6ca5e6"); D(cx,228,120,8,"#254c82"); D(cx,224,120,2,"#ffd35c");
       D(cx+30,186,18,8,"#4f5670"); D(cx+33,188,12,4,"#8a92b0");
       for(let wx=cx+8;wx<cx+112;wx+=16){ D(wx-1,203,12,12,"#253659"); D(wx,204,10,10,"#ffe2a8"); D(wx,204,10,2,"#fff9db"); }
     });
     D(222,204,4,28,"#241e33"); D(346,204,4,28,"#241e33");
     [10,70,120,170,244,304,368,428].forEach(o=>{Cc(o,238,5,"#1a1630");D(o-(Math.sin(t*30)>0?2:0),236+(Math.sin(t*30)>0?2:0),Math.sin(t*30)>0?5:1,Math.sin(t*30)>0?1:5,"#8a83b8");});
     catSide(80,196,1,false,9,196);windLines(7,220);
     if(inn(tt,1.9,3.5)){const x0=tt<3.2?(W+OX)-VW*seg(tt,1.9,2.1):-OX,x1=tt<3.2?W+OX:(W+OX)-VW*seg(tt,3.2,3.5);ctx.globalAlpha=.94;D(x0,0,x1-x0,H,"#0b0a12");ctx.globalAlpha=1;
       for(let k=0;k<5;k++){const lx=((k*50-tt*300)%VW+VW)%VW-OX;if(lx>=x0&&lx<x1)D(lx,120,6,2,"#ffb76b");}if(x0<84&&x1>84)D(84,187,1,1,"#ffe066");}
     if(inn(tt,.3,1.7))sfx("휘이잉—","small","26%");else if(inn(tt,2.1,3.2))sfx("슈우우웅","small","40%");else if(inn(tt,3.6,5.4))sfx("해바라기 들판이다!","whisper","30%");}},
  ]},
 {q:"언덕 너머가 해솔마을. 어떻게 넘어갈까?",
  pre:{len:3.2,draw(tt){
    skyB(SKY.morn); cloud(42,38); cloud(146,56); loop(LY.far,0,148); D(-OX,200,VW,40,"#87b5cc"); loop(LY.field,30,178); country(0);
    for(let fx=-OX+8;fx<W+OX;fx+=24){ D(fx,GY-15,3,15,"#7a502c"); D(fx,GY-15,1,15,"#a87446"); }
    D(-OX,GY-12,VW,2,"#99663a"); D(-OX,GY-6,VW,2,"#875730");
    scarecrow(150,GY,0); walkIn(tt,60);
  }},
  opts:[
   {label:"언덕을 단숨에 뛰어오른다",tone:"brave",diff:"normal",diffDesc:"한눈에 펼쳐지는 마을",memory:"언덕을 단숨에 뛰어올라 바다를 마주했다",len:5.4,draw(tt){
     const sc=tt<3.6?tt*72:259; skyB(SKY.morn); cloud(60,40); cloud(140,60);
     ctx.globalAlpha=seg(tt,2.4,3.6);
     D(-OX,148,VW,110,"#3694c4"); D(-OX,148,VW,14,"#4db2e0"); D(-OX,148,VW,2,"#d8f4ff");
     for(let k=0;k<12;k++) if(Math.sin(t*5+k)>.25) D(((k*27)%VW)-OX,154+(k*5)%28,4,1,"#ffffff");
     D(112,145,8,2,"#7a4a2c"); D(115,137,1,8,"#ffffff"); D(116,138,4,5,"#fff7e6");
     ell(ctx,164,149,10,3,"#5e6478"); D(162,132,4,16,"#f5f2eb"); D(162,136,4,3,"#e3524f"); D(162,142,4,3,"#e3524f"); D(161,130,6,2,"#3a3340");
     ctx.globalAlpha=1;
     // Smooth rounded coastal bluff profile (no harsh 90-degree geometric corner!)
     const hillY=wx=>{
       if(wx<=220) return GY-wx*.28;
       if(wx>=330) return 156;
       const u=(wx-220)/110, s=u*u*(3-2*u);
       return (GY-220*.28)*(1-s)+156*s;
     };
     for(let x=-OX;x<W+OX;x++){
       const wx=x+sc, gy=Math.round(hillY(wx));
       D(x,gy,1,H-gy,"#78bd4d"); D(x,gy,1,4,"#9ed968");
       D(x,gy+26,1,H-gy-26,"#69ab41"); D(x,gy+62,1,H-gy-62,"#5c9937");
       const h=Math.abs((Math.round(wx)*73856093)^19349663);
       if((Math.round(wx)%19)===0){ const fy=gy+6+(h%22); D(x,fy,3,3,"#ffcf3d"); D(x+1,fy+1,1,1,"#7a4620"); }
       else if((Math.round(wx)%29)===0){ const fy=gy+12+(h%30); D(x,fy,3,3,"#ff9fc0"); D(x+1,fy+1,1,1,"#fff3a0"); }
       else if((Math.round(wx)%37)===0){ const fy=gy+24+(h%34); D(x,fy,3,3,"#ffffff"); D(x+1,fy+1,1,1,"#ffcf3d"); }
     }
     // Cozy wooden trail post near the hill crest
     const postX=Math.round(362-sc);
     if(postX>-OX-12 && postX<W+OX+12){ D(postX,138,3,18,"#7a502c"); D(postX,138,1,18,"#a87446"); D(postX-6,140,15,5,"#e0823a"); D(postX-5,141,13,1,"#ffae66"); }
     const wx=60+sc,cy=hillY(wx); catSide(60,cy,1,tt<3.6,18,cy); if(tt<3.6)windLines(4,180);
     if(tt>3.7&&Math.sin(t*6)>0)sparkle(130,156,2);
     if(inn(tt,.2,1.4))sfx("다다다닥!","small","56%");else if(tt>3.8)sfx("와아… 바다다!","whisper","30%");}},
   {label:"들꽃 향기를 맡으며 천천히 걷는다",tone:"kind",diff:"easy",diffDesc:"향기를 따라 선명해지는 기억",memory:"들꽃 향기를 맡으며 천천히 언덕을 넘었다",len:5.8,draw(tt){
     const stop=inn(tt,1.6,3.2),sc=tt<1.6?tt*18:tt<3.2?28.8:28.8+(tt-3.2)*18;
     skyB(SKY.morn); cloud(50,44); cloud(156,62);
     if(tt>4.2){ctx.globalAlpha=seg(tt,4.2,5);D(-OX,160,VW,24,"#3fa7d6");D(-OX,160,VW,2,"#d8f4ff");for(let k=0;k<8;k++)if(Math.sin(t*4+k)>0)D(((k*37)%VW)-OX,165+(k*3)%10,3,1,"#ffffff");ctx.globalAlpha=1;}
     loop(LY.hills,sc*.3,181); country(sc);
     for(let fx=-(sc%28)-28*Math.ceil(OX/28);fx<W+OX;fx+=28){ D(fx,GY-13,2,13,"#8c5e34"); }
     D(-OX,GY-10,VW,1,"#a87748");
     for(let i=0,nf=Math.round(14*VW/W);i<nf;i++){const fx=((i*23-sc)%(VW+20)+VW+20)%(VW+20)-10-OX;flower(Math.round(fx),GY-2,i);}
     bigFlower(Math.round(101-sc),GY);
     for(let k=0;k<2;k++)bee(Math.round(90+k*40+Math.sin(t*2+k*3)*20),Math.round(200+Math.sin(t*5+k)*8));
     catSide(64,GY-(stop&&Math.sin(t*14)>0?1:0),1,!stop,5,GY);
     if(inn(tt,1.8,3.4))for(let k=0;k<6;k++){const ph=((tt-1.8)*.6+k/6)%1;ctx.globalAlpha=1-ph;D(Math.round(70+k*4+Math.sin(ph*8+k)*3),Math.round(GY-12-ph*44),2,1,"#ff9fc0");}ctx.globalAlpha=1;
     if(inn(tt,2.4,3.4))heart(58,Math.round(GY-28-(tt-2.4)*6));
     if(inn(tt,1.7,2.6))sfx("킁킁","small","58%");else if(inn(tt,2.6,3.4))sfx("좋은 냄새…","whisper","58%");else if(inn(tt,4.3,5.6))sfx("저 멀리 바다가 보여!","whisper","30%");}},
   {label:"허수아비에게 인사한다",tone:"playful",diff:"hard",diffDesc:"오직 직감에 맡기는 선택",memory:"허수아비에게 인사하다 까마귀에게 깜짝 놀랐다",len:5.4,draw(tt){
     skyB(SKY.morn); cloud(40,40); cloud(146,56);
     if(tt>4.2){ctx.globalAlpha=seg(tt,4.2,5);D(-OX,160,VW,18,"#3fa7d6");D(-OX,160,VW,2,"#d8f4ff");ctx.globalAlpha=1;}
     loop(LY.far,0,148); D(-OX,200,VW,40,"#87b5cc"); loop(LY.field,30,178); country(0);
     for(let fx=-OX+8;fx<W+OX;fx+=24){ D(fx,GY-15,3,15,"#7a502c"); D(fx,GY-15,1,15,"#a87446"); }
     D(-OX,GY-12,VW,2,"#99663a"); D(-OX,GY-6,VW,2,"#875730");
     scarecrow(116,GY,inn(tt,2.2,3.6)?Math.sin(t*10)*.08*(1-seg(tt,2.2,3.6)):0);
     const k=Math.max(0,tt-2.2);[[104,GY-33],[130,GY-33]].forEach(([cx,cy],i)=>{if(tt<2.2)crow(cx,cy,false);else crow(Math.round(cx-k*50-i*10),Math.round(cy-k*55+i*6),true);});
     let x,hop=0,walk=false;if(tt<1.4){x=10+tt*50;walk=true;}else if(tt<2.8){x=80;hop=inn(tt,1.55,1.85)?arc(seg(tt,1.55,1.85))*4:inn(tt,2.2,2.6)?arc(seg(tt,2.2,2.6))*14:0;}else{x=80+(tt-2.8)*45;walk=true;}
     catSide(x,GY-hop,1,walk,9,GY);if(inn(tt,2.2,2.9))bubble(x,GY-16-hop,"!");
     if(inn(tt,1.5,2.2))sfx("냐옹!","small","56%");else if(inn(tt,2.2,3))sfx("까악! 까악!","big","30%");else if(inn(tt,3.3,4.3))sfx("허수아비 아저씨, 안녕!","whisper","62%");else if(inn(tt,4.4,5.4))sfx("바다 냄새가 진해졌다","whisper","30%");}},
  ]},
];

let travel=null, frameSfx=null;
function sfx(a,b,c){frameSfx=[a,b,c];}
function applySfx(a){
  const el=$("sfx"), key=a?a[0]:"";
  const mono=!!(mode==="cut"&&cut&&cut.sc===OPENING&&cut.t<9.5);
  if(el.dataset.k!==key){
    el.dataset.k=key; el.textContent=key; el.className=a?a[1]:""; el.style.top=a?a[2]:"0";
    if(key){
      if(key.includes("덜컹") || key.includes("털썩") || key.includes("쾅")){ AudioEngine.sfx.hit(); Juice.shake(0.55); }
      else if(key.includes("멍!")){ AudioEngine.sfx.bark(); Juice.shake(0.35); }
      else if(key==="3" || key==="2" || key==="1"){ AudioEngine.sfx.click(); }
      else if(key.includes("출발") || key.includes("시작")){ AudioEngine.sfx.chime(); Juice.shake(0.25); }
      else if(key.includes("야옹")){ AudioEngine.sfx.meow(true); }
    }
  }
  el.classList.toggle("mono", mono && !!key);
}
function drawTravel(){
  const T=TRAVEL[travel.k];frameSfx=null;
  if(travel.phase==="done"){D(-OX,0,VW,H,"#0d0b1a");applySfx(null);return;}
  ctx.save();
  if(travel.phase==="branch")T.opts[travel.pick].draw(travel.t);else T.pre.draw(travel.phase==="pre"?travel.t:T.pre.len+travel.t);
  ctx.restore();ctx.globalAlpha=1;
  if(travel.phase==="branch"){const L=T.opts[travel.pick].len;if(travel.t>L-.5){ctx.globalAlpha=Math.min(1,(travel.t-(L-.5))/.5);D(-OX,0,VW,H,"#0d0b1a");ctx.globalAlpha=1;}}
  applySfx(travel.phase==="choose"?null:frameSfx);
}
function playTravel(k){AudioEngine.playBGM("travel");return new Promise(res=>{clearToast();travel={k,phase:"pre",t:0,pick:-1,res};mode="travel";$("hud").hidden=true;$("talkBtn").hidden=true;$("skipBtn").hidden=false;fade(false);});}
function enterChoose(){
  if(!travel||travel.phase!=="pre")return;$("routeLabel").textContent="갈림길";const T=TRAVEL[travel.k];travel.phase="choose";travel.t=0;$("skipBtn").hidden=true;applySfx(null);syncHudBottom();
  $("routeQ").textContent=T.q;const box=$("routeOpts");box.innerHTML="";
  const ord={easy:0,normal:1,hard:2};
  const sorted=T.opts.map((o,i)=>({o,i})).sort((a,b)=>(ord[a.o.diff]??1)-(ord[b.o.diff]??1));
  sorted.forEach(({o,i},pos)=>{
    const df=o.diff||"normal";
    const b=document.createElement("button");b.type="button";b.className="choice route-opt px";b.id="route"+pos;
    const dg=document.createElement("span");dg.className="diff-tag "+df;dg.textContent=DIFF_LABEL[df];
    const body=document.createElement("span");body.className="route-body";
    const tx=document.createElement("span");tx.className="choice-txt";tx.textContent=o.label;
    const sub=document.createElement("small");sub.className="route-sub";
    sub.textContent=o.diffDesc||"";
    body.append(tx,sub);
    b.append(dg,body);b.onclick=()=>{AudioEngine.sfx.click();pickRoute(i);};box.append(b);
  });
  $("route").hidden=false;
  setTimeout(()=>{const b=$("route0");if(b&&matchMedia("(hover:hover)").matches)b.focus({preventScroll:true});},30);
}
function pickRoute(i){
  if(!travel||travel.phase!=="choose")return;const o=TRAVEL[travel.k].opts[i];$("route").hidden=true;
  const df=o.diff||"normal";
  (S.routes||(S.routes={}))[travel.k]=i;
  (S.routeDiff||(S.routeDiff={}))[travel.k]=df;
  S.journal.push({npc:"길 위에서",text:`${o.label} [${DIFF_LABEL[df]}]`,tone:o.tone});
  if(df==="easy"){ addTrait(topTrait()||o.tone, 2, false); }
  else if(df==="hard"){ unlockInstinct(o.tone); }
  S.memories.push(o.memory);save();
  travel.phase="branch";travel.pick=i;travel.t=0;$("skipBtn").hidden=false;
}
async function endTravel(){
  if(!travel||travel.phase!=="branch")return;const r=travel.res;travel.phase="done";$("skipBtn").hidden=true;applySfx(null);
  await fade(true);travel=null;mode="cards";r();
}

/* ---------- ending cutscenes ---------- */
function suahAt(x,y,run,sc=1){
  const b=run&&Math.sin(t*14)>0?1:0;
  ctx.save();
  ctx.translate(Math.round(x),Math.round(y));
  if(sc!==1) ctx.scale(sc,sc);
  ctx.globalAlpha=.28;ell(ctx,0,0,6,2,"#140f28");ctx.globalAlpha=1;
  // alive when standing still, but the body always moves as one piece (no head-only motion): a slow side-to-side shift and a small happy hop every few seconds
  const sway=Math.round(Math.sin(t*1.3)*.8), hop=(!run&&(t%3.6)<.2)?1:0;
  ctx.drawImage(SPR.suah,Math.round(-SPR.suah.width/2)+(run?0:sway),Math.round(-SPR.suah.height-b-hop));
  ctx.restore();
}
function floatHearts(tt,a,x0,y0){if(tt<a)return;for(let k=0;k<6;k++){const ph=((tt-a)*.5+k/6)%1;ctx.globalAlpha=Math.min(1,(tt-a)*2)*(1-ph);heart(Math.round(x0+Math.sin(ph*6+k*2)*10-2),Math.round(y0-ph*50));}ctx.globalAlpha=1;}
/* ---------- ending scenes. Everyone in the yard but the animals is blind to the cat: Suah never turns, the bowl is empty.
   REUNION (arrive) -> [YARD_1 talk] -> name prompt -> STITCH (name on the scarf) -> [YARD_2 talk + a reply] -> FAREWELL (friends) -> FINALE (bowl filled) ---------- */
function yardBack(){   // dusk sea, anchored lighthouse, twilight sky (stars/clouds from skyB), lawn and the red-roofed house
  const g=ctx;
  skyB(SKY.dusk);
  // Glowing setting sun + golden shimmer path on sea
  g.globalAlpha=.22; Cc(150,150,36,"#ff9a5a"); g.globalAlpha=.38; Cc(150,150,22,"#ffd28a"); g.globalAlpha=1; Cc(150,152,12,"#fff0b8");
  D(-OX,156,VW,36,"#3d78a8"); D(-OX,156,VW,14,"#4f8fc0"); D(-OX,156,VW,1,"#ffd28a");
  for(let y=158;y<192;y+=3){const w=Math.round(6+Math.sin(t*3+y)*3+(y-158)*.3);D(150-w,y,w*2,1,"#ffd28a");}
  // Rocky headland + detailed 4-tone lighthouse
  ell(g,169,156,14,4,"#5c6070"); ell(g,169,154,10,3,"#787d8f");
  D(166,126,6,28,"#f5f2eb"); D(166,126,2,28,"#ffffff"); D(166,133,6,4,"#e3524f"); D(166,143,6,4,"#e3524f");
  D(164,123,10,3,"#3a3340"); D(165,120,8,3,"#3a3340"); D(166,121,6,2,"#fff6a0");
  if(Math.sin(t*2.2)>0){g.globalAlpha=.35;Cc(169,122,8,"#fff6a0");g.globalAlpha=1;}
  // Seaside lawn + white garden picket fence + flower bushes & garden lantern flanking Suah's house + stone courtyard
  D(-OX,192,VW,48,"#79ba66"); D(-OX,192,VW,2,"#99d982"); D(-OX,214,VW,26,"#6aa858");
  D(-OX,224,VW,2,"#fff7e6"); D(-OX,231,VW,2,"#e8dec8");
  for(let x=-OX;x<W+OX;x+=10){ D(x,221,3,19,"#d9ceb8"); D(x,221,2,19,"#fff7e6"); }
  [[-124,234],[-54,236],[198,236],[268,234]].forEach(([bx,by])=>{
    ell(g,bx,by,14,7,"#3f8246"); ell(g,bx-2,by-2,10,5,"#5ba65b");
    D(bx-5,by-2,2,2,"#ff9fc0"); D(bx+3,by-1,2,2,"#fff3a0");
  });
  // Cute wooden mailbox beside Suah's yard
  D(168,220,2,20,"#6e4724"); D(164,214,10,7,"#3c76bd"); D(164,214,10,2,"#6ca5e6"); D(172,216,2,3,"#e3524f");
  pave(g,-OX,GY,VW,80,"#e3dac7","#c4baa4","#efe7d6");
  D(-OX,GY,VW,2,"#b5aa96");
  ctx.drawImage(homeImg,-6,52,160,192);
}
const REUNION={len:10.2,draw(tt){
  yardBack();
  if(tt>3.4){D(60,194,28,46,"#ffcf8a");ctx.globalAlpha=.2;D(48,194,52,46,"#ffcf8a");ctx.globalAlpha=1;}
  bowl(ctx,124,GY+3,false);
  const sx=tt>3.6?(tt<5.4?74+seg(tt,3.6,5.4)*32:106):null;
  const sxCat=W+OX+20;
  let cx,hop=0,walk=false;
  if(tt<2.4){cx=sxCat-seg(tt,0,2.4)*(sxCat-150);walk=true;}
  else if(tt<6.4){cx=150;hop=inn(tt,2.5,2.8)?arc(seg(tt,2.5,2.8))*4:inn(tt,3,3.3)?arc(seg(tt,3,3.3))*6:0;}
  else if(tt<8.2){cx=150-seg(tt,6.4,8.2)*12;walk=true;}
  else cx=138;
  if(sx!=null)suahAt(sx,GY,false,2);
  catSide(cx,GY-hop,-1,walk,walk&&tt>6?14:9,GY);
  if(sx!=null&&inn(tt,5.4,6.8))bubble(sx,GY-34,"…");
  if(inn(tt,2.5,3.5))sfx("야옹!","small","58%");
  else if(inn(tt,3.5,5))sfx("끼익… 딸깍","small","30%");
  else if(inn(tt,5.6,7))sfx("야옹…!","whisper","54%");
  else if(inn(tt,7.6,9.6))sfx("수아는 바다만 바라본다…","whisper","30%");
}};
const STITCH_FONT='"Galmuri11","Malgun Gothic",system-ui,sans-serif';
const STITCH={len:7.6,draw(tt){
  const g=ctx;
  // Warm lamplit wooden sewing table atmosphere (smooth radial glow, no hard grey circles)
  D(-OX,0,VW,H,"#261c33");
  if(typeof g.moveTo==="function"){
    const rad=g.createRadialGradient(90,136,12,90,136,136);
    rad.addColorStop(0,"rgba(255,228,165,0.28)");
    rad.addColorStop(0.55,"rgba(255,204,132,0.12)");
    rad.addColorStop(1,"rgba(255,204,132,0)");
    g.fillStyle=rad; g.fillRect(-OX,0,VW,206);
  }
  D(-OX,206,VW,114,"#593b28"); D(-OX,206,VW,3,"#85593c");
  for(let y=218;y<H;y+=16) D(-OX,y,VW,1,"#452d1e");
  // Cute spool of cream thread & red pincushion on the sewing table
  D(-20,218,16,22,"#8a5a30"); D(-18,221,12,16,"#fff4dc"); D(-22,216,20,3,"#b8824d"); D(-22,238,20,3,"#b8824d");
  ell(g,188,236,12,4,"rgba(20,12,18,0.28)"); circ(g,188,230,9,"#d94c5a"); circ(g,186,227,4,"#f57a86");
  D(184,218,1,8,"#d8d8e8"); Cc(184,217,2,"#ffd35c"); D(192,220,1,7,"#d8d8e8"); Cc(192,219,2,"#8fd3ff");
  // Textured woven crimson scarf with fringed ends & stitched hems
  D(14,98,152,92,"rgba(16,10,24,0.32)");
  D(16,96,148,92,"#e04348"); D(16,96,148,6,"#f56c6e"); D(16,182,148,6,"#a8242b");
  g.globalAlpha=0.14;
  for(let y=106;y<180;y+=4) for(let x=18+((y&4)?2:0);x<162;x+=6) D(x,y,3,2,"#8a1820");
  g.globalAlpha=1;
  for(let x=20;x<160;x+=6){ D(x,103,3,1,"#ffd35c"); D(x,180,3,1,"#ffd35c"); }
  // Scarf fringe tassels on left & right
  for(let fy=102;fy<182;fy+=8){ D(8,fy,8,4,"#c43138"); D(164,fy,8,4,"#c43138"); }
  const name=S.cat, prog=seg(tt,.9,5.2);
  ctx.save();ctx.font="20px "+STITCH_FONT;ctx.textAlign="center";ctx.textBaseline="middle";
  const tw=ctx.measureText(name).width, x0=90-tw/2;
  ctx.beginPath();ctx.rect(x0-3,120,tw*prog+6,40);ctx.clip();
  ctx.fillStyle="#7a1c1c";ctx.fillText(name,91,141);
  ctx.fillStyle="#fff4dc";ctx.fillText(name,90,140);
  ctx.restore();
  for(let x=Math.round(x0);x<x0+tw*prog;x+=6)D(x,154,3,1,"#fff4dc");
  if(tt<5.6){const nx=Math.round(x0+tw*prog),ny=146+Math.round(Math.sin(t*10)*3);D(nx,ny-8,1,16,"#e6e8f5");D(nx-1,ny-8,3,2,"#fff4dc");ctx.globalAlpha=.75;D(nx+1,ny+6,26,1,"#fff4dc");ctx.globalAlpha=1;}
  if(tt>5.4&&Math.sin(t*7)>0){sparkle(60,112,1);sparkle(120,168,1);}
  floatHearts(tt,5.8,90,100);
  if(inn(tt,.2,.9))sfx("바늘 한 땀, 한 땀…","whisper","24%");else if(inn(tt,5.6,7.2))sfx("다 됐다!","whisper","24%");
}};
const FAREWELL={len:11.8,draw(tt){
  const g=ctx;
  skyB(SKY.dusk);
  // Glowing sunset orb + shimmering golden ocean path + distant headland lighthouse
  g.globalAlpha=.20; Cc(150,150,36,"#ff9a5a"); g.globalAlpha=.38; Cc(150,150,22,"#ffd28a"); g.globalAlpha=1; Cc(150,152,12,"#fff0b8");
  D(-OX,150,VW,34,"#3d78a8"); D(-OX,150,VW,14,"#4f8fc0"); D(-OX,150,VW,1,"#ffd28a");
  for(let y=154;y<182;y+=3){const w=Math.round(5+Math.sin(t*3+y)*3+(y-154)*.3);D(150-w,y,w*2,1,"#ffd28a");}
  ell(g,169,150,12,3,"#5c6070"); D(167,128,4,22,"#f5f2eb"); D(167,134,4,3,"#e3524f"); D(167,142,4,3,"#e3524f"); D(166,125,6,3,"#3a3340");
  // Lush wildflower seaside meadow + shaded white picket fence + staggered stone path
  D(-OX,182,VW,50,"#79ba66"); D(-OX,182,VW,2,"#99d982");
  for(let fx=-OX+6;fx<W+OX;fx+=18){ D(fx,190+(fx%7),2,2,"#ff9fc0"); D(fx+9,198+(fx%5),2,2,"#fff3a0"); }
  D(-OX,209,VW,2,"#d9ceb8"); D(-OX,210,VW,2,"#fff7e6"); D(-OX,220,VW,2,"#fff7e6");
  for(let x=-OX;x<W+OX;x+=10){ D(x,205,3,27,"#d9ceb8"); D(x,205,2,27,"#fff7e6"); D(x+1,204,1,1,"#ffffff"); }
  pave(g,-OX,232,VW,H-232,"#e3dac7","#c4baa4","#efe7d6"); D(-OX,232,VW,2,"#b5aa96");
  const F=[["gugu",8,"구구 · 잘 가라구, 반짝이 친구!"],["mongsil",42,"몽실 · 허허, 알고 있었다네…"],["chizu",76,"치즈 · 단골 고양이님, 안녕히… 찍."],["kkwak",110,"꽥순 · 고마웠어, 꽥."],["kkiruk",144,"끼룩 · 하늘에서 지켜볼게, 끼룩!"]];
  F.forEach(([k,x,line],i)=>{
    const a=.8+i*1.8, p=seg(tt,a,a+.6); if(p<=0) return;
    ctx.globalAlpha=p; shadow(x+16,230,9); ctx.drawImage(SPR[k],x,198+Math.round((1-p)*8),32,32); ctx.globalAlpha=1;
    if(inn(tt,a+.4,a+1.9)) sfx(line,"whisper","22%");
  });
  catFront(90,276,"catBack");
  for(let k=0;k<8;k++){const ph=(tt*.25+k/8)%1;ctx.globalAlpha=(1-ph)*.75;D(Math.round(90+Math.sin(k*2.3+ph*5)*16),Math.round(272-ph*64),2,2,k%2?"#fff6a0":"#bff3ee");}ctx.globalAlpha=1;
}};
function ghostCat(x,y,dir,a){   // the cat, slowly turning to light
  ctx.globalAlpha=a;ctx.save();ctx.translate(Math.round(x),Math.round(y));if(dir<0)ctx.scale(-1,1);
  catTail(ctx,false,false,false,0);drawCatLean(ctx,SPR.catSide,-8,-16,.6,1);ctx.restore();ctx.globalAlpha=1;
}
const FINALE={len:11,draw(tt){
  const g=ctx;
  skyB(SKY.night);
  // Glowing crescent moon with layered halo (positioned in top sky band above roof) + moonlit ocean shimmer path
  g.globalAlpha=0.14; Cc(40,34,20,"#ffe9a8"); g.globalAlpha=0.22; Cc(40,34,13,"#fff4c2"); g.globalAlpha=1;
  Cc(40,34,9,"#fff3c4"); Cc(44,31,8,SKY.night[0]);
  D(-OX,156,VW,36,"#173257"); D(-OX,156,VW,14,"#1f4370"); D(-OX,156,VW,1,"#5b8ec2");
  for(let y=160;y<192;y+=3){const w=Math.round(4+Math.sin(t*2+y)*2+(y-160)*.18);D(40-w,y,w*2,1,"#fff1c4");}
  // Anchored moonlit lighthouse with sweeping beacon glow
  ell(g,169,156,14,4,"#272a3b"); ell(g,169,154,10,3,"#3c4159");
  D(166,126,6,28,"#e8e8f0"); D(166,126,2,28,"#ffffff"); D(166,133,6,4,"#c94a47"); D(166,143,6,4,"#c94a47");
  D(164,123,10,3,"#2b2538"); D(165,120,8,3,"#2b2538"); D(166,121,6,2,"#fff6a0");
  if(typeof g.moveTo==="function"){
    const rad=g.createRadialGradient(169,122,2,169,122,22);
    const a=.38+.14*Math.sin(t*2.4);
    rad.addColorStop(0,`rgba(255,246,160,${a.toFixed(3)})`); rad.addColorStop(1,"rgba(255,246,160,0)");
    g.fillStyle=rad; g.fillRect(147,100,44,44);
  }
  // Moonlit seaside lawn + garden picket fence + night bushes + staggered dark stone courtyard paving
  D(-OX,192,VW,48,"#274032"); D(-OX,192,VW,2,"#3b5e4a");
  D(-OX,224,VW,2,"#707b8f"); D(-OX,231,VW,2,"#535c6e");
  for(let x=-OX;x<W+OX;x+=10){ D(x,221,3,19,"#464f61"); D(x,221,2,19,"#6c778c"); }
  [[-124,234],[-54,236],[198,236],[268,234]].forEach(([bx,by])=>{ ell(g,bx,by,14,7,"#1c3026"); ell(g,bx-2,by-2,10,5,"#2a4738"); });
  pave(g,-OX,GY,VW,80,"#394252","#2b3240","#4a5569"); D(-OX,GY,VW,2,"#5a667d");
  ctx.drawImage(homeNight,-6,52,160,192);
  D(60,194,28,46,"#ffcf8a"); ctx.globalAlpha=.24; D(48,194,52,46,"#ffcf8a"); ctx.globalAlpha=.14; ell(g,74,GY+6,32,8,"#ffcf8a"); ctx.globalAlpha=1;
  const full=tt>3.2;
  bowl(ctx,124,GY+3,full);
  if(full){ctx.globalAlpha=.18+.06*Math.sin(t*3);Cc(124,GY-2,13,"#ffcf8a");ctx.globalAlpha=1;}
  suahAt(106,GY,false,2);
  if(inn(tt,1.4,3.2))for(let k=0;k<6;k++){const ph=((tt-1.4)*1.6+k/6)%1;D(Math.round(118+ph*6+(k%2)),Math.round(GY-16+ph*15),1,1,"#d9a26a");}
  ghostCat(140,GY,-1,1-.75*seg(tt,5.6,9.4));
  if(tt>5.6)for(let k=0;k<10;k++){const ph=((tt-5.6)*.3+k/10)%1;ctx.globalAlpha=(1-ph)*.85;D(Math.round(140+Math.sin(k*2+ph*6)*9),Math.round(GY-10-ph*68),2,2,k%2?"#fff6a0":"#bff3ee");}ctx.globalAlpha=1;
  floatHearts(tt,3.4,118,GY-34);
  if(inn(tt,2,4.2))sfx("고마워, 와 줘서.","whisper","24%");
  else if(inn(tt,6,8))sfx("사랑받았던 곳에","small","24%");
  else if(inn(tt,8,10.4))sfx("마지막 인사를 하고 왔어요.","small","24%");
}};
let cut=null;
function playCut(sc){return new Promise(res=>{clearToast();setPad(null);cut={sc,t:0,res,done:false};mode="cut";$("hud").hidden=true;$("talkBtn").hidden=true;$("skipBtn").hidden=false;fade(false);});}
async function endCut(){if(!cut||cut.done)return;cut.done=true;$("skipBtn").hidden=true;applySfx(null);await fade(true);const r=cut.res;cut=null;r();}
function drawCut(){
  if(cut.done){D(-OX,0,VW,H,"#0d0b1a");return;}
  frameSfx=null;ctx.save();cut.sc.draw(cut.t);ctx.restore();ctx.globalAlpha=1;
  const L=cut.sc.len;if(cut.t>L-.5){ctx.globalAlpha=Math.min(1,(cut.t-(L-.5))/.5);D(-OX,0,VW,H,"#0d0b1a");ctx.globalAlpha=1;}
  applySfx(frameSfx);
}

/* ---------- houses: the opening's home and stage 5 share this drawing, so the clues always match ---------- */
const ROOF={red:"#e3524f",blue:"#4a7fd6",yellow:"#f2c14e",green:"#5fae6a"};
const ROOF_D={red:"#b83c3a",blue:"#2f5fae",yellow:"#c9982f",green:"#3f8a4c"};
const DOOR={blue:"#3d7fd6",green:"#4f9f5a",brown:"#8a5a30",yellow:"#e0b040"};
function pot(g,x,y,kind){
  R(g,x-4,y-7,9,7,"#c46a3a"); R(g,x-5,y-8,11,2,"#d9824f"); R(g,x-4,y-3,9,1,"#a8542c");
  if(kind==="sun"){ R(g,x,y-20,1,12,"#4f8f3a"); R(g,x-3,y-14,3,1,"#5fa84a"); R(g,x+1,y-12,3,1,"#5fa84a");
    R(g,x-3,y-25,7,5,"#ffcf3d"); R(g,x-2,y-26,5,7,"#ffcf3d"); R(g,x-1,y-24,3,3,"#7a4a2a"); }
  else if(kind==="cactus"){ R(g,x-1,y-19,3,11,"#4f9f5a"); R(g,x-4,y-16,2,5,"#4f9f5a"); R(g,x-4,y-12,3,1,"#4f9f5a");
    R(g,x+3,y-15,2,4,"#4f9f5a"); R(g,x+2,y-12,2,1,"#4f9f5a"); R(g,x,y-18,1,1,"#8fd88a"); }
  else if(kind==="tulip"){ R(g,x,y-16,1,8,"#4f8f3a"); R(g,x-2,y-20,5,4,"#ff8fb1"); R(g,x-2,y-21,1,1,"#ff8fb1"); R(g,x+2,y-21,1,1,"#ff8fb1"); }
}
function house(g,x,gy,h){ // 70 wide, ground at gy; roof peak at gy-72, chimney top at gy-78
  const w=70, wh=50, top=gy-wh, rc=ROOF[h.roof], rd=ROOF_D[h.roof];
  // Brick chimney with mortar cap
  R(g,x+50,top-26,8,14,"#8f7b6d"); R(g,x+50,top-26,2,14,"#b09a89"); R(g,x+49,top-28,10,3,"#6b5a4e");
  // Stucco wall with timber corner trim, eaves shadow & stone plinth
  R(g,x+5,top,w-10,wh,h.wall||"#fff1d6");
  R(g,x+5,top,w-10,4,"rgba(0,0,0,.13)");
  R(g,x+5,top,2,wh,"rgba(0,0,0,.06)"); R(g,x+w-7,top,2,wh,"rgba(0,0,0,.09)");
  R(g,x+5,gy-4,w-10,4,"#cfc5b0"); R(g,x+5,gy-4,w-10,1,"#ebe2ce");
  // Shingled pitched roof with subtle stagger ticks & bright ridge highlight
  for(let i=0;i<22;i++){
    const wd=Math.round(12+i*(w+2-12)/21), rx=Math.round(x+w/2-wd/2);
    R(g,rx,top-22+i,wd,1,(i%5===4)?rd:rc);
    if(i%5===2 && wd>18) for(let sx=rx+4;sx<rx+wd-4;sx+=7) R(g,sx,top-22+i,1,2,rd);
  }
  R(g,Math.round(x+w/2-6),top-22,12,2,"rgba(255,255,255,.22)");
  R(g,x-1,top-1,w+2,2,rd);
  // Paned windows with shutters, glass shine & tiny flower boxes
  [[x+11,top+10],[x+w-25,top+10]].forEach(([wx,wy])=>{
    R(g,wx-3,wy,2,10,rd); R(g,wx+15,wy,2,10,rd);
    R(g,wx-1,wy-1,16,12,"#5a4a5a"); R(g,wx,wy,14,10,"#8fd3ff");
    R(g,wx,wy,14,2,"#c7eeff"); R(g,wx+6,wy,2,10,"#5a4a5a"); R(g,wx,wy+5,14,1,"#5a4a5a");
    R(g,wx+1,wy+1,3,2,"#ffffff");
    R(g,wx-1,wy+11,16,2,"#8a5a30"); R(g,wx+1,wy+10,3,1,"#4f9648"); R(g,wx+6,wy+10,2,1,"#ff9fc0"); R(g,wx+10,wy+10,3,1,"#4f9648");
  });
  // Paneled front door with transom accent, brass knob & stone porch step
  const dx=x+w/2-7;
  R(g,dx-1,gy-25,16,25,"#4a3c4a"); R(g,dx,gy-24,14,24,DOOR[h.door]);
  R(g,dx+2,gy-22,10,7,"rgba(255,255,255,.22)"); R(g,dx+2,gy-13,10,9,"rgba(0,0,0,.14)");
  R(g,dx+10,gy-12,2,2,"#ffcf3d");
  R(g,dx-3,gy-2,20,3,"#cfc6b0"); R(g,dx-3,gy-2,20,1,"#f2ead8");
  pot(g,x+w/2+17,gy,h.pot);
}
const HOME={roof:"red",door:"blue",pot:"sun",wall:"#fff6e0"};
const homeImg=mkLayer(80,96,g=>house(g,5,94,HOME));
const homeNight=mkLayer(80,96,g=>{house(g,5,94,HOME);g.globalCompositeOperation="source-atop";g.fillStyle="rgba(20,16,58,.45)";g.fillRect(0,0,80,96);});
// home drawn at 2x: roof (16,82)-(164,134), door (72,180)-(108,234), pot (112,176)-(138,234)
function drawHome(){ ctx.drawImage(homeImg,10,44,160,192); }
function hl(x,y,w,h,col){ // pulsing corner brackets
  const o=Math.round(Math.sin(t*8)*1.5)+2, c=col||"#ffcf3d", L=7;
  x-=o; y-=o; w+=o*2; h+=o*2;
  [[x,y,1,1],[x+w,y,-1,1],[x,y+h,1,-1],[x+w,y+h,-1,-1]].forEach(([px,py,sx,sy])=>{ R(ctx,sx>0?px:px-L,sy>0?py:py-2,L,2,c); R(ctx,sx>0?px:px-2,sy>0?py:py-L,2,L,c); });
}
function sideSpr(x,y,dir,walk,a,b,h,w){
  const sprA = a || SPR.catSide;
  const sprB = b || SPR.catSideB;
  const sw = w || (sprA && sprA.width) || 16;
  const sh = h || (sprA && sprA.height) || 16;
  const bounce = (walk && Math.sin(t*24)>0) ? 1 : 0;
  shadow(x, y, Math.max(6, 8 - bounce));
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y - bounce));
  if(dir<0) ctx.scale(-1, 1);
  const fr = walk && Math.sin(t*12)>0;
  if(sprA===SPR.catSide || sprA===SPR.straySide){
    catTail(ctx, sprA===SPR.straySide, !!walk, !!walk, 0);
    drawCatLean(ctx, fr?sprB:sprA, -Math.floor(sw/2), -sh, walk ? 1.4+Math.sin(t*24)*0.6 : 0.6, 1);
  } else ctx.drawImage(fr?sprB:sprA, -Math.floor(sw/2), -sh);
  ctx.restore();
}
/* ---------- opening: on moving day Suah shows the drawing of the new house ---------- */
// drawing frame: house at 2x inside a paper sheet; roof (16,100)-(164,150), door (72,196)-(108,250), pot (112,192)-(138,250)
function drawMovingScene(tt){
  // Warm striped cozy bedroom wallpaper + crown molding & wooden baseboard
  D(-OX,0,VW,H,"#e8d7bf"); for(let x=0-24*Math.ceil(OX/24);x<W+OX;x+=24) D(x,0,1,262,"#dcc8ac");
  D(-OX,0,VW,6,"#c4a27c"); D(-OX,6,VW,2,"#9e7a56"); // crown molding
  D(-OX,255,VW,7,"#b88c60"); D(-OX,255,VW,2,"#d9b186"); D(-OX,261,VW,1,"#7a5432"); // wooden baseboard
  D(-OX,262,VW,58,"#c9a27a"); for(let y=270;y<H;y+=10) D(-OX,y,VW,1,"#b48d66");
  // Cozy wide-mode room details: sunlit window on left, moving boxes & potted plant on right (none clipped behind frame!)
  if(OX>24){
    // Sunlit bedroom window with curtains on left wall
    D(-144,72,62,78,"#8c5e34"); D(-140,76,54,70,"#bfe6f7"); D(-140,76,54,14,"#e0f5ff");
    D(-140,126,54,20,"#8fd3ff"); D(-114,76,2,70,"#8c5e34"); D(-140,110,54,2,"#8c5e34");
    D(-148,68,70,4,"#6e4724"); D(-144,72,14,82,"#f5e8d0"); D(-96,72,14,82,"#f5e8d0");
    D(-146,150,66,4,"#a87446");
    // Stacked moving-day boxes on left & right of the frame
    stationCrate(ctx,-66,226,28,36); stationCrate(ctx,-36,240,22,22);
    stationCrate(ctx,194,232,26,30); stationCrate(ctx,222,240,22,22);
    // Small cozy wooden side table with potted plant & photo on right
    D(258,208,42,54,"#8a5a30"); D(256,204,46,5,"#b57e4a"); D(262,214,34,18,"#6e4724"); D(262,236,34,18,"#6e4724");
    D(277,222,4,2,"#e0b040"); D(277,244,4,2,"#e0b040");
    D(272,190,14,14,"#c46d45"); D(271,188,16,3,"#db8458");
    Cc(279,180,10,"#4a9c52"); Cc(275,176,6,"#78c973");
  }
  // picture frame: wire on a nail, wooden frame with bevel and grain, gold liner, cream mat (the drawing itself keeps its coordinates)
  D(89,52,3,3,"#c9a02a"); for(let i=0;i<=56;i++){ const yy=55+Math.round(i*11/56); D(90-i,yy,1,1,"#8a7a6a"); D(90+i,yy,1,1,"#8a7a6a"); }
  D(5,70,178,196,"rgba(70,48,32,.28)");
  D(1,66,178,196,"#7a4a28"); D(1,66,178,3,"#b0703e"); D(1,66,3,196,"#a8683a"); D(1,259,178,3,"#4f2f18"); D(176,66,3,196,"#5e381d");
  for(let y=72;y<256;y+=9){ D(4,y,2,5,"#6a3f21"); D(173,y,2,5,"#6a3f21"); }
  for(let x=10;x<170;x+=11){ D(x,68,6,1,"#8a5a32"); D(x+3,262-5,6,1,"#5e381d"); }
  [[1,66],[172,66],[1,255],[172,255]].forEach(([cx,cy])=>{ D(cx,cy,7,7,"#8a5a32"); D(cx+1,cy+1,5,5,"#b0703e"); D(cx+3,cy+3,1,1,"#e0b040"); });
  D(8,73,164,182,"#e0b040"); D(9,74,162,180,"#fffaf0");
  D(10,82,160,120,"#bfe6f7"); D(10,170,160,30,"#3fa7d6"); for(let k=0;k<6;k++) if(Math.sin(t*3+k)>.2) D(16+k*26,178+(k%3)*6,6,1,"#ffffff");
  D(10,202,160,52,"#9fd98a"); Cc(150,104,9,"#ffcf3d");
  ctx.drawImage(homeImg,0,14,80,82,10,88,160,164);
  const idle=tt<0;
  if(!idle){
    if(inn(tt,1.2,2.75)){ hl(16,100,148,50,"#242424"); sfx("???","big","11%"); }
    else if(inn(tt,2.8,4.35)){ hl(72,196,36,54,"#242424"); sfx("???","big","11%"); }
    else if(inn(tt,4.4,5.95)){ hl(112,192,26,58,"#242424"); sfx("???","big","11%"); }
    else if(inn(tt,.2,1.2)) sfx("“……야, 이게 우리 새 집이래!”","whisper","11%");
    else if(inn(tt,6,7.4)) sfx("“바다가 보이는 해솔마을이야!”","whisper","11%");
    else if(inn(tt,7.4,9.1)) sfx("그날 밤, 이삿짐 트럭에서…","whisper","11%");
  }
  // Suah and the cat sit big in the foreground (girl 5x, cat 3x), so the moving-day moment reads clearly
  ctx.save(); ctx.translate(44,298); ctx.scale(5,5); suahAt(0,0,false); ctx.restore();
  ctx.save(); ctx.translate(126,298); ctx.scale(3,3); catFront(0,0,"cat"); ctx.restore();
  if(Math.sin(t*2)>.2) heart(88,236+Math.round(Math.sin(t*3)));
  // First cutscene is a faded monochrome memory so house colors don't leak early
  ctx.save(); ctx.globalCompositeOperation="saturation"; ctx.fillStyle="#808080"; ctx.fillRect(-OX,0,VW,H); ctx.restore();
  if(!idle&&tt>8.9){ ctx.globalAlpha=seg(tt,8.9,9.5); D(-OX,0,VW,H,"#0d0b1a"); ctx.globalAlpha=1; }
}
const OPENING={len:18.5,draw(tt){ if(tt<9.5) drawMovingScene(tt); else drawIntro(tt-9.5); }};
const MEAL={len:6.4,draw(tt){
  const g=ctx;
  // Golden-hour twilight sky (stars & sunset clouds from skyB) + glowing setting sun
  skyB(SKY.dusk);
  g.globalAlpha=0.22; Cc(90,146,42,"#ff9a5a"); g.globalAlpha=0.35; Cc(90,146,24,"#ffd080"); g.globalAlpha=1;
  Cc(90,146,12,"#fff2b8");
  // Distant dusk city skyline with soft warm atmospheric veil
  loop(skyline,0,108);
  g.globalAlpha=0.18; D(-OX,136,VW,34,"#ff9a62"); g.globalAlpha=1;
  // Sleek overhead station canopy eaves + spaced vintage hanging station pendant lamps
  D(-OX,0,VW,10,"#201933"); D(-OX,10,VW,3,"#382f54"); D(-OX,13,VW,1,"#574c7d");
  for(let lx=-OX+48;lx<W+OX-24;lx+=108){
    // Soft subtle warm downward glow cone (drawn behind the lamp so the shade stays crisp)
    if(typeof g.moveTo==="function"){
      const rad=g.createRadialGradient(lx+1,31,1,lx+1,36,24);
      const a=.24+.04*Math.sin(t*3+lx);
      rad.addColorStop(0,`rgba(255,240,180,${a.toFixed(3)})`);
      rad.addColorStop(0.5,`rgba(255,220,140,${(a*.35).toFixed(3)})`);
      rad.addColorStop(1,"rgba(255,210,120,0)");
      g.fillStyle=rad; g.fillRect(lx-24,26,50,36);
    }
    // Hanging iron stem + flared vintage enamel lampshade + glowing bulb
    D(lx,13,2,12,"#423861"); D(lx,13,1,12,"#6c6194");
    D(lx-4,24,10,2,"#2a2342"); D(lx-6,26,14,3,"#362d54"); D(lx-5,26,12,1,"#5d5285");
    D(lx-2,29,6,2,"#ffe49e"); D(lx-1,29,4,2,"#fff9db");
  }
  // Detailed corrugated red freight car behind the cats
  D(-OX,164,VW,80,"#ba4f41"); D(-OX,164,VW,4,"#e07563"); D(-OX,168,VW,2,"#8c342b");
  D(-OX,234,VW,10,"#8c342b"); D(-OX,228,VW,3,"#ffd35c"); // livery stripe
  for(let x=6-16*Math.ceil(OX/16);x<W+OX;x+=16){
    D(x,170,2,58,"#9c3d32"); D(x+2,170,1,58,"rgba(255,255,255,0.12)");
  }
  // Open sliding cargo doorway with iron rail, glowing interior & crates
  D(114,176,46,3,"#38282b");
  D(120,179,34,65,"#241618"); D(123,182,28,62,"#422d22");
  g.globalAlpha=0.18; ell(g,137,244,24,7,"#ffcf78"); g.globalAlpha=1;
  stationCrate(g,126,226,20,16);
  // Vintage hanging station name plate on left
  D(12,184,38,14,"#1e3b63"); D(13,185,36,12,"#2f5f9a"); D(15,187,32,8,"#fff4dc");
  D(18,189,4,4,"#2f5f9a"); D(25,190,18,2,"#2f5f9a");
  // Staggered stone station platform + tactile yellow safety strip
  pave(g,-OX,244,VW,76,"#d6c1aa","#baa188","#e6d3be");
  D(-OX,244,VW,4,"#f2c94c"); for(let x=2-6*Math.ceil(OX/6);x<W+OX;x+=6) D(x,245,3,2,"#d6a329");
  D(-OX,248,VW,2,"rgba(30,20,16,0.16)");
  // Cozy wooden feast table with cast shadow, checkered cloth & ceramic fish plates
  ell(g,90,254,34,5,"rgba(30,20,16,0.28)");
  D(64,244,5,10,"#6e4724"); D(65,244,2,10,"#8f5f34");
  D(111,244,5,10,"#6e4724"); D(112,244,2,10,"#8f5f34");
  D(59,231,62,13,"#8a5a30"); D(60,231,60,11,"#c9945a"); D(60,231,60,2,"#e8bc84");
  // Festive red-and-cream table runner
  for(let cx=68;cx<112;cx+=4){
    D(cx,232,4,4,((cx/4)&1)?"#e86675":"#fff5e4");
    D(cx,236,4,4,((cx/4)&1)?"#fff5e4":"#e86675");
  }
  const n=8-Math.floor(seg(tt,.8,4.6)*8);
  // Crisp white plates + remaining fish
  for(let p=0;p<4;p++) D(69+p*10,230,8,2,"#fffaf0");
  for(let i=0;i<n;i++) ctx.drawImage(SPR[FISH[i%3].key],70+(i%4)*10,224-Math.floor(i/4)*5);
  if(n<8) for(let i=0;i<8-n;i++){ D(70+i*5,229,4,1,"#e8e2d5"); }
  const munch=inn(tt,.8,4.6);
  sideSpr(48,248,1,false,SPR.catSide,SPR.catSideB);
  sideSpr(132,248-(munch&&Math.sin(t*12+1.6)>0?1:0),-1,false,SPR.straySide,SPR.straySideB);
  if(munch) sfx("냠냠… 냠냠","small","40%"); else if(tt>=4.6){ sfx("배부르다냥~","whisper","40%"); floatHearts(tt,4.6,90,214); }
}};

/* ---------- STAGE 01: crossy road ---------- */
const rowY=r=>298-r*30, colX=c=>10+c*20;
const ROAD_ROWS=[1,2,3,5,6];          // row 0 start, 4 median (checkpoint), 7 goal
const S1_ROUNDS=[
  {name:"첫 번째 도로", lanes:[[1,34,"car"],[-1,44,"car"],[1,38,"car"],[-1,48,"car"],[1,36,"car"]], gap:[56,96]},
  {name:"버스가 다니는 도로", lanes:[[1,46,"mix"],[-1,60,"mix"],[1,52,"motoMix"],[-1,66,"mix"],[1,50,"mix"]], gap:[52,96]},
  {name:"오토바이가 쌩쌩!", lanes:[[1,54,"motoMix"],[-1,86,"moto"],[1,62,"motoMix"],[-1,68,"mix"],[1,90,"moto"]], gap:[50,90], surge:true},
];
const CAR_COLS=["#ff7a59","#4fc3f7","#ffcf3d","#8fd88a","#c9a8ff","#ff8fb1"];
const MOTO_COLS=["#e3524f","#ff9f43","#2bb3a8","#9b7ff0","#ffd35c"];
const BUS_COLS=["#3d7fd6","#3d9968","#e6a632"];
function drawCar(x,y,c,dir){
  x=Math.round(x); y=Math.round(y);
  const w=c.w, h=c.h;
  // Headlight beam projecting onto the dark road
  if(typeof ctx.moveTo==="function"){
    const hx = dir>0 ? x+w : x;
    const hy = y + h/2;
    const beamLen = (c.k==="truck"||c.k==="bus") ? 34 : (c.k==="moto" ? 22 : 28);
    ctx.save();
    const grad = ctx.createLinearGradient(hx, hy, hx + dir*beamLen, hy);
    grad.addColorStop(0, "rgba(255, 245, 160, 0.30)");
    grad.addColorStop(1, "rgba(255, 245, 160, 0.0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(hx, y + 1);
    ctx.lineTo(hx + dir*beamLen, y - 4);
    ctx.lineTo(hx + dir*beamLen, y + h + 4);
    ctx.lineTo(hx, y + h - 1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Soft ground shadow beneath vehicle
  R(ctx, x+1, y+2, w, h, "rgba(10,8,24,0.38)");

  if(c.k==="moto"){
    // Tires & chrome exhaust
    R(ctx, x, y+3, w, 4, "#1b172e");
    R(ctx, dir>0?x:x+w-4, y+2, 4, 1, "#9aa3bf");
    // Painted bike fairing & seat
    R(ctx, x+2, y+2, w-4, 6, c.col);
    R(ctx, x+3, y+2, w-6, 2, "rgba(255,255,255,0.32)");
    R(ctx, x+3, y+6, w-6, 2, "rgba(0,0,0,0.22)");
    // Handlebars
    const hbx = dir>0 ? x+w-5 : x+4;
    R(ctx, hbx, y, 1, h, "#2b2542"); R(ctx, hbx, y, 1, 2, "#b5bdd4"); R(ctx, hbx, y+h-2, 1, 2, "#b5bdd4");
    // Rider jacket shoulders + glossy shaded helmet with visor
    const rx = dir>0 ? x+5 : x+w-10;
    R(ctx, rx-1, y+1, 6, 8, "#2a2440");
    R(ctx, rx, y+2, 4, 6, "#464d70");
    R(ctx, rx+1, y+2, 4, 6, "#fff4e0"); R(ctx, rx+1, y+2, 4, 2, "#ffffff");
    R(ctx, dir>0?rx+4:rx+1, y+3, 1, 4, "#2d3b59"); // helmet visor
    // Headlight & red taillight
    R(ctx, dir>0?x+w-1:x, y+4, 1, 2, "#fff8c4");
    R(ctx, dir>0?x:x+w-1, y+4, 1, 2, "#ff5964");
    return;
  }

  // 4 dark rubber tires peeking out top & bottom
  const t1 = x+4, t2 = x+w-9;
  R(ctx, t1, y-1, 5, 2, "#19152b"); R(ctx, t2, y-1, 5, 2, "#19152b");
  R(ctx, t1, y+h-1, 5, 2, "#19152b"); R(ctx, t2, y+h-1, 5, 2, "#19152b");

  if(c.k==="bus"){
    // Rounded city bus chassis with 3-tone roof & side window strips
    R(ctx, x+1, y, w-2, h, c.col); R(ctx, x, y+1, w, h-2, c.col);
    R(ctx, x+1, y, w-2, 2, "rgba(255,255,255,0.34)");
    R(ctx, x+1, y+h-2, w-2, 2, "rgba(0,0,0,0.26)");
    // Cream roof panel + twin rooftop AC units with slatted vents
    const roofX = dir>0 ? x+3 : x+8;
    R(ctx, roofX, y+3, w-11, h-6, "#ede8da");
    R(ctx, roofX+1, y+3, w-13, 2, "#ffffff");
    [roofX+5, roofX+w-22].forEach(ax=>{
      R(ctx, ax, y+5, 8, h-10, "#9fa6bf"); R(ctx, ax+1, y+6, 6, h-12, "#c6cde0");
      R(ctx, ax+2, y+7, 4, 1, "#5c6480"); R(ctx, ax+2, y+h-8, 4, 1, "#5c6480");
    });
    // Panoramic front windshield + rear glass + side window dashes
    const wsX = dir>0 ? x+w-6 : x+2;
    R(ctx, wsX, y+2, 4, h-4, "#231e42");
    R(ctx, wsX+(dir>0?2:1), y+3, 1, 5, "#8fd3ff"); // glass glint
    const rwX = dir>0 ? x+1 : x+w-3;
    R(ctx, rwX, y+3, 2, h-6, "#231e42");
    // Side mirrors
    const mx = dir>0 ? x+w-5 : x+4;
    R(ctx, mx, y-1, 2, 1, "#2a2442"); R(ctx, mx, y+h, 2, 1, "#2a2442");
  } else if(c.k==="truck"){
    // Separate cab + ribbed cargo box truck
    const cabW = 13, boxW = w - cabW - 1;
    const cabX = dir>0 ? x+w-cabW : x;
    const boxX = dir>0 ? x : x+cabW+1;
    // Cab
    R(ctx, cabX+1, y, cabW-2, h, c.col); R(ctx, cabX, y+1, cabW, h-2, c.col);
    R(ctx, cabX+1, y, cabW-2, 2, "rgba(255,255,255,0.34)");
    R(ctx, cabX+1, y+h-2, cabW-2, 2, "rgba(0,0,0,0.26)");
    const wsX = dir>0 ? cabX+cabW-6 : cabX+2;
    R(ctx, wsX, y+2, 4, h-4, "#231e42"); R(ctx, wsX+(dir>0?2:1), y+3, 1, 5, "#8fd3ff");
    // Ribbed cargo container
    R(ctx, boxX, y, boxW, h, "#e8e2d0");
    R(ctx, boxX, y, boxW, 2, "#ffffff"); R(ctx, boxX, y+h-2, boxW, 2, "#bdb5a0");
    R(ctx, boxX, y, 1, h, "#a69e8a"); R(ctx, boxX+boxW-1, y, 1, h, "#a69e8a");
    for(let rx=boxX+5; rx<boxX+boxW-3; rx+=6) R(ctx, rx, y+2, 1, h-4, "#cfc8b4");
    // Side mirrors
    const mx = dir>0 ? cabX+cabW-5 : cabX+4;
    R(ctx, mx, y-1, 2, 1, "#2a2442"); R(ctx, mx, y+h, 2, 1, "#2a2442");
  } else {
    // Cozy detailed passenger sedan: rounded corners, hood/roof/trunk, front+rear windshields & mirrors
    R(ctx, x+1, y, w-2, h, c.col); R(ctx, x, y+1, w, h-2, c.col);
    R(ctx, x+1, y, w-2, 2, "rgba(255,255,255,0.36)");
    R(ctx, x+1, y+h-2, w-2, 2, "rgba(0,0,0,0.26)");
    // Front windshield + rear window + raised roof panel
    const fwsX = dir>0 ? x+w-10 : x+5;
    const rwsX = dir>0 ? x+4 : x+w-7;
    const roofX = dir>0 ? x+7 : x+10;
    R(ctx, fwsX, y+2, 5, h-4, "#231e42");
    R(ctx, fwsX+(dir>0?3:1), y+3, 1, 4, "#8fd3ff"); // diagonal glass shine
    R(ctx, rwsX, y+3, 3, h-6, "#231e42");
    R(ctx, roofX, y+2, w-17, h-4, c.col);
    R(ctx, roofX+1, y+3, Math.max(2,w-19), h-6, "rgba(255,255,255,0.20)");
    // Side-view mirrors
    const mx = dir>0 ? x+w-8 : x+6;
    R(ctx, mx, y-1, 2, 1, c.col); R(ctx, mx, y+h, 2, 1, c.col);
  }
  // Bright warm headlights on front + glowing red taillights on rear
  const fx = dir>0 ? x+w-1 : x;
  const rx = dir>0 ? x : x+w-1;
  R(ctx, fx, y+2, 1, 3, "#fff8c4"); R(ctx, fx, y+h-5, 1, 3, "#fff8c4");
  R(ctx, rx, y+2, 1, 3, "#ff5964"); R(ctx, rx, y+h-5, 1, 3, "#ff5964");
}
const ST1={
  wide:true, title:"STAGE 01 · 목숨 걸고 도로 건너기!",
  tutorial:"구구가 기다리는 길 건너편까지, 5차선 도로를 건너자!\n\n가운데 안전지대는 체크포인트야.\n도로 3개를 건너면 성공! 목숨은 5개.\n\n방향키(또는 스와이프)로 한 칸씩 뛰어서 차 사이를 건너자!",
  ctrl:{keys:"방향키 ← ↑ → ↓ · 한 칸씩 이동\n(↑ 앞으로 · ← → 옆으로 · ↓ 뒤로)",touch:"스와이프 · 한 칸씩 이동\n(위로 앞으로 · 좌우로 옆으로 · 아래로 뒤로)"},
  chip:{keys:"<kbd>←</kbd><kbd>↑</kbd><kbd>↓</kbd><kbd>→</kbd> 한 칸씩 이동 · 차 틈을 노려 건너자",touch:"스와이프로 한 칸씩 이동"},
  start(){ this.over=false; this.round=0; const ptB=perkTier("brave"); this.maxLives=5+ptB; this.lives=this.maxLives; this.hits=0; this.wait=0; this.setupRound(); if(ptB>0) toast(`${ptB===2?"★★":"★"} [용감] ${ptB===2?TRAIT_PERKS.brave.t2.name:TRAIT_PERKS.brave.t1.name} 발동! 목숨 +${ptB} (${this.maxLives}개)`); },
  setupRound(){
    this.cfg=S1_ROUNDS[this.round];
    // Randomize lane order on Round 2-3 so motorcycles don't always appear on the exact same rows
    const laneSpecs = this.cfg.lanes.slice();
    if(this.round >= 1){
      for(let i=laneSpecs.length-1;i>0;i--){
        const j=Math.floor(Math.random()*(i+1));
        [laneSpecs[i],laneSpecs[j]]=[laneSpecs[j],laneSpecs[i]];
      }
    }
    this.lanes=laneSpecs.map(([dir,sp,kind],i)=>({row:ROAD_ROWS[i],dir,sp:sp*(0.92+Math.random()*0.16),kind,cars:[],until:Math.random()*65}));
    for(let k=0,n=Math.ceil(90*VW/W);k<n;k++) this.stepCars(.1);
    this.cat={row:0,col:4,hop:0,fx:colX(4),fy:rowY(0),inv:0,stun:0,face:"back",vface:"back"}; this.cp=0; this.flash=0; this.banner=1.6;
  },
  laneSpeed(l){ return l.sp*(this.cfg.surge?1.0+.14*Math.sin(t*.9+l.row):1); },
  stepCars(dt){
    for(const l of this.lanes){
      const sp=this.laneSpeed(l);
      for(const c of l.cars) c.x+=l.dir*sp*dt;
      l.cars=l.cars.filter(c=>c.x>-OX-70&&c.x<W+OX+70);
      l.until-=sp*dt;
      if(l.until<=0){
        const c=this.mkCar(l);
        c.x=l.dir>0?-OX-c.w-2:W+OX+2;
        l.cars.push(c);
        const g=this.cfg.gap;
        // Irregular organic traffic rhythm: smooth breathing gaps so Round 3 stays fair & readable
        const roll=Math.random();
        const extra = roll < 0.20 ? g[0]*0.72 + Math.random()*14
                    : roll > 0.76 ? g[1]*1.22 + Math.random()*34
                    : g[0] + Math.random()*(g[1]-g[0]);
        l.until = c.w + extra;
      }
    }
  },
  mkCar(l){
    let k=l.kind;
    if(k==="mix") k=Math.random()<.3?"truck":"car";
    else if(k==="motoMix"){ const v=Math.random(); k=v<.42?"moto":v<.65?"truck":"car"; }
    else if(k==="moto" && Math.random()<.20) k="car";
    if(k==="truck") return Math.random()<.5
      ? {w:42,h:18,k:"bus",col:BUS_COLS[Math.floor(Math.random()*BUS_COLS.length)]}
      : {w:42,h:18,k:"truck",col:"#3d7fd6"};
    return k==="moto"?{w:16,h:10,k,col:MOTO_COLS[Math.floor(Math.random()*MOTO_COLS.length)]}:{w:26,h:15,k,col:CAR_COLS[Math.floor(Math.random()*6)]};
  },
  update(dt){
    this.stepCars(dt); this.flash=Math.max(0,this.flash-dt); this.banner=Math.max(0,this.banner-dt);
    if(this.wait>0){ this.wait-=dt; if(this.wait<=0) this.setupRound(); return; }
    const c=this.cat; c.hop=Math.max(0,c.hop-dt); c.inv=Math.max(0,c.inv-dt); c.stun=Math.max(0,c.stun-dt);
    if(c.inv<=0 && c.stun<=0){
      const l=this.lanes.find(l=>l.row===c.row);
      if(l){ const cx=colX(c.col); for(const car of l.cars) if(cx+5>car.x && cx-5<car.x+car.w){ this.hit(); break; } }
    }
  },
  hit(){
    const c=this.cat; this.lives--; this.hits++; S.hits++; this.flash=.38;
    AudioEngine.sfx.horn(); AudioEngine.sfx.hit();
    Juice.shake(0.75); Juice.triggerSquash(1.4, 0.6);
    Juice.spawnSweat(colX(c.col), rowY(c.row)-8);
    Juice.spawnFloat(colX(c.col), rowY(c.row)-14, "빵빵! 어지러워!", "#ff7a59", 1.15);
    burst(colX(c.col),rowY(c.row)-6,"#fff6a0",16);
    if(this.lives<=0){ finish(false,`목숨 ${this.maxLives||5}개를 모두 써 버렸다…\n차의 속도와 간격을 잘 보고 건너자!`); return; }
    // Respawn at checkpoint (row 4 if reached, otherwise row 0) with brief dizzy stun (kind perk shortens stun!)
    toast(this.cp>=4?"빵빵! 부딪혔다 · 안전지대 체크포인트로 돌아왔어!":"빵빵! 부딪혔다 · 출발점으로 돌아왔어!");
    c.row=this.cp; c.col=4; c.inv=0; c.stun=perkTier("kind")>=2?0.15:perkTier("kind")===1?0.28:0.55; c.hop=0; c.face="back"; c.vface="back";
  },
  onSwipe(d){
    const c=this.cat; if(this.over||this.wait>0||c.stun>0||c.hop>0.03) return;
    let r=c.row, col=c.col;
    if(d==="u") r++; else if(d==="d") r--; else if(d==="l") col--; else col++;
    r=clamp(r,0,7); col=clamp(col,-Math.floor(OX/20),8+Math.floor(OX/20)); if(r===c.row&&col===c.col) return;
    c.fx=colX(c.col); c.fy=rowY(c.row); c.row=r; c.col=col; c.hop=.13;
    c.face=d==="d"?"front":(d==="l"?"left":(d==="r"?"right":"back"));
    if(d==="u") c.vface="back"; else if(d==="d") c.vface="front";
    AudioEngine.sfx.jump(); Juice.triggerSquash(0.82, 1.24); Juice.spawnDust(c.fx, c.fy, 3);
    if(r>=4&&this.cp<4){ this.cp=4; AudioEngine.sfx.chime(); Juice.spawnSparkles(colX(c.col),rowY(r),"#5effb1",14); Juice.spawnFloat(colX(c.col),rowY(r)-12,"체크포인트!","#5effb1",1.1); toast("안전지대 도착! 여기가 체크포인트야"); }
    if(r===7) this.roundDone();
  },
  roundDone(){
    this.round++;
    AudioEngine.sfx.chime(); Juice.spawnFloat(colX(this.cat.col),rowY(7)-16,"통과! ★","#ffcf3d",1.2);
    burst(colX(this.cat.col),rowY(7)-8,"#ffcf3d",22);
    if(this.round>=3){ finish(true,`도로 3개를 모두 무사히 건넜다!\n부딪힌 횟수 ${this.hits}번`); return; }
    toast(`도로 ${this.round}/3 통과! 다음은 ${S1_ROUNDS[this.round].name}`); this.wait=.9;
  },
  // guide: the road is a grid and the cat hops exactly one cell per move. Faint cell lines everywhere, and the (up to) four cells you can hop to
  // light up and pulse, with an arrow: the cell straight ahead is the brightest.
  grid(){
    const g=ctx, ext=Math.floor(OX/20), y0=rowY(7)-15, y1=rowY(0)+15;
    g.globalAlpha=.08;
    for(let col=-ext;col<=9+ext;col++) R(g,colX(col)-10,y0,1,y1-y0,"#ffffff");
    for(let r=0;r<=7;r++) R(g,-OX,rowY(r)-15,VW,1,"#ffffff");
    R(g,-OX,rowY(0)+15,VW,1,"#ffffff");
    g.globalAlpha=1;
  },
  hud(){
    setHTML("chapter","<b>STAGE 01</b> · 도로 건너기");
    setHTML("stat",`목숨 <b>${this.lives}</b> · 도로 <b>${Math.min(3,this.round+1)}</b>/3`);
    setHTML("quest", this.cat.row>=4 ? "건너편 인도까지 전진!" : "차 틈을 노려 건너자!");
    setHTML("meters", bar("진행", this.cat.row/7, "#2bb3a8"));
  },
  draw(){
    const g=ctx;
    R(g,-OX,0,VW,H,"#2c284f");
    if(OX){ const br=rng(41); for(const side of [-1,1]){ let x=side<0?0:W; for(let k=0;k<14&&(side<0?x>-OX:x<W+OX);k++){ const bw=52+Math.floor(br()*10), bh=58+Math.floor(br()*10), p=CITY_BODY[k%CITY_BODY.length], bx=side<0?x-4-bw:x+4; bld(g,bx,0,bw,bh,p[0],p[1],Math.floor(br()*1e6)); x=side<0?bx:bx+bw; } } }
    bld(g,0,0,58,64,"#4a3f7d","#3a3166",3); bld(g,62,0,56,60,"#5d3f73","#48305a",5); bld(g,122,0,58,66,"#3f5a8a","#2f4670",9);
    [0,4,7].forEach(r=>{ const y=rowY(r)-15;
      if(r===4){ R(g,-OX,y,VW,30,"#3f6a4a"); for(let x=6-18*Math.ceil(OX/18);x<W+OX;x+=18) sunflower(g,x,y+14); }
      else { R(g,-OX,y,VW,30,"#5a5488"); for(let x=0-12*Math.ceil(OX/12);x<W+OX;x+=12) R(g,x,y,1,30,"#4d477a"); }
      R(g,-OX,y,VW,1,"#6a62a3"); R(g,-OX,y+29,VW,1,"#6a62a3"); });
    ROAD_ROWS.forEach(r=>R(g,-OX,rowY(r)-15,VW,30,"#24213d"));
    g.drawImage(SPR.gugu,150,rowY(7)-14+(Math.sin(t*4)>0?-1:0));
    [2,3,6].forEach(r=>{ const y=rowY(r)+15; for(let x=0-16*Math.ceil(OX/16);x<W+OX;x+=16) R(g,x+3,y,8,1,"#cfc9ee"); });
    [1,5].forEach(r=>R(g,-OX,rowY(r)+14,VW,1,"#ffcf3d")); [3,6].forEach(r=>R(g,-OX,rowY(r)-15,VW,1,"#ffcf3d"));
    this.grid();
    for(const l of this.lanes){
      const sp=this.laneSpeed(l);
      for(const c of l.cars){
        if(sp>100){
          const tx=Math.round(l.dir>0?c.x-9:c.x+c.w+1), ty=Math.round(rowY(l.row)-c.h/2);
          R(g,tx,ty+2,8,1,"rgba(255,248,196,0.45)");
          R(g,tx+(l.dir>0?2:-2),ty+c.h-3,6,1,"rgba(255,248,196,0.30)");
        }
        drawCar(c.x,rowY(l.row)-c.h/2,c,l.dir);
      }
    }
    if(Math.sin(t*5)>0) for(let x=10-40*Math.ceil(OX/40);x<W+OX;x+=40) sparkle(x,rowY(7)-4,1);
    const c=this.cat, k=c.hop>0?1-c.hop/.13:1, x=c.fx+(colX(c.col)-c.fx)*k, y=c.fy+(rowY(c.row)-c.fy)*k, h=c.hop>0?Math.round(Math.sin(k*Math.PI)*5):0;
    if(!(c.inv>0&&Math.sin(t*30)>0)){
      const isSide = c.face==="left" || c.face==="right";
      const sideBack = isSide && c.vface==="back";      // left/right while the last move was "up" -> show the back view
      const spr = c.hop>0
        ? (c.face==="back"||sideBack ? SPR.catBackJump : (isSide ? SPR.catSideJump : SPR.cat2))
        : (c.face==="back"||sideBack ? SPR.catBack : (isSide ? SPR.catSide : SPR.cat));
      const sw = (spr && spr.width) || (isSide ? 22 : 16);
      const sh = (spr && spr.height) || 16;
      shadow(x, y, Math.max(isSide ? 6 : 4, (isSide ? 8 : 6) - Math.round(h * 0.4)));
      g.save();
      g.translate(Math.round(x), Math.round(y - h));
      if(c.face==="left") g.scale(-1, 1);
      if(c.face==="back" || sideBack){ drawBackCat(g, c.hop>0 ? SPR.catBackJump : SPR.catBackNT, c.hop>0, sideBack, sideBack ? (c.hop>0 ? 2 : 0.6) : 0, sideBack ? 1 : 0, 0, c.hop>0 ? -1 : 0, false); }
      else if(isSide){ catTail(g, false, c.hop>0, c.hop>0, 0); drawCatLean(g, spr, -Math.floor(sw/2), -sh, c.hop>0 ? 2 : 0.6, 1); }
      else g.drawImage(spr, -Math.floor(sw/2), -sh);
      g.restore();
      if(c.stun>0) for(let k=0;k<3;k++) R(g,Math.round(x-1+Math.cos(t*9+k*2.1)*7),Math.round(y-18+Math.sin(t*9+k*2.1)*2),2,2,"#fff6a0");
    }
    drawParts();
    if(this.flash>0){ g.globalAlpha=this.flash; R(g,-OX,0,VW,H,"#ff5a5a"); g.globalAlpha=1; }
    if(this.banner>0) sfx(this.cfg.name,"small","46%");
  },
};

/* ---------- STAGE 02: alley race ---------- */
const LANES=[54,90,126], PY=250, RACE_LEN=5200;
function genObs(easy,hard){
  const r=rng(Math.floor(Math.random()*1e9)), list=[]; let d=easy?330:290;
  while(d<RACE_LEN-160){
    const phase=d<1700?0:d<3400?1:2, lane=Math.floor(r()*3);
    if(easy){
      if(phase===0) list.push({d,lane,type:r()<.6?"box":"puddle"});
      else if(phase===1){ list.push({d,lane,type:r()<.4?"can":r()<.6?"box":"puddle"}); if(r()<.3) list.push({d,lane:(lane+1+Math.floor(r()*2))%3,type:r()<.5?"box":"puddle"}); }
      else { for(let l=0;l<3;l++) if(l!==lane) list.push({d,lane:l,type:r()<.45?"can":"box"}); if(r()<.25) list.push({d,lane,type:"puddle"}); }
      d+=phase===0?155+r()*75:phase===1?135+r()*65:125+r()*55;
    } else {
      if(phase===0){
        list.push({d,lane,type:r()<.55?"box":"puddle"});
        if(r()<.35) list.push({d,lane:(lane+1+Math.floor(r()*2))%3,type:r()<.5?"box":"puddle"});
      } else if(phase===1){
        list.push({d,lane,type:r()<.5?"can":r()<.6?"box":"puddle"});
        if(r()<.55) list.push({d,lane:(lane+1+Math.floor(r()*2))%3,type:r()<.4?"can":r()<.6?"box":"puddle"});
      } else {
        for(let l=0;l<3;l++) if(l!==lane) list.push({d,lane:l,type:r()<.55?"can":"box"});
        if(r()<.45) list.push({d,lane,type:"puddle"});
      }
      d+=(phase===0?112+r()*58:phase===1?96+r()*46:88+r()*38)*(hard?.86:1);
    }
  }
  return list;
}
function drawObs(o,x,y){
  x=Math.round(x); y=Math.round(y);
  if(o.type==="puddle"){ ell(ctx,x,y,11,4,"#4f8fc0"); ell(ctx,x,y,9,3,"#7cc0e8"); R(ctx,x-4,y-1,3,1,"#d5f3ff"); }
  else if(o.type==="box"){ shadow(x,y+4,9); R(ctx,x-9,y-12,18,15,"#c9945a"); R(ctx,x-9,y-12,18,3,"#e0b07a"); R(ctx,x-1,y-12,2,15,"#a8743f"); R(ctx,x-9,y+2,18,1,"#8a5a30"); }
  else { shadow(x,y+4,8); R(ctx,x-7,y-20,14,22,"#7d8aa0"); R(ctx,x-7,y-14,14,1,"#5e6a80"); R(ctx,x-7,y-7,14,1,"#5e6a80"); R(ctx,x-5,y-20,2,22,"#9aa6bb"); R(ctx,x-8,y-22,16,3,"#9aa6bb"); R(ctx,x-2,y-24,4,2,"#9aa6bb"); }
}
function drawRunner(X,y,a,b,jumpSpr){
  const h=X.jump>0?Math.round(Math.sin((1-X.jump/.6)*Math.PI)*14):0;
  shadow(X.x,y+6,Math.max(3,6-Math.round(h/4)));
  if(X.slow>0&&Math.sin(t*24)>0) ctx.globalAlpha=.55;
  const stray = a===SPR.strayBack;
  const moving = X.sp > 5, air = X.jump > 0;
  const bounce = (!air && moving && Math.floor(X.d/6)%2===0) ? 1 : 0;
  const stepB = moving && Math.floor(X.d/11)%2===1;
  const lean = moving && !air ? Math.sin(X.d/11*Math.PI) : 0;          // waddle in sync with the leg swap
  const hb = (moving && !air && !bounce) ? 1 : 0;                        // head squashes on foot contact
  const body = air ? jumpSpr : (stray ? (stepB ? SPR.strayBackNTB : SPR.strayBackNT) : (stepB ? SPR.catBackNTB : SPR.catBackNT));
  ctx.save();
  ctx.translate(Math.round(X.x), Math.round(y + 5 - h - bounce));
  drawBackCat(ctx, body, moving || air, false, lean, 0, hb, air ? -1 : 0, stray);   // jump frame sits 1px higher -> tail root too
  ctx.restore();
  ctx.globalAlpha=1;
  if(X.slow>0) for(let k=0;k<3;k++) R(ctx,Math.round(X.x-1+Math.cos(t*8+k*2.1)*7),Math.round(y-14-h+Math.sin(t*8+k*2.1)*2),2,2,"#fff6a0");
}
const ST2={
  wide:true, title:"STAGE 03 · 골목길 달리기 대결!",
  tutorial:"깜냥보다 먼저 골목 끝 결승선에 도착하자!\n\n상자와 웅덩이는 점프로 넘을 수 있지만, 높은 쓰레기통은 옆으로 피해야 해.\n부딪히면 잠깐 느려져!",
  ctrl:{keys:"← → 방향키 · 옆 칸으로\n↑ 방향키 또는 Space · 점프",touch:"← → 스와이프 · 옆 칸으로\n↑ 스와이프 또는 탭 · 점프"},
  chip:{keys:"<kbd>←</kbd><kbd>→</kbd> 이동 · <kbd>↑</kbd>/<kbd>Space</kbd> 점프",touch:"스와이프 이동 · 탭 점프"},
  start(){ this.easy=(this.attempt||0)>=1; this.diff=routeDiff(0); this.over=false; this.rb=routeBuff(0); this.obs=genObs(this.easy, this.diff==="hard"&&!this.easy); this.me={d:0,lane:1,x:LANES[1],jump:0,slow:0,sp:0}; this.rv={d:0,lane:0,x:LANES[0],jump:0,slow:0,sp:0}; this.time=0; this.cd=3.2; this.hits=0; this.told=0; toast(`난이도 [${DIFF_LABEL[this.diff]}]`+(this.rb?` · ★ ${this.rb.name}`:"")); },
  retryNote(n){
    if(n>=1) return "이번엔 장애물이 조금 여유로워지고 깜냥도 숨을 고르고 있어!\n쓰레기통은 옆으로, 상자와 웅덩이는 점프로 넘어가자!";
    return "";
  },
  update(dt){
    if(this.cd>0){ this.cd-=dt; return; }
    this.time+=dt;
    if(this.me.sp > 85 && Math.random() < 0.35) Juice.spawnSpeedlines();
    this.aiRival();
    this.run(this.me,dt,true); this.run(this.rv,dt,false);
    if(this.told===0&&this.me.d>1600){ this.told=1; toast("높은 쓰레기통 등장! 점프 말고 옆으로 피하자"); }
    if(this.told===1&&this.me.d>3300){ this.told=2; toast("길이 막힌다! 비어 있는 칸을 찾아 달려!"); }
    const meDone=this.me.d>=RACE_LEN, rvDone=this.rv.d>=RACE_LEN;
    if(meDone&&(!rvDone||this.me.d>=this.rv.d)){ S.race=this.time; recordHardWin(0,"골목길 달리기"); finish(true,`${this.time.toFixed(1)}초 만에 결승선 통과!\n깜냥을 이겼다!`+(this.diff==="hard"?"\n★ 어려움 도전 완료!":"")); }
    else if(rvDone) finish(false,"깜냥이 먼저 결승선에 들어왔다!\n쓰레기통은 옆으로, 상자는 점프로 피하자.");
  },
  run(X,dt,isMe){
    const gap=this.rv.d-this.me.d, easy=!!this.easy;
    const rb=this.rb, ptPlay=perkTier("playful"), ptBrave=perkTier("brave");
    const diffRv=(this.diff==="hard"&&!easy)?7:(this.diff==="easy"?-7:0);
    const base=isMe
      ? (easy?112:114) + (ptPlay===2?10:ptPlay===1?5:0) + (ptBrave>=2?4:0) + (rb&&rb.idx===1&&this.time<4.2?16:0)
      : (easy
          ? 103+3*Math.sin(this.time*.7)+(gap<-240?8:gap>180?-9:0)+Math.min(0,diffRv)
          : 115+4*Math.sin(this.time*.75)+(gap<-180?12:gap>200?-6:0)+diffRv);
    X.sp+=(base*(X.slow>0?(easy?.48:.40):1)-X.sp)*Math.min(1,dt*3);
    X.d+=X.sp*dt; X.jump=Math.max(0,X.jump-dt); X.slow=Math.max(0,X.slow-dt);
    X.x+=clamp(LANES[X.lane]-X.x,-170*dt,170*dt);
    const key=isMe?"hm":"hr";
    for(const o of this.obs){
      const rel=o.d-X.d; if(rel>8) break; if(o[key]||rel<-12) continue;
      if(Math.abs(X.x-LANES[o.lane])>=13) continue;
      if(X.jump>.05&&o.type!=="can"){ o[key]=2; if(isMe){ AudioEngine.sfx.pickup(); Juice.spawnFloat(X.x,PY-24,"NICE!","#5effb1",0.95); } continue; }
      o[key]=1;
      X.slow=(easy ? (o.type==="puddle"?.55:o.type==="can"?1.0:.75) : (o.type==="puddle"?.72:o.type==="can"?1.25:.95)) * (isMe?(ptBrave>=2?.58:ptBrave===1?.78:1):1) * (isMe&&rb&&rb.idx===0?.72:1) * (isMe&&this.diff==="easy"?.84:1);
      X.sp*=isMe&&ptBrave>=2?(easy?.85:.78):isMe&&ptBrave===1?(easy?.78:.68):(easy?.65:.52);
      if(isMe){
        this.hits++;
        if(o.type==="puddle") AudioEngine.sfx.splash(); else AudioEngine.sfx.hit();
        Juice.shake(0.6); Juice.triggerSquash(1.35, 0.65); Juice.spawnSweat(X.x, PY-12);
        Juice.spawnFloat(X.x, PY-20, o.type==="puddle"?"첨벙!":"쿵!", "#ff7a59", 1.1);
        burst(X.x,PY-6,o.type==="puddle"?"#8fd3ff":"#d9a86c",12);
      }
    }
  },
  aiRival(){
    const X=this.rv, failRate=this.easy?.18:.06, blockedAt=(l,d)=>this.obs.some(p=>p.lane===l&&Math.abs(p.d-d)<34);
    for(const o of this.obs){
      const rel=o.d-X.d; if(rel<-12) continue; if(rel>80) break;
      if(o.lane!==X.lane||o.plan) continue;
      const free=[X.lane-1,X.lane+1].filter(l=>l>=0&&l<3&&!blockedAt(l,o.d));
      if(Math.random()<failRate) o.plan="fail";
      else if(o.type==="can") o.plan=free.length?"dodge":"fail";
      else o.plan=free.length&&Math.random()<.5?"dodge":"jump";
      if(o.plan==="dodge") X.lane=free[Math.floor(Math.random()*free.length)];
    }
    for(const o of this.obs){ const rel=o.d-X.d; if(rel>30) break; if(rel<0) continue; if(o.plan==="jump"&&o.lane===X.lane&&rel<24&&X.jump<=0) X.jump=.6; }
  },
  jump(){ if(this.cd<=0&&this.me.jump<=0){ this.me.jump=((this.rb&&this.rb.idx===2)?.74:.6)+(perkTier("playful")>=2?.12:0); AudioEngine.sfx.jump(); Juice.triggerSquash(0.78,1.3); Juice.spawnDust(this.me.x,PY,5); } },
  onSwipe(d){ if(this.over) return; if(d==="u") this.jump(); else if(d==="l"){ this.me.lane=Math.max(0,this.me.lane-1); AudioEngine.sfx.whoosh(); Juice.triggerSquash(1.18,0.85); Juice.spawnDust(this.me.x,PY,3); } else if(d==="r"){ this.me.lane=Math.min(2,this.me.lane+1); AudioEngine.sfx.whoosh(); Juice.triggerSquash(1.18,0.85); Juice.spawnDust(this.me.x,PY,3); } },
  onTap(){ this.jump(); }, onSpace(){ this.jump(); },
  hud(){
    setHTML("chapter","<b>STAGE 03</b> · 달리기 대결");
    setHTML("stat",`시간 <b>${this.time.toFixed(1)}</b>초`+(this.rb?` · <b>★ ${this.rb.name}</b>`:""));
    setHTML("quest","깜냥보다 먼저 결승선까지!");
    setHTML("meters", bar("나",this.me.d/RACE_LEN,"#ff7a59")+bar("깜냥",this.rv.d/RACE_LEN,"#a7a9b8"));
  },
  draw(){
    const g=ctx, off=this.me.d, rowAt=d=>PY-(d-off);
    // Parallax lower world (scrolls at 0.72x beneath the elevated overpass for real depth & calm readability!)
    const offL = off * 0.72, lowY = d => PY - (d - offL);
    const hInt = n => { let x=(n|0)^0x5bd1e995; x=Math.imul(x^(x>>>15),0x2c1b3c6d); x=Math.imul(x^(x>>>12),0x297a2d39); return (x^(x>>>15))>>>0; };

    // 1) Base deep twilight ground across full wide viewport
    R(g,-OX,0,VW,H,"#1a182e");

    // 2) Broad, calm lower-world zones underneath the overpass (1200px non-repeating scenic cycle)
    const CYCLE = 1200;
    const ZONES = [
      {d0:0,   d1:220,  type:"village", seed:11},
      {d0:220, d1:390,  type:"road",    seed:23},
      {d0:390, d1:610,  type:"river",   seed:37},
      {d0:610, d1:820,  type:"park",    seed:51},
      {d0:820, d1:980,  type:"subway",  seed:67},
      {d0:980, d1:1200, type:"village", seed:83},
    ];
    const drawMiniHouse = (hx, hy, hw, hh, seed) => {
      const h = hInt(seed);
      const pals = [["#4a374f","#2f2336","#634b69"],["#36425e","#222a40","#4c5c80"],["#52413a","#332824","#6e584e"],["#334b52","#1f2f33","#46666e"]];
      const p = pals[h % pals.length];
      // Cast roof shadow
      R(g,hx+2,hy+3,hw,hh,"rgba(8,6,18,0.40)");
      R(g,hx,hy,hw,hh,p[0]);
      R(g,hx,hy,hw,2,p[2]); R(g,hx,hy+hh-2,hw,2,p[1]);
      R(g,hx,hy,2,hh,p[2]); R(g,hx+hw-2,hy,2,hh,p[1]);
      if((h&1)===0){
        // Pitched gabled roof with central ridge beam, subtle shingle lines & brick chimney
        const mx = hx+Math.floor(hw/2);
        R(g,mx,hy+2,hw-Math.floor(hw/2)-2,hh-4,p[1]);
        R(g,mx-1,hy+1,2,hh-2,p[2]);
        g.globalAlpha=0.18; for(let ry=hy+6;ry<hy+hh-4;ry+=5) R(g,hx+2,ry,hw-4,1,"#161224"); g.globalAlpha=1;
        R(g,hx+4,hy+4,5,5,"#3b2830"); R(g,hx+5,hy+5,3,3,"#1b131c");
      } else {
        // Flat terrace roof with parapet, skylight & AC unit
        R(g,hx+3,hy+3,hw-6,hh-6,p[1]);
        R(g,hx+5,hy+5,6,5,"#1c182e"); R(g,hx+6,hy+6,4,3,(h&4)?"#ffd580":"#8ec8e8");
        if(hw>28){ R(g,hx+hw-10,hy+hh-9,6,4,"#525673"); R(g,hx+hw-9,hy+hh-8,4,2,"#747a9e"); }
      }
      // Cozy glowing warm/cyan attic windows
      if((h&3)!==0){
        R(g,hx+4,hy+hh-8,5,4,"#1c182e"); R(g,hx+5,hy+hh-7,3,2,(h&4)?"#ffd580":"#8ec8e8");
      }
      if(hw>28 && (h&8)){
        R(g,hx+hw-10,hy+5,5,4,"#1c182e"); R(g,hx+hw-9,hy+6,3,2,"#ffd580");
      }
    };
    const drawMiniTree = (tx, ty, r2) => {
      circ(g,tx+1,ty+2,r2,"rgba(8,6,18,0.34)");
      circ(g,tx,ty,r2,"#214738");
      circ(g,tx-1,ty-1,Math.max(2,r2-2),"#31664e");
      R(g,tx-2,ty-2,2,1,"#529470");
    };

    const cyc0 = Math.floor((offL - (H - PY)) / CYCLE) - 1;
    const cyc1 = Math.floor((offL + PY + 60) / CYCLE) + 1;
    for(let c = cyc0; c <= cyc1; c++){
      const baseD = c * CYCLE;
      for(const z of ZONES){
        const yBot = Math.round(lowY(baseD + z.d0));
        const yTop = Math.round(lowY(baseD + z.d1));
        const zh = yBot - yTop;
        if(yBot < -40 || yTop > H + 40) continue;

        if(z.type === "village"){
          // Quiet night village with spacious dark lanes, small houses & garden trees
          R(g,-OX,yTop,VW,zh,"#1c1a30");
          // Quiet horizontal neighborhood street cutting gently through the middle of the village
          const sy = yTop + Math.floor(zh*0.52);
          R(g,-OX,sy-9,VW,18,"#27243d");
          g.globalAlpha=0.20;
          for(let sx=-OX;sx<W+OX;sx+=18) R(g,sx,sy,8,1,"#9c96bd");
          g.globalAlpha=1;
          // Calm scattered houses & trees above and below the street
          for(let bx = -OX - 8; bx < W + OX + 10; bx += 48){
            const h1 = hInt(z.seed*97 + c*31 + bx);
            const h2 = hInt(z.seed*131 + c*47 + bx + 9);
            const hw1 = 24 + (h1 % 14), hh1 = 22 + ((h1>>>4) % 14);
            const hw2 = 24 + (h2 % 14), hh2 = 22 + ((h2>>>4) % 14);
            // Upper row
            if((h1 % 5) === 0){
              drawMiniTree(bx+14, yTop+26, 7); drawMiniTree(bx+28, yTop+38, 6);
            } else {
              drawMiniHouse(bx+4+(h1%6), yTop+14+((h1>>>3)%16), hw1, hh1, h1);
            }
            // Lower row
            if((h2 % 5) === 1){
              drawMiniTree(bx+18, sy+34, 7); drawMiniTree(bx+32, sy+46, 5);
            } else {
              drawMiniHouse(bx+6+(h2%6), sy+20+((h2>>>3)%16), hw2, hh2, h2);
            }
          }
        } else if(z.type === "road"){
          // Wide 4-lane city boulevard running horizontally underneath the overpass with moving cars!
          R(g,-OX,yTop,VW,zh,"#201d36");
          const ry = yTop + Math.floor(zh/2);
          const roadH = 68, rTop = ry - roadH/2;
          // Sidewalks & curbs
          R(g,-OX,rTop-10,VW,10,"#353152"); R(g,-OX,rTop-1,VW,1,"#4d4770");
          R(g,-OX,rTop+roadH,VW,10,"#353152"); R(g,-OX,rTop+roadH,VW,1,"#4d4770");
          // Asphalt
          R(g,-OX,rTop,VW,roadH,"#252338");
          // Yellow double center divider
          R(g,-OX,ry-2,VW,1,"#99803d"); R(g,-OX,ry+1,VW,1,"#99803d");
          // Dashed lane markers
          g.globalAlpha=0.25;
          for(let sx=-OX;sx<W+OX;sx+=18){
            R(g,sx,rTop+16,8,1,"#c8c4e0");
            R(g,sx,rTop+roadH-17,8,1,"#c8c4e0");
          }
          g.globalAlpha=1;
          // Roadside streetlamps along sidewalks
          for(let lx=-OX+20;lx<W+OX;lx+=72){
            g.globalAlpha=0.14; circ(g,lx,rTop-4,11,"#ffe299"); circ(g,lx+36,rTop+roadH+4,11,"#ffe299"); g.globalAlpha=1;
            R(g,lx-1,rTop-5,2,2,"#fff0bd"); R(g,lx+35,rTop+roadH+3,2,2,"#fff0bd");
          }
          // Detailed animated night cars gliding horizontally underneath (uniform speed per lane so cars never overlap!)
          const carCols = ["#5275ab","#ab5666","#66946b","#b89448","#7e68b0"];
          const span = Math.max(220, VW + 80);
          const bgLanes = [
            { goR:false, y:rTop+6,  sp:38, ph:18 },
            { goR:false, y:rTop+20, sp:28, ph:92 },
            { goR:true,  y:rTop+42, sp:28, ph:44 },
            { goR:true,  y:rTop+56, sp:42, ph:130 },
          ];
          bgLanes.forEach((ln, li) => {
            const perLane = span >= 380 ? 2 : 1;
            for(let k=0;k<perLane;k++){
              const goR = ln.goR, laneY = ln.y;
              const raw = (ln.ph + k*(span/perLane) + t*ln.sp) % span;
              const cx = Math.round(goR ? (-OX - 30 + raw) : (W + OX + 30 - raw));
              const col = carCols[(li*2 + k + z.seed) % carCols.length];
              // Ground shadow + 4 tiny tires + rounded sedan chassis
              R(g,cx+1,laneY+2,18,9,"rgba(6,5,14,0.45)");
              R(g,cx+3,laneY-1,3,1,"#151224"); R(g,cx+12,laneY-1,3,1,"#151224");
              R(g,cx+3,laneY+9,3,1,"#151224"); R(g,cx+12,laneY+9,3,1,"#151224");
              R(g,cx+1,laneY,16,9,col); R(g,cx,laneY+1,18,7,col);
              R(g,cx+1,laneY,16,1,"rgba(255,255,255,0.32)"); R(g,cx+1,laneY+8,16,1,"rgba(0,0,0,0.28)");
              // Front windshield with glass glint + rear window + roof highlight
              const fws = goR ? cx+11 : cx+3, rws = goR ? cx+3 : cx+13, rfx = goR ? cx+6 : cx+7;
              R(g,fws,laneY+1,4,7,"#1d1936"); R(g,fws+(goR?2:1),laneY+2,1,3,"#8fd3ff");
              R(g,rws,laneY+2,2,5,"#1d1936");
              R(g,rfx,laneY+2,5,5,"rgba(255,255,255,0.16)");
              // Headlight beam + glowing headlights & red taillights
              if(goR){
                g.globalAlpha=0.22; R(g,cx+18,laneY-1,16,11,"#ffe9a8"); g.globalAlpha=1;
                R(g,cx+17,laneY+1,1,2,"#fff6c4"); R(g,cx+17,laneY+6,1,2,"#fff6c4");
                R(g,cx,laneY+1,1,2,"#ff5c6a"); R(g,cx,laneY+6,1,2,"#ff5c6a");
              } else {
                g.globalAlpha=0.22; R(g,cx-16,laneY-1,16,11,"#ffe9a8"); g.globalAlpha=1;
                R(g,cx,laneY+1,1,2,"#fff6c4"); R(g,cx,laneY+6,1,2,"#fff6c4");
                R(g,cx+17,laneY+1,1,2,"#ff5c6a"); R(g,cx+17,laneY+6,1,2,"#ff5c6a");
              }
            }
          });
          // Calm flanking buildings above/below boulevard
          for(let bx=-OX;bx<W+OX;bx+=56){
            drawMiniHouse(bx+6, yTop+6, 36, 22, z.seed+bx);
            drawMiniHouse(bx+12, yBot-28, 36, 22, z.seed+bx+7);
          }
        } else if(z.type === "river"){
          // Serene wide night river flowing underneath with stone embankments, ripples & slow ferry boat!
          R(g,-OX,yTop,VW,zh,"#213b36"); // grassy riverside park banks
          const rTop = yTop + 34, rH = zh - 68;
          // Riverside stone promenades
          R(g,-OX,rTop-10,VW,10,"#3a3852"); R(g,-OX,rTop-2,VW,2,"#555373");
          R(g,-OX,rTop+rH,VW,10,"#3a3852"); R(g,-OX,rTop+rH,VW,2,"#555373");
          // Deep night river water gradient bands
          R(g,-OX,rTop,VW,rH,"#1a3959");
          R(g,-OX,rTop+8,VW,rH-16,"#224a70");
          R(g,-OX,rTop+22,VW,Math.max(10,rH-44),"#2a5a85");
          // Gentle horizontal water shimmer ripples
          g.globalAlpha=0.26;
          for(let r2=0;r2<18;r2++){
            const rh = hInt(z.seed*19+r2);
            const rx = -OX + ((rh%VW + Math.floor(t*(8+(r2%4)*3))) % VW);
            const ry = rTop + 6 + (rh % Math.max(8, rH-12));
            R(g,rx,ry,8+(rh%8),1,"#8fd4f5");
          }
          g.globalAlpha=1;
          // Cozy lit riverboat drifting slowly across the water with cabin roof, portholes & wake
          const bSpan = VW + 90;
          const bx = -OX - 40 + ((t*12 + c*140) % bSpan);
          const by = rTop + Math.floor(rH*0.52);
          g.globalAlpha=0.28; R(g,bx-22,by+2,22,2,"#9ce0ff"); R(g,bx-14,by+6,14,1,"#9ce0ff"); R(g,bx-10,by-1,10,1,"#9ce0ff"); g.globalAlpha=1;
          R(g,bx+1,by+2,28,9,"rgba(8,14,28,0.4)");
          R(g,bx,by,27,9,"#6e4d3b"); R(g,bx+1,by+1,25,2,"#946b52"); R(g,bx+25,by+2,4,5,"#6e4d3b");
          R(g,bx+5,by+2,15,5,"#e0dae8"); R(g,bx+6,by+2,13,1,"#ffffff");
          R(g,bx+7,by+3,4,3,"#ffe08a"); R(g,bx+13,by+3,4,3,"#ffe08a");
          R(g,bx+27,by+4,2,1,"#fff8cc"); // bow lantern
          // Concrete bridge support piers rising from the river with water foam
          [38, 134].forEach(px=>{
            R(g,px,rTop+10,8,rH-20,"#35324a"); R(g,px,rTop+10,2,rH-20,"#504c6e");
            g.globalAlpha=0.35; R(g,px-3,rTop+12,3,rH-24,"#9ce0ff"); g.globalAlpha=1;
          });
          // Riverside trees & warm promenade lamps
          for(let lx=-OX+16;lx<W+OX;lx+=52){
            drawMiniTree(lx, yTop+12, 7);
            drawMiniTree(lx+24, yBot-12, 7);
            g.globalAlpha=0.14; circ(g,lx+26,rTop-5,9,"#ffe299"); circ(g,lx,rTop+rH+5,9,"#ffe299"); g.globalAlpha=1;
            R(g,lx+25,rTop-6,2,2,"#fff0bd"); R(g,lx-1,rTop+rH+4,2,2,"#fff0bd");
          }
        } else if(z.type === "subway"){
          // Ground-level subway / metro railway tracks running horizontally underneath with a lit train!
          R(g,-OX,yTop,VW,zh,"#1d1b30");
          const ty = yTop + Math.floor(zh/2);
          const bedH = 44, bTop = ty - bedH/2;
          // Gravel ballast bed & concrete retaining walls
          R(g,-OX,bTop-4,VW,4,"#464263"); R(g,-OX,bTop+bedH,VW,4,"#464263");
          R(g,-OX,bTop,VW,bedH,"#2e2a3b");
          // Wooden railway ties (sleepers)
          for(let sx=-OX;sx<W+OX;sx+=8){
            R(g,sx,bTop+5,3,13,"#3d312c");
            R(g,sx,bTop+bedH-18,3,13,"#3d312c");
          }
          // Twin steel rails (upper track + lower track)
          R(g,-OX,bTop+7,VW,1,"#787e99"); R(g,-OX,bTop+15,VW,1,"#787e99");
          R(g,-OX,bTop+bedH-16,VW,1,"#787e99"); R(g,-OX,bTop+bedH-8,VW,1,"#787e99");
          // Catenary masts & glowing green/red railway signal lights along the track
          for(let mx=-OX+24;mx<W+OX;mx+=84){
            R(g,mx,bTop-6,3,6,"#5b6080"); R(g,mx,bTop-6,1,6,"#868cb3");
            R(g,mx-2,bTop-8,7,3,"#252238"); R(g,mx-1,bTop-7,2,1,"#5effb1"); R(g,mx+2,bTop-7,2,1,"#ff5964");
          }
          // Animated 4-car glowing metro passenger train with bellows, pantograph & rounded cab!
          const tLen = 176, tSpan = VW + tLen + 140;
          const tx = Math.round(W + OX + 40 - ((t*68 + c*190) % tSpan));
          const tTop = bTop + 4;
          for(let car=0;car<4;car++){
            const cx = tx + car*44;
            if(car>0) R(g,cx-3,tTop+2,3,10,"#1e1b2e"); // flexible gangway bellows
            R(g,cx+2,tTop+13,40,3,"rgba(6,5,16,0.48)");
            R(g,cx,tTop,41,13,"#7886a6"); R(g,cx+1,tTop,39,3,"#b8c5e3"); R(g,cx+2,tTop+1,37,1,"#e0e8fc");
            R(g,cx,tTop+10,41,2,"#3574bd"); R(g,cx,tTop+12,41,1,"#234878"); // metro livery stripe
            // Rooftop HVAC pods & diamond pantograph on car 1 & 2
            R(g,cx+10,tTop+1,9,2,"#5c6782"); R(g,cx+23,tTop+1,9,2,"#5c6782");
            if(car===1){ R(g,cx+19,tTop-1,4,4,"#34394f"); R(g,cx+20,tTop,2,2,"#9aa5c2"); }
            // Warm glowing passenger windows & sliding door seams
            for(let w2=0;w2<4;w2++){
              const wx=cx+4+w2*9;
              R(g,wx,tTop+4,6,5,"#25213d"); R(g,wx+1,tTop+5,4,3,"#ffe69c"); R(g,wx+1,tTop+5,4,1,"#fff9db");
            }
            if(car===0){
              // Rounded front driver cab, windshield, destination LED & twin headlights
              g.globalAlpha=0.22; R(g,cx-26,tTop-1,26,15,"#fff2b8"); g.globalAlpha=1;
              R(g,cx-2,tTop+1,4,11,"#232842"); R(g,cx-1,tTop+2,2,9,"#5c6a8a");
              R(g,cx-2,tTop+3,1,2,"#ffffff"); R(g,cx-2,tTop+8,1,2,"#ffffff");
              R(g,cx,tTop+5,2,3,"#ffcf5c"); // LED destination sign
            } else if(car===3){
              R(g,cx+40,tTop+3,1,2,"#ff5964"); R(g,cx+40,tTop+8,1,2,"#ff5964");
            }
          }
          // Quiet flanking neighborhood along the tracks
          for(let bx=-OX+4;bx<W+OX;bx+=58){
            drawMiniHouse(bx, yTop+8, 34, 24, z.seed+bx);
            drawMiniTree(bx+44, yTop+22, 6);
            drawMiniHouse(bx+10, yBot-32, 34, 24, z.seed+bx+5);
          }
        } else {
          // Calm night park & plaza underneath
          R(g,-OX,yTop,VW,zh,"#203b33");
          // Gentle curved stone park walkway
          const py = yTop + Math.floor(zh/2);
          R(g,-OX,py-7,VW,14,"#36344d");
          // Quiet central park pond on left & plaza on right
          ell(g,-60,py-34,26,14,"#1d3d5e"); ell(g,-62,py-36,16,7,"#28557d");
          ell(g,245,py+32,24,14,"#1d3d5e"); ell(g,243,py+30,14,7,"#28557d");
          for(let tx=-OX+14;tx<W+OX;tx+=44){
            const th = hInt(z.seed*41+tx);
            drawMiniTree(tx+(th%12), yTop+20+((th>>>3)%24), 7+(th%3));
            drawMiniTree(tx+14+(th%10), py+24+((th>>>4)%28), 6+(th%3));
            if((th%3)===0){
              g.globalAlpha=0.13; circ(g,tx+8,py-8,10,"#ffe299"); g.globalAlpha=1;
              R(g,tx+7,py-9,2,2,"#fff0bd");
            }
          }
        }
      }
    }

    // 3) Soft night-blue atmospheric depth veil over the lower city -> makes height unmistakable & keeps background restful!
    g.globalAlpha=0.28; R(g,-OX,0,VW,H,"#121028"); g.globalAlpha=1;

    // 4) Deep cast shadow of the elevated overpass onto the lower city below
    R(g,20,0,14,H,"rgba(6,5,16,0.34)"); R(g,27,0,7,H,"rgba(6,5,16,0.28)");
    R(g,146,0,16,H,"rgba(6,5,16,0.34)"); R(g,146,0,8,H,"rgba(6,5,16,0.28)");

    // 5) Elevated Overpass / Viaduct Deck (x = 32..148) — crisp, clean, high-contrast running track!
    R(g,32,0,116,H,"#35324d");
    // Concrete side parapets & safety guardrails
    R(g,32,0,6,H,"#5c587a"); R(g,32,0,1,H,"#231f38"); R(g,37,0,2,H,"#7f7aa3"); R(g,39,0,4,H,"rgba(12,10,24,0.26)");
    R(g,142,0,6,H,"#5c587a"); R(g,147,0,1,H,"#231f38"); R(g,141,0,2,H,"#7f7aa3"); R(g,137,0,4,H,"rgba(12,10,24,0.26)");

    // Subtle scrolling overpass lane guides, concrete expansion joints & bridge lamp posts (1.0x speed!)
    const k0=Math.floor((off-(H-PY))/16);
    for(let k=k0;;k++){
      const y=Math.round(rowAt(k*16)); if(y<-16) break;
      // Clean 3-lane dividers (lanes at 54, 90, 126 -> dividers at 72, 108)
      g.globalAlpha=0.20; R(g,72,y,1,8,"#d8d2f2"); R(g,108,y,1,8,"#d8d2f2"); g.globalAlpha=1;
      // Concrete deck expansion joint every 5 steps (80px)
      if((k%5)===0){
        R(g,39,y,102,1,"#28253d");
        R(g,33,y,4,2,"#474363"); R(g,143,y,4,2,"#474363");
      }
      // Guardrail reflector studs (alternating amber & silver)
      if((k&1)===0){
        R(g,35,y+6,1,3,(k&2)?"#ffcf5c":"#a8a2cc"); R(g,144,y+6,1,3,(k&2)?"#ffcf5c":"#a8a2cc");
      }
      // Subtle asphalt wear speckles
      if((k%3)===0){ g.globalAlpha=0.10; R(g,44+(k*23)%86,y+3,5,2,"#544f78"); g.globalAlpha=1; }
      // Overpass bridge lamp posts every 8 steps (128px) with glowing lantern housings & soft pools
      if((k%8)===0){
        R(g,31,y-3,6,7,"#2a2642"); R(g,32,y-2,4,5,"#4a446b"); R(g,35,y-1,3,3,"#ffe6a3"); R(g,36,y,1,1,"#ffffff");
        g.globalAlpha=0.13; ell(g,48,y,16,11,"#ffe6a3"); g.globalAlpha=1;
        R(g,143,y-3,6,7,"#2a2642"); R(g,144,y-2,4,5,"#4a446b"); R(g,142,y-1,3,3,"#ffe6a3"); R(g,143,y,1,1,"#ffffff");
        g.globalAlpha=0.13; ell(g,132,y,16,11,"#ffe6a3"); g.globalAlpha=1;
      }
    }
    const sy=Math.round(rowAt(16));
    if(sy>-30&&sy<H+30){
      R(g,38,sy-4,104,8,"#241e33");
      for(let x=38;x<142;x+=8){
        const isYellow = ((x-38)/8)%2===0;
        R(g,x,sy-3,Math.min(8,142-x),3,isYellow?"#ffcf3d":"#ffffff");
        R(g,x,sy,Math.min(8,142-x),3,isYellow?"#ffffff":"#ffcf3d");
      }
      R(g,38,sy+4,104,1,"#1b1626");
      R(g,30,sy-24,2,24,"#5a3a20");
      R(g,18,sy-30,24,11,"#181229");
      R(g,19,sy-29,22,9,"#2bb3a8");
      R(g,19,sy-29,22,1,"#66e3d8");
      pxText("START",21,sy-27,"#ffffff",1,false);
    }
    const fy=Math.round(rowAt(RACE_LEN));
    if(fy>-12&&fy<H+12) for(let x=38;x<142;x+=6) for(let r2=0;r2<2;r2++) R(g,x,fy-6+r2*6,Math.min(6,142-x),6,((x/6+r2)&1)?"#ffffff":"#2b2140");
    for(const o of this.obs){ const y=rowAt(o.d); if(y>H+30) continue; if(y<-30) break; drawObs(o,LANES[o.lane],y); }
    const ry=rowAt(this.rv.d);
    if(ry>60&&ry<H+20) drawRunner(this.rv,ry,SPR.strayBack,SPR.strayBack2,SPR.strayBackJump);
    else { const up=ry<=60, y=up?66:H-10; R(g,this.rv.x-3,up?y:y+4,7,2,"#a7a9b8"); R(g,this.rv.x-2,up?y-2:y+6,5,2,"#a7a9b8"); R(g,this.rv.x-1,up?y-4:y+8,3,2,"#a7a9b8");
      pxText(Math.round(Math.abs(this.rv.d-this.me.d)/10)+"m",this.rv.x+6,up?y-4:y+2,"#ffffff",1,true); }
    drawRunner(this.me,PY,SPR.catBack,SPR.catBack2,SPR.catBackJump);
    drawParts();
    if(this.cd>0) sfx(this.cd>2.2?"3":this.cd>1.2?"2":this.cd>.2?"1":"출발!","big","42%");
  },
};

/* ---------- STAGE 03: fish rush ---------- */
const ST3={
  wide:true, title:"STAGE 04 · 생선 모으기 대결!",
  tutorial:"70초 동안 깜냥보다 생선을 더 많이 모으자!\n\n멸치 1점 · 고등어 3점 · 도미 5점 · 황금 생선 10점\n깜냥이 먼저 먹은 생선은 사라져!\n후반엔 비싼 생선이 많지만 금방 사라진다.",
  ctrl:{keys:"방향키 또는 WASD · 이동\n생선을 클릭하면 그쪽으로 달려가",touch:"생선을 탭하면 그쪽으로 달려가\n누른 채 끌면 손가락을 따라가"},
  chip:{keys:"<kbd>←</kbd><kbd>↑</kbd><kbd>↓</kbd><kbd>→</kbd> 이동 · 클릭으로 달려가기",touch:"탭 · 누른 채 끌기"},
  start(){ this.over=false; this.diff=routeDiff(1); this.rb=routeBuff(1); this.hold={}; this.me={x:60,y:240,tx:60,ty:240,walk:0,facing:"down",dir:1,vface:"down",eat:0,stepIdx:0}; this.rv={x:120,y:240,tgt:null,freeze:0,think:0,walk:0,facing:"down",dir:1,vface:"down",eat:0}; this.fish=[]; this.time=70; this.spawn=0; this.sc=0; this.rs=0; this.cd=3.2; this.lateTold=false; this.iceT=6; this.iceTold=false; this.hint=false; this.hintShown=false; pops=[]; toast(`난이도 [${DIFF_LABEL[this.diff]}]`+(this.rb?` · ★ ${this.rb.name}`:"")); },
  update(dt){
    if(this.cd>0){ this.cd-=dt; return; }
    this.time-=dt;
    const late=this.time<25, mid=this.time<50;
    this.spawn-=dt; if(this.spawn<=0){ this.spawnFish(late,mid); this.spawn=late?.42:mid?.62:.8; }
    for(const f of this.fish) f.life-=dt;
    this.fish=this.fish.filter(f=>f.life>0);
    // third try on: an ice fish shows up every ~11 seconds (one at a time)
    if((this.attempt||0)>=2){ this.iceT-=dt; if(this.iceT<=0&&!this.fish.some(f=>f.ice)&&this.time>6){ this.spawnIce(); this.iceT=10+Math.random()*3; } }
    const m=this.me, h=this.hold, hx=(h.r?1:0)-(h.l?1:0), hy=(h.d?1:0)-(h.u?1:0);
    if(hx||hy){ m.tx=clamp(m.x+hx*30,10-OX,170+OX); m.ty=clamp(m.y+hy*30,84,306); }
    const ptPlay3=perkTier("playful"), ptKind3=perkTier("kind");
    this.moveTo(m,m.tx,m.ty,(ptPlay3===2?114:ptPlay3===1?104:92)+(this.rb&&this.rb.idx===0?8:0),dt);
    if(m.moving){ const si=Math.floor(m.walk/Math.PI); if(si!==m.stepIdx){ m.stepIdx=si; AudioEngine.sfx.step(); Juice.spawnDust(m.x,m.y+1,2); } }   // footstep + dust on every step
    m.eat=Math.max(0,m.eat-dt);
    const r=this.rv, rsp=(late?56:mid?50:44)*(ptKind3===2?.80:ptKind3===1?.90:1)*(this.diff==="hard"?1.14:this.diff==="easy"?.88:1);
    r.eat=Math.max(0,r.eat-dt);
    if(r.freeze>0){ r.freeze-=dt; r.moving=false; }   // frozen by an ice fish: no moving, no eating
    else {
      r.think-=dt; if(r.think<=0||!this.fish.includes(r.tgt)){ r.tgt=this.pick(r,rsp); r.think=.8; }
      if(r.tgt) this.moveTo(r,r.tgt.x,r.tgt.y+4,rsp,dt); else this.moveTo(r,90,200,rsp*.5,dt);
    }
    for(const f of [...this.fish]){
      if(Math.hypot(f.x-m.x,f.y-(m.y-4))<10) this.take(f,true);
      else if(r.freeze<=0&&Math.hypot(f.x-r.x,f.y-(r.y-4))<10) this.take(f,false);
    }
    // retry hint: once the rival pulls well ahead, point at how to catch up (stay near it and snatch what it is after)
    if((this.attempt||0)>=1&&this.cd<=0){
      const gap=this.rs-this.sc;
      if(gap>=8&&this.time<64){ this.hint=true; if(!this.hintShown){ this.hintShown=true; toast("힌트! 깜냥 곁을 따라다니며 깜냥이 노리는 생선을 먼저 먹어!"); } }
      else if(gap<4) this.hint=false;
    }
    if(late&&!this.lateTold){ this.lateTold=true; toast("마지막 25초! 비싼 생선이 많지만 금방 사라져!"); }
    if(this.time<=0){
      this.time=0; S.fish=[this.sc,this.rs];
      if(this.sc>this.rs){ recordHardWin(1,"생선 모으기"); finish(true,`${this.sc} 대 ${this.rs}!\n생선 모으기도 승리했다!`+(this.diff==="hard"?"\n★ 어려움 도전 완료!":"")); }
      else finish(false,this.sc===this.rs?`${this.sc} 대 ${this.rs}, 동점이야!\n이번엔 꼭 이기자!`:`${this.sc} 대 ${this.rs}…\n깜냥이 더 많이 모았다!`);
    }
  },
  // notes on the "try again" card: after one failure a tip, after two the ice fish is announced
  retryNote(n){
    if(n===1) return "힌트: 격차가 벌어지면 깜냥 곁을 따라다니며,\n깜냥이 노리는 생선을 먼저 가로채 봐!";
    if(n>=2) return "이번엔 ‘얼음 생선’이 나타나!\n먹으면 깜냥이 잠깐 얼어붙어 멈춰. (깜냥에겐 그냥 5점 생선)";
    return "";
  },
  spawnIce(){
    const life=5.4; this.fish.push({x:16-OX+Math.random()*(148+2*OX),y:90+Math.random()*196,pts:5,key:ICE_FISH.key,life,max:life,ice:true});
    if(!this.iceTold){ this.iceTold=true; toast("얼음 생선 등장! 먹으면 깜냥이 잠깐 얼어붙어!"); }
  },
  moveTo(o,tx,ty,sp,dt){ const dx=tx-o.x, dy=ty-o.y, d=Math.hypot(dx,dy); if(d>1){ const s=Math.min(d,sp*dt); o.x+=dx/d*s; o.y+=dy/d*s; o.walk+=dt*9; o.moving=true; catFace(o,dx/d,dy/d); } else o.moving=false; },
  pick(r,sp){ let best=null,bv=0; for(const f of this.fish){ const d=Math.hypot(f.x-r.x,f.y-r.y); if(d/sp>f.life-.1) continue; const v=f.pts/(d+30); if(v>bv){ bv=v; best=f; } } return best; },
  spawnFish(late,mid){
    const lucky=(this.rb&&this.rb.idx===2) || this.diff==="easy" || perkTier("playful")>=2;
    const w=lucky?(late?[.18,.32,.32,.18]:mid?[.36,.34,.22,.08]:[.50,.34,.13,.03]):(late?[.25,.35,.27,.13]:mid?[.45,.33,.17,.05]:[.62,.3,.08,0]), roll=Math.random();
    let i=0, acc=0; for(;i<3;i++){ acc+=w[i]; if(roll<acc) break; }
    const F=FISH[i], life=((late?2.6:mid?3.8:5)*(F.pts>=10?.75:1)+(this.rb&&this.rb.idx===1&&this.diff!=="hard"?1.2:0))*(this.diff==="hard"?.85:1);
    this.fish.push({x:16-OX+Math.random()*(148+2*OX),y:86+Math.random()*204,pts:F.pts,key:F.key,life,max:life});
  },
  take(f,mine){
    this.fish.splice(this.fish.indexOf(f),1);
    (mine ? this.me : this.rv).eat=.35;      // munch animation
    if(mine){
      const bonus = f.pts>=3 ? perkTier("playful") : 0;
      const gain = f.pts + bonus;
      this.sc+=gain;
      if(f.ice){ this.rv.freeze=3.6; this.rv.tgt=null; AudioEngine.sfx.chime(); Juice.shake(0.2); Juice.spawnFloat(f.x,f.y-12,`+${gain} 얼음! 깜냥 멈춤!`,"#8fe3ff",1.3); burst(f.x,f.y,"#8fe3ff",16); }
      else if(f.pts>=10){ AudioEngine.sfx.chime(); Juice.shake(0.3); Juice.spawnFloat(f.x,f.y-12,`+${gain} 황금생선! ★`,"#ffcf3d",1.2); }
      else { AudioEngine.sfx.pickup(); Juice.spawnFloat(f.x,f.y-10,`+${gain}점!`,"#5effb1",1.0); }
      Juice.triggerSquash(1.24, 0.8);
      burst(f.x,f.y,f.pts>=10?"#ffcf3d":"#fff6a0",f.pts>=10?18:10);
    }
    else { this.rs+=f.pts; pop(f.x,f.y-8,"+"+f.pts,"#cfd2dc"); }
  },
  setTarget(p){ let best=null,bd=18; for(const f of this.fish){ const d=Math.hypot(f.x-p.x,f.y-p.y); if(d<bd){ bd=d; best=f; } } const q=best||p; this.me.tx=clamp(q.x,10-OX,170+OX); this.me.ty=clamp(q.y+4,84,306); },
  onDown(p){ if(this.cd<=0) this.setTarget(p); },
  onDrag(p){ if(this.cd<=0){ this.me.tx=clamp(p.x,10-OX,170+OX); this.me.ty=clamp(p.y+4,84,306); } },
  hud(){
    setHTML("chapter","<b>STAGE 04</b> · 생선 모으기");
    setHTML("stat",`남은 시간 <b>${Math.ceil(this.time)}</b>초`+(this.rb?` · <b>★ ${this.rb.name}</b>`:""));
    setHTML("quest",this.rv.freeze>0?"깜냥이 얼어붙었어! 지금 모아!":this.hint?"힌트: 깜냥 곁에서 생선을 가로채자!":this.time<25?"후반전! 비싼 생선을 노려!":"생선을 탭해서 먼저 잡아!");
    const top=Math.max(250,this.sc,this.rs);
    setHTML("meters", bar(`나 <b>${this.sc}</b>`,this.sc/top,"#ff7a59")+bar(`깜냥 <b>${this.rs}</b>`,this.rs/top,"#a7a9b8"));
  },
  draw(){
    const g=ctx;
    // Staggered warm stone station platform paving (replaces flat graph-paper grid!)
    pave(g, -OX, 72, VW, H-72, "#d6c1aa", "#baa188", "#e6d3be");
    g.globalAlpha=0.08;
    for(let sy=96;sy<H;sy+=84) R(g,-OX,sy,VW,24,"#ff9e5c");
    g.globalAlpha=1;
    // Detailed corrugated red freight train car along the top of the platform
    R(g,-OX,0,VW,62,"#ba4f41"); R(g,-OX,0,VW,4,"#d96c5b"); R(g,-OX,54,VW,8,"#8c342b");
    R(g,-OX,52,VW,2,"#ffd35c"); // freight car livery stripe
    for(let x=4-14*Math.ceil(OX/14);x<W+OX;x+=14){
      R(g,x,4,2,48,"#9c3d32"); R(g,x+2,4,1,48,"rgba(255,255,255,0.12)");
    }
    // Open glowing cargo doorway with sliding door rail, warm interior & stacked fish crate
    R(g,64,5,52,3,"#38282b"); // sliding door iron rail
    R(g,70,8,40,54,"#241618"); R(g,73,11,34,51,"#402c22");
    g.globalAlpha=0.20; ell(g,90,64,26,8,"#ffcf78"); g.globalAlpha=1;
    R(g,74,12,32,16,"#593e2e");
    stationCrate(g,78,42,24,16);
    // Stone platform edge & yellow tactile safety strip
    R(g,-OX,62,VW,6,"#857462"); R(g,-OX,62,VW,1,"#5c4e40"); R(g,-OX,67,VW,1,"#a89682");
    R(g,-OX,68,VW,4,"#f2c94c"); for(let x=2-6*Math.ceil(OX/6);x<W+OX;x+=6) R(g,x,69,3,2,"#d6a329");
    // Detailed wooden fish crates with iron corner brackets & shadows
    [[6,300],[154,100],[150,300]].forEach(([x,y])=>stationCrate(g,x,y-12,20,14));
    // Shimmering melted-ice fish puddle on platform
    ell(g,40,150,14,5,"rgba(46,110,150,0.28)"); ell(g,40,150,11,4,"#7ec8e8"); ell(g,37,149,5,2,"#c8f2ff");
    if(OX){   // wide station platform: framed destination boards & detailed crates
      for(let i=-Math.ceil(OX/72)-1;i<=Math.ceil((OX+W)/72);i++){
        const bx=14+i*72; if(bx+34>0&&bx<W) continue;
        R(g,bx-1,13,34,22,"#213b63"); R(g,bx,14,32,20,"#2f5f9a"); R(g,bx+2,16,28,16,"#fff4dc");
        R(g,bx+4,19,6,6,"#2bb3a8"); R(g,bx+12,20,14,2,"#2f5f9a"); R(g,bx+12,25,10,2,"#7a8ca8");
      }
      const cr=rng(55);
      for(let k=0;k<VW/38;k++){
        const x=-OX+Math.floor(cr()*VW), y=96+Math.floor(cr()*206);
        if(x+24>0&&x<W) continue;
        stationCrate(g,x,y-12,20,14);
      }
    }
    g.drawImage(SPR.chizu,156,74+(Math.sin(t*6)>0?-1:0));
    for(const f of this.fish){
      if(f.life<1.2&&Math.sin(t*22)>0) continue;
      shadow(f.x,f.y+4,4); g.drawImage(SPR[f.key],Math.round(f.x-5),Math.round(f.y-3+Math.sin(t*6+f.x)*1));
      if(f.pts>=10&&Math.sin(t*8+f.y)>.3) sparkle(Math.round(f.x+5),Math.round(f.y-4),1);
      if(f.ice){ g.globalAlpha=.22+.1*Math.sin(t*6); circ(g,Math.round(f.x),Math.round(f.y),9,"#8fe3ff"); g.globalAlpha=1; if(Math.sin(t*9+f.x)>0) sparkle(Math.round(f.x+6),Math.round(f.y-6),1); }
    }
    const ents=[[this.rv,SPR.stray,SPR.stray2,"#a7a9b8"],[this.me,SPR.cat,SPR.cat2,"#ff7a59"]].sort((a,b)=>a[0].y-b[0].y);
    for(const [o,a,b,c] of ents){ drawCatActor(g,o.x,o.y,o,o===this.rv,false,o!==this.rv); R(g,Math.round(o.x-2),Math.round(o.y-21),5,2,c); R(g,Math.round(o.x-1),Math.round(o.y-19),3,1,c); }
    const rv=this.rv;
    if(rv.freeze>0){   // an ice block around the frozen rival
      const rx=Math.round(rv.x), ry=Math.round(rv.y); g.globalAlpha=.5; R(g,rx-9,ry-18,18,19,"#8fe3ff"); g.globalAlpha=.9; R(g,rx-9,ry-18,18,1,"#e8fbff"); R(g,rx-9,ry,18,1,"#6ac0e8"); R(g,rx-9,ry-18,1,19,"#e8fbff"); g.globalAlpha=1;
      if(Math.sin(t*10)>0) sparkle(rx-5,ry-14,1);
    }
    if(this.hint&&!this.over&&this.cd<=0){
      tutArrow(Math.round(rv.x),Math.round(rv.y)-30);
      if(rv.tgt&&this.fish.includes(rv.tgt)) hl(Math.round(rv.tgt.x-8),Math.round(rv.tgt.y-7),16,12);
    }
    if(!this.over&&this.cd<=0&&Math.hypot(this.me.tx-this.me.x,this.me.ty-this.me.y)>3){ R(g,Math.round(this.me.tx-3),Math.round(this.me.ty-4),7,1,"#ffffff"); R(g,Math.round(this.me.tx),Math.round(this.me.ty-7),1,7,"#ffffff"); }
    drawParts();
    if(this.cd>0) sfx(this.cd>2.2?"3":this.cd>1.2?"2":this.cd>.2?"1":"시작!","big","42%");
  },
};

/* ---------- STAGE 04: hide and seek with the dog (side view) ---------- */
const S4_LEN=1500, GY4=246;
// Varied rhythm: early intro (150,320,510) -> mid twigs & pacing (710,890,1090) -> final sprint (1255,1395)
// Cover types have distinct traits:
//   box (haystack): balanced cover
//   can (sunflower bush): quick-shake cover (faster lose time), slightly faster breath drain
//   car (farm cart): spacious safe cover (slow breath drain, harder for dog to spot nearby)
const COVER_META={
  box:{w:30, drain:1.0, loseMul:1.0, nearSpot:16, label:"볏짚"},
  can:{w:24, drain:1.15, loseMul:0.72, nearSpot:16, label:"덤불"},
  car:{w:50, drain:0.55, loseMul:0.9, nearSpot:11, label:"수레"},
};
const COVERS=[[150,"box"],[320,"can"],[510,"car"],[710,"box"],[890,"can"],[1090,"car"],[1255,"can"],[1395,"box"]].map(([x,k])=>({x,k,w:COVER_META[k].w}));
// Dry leaf / twig patches in mid-to-late field: stepping on them rustles and alerts nearby Badugi
const TWIGS=[610, 995, 1180];
function drawCover(c,x,isCp,canHide){ // box = haystack, can = sunflower bush, car = farm cart
  x=Math.round(x); const y=GY4;
  // Soft ground contact shadow
  ctx.globalAlpha=.24; ell(ctx,x,y+1,Math.round(c.w/2)+3,3,"#2b1e10"); ctx.globalAlpha=1;
  if(c.k==="box"){
    ell(ctx,x,y-10,16,11,"#d9ac4c"); ell(ctx,x-1,y-11,14,9,"#ecc66a");
    R(ctx,x-16,y-10,32,10,"#e5bc5c");
    for(let k=-12;k<14;k+=4){ const hh=13-Math.floor(Math.abs(k)/3); R(ctx,x+k,y-hh-3,1,hh+1,"#b8882d"); }
    R(ctx,x-16,y-2,32,2,"#b8882d");
    // Stray straw tufts sticking out
    R(ctx,x-17,y-6,2,1,"#f4d882"); R(ctx,x+16,y-8,2,1,"#f4d882"); R(ctx,x-4,y-20,3,1,"#f4d882");
  } else if(c.k==="can"){
    circ(ctx,x,y-10,12,"#3d8749"); circ(ctx,x-6,y-13,7,"#4f9f5a"); circ(ctx,x+6,y-12,7,"#4f9f5a");
    circ(ctx,x-2,y-15,6,"#67bd67"); R(ctx,x-12,y-10,24,10,"#3d8749"); R(ctx,x-10,y-11,20,4,"#4f9f5a");
    // Blooming sunflowers on the bush
    const sw=Math.round(Math.sin(t*2.4+x*.05));
    [[-6,-24],[5,-26],[0,-19]].forEach(([dx,dy])=>{
      R(ctx,x+dx+sw,y+dy+4,1,5,"#356e2b");
      R(ctx,x+dx-2+sw,y+dy,5,5,"#ffcf3d"); R(ctx,x+dx-1+sw,y+dy+1,3,3,"#6e3d1e");
    });
  } else {
    // Cozy wooden farm cart with hay bales & spoked wheels
    R(ctx,x-24,y-22,48,13,"#9c6836"); R(ctx,x-24,y-22,48,2,"#c9945a"); R(ctx,x-24,y-11,48,2,"#754b24");
    for(let k=-20;k<24;k+=8) R(ctx,x+k,y-20,1,9,"#754b24");
    R(ctx,x+24,y-17,11,2,"#8a5a30"); R(ctx,x+33,y-19,2,4,"#6e4522");
    // Hay stacked inside cart
    R(ctx,x-20,y-29,13,7,"#e8c060"); R(ctx,x-20,y-29,13,2,"#f5d987"); R(ctx,x-14,y-28,1,5,"#b8882d");
    R(ctx,x-5,y-30,15,8,"#e8c060"); R(ctx,x-5,y-30,15,2,"#f5d987"); R(ctx,x+2,y-29,1,6,"#b8882d");
    // Dark shelter shadow underneath cart
    R(ctx,x-18,y-9,36,7,"rgba(32,20,12,0.38)");
    // Wheels
    [-14,14].forEach(wx=>{ circ(ctx,x+wx,y-6,6,"#4d3526"); circ(ctx,x+wx,y-6,4,"#6e4c36"); circ(ctx,x+wx,y-6,2,"#c9945a"); });
  }
  // Checkpoint flag on secured covers
  if(isCp){
    const fy=c.k==="car"?y-32:y-22;
    R(ctx,x+Math.round(c.w/2)-2,fy-10,1,12,"#6e4724");
    const wave=Math.sin(t*7+x)>0?1:0;
    R(ctx,x+Math.round(c.w/2)-1,fy-10,7,5,"#2bb3a8");
    R(ctx,x+Math.round(c.w/2)-1,fy-10,7,1,"#7ff5e8");
    R(ctx,x+Math.round(c.w/2)+6,fy-10+wave,2,3,"#2bb3a8");
  }
  // Highlight prompt when cat is within hiding range
  if(canHide){
    const bob=Math.round(Math.sin(t*8)*1.5);
    const topY=(c.k==="car"?y-36:c.k==="can"?y-32:y-26)+bob;
    // Downward golden pointer arrow
    R(ctx,x-3,topY-3,7,2,"#ffcf3d"); R(ctx,x-2,topY-1,5,2,"#ffcf3d"); R(ctx,x-1,topY+1,3,1,"#ffcf3d"); R(ctx,x,topY+2,1,1,"#ffcf3d");
    R(ctx,x-2,topY-3,5,1,"#fff5b8");
  }
}
/* dog tunables (balance-tested with window.__v7.sim4 on ?debug): responsive stealth rhythm with panting recovery window and distinct cover perks */
const D4={view:135,near:22,sprint:[2.1,2.35],sprintSp:[108,120],chaseSp:63,gap:[3.2,2.7],gapRand:1.2,pant:1.25,searchSp:44,sweep:[20,24],look:1.8,leave:1.8,rest:1.1,lose:.45,hear:54,startX:-55,respawn:175,hideMax:5.4,tired:1.0};
const ST4={
  wide:true, title:"STAGE 05 · 강아지와 숨바꼭질!", pad:"hide",
  tutorial:"바둑이에게 잡히지 말고 들판 건너편 둥지까지 가자!\n\n볏짚 · 해바라기 덤불 · 수레 앞에서 ‘숨기(Space / ↓)’를 꾹 누르면 몸을 숨겨.\n• 수레: 숨 참기가 천천히 줄어 오래 버틸 수 있어!\n• 덤불: 바둑이 시야를 더 빨리 따돌려!\n\n바둑이가 전력 질주 뒤 헥헥거릴 때가 달릴 기회야.\n길 위의 마른 나뭇가지를 밟으면 바스락 소리에 바둑이가 달려오니 조심해!",
  ctrl:{keys:"← → 방향키 · 이동\nSpace 또는 ↓ 꾹 · 숨기",touch:"◀ ▶ 버튼 · 이동\n‘숨기’ 버튼 꾹 누르기 · 숨기"},
  chip:{keys:"<kbd>←</kbd><kbd>→</kbd> 이동 · <kbd>Space</kbd>/<kbd>↓</kbd> 숨기",touch:"◀ ▶ 이동 · 숨기 버튼 꾹"},
  start(){ this.over=false; this.diff=routeDiff(2); this.rb=routeBuff(2); this.hold={}; this.cat={x:40,dir:1,moving:false,hidden:false,hideT:0}; this.tired=0; this.dog={x:D4.startX,face:1,st:"rest",tm:1.2,path:[],pi:0,sn:0,bark:0,sprint:0,next:4.5,last:40,alert:0,moving:false}; this.cp=40; this.cam=0; this.freeze=0; this.caught=0; this.half=false; this.flash=0; this.noCover=0; this.twigCd={}; this.ripples=[]; this.lowWarn=0; toast(`난이도 [${DIFF_LABEL[this.diff]}]`+(this.rb?` · ★ ${this.rb.name}`:"")); },
  coverAt(x){ const ptK=perkTier("kind"); return COVERS.find(c=>Math.abs(x-c.x)<c.w/2+(ptK===2?13:ptK===1?7:4)); },
  viewDist(){ return D4.view*(this.rb&&this.rb.idx===0?.82:1)*(perkTier("kind")>=2?.88:1)*(this.diff==="hard"?1.14:this.diff==="easy"?.85:1); },
  maxHold(){ return D4.hideMax+perkTier("brave")*1.2+(this.rb&&this.rb.idx===1?1.5:0); },
  update(dt){
    const c=this.cat;
    this.flash=Math.max(0,this.flash-dt); this.noCover=Math.max(0,this.noCover-dt); this.lowWarn=Math.max(0,this.lowWarn-dt);
    for(const tx in this.twigCd) this.twigCd[tx]=Math.max(0,this.twigCd[tx]-dt);
    for(let i=this.ripples.length-1;i>=0;i--){ this.ripples[i].r+=dt*42; this.ripples[i].a-=dt*1.3; if(this.ripples[i].a<=0) this.ripples.splice(i,1); }
    if(this.freeze>0){ this.freeze-=dt; if(this.freeze<=0) this.respawn(); return; }
    const cov=this.coverAt(c.x), meta=cov?COVER_META[cov.k]:COVER_META.box;
    const wantHide=!!(this.hold.hide||this.hold.d);
    // hiding costs breath: cover type modifies drain (cart 0.55x!), brave perk & train nap extend maxHold
    this.tired=Math.max(0,this.tired-dt);
    c.hidden=wantHide&&!!cov&&this.tired<=0;
    c.hideT=c.hidden?c.hideT+dt*meta.drain:Math.max(0,c.hideT-dt*1.8);
    const maxH=this.maxHold();
    if(c.hidden&&c.hideT/maxH>.76&&this.lowWarn<=0){ this.lowWarn=1.2; AudioEngine.sfx.step(); }
    if(c.hidden&&c.hideT>maxH){ c.hidden=false; c.hideT=0; this.tired=D4.tired; toast("숨이 차서 더는 못 숨어! 어서 움직여!"); Juice.spawnFloat(c.x-this.cam,GY4-24,"헉헉…","#ffcf3d",1); }
    if(wantHide&&!cov&&this.noCover<=0){ toast("여긴 숨을 곳이 없어! 볏짚·덤불·수레 앞으로 가자"); this.noCover=2.5; }
    const mv=c.hidden?0:(this.hold.r?1:0)-(this.hold.l?1:0);
    c.moving=mv!==0; if(mv) c.dir=mv;
    c.x=clamp(c.x+mv*(this.rb&&this.rb.idx===2?64:56)*dt,10,S4_LEN);
    // Twig rustle hazard: walking across dry twigs alerts Badugi if within hearing range
    const d=this.dog;
    if(c.moving&&!c.hidden){
      for(const tx of TWIGS){
        if(Math.abs(c.x-tx)<9 && !(this.twigCd[tx]>0)){
          this.twigCd[tx]=3.2;
          this.ripples.push({x:tx,y:GY4+2,r:4,a:0.9});
          AudioEngine.sfx.step();
          Juice.spawnFloat(tx-this.cam,GY4-14,"바스락!","#ffcf3d",0.85);
          if(Math.abs(c.x-d.x)<195 && d.st!=="chase" && d.st!=="pant"){
            d.last=tx; d.st="search"; d.path=[clamp(tx+14,0,S4_LEN),clamp(tx-14,0,S4_LEN)]; d.pi=0; d.sn=0; d.alert=Math.max(d.alert,68);
            toast("바스락! 바둑이가 소리를 듣고 다가온다!");
          }
        }
      }
    }
    const safe=d.st!=="chase";
    for(const k of COVERS) if(c.x>k.x+20&&k.x>this.cp&&safe){ this.cp=k.x; AudioEngine.sfx.chime(); Juice.spawnSparkles(c.x-this.cam,GY4-10,"#5effb1",12); Juice.spawnFloat(c.x-this.cam,GY4-22,"체크포인트!","#5effb1",1.05); toast("체크포인트 저장!"); }
    if(!this.half&&c.x>760){ this.half=true; toast("바둑이가 더 빨라졌다! 조심!"); }
    this.dogAI(dt);
    if(this.over||this.freeze>0) return;
    if(c.x>=S4_LEN-24){ recordHardWin(2,"강아지 숨바꼭질"); finish(true,`바둑이를 따돌리고 아기 오리 둥지에 도착했다!\n붙잡힌 횟수 ${this.caught}번`+(this.diff==="hard"?"\n★ 어려움 도전 완료!":"")); }
    this.cam=clamp(c.x-72,OX,Math.max(OX,S4_LEN-W-OX));
  },
  sees(){ const c=this.cat, d=this.dog; if(c.hidden||d.st==="pant") return false; const dx=c.x-d.x, vw=this.viewDist(); return Math.abs(dx)<D4.near||(Math.sign(dx)===d.face&&Math.abs(dx)<vw); },
  spotted(){ const d=this.dog; d.st="chase"; d.bark=.6; d.last=this.cat.x; d.next=2.6; d.sprint=0; AudioEngine.sfx.bark(); Juice.shake(0.5); Juice.spawnSweat(this.cat.x-this.cam,GY4-14); Juice.spawnFloat(this.cat.x-this.cam,GY4-24,"들켰다! !","#ff7a59",1.15); toast("멍! 들켰다! 도망쳐!"); },
  dogAI(dt){
    const c=this.cat, d=this.dog, ad=Math.abs(c.x-d.x);
    const cov=this.coverAt(c.x), meta=cov?COVER_META[cov.k]:COVER_META.box;
    d.bark=Math.max(0,d.bark-dt); d.moving=false;
    const step=(tx,sp)=>{ const v=tx-d.x; if(Math.abs(v)>1){ d.face=Math.sign(v); d.x+=Math.sign(v)*Math.min(Math.abs(v),sp*dt); d.moving=true; } };
    if(d.st==="rest"){
      d.tm-=dt; d.alert=Math.max(0,d.alert-30*dt);
      if(ad<D4.near&&!c.hidden) return this.caughtBy("바둑이 바로 옆을 지나다 들켰다!");
      if(d.tm<=0){ d.st="chase"; d.bark=.75; d.next=3.4+Math.random()*1.8; }
      return;
    }
    if(d.st==="pant"){
      // Recovery window after a full sprint: Badugi catches its breath, giving the cat a clear window to advance!
      d.tm-=dt; d.alert=Math.max(40,d.alert-24*dt);
      if(ad<12&&!c.hidden) return this.caughtBy("헥헥대는 바둑이와 부딪혔다!");
      if(d.tm<=0){ d.st="chase"; d.next=D4.gap[this.half?1:0]+Math.random()*D4.gapRand; }
      return;
    }
    if(d.st==="chase"){
      if(!c.hidden){ d.last=c.x; d.lose=0; }
      else {
        if(ad<meta.nearSpot) return this.caughtBy("숨는 모습을 바둑이에게 들켰다!");
        // the dog only gives up after you have stayed hidden for a moment (faster in sunflower bushes)
        d.lose=(d.lose||0)+dt;
        if(d.lose>D4.lose*meta.loseMul){ d.lose=0; d.st="search"; d.path=[d.last+D4.sweep[1],d.last-D4.sweep[0]].map(x=>clamp(x,0,S4_LEN)); d.pi=0; d.sn=0; d.sprint=0; return; }
      }
      d.next-=dt;
      if(d.next<=0&&d.sprint===0&&d.bark<=0){ d.bark=.65; d.sprint=-1; AudioEngine.sfx.bark(); }
      if(d.sprint===-1&&d.bark<=0) d.sprint=D4.sprint[this.half?1:0];
      if(d.sprint>0){
        d.sprint-=dt;
        if(d.sprint<=0){
          d.sprint=0; d.st="pant"; d.tm=D4.pant;
          Juice.spawnFloat(d.x-this.cam,GY4-22,"헥헥…","#8fd0f2",0.9);
          return;
        }
      }
      const dfSp=this.diff==="hard"?1.12:this.diff==="easy"?.90:1;
      step(d.last,(d.sprint>0?D4.sprintSp[this.half?1:0]:(d.bark>0?22:D4.chaseSp))*dfSp);
      d.alert=Math.min(100,d.alert+60*dt);
      if(ad<9) return this.caughtBy("바둑이에게 붙잡혔다!");
      return;
    }
    if(d.st==="search"){
      const tx=d.path[d.pi];
      if(Math.abs(tx-d.x)>1) step(tx,D4.searchSp);
      else { d.sn+=dt; d.face=Math.floor(d.sn/.45)%2?-1:1; if(d.sn>.85){ d.pi++; d.sn=0; if(d.pi>=d.path.length){ d.st="look"; d.tm=D4.look; } } }
      if(c.hidden) d.alert=clamp(100-ad*2.2,20,92);
      else if(this.sees()||(c.moving&&ad<D4.hear)){ if(ad<12) return this.caughtBy("들켰다! 바둑이에게 붙잡혔다!"); this.spotted(); }
      return;
    }
    if(d.st==="look"){
      d.tm-=dt; d.face=Math.floor(d.tm/.75)%2?-1:1; d.alert=Math.max(35,d.alert-14*dt);
      if(this.sees()){ this.spotted(); return; }
      if(d.tm<=0){ d.st="leave"; d.tm=D4.leave; }
      return;
    }
    if(d.st==="leave"){
      d.tm-=dt; d.face=-1; d.x-=30*dt; d.moving=true; d.alert=Math.max(0,d.alert-30*dt);
      if(ad<20&&!c.hidden){ this.spotted(); return; }
      if(d.tm<=0){ d.st="rest"; d.tm=D4.rest; }
    }
  },
  caughtBy(msg){ this.caught++; S.caught++; this.freeze=1.1; this.flash=.45; AudioEngine.sfx.hit(); Juice.shake(0.8); Juice.triggerSquash(1.4,0.6); Juice.spawnSweat(this.cat.x-this.cam,GY4-12); burst(this.cat.x,GY4-8,"#fff6a0",16); toast(msg+" 체크포인트부터 다시!"); },
  respawn(){ const c=this.cat, d=this.dog; c.x=this.cp; c.dir=1; c.hidden=false; c.hideT=0; this.tired=0; Object.assign(d,{x:this.cp-D4.respawn,st:"rest",tm:1.4,sprint:0,bark:0,alert:0,face:1,next:4}); this.cam=clamp(c.x-72,OX,Math.max(OX,S4_LEN-W-OX)); },
  hud(){
    const c=this.cat, d=this.dog, close=1-Math.min(1,Math.abs(c.x-d.x)/160), maxH=this.maxHold();
    const cov=this.coverAt(c.x);
    const tip=c.hidden?`숨는 중 (${COVER_META[cov?cov.k:"box"].label})… 손 떼지 마!`:d.st==="pant"?"바둑이가 헥헥거려! 지금 달려!":d.st==="chase"&&close>.5?"바둑이가 가까워! 숨어!":d.st==="look"?"고개 돌릴 때 전진!":d.st==="leave"||d.st==="rest"?"지금이야! 전진!":cov?"Space/↓로 여기 숨을 수 있어!":"둥지까지 도망치자!";
    setHTML("chapter","<b>STAGE 05</b> · 바둑이와 숨바꼭질");
    setHTML("stat",`붙잡힘 <b>${this.caught}</b>`+(this.rb?` · <b>★ ${this.rb.name}</b>`:""));
    setHTML("quest", tip);
    const breathRatio=this.tired>0?0:Math.max(0,1-c.hideT/maxH);
    setHTML("meters", bar("바둑이",close,close>.66?"#e3524f":close>.33?"#ffcf3d":"#8fd88a")+bar("숨 참기",breathRatio,this.tired>0?"#e3524f":breathRatio<.28?"#ffcf3d":"#8fd88a")+bar("둥지",c.x/S4_LEN,"#2bb3a8"));
  },
  draw(){
    const g=ctx, cam=Math.round(this.cam), c=this.cat, d=this.dog;
    // 1. Morning sky (skyB already draws sculpted drifting clouds) + warm sun glow
    skyB(SKY.morn);
    if(typeof g.createRadialGradient==="function"){
      const sx=W-34, sy=38, sr=g.createRadialGradient(sx,sy,4,sx,sy,46);
      sr.addColorStop(0,"rgba(255,250,210,0.55)"); sr.addColorStop(0.45,"rgba(255,244,190,0.18)"); sr.addColorStop(1,"rgba(255,244,190,0)");
      g.fillStyle=sr; g.fillRect(sx-46,sy-46,92,92);
    }
    circ(g,W-34,38,9,"#fff7cc"); circ(g,W-34,38,6,"#ffffff");
    // 2. Seamless multi-layer parallax: far mountains -> mist fill -> rolling green hills -> sunflower field
    loop(LY.far,cam*.14,116);
    R(g,-OX,172,VW,34,"#7faec9"); // eliminates any sky-gap seam beneath LY.far
    loop(LY.hills,cam*.28,142);
    R(g,-OX,198,VW,24,"#73bd6a"); // seamless ground fill beneath LY.hills
    loop(LY.field,cam*.45,162);
    // 3. Mid-foreground meadow strip (y=218..GY4-6) + rustic wooden fence + organic sunflower clusters
    R(g,-OX,218,VW,GY4-224,"#82c252"); R(g,-OX,218,VW,3,"#98d664"); R(g,-OX,GY4-14,VW,10,"#73b346");
    // Wooden countryside fence along the back edge of the dirt path
    const fOff=cam*.82;
    R(g,-OX,GY4-17,VW,2,"#99663a"); R(g,-OX,GY4-17,VW,1,"#b57e4d");
    R(g,-OX,GY4-11,VW,2,"#875730");
    for(let x=-(Math.round(fOff)%26)-26*Math.ceil(OX/26);x<W+OX;x+=26){
      R(g,x,GY4-20,3,15,"#7a502c"); R(g,x,GY4-20,1,15,"#a87446");
    }
    // Organic scattered sunflower clusters behind the fence (deterministic hash, slight breeze sway)
    const si0=Math.floor((fOff-OX)/15)-1, si1=Math.ceil((fOff+W+OX)/15)+1;
    for(let i=si0;i<=si1;i++){
      const h=Math.abs((i*73856093)^(i*19349663));
      if((h%5)<2) continue; // natural clusters & gaps instead of a rigid row
      const sx=Math.round(i*15-fOff)+(h%9)-4;
      const sy=221+(h%12);
      const sway=Math.round(Math.sin(t*2.1+i*.7)*0.7);
      sunflower(g,sx+sway,sy);
    }
    // 4. Country dirt lane (GY4-6 .. GY4+15) + lush foreground meadow with wildflowers & grass tufts (GY4+15 .. H)
    R(g,-OX,GY4-6,VW,21,"#d8b07a");
    R(g,-OX,GY4-6,VW,2,"#8cc456"); // grassy upper verge
    R(g,-OX,GY4-4,VW,2,"#e8c694"); // sunlit top edge
    R(g,-OX,GY4+13,VW,2,"#b88d55"); // shaded lower verge
    // Dirt lane pebbles & tracks
    const pi0=Math.floor((cam-OX)/20)-1, pi1=Math.ceil((cam+W+OX)/20)+1;
    for(let bi=pi0;bi<=pi1;bi++){
      const h=Math.abs((bi*2654435761)^(bi*1597334677));
      const px=Math.round(bi*20-cam)+(h%14);
      R(g,px,GY4+1+(h%9),2+(h%3),1,(h%2)?"#c49a62":"#b0854d");
    }
    // Foreground meadow below the dirt lane (replaces empty tan void)
    R(g,-OX,GY4+15,VW,H-(GY4+15),"#8bbf54");
    R(g,-OX,GY4+15,VW,4,"#9cd463");
    R(g,-OX,GY4+38,VW,H-(GY4+38),"#7eb048");
    R(g,-OX,GY4+58,VW,H-(GY4+58),"#6fa03c");
    const fi0=Math.floor((cam*1.08-OX)/18)-1, fi1=Math.ceil((cam*1.08+W+OX)/18)+1;
    for(let bi=fi0;bi<=fi1;bi++){
      const h=Math.abs((bi*83492791)^(bi*2971215073));
      const fx=Math.round(bi*18-cam*1.08)+(h%11), fy=GY4+20+((h>>>4)%46);
      if((h%5)===0){ R(g,fx,fy,3,3,"#ff9fc0"); R(g,fx+1,fy+1,1,1,"#fff3a0"); }
      else if((h%6)===0){ R(g,fx,fy,3,3,"#ffffff"); R(g,fx+1,fy+1,1,1,"#ffcf3d"); }
      else if((h%3)===0){ R(g,fx,fy,2,3,"#5e9432"); R(g,fx+2,fy-1,1,3,"#a8de6f"); }
    }
    // 5. Dry leaf / twig hazard patches on the dirt path
    for(const tx of TWIGS){
      const sx=Math.round(tx-cam); if(sx<-OX-20||sx>W+OX+20) continue;
      ell(g,sx,GY4+3,9,3,"rgba(105,68,28,0.45)");
      R(g,sx-7,GY4+1,6,1,"#7a4a20"); R(g,sx-2,GY4+2,7,1,"#9c622e"); R(g,sx-5,GY4+4,5,1,"#6e401a");
      R(g,sx-4,GY4+2,2,2,"#d98938"); R(g,sx+3,GY4+1,2,2,"#c9762c"); R(g,sx+1,GY4+4,2,1,"#e8a848");
    }
    // Sound wave ripples from rustled twigs
    for(const rp of this.ripples){
      const rx=Math.round(rp.x-cam);
      g.save(); g.globalAlpha=Math.max(0,rp.a); g.strokeStyle="#ffcf3d"; g.lineWidth=1;
      g.beginPath(); g.ellipse(rx,rp.y,rp.r,rp.r*0.35,0,0,Math.PI*2); g.stroke();
      g.restore();
    }
    // 6. Goal duckling nest & signpost
    const gx=S4_LEN-cam;
    if(gx<W+OX+40){
      ell(g,gx+8,GY4-3,15,5,"#8a5a2c"); ell(g,gx+8,GY4-4,12,3,"#c9945a");
      [0,7,14].forEach((o,k)=>g.drawImage(SPR.duck,gx+o-4,GY4-14+(Math.sin(t*6+k)>0?-1:0)));
      R(g,gx-24,GY4-62,3,62,"#7a4e26"); R(g,gx-24,GY4-62,1,62,"#a87446");
      R(g,gx-40,GY4-66,36,12,"#1e7d75"); R(g,gx-39,GY4-65,34,10,"#2bb3a8"); R(g,gx-39,GY4-65,34,1,"#66e3d8");
      R(g,gx-36,GY4-61,20,3,"#ffffff"); R(g,gx-13,GY4-63,2,7,"#ffffff"); R(g,gx-11,GY4-61,2,3,"#ffffff");
    }
    // 7. Badugi vision cone (synced with actual viewDist(), rendered beneath covers & actors with crisp outline)
    const dx=d.x-cam;
    if(d.st!=="rest" && d.st!=="pant" && dx>-OX-160 && dx<W+OX+160){
      const vd=Math.round(this.viewDist());
      g.save();
      const isChase=d.st==="chase";
      g.fillStyle=isChase?"rgba(235,64,52,0.22)":"rgba(245,196,66,0.20)";
      g.strokeStyle=isChase?"rgba(227,50,47,0.65)":"rgba(214,158,30,0.65)";
      g.lineWidth=1;
      g.beginPath();
      g.moveTo(dx,GY4-8);
      g.lineTo(dx+d.face*vd,GY4-30);
      g.lineTo(dx+d.face*vd,GY4+6);
      g.closePath();
      g.fill();
      g.setLineDash([4,3]); g.stroke();
      g.restore();
    }
    // 8. Proper depth ordering: if cat is HIDDEN, draw cat BEHIND the cover; otherwise draw cover first, then cat in front
    const curCov=this.coverAt(c.x);
    const catBlink=this.freeze>0&&Math.sin(t*14)>0; // <= 3Hz friendly hit blink
    if(c.hidden && !catBlink){
      g.globalAlpha=.72; sideSpr(c.x-cam,GY4-2,c.dir,false,SPR.catSide,SPR.catSideB); g.globalAlpha=1;
    }
    for(const k of COVERS){
      const sx=k.x-cam;
      if(sx>-OX-48&&sx<W+OX+48) drawCover(k,sx,k.x<=this.cp,!c.hidden&&curCov===k&&this.tired<=0);
    }
    if(!c.hidden && !catBlink){
      sideSpr(c.x-cam,GY4+2,c.dir,c.moving,SPR.catSide,SPR.catSideB);
    }
    // Overhead breath gauge when hiding, recovering, or tired (keeps player's eyes on the action)
    const maxH=this.maxHold();
    if(c.hidden || c.hideT>0.15 || this.tired>0){
      const bx=Math.round(c.x-cam)-11, by=GY4-(c.hidden&&curCov&&curCov.k==="car"?36:26);
      const ratio=this.tired>0?0:Math.max(0,1-c.hideT/maxH);
      R(g,bx-1,by-1,24,5,"#1b1830");
      R(g,bx,by,22,3,"#383154");
      const col=this.tired>0?"#e3524f":ratio<.28?(Math.sin(t*14)>0?"#ff5a5a":"#ffcf3d"):"#5effb1";
      R(g,bx,by,Math.round(22*ratio),3,col);
    }
    // 9. Badugi actor & state indicators
    if(dx>-OX-24&&dx<W+OX+24){
      drawDogActor(ctx,dx,GY4+2,{dir:d.face,moving:d.moving||d.st==="chase",sprint:d.sprint>0,bark:d.bark>0,rest:d.st==="rest"});
      if(d.bark>0||d.sprint>0) bubble(dx,GY4-20,"!");
      else if(d.st==="pant"){
        bubble(dx,GY4-20,"…");
        if(Math.sin(t*12)>0) R(g,Math.round(dx+d.face*7),GY4-10,2,2,"#8fe3ff"); // panting sweat drop
      } else if(d.st==="search") bubble(dx,GY4-20,"…");
      else if(d.st==="look") bubbleAt(Math.round(dx),GY4-20,"?");
      else if(d.st==="rest") for(let k=0;k<2;k++){ const ph=(t*.6+k*.5)%1; zz(Math.round(dx+8+ph*6),Math.round(GY4-19-ph*12),1-ph); }
    } else if(dx<=-OX-24){
      // Clear off-screen Badugi proximity & sprint warning badge on left edge
      const dist=Math.max(0,Math.round(c.x-d.x));
      const urgent=d.sprint>0||d.bark>0||dist<140;
      const blink=!urgent || Math.sin(t*(d.sprint>0?14:8))>-0.3;
      if(blink){
        const ex=-OX+4, ey=GY4-16;
        R(g,ex,ey,14,12,"#1b1830");
        R(g,ex+1,ey+1,12,10,urgent?"#e3524f":"#e8a838");
        // Left-pointing arrow + exclamation
        R(g,ex+3,ey+5,2,2,"#ffffff"); R(g,ex+5,ey+4,1,4,"#ffffff");
        R(g,ex+8,ey+3,2,4,"#ffffff"); R(g,ex+8,ey+8,2,2,"#ffffff");
      }
    }
    if(d.bark>0) sfx("멍!","big","54%");
    drawParts(cam);
    if(this.flash>0){ g.globalAlpha=this.flash; R(g,-OX,0,VW,H,"#ff5a5a"); g.globalAlpha=1; }
  },
};

/* ---------- STAGE 05: find the real home ---------- */
const S5_W=600, GY5=214, WALK5=258;
// only #4 matches all three clues: red∧blue = {2,4}, red∧sun = {0,4}, blue∧sun = {1,3,4}
const HOUSES=[
  {x:14,roof:"red",door:"green",pot:"sun",wall:"#fff1d6"},
  {x:110,roof:"blue",door:"blue",pot:"sun",wall:"#e6f4ea"},
  {x:206,roof:"red",door:"blue",pot:"cactus",wall:"#f8e1d6"},
  {x:302,roof:"yellow",door:"blue",pot:"sun",wall:"#ece4f6"},
  {x:398,roof:"red",door:"blue",pot:"sun",wall:"#fff6e0",home:true},
  {x:494,roof:"red",door:"brown",pot:"tulip",wall:"#e2eef8"},
];
const FEAT={roof:{label:"빨간 지붕",want:"red",miss:"지붕 색",c:"#e3524f"},door:{label:"파란 현관문",want:"blue",miss:"현관문 색",c:"#3d7fd6"},pot:{label:"해바라기 화분",want:"sun",miss:"화분",c:"#ffcf3d"}};
const SPOTS=[
  {x:97,k:"poster",clue:"roof",title:"단서 1 · 빨간 지붕",text:"전봇대에 전단지가 붙어 있다.\n‘고양이를 찾습니다 — 빨간 지붕 집, 수아’\n수아 그림 속 우리 새 집도 빨간 지붕이었어!"},
  {x:193,k:"trash",text:"쓰레기통을 뒤져 봤다.\n생선 뼈만 잔뜩… 단서는 없네."},
  {x:289,k:"cart",clue:"pot",title:"단서 2 · 해바라기 화분",text:"꽃수레에 해바라기 화분이 가득하다.\n수아가 새 집 현관에 해바라기 화분을 두겠다고 했지!"},
  {x:385,k:"bench",text:"벤치에서 낮잠 자던 이웃 고양이가 말했다.\n“빨간 지붕 집? 이 동네엔 여러 채 있다냥.\n문 색이랑 화분도 잘 봐.”"},
  {x:584,k:"paint",clue:"door",title:"단서 3 · 파란 현관문",text:"파란 페인트 통이 놓여 있다.\n수아 그림 속 우리 새 집 현관문도 이렇게 파란색이었어!"},
];
function spotRect(s){ return {poster:[s.x-11,174,22,70],trash:[s.x-11,212,22,32],cart:[s.x-15,206,30,38],bench:[s.x-15,212,30,32],paint:[s.x-15,220,30,24]}[s.k]; }
function drawSpot(s,x){
  x=Math.round(x); const b=242;
  if(s.k==="poster"){
    ell(ctx,x,b+1,6,2,"rgba(30,24,18,0.22)");
    R(ctx,x-2,118,4,b-118,"#6e5e50"); R(ctx,x-1,118,2,b-118,"#948272");
    R(ctx,x-10,122,21,2,"#594b3f"); R(ctx,x-8,120,2,2,"#a8b0c4"); R(ctx,x+7,120,2,2,"#a8b0c4");
    R(ctx,x-8,179,17,21,"rgba(30,24,18,0.18)");
    R(ctx,x-7,179,15,20,"#fffaf0"); R(ctx,x-2,178,5,2,"#ffd35c"); // tape at top
    R(ctx,x-5,182,11,7,"#ffe2b8"); ctx.drawImage(SPR.cat,0,0,SPR.cat.width,SPR.cat.height,x-4,182,8,8);
    R(ctx,x-5,191,11,1,"#e3524f"); R(ctx,x-5,194,8,1,"#e3524f"); R(ctx,x-5,196,10,1,"#c0504d");
  }
  else if(s.k==="trash"){
    ell(ctx,x,b+1,10,3,"rgba(30,24,18,0.24)");
    R(ctx,x-7,b-20,14,20,"#4d7559"); R(ctx,x-6,b-20,10,20,"#639170");
    R(ctx,x-4,b-18,1,16,"#42664d"); R(ctx,x,b-18,1,16,"#42664d"); R(ctx,x+4,b-18,1,16,"#42664d");
    R(ctx,x-8,b-22,16,3,"#7aa886"); R(ctx,x-8,b-22,16,1,"#9ec9a8");
    R(ctx,x-3,b-24,6,2,"#5e8a6a"); R(ctx,x-7,b-12,14,1,"#3b5c45");
  }
  else if(s.k==="cart"){
    ell(ctx,x,b+1,16,3,"rgba(30,24,18,0.24)");
    R(ctx,x+14,b-13,6,2,"#7a5230"); R(ctx,x+18,b-16,2,5,"#59381c"); // push handle
    R(ctx,x-14,b-15,28,9,"#9e6f3b"); R(ctx,x-13,b-14,26,7,"#c49258"); R(ctx,x-14,b-15,28,2,"#e0b07a");
    R(ctx,x-14,b-10,28,1,"#7a5230");
    [-9,9].forEach(ox=>{ circ(ctx,x+ox,b-3,4,"#4a3222"); circ(ctx,x+ox,b-3,2,"#8a633b"); R(ctx,x+ox,b-3,1,1,"#e0b07a"); });
    [-8,1,9].forEach(o=>pot(ctx,x+o,b-15,"sun"));
  }
  else if(s.k==="bench"){
    bench(ctx,x-14,b-9,28);
    ctx.drawImage(SPR.neighborSleep,x-8,b-23);
  }
  else if(s.k==="paint"){
    ell(ctx,x,b+1,17,3,"rgba(30,24,18,0.22)");
    ell(ctx,x,b,15,2,"#3d7fd6"); ell(ctx,x-2,b,8,1,"#73b4fa");
    [-7,6].forEach(o=>{
      R(ctx,x+o-5,b-12,10,12,"#c2ccd9"); R(ctx,x+o-4,b-12,6,12,"#e8eff7");
      R(ctx,x+o-5,b-12,10,3,"#3d7fd6"); R(ctx,x+o-2,b-9,2,5,"#3d7fd6"); R(ctx,x+o+1,b-9,1,3,"#73b4fa");
    });
  }
}
const ST5={
  wide:true, title:"STAGE 07 · 진짜 우리 집은 어디?", pad:"walk",
  tutorial:"해솔마을엔 비슷한 집이 잔뜩! 수아가 그려 준 그림 속 집은 이래.\n\n빨간 지붕 · 파란 현관문 · 해바라기 화분\n\n마을을 돌아다니며 이 특징을 가진 집을 찾아봐. 단서 3개를 모으면 세 가지가 모두 맞는 집의 현관을 눌러!\n틀려도 괜찮아, 힌트를 얻고 다시 고를 수 있어.",
  ctrl:{keys:"← → 방향키 · 걷기\n클릭 · 그곳으로 걸어가 살펴보기",touch:"화면 탭 · 그곳으로 걸어가 살펴보기\n좌우로 끌기 · 둘러보기 (◀ ▶ 버튼도 가능)"},
  chip:{keys:"<kbd>←</kbd><kbd>→</kbd> 걷기 · 클릭으로 살펴보기",touch:"탭으로 걷기 · 끌어서 둘러보기"},
  start(){
    this.over=false; this.diff=routeDiff(3); this.maxWrong=this.diff==="hard"?3:99; this.wrongTries=0; this.rb=routeBuff(3); this.hold={}; this.cat={x:30,tx:30,dir:1,moving:false}; this.cam=OX; this.manual=false; this.clues=new Set(); this.seen=new Set(); this.wrong=new Set(); this.pending=null; this.busy=false; this.drag0=null;
    const ptCur=perkTier("curious");
    if((this.diff!=="hard" && this.rb && (this.rb.idx===0 || this.rb.idx===1)) || ptCur>=2){
      this.clues.add("roof"); const rs=SPOTS.find(s=>s.clue==="roof"); if(rs) this.seen.add(rs.k);
    }
    if(ptCur>=2){ const wi=HOUSES.findIndex(h=>!h.home); if(wi>=0) this.wrong.add(wi); }
    toast(`난이도 [${DIFF_LABEL[this.diff]}]`+(this.diff==="hard"?" · 오답 3회 제한":this.rb?` · ★ ${this.rb.name}`:""));
  },
  update(dt){
    const c=this.cat, mv=(this.hold.r?1:0)-(this.hold.l?1:0), spd=(this.rb&&this.rb.idx===1?72:58)+(perkTier("curious")>=1?10:0);
    if(this.busy){ c.moving=false; return; }
    if(mv){ this.pending=null; c.x=clamp(c.x+mv*spd*dt,8,S5_W-8); c.tx=c.x; c.dir=mv; c.moving=true; this.manual=false; }
    else {
      const dx=c.tx-c.x;
      if(Math.abs(dx)>1){ c.dir=Math.sign(dx); c.x+=Math.sign(dx)*Math.min(Math.abs(dx),spd*dt); c.moving=true; this.manual=false; }
      else { c.moving=false; if(this.pending){ const a=this.pending; this.pending=null; this.act(a); } }
    }
    if(!this.manual){ const goal=clamp(c.x-90,OX,Math.max(OX,S5_W-W-OX)); this.cam+=(goal-this.cam)*Math.min(1,dt*5); }
  },
  onTap(p){
    if(this.busy) return;
    const wx=this.cam+p.x, y=p.y;
    for(const s of SPOTS){ const r=spotRect(s); if(wx>=r[0]&&wx<=r[0]+r[2]&&y>=r[1]&&y<=r[1]+r[3]){ this.go(s.x,{type:"spot",s}); return; } }
    for(let i=0;i<HOUSES.length;i++){ const h=HOUSES[i]; if(wx>=h.x&&wx<=h.x+70&&y>=GY5-78&&y<=GY5+8){ this.go(h.x+35,{type:"house",i}); return; } }
    this.go(clamp(wx,8,S5_W-8),null);
  },
  go(x,a){ this.cat.tx=x; this.pending=a; this.manual=false; },
  onDown(p){ this.drag0={x:p.x,cam:this.cam}; },
  onDrag(p){ if(!this.drag0) return; this.manual=true; this.cam=clamp(this.drag0.cam-(p.x-this.drag0.x),OX,Math.max(OX,S5_W-W-OX)); },
  async act(a){
    this.busy=true; mode="cards";
    if(a.type==="spot"){
      const s=a.s; this.seen.add(s.k);
      if(s.clue&&!this.clues.has(s.clue)){
        this.clues.add(s.clue); AudioEngine.sfx.chime(); Juice.spawnFloat(s.x-this.cam,185,"단서 발견! ★","#ffcf3d",1.15); burst(s.x-this.cam,200,"#ffcf3d",20); this.hud();
        await showCards([{title:s.title,text:s.text}]);
        if(this.clues.size===3) toast("단서를 다 모았다! 세 가지가 모두 맞는 집 현관을 눌러 봐");
      } else await showCards([{title:s.clue?"이미 찾은 단서":"",text:s.text}]);
    } else {
      const h=HOUSES[a.i];
      if(this.clues.size<3){ await showCards([{title:"",text:`아직 기억이 흐릿해…\n단서를 더 모아 보자 (${this.clues.size}/3)`}]); }
      else if(this.wrong.has(a.i)){ await showCards([{title:"",text:"여긴 아까 확인했어. 우리 집이 아니야!"}]); }
      else {
        const yes=await ask("이 집이 우리 집일까?",["여기가 우리 집이야!","조금 더 둘러볼래"]);
        if(yes===0){
          if(h.home){ this.busy=false; recordHardWin(3,"진짜 우리 집 찾기"); finish(true,"빨간 지붕, 파란 현관문, 해바라기 화분!\n수아 그림 속 바로 그 집이야!"+(this.diff==="hard"?"\n★ 어려움 도전 완료!":"")); return; }
          this.wrong.add(a.i); this.wrongTries++; S.wrong++;
          if(this.diff==="hard" && this.wrongTries>=this.maxWrong){
            this.busy=false;
            finish(false,"기회 3번을 모두 써 버렸다!\n단서를 꼼꼼히 확인하고 다시 도전하자.");
            return;
          }
          const ok=[], bad=[];
          Object.entries(FEAT).forEach(([k,f])=>(h[k]===f.want?ok:bad).push(k==="roof"?f.label:k==="door"?f.label:f.label));
          const miss=Object.entries(FEAT).filter(([k,f])=>h[k]!==f.want).map(([k,f])=>f.miss);
          const rem=this.diff==="hard"?`\n(남은 기회: ${this.maxWrong-this.wrongTries}번)`:"";
          await showCards([{title:"앗, 여기가 아닌가 봐",text:`맞는 것: ${ok.join(", ")||"없음"}\n다른 것: ${miss.join(", ")}\n\n세 가지가 모두 맞는 집을 찾아보자!${rem}`}]);
        }
      }
    }
    this.busy=false; if(!this.over) mode="play";
  },
  hud(){
    const n=this.clues.size;
    setHTML("chapter","<b>STAGE 07</b> · 진짜 우리 집은?");
    setHTML("stat",`단서 <b>${n}</b>/3`+(this.diff==="hard"?` · 기회 <b>${Math.max(0,this.maxWrong-this.wrongTries)}</b>/3`:this.rb?` · <b>★ ${this.rb.name}</b>`:""));
    setHTML("quest",n<3?"마을을 살펴 단서 3개 찾기":"단서 3개가 맞는 우리 집 찾기!");
    setHTML("meters",`<div class="clues">${Object.entries(FEAT).map(([k,f])=>this.clues.has(k)?`<span class="clue on" style="--c:${f.c}">${f.label}</span>`:`<span class="clue">단서 ?</span>`).join("")}</div>`);
  },
  draw(){
    const g=ctx, cam=Math.round(this.cam);
    skyB(SKY.day);
    // Warm coastal sun + clouds + soaring tiny seagulls
    g.globalAlpha=0.22; circ(g,156-Math.round(cam*0.04),46,20,"#fff7c8"); g.globalAlpha=1;
    cloud(40-cam*.1,96); cloud(150-cam*.1,80); cloud(260-cam*.1,104);
    for(let b=0;b<3;b++){
      const gx=-OX+((b*140+Math.round(t*9)-Math.round(cam*0.12))%(VW+40)), gy=56+(b%2)*14+Math.round(Math.sin(t*4+b)*2);
      const fl=Math.sin(t*7+b)>0?-1:1;
      R(g,gx-2,gy+fl,2,1,"#ffffff"); R(g,gx,gy,1,1,"#d8e8f5"); R(g,gx+1,gy+fl,2,1,"#ffffff");
    }
    // Layered sunlit ocean + distant sailboat + rocky headland anchoring the coastal lighthouse!
    R(g,-OX,128,VW,52,"#2e8ac4"); R(g,-OX,128,VW,22,"#3fa7d6"); R(g,-OX,128,VW,2,"#d8f0fa");
    for(let k=0;k<14;k++){ const x=((k*37-cam*.4)%VW+VW)%VW-OX; if(Math.sin(t*4+k)>.2) R(g,Math.round(x),134+(k*7)%36,5,1,"#d8f4ff"); }
    // Distant drifting sailboat on the bay
    const sx=Math.round(90-cam*.22+Math.sin(t*.3)*6);
    R(g,sx,146,12,3,"#8c5e32"); R(g,sx+5,137,1,9,"#ffffff"); R(g,sx+6,138,5,7,"#fff6e3"); R(g,sx+2,140,3,5,"#ffe2a8");
    // Rocky stone headland & 4-tone coastal lighthouse (anchored on land, not floating!)
    { const lx=Math.round(250-cam*.35);
      ell(g,lx+5,146,22,6,"#6c6f7d"); ell(g,lx+5,144,18,5,"#8c8f9e"); ell(g,lx+3,142,12,3,"#5fa352");
      R(g,lx-2,139,14,5,"#7d7b8a"); R(g,lx,92,10,48,"#f5f2eb"); R(g,lx,92,3,48,"#ffffff"); R(g,lx+8,92,2,48,"#cfc9bf");
      for(let y=98;y<136;y+=12){ R(g,lx,y,10,5,"#e3524f"); R(g,lx,y,3,5,"#f77672"); R(g,lx+8,y,2,5,"#b53634"); }
      R(g,lx-2,89,14,3,"#383140"); R(g,lx-1,87,12,2,"#5c5470");
      R(g,lx,81,10,6,"#383140"); R(g,lx+1,82,8,4,"#fff6a0"); R(g,lx+3,82,4,4,"#ffffff");
      R(g,lx+1,79,8,2,"#bf4d43"); R(g,lx+3,77,4,2,"#e36556"); R(g,lx+4,75,2,2,"#ffd35c"); }
    // Warm beach strip with white sea-foam edge -> coastal stone seawall -> lush village lawn -> treeline & garden fence
    R(g,-OX,170,VW,2,"#e8f8ff"); R(g,-OX,172,VW,11,"#f3dca2"); R(g,-OX,172,VW,2,"#dec07e");
    R(g,-OX,182,VW,5,"#cfc4ae"); R(g,-OX,182,VW,1,"#f0e8d5"); R(g,-OX,186,VW,1,"#8f8470");
    R(g,-OX,187,VW,GY5-187,"#7cc263"); R(g,-OX,198,VW,GY5-198,"#6cb356");
    for(let x=-(cam%28)-28*Math.ceil(OX/28);x<W+OX;x+=28){ R(g,x+6,204,2,2,"#fff3a0"); R(g,x+18,210,2,2,"#ff9fc0"); }
    loop(LY.trees,cam*.5,166);
    // Charming low white wooden garden fence along the village lawn behind the houses
    R(g,-OX,GY5-10,VW,2,"#fff7e6"); R(g,-OX,GY5-5,VW,2,"#e8dec8");
    for(let x=-(cam%10)-10*Math.ceil(OX/10);x<W+OX;x+=10){ R(g,x,GY5-13,3,13,"#d9ceb8"); R(g,x,GY5-13,2,13,"#fff7e6"); }
    // Staggered stone coastal sidewalk & beveled curb + textured asphalt road
    R(g,-OX,GY5,VW,48,"#e3dac7");
    for(let row=0;row<4;row++){
      const sy=GY5+row*12, sh=(row&1)*12;
      R(g,-OX,sy,VW,1,"#c7bca6");
      for(let x=-((cam+sh)%24)-24*Math.ceil(OX/24);x<W+OX;x+=24) R(g,x,sy,1,12,"#c7bca6");
    }
    R(g,-OX,GY5,VW,1,"#b5aa96");
    R(g,-OX,GY5+47,VW,3,"#b5aa96"); R(g,-OX,GY5+49,VW,2,"rgba(24,20,36,0.22)");
    R(g,-OX,GY5+50,VW,H-GY5-50,"#5b5570"); for(let x=-(cam%28)-28*Math.ceil(OX/28);x<W+OX;x+=28) R(g,x,GY5+78,14,2,"#ded8f5");
    HOUSES.forEach((h,i)=>{ const sx=h.x-cam; if(sx<-OX-80||sx>W+OX+10) return; house(g,sx,GY5,h);
      if(this.wrong.has(i)) for(let k=0;k<14;k++){ R(g,sx+28+k,GY5-24+k,2,2,"#e3524f"); R(g,sx+41-k,GY5-24+k,2,2,"#e3524f"); } });
    for(const s of SPOTS){ const sx=s.x-cam; if(sx<-OX-30||sx>W+OX+30) continue; drawSpot(s,sx); if(!this.seen.has(s.k)){ const r=spotRect(s); bubbleAt(Math.round(sx),r[1]-2,"?"); } }
    const c=this.cat; sideSpr(c.x-cam,WALK5,c.dir,c.moving,SPR.catSide,SPR.catSideB);
    if(Math.sin(t*5)>0){ if(cam-OX>2){ R(g,-OX+3,236,2,8,"#ffffff"); R(g,-OX+1,238,2,4,"#ffffff"); } if(cam+W+OX<S5_W-2){ R(g,W+OX-5,236,2,8,"#ffffff"); R(g,W+OX-3,238,2,4,"#ffffff"); } }
    drawParts(cam);
  },
};
const STAGES=[ST1,ST2,ST3,ST4,ST5];
/* ================= NEW (v3): puzzle interlude stages ================= */
// two new characters
SPR.mole = sprite([
  "....oooooooo....",
  "...oyyYLLyyyo...",
  "..oyyyLLgydyyo..",
  ".ooddddddddddoo.",
  "..obllbbbbllbo..",
  ".obBwebbbbewBbo.",
  ".obBeebPPbeebbo.",
  ".obrbbppppbbrbo.",
  "..oBBbbppbbBBo..",
  "..oovvvvvvvvoo..",
  ".ocbvyvvvvvybco.",
  "ocCbvvVVVVvvbCco",
  ".ooBvvvvvvvvBoo.",
  "..ooVVVVVVVVoo..",
  "...oBbo..oBbo...",
  "...oooo..oooo..."
], {o:"#2f2633",y:"#f5c542",Y:"#fff099",d:"#c99224",L:"#fffbe0",g:"#8ce6ff",b:"#7d6860",l:"#9e887e",B:"#594842",w:"#fff8ee",e:"#24192b",p:"#f294a8",P:"#ffc4d2",r:"#e88d9e",v:"#446ca8",V:"#2d4c7d",c:"#f0e2c8",C:"#c4b296"});
SPR.otter = sprite([
  "................",
  "...ooo....ooo...",
  "..obBboooobBbo..",
  "..obllbbbbllbo..",
  ".obbbbbbbbbbbbo.",
  ".obBwebbbbewBbo.",
  ".obBeewwwwEeBbo.",
  ".obpwwwnnwwwpbo.",
  "..oBwwBwwBwwBo..",
  "..oottttttttoo..",
  "..oTTTttttTTTo..",
  ".obBttwwwwttBbo.",
  ".obbbwwwwwwbbbo.",
  "..oBBbwwwwbBBo..",
  "...obbo..obbo...",
  "...oooo..oooo..."
], {o:"#352328",b:"#9c6a3e",l:"#c28c59",B:"#734a28",w:"#fff6e3",e:"#24192b",E:"#24192b",n:"#2d1e24",p:"#f299a8",t:"#38b8ac",T:"#22877e"});
NPCS.mole = {name:"두둑",species:"하수구 두더지",persona:"어두운 터널을 지키는 깐깐하지만 정 많은 터널지기",voice:"'~라구' 를 붙이는 퉁명스러운 반말"};
NPCS.otter = {name:"물결",species:"강가 수달",persona:"늘 졸린 느긋한 뱃사공",voice:"하품 섞인 느긋한 반말"};

/* ---------- STAGE 02: sewer lock (sliding block puzzle) ---------- */
const SL_C=4, SL_R=6, SL_CELL=32, SL_X=26, SL_Y=78;
// piece = [x, y, w, h]; piece 0 is the bottle cap. min = fewest slides (each straight slide of any length = 1), checked with a BFS solver
const SL_LEVELS=[
  {name:"첫 번째 자물쇠", min:9,  ps:[[0,0,1,1],[0,1,2,1],[2,1,1,1],[3,1,1,1],[0,2,1,2],[1,2,2,2],[3,2,1,2],[0,4,1,1],[1,4,2,1],[3,4,1,1]]},
  {name:"두 번째 자물쇠", min:19, ps:[[0,0,1,1],[1,0,2,2],[0,1,1,2],[3,1,1,2],[1,2,1,2],[2,2,1,2],[0,3,1,2],[1,4,1,1],[2,4,1,1],[3,4,1,2],[0,5,1,1],[1,5,2,1]]},
];
function slOcc(ps,skip){ const g=Array.from({length:SL_R},()=>Array(SL_C).fill(-1)); ps.forEach((p,i)=>{ if(i===skip) return; for(let y=0;y<p[3];y++) for(let x=0;x<p[2];x++) g[p[1]+y][p[0]+x]=i; }); return g; }
function slFree(ps,i,dx,dy,g){ g=g||slOcc(ps,i); const p=ps[i]; let n=0;
  for(;;){ const nx=p[0]+dx*(n+1), ny=p[1]+dy*(n+1); if(nx<0||ny<0||nx+p[2]>SL_C||ny+p[3]>SL_R) break;
    let ok=true; for(let y=0;y<p[3]&&ok;y++) for(let x=0;x<p[2];x++) if(g[ny+y][nx+x]!==-1){ ok=false; break; }
    if(!ok) break; n++; }
  return n; }
function slHint(ps){ // BFS from the current board; returns the first slide of a shortest solution as [piece, dx, dy]
  const key=a=>a.map(p=>p[0]*8+p[1]).join(","), start=ps.map(p=>p.slice()), seen=new Map([[key(start),null]]); let q=[start];
  while(q.length){ const nq=[];
    for(const s of q){
      if(s[0][0]===SL_C-1&&s[0][1]===SL_R-1){ let k=key(s), mv=null; while(seen.get(k)){ const m=seen.get(k); mv=m.mv; k=m.prev; } return mv; }
      const sk=key(s);
      for(let i=0;i<s.length;i++){ const g=slOcc(s,i);
        for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){ const n=slFree(s,i,dx,dy,g);
          for(let k=1;k<=n;k++){ const tt=s.map(p=>p.slice()); tt[i][0]+=dx*k; tt[i][1]+=dy*k; const kk=key(tt); if(!seen.has(kk)){ seen.set(kk,{prev:sk,mv:[i,dx*k,dy*k]}); nq.push(tt); } } } } }
    q=nq; }
  return null; }
function slBlock(g,x,y,w,h,k){
  if(k==="b"){
    // 2x1 Horizontal teal-copper sewer pipe with flanged collars & bolts
    R(g,x+1,y+3,w-2,h-6,"#23333d");
    R(g,x+2,y+5,w-4,h-10,"#3b848a");
    R(g,x+2,y+6,w-4,4,"#62b8b8");
    R(g,x+2,y+7,w-4,1,"#9ce6e0");
    R(g,x+2,y+h-9,w-4,4,"#255961");
    // Left & right metal flanges
    R(g,x+2,y+3,6,h-6,"#4f6d7a"); R(g,x+3,y+4,4,h-8,"#7fa2b0"); R(g,x+3,y+4,4,2,"#b0d0db");
    R(g,x+w-8,y+3,6,h-6,"#4f6d7a"); R(g,x+w-7,y+4,4,h-8,"#7fa2b0"); R(g,x+w-7,y+4,4,2,"#b0d0db");
    // Center pipe band & bolts
    R(g,x+Math.floor(w/2)-2,y+4,4,h-8,"#38515e"); R(g,x+Math.floor(w/2)-1,y+5,2,h-10,"#6c8b99");
    [[x+4,y+6],[x+4,y+h-8],[x+w-6,y+6],[x+w-6,y+h-8]].forEach(([bx,by])=>R(g,bx,by,2,2,"#23333d"));
  } else if(k==="g"){
    // 1x2 Vertical mossy green-iron sewer pipe with top/bottom flanges
    R(g,x+3,y+1,w-6,h-2,"#1f3328");
    R(g,x+5,y+2,w-10,h-4,"#3f8254");
    R(g,x+6,y+2,4,h-4,"#65b378");
    R(g,x+7,y+2,1,h-4,"#9be0a8");
    R(g,x+w-9,y+2,4,h-4,"#295939");
    // Top & bottom pipe collars
    R(g,x+3,y+2,w-6,6,"#4d6e58"); R(g,x+4,y+3,w-8,4,"#78a385"); R(g,x+4,y+3,2,4,"#a8d4b5");
    R(g,x+3,y+h-8,w-6,6,"#4d6e58"); R(g,x+4,y+h-7,w-8,4,"#78a385"); R(g,x+4,y+h-7,2,4,"#a8d4b5");
    // Center joint & moss fleck
    R(g,x+4,y+Math.floor(h/2)-2,w-8,4,"#355240"); R(g,x+5,y+Math.floor(h/2)-1,w-10,2,"#628c70");
    R(g,x+11,y+14,3,2,"#86d06f"); R(g,x+13,y+16,2,2,"#64a84d");
  } else if(k==="t"){
    // 2x2 Heavy timber & brass-valve sewer hatch / crate
    R(g,x+1,y+1,w-2,h-2,"#3d2b1d");
    R(g,x+3,y+3,w-6,h-6,"#9e7346");
    R(g,x+3,y+3,w-6,2,"#c99a64"); R(g,x+3,y+h-5,w-6,2,"#6e4c2a");
    for(let py=y+11;py<y+h-6;py+=10){ R(g,x+4,py,w-8,1,"#6e4c2a"); R(g,x+4,py+1,w-8,1,"#b88855"); }
    // Iron corner brackets + center brass sewer valve wheel!
    [[x+3,y+3],[x+w-9,y+3],[x+3,y+h-9],[x+w-9,y+h-9]].forEach(([bx,by])=>{
      R(g,bx,by,6,6,"#4f546b"); R(g,bx+1,by+1,4,4,"#737a96"); R(g,bx+2,by+2,2,2,"#35384a");
    });
    const cx=Math.round(x+w/2), cy=Math.round(y+h/2);
    circ(g,cx,cy,13,"#4a321a"); circ(g,cx,cy,11,"#d49b35"); circ(g,cx,cy,7,"#9e7346");
    R(g,cx-10,cy-1,20,3,"#d49b35"); R(g,cx-1,cy-10,3,20,"#d49b35");
    circ(g,cx,cy,4,"#f5cf6e"); circ(g,cx,cy,2,"#6e4c2a");
  } else {
    // 1x1 Cast-iron bolted sewer plate with brass nut
    R(g,x+1,y+1,w-2,h-2,"#2a273d");
    R(g,x+2,y+2,w-4,h-4,"#5b5678");
    R(g,x+2,y+2,w-4,2,"#847ea6"); R(g,x+2,y+2,2,h-4,"#756f96");
    R(g,x+2,y+h-4,w-4,2,"#3c3854"); R(g,x+w-4,y+2,2,h-4,"#3c3854");
    [[x+5,y+5],[x+w-7,y+5],[x+5,y+h-7],[x+w-7,y+h-7]].forEach(([bx,by])=>R(g,bx,by,2,2,"#35314a"));
    const cx=Math.round(x+w/2), cy=Math.round(y+h/2);
    R(g,cx-4,cy-4,8,8,"#423d5c"); R(g,cx-3,cy-3,6,6,"#c9963a"); R(g,cx-2,cy-2,4,4,"#f2c96b"); R(g,cx-1,cy-1,2,2,"#6e4c20");
  }
}
function slCap(g,cx,cy,r){ cx=Math.round(cx); cy=Math.round(cy); if(r<2) return; circ(g,cx,cy,r+1,"#5e1b20"); circ(g,cx,cy,r,"#e34b4b"); circ(g,cx,cy,Math.round(r*.62),"#ffd35c"); circ(g,cx,cy,Math.round(r*.4),"#e34b4b"); R(g,cx-Math.round(r*.55),cy-Math.round(r*.65),Math.max(2,Math.round(r*.4)),2,"#ffffff"); }
const ST_SLIDE={
  wide:true, title:"STAGE 02 · 하수구 자물쇠 퍼즐!", pad:"puz",
  tutorial:"철문의 병뚜껑 자물쇠를 열자!\n\n빨간 병뚜껑을 오른쪽 아래 하수구 구멍까지 옮기면 성공!\n\n막히면 ‘다시하기’로 처음부터 다시 해볼 수 있어.\n두 번째 자물쇠는 100회 이상 시도하면 ‘넘어가기’ 버튼이 나타나!",
  ctrl:{keys:"마우스로 블록을 끌어서 밀기\nR 다시하기",touch:"손가락으로 블록을 끌어서 밀기\n아래 버튼으로 다시하기"},
  chip:{keys:"블록 끌기 · <kbd>R</kbd> 다시하기",touch:"블록 끌기"},
  start(){
    this.over=false;
    const p=S.slideProg;
    this.lv=(p&&p.lv>0&&p.lv<SL_LEVELS.length)?p.lv:0;
    this.lv2Tries=(p&&this.lv>0)?(p.lv2Tries||0):0;
    this.stars=(p&&this.lv>0&&Array.isArray(p.stars))?p.stars.slice():[];
    this.counts=(p&&this.lv>0&&Array.isArray(p.counts))?p.counts.slice():[];
    this.load();
  },
  load(){
    this.L=SL_LEVELS[this.lv]; this.ps=this.L.ps.map(p=>p.slice()); this.moves=0; this.drag=null; this.hint=null; this.hintT=0; this.win=0; this.banner=1.8;
    $("pzHint").hidden=true;
    $("pzReset").innerHTML="다시하기<kbd>R</kbd>";
    const skipAt=perkTier("curious")===2?35:perkTier("curious")===1?60:100;
    const canSkip=this.lv>=1 && this.lv2Tries>=skipAt;
    $("pzGo").hidden=!canSkip;
    if(canSkip) $("pzGo").innerHTML="넘어가기";
  },
  update(dt){
    this.hintT=Math.max(0,this.hintT-dt); this.banner=Math.max(0,this.banner-dt);
    if(this.win>0){ this.win-=dt; if(this.win<=0) this.next(); }
  },
  pieceAt(p){ const cx=Math.floor((p.x-SL_X)/SL_CELL), cy=Math.floor((p.y-SL_Y)/SL_CELL); if(cx<0||cy<0||cx>=SL_C||cy>=SL_R) return -1;
    return this.ps.findIndex(q=>cx>=q[0]&&cx<q[0]+q[2]&&cy>=q[1]&&cy<q[1]+q[3]); },
  onDown(p){ if(this.over||this.win>0) return; const i=this.pieceAt(p); this.drag=i<0?null:{i,sx:p.x,sy:p.y,axis:null,off:0,neg:0,pos:0}; },
  onDrag(p){
    const d=this.drag; if(!d) return; const dx=p.x-d.sx, dy=p.y-d.sy;
    if(!d.axis){ if(Math.hypot(dx,dy)<4) return; d.axis=Math.abs(dx)>Math.abs(dy)?"x":"y"; const ax=d.axis==="x"?1:0, ay=1-ax; const g=slOcc(this.ps,d.i); d.neg=slFree(this.ps,d.i,-ax,-ay,g); d.pos=slFree(this.ps,d.i,ax,ay,g); }
    d.off=clamp(d.axis==="x"?dx:dy,-d.neg*SL_CELL,d.pos*SL_CELL);
  },
  onUp(){
    const d=this.drag; this.drag=null; if(!d||!d.axis) return;
    const n=Math.round(d.off/SL_CELL); if(!n) return;
    const p=this.ps[d.i]; if(d.axis==="x") p[0]+=n; else p[1]+=n;
    this.moves++; this.hint=null; this.hintT=0;
    if(this.lv>=1){
      this.lv2Tries++;
      const skipAt=perkTier("curious")===2?35:perkTier("curious")===1?60:100;
      if(this.lv2Tries%5===0 || this.lv2Tries===skipAt){
        S.slideProg={lv:this.lv,stars:this.stars.slice(),counts:this.counts.slice(),lv2Tries:this.lv2Tries};
        save();
      }
      if(this.lv2Tries===skipAt){
        $("pzGo").hidden=false;
        $("pzGo").innerHTML="넘어가기";
        toast(`${skipAt}회 이상 시도했어요! ‘넘어가기’ 버튼이 열렸어요`);
      }
    }
    AudioEngine.sfx.land(); Juice.shake(0.15);
    Juice.spawnDust(SL_X+(p[0]+p[2]/2)*SL_CELL, SL_Y+(p[1]+p[3]/2)*SL_CELL, 4);
    if(this.ps[0][0]===SL_C-1&&this.ps[0][1]===SL_R-1){
      AudioEngine.sfx.fanfare(); Juice.shake(0.4); Juice.spawnFloat(90,140,"자물쇠 해제! ★","#ffcf3d",1.25);
      this.win=1.2; const L=this.L, s=this.moves<=L.min?3:this.moves<=Math.ceil(L.min*1.4)?2:1;
      this.stars.push(s); this.counts.push(this.moves); S.slide[this.lv]=this.moves;
      burst(SL_X+(SL_C-.5)*SL_CELL,SL_Y+(SL_R-.5)*SL_CELL,"#ffd35c",18);
      toast(`${"★".repeat(s)}${"☆".repeat(3-s)}  ${this.moves}번 만에! (최소 ${L.min}번)`);
    }
  },
  next(){
    this.lv++;
    if(this.lv>=SL_LEVELS.length){ const st=this.stars.reduce((a,b)=>a+b,0); S.stars+=st; S.slideProg=null; save(); finish(true,`철컹! 철문이 열렸다!\n자물쇠 ${this.counts.join("번 · ")}번 · 별 ${st}/6개`); return; }
    S.slideProg={lv:this.lv,stars:this.stars.slice(),counts:this.counts.slice(),lv2Tries:0}; save();
    this.load(); toast("두 번째 자물쇠! 이번엔 조금 더 어려워");
  },
  onReset(){ if(this.over||this.win>0) return; const lv=this.lv; this.load(); this.banner=0; toast("처음 배치로 되돌렸어요"); },
  onGo(){
    const skipAt=perkTier("curious")===2?35:perkTier("curious")===1?60:100;
    if(this.over||this.win>0||this.lv<1||this.lv2Tries<skipAt) return;
    AudioEngine.sfx.chime();
    const st=this.stars.reduce((a,b)=>a+b,0); S.stars+=st; S.slideProg=null; save();
    finish(true,`두 번째 자물쇠를 넘어가고 철문을 열었다!\n별 ${st}/6개`);
  },
  hud(){
    const L=this.L;
    setHTML("chapter","<b>STAGE 02</b> · 하수구 자물쇠");
    setHTML("stat",`이동 <b>${this.moves}</b> · 최소 <b>${L.min}</b>`);
    setHTML("quest","병뚜껑을 하수구 구멍으로!");
    setHTML("meters",`<div class="clues"><span class="clue on" style="--c:#e04848">자물쇠 ${this.lv+1}/${SL_LEVELS.length}</span></div>`);
  },
  draw(){
    const g=ctx;
    // Atmospheric underground sewer vault brick wall with varied aged masonry tones
    R(g,-OX,0,VW,H,"#171429");
    for(let row=0;row*10<H;row++){
      const y=row*10;
      R(g,-OX,y,VW,1,"#252140");
      const sh=(row&1)*10;
      for(let x=sh-20*Math.ceil(OX/20);x<W+OX;x+=20){
        const bh=((x*13+row*37)^row)&15;
        if(bh<3) R(g,x+1,y+1,18,8,"#1e1a36");
        else if(bh===4) R(g,x+1,y+1,18,8,"#131024");
        R(g,x,y,1,10,"#252140");
      }
    }
    // Vaulted stone pilasters & arched sewer drain alcoves on left & right (wide view)
    if(OX>24){
      [-118, 258].forEach(ax=>{
        // Stone archway frame
        R(g,ax-4,158,48,126,"#2a2642"); R(g,ax-4,158,48,3,"#47426b");
        R(g,ax-2,162,44,122,"#1e1b33");
        // Arched dark drain opening with iron bars
        R(g,ax+4,174,32,68,"#0c0f1a");
        ell(g,ax+20,176,16,12,"#0c0f1a");
        for(let bx=ax+8;bx<=ax+32;bx+=6) R(g,bx,168,2,74,"#3c435c");
        R(g,ax+4,198,32,2,"#3c435c"); R(g,ax+4,222,32,2,"#3c435c");
        // Flowing emerald waterfall pouring out of grate into canal
        R(g,ax+10,236,20,48,"#276163"); R(g,ax+13,236,14,48,"#3a8a85");
        for(let s=0;s<4;s++){
          const sy=238+((Math.round(t*28)+s*12)%46);
          R(g,ax+14+(s%3)*4,sy,2,6,"#8fe6d8");
        }
        // Foam splash at canal entry
        ell(g,ax+20,287,15,4,"#69c4ba"); ell(g,ax+20,287,10,2,"#aef5e8");
      });
      // Vertical copper & iron wall pipes with brass valve wheels & pressure gauges
      [[-46,1],[214,-1]].forEach(([px,dir])=>{
        R(g,px,44,10,240,"#2d364a"); R(g,px+1,44,8,240,"#44536e"); R(g,px+2,44,2,240,"#6c80a3");
        for(let py=76;py<260;py+=54){ R(g,px-2,py,14,5,"#526280"); R(g,px-1,py+1,12,2,"#7f94ba"); }
        // Brass shutoff valve wheel + pressure gauge
        const vy=146;
        R(g,px+dir*9,vy-3,7,6,"#875534"); R(g,px+dir*9,vy-2,7,2,"#c98554");
        circ(g,px+dir*14,vy,8,"#6e431a"); circ(g,px+dir*14,vy,6,"#d99b38"); circ(g,px+dir*14,vy,3,"#1b172e");
        R(g,px+dir*14-5,vy,11,1,"#ffe07d"); R(g,px+dir*14,vy-5,1,11,"#ffe07d");
        // Round analog pressure gauge
        circ(g,px+5,104,6,"#4f5770"); circ(g,px+5,104,4,"#f5eedc"); R(g,px+5,104,3,1,"#e04848");
      });
      // Lush damp moss clusters & hanging sewer vines
      [[-58,110],[-134,154],[-28,236],[226,122],[302,162],[204,242]].forEach(([mx,my])=>{
        ell(g,mx,my,11,5,"rgba(44,105,62,0.42)"); ell(g,mx+3,my-1,7,3,"rgba(76,153,88,0.40)");
        R(g,mx-2,my-2,3,1,"#84cf86"); R(g,mx+5,my+2,2,4,"#3b804e");
      });
      // Ornate hanging Victorian brass tunnel lanterns on chains from ceiling pipe
      [[-24,96],[204,96]].forEach(([lx,ly])=>{
        const glow=.14+.04*Math.sin(t*3+lx);
        g.globalAlpha=glow; circ(g,lx,ly+6,28,"#ffe49e");
        g.globalAlpha=glow+.08; circ(g,lx,ly+6,14,"#fff4c2"); g.globalAlpha=1;
        for(let cy=46;cy<ly-6;cy+=4) R(g,lx-1,cy,2,2,"#6a728c"); // hanging chain
        R(g,lx-6,ly-6,12,2,"#4e546e"); R(g,lx-4,ly-8,8,2,"#7880a3"); // cap
        R(g,lx-5,ly-4,10,12,"#32364a"); // iron cage
        R(g,lx-4,ly-3,8,10,"#ffcf66"); R(g,lx-2,ly-2,4,8,"#fff7cc");
        R(g,lx-1,ly-3,1,10,"rgba(45,40,65,0.45)"); R(g,lx+2,ly-3,1,10,"rgba(45,40,65,0.45)");
        R(g,lx-4,ly+8,8,2,"#4e546e");
      });
      // Iron maintenance ladder rungs on right walkway
      for(let ly=188;ly<282;ly+=10){
        R(g,242,ly,12,2,"#59617a"); R(g,242,ly,12,1,"#838ca8");
      }
      R(g,241,184,2,100,"#444b61"); R(g,253,184,2,100,"#444b61");
    }
    // Overhead double sewer pipes (heavy iron main + slim copper line) with animated water drips
    R(g,-OX,32,VW,10,"#364054"); R(g,-OX,33,VW,2,"#687999"); R(g,-OX,39,VW,3,"#212736");
    R(g,-OX,45,VW,4,"#875534"); R(g,-OX,45,VW,1,"#cc8a5c"); R(g,-OX,48,VW,1,"#57341e");
    for(let x=12-48*Math.ceil(OX/48);x<W+OX;x+=48){
      R(g,x,30,6,14,"#4d5b75"); R(g,x+1,31,2,12,"#8294b5"); R(g,x+2,33,1,2,"#252b3b"); R(g,x+2,39,1,2,"#252b3b");
    }
    // Animated dripping water droplets from ceiling pipe into canal
    [-72, 12, 168, 240].forEach((dx,i)=>{
      const ph=((t*0.55+i*0.27)%1);
      const dy=Math.round(50+ph*236);
      R(g,dx,dy,2,3,"#7fe3d6"); R(g,dx,dy,1,1,"#e0fff9");
    });
    // Stone maintenance walkway ledge + flowing emerald sewer canal with layered ripples
    R(g,-OX,280,VW,8,"#3c4259"); R(g,-OX,280,VW,2,"#646c8c"); R(g,-OX,286,VW,2,"#232738");
    R(g,-OX,288,VW,32,"#193b40"); R(g,-OX,290,VW,28,"#23595e"); R(g,-OX,290,VW,2,"#4ca19a");
    for(let k=0;k<14;k++){
      const wx = ((k*41 + Math.round(t*(12+(k%3)*4))) % VW) - OX;
      R(g, wx, 294 + (k%4)*6, 8+(k%6), 1, (k&1)?"#7fd6c8":"#aef5e8");
    }
    // Heavy riveted cast-iron lock frame around the 4x6 grid
    const bw=SL_C*SL_CELL, bh=SL_R*SL_CELL;
    R(g,SL_X-9,SL_Y-9,bw+18,bh+18,"#2b2f42");
    R(g,SL_X-7,SL_Y-7,bw+14,bh+14,"#4f556e");
    R(g,SL_X-7,SL_Y-7,bw+14,2,"#7f87a8"); R(g,SL_X-7,SL_Y+bh+5,bw+14,2,"#34384d");
    // Corner iron rivets on lock box
    [[SL_X-5,SL_Y-5],[SL_X+bw+3,SL_Y-5],[SL_X-5,SL_Y+bh+3],[SL_X+bw+3,SL_Y+bh+3]].forEach(([rx,ry])=>R(g,rx,ry,2,2,"#222536"));
    R(g,SL_X-4,SL_Y-4,bw+8,bh+8,"#1a172b");
    for(let cy=0;cy<SL_R;cy++) for(let cx=0;cx<SL_C;cx++) R(g,SL_X+cx*SL_CELL,SL_Y+cy*SL_CELL,SL_CELL,SL_CELL,(cx+cy)&1?"#2a2740":"#242138");
    // Drain hole (goal) with glowing grate
    const hx=Math.round(SL_X+(SL_C-.5)*SL_CELL), hy=Math.round(SL_Y+(SL_R-.5)*SL_CELL);
    circ(g,hx,hy,14,"#5f6685"); circ(g,hx,hy,12,"#080c12");
    for(let k=-8;k<=8;k+=4) R(g,hx+k,hy-10,1,20,"#2d4a4f");
    if(Math.sin(t*5)>0&&this.win<=0){ g.globalAlpha=.55; R(g,hx-14,hy-15,28,1,"#ffcf3d"); R(g,hx-14,hy+14,28,1,"#ffcf3d"); R(g,hx-14,hy-15,1,30,"#ffcf3d"); R(g,hx+13,hy-15,1,30,"#ffcf3d"); g.globalAlpha=1; }
    // pieces
    const d=this.drag;
    this.ps.forEach((p,i)=>{
      let x=SL_X+p[0]*SL_CELL, y=SL_Y+p[1]*SL_CELL; const w=p[2]*SL_CELL, h=p[3]*SL_CELL;
      if(d&&d.i===i&&d.axis){ if(d.axis==="x") x+=d.off; else y+=d.off; }
      x=Math.round(x); y=Math.round(y);
      if(i===0){ const r=this.win>0?Math.round(12*Math.max(0,this.win/1.2)):12; slCap(g,x+SL_CELL/2,y+SL_CELL/2+(this.win>0?(1-this.win/1.2)*2:0),r); return; }
      const k=w>SL_CELL&&h>SL_CELL?"t":w>SL_CELL?"b":h>SL_CELL?"g":"p";
      slBlock(g,x,y,w,h,k);
      if(this.hint&&this.hint[0]===i&&this.hintT>0){ hl(x,y,w,h); const sx=Math.sign(this.hint[1]), sy=Math.sign(this.hint[2]), o=Math.round(Math.sin(t*10)*2), ax=Math.round(x+w/2+sx*(w/2+6+o)), ay=Math.round(y+h/2+sy*(h/2+6+o));
        for(let q=0;q<4;q++){ if(sx) R(g,ax+sx*q,ay-3+q,1,7-q*2,"#ffcf3d"); else R(g,ax-3+q,ay+sy*q,7-q*2,1,"#ffcf3d"); } }
    });
    if(this.hint&&this.hintT>0){ const p=this.ps[this.hint[0]]; if(this.hint[0]===0){ hl(SL_X+p[0]*SL_CELL,SL_Y+p[1]*SL_CELL,SL_CELL,SL_CELL); } }
    drawParts();
    if(this.banner>0) sfx(this.L.name,"small","40%");
  },
};

/* ---------- STAGE 06: river ferry (wolf-sheep-cabbage style) ---------- */
const RV_INFO={D:"바둑이",K:"아기 오리",S:"씨앗 자루",C:"생선 바구니"};
const RV_ICO={
  D:`<svg class="rv-ico" viewBox="0 0 10 10" shape-rendering="crispEdges" aria-hidden="true"><path fill="#352328" d="M1 2h2v3H1zM7 2h2v3H7zM2 1h6v7H2z"/><path fill="#fff8ee" d="M3 2h4v5H3z"/><path fill="#8a5a3a" d="M1 2h2v2H1zM7 2h2v2H7z"/><path fill="#24192b" d="M3 4h1v1H3zM6 4h1v1H6zM4 5h2v1H4z"/><path fill="#3d7fd6" d="M3 7h4v1H3z"/></svg>`,
  K:`<svg class="rv-ico" viewBox="0 0 10 10" shape-rendering="crispEdges" aria-hidden="true"><path fill="#7a5a1a" d="M2 1h4v3H2zM1 4h7v4H1zM6 2h3v2H6z"/><path fill="#ffe066" d="M3 2h3v2H3zM2 4h5v3H2z"/><path fill="#f5a623" d="M6 3h2v1H6z"/><path fill="#2a1f2f" d="M4 2h1v1H4z"/></svg>`,
  S:`<svg class="rv-ico" viewBox="0 0 10 10" shape-rendering="crispEdges" aria-hidden="true"><path fill="#4a3018" d="M3 1h4v2H3zM2 3h6v6H2z"/><path fill="#d4a66a" d="M3 4h4v4H3z"/><path fill="#e0524a" d="M3 3h4v1H3z"/><path fill="#5fa84a" d="M4 5h2v2H4z"/></svg>`,
  C:`<svg class="rv-ico" viewBox="0 0 10 10" shape-rendering="crispEdges" aria-hidden="true"><path fill="#241e30" d="M1 4h8v5H1zM2 2h6v2H2z"/><path fill="#cca06a" d="M2 5h6v3H2z"/><path fill="#3f7cc4" d="M2 3h5v2H2z"/><path fill="#d8eef8" d="M3 3h3v1H3z"/></svg>`
};
const RV_ROUNDS=[
  {name:"첫 번째 뱃길", items:["D","K","S"],     bad:[["D","K","바둑이가 아기 오리를 쫓아가 버렸다!"],["K","S","아기 오리가 씨앗을 먹어 버렸다!"]], min:7},
  {name:"짐이 늘었다!", items:["D","K","S","C"], bad:[["D","K","바둑이가 아기 오리를 쫓아가 버렸다!"],["D","C","바둑이가 생선을 먹어 버렸다!"]], min:9},
];
const RV_LX=64, RV_RX=116, RV_RY=178;
function drawRiverLandscape(g){
  skyB(SKY.day);
  // Soft warm morning sun glow + drifting clouds across wide sky
  g.globalAlpha=0.22; circ(g,148,42,26,"#fff7c8"); g.globalAlpha=0.45; circ(g,148,42,12,"#fffbe0"); g.globalAlpha=1;
  cloud(36-Math.round((t*2)%220),44); cloud(146-Math.round((t*1.5)%240),64);
  if(OX){ cloud(-110,56); cloud(260,48); }
  // Layered mountains + rolling green hills + distant treeline along horizon
  loop(LY.far,0,76);
  loop(LY.hills,18,86);
  // Distant riverside bushes/treeline along the horizon (y=118..128)
  for(let x=-OX-12;x<W+OX+12;x+=18){
    if(x>30 && x<150) continue;
    const h = 7 + ((Math.abs(x)*7)%5);
    circ(g,x,126-Math.floor(h/2),h,"#4b9448");
    circ(g,x-2,124-Math.floor(h/2),Math.max(3,h-3),"#62ad55");
  }
  // Lush riverside meadows on left & right banks
  R(g,-OX,128,VW,H-128,"#7fc45a");
  // Subtle sunlit grass bands & riverside turf shading
  g.globalAlpha=0.12;
  for(let sy=142;sy<H;sy+=44) R(g,-OX,sy,VW,16,"#dfff9e");
  g.globalAlpha=1;
  R(g,-OX,128,VW,3,"#5ea343");
  // Curving organic sandy/pebbled riverbanks + layered turquoise-to-deep river
  for(let y=128;y<H;y+=2){
    const wL = 40 + Math.round(Math.sin(y*0.035)*3);
    const wR = 140 + Math.round(Math.sin(y*0.035+1.8)*3);
    // Grass overhang + sandy bank + shallow water + deep river center
    R(g,wL-5,y,6,2,"#68ad49");
    R(g,wL-3,y,4,2,"#d6b37c");
    R(g,wR-1,y,4,2,"#d6b37c");
    R(g,wR+2,y,5,2,"#68ad49");
    R(g,wL,y,wR-wL,2,"#3fa7d6");
    R(g,wL+10,y,(wR-wL)-20,2,"#2e8ac4");
    R(g,wL+24,y,(wR-wL)-48,2,"#2678b0");
    // Soft bank shadow on shallow water edge
    R(g,wL,y,3,2,"rgba(18,52,82,0.22)");
    R(g,wR-3,y,3,2,"rgba(18,52,82,0.22)");
  }
  // Horizon water reflection sheen
  g.globalAlpha=0.25; R(g,40,128,100,12,"#d8f4ff"); g.globalAlpha=1;
  R(g,40,128,100,2,"#e8f8ff");
  // Gentle flowing ripples & sparkles downstream
  for(let k=0;k<14;k++){
    const ry = 136 + ((k*21 + Math.round(t*12)) % (H-144));
    const rx = 48 + ((k*37) % 78);
    g.globalAlpha = 0.55 + 0.25*Math.sin(t*3+k);
    R(g,rx,ry,6+(k%4),1,"#d8f4ff");
  }
  g.globalAlpha=1;
  // Wooden ferry piers / docks on left & right banks (at RV_RY = 178)
  const drawPier = (px, py, pw) => {
    R(g,px,py+18,pw,4,"rgba(16,44,70,0.28)");
    R(g,px,py,pw,18,"#9c6b3b");
    for(let x=px+2;x<px+pw-2;x+=4){ R(g,x,py+1,3,16,"#ba8650"); R(g,x,py+1,3,1,"#d9aa73"); }
    R(g,px,py,pw,2,"#6e4824"); R(g,px,py+16,pw,2,"#6e4824");
    // Mooring posts
    [[px+2,py-2],[px+pw-5,py-2],[px+2,py+15],[px+pw-5,py+15]].forEach(([mx,my])=>{
      R(g,mx,my,3,5,"#59381a"); R(g,mx,my,3,1,"#8f6036");
    });
  };
  drawPier(28, 174, 17);
  drawPier(135, 174, 17);
  // Reeds & cattails along both riverbanks
  [[35,148],[33,222],[36,268],[144,154],[146,232],[143,280]].forEach(([rx,ry],i)=>{
    R(g,rx,ry-8,1,9,"#3f7d36"); R(g,rx+2,ry-6,1,7,"#4f9442"); R(g,rx-2,ry-5,1,6,"#4f9442");
    if(i%2===0) R(g,rx,ry-10,2,3,"#784828");
  });
  // Subtle grass tufts & wildflowers on both banks (avoiding item columns x=14..26 & 154..166)
  const fr = rng(606);
  for(let i=0;i<Math.round(VW*0.35);i++){
    const fx = -OX + Math.floor(fr()*VW), fy = 134 + Math.floor(fr()*(H-140));
    if(fx > 30 && fx < 150) continue;
    if((fx > 10 && fx < 30) || (fx > 150 && fx < 170)) continue;
    if(fr() < 0.65) R(g,fx,fy,2,1,"#64a846");
    else R(g,fx,fy,2,2,fr()<.5?"#fff3a0":fr()<.8?"#ff9fc0":"#ffffff");
  }
  // Lush riverside trees, benches & cozy props on the outer wide banks (never blocking puzzle items!)
  if(OX > 24){
    const tr = rng(616);
    for(const side of [-1,1]){
      outward(side,(x,s,i)=>{
        const tx = Math.round(x + s*(24 + tr()*14));
        if(Math.abs(tx - 90) > 105){
          tree(g, tx, 152 + (i%2)*20, i);
          if(i%2===0) tree(g, tx + s*16, 248 + (i%3)*12, i+2);
          else bench(g, tx - 12, 232, 24);
        }
        return 46 + Math.floor(tr()*16);
      });
    }
  }
}
const ST_RIVER={
  wide:true, title:"STAGE 06 · 강 건너기 대작전!", pad:"puz",
  tutorial:"뱃사공 수달 대신 노를 저어 친구들을 모두 건너편으로 옮기자!\n\n뗏목에는 나 말고 한 가지만 실을 수 있어.\n내가 없는 쪽에 남겨 둔 친구들끼리 문제가 생기면 안 돼!",
  ctrl:{keys:"짐을 클릭하면 싣고, 뗏목 위의 짐을 클릭하면 내려\nSpace 또는 Enter · 건너기 · R 다시하기",touch:"짐을 탭하면 싣고, 뗏목 위의 짐을 탭하면 내려\n‘건너기’ 버튼 · 출발"},
  chip:{keys:"짐 클릭 · <kbd>Space</kbd> 건너기 · <kbd>R</kbd> 다시",touch:"짐 탭 · 건너기 버튼"},
  start(){
    this.over=false;
    const p=S.riverProg;
    this.rd=(p&&p.rd>0&&p.rd<RV_ROUNDS.length)?p.rd:0;
    this.slips=(p&&this.rd>0)?(p.slips||0):0;
    this.counts=(p&&this.rd>0&&Array.isArray(p.counts))?p.counts.slice():[];
    this.setup(); $("pzHint").hidden=true; $("pzGo").hidden=false; $("pzReset").innerHTML="다시하기<kbd>R</kbd>"; $("pzGo").innerHTML="건너기<kbd>Space</kbd>";
  },
  setup(){ this.R=RV_ROUNDS[this.rd]; this.pos={}; this.R.items.forEach(k=>this.pos[k]=0); this.load=null; this.side=0; this.sail=0; this.from=0; this.moves=0; this.doneT=0; this.banner=1.8; this.snap=null; this.shake=0; },
  itemXY(k,bank){ const i=this.R.items.indexOf(k); return [bank?160:20, 148+i*36]; },
  update(dt){
    this.banner=Math.max(0,this.banner-dt); this.shake=Math.max(0,this.shake-dt);
    if(this.doneT>0){ this.doneT-=dt; if(this.doneT<=0) this.nextRound(); return; }
    if(this.sail>0){ this.sail-=dt; if(this.sail<=0){ this.sail=0; this.arrive(); } }
  },
  raftX(){ if(this.sail>0){ const k=1-this.sail/1.1, e=k*k*(3-2*k), a=this.from?RV_RX:RV_LX, b=this.from?RV_LX:RV_RX; return a+(b-a)*e; } return this.side?RV_RX:RV_LX; },
  hitItem(p){ for(const k of this.R.items){ if(this.load===k) continue; const [x,y]=this.itemXY(k,this.pos[k]); if(Math.abs(p.x-x)<17&&Math.abs(p.y-y)<19) return k; } return null; },
  onTap(p){
    if(this.over||this.sail>0||this.doneT>0) return;
    const rx=this.raftX();
    if(this.load&&Math.abs(p.x-rx)<22&&Math.abs(p.y-(RV_RY-10))<22){ this.pos[this.load]=this.side; this.load=null; AudioEngine.sfx.jump(); Juice.spawnDust(rx,RV_RY-10,3); return; }
    const k=this.hitItem(p); if(!k) return;
    if(this.pos[k]!==this.side){ AudioEngine.sfx.hit(); toast("뗏목이 반대편에 있어요"); return; }
    if(this.load){ AudioEngine.sfx.hit(); toast("뗏목에는 한 가지만 실을 수 있어요"); return; }
    this.load=k; AudioEngine.sfx.jump(); Juice.triggerSquash(0.85,1.2); Juice.spawnDust(rx,RV_RY-10,4);
  },
  onGo(){ if(this.over||this.sail>0||this.doneT>0) return; AudioEngine.sfx.splash(); Juice.spawnSparkles(this.raftX(),RV_RY,"#8fd3ff",10); this.snap={pos:{...this.pos},load:this.load,side:this.side}; this.from=this.side; this.sail=1.1; },
  onReset(){ if(this.over||this.sail>0||this.doneT>0) return; this.setup(); this.banner=0; toast("처음 배치로 되돌렸어요"); },
  arrive(){
    this.moves++; const old=this.side; this.side=1-old;
    if(this.load){ this.pos[this.load]=this.side; }
    const left=this.R.items.filter(k=>this.pos[k]===old&&this.load!==k);
    for(const [a,b,msg] of this.R.bad) if(left.includes(a)&&left.includes(b)){
      this.slips++; S.river[1]=this.slips; this.shake=.5; toast("앗! "+msg+" 다시 시도!");
      this.pos=this.snap.pos; this.load=this.snap.load; this.side=this.snap.side; this.snap=null; return; }
    this.load=null;
    if(this.R.items.every(k=>this.pos[k]===1)){ this.doneT=1.3; this.counts.push(this.moves); S.river[0]+=this.moves; burst(150,150,"#fff6a0",16); toast(`모두 건넜다! ${this.moves}번 (최소 ${this.R.min}번)`); }
  },
  nextRound(){
    this.rd++;
    if(this.rd>=RV_ROUNDS.length){ S.riverProg=null; save(); finish(true,`친구들을 모두 무사히 건넸다!\n건넌 횟수 ${this.counts.join("번 · ")}번 · 실수 ${this.slips}번`); return; }
    S.riverProg={rd:this.rd,counts:this.counts.slice(),slips:this.slips}; save();
    this.setup(); toast("짐이 하나 더 늘었어! 규칙을 잘 봐");
  },
  dangerPairs(){
    if(this.sail>0) return [];
    return this.R.bad.filter(([a,b])=>this.pos[a]===this.side && this.pos[b]===this.side && this.load!==a && this.load!==b);
  },
  hud(){
    const R2=this.R, dp=this.dangerPairs();
    setHTML("chapter","<b>STAGE 06</b> · 강 건너기");
    setHTML("stat",`건넌 횟수 <b>${this.moves}</b> · 최소 <b>${R2.min}</b>`);
    setHTML("quest", dp.length ? "⚠ 지금 출발하면 위험해!" : "좋아! 안전하게 건널 수 있어");
    // Build a sleek connected chain: find shared hub item (e.g. D-K-S -> [D,K,S], D-K & D-C -> [K,D,C])
    const [p1, p2] = R2.bad;
    let chain = [p1[0], p1[1], p2[1]];
    if(p2[0]===p1[0]) chain = [p1[1], p1[0], p2[1]];
    else if(p2[1]===p1[0]) chain = [p1[1], p1[0], p2[0]];
    else if(p2[1]===p1[1]) chain = [p1[0], p1[1], p2[0]];
    const isPairWarn = (u,v) => dp.some(([a,b])=>(a===u&&b===v)||(a===v&&b===u));
    const w0 = isPairWarn(chain[0], chain[1]), w1 = isPairWarn(chain[1], chain[2]);
    const shortName = {D:"바둑이", K:"오리", S:"씨앗", C:"생선"};
    const node = (k, hub, warn) => `<span class="rv-node${hub?" hub":""}${warn?" warn":""}">${RV_ICO[k]}${shortName[k]}</span>`;
    const link = (warn) => `<span class="rv-link${warn?" warn":""}"><i></i><span class="rv-x">✕</span><i></i></span>`;
    setHTML("meters",`<div class="rv-chain" title="둘만 강둑에 남겨두면 안 되는 조합">${node(chain[0],false,w0)}${link(w0)}${node(chain[1],true,w0||w1)}${link(w1)}${node(chain[2],false,w1)}</div>`);
  },
  drawItem(k,x,y,sc){
    const g=ctx; x=Math.round(x); y=Math.round(y);
    const by=y+8;
    if(k==="D") drawDogActor(ctx,x+(sc||0),by,{dir:this.side?-1:1,moving:false});
    else if(k==="K"){
      shadow(x,by,5);
      g.save();
      g.translate(x,by);
      if(this.side) g.scale(-1,1);
      g.drawImage(SPR.duckSide,-6,-12);
      g.restore();
    }
    else if(k==="S"){
      shadow(x,by,6);
      g.drawImage(SPR.sack,x-6,by-12);
    }
    else if(k==="C"){
      shadow(x,by,7);
      g.drawImage(SPR.basket,x-7,by-10);
    }
  },
  draw(){
    const g=ctx, ox=this.shake>0?Math.round(Math.sin(t*60)*2):0;
    drawRiverLandscape(g);
    const dp = this.dangerPairs();
    const victims = new Set(dp.map(([,b])=>b));
    // items on banks: show danger reaction ONLY on the threatened target (victim)
    for(const k of this.R.items){
      if(this.load===k) continue;
      const [x,y]=this.itemXY(k,this.pos[k]);
      const can=this.pos[k]===this.side&&this.sail<=0&&!this.load;
      const isVic = victims.has(k);
      const shiver = (isVic && k==="K") ? Math.round(Math.sin(t*42)) : 0;
      const bob = (can && !isVic && Math.sin(t*5+x)>.6) ? -1 : 0;
      this.drawItem(k, x + shiver, y + bob);
      if(isVic && k==="K"){
        // Nervous blue sweat drop (💧) right beside the baby duck's temple
        const sx = Math.round(x - 6 + shiver), sy = Math.round(y - 4 + ((t*7)%3));
        R(g, sx, sy-1, 1, 1, "#2b2140"); R(g, sx-1, sy, 3, 3, "#2b2140");
        R(g, sx, sy, 1, 2, "#8fd8ff");
      } else if(isVic){
        // Red X warning badge above threatened item (seeds / fish) + subtle danger ring
        g.globalAlpha = 0.25 + 0.15*Math.sin(t*8);
        ell(g, x, y+8, 9, 3, "#ff4d4d");
        g.globalAlpha = 1;
        const ex = Math.round(x - 2), ey = Math.round(y - 12 + Math.sin(t*8));
        R(g, ex-1, ey-1, 7, 7, "#2b2140"); R(g, ex, ey, 5, 5, "#ffe8e6");
        R(g, ex+1, ey+1, 1, 1, "#e03c3c"); R(g, ex+3, ey+1, 1, 1, "#e03c3c");
        R(g, ex+2, ey+2, 1, 1, "#e03c3c");
        R(g, ex+1, ey+3, 1, 1, "#e03c3c"); R(g, ex+3, ey+3, 1, 1, "#e03c3c");
      }
    }
    // raft + cat
    const rx=Math.round(this.raftX())+ox, ry=RV_RY;
    ell(g,rx,ry+13,22,3,"rgba(18,52,82,0.34)"); R(g,rx-19,ry+4,38,9,"#a8743f"); R(g,rx-19,ry+4,38,2,"#d4a068"); for(let x=rx-14;x<rx+18;x+=8) R(g,x,ry+6,1,7,"#7a4f26"); R(g,rx-19,ry+12,38,1,"#5c3a1a");
    if(this.load) this.drawItem(this.load,rx-8,ry-4);
    const face=this.sail>0?(this.from?-1:1):(this.side?-1:1);
    sideSpr(rx+11,ry+5-(Math.sin(t*3)>.5?1:0),face,false,SPR.catSide,SPR.catSideB);
    if(this.sail>0){ for(let k=0;k<3;k++) R(g,rx-22+k*3,ry+14+(k&1),2,1,"#d8f0fa"); }
    drawParts();
    if(this.banner>0) sfx(this.R.name,"small","40%");
  },
};

/* ---------- interlude scenes: new stages between chapters ---------- */
function drawSewerBg(){
  const g=ctx;
  // Varied aged brick sewer vault wall
  R(g,-OX,0,VW,H,"#171429");
  for(let row=0;row*10<H;row++){
    const y=row*10; R(g,-OX,y,VW,1,"#252140");
    const sh=(row&1)*10;
    for(let x=sh-20*Math.ceil(OX/20);x<W+OX;x+=20){
      const bh=((x*13+row*37)^row)&15;
      if(bh<3) R(g,x+1,y+1,18,8,"#1e1a36");
      R(g,x,y,1,10,"#252140");
    }
  }
  // Overhead double iron + copper sewer pipes
  R(g,-OX,34,VW,10,"#364054"); R(g,-OX,35,VW,2,"#687999"); R(g,-OX,41,VW,3,"#212736");
  R(g,-OX,47,VW,4,"#875534"); R(g,-OX,47,VW,1,"#cc8a5c");
  for(let x=14-46*Math.ceil(OX/46);x<W+OX;x+=46){ R(g,x,32,5,14,"#4d5b75"); R(g,x+1,33,2,12,"#8294b5"); }
  // Riveted arched iron sewer gate with brass bottle-cap lock
  R(g,36,68,108,168,"#2a2642"); R(g,38,70,104,166,"#4a4568"); R(g,38,70,104,2,"#756fa0");
  R(g,44,76,92,154,"#12101f");
  for(let x=52;x<132;x+=10){ R(g,x,76,3,154,"#524d6e"); R(g,x,76,1,154,"#7a749e"); }
  R(g,44,122,92,4,"#4a4568"); R(g,44,174,92,4,"#4a4568");
  // Glossy bottle-cap lock emblem in center of gate
  circ(g,90,100,11,"#5e1b20"); circ(g,90,100,9,"#e34b4b"); circ(g,90,100,5,"#ffd35c"); circ(g,90,100,3,"#e34b4b");
  // Stone maintenance walkway & flowing emerald canal
  R(g,-OX,236,VW,26,"#343052"); R(g,-OX,236,VW,2,"#5a5480");
  R(g,-OX,262,VW,H-262,"#1b3d42"); R(g,-OX,264,VW,H-264,"#245c61"); R(g,-OX,264,VW,2,"#4ca19a");
  for(let k=0;k<10;k++) if(Math.sin(t*3+k)>.05) R(g,((k*35+Math.round(t*12))%VW)-OX,270+(k%4)*7,8,1,"#8fe6d8");
  // Hanging Victorian brass tunnel lanterns on chains
  [[24,68],[156,68]].forEach(([lx,ly])=>{
    const glow=.14+.04*Math.sin(t*3+lx);
    g.globalAlpha=glow; circ(g,lx,ly,26,"#ffe9a8"); g.globalAlpha=glow+.08; circ(g,lx,ly,12,"#fff6c8"); g.globalAlpha=1;
    for(let cy=44;cy<ly-6;cy+=4) R(g,lx-1,cy,2,2,"#6a728c");
    R(g,lx-5,ly-6,10,12,"#32364a"); R(g,lx-4,ly-5,8,10,"#ffcf66"); R(g,lx-2,ly-4,4,8,"#fff7cc");
  });
  // Damp moss clusters
  [[-44,132],[22,196],[164,142],[216,184]].forEach(([mx,my])=>{ ell(g,mx,my,10,5,"rgba(44,105,62,0.40)"); ell(g,mx+3,my-1,6,3,"rgba(76,153,88,0.38)"); });
  shadow(140,236,10); g.drawImage(SPR.mole,124,206,32,32);
}
function drawRiverBg(){
  const g=ctx;
  drawRiverLandscape(g);
  const by=Math.round(Math.sin(t*1.6));
  ell(g,90,216+by,24,4,"rgba(18,52,82,0.34)");
  R(g,68,205+by,44,10,"#a8743f"); R(g,68,205+by,44,2,"#d4a068");
  for(let x=74;x<110;x+=8) R(g,x,207+by,1,7,"#7a4f26");
  R(g,68,214+by,44,1,"#5c3a1a");
  // Oar resting on the raft
  R(g,106,200+by,2,14,"#7a4f26"); R(g,105,212+by,4,4,"#ba8650");
  g.drawImage(SPR.otter,74,175+by,32,32);
}
const INTER={
  0:{stage:ST_SLIDE, npc:"mole", bg:drawSewerBg,
    card:{wide:true, title:"STAGE 02 · 지하 배수로", text:"구구가 알려 준 지름길은 어두운 하수구 터널.\n커다란 철문 앞에서 누군가 길을 막고 있다…"},
    intro:[["npc","끼잉! 누가 내 터널에 들어왔어?! …어, 고양이잖아?","surprised"],["cat","공원으로 가는 지름길이라고 들었어. 지나가도 돼?",""],
      ["npc","이 앞 철문은 병뚜껑 자물쇠로 잠겨 있다구. 병뚜껑을 오른쪽 아래 하수구 구멍에 쏙 넣으면 열려!","happy"],
      ["cat","구구가 쥐여 준 반짝이 병뚜껑이 있어. 이걸로 될까?",""],["npc","좋아! 대신 길을 막은 상자랑 통부터 요리조리 밀어야 한다구.","neutral"]],
    outro:[["npc","철커덩! 문이 열렸다! 대단한데, 고양이!","happy"],["npc","이 길로 쭉 올라가면 공원이야. 잘 가라구~","happy"],["cat","고마워, 두둑!",""]],
    memory:"하수구 터널에서 두더지 두둑의 병뚜껑 자물쇠를 풀었다"},
  3:{stage:ST_RIVER, npc:"otter", bg:drawRiverBg,
    card:{wide:true, title:"STAGE 06 · 강가 나루터", text:"들길 끝에서 넓은 강이 길을 막고 있다.\n뗏목 위에서 수달이 꾸벅꾸벅 졸고 있다…"},
    intro:[["npc","후아암… 어? 손님이야? 나는 뱃사공 물결이라고 해.","neutral"],["cat","해솔마을에 가야 해. 강 건너편으로 갈 수 있어?",""],
      ["npc","물론이지! …어, 근데 물 위에 네 모습이 안 비치네? 후아암, 내가 졸려서 잘못 봤나.","surprised"],["cat","…바람이 불어서 그런가 봐.",""],
      ["npc","아무튼 뗏목은 한 번에 한 가지 짐만 실을 수 있어. 나는 너무 졸려서… 네가 노를 저어 줄래?","shy"],["cat","좋아! 그런데 짐이 뭔데?",""],
      ["npc","해솔마을로 가려는 바둑이랑 아기 오리 한 마리, 그리고 씨앗 자루야. 바둑이는 이제 순해졌지만 오리만 보면 신나서 쫓아가 버려.","surprised"],
      ["npc","오리는 씨앗을 먹어 버리고. 내가 없는 쪽에 같이 두면 큰일이니까 순서를 잘 생각해 봐!","neutral"]],
    outro:[["npc","좋아, 모두 무사히 건넜어! 정말 든든한 뱃사공이네.","happy"],["npc","이제 언덕만 넘으면 해솔마을이야. 바다 냄새가 점점 진해질 거야.","happy"],["cat","고마워, 물결!",""]],
    memory:"강가 나루터에서 수달 물결과 함께 친구들을 무사히 건넸다"},
};
async function playInterlude(k, fromStage=false, standalone=false){
  const it=INTER[k]; $("hud").hidden=true; $("talkBtn").hidden=true; bg=it.bg; clearToast();
  if(!fromStage){
    await fade(false);
    await showCards([it.card]);
    await story(it.npc,it.intro);
    if(!standalone){ S.inter={k,nextArea:k+1,phase:"stage"}; save(); }
  }
  await runStage(it.stage);
  (S.clear||(S.clear={}))["i"+k]=true; S.slideProg=null; S.riverProg=null; save();
  bg=it.bg; await story(it.npc,it.outro);
  if(!S.memories.includes(it.memory)) S.memories.push(it.memory);
  save();
  $("hud").hidden=true; await fade(true); bg=null;
}
$("pzReset").onclick=()=>{ if(mode==="play"&&G&&G.onReset) G.onReset(); };
$("pzHint").onclick=()=>{ if(mode==="play"&&G&&G.onHint) G.onHint(); };
$("pzGo").onclick=()=>{ if(mode==="play"&&G&&G.onGo) G.onGo(); };


/* ---------- minigame runner ---------- */
let G=null, bg=null;
function finish(win,msg){ if(!G||G.over) return; G.over=true; if(win){ AudioEngine.sfx.fanfare(); Juice.shake(0.35); } else { AudioEngine.sfx.hit(); Juice.shake(0.5); } const r=G.done; G.done=null; if(r) r({win,msg}); }
function ask(q,opts){
  return new Promise(res=>{
    syncHudBottom();
    $("routeLabel").textContent="우리 집 찾기"; $("routeQ").textContent=q;
    const box=$("routeOpts"); box.innerHTML="";
    opts.forEach((o,i)=>{
      const b=document.createElement("button"); b.type="button"; b.className="choice px"; b.id="route"+i;
      const kb=document.createElement("kbd"); kb.className="num-key"; kb.textContent=String(i+1);
      const tx=document.createElement("span"); tx.className="choice-txt"; tx.textContent=o;
      b.append(kb,tx);
      b.onclick=()=>{ AudioEngine.sfx.click(); $("route").hidden=true; res(i); };
      box.append(b);
    });
    $("route").hidden=false;
    setTimeout(()=>{ const b=$("route0"); if(b && matchMedia("(hover:hover)").matches) b.focus({preventScroll:true}); },30);
  });
}
const padEl=$("pad");
function setPad(kind){
  padEl.hidden=!kind; $("hideBtn").hidden=kind!=="hide"; $("lrGrp").hidden=kind==="puz"; $("puzGrp").hidden=kind!=="puz";
  padEl.querySelectorAll(".padbtn").forEach(b=>b.classList.remove("on"));
}
padEl.querySelectorAll(".padbtn").forEach(b=>{
  const k=b.dataset.k, set=v=>{ b.classList.toggle("on",v); if(G&&G.hold) G.hold[k]=v; };
  b.addEventListener("pointerdown",e=>{ e.preventDefault(); try{ b.setPointerCapture(e.pointerId); }catch(_){} set(true); });
  ["pointerup","pointercancel","lostpointercapture"].forEach(ev=>b.addEventListener(ev,()=>set(false)));
  b.addEventListener("contextmenu",e=>e.preventDefault());
});
async function runStage(i){
  const st=typeof i==="object"?i:STAGES[i]; let tries=0;
  // one theme per game: road / race / fish market / stealth / home hunt, and the two puzzles (sewer, river)
  AudioEngine.playBGM(typeof i==="number" ? ["road","race","market","stealth","home"][i] : (/하수구/.test(st.title) ? "sewer" : "river"));
  $("talkBtn").hidden=true;
  while(true){
    st.attempt=tries; st.start(); G=st; bg=null; parts=[]; pops=[]; clearToast();
    $("hud").classList.add("game"); st.hud(); $("hud").hidden=false; refreshControls();
    fade(false);
    await showCards([tries===0?{title:st.title,text:st.tutorial+"\n\n"+st.ctrl[inputMode]}:{title:"다시 도전!",text:st.title.replace(/^STAGE \d+ · /,"")+(st.retryNote&&st.retryNote(tries)?"\n\n"+st.retryNote(tries):"")}]);
    tries++;
    const res=await new Promise(r=>{ st.done=r; setPad(st.pad); mode="play"; });
    mode="cards"; setPad(null);
    await sleep(800);
    if(res.win){ if(typeof i==="number"){ (S.clear||(S.clear={}))["s"+i]=true; save(); } await showCards([{wide:true, title:"STAGE CLEAR!",text:res.msg}]); break; }
    await showCards([{title:"앗, 실패!",text:res.msg+"\n\n화면을 눌러 다시 도전!"}]);
  }
  G=null; parts=[]; pops=[]; clearToast(); applySfx(null);
  AudioEngine.playBGM("area"+S.area);
  $("hud").classList.remove("game"); paintHud(); refreshControls();
}
// each chapter's challenge: optional story beat → minigame → optional story beat
async function challenge(i){
  if(i===0||i===4) closeVN();   // the greeting window stays open only when a story scene continues it
  if(i===1) await chat("stray","race");
  else if(i===2) await chat("stray","fish");
  else if(i===3) await story("dog",[["npc","멍멍! 처음 보는 고양이다! 거기 서라!","angry"],["cat","으앗, 저게 바둑이구나! 덤불 사이로 숨어 가자!",""]]);
  await runStage(i);
  if(i===2){
    await playCut(MEAL); fade(false);
    bg=()=>MEAL.draw(MEAL.len-.4);
    await story("stray",[
      ["cat","깜냥이 정말 맛있게 먹더라. 나는… 이상하게 배가 안 고파서 구경만 했어.",""],
      ["npc","그래? 그럼 네 몫까지 내가 다 먹은 거다냥! …근데 너, 어디 가야 하는 얼굴이네.","neutral"],
      ["cat","응. 누군가 기다리는 것 같아서… 이제 가 봐야 해.",""],
      ["npc","아쉽네! 조심해서 돌아가. 다음에 또 놀자!","sad"],
      ["cat","응! 고마워, 안녕!",""],
    ]);
    bg=null; S.memories.push("깜냥이 생선 먹는 모습을 지켜보고 작별했다");
  }
  $("hud").hidden=false; fade(false);
}

/* ---------- minigame touch input: swipe / tap / drag on the whole stage ---------- */
let ptr=null;
stage.addEventListener("pointerdown",e=>{
  if(mode!=="play"||!G||e.target.closest("button,input")) return;
  ptr={sx:e.clientX,sy:e.clientY,p:toWorld(e),t:performance.now(),drag:false,id:e.pointerId};
  Juice.spawnRipple(ptr.p.x, ptr.p.y, "#ffcf3d");
  if(G.onDown) G.onDown(ptr.p);
});
addEventListener("pointermove",e=>{
  if(!ptr||ptr.id!==e.pointerId||mode!=="play"||!G) return;
  if(!ptr.drag&&Math.hypot(e.clientX-ptr.sx,e.clientY-ptr.sy)>10) ptr.drag=true;
  if(ptr.drag&&G.onDrag) G.onDrag(toWorld(e));
});
addEventListener("pointerup",e=>{
  if(!ptr||ptr.id!==e.pointerId) return;
  const q=ptr; ptr=null;
  if(mode!=="play"||!G) return;
  if(G.onUp) G.onUp(toWorld(e));
  const dx=e.clientX-q.sx, dy=e.clientY-q.sy, dist=Math.hypot(dx,dy), th=Math.max(18,cv.getBoundingClientRect().width*.06);
  if(dist>=th&&G.onSwipe&&performance.now()-q.t<700) G.onSwipe(Math.abs(dx)>Math.abs(dy)?(dx>0?"r":"l"):(dy>0?"d":"u"));
  else if(!q.drag&&G.onTap) G.onTap(q.p);
});
addEventListener("pointercancel",()=>{ ptr=null; });

/* ---------- title & boot ---------- */
function enterExplore(){
  $("title").hidden=true; $("ending").hidden=true; $("hud").hidden=false; paintHud(); mode="explore";
}
$("newBtn").onclick=async()=>{
  S=fresh(); showSuah=false; clearSave();
  const a=AREAS[0]; P.x=a.start[0]; P.y=a.start[1]; trail=[];
  $("title").hidden=true;
  AudioEngine.playBGM("opening");
  await playCut(OPENING); fade(false);
  AudioEngine.playBGM("area0");
  await showCards([{title:`${a.ch} · ${a.name}`, text:a.card}]);
  $("hud").hidden=false; paintHud(); save(); mode="explore";
  startTutorial();
};
$("contBtn").onclick=()=>{ const s=loadSave(); if(!s) return; resume(s); };
$("againBtn").onclick=()=>{ $("ending").hidden=true; showSuah=false; S=fresh(); const a=AREAS[0]; P.x=a.start[0]; P.y=a.start[1]; showTitle(); };
async function resumeInterlude(st){
  $("title").hidden=true; $("ending").hidden=true; $("hud").hidden=true; showSuah=false;
  const k=st.k, nextArea=st.nextArea!=null?st.nextArea:k+1;
  mode="cards";
  if(st.phase!=="travel" && INTER[k] && !(S.clear && S.clear["i"+k])){
    await playInterlude(k, st.phase==="stage");
  }
  if(TRAVEL[k]){
    S.inter={k,nextArea,phase:"travel"}; save();
    await playTravel(k);
  }
  S.area=nextArea; S.top=Math.max(S.top||0,nextArea); S.inter=null; S.slideProg=null; S.riverProg=null;
  const a=AREAS[nextArea]; P.x=a.start[0]; P.y=a.start[1]; target=null; trail=[]; parts=[];
  AudioEngine.playBGM("area"+nextArea);
  save(); paintHud(); $("hud").hidden=false;
  await fade(false);
  await showCards([{title:`${a.ch} · ${a.name}`, text:a.card}]);
  mode="explore";
}
function resume(s){
  S=Object.assign(fresh(s.cat), s); const a=AREAS[S.area];
  P.x = s.px ?? a.start[0]; P.y = s.py ?? a.start[1];
  if(blocked(P.x,P.y)){ P.x=a.start[0]; P.y=a.start[1]; }
  if(S.inter && (INTER[S.inter.k] || TRAVEL[S.inter.k])){ resumeInterlude(S.inter); return; }
  AudioEngine.playBGM("area"+S.area);
  showSuah=false; enterExplore();
}
function showTitle(){
  endTutorial();
  mode="title"; $("hud").hidden=true; $("title").hidden=false;
  const s=loadSave(); $("contBtn").hidden=!s;
  titleTheme = s ? Math.max(0, Math.min(4, s.area|0)) : 4;
  AudioEngine.playBGM("title"+titleTheme);
  if(s){
    let tag=AREAS[s.area].ch;
    if(s.inter){
      if(s.inter.phase==="travel" && AREAS[s.inter.nextArea]) tag=`${AREAS[s.inter.nextArea].ch} 가는 길`;
      else if(s.inter.k===0) tag="STAGE 02 · 지하 배수로";
      else if(s.inter.k===3) tag="STAGE 06 · 강가 나루터";
    }
    $("contBtn").textContent=`이어하기 · ${tag}`;
  }
  fit(true);
}

/* ---------- first-scene tutorial: a small coach bubble + pulsing highlights, advancing as the player actually does each thing ---------- */
const TUT_STEPS=[
  {label:"이동", text:()=>inputMode==="keys" ? "방향키 또는 WASD로 걸어 보세요" : "화면을 눌러 그쪽으로 걸어가 보세요"},
  {label:"수첩", text:()=>tutPanelMode() ? "화면 오른쪽 ‘모험 수첩’에서 성향·단서·기억을 바로 볼 수 있어요" : "반짝이는 ‘수첩’ 버튼을 눌러 단서와 기억을 확인해 보세요", target:()=>tutPanelMode() ? "panelR" : "journalBtn"},
  {label:"성향", info:true, text:()=>`대화 선택에 따라 4가지 성향이 변해요. ${TRAIT_REQ1}점이면 ‘작은 습관’, 갈림길 어려움 해금 후 ${TRAIT_REQ2}점이면 ‘타고난 본능’이 열려요`, target:()=>tutPanelMode() ? "panelR" : "journalBtn"},
  {label:"대화", text:()=>"머리 위에 ! 가 뜬 구구에게 다가가서 반짝이는 ‘말 걸기’ 버튼을 눌러 보세요"+(inputMode==="keys"?" (Space)":""), target:"talkBtn"},
];
// wide layout: the notebook is already on screen as the right-hand panel, so the tutorial points at it instead of opening a popup
const tutPanelMode = () => stage.classList.contains("panels") && !$("panelR").hidden;
function tutPaint(){
  const st=TUT_STEPS[tut.step]; if(!st) return;
  $("coachTxt").textContent=st.text();
  $("coachStep").textContent=`${tut.step+1} / ${TUT_STEPS.length} · ${st.label}`;
  document.querySelectorAll(".tut-pulse").forEach(el=>el.classList.remove("tut-pulse"));
  const tg=typeof st.target==="function" ? st.target() : st.target;
  if(tg) $(tg).classList.add("tut-pulse");
  tut.panel = tut.step===1 && tutPanelMode(); tut.panelRef = tutPanelMode(); tut.t1 = performance.now();
  $("coachNext").hidden = !(tut.panel || st.info);
}
function startTutorial(){
  tut.step=0; tut.x0=P.x; tut.y0=P.y; tut.opened=false; tut.top=true;
  $("coach").classList.add("top");   // starts at the top (the cat begins at the bottom of the map)
  $("coach").hidden=false; tutPaint();
  if(!tut.timer) tut.timer=setInterval(tutTick,150);
}
function endTutorial(){
  tut.step=-1; if(tut.timer){ clearInterval(tut.timer); tut.timer=0; }
  const c=$("coach"); if(c) c.hidden=true;
  document.querySelectorAll(".tut-pulse").forEach(el=>el.classList.remove("tut-pulse"));
}
function tutTick(){
  if(tut.step<0) return;
  const jOpen=!$("journal").hidden;
  $("coach").hidden = !(mode==="explore") || jOpen;
  tutAvoidCat();
  if(tut.step===0){ if(Math.hypot(P.x-tut.x0,P.y-tut.y0)>16){ tut.step=1; tutPaint(); } }
  else if(tut.step===1){
    const jb=$("journalBtn");
    if(tutPanelMode()!==!!tut.panel) tutPaint();                    // layout toggled while on this step
    if(tut.panel){ if(performance.now()-tut.t1>7000) tutNext(); }   // info step: auto-continues
    else if(jOpen) tut.opened=true;
    else if(tut.opened || jb.getClientRects().length===0){ tut.step=2; tutPaint(); }
  }
  else if(tut.step===2){
    if(mode==="dialogue" || S.quest[0]!=="new" || S.area!==0){ endTutorial(); return; }
    if(tutPanelMode()!==!!tut.panelRef) tutPaint();
  }
  else if(tut.step===3){ if(mode==="dialogue" || S.quest[0]!=="new" || S.area!==0) endTutorial(); }
}
/* keep the coach bubble off the cat: measure the real on-screen boxes and pick the first spot (top / middle-bottom / very bottom) that does not overlap it.
   The cat's box includes a margin for the walking arrows; the current spot is kept while it is clear, so the bubble never flickers. */
function tutAvoidCat(){
  const el=$("coach"); if(el.hidden) return;
  const cr=cv.getBoundingClientRect(), kx=cr.width/VW, ky=cr.height/H;
  const cx=cr.left+(P.x+OX)*kx, cy=cr.top+P.y*ky, pad=32*kx;
  const cat={l:cx-pad,r:cx+pad,t:cy-pad*1.6,b:cy+pad*.4};
  const clear=()=>{
    const bx=el.querySelector(".coach-box").getBoundingClientRect(), sk=$("coachSkip").getBoundingClientRect(), nx=$("coachNext").hidden?null:$("coachNext").getBoundingClientRect();
    return [bx,sk,nx].filter(Boolean).every(r=>r.right<cat.l||r.left>cat.r||r.bottom<cat.t||r.top>cat.b);
  };
  const spots=["top","","low"], cur=el.classList.contains("top")?"top":el.classList.contains("low")?"low":"";
  const apply=sp=>{ el.classList.toggle("top",sp==="top"); el.classList.toggle("low",sp==="low"); };
  if(clear()) return;
  for(const sp of spots){ if(sp===cur) continue; apply(sp); if(clear()) return; }
  apply(cur);   // nowhere is clear: stay put
}
function tutNext(){ if(tut.step===1 || tut.step===2){ tut.step++; tutPaint(); } }
$("coachNext").onclick=()=>{ AudioEngine.sfx.click(); tutNext(); };
$("coachSkip").onclick=()=>{ AudioEngine.sfx.click(); endTutorial(); };
function tutArrow(x,y){   // gold arrow pointing DOWN, tip at (x,y); it bobs upward only, so it never touches what it points at
  y-=Math.round(Math.abs(Math.sin(t*5))*3);
  for(let i=0;i<=3;i++){ R(ctx,x-(3-i)-1,y-3+i-1,2*(3-i)+3,3,"#2b2140"); }   // dark outline
  for(let i=0;i<=3;i++){ R(ctx,x-(3-i),y-3+i,2*(3-i)+1,1,"#ffcf3d"); }        // wide at the top, tip at the bottom
}
function tutChevrons(){   // four pulsing arrows around the cat: "walk any way"
  const k=Math.round(Math.sin(t*6)*2), px=Math.round(P.x), py=Math.round(P.y)-8;
  ctx.globalAlpha=.55+.35*Math.sin(t*6);
  for(let i=0;i<3;i++){
    R(ctx,px-i,py-22-k+i,2*i+1,1,"#ffcf3d");      // up
    R(ctx,px-i,py+16+k-i,2*i+1,1,"#ffcf3d");      // down
    R(ctx,px-22-k+i,py-i,1,2*i+1,"#ffcf3d");      // left
    R(ctx,px+22+k-i,py-i,1,2*i+1,"#ffcf3d");      // right
  }
  ctx.globalAlpha=1;
}

// ==================== V4 BOOT & UI WIRING ====================
['pointerdown', 'keydown', 'touchstart', 'mousedown'].forEach(ev => {
  window.addEventListener(ev, () => {
    AudioEngine.ensure();
  }, { capture: true, passive: true });
});

const soundBtn = $("soundBtn");
const stageBtn = $("stageBtn");
const stageModal = $("stageModal");
const stageCloseBtn = $("stageCloseBtn");

if(soundBtn){
  soundBtn.onclick = () => {
    const muted = AudioEngine.toggleMute();
    soundBtn.innerHTML = (muted ? '<svg class="px-ico" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M1 4h2v4H1zM3 3h1v6H3zM4 2h2v8H4z"/><path fill="#ff7a59" d="M7 3h1v1H7zM10 3h1v1h-1zM8 4h2v2H8zM7 6h1v1H7zM10 6h1v1h-1z"/></svg>' : '<svg class="px-ico" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true"><path fill="currentColor" d="M1 4h2v4H1zM3 3h1v6H3zM4 2h2v8H4z"/><path fill="#ffcf3d" d="M8 3h1v2H8zM8 7h1v2H8zM10 2h1v8h-1z"/></svg>') + '<kbd>V</kbd>';
    soundBtn.classList.toggle("muted", muted);
    if(!muted) AudioEngine.sfx.click();
  };
}

/* stage select: a chapter opens once you have reached it, a stage (or interlude puzzle) opens once you have cleared it.
   Older saves have no record, so it is rebuilt from the quests that are done and the chapter reached. */
function stageOpen(btn){
  const top=Math.max(S.top||0, S.area|0, S.quest.lastIndexOf("done")+1), cl=S.clear||{};
  if(btn.dataset.area!=null) return +btn.dataset.area<=top;
  if(btn.dataset.stage!=null){ const k=+btn.dataset.stage; return !!cl["s"+k] || S.quest[k]==="done"; }
  if(btn.dataset.inter!=null){ const k=+btn.dataset.inter; return !!cl["i"+k] || top>=(k===0?1:4); }
  return true;
}
function paintStageModal(){
  stageModal.querySelectorAll(".stage-opt").forEach(btn=>{
    const open=stageOpen(btn);
    btn.disabled=!open; btn.classList.toggle("locked",!open);
    btn.title=open?"":(btn.dataset.area!=null?"그 장에 도착하면 열려요":"클리어하면 열려요");
  });
}
if(stageBtn && stageModal && stageCloseBtn){
  stageBtn.onclick = () => {
    AudioEngine.sfx.click();
    paintStageModal();
    stageModal.hidden = false;
  };
  stageCloseBtn.onclick = () => {
    AudioEngine.sfx.click();
    stageModal.hidden = true;
  };
  if($("stageTopClose")) $("stageTopClose").onclick = stageCloseBtn.onclick;
  stageModal.addEventListener("click", e => { if(e.target === stageModal) stageCloseBtn.onclick(); });
  stageModal.querySelectorAll("[data-area]").forEach(btn => {
    btn.onclick = () => {
      AudioEngine.sfx.chime();
      stageModal.hidden = true;
      closeVN();
      G = null; bg = null;
      $("pad").hidden = true;
      $("card").hidden = true;
      $("title").hidden = true;
      $("ending").hidden = true;
      $("hud").classList.remove("game");
      $("hud").hidden = false;
      const aIdx = parseInt(btn.dataset.area, 10);
      S.area = aIdx;
      const a = AREAS[aIdx]; P.x = a.start[0]; P.y = a.start[1]; target = null; trail = []; parts = [];
      mode = "explore";
      AudioEngine.playBGM("area" + aIdx);
      paintHud();
      refreshControls();
      save();
    };
  });
  stageModal.querySelectorAll("[data-stage]").forEach(btn => {
    btn.onclick = async () => {
      AudioEngine.sfx.chime();
      stageModal.hidden = true;
      closeVN();
      $("title").hidden = true;
      $("ending").hidden = true;
      const stIdx = parseInt(btn.dataset.stage, 10);
      S.area = stIdx;
      const a = AREAS[stIdx]; P.x = a.start[0]; P.y = a.start[1]; target = null; trail = []; parts = [];
      await runStage(stIdx);
      mode = "explore";
      refreshControls();
    };
  });
  stageModal.querySelectorAll("[data-inter]").forEach(btn => {
    btn.onclick = async () => {
      AudioEngine.sfx.chime();
      stageModal.hidden = true;
      closeVN();
      $("title").hidden = true;
      $("ending").hidden = true;
      const k = parseInt(btn.dataset.inter, 10);
      S.slideProg = null; S.riverProg = null;
      await playInterlude(k, false, true);
      $("hud").hidden = false;
      mode = "explore";
      AudioEngine.playBGM("area" + S.area);
      paintHud();
      refreshControls();
      await fade(false);
    };
  });
}

function start(data){
  if(data && data.S && data.mode!=="title" && data.mode!=="ending"){ resume(data.S); }
  else showTitle();
  requestAnimationFrame(frame);
}
$("stage").addEventListener("pointerdown",e=>{ if(e.pointerType==="touch"||e.pointerType==="pen") setInputMode("touch"); else if(e.pointerType==="mouse") setInputMode("keys"); },true);
refreshControls();
start({});
// Test entry points for the wide world (only with ?debug in the address): jump straight to a travel scene, cutscene or minigame.
if(/[?&]debug\b/.test(location.search)) window.__v7={
  travel:k=>{ $("title").hidden=true; return playTravel(k); }, cut:name=>{ $("title").hidden=true; return playCut({OPENING,MEAL,REUNION,STITCH,FAREWELL,FINALE}[name]); },
  ending:()=>{ $("title").hidden=true; S.area=4; S.named=false; return startEnding(); }, shard:i=>memoryShard(i), pop:n=>journeyPop(n), st3:()=>ST3, hudb:()=>syncHudBottom(), state:()=>S,
  stage:i=>{ $("title").hidden=true; return runStage(i); }, view:()=>({VW,OX,mode}),
  title:th=>{ if(th!=null) titleTheme=th; mode="title"; $("hud").hidden=true; $("title").hidden=false; AudioEngine.playBGM("title"+titleTheme); },
  // balance bot for the dog stage: plays n runs headlessly with a human-like reaction delay and reports win rate / catches / time
  d4:o=>Object.assign(D4,o||{}),
  sim4:(n=100,react=.3,skill=1,trace=false,cap=150)=>{
    const keep={}; for(const k of Object.keys(AudioEngine.sfx)){ keep[k]=AudioEngine.sfx[k]; AudioEngine.sfx[k]=()=>{}; }
    const oldToast=toast; toast=()=>{};
    const out=[]; const dt=1/30, hist=[];
    for(let run=0;run<n;run++){
      ST4.start(); G=ST4; ST4.done=null; hist.length=0; let T=0, hidFor=0;
      while(!ST4.over && T<cap){
        const c=ST4.cat, d=ST4.dog; hist.push(d.st); const lag=Math.round(react/dt); const ds=hist[Math.max(0,hist.length-1-lag)];
        ST4.hold={}; hidFor=c.hidden?hidFor+dt:0;
        if(ST4.freeze<=0){
          const dist=Math.abs(c.x-d.x);
          // a careful player also stays put while the dog is still right next to the cover, even after it has stopped searching
          const danger=(ds==="chase"&&dist<190)||((ds==="search"||ds==="look")&&dist<150)||(c.hidden&&dist<75&&hidFor<4);
          const cov=ST4.coverAt(c.x);
          if(danger){
            if(cov){ ST4.hold.hide=true; }
            else {
              // nearest cover ahead (within 150) or just behind (within 50)
              let best=null, bd=1e9; for(const k of COVERS){ const dx=k.x-c.x; if((dx>=-50&&dx<=150*skill)&&Math.abs(dx)<bd){ bd=Math.abs(dx); best=k; } }
              if(best){ if(best.x>c.x) ST4.hold.r=true; else ST4.hold.l=true; } else ST4.hold.r=true;
            }
          } else ST4.hold.r=true;
        }
        ST4.update(dt); T+=dt;
        if(trace&&run===0&&Math.round(T*30)%45===0&&T<80) (window.__trace=window.__trace||[]).push([+T.toFixed(1), Math.round(c.x), Math.round(d.x), d.st, ST4.caught, c.hidden?"H":"-"].join(" "));
      }
      out.push({win:ST4.over&&T<cap&&ST4.cat.x>=S4_LEN-24, caught:ST4.caught, time:T});
    }
    G=null; toast=oldToast; for(const k of Object.keys(keep)) AudioEngine.sfx[k]=keep[k];
    const m=a=>a.reduce((x,y)=>x+y,0)/a.length, sorted=out.map(o=>o.caught).sort((x,y)=>x-y);
    return {n, win:Math.round(100*out.filter(o=>o.win).length/n)+"%", caughtAvg:+m(out.map(o=>o.caught)).toFixed(2), caughtMedian:sorted[Math.floor(n/2)], zeroCatch:Math.round(100*out.filter(o=>o.caught===0).length/n)+"%", timeAvg:+m(out.map(o=>o.time)).toFixed(1)};
  },
  secrets:()=>OX?extFor(S.area).secrets.map(s=>({x:s.x,y:s.y,key:s.key,found:!!(S.found&&S.found[s.key])})):[], tp:(x,y)=>{ P.x=x; P.y=y; target=null; },
};
})();
