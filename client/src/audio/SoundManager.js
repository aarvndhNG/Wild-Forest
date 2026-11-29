/**
 * Procedural Web Audio synthesizer for vehicle engines, horns, bells,
 * gathering impacts, and survival cues (zero external audio asset files).
 */
export class SoundManager {
  constructor() {
    this.ctx = null;
    this.masterVolume = 0.7;
    this.sfxVolume = 0.8;
    this.engineOsc = null;
    this.engineGain = null;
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
  }

  setVolumes({ master, sfx }) {
    if (typeof master === 'number') this.masterVolume = master;
    if (typeof sfx === 'number') this.sfxVolume = sfx;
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
    if (surface === 'water') this.playTone(185, 0.09, 'sine', 0.06);
    else if (surface === 'snow') this.playTone(320, 0.05, 'triangle', 0.04);
    else if (surface === 'beach') this.playTone(140, 0.05, 'sine', 0.04);
    else this.playTone(115, 0.04, 'triangle', 0.05);
  }

  playThrow() {
    this.init();
    this.playTone(420, 0.12, 'sine', 0.1);
  }
}
