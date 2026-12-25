import type { LineMode } from './transit';

let ctx: AudioContext | null = null;

function ensureCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx) {
    try {
      ctx = new Ctor();
    } catch {
      return null;
    }
  }
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

function tone(freq: number, startOffset: number, duration: number, type: OscillatorType = 'sine', gainPeak = 0.08) {
  const c = ensureCtx();
  if (!c) return;
  const now = c.currentTime + startOffset;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(c.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function filteredTone(
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType,
  cutoff: number,
  gainPeak: number,
  attack = 0.02,
) {
  const c = ensureCtx();
  if (!c) return;
  const now = c.currentTime + startOffset;
  const osc = c.createOscillator();
  const filter = c.createBiquadFilter();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cutoff, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainPeak), now + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(filter);
  filter.connect(gain);
  gain.connect(c.destination);
  osc.start(now);
  osc.stop(now + duration + 0.03);
}

export function playTapBeep(ok: boolean) {
  if (ok) {
    tone(1174.66, 0, 0.09, 'sine', 0.09);
    tone(1567.98, 0.08, 0.14, 'sine', 0.09);
  } else {
    tone(330, 0, 0.12, 'triangle', 0.09);
    tone(247, 0.12, 0.18, 'triangle', 0.09);
  }
}

export function playTicketChime() {
  tone(659.25, 0, 0.1, 'sine', 0.07);
  tone(880, 0.08, 0.1, 'sine', 0.07);
  tone(1318.51, 0.16, 0.18, 'sine', 0.08);
}

export function playTrainBell() {
  tone(523.25, 0, 0.22, 'triangle', 0.07);
  tone(659.25, 0.18, 0.24, 'triangle', 0.07);
  tone(783.99, 0.36, 0.36, 'triangle', 0.08);
}

export function playArrivalChime(kind: 'next' | 'approach' | 'arrive' | 'transfer') {
  if (kind === 'next') {
    // subtle warm 2-note cabin chime for intermediate stops
    tone(587.33, 0, 0.16, 'sine', 0.036);
    tone(739.99, 0.14, 0.24, 'sine', 0.032);
    return;
  }
  if (kind === 'approach') {
    // warm ascending transit PA bell chord
    tone(659.25, 0, 0.24, 'sine', 0.058);
    tone(830.61, 0.17, 0.28, 'sine', 0.062);
    tone(987.77, 0.34, 0.42, 'sine', 0.052);
    return;
  }
  if (kind === 'transfer') {
    // distinct 4-note hub transfer fanfare
    tone(587.33, 0, 0.16, 'sine', 0.055);
    tone(783.99, 0.14, 0.16, 'sine', 0.06);
    tone(987.77, 0.28, 0.18, 'sine', 0.062);
    tone(1174.66, 0.43, 0.42, 'triangle', 0.056);
    return;
  }
  // crisp final destination arrival bell
  tone(783.99, 0, 0.18, 'sine', 0.068);
  tone(987.77, 0.15, 0.2, 'sine', 0.068);
  tone(1174.66, 0.3, 0.24, 'sine', 0.072);
  tone(1567.98, 0.44, 0.48, 'sine', 0.052);
}

export function playDoorCloseChime() {
  // classic rhythmic 3-beep transit door warning
  for (let i = 0; i < 3; i++) {
    const off = i * 0.24;
    tone(1046.5, off, 0.11, 'triangle', 0.042);
    tone(1318.51, off, 0.09, 'sine', 0.022);
  }
}

export function playCrossingBell(volume = 0.05) {
  tone(1396.91, 0, 0.14, 'sine', volume);
  tone(2093, 0, 0.08, 'sine', volume * 0.45);
}

export function playVehicleHorn(mode: LineMode, volume = 0.045, doubleBeep = false) {
  const v = Math.max(0.004, Math.min(0.11, volume));
  if (mode === 'tram') {
    // classic electric tram bell + mellow twin brass horn
    const ring = (off: number) => {
      tone(987.77, off, 0.18, 'sine', v * 0.72);
      tone(1479.98, off, 0.14, 'sine', v * 0.36);
      filteredTone(440, off + 0.02, 0.24, 'triangle', 980, v * 0.42, 0.025);
    };
    ring(0);
    if (doubleBeep) ring(0.22);
    return;
  }

  if (mode === 'train') {
    // deep commuter rail dual/triple air horn
    filteredTone(277.18, 0, 0.56, 'sawtooth', 880, v * 0.55, 0.05);
    filteredTone(349.23, 0, 0.56, 'sawtooth', 980, v * 0.48, 0.05);
    filteredTone(440.0, 0, 0.52, 'triangle', 1050, v * 0.32, 0.06);
    if (doubleBeep) {
      filteredTone(277.18, 0.64, 0.38, 'sawtooth', 880, v * 0.5, 0.04);
      filteredTone(349.23, 0.64, 0.38, 'sawtooth', 980, v * 0.42, 0.04);
    }
    return;
  }

  if (mode === 'mrt' || mode === 'lrt') {
    filteredTone(523.25, 0, 0.24, 'triangle', 1300, v * 0.5, 0.025);
    filteredTone(659.25, 0, 0.24, 'triangle', 1400, v * 0.42, 0.025);
    return;
  }

  // city bus & angkot twin-tone klakson ("tin-tin!")
  const f1 = mode === 'angkot' ? 466.16 : 369.99;
  const f2 = mode === 'angkot' ? 587.33 : 466.16;
  const dur = doubleBeep ? 0.14 : 0.28;
  const blast = (off: number, d: number) => {
    filteredTone(f1, off, d, 'sawtooth', 1150, v * 0.48, 0.015);
    filteredTone(f2, off, d, 'sawtooth', 1250, v * 0.42, 0.015);
  };
  blast(0, dur);
  if (doubleBeep) blast(0.18, 0.2);
}

// ---------- continuous spatial ambient beds (tram/engine hum + station NPC chatter) ----------

interface AmbientNodes {
  noiseSrc: AudioBufferSourceNode;
  rumbleGain: GainNode;
  motorOsc1: OscillatorNode;
  motorOsc2: OscillatorNode;
  motorFilter: BiquadFilterNode;
  motorGain: GainNode;
  dieselOsc: OscillatorNode;
  dieselGain: GainNode;
  chatterGain: GainNode;
}

let ambient: AmbientNodes | null = null;
let murmurCooldown = 0.6;

function ensureAmbientNodes(): AmbientNodes | null {
  const c = ensureCtx();
  if (!c) return null;
  if (ambient) return ambient;

  // 2.5s brown-pink noise loop for rolling wheel/track rumble & distant crowd murmur
  const sampleRate = c.sampleRate;
  const len = Math.floor(sampleRate * 2.5);
  const buf = c.createBuffer(1, len, sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.045 * white) / 1.045;
    data[i] = Math.max(-1, Math.min(1, last * 3.4));
  }
  const noiseSrc = c.createBufferSource();
  noiseSrc.buffer = buf;
  noiseSrc.loop = true;

  // 1. Wheel-on-rail / road rolling rumble
  const rumbleFilter = c.createBiquadFilter();
  rumbleFilter.type = 'bandpass';
  rumbleFilter.frequency.value = 115;
  rumbleFilter.Q.value = 0.9;
  const rumbleGain = c.createGain();
  rumbleGain.gain.value = 0.0001;
  noiseSrc.connect(rumbleFilter);
  rumbleFilter.connect(rumbleGain);
  rumbleGain.connect(c.destination);

  // 2. Electric tram / rail traction motor hum (harmonic 3:2 fifth through warm lowpass)
  const motorOsc1 = c.createOscillator();
  const motorOsc2 = c.createOscillator();
  motorOsc1.type = 'triangle';
  motorOsc2.type = 'sawtooth';
  motorOsc1.frequency.value = 78;
  motorOsc2.frequency.value = 117;
  const motorFilter = c.createBiquadFilter();
  motorFilter.type = 'lowpass';
  motorFilter.frequency.value = 240;
  const motorGain = c.createGain();
  motorGain.gain.value = 0.0001;
  motorOsc1.connect(motorFilter);
  motorOsc2.connect(motorFilter);
  motorFilter.connect(motorGain);
  motorGain.connect(c.destination);

  // 3. Diesel bus / angkot low engine purr
  const dieselOsc = c.createOscillator();
  dieselOsc.type = 'sawtooth';
  dieselOsc.frequency.value = 54;
  const dieselFilter = c.createBiquadFilter();
  dieselFilter.type = 'lowpass';
  dieselFilter.frequency.value = 140;
  const dieselGain = c.createGain();
  dieselGain.gain.value = 0.0001;
  dieselOsc.connect(dieselFilter);
  dieselFilter.connect(dieselGain);
  dieselGain.connect(c.destination);

  // 4. Distant NPC crowd murmur bed (dual vocal formant bandpass over soft noise)
  const chatterFilterA = c.createBiquadFilter();
  chatterFilterA.type = 'bandpass';
  chatterFilterA.frequency.value = 420;
  chatterFilterA.Q.value = 2.2;
  const chatterFilterB = c.createBiquadFilter();
  chatterFilterB.type = 'bandpass';
  chatterFilterB.frequency.value = 920;
  chatterFilterB.Q.value = 2.6;
  const chatterGain = c.createGain();
  chatterGain.gain.value = 0.0001;
  noiseSrc.connect(chatterFilterA);
  noiseSrc.connect(chatterFilterB);
  chatterFilterA.connect(chatterGain);
  chatterFilterB.connect(chatterGain);
  chatterGain.connect(c.destination);

  noiseSrc.start();
  motorOsc1.start();
  motorOsc2.start();
  dieselOsc.start();

  ambient = {
    noiseSrc,
    rumbleGain,
    motorOsc1,
    motorOsc2,
    motorFilter,
    motorGain,
    dieselOsc,
    dieselGain,
    chatterGain,
  };
  return ambient;
}

