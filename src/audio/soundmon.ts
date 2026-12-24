import type { AudioStyle, SoundEvent } from '../engine/types';

// Exact Amiga PAL Paula clock & SoundMon V2 period table ($076AE)
const PAULA_PAL_CLOCK = 3546895;
const PERIODS = [
  1712, 1616, 1524, 1440, 1356, 1280, 1208, 1140, 1076, 1016, 960, 906,
  856, 808, 760, 720, 680, 640, 604, 572, 540, 508, 480, 452,
  428, 404, 380, 360, 340, 320, 302, 286, 270, 254, 240, 226,
  214, 202, 190, 180, 170, 160, 151, 143, 135, 127, 120, 113,
  107, 101, 95, 90, 85, 80, 76, 71, 67, 64, 60, 57,
];

interface SoundMonInstrument {
  id: number;
  isSynth: boolean;
  name: string;
  waveIndex: number;
  waveLen: number;
  volume: number; // 0..64
  pcmData?: Float32Array;
  loopStart: number;
  loopLen: number;
}

interface SongChannelStep {
  pattern: number; // 1-based
  instTranspose: number;
  noteTranspose: number;
}

interface PatternRow {
  note: number; // 0 = none, 1..60 = period table index
  inst: number; // 0 = keep previous, 1..15
  effect: number;
  param: number;
}

interface ParsedSoundMon {
  title: string;
  songSteps: SongChannelStep[][]; // [step][ch 0..3]
  patterns: PatternRow[][]; // 1-based index -> 16 rows
  instruments: SoundMonInstrument[]; // 1-based index 1..15
  synthTables: Float32Array[]; // 64 samples each, normalized -1..1
}

function parseSoundMonV2(bytes: Uint8Array): ParsedSoundMon {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const title = new TextDecoder('latin1').decode(bytes.subarray(0, 26)).replace(/\0+$/, '').trim();
  const numTables = bytes[29];
  const songLen = view.getUint16(30, false);

  const instruments: SoundMonInstrument[] = [
    { id: 0, isSynth: true, name: 'none', waveIndex: 0, waveLen: 32, volume: 0, loopStart: 0, loopLen: 0 },
  ];

  for (let i = 0; i < 15; i++) {
    const off = 32 + i * 32;
    if (bytes[off] === 0xff) {
      instruments.push({
        id: i + 1,
        isSynth: true,
        name: `synth-${i + 1}`,
        waveIndex: bytes[off + 1],
        waveLen: Math.max(8, view.getUint16(off + 2, false) * 2),
        volume: Math.min(64, bytes[off + 25]),
        loopStart: 0,
        loopLen: 0,
      });
    } else {
      const name = new TextDecoder('latin1').decode(bytes.subarray(off, off + 24)).replace(/\0+$/, '').trim();
      const lenBytes = view.getUint16(off + 24, false) * 2;
      const loopStart = view.getUint16(off + 26, false);
      const loopLen = view.getUint16(off + 28, false) * 2;
      const vol = Math.min(64, view.getUint16(off + 30, false));
      instruments.push({
        id: i + 1,
        isSynth: false,
        name,
        waveIndex: 0,
        waveLen: lenBytes,
        volume: vol,
        loopStart,
        loopLen,
      });
    }
  }

  let maxPat = 0;
  const songSteps: SongChannelStep[][] = [];
  for (let s = 0; s < songLen; s++) {
    const chs: SongChannelStep[] = [];
    for (let c = 0; c < 4; c++) {
      const o = 0x200 + s * 16 + c * 4;
      const pat = view.getUint16(o, false);
      const instT = view.getInt8(o + 2);
      const noteT = view.getInt8(o + 3);
      if (pat > maxPat) maxPat = pat;
      chs.push({ pattern: pat, instTranspose: instT, noteTranspose: noteT });
    }
    songSteps.push(chs);
  }

  const patBase = 0x200 + songLen * 16;
  const patterns: PatternRow[][] = [[]]; // 1-based
  for (let p = 1; p <= maxPat; p++) {
    const rows: PatternRow[] = [];
    const base = patBase + (p - 1) * 48;
    for (let r = 0; r < 16; r++) {
      const ro = base + r * 3;
      const b0 = bytes[ro] ?? 0;
      const b1 = bytes[ro + 1] ?? 0;
      const b2 = bytes[ro + 2] ?? 0;
      rows.push({
        note: b0,
        inst: (b1 >> 4) & 0x0f,
        effect: b1 & 0x0f,
        param: b2,
      });
    }
    patterns.push(rows);
  }

  const synthBase = patBase + maxPat * 48;
  const synthTables: Float32Array[] = [];
  for (let t = 0; t < numTables; t++) {
    const arr = new Float32Array(64);
    const o = synthBase + t * 64;
    for (let k = 0; k < 64; k++) {
      const v = bytes[o + k] ?? 0;
      arr[k] = (v >= 128 ? v - 256 : v) / 128;
    }
    synthTables.push(arr);
  }

  // Extract raw 8-bit signed Amiga PCM samples!
  let pcmCur = synthBase + numTables * 64;
  for (let i = 1; i <= 15; i++) {
    const ins = instruments[i];
    if (!ins.isSynth && ins.waveLen > 0) {
      const pcm = new Float32Array(ins.waveLen);
      for (let k = 0; k < ins.waveLen && pcmCur + k < bytes.length; k++) {
        const v = bytes[pcmCur + k];
        pcm[k] = (v >= 128 ? v - 256 : v) / 128;
      }
      ins.pcmData = pcm;
      pcmCur += ins.waveLen;
    }
  }

  return { title, songSteps, patterns, instruments, synthTables };
}

