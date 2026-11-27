import type { GameEvent } from '../types/contracts.ts';
import { clamp } from '../utils/math.ts';

export interface AudioGraphStatus {
  readonly initialized: boolean;
  readonly state: AudioContextState | 'uninitialized';
  readonly activeVoices: number;
  readonly monitorMuted: boolean;
  readonly captureAudio: boolean;
  readonly sampleRate: number | null;
}

export class WebAudioEngine {
  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private monitorGain: GainNode | null = null;
  private captureGain: GainNode | null = null;
  private captureDest: MediaStreamAudioDestinationNode | null = null;
  private keepAliveSource: AudioBufferSourceNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private activeVoices = 0;
  private readonly maxVoices = 20;
  private monitorMuted = false;
  private monitorVolume = 0.65;
  private captureAudio = true;
  private lastPlayedSequence = 0;

  async unlockFromUserGesture(): Promise<boolean> {
    if (typeof AudioContext === 'undefined') {
      return false;
    }

    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.buildGraph(this.ctx);
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    return this.ctx.state === 'running';
  }

  private buildGraph(ctx: AudioContext): void {
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.72;

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -12;
    this.compressor.knee.value = 6;
    this.compressor.ratio.value = 10;
    this.compressor.attack.value = 0.002;
    this.compressor.release.value = 0.12;

    this.monitorGain = ctx.createGain();
    this.monitorGain.gain.value = this.monitorMuted ? 0 : this.monitorVolume;

    this.captureGain = ctx.createGain();
    this.captureGain.gain.value = this.captureAudio ? 0.85 : 0;

    this.captureDest = ctx.createMediaStreamDestination();

    this.sfxBus.connect(this.compressor);
    this.compressor.connect(this.monitorGain);
    this.compressor.connect(this.captureGain);

    this.monitorGain.connect(ctx.destination);
    this.captureGain.connect(this.captureDest);

    // Pre-generate 0.5s white noise buffer once
    const len = Math.max(1, Math.floor(ctx.sampleRate * 0.5));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;

    // Continuous sub-audible (-86 dBFS) keep-alive signal so MediaStreamAudioDestinationNode
    // always emits active audio packets from t=0 (prevents Chrome MP4 muxer from omitting soun track)
    const silentLen = Math.max(1, Math.floor(ctx.sampleRate * 0.25));
    const silentBuf = ctx.createBuffer(1, silentLen, ctx.sampleRate);
    const silentData = silentBuf.getChannelData(0);
    for (let i = 0; i < silentLen; i++) {
      silentData[i] = Math.sin((i / ctx.sampleRate) * Math.PI * 2 * 30) * 5e-5;
    }
    const keepAlive = ctx.createBufferSource();
    keepAlive.buffer = silentBuf;
    keepAlive.loop = true;
    keepAlive.connect(this.captureGain);
    keepAlive.start();
    this.keepAliveSource = keepAlive;
  }

  setMonitorSettings(muted: boolean, volume: number): void {
    this.monitorMuted = muted;
    this.monitorVolume = clamp(volume, 0, 1);
    if (this.monitorGain && this.ctx) {
      const target = this.monitorMuted ? 0 : this.monitorVolume;
      this.monitorGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
    }
  }

  setCaptureAudio(enabled: boolean): void {
    this.captureAudio = enabled;
    if (this.captureGain && this.ctx) {
      this.captureGain.gain.setTargetAtTime(enabled ? 0.85 : 0, this.ctx.currentTime, 0.015);
    }
  }

  getCaptureAudioStream(): MediaStream | null {
    return this.captureDest ? this.captureDest.stream : null;
  }

  resetMatchSequence(): void {
    this.lastPlayedSequence = 0;
  }

  getStatus(): AudioGraphStatus {
    return {
      initialized: this.ctx !== null,
      state: this.ctx ? this.ctx.state : 'uninitialized',
      activeVoices: this.activeVoices,
      monitorMuted: this.monitorMuted,
      captureAudio: this.captureAudio,
      sampleRate: this.ctx ? this.ctx.sampleRate : null,
    };
  }

  processEvents(events: readonly GameEvent[]): void {
    if (!this.ctx || !this.sfxBus || this.ctx.state !== 'running') {
      return;
    }

    const now = this.ctx.currentTime;
    for (const ev of events) {
      if (ev.sequence <= this.lastPlayedSequence) continue;
      this.lastPlayedSequence = ev.sequence;

      switch (ev.type) {
        case 'body_hit':
          this.playBodyHit(now, ev.combo, ev.strong);
          break;
        case 'weapon_clash':
          this.playWeaponClash(now);
          break;
        case 'orb_collected':
          this.playOrbCollected(now, ev.orbType === 'heal');
          break;
        case 'rage_entered':
          this.playRage(now);
          break;
        case 'pressure_started':
          this.playPressureCue(now, ev.phase === 'sudden-death');
          break;
        case 'final_hit':
          this.playFinalImpact(now, ev.outcome.reason === 'ko');
          break;
        case 'match_finished':
          this.playVictoryMotif(now, ev.outcome.winner !== null);
          break;
        default:
          break;
      }
    }
  }

