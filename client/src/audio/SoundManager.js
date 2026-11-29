/**
 * Procedural Web Audio synthesizer for vehicle engines, horns, ambient wind/water/forest loops,
 * gentle procedural music, footstep variation, UI clicks, chat chimes, and survival cues.
 */
export class SoundManager {
  constructor() {
    this.ctx = null;
    this.masterVolume = 0.7;
    this.sfxVolume = 0.8;
    this.musicVolume = 0.45;
    this.musicEnabled = true;
    this.chatVolume = 0.7;

    this.engineOsc = null;
    this.engineGain = null;
    this.ambientFilter = null;
    this.ambientGain = null;
    this.musicTimer = 2.0;
    this.musicStep = 0;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 55;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 240;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;

    this.engineOsc.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(this.ctx.destination);
    this.engineOsc.start();

    // Ambient wind/water/forest pink-noise loop
    const bufLen = this.ctx.sampleRate * 2;
    const noiseBuf = this.ctx.createBuffer(1, bufLen, this.ctx.sampleRate);
    const out = noiseBuf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufLen; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + w * 0.029;
      b1 = 0.985 * b1 + w * 0.032;
      b2 = 0.950 * b2 + w * 0.048;
      out[i] = (b0 + b1 + b2 + w * 0.04) * 0.35;
    }
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    this.ambientFilter = this.ctx.createBiquadFilter();
    this.ambientFilter.type = 'bandpass';
    this.ambientFilter.frequency.value = 340;
    this.ambientFilter.Q.value = 0.8;

    this.ambientGain = this.ctx.createGain();
    this.ambientGain.gain.value = 0;

    noiseSrc.connect(this.ambientFilter);
    this.ambientFilter.connect(this.ambientGain);
    this.ambientGain.connect(this.ctx.destination);
    noiseSrc.start();
  }

  setVolumes({ master, sfx, music, musicEnabled, chat }) {
    if (typeof master === 'number') this.masterVolume = master;
    if (typeof sfx === 'number') this.sfxVolume = sfx;
    if (typeof music === 'number') this.musicVolume = music;
    if (typeof musicEnabled === 'boolean') this.musicEnabled = musicEnabled;
    if (typeof chat === 'number') this.chatVolume = chat;
  }

  updateAmbient(biome = 'forest', weather = 'clear') {
    if (!this.ctx || !this.ambientFilter || !this.ambientGain) return;
    let freq = 320;
    let baseVol = 0.025;
    if (biome === 'beach') {
      freq = 460;
      baseVol = 0.045;
    } else if (biome === 'mountain' || biome === 'snow') {
      freq = 620;
      baseVol = 0.04;
    }
    if (weather === 'rain') {
      freq = 950;
      baseVol = 0.06;
    } else if (weather === 'storm') {
      freq = 1250;
      baseVol = 0.09;
    }
    this.ambientFilter.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.4);
    this.ambientGain.gain.setTargetAtTime(baseVol * this.masterVolume * this.sfxVolume, this.ctx.currentTime, 0.4);
  }

  updateMusic(dt, isNight) {
    if (!this.ctx || !this.musicEnabled || this.musicVolume <= 0.01) return;
    this.musicTimer -= dt;
    if (this.musicTimer > 0) return;
    this.musicTimer = 2.4 + Math.random() * 1.6;
    const scale = isNight ? [220, 261.6, 293.7, 329.6, 392] : [261.6, 293.7, 329.6, 392, 440, 523.3];
    const freq = scale[this.musicStep % scale.length];
    this.musicStep += 1 + Math.floor(Math.random() * 2);
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    const vol = 0.045 * this.masterVolume * this.musicVolume;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 2.6);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 2.7);
  }

  updateEngine(vehicleType, speedRatio, active) {
    if (!this.ctx || !this.engineOsc || !this.engineGain) return;
    if (!active || vehicleType === 'bicycle') {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      return;
    }
    const baseFreq = vehicleType === 'boat' ? 48 : 65;
    const freq = baseFreq + Math.min(1.4, Math.abs(speedRatio)) * (vehicleType === 'boat' ? 85 : 130);
    const vol = (0.03 + Math.min(1, Math.abs(speedRatio)) * 0.04) * this.masterVolume * this.sfxVolume;
    this.engineOsc.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.05);
    this.engineGain.gain.setTargetAtTime(vol, this.ctx.currentTime, 0.05);
  }

  playTone(freq, duration = 0.15, type = 'sine', gainVal = 0.14) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(gainVal * this.masterVolume * this.sfxVolume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playUiClick() {
    this.init();
    this.playTone(680, 0.045, 'sine', 0.06);
  }

  playChatChime() {
    if (!this.ctx || this.chatVolume <= 0.01) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(784, now);
    gain.gain.setValueAtTime(0.07 * this.masterVolume * this.chatVolume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playHorn(vehicleType) {
    this.init();
    if (vehicleType === 'bicycle') {
      this.playTone(1320, 0.12, 'sine', 0.16);
      setTimeout(() => this.playTone(1568, 0.18, 'sine', 0.14), 90);
    } else if (vehicleType === 'boat') {
      this.playTone(145, 0.45, 'sawtooth', 0.18);
      this.playTone(182, 0.45, 'sawtooth', 0.12);
    } else {
      this.playTone(340, 0.22, 'square', 0.12);
      this.playTone(425, 0.22, 'square', 0.1);
    }
  }

  playHit(kind = 'wood') {
    this.init();
    if (kind === 'rock') this.playTone(520, 0.09, 'triangle', 0.14);
    else if (kind === 'meat') this.playTone(160, 0.11, 'square', 0.12);
    else this.playTone(210, 0.1, 'triangle', 0.15);
  }

  playFootstep(surface = 'forest') {
    if (!this.ctx) return;
    const pitchJitter = 0.88 + Math.random() * 0.26;
    const volJitter = 0.85 + Math.random() * 0.3;
    if (surface === 'water') this.playTone(185 * pitchJitter, 0.09, 'sine', 0.06 * volJitter);
    else if (surface === 'snow') this.playTone(320 * pitchJitter, 0.05, 'triangle', 0.04 * volJitter);
    else if (surface === 'beach') this.playTone(140 * pitchJitter, 0.05, 'sine', 0.04 * volJitter);
    else this.playTone(115 * pitchJitter, 0.04, 'triangle', 0.05 * volJitter);
  }

  playThrow() {
    this.init();
    this.playTone(420, 0.12, 'sine', 0.1);
  }
}