/**
 * Dual-mode Web Audio Engine:
 * - `'hd'`: 2026 Lush Stereo Tropical Remaster playing Allister Brimble's exact extracted notes
 * - `'amiga'`: Authentic 1989 4-channel Paula SoundMon V2 with real wavetables & extracted PCM samples!
 */
export class DizzyAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private delayNode: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private mod: ParsedSoundMon | null = null;

  private pcmBuffers = new Map<number, AudioBuffer>();
  private synthBuffers = new Map<number, AudioBuffer>();

  public audioStyle: AudioStyle = 'hd';
  public musicEnabled = true;
  public sfxEnabled = true;
  public volume = 0.65;

  private track: 'title' | 'game' | 'none' = 'none';
  private curStep = 0x29;
  private curRow = 0;
  private speedTicks = 6; // VBLs per row (50Hz -> 6 ticks = 0.12s/row = 125 BPM!)
  private lastInst = [1, 1, 1, 1];
  private nextRowTime = 0;
  private schedulerId: number | null = null;
  private unlocked = false;

  public loadModule(bytes: Uint8Array): void {
    this.mod = parseSoundMonV2(bytes);
    if (this.ctx) {
      this.buildBuffers();
    }
  }

  public unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      // Gentle mastering compressor prevents clipping when 4 SoundMon channels + thunder SFX peak together!
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.knee.value = 18;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;
      comp.connect(this.ctx.destination);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(comp);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicEnabled ? 0.58 : 0;
      this.musicGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxEnabled ? 0.78 : 0;
      this.sfxGain.connect(this.masterGain);

      // Gentle stereo echo for 2026 HD lush feel
      this.delayNode = this.ctx.createDelay(0.5);
      this.delayNode.delayTime.value = 0.24;
      this.delayFeedback = this.ctx.createGain();
      this.delayFeedback.gain.value = 0.22;
      const delayFilter = this.ctx.createBiquadFilter();
      delayFilter.type = 'lowpass';
      delayFilter.frequency.value = 2600;
      const delayWet = this.ctx.createGain();
      delayWet.gain.value = 0.22;
      this.delayNode.connect(delayFilter);
      delayFilter.connect(this.delayFeedback);
      this.delayFeedback.connect(this.delayNode);
      delayFilter.connect(delayWet);
      delayWet.connect(this.musicGain);

      if (this.mod) this.buildBuffers();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    this.ensureScheduler();
  }

  private buildBuffers(): void {
    if (!this.ctx || !this.mod) return;
    this.pcmBuffers.clear();
    this.synthBuffers.clear();

    // Real Amiga PCM buffers at base sample rate 16574 Hz (standard SoundTracker C-2 rate)
    for (const ins of this.mod.instruments) {
      if (!ins.isSynth && ins.pcmData && ins.pcmData.length > 0) {
        const buf = this.ctx.createBuffer(1, ins.pcmData.length, 16574);
        buf.copyToChannel(new Float32Array(ins.pcmData), 0);
        this.pcmBuffers.set(ins.id, buf);
      } else if (ins.isSynth && ins.id > 0) {
        // Build looping wavetable buffer from exact SoundMon synth table
        const wt = this.mod.synthTables[ins.waveIndex];
        if (wt) {
          const len = Math.min(64, Math.max(16, ins.waveLen));
          const buf = this.ctx.createBuffer(1, len, 16574);
          const out = new Float32Array(len);
          for (let i = 0; i < len; i++) out[i] = wt[i % wt.length];
          buf.copyToChannel(out, 0);
          this.synthBuffers.set(ins.id, buf);
        }
      }
    }
  }

  public setSuspendedByVisibility(hidden: boolean): void {
    if (!this.ctx) return;
    if (hidden) {
      if (this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
    } else if (this.unlocked && this.audioStyle !== 'off') {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
        this.nextRowTime = this.ctx.currentTime + 0.05;
      }
    }
  }

  public setAudioStyle(style: AudioStyle): void {
    this.audioStyle = style;
    this.syncGains();
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    this.syncGains();
  }

  public setSfxEnabled(enabled: boolean): void {
    this.sfxEnabled = enabled;
    this.syncGains();
  }

  private syncGains(): void {
    if (!this.ctx || !this.musicGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const isOff = this.audioStyle === 'off';
    this.musicGain.gain.setTargetAtTime(!isOff && this.musicEnabled ? 0.56 : 0, now, 0.04);
    this.sfxGain.gain.setTargetAtTime(!isOff && this.sfxEnabled ? 0.78 : 0, now, 0.02);
  }

  public setTrack(track: 'title' | 'game' | 'none'): void {
    if (this.track === track) return;
    this.track = track;
    this.curRow = 0;
    this.speedTicks = 6;
    if (track === 'title') {
      this.curStep = 0x01;
    } else if (track === 'game') {
      this.curStep = 0x29;
    }
    if (this.ctx) {
      this.nextRowTime = this.ctx.currentTime + 0.06;
    }
    this.ensureScheduler();
  }

  private ensureScheduler(): void {
    if (this.schedulerId !== null) return;
    this.schedulerId = window.setInterval(() => this.tickScheduler(), 35);
  }

  private tickScheduler(): void {
    if (!this.ctx || !this.mod || !this.unlocked || this.audioStyle === 'off' || !this.musicEnabled || this.track === 'none') {
      return;
    }
    if (this.ctx.state !== 'running') return;

    const lookahead = 0.14;
    if (this.nextRowTime < this.ctx.currentTime) {
      this.nextRowTime = this.ctx.currentTime + 0.02;
    }

    while (this.nextRowTime < this.ctx.currentTime + lookahead) {
      this.scheduleRow(this.nextRowTime);
      const rowSec = this.speedTicks * 0.02; // 50Hz PAL VBL = 20ms/tick
      this.nextRowTime += rowSec;
      this.advanceSequencer();
    }
  }

  private advanceSequencer(): void {
    this.curRow++;
    if (this.curRow >= 16) {
      this.curRow = 0;
      this.curStep++;
      if (this.track === 'title' && this.curStep > 0x28) {
        this.curStep = 0x01;
      } else if (this.track === 'game' && this.curStep > 0x4c) {
        this.curStep = 0x29;
      }
    }
  }

  private scheduleRow(when: number): void {
    if (!this.ctx || !this.mod || !this.musicGain) return;
    const stepData = this.mod.songSteps[this.curStep];
    if (!stepData) return;

    // Amiga classic 4-channel stereo pan (L-R-R-L)
    const amigaPan = [-0.65, 0.65, 0.55, -0.55];
    const hdPan = [-0.35, 0.35, 0.15, -0.15];

    for (let ch = 0; ch < 4; ch++) {
      const chStep = stepData[ch];
      const pat = this.mod.patterns[chStep.pattern];
      if (!pat) continue;
      const row = pat[this.curRow];
      if (!row) continue;

      // Speed effect (SoundMon effect 2 = set speed!)
      if (row.effect === 2 && row.param > 0 && row.param <= 16) {
        this.speedTicks = row.param;
      }

      if (row.note === 0) continue;

      let noteIdx = row.note;
      if (!(row.effect === 0x0a && (row.param & 0xf0) !== 0)) {
        noteIdx += chStep.noteTranspose;
      }
      let instId = row.inst || this.lastInst[ch];
      if (!(row.effect === 0x0a && (row.param & 0x0f) !== 0)) {
        instId += chStep.instTranspose;
      }
      instId = Math.max(1, Math.min(15, instId));
      this.lastInst[ch] = instId;

      const ins = this.mod.instruments[instId];
      if (!ins || ins.volume === 0) continue;

      // Convert SoundMon note index to period & frequency
      const pIdx = Math.max(0, Math.min(PERIODS.length - 1, noteIdx + 11));
      const period = PERIODS[pIdx];
      const freq = PAULA_PAL_CLOCK / (period * 2); // 16-sample cycle reference
      const vol = (ins.volume / 64) * 0.24;

      if (this.audioStyle === 'amiga') {
        this.playAmigaVoice(when, ins, period, vol, amigaPan[ch]);
      } else {
        this.playHdVoice(when, ch, ins, freq, vol, hdPan[ch]);
      }
    }
  }

  private playAmigaVoice(
    when: number,
    ins: SoundMonInstrument,
    period: number,
    vol: number,
    pan: number
  ): void {
    if (!this.ctx || !this.musicGain) return;
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;
    const gain = this.ctx.createGain();

    // Warm Amiga A500 4.5kHz reconstruction filter
    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 4400;

    gain.connect(lpf);
    lpf.connect(panner);
    panner.connect(this.musicGain);

    if (!ins.isSynth) {
      const buf = this.pcmBuffers.get(ins.id);
      if (!buf) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = (PAULA_PAL_CLOCK / period) / 16574;
      gain.gain.setValueAtTime(vol * 1.1, when);
      gain.gain.exponentialRampToValueAtTime(0.001, when + Math.min(0.45, buf.duration / src.playbackRate.value + 0.05));
      src.connect(gain);
      src.start(when);
      src.stop(when + 0.5);
    } else {
      const buf = this.synthBuffers.get(ins.id);
      if (!buf) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      // Paula rate across wavetable length
      const rate = (PAULA_PAL_CLOCK / period) / 16574;
      src.playbackRate.value = Math.max(0.08, Math.min(8, rate * (16 / buf.length)));
      const dur = this.speedTicks * 0.02 * 2.4;
      gain.gain.setValueAtTime(0.001, when);
      gain.gain.linearRampToValueAtTime(vol, when + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, when + dur);
      src.connect(gain);
      src.start(when);
      src.stop(when + dur + 0.02);
    }
  }

  private playHdVoice(
    when: number,
    ch: number,
    ins: SoundMonInstrument,
    rawFreq: number,
    vol: number,
    pan: number
  ): void {
    if (!this.ctx || !this.musicGain) return;
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(this.musicGain);

    // Snare / Percussion PCM sample (inst 4 = shortsnare) -> crisp modern studio snare + shaker!
    if (!ins.isSynth && ins.id === 4) {
      const buf = this.pcmBuffers.get(4);
      if (buf) {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = 1.15;
        const hpf = this.ctx.createBiquadFilter();
        hpf.type = 'highpass';
        hpf.frequency.value = 600;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(vol * 0.95, when);
        g.gain.exponentialRampToValueAtTime(0.001, when + 0.16);
        src.connect(hpf);
        hpf.connect(g);
        g.connect(panner);
        src.start(when);
        src.stop(when + 0.18);
      }
      return;
    }

    // Clamp frequency into lush musical range matching Allister Brimble's tropical calypso register!
    let freq = rawFreq;
    while (freq > 1400) freq /= 2;
    while (freq < 55) freq *= 2;

    const isBass = ch === 3 || freq < 165;
    const isLead = ch === 0 || ch === 2;

    const g = this.ctx.createGain();
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';

    if (isBass) {
      // Warm punchy rounded island electric bass
      const osc = this.ctx.createOscillator();
      const sub = this.ctx.createOscillator();
      osc.type = 'triangle';
      sub.type = 'sine';
      osc.frequency.setValueAtTime(freq, when);
      sub.frequency.setValueAtTime(freq * 0.5, when);
      filt.frequency.setValueAtTime(950, when);
      filt.frequency.exponentialRampToValueAtTime(280, when + 0.28);
      g.gain.setValueAtTime(0.001, when);
      g.gain.linearRampToValueAtTime(vol * 1.15, when + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.34);
      osc.connect(filt);
      sub.connect(filt);
      filt.connect(g);
      g.connect(panner);
      osc.start(when);
      sub.start(when);
      osc.stop(when + 0.36);
      sub.stop(when + 0.36);
    } else if (isLead) {
      // Sparkling 2026 Tropical Steel-Drum / Marimba Lead!
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      osc1.type = 'triangle';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(freq, when);
      osc2.frequency.setValueAtTime(freq * 2, when); // harmonic steel-pan overtone!
      const overGain = this.ctx.createGain();
      overGain.gain.setValueAtTime(0.32, when);
      overGain.gain.exponentialRampToValueAtTime(0.01, when + 0.14);

      filt.frequency.setValueAtTime(3400, when);
      filt.frequency.exponentialRampToValueAtTime(1100, when + 0.25);

      g.gain.setValueAtTime(0.001, when);
      g.gain.linearRampToValueAtTime(vol * 0.85, when + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.32);

      osc1.connect(filt);
      osc2.connect(overGain);
      overGain.connect(filt);
      filt.connect(g);
      g.connect(panner);
      if (this.delayNode) g.connect(this.delayNode);
      osc1.start(when);
      osc2.start(when);
      osc1.stop(when + 0.34);
      osc2.stop(when + 0.34);
    } else {
      // Warm Rhodes / Tropical Chord Pad
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, when);
      filt.frequency.setValueAtTime(1800, when);
      g.gain.setValueAtTime(0.001, when);
      g.gain.linearRampToValueAtTime(vol * 0.65, when + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.36);
      osc.connect(filt);
      filt.connect(g);
      g.connect(panner);
      if (this.delayNode) g.connect(this.delayNode);
      osc.start(when);
      osc.stop(when + 0.38);
    }
  }

  public playSfx(ev: SoundEvent['type']): void {
    if (!this.ctx || !this.sfxGain || this.audioStyle === 'off' || !this.sfxEnabled) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    const tone = (
      type: OscillatorType,
      f1: number,
      f2: number,
      dur: number,
      vol = 0.22,
      delay = 0
    ) => {
      if (!this.ctx || !this.sfxGain) return;
      const t = now + delay;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f1, t);
      if (f2 !== f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    };

    switch (ev) {
      case 'jump':
        tone('triangle', 220, 540, 0.14, 0.22);
        break;
      case 'pogo':
        tone('sawtooth', 160, 760, 0.28, 0.22);
        tone('triangle', 320, 980, 0.24, 0.16, 0.04);
        break;
      case 'step':
        tone('sine', 135, 72, 0.045, 0.08);
        break;
      case 'step_belly':
        tone('sine', 95, 58, 0.09, 0.12);
        break;
      case 'coin':
        tone('triangle', 988, 988, 0.09, 0.24, 0);
        tone('triangle', 1318, 1318, 0.24, 0.26, 0.075);
        tone('sine', 1976, 1976, 0.18, 0.12, 0.09);
        break;
      case 'pickup':
        tone('triangle', 440, 660, 0.1, 0.2, 0);
        tone('triangle', 660, 880, 0.14, 0.2, 0.07);
        break;
      case 'drop':
        tone('triangle', 340, 170, 0.12, 0.18);
        break;
      case 'reveal':
        tone('sine', 523, 784, 0.1, 0.2, 0);
        tone('sine', 784, 1046, 0.16, 0.22, 0.08);
        tone('sine', 1046, 1568, 0.2, 0.18, 0.16);
        break;
      case 'puzzle':
        [523, 659, 784, 1046].forEach((f, idx) => tone('triangle', f, f, 0.16, 0.22, idx * 0.07));
        break;
      case 'splash': {
        const bubbleBuf = this.pcmBuffers.get(11); // ST-06:BUBBLE!
        if (bubbleBuf) {
          const src = this.ctx.createBufferSource();
          src.buffer = bubbleBuf;
          src.playbackRate.value = 1.2;
          const g = this.ctx.createGain();
          g.gain.setValueAtTime(0.32, now);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
          src.connect(g);
          g.connect(this.sfxGain);
          src.start(now);
        } else {
          tone('sine', 380, 140, 0.16, 0.18);
        }
        break;
      }
      case 'explosion':
      case 'ghost': {
        // Play the ACTUAL extracted Amiga ST-06:THUNDER sample + deep sub boom!
        const thunder = this.pcmBuffers.get(10);
        if (thunder) {
          const src = this.ctx.createBufferSource();
          src.buffer = thunder;
          src.playbackRate.value = ev === 'explosion' ? 0.72 : 1.05;
          const g = this.ctx.createGain();
          g.gain.setValueAtTime(0.65, now);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
          src.connect(g);
          g.connect(this.sfxGain);
          src.start(now);
        }
        tone('sawtooth', 110, 32, 0.5, 0.3);
        break;
      }
      case 'teleport':
        for (let i = 0; i < 8; i++) {
          tone('sine', 360 + i * 150, 520 + i * 170, 0.14, 0.15, i * 0.06);
        }
        break;
      case 'wasp':
        tone('sawtooth', 260, 180, 0.28, 0.2);
        tone('sawtooth', 290, 210, 0.28, 0.15, 0.04);
        break;
      case 'fire':
        tone('sawtooth', 200, 90, 0.24, 0.22);
        break;
      case 'hurt':
        tone('sawtooth', 320, 110, 0.22, 0.26);
        tone('triangle', 220, 85, 0.25, 0.2, 0.06);
        break;
      case 'die':
        [440, 392, 349, 294, 220].forEach((f, idx) => tone('sawtooth', f, f * 0.92, 0.22, 0.22, idx * 0.14));
        break;
      case 'start':
        [523, 659, 784, 1046, 1318].forEach((f, idx) => tone('triangle', f, f, 0.16, 0.2, idx * 0.06));
        break;
      case 'victory':
        [523, 659, 784, 1046, 988, 1046, 1318, 1568].forEach((f, idx) =>
          tone('triangle', f, f, 0.24, 0.24, idx * 0.1)
        );
        break;
      case 'scroll':
        tone('sine', 620, 840, 0.09, 0.14);
        break;
    }
  }
}