function triggerNpcMurmur(intensity: number) {
  const c = ensureCtx();
  if (!c) return;
  const syllables = 1 + Math.floor(Math.random() * 3);
  const voicePitch = 118 + Math.random() * 125;
  const formant = 540 + Math.random() * 640;
  let offset = 0;

  for (let i = 0; i < syllables; i++) {
    const dur = 0.075 + Math.random() * 0.095;
    const now = c.currentTime + offset;
    const osc = c.createOscillator();
    const filter = c.createBiquadFilter();
    const gain = c.createGain();

    osc.type = 'sawtooth';
    const fStart = voicePitch * (0.94 + Math.random() * 0.14);
    const fEnd = fStart * (0.88 + Math.random() * 0.22);
    osc.frequency.setValueAtTime(fStart, now);
    osc.frequency.linearRampToValueAtTime(fEnd, now + dur);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(formant * (0.85 + Math.random() * 0.3), now);
    filter.Q.value = 3.8;

    const peak = Math.min(0.016, (0.0045 + Math.random() * 0.0065) * intensity);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    offset += dur + 0.03 + Math.random() * 0.06;
  }
}

export interface AmbientAudioState {
  active: boolean;
  dt: number;
  /** 0..1 proximity/motion strength for tram & rail traction motor hum */
  tramHum: number;
  /** 0..1 rolling rail/road rumble */
  wheelRumble: number;
  /** pitch multiplier (~0.85 idle, ~1.18 cruising) */
  motorPitch: number;
  /** 0..1 bus/angkot diesel engine purr */
  dieselPurr: number;
  /** 0..1 NPC chatter intensity near stations & sidewalks */
  stationChatter: number;
}