  private canAllocateVoice(priority: 'high' | 'normal'): boolean {
    if (priority === 'high') {
      return this.activeVoices < this.maxVoices + 4;
    }
    return this.activeVoices < this.maxVoices;
  }

  private trackNodeCleanup(node: AudioScheduledSourceNode, extraNodes: AudioNode[] = []): void {
    this.activeVoices += 1;
    node.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      try {
        node.disconnect();
        for (const extra of extraNodes) {
          extra.disconnect();
        }
      } catch {
        // Ignore already-disconnected errors
      }
    };
  }

  private playBodyHit(now: number, combo: number, strong: boolean): void {
    if (!this.ctx || !this.sfxBus || !this.canAllocateVoice('normal')) return;

    const pitchScale = Math.pow(2, Math.min(Math.max(0, combo - 1), 6) / 12);

    // Low punch oscillator
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const baseFreq = (strong ? 165 : 140) * pitchScale;
    osc.frequency.setValueAtTime(baseFreq * 1.35, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.11);

    const amp = strong ? 0.36 : 0.25;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(amp, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

    osc.connect(gain);
    gain.connect(this.sfxBus);
    this.trackNodeCleanup(osc, [gain]);
    osc.start(now);
    osc.stop(now + 0.14);

    // Crisp transient pop + noise burst
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400 * pitchScale, now);
      filter.Q.value = 1.6;

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(strong ? 0.24 : 0.16, now);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.sfxBus);
      this.trackNodeCleanup(src, [filter, nGain]);
      src.start(now);
      src.stop(now + 0.08);
    }
  }

  private playWeaponClash(now: number): void {
    if (!this.ctx || !this.sfxBus || !this.canAllocateVoice('normal')) return;

    const freqs = [1180, 1735, 2590];
    for (let i = 0; i < freqs.length; i++) {
      const f = freqs[i];
      if (!f) continue;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.88, now + 0.09);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.09 / (i + 1), now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

      osc.connect(gain);
      gain.connect(this.sfxBus);
      this.trackNodeCleanup(osc, [gain]);
      osc.start(now);
      osc.stop(now + 0.12);
    }
  }

  private playOrbCollected(now: number, isHeal: boolean): void {
    if (!this.ctx || !this.sfxBus || !this.canAllocateVoice('normal')) return;
    const notes = isHeal ? [523.25, 659.25, 783.99] : [587.33, 880, 1174.66];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.sfxBus) return;
      const start = now + idx * 0.055;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.14, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);

      osc.connect(gain);
      gain.connect(this.sfxBus);
      this.trackNodeCleanup(osc, [gain]);
      osc.start(start);
      osc.stop(start + 0.17);
    });
  }

  private playRage(now: number): void {
    if (!this.ctx || !this.sfxBus || !this.canAllocateVoice('high')) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.28);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(700, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBus);
    this.trackNodeCleanup(osc, [filter, gain]);
    osc.start(now);
    osc.stop(now + 0.35);
  }

  private playPressureCue(now: number, suddenDeath: boolean): void {
    if (!this.ctx || !this.sfxBus || !this.canAllocateVoice('normal')) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(suddenDeath ? 290 : 220, now);
    osc.frequency.linearRampToValueAtTime(suddenDeath ? 440 : 260, now + 0.2);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.12, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

    osc.connect(gain);
    gain.connect(this.sfxBus);
    this.trackNodeCleanup(osc, [gain]);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  private playFinalImpact(now: number, isKo: boolean): void {
    if (!this.ctx || !this.sfxBus || !this.canAllocateVoice('high')) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isKo ? 180 : 260, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.45);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.42, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);

    osc.connect(gain);
    gain.connect(this.sfxBus);
    this.trackNodeCleanup(osc, [gain]);
    osc.start(now);
    osc.stop(now + 0.52);
  }

  private playVictoryMotif(now: number, hasWinner: boolean): void {
    if (!this.ctx || !this.sfxBus || !this.canAllocateVoice('high')) return;
    const motif = hasWinner ? [392.0, 493.88, 587.33, 783.99] : [392.0, 440.0, 392.0];
    motif.forEach((freq, idx) => {
      if (!this.ctx || !this.sfxBus) return;
      const start = now + idx * 0.095;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.16, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.28);

      osc.connect(gain);
      gain.connect(this.sfxBus);
      this.trackNodeCleanup(osc, [gain]);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }

  async dispose(): Promise<void> {
    if (this.keepAliveSource) {
      try {
        this.keepAliveSource.stop();
        this.keepAliveSource.disconnect();
      } catch {
        // Ignore
      }
      this.keepAliveSource = null;
    }
    if (this.ctx) {
      try {
        this.sfxBus?.disconnect();
        this.compressor?.disconnect();
        this.monitorGain?.disconnect();
        this.captureGain?.disconnect();
        this.captureDest?.disconnect();
        await this.ctx.close();
      } catch {
        // Ignore disposal errors
      }
      this.ctx = null;
    }
    this.sfxBus = null;
    this.compressor = null;
    this.monitorGain = null;
    this.captureGain = null;
    this.captureDest = null;
    this.noiseBuffer = null;
    this.activeVoices = 0;
  }
}