export function updateAmbientAudio(state: AmbientAudioState) {
  if (!state.active && !ambient) return;
  const nodes = state.active ? ensureAmbientNodes() : ambient;
  if (!nodes || !ctx) return;

  const now = ctx.currentTime;
  const tau = 0.14;

  if (!state.active) {
    nodes.rumbleGain.gain.setTargetAtTime(0.0001, now, 0.1);
    nodes.motorGain.gain.setTargetAtTime(0.0001, now, 0.1);
    nodes.dieselGain.gain.setTargetAtTime(0.0001, now, 0.1);
    nodes.chatterGain.gain.setTargetAtTime(0.0001, now, 0.1);
    return;
  }

  const baseFreq = 76 * state.motorPitch;
  nodes.motorOsc1.frequency.setTargetAtTime(baseFreq, now, 0.12);
  nodes.motorOsc2.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.12);
  nodes.motorFilter.frequency.setTargetAtTime(190 + state.motorPitch * 95, now, 0.12);

  nodes.motorGain.gain.setTargetAtTime(0.0001 + state.tramHum * 0.026, now, tau);
  nodes.rumbleGain.gain.setTargetAtTime(0.0001 + state.wheelRumble * 0.042, now, tau);
  nodes.dieselGain.gain.setTargetAtTime(0.0001 + state.dieselPurr * 0.018, now, tau);
  nodes.chatterGain.gain.setTargetAtTime(0.0001 + state.stationChatter * 0.024, now, 0.22);

  if (state.stationChatter > 0.08) {
    murmurCooldown -= state.dt;
    if (murmurCooldown <= 0) {
      triggerNpcMurmur(state.stationChatter);
      murmurCooldown = Math.max(0.24, (0.95 - state.stationChatter * 0.52) * (0.65 + Math.random() * 0.7));
    }
  }
}

export function disposeAmbientAudio() {
  if (!ambient) return;
  try {
    ambient.noiseSrc.stop();
    ambient.motorOsc1.stop();
    ambient.motorOsc2.stop();
    ambient.dieselOsc.stop();
    ambient.noiseSrc.disconnect();
    ambient.motorOsc1.disconnect();
    ambient.motorOsc2.disconnect();
    ambient.dieselOsc.disconnect();
    ambient.rumbleGain.disconnect();
    ambient.motorGain.disconnect();
    ambient.dieselGain.disconnect();
    ambient.chatterGain.disconnect();
  } catch {
    /* ignore teardown errors on closed context */
  }
  ambient = null;
}
