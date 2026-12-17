import { TIP_PHYSICS } from '../core/equipment';
import { HallThemeId, PhysicsEvent, TipHardness, Vec3 } from '../core/types';

/**
 * Zero-asset-bloat Physical Modal WebAudio Acoustic Synthesizer.
 * Synthesizes phenolic resin sphere modal collisions, hardness-linked cue-tip strikes,
 * miscue chalk screech, viscoelastic rubber rail thuds, pocket jaw rattles,
 * leather gully drops, and room convolution reverb.
 */
export class BilliardAcousticSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  public enabled = true;
  public masterVolume = 0.78;
  private currentHall: HallThemeId = 'crucible_arena';

  public unlock(): void {
    if (!this.enabled) return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createWhiteNoiseBuffer(1.2);

      this.reverbNode = this.ctx.createConvolver();
      this.reverbGain = this.ctx.createGain();
      this.reverbGain.gain.value = 0.18;
      this.reverbNode.buffer = this.buildRoomImpulse(this.currentHall);
      this.reverbNode.connect(this.reverbGain);
      this.reverbGain.connect(this.masterGain);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.02);
    }
  }

  public setHallAcoustics(theme: HallThemeId): void {
    this.currentHall = theme;
    if (this.ctx && this.reverbNode && this.reverbGain) {
      this.reverbNode.buffer = this.buildRoomImpulse(theme);
      this.reverbGain.gain.value =
        theme === 'crucible_arena' ? 0.22 : theme === 'classic_club' ? 0.16 : 0.11;
    }
  }

  public playEvents(
    events: PhysicsEvent[],
    cameraPos: Vec3,
    cameraRight: Vec3,
    tipHardness: TipHardness
  ): void {
    if (!this.enabled || events.length === 0) return;
    this.unlock();
    if (!this.ctx || !this.masterGain) return;

    // Limit max simultaneous bursts in a single frame (e.g. 15-ball break) to prevent clipping
    const sorted =
      events.length > 8
        ? [...events].sort((a, b) => b.impulseSpeed - a.impulseSpeed).slice(0, 8)
        : events;

    sorted.forEach((ev, idx) => {
      const pan = this.computeStereoPan(ev.pos, cameraPos, cameraRight);
      const staggerSec = idx * 0.0025;

      switch (ev.type) {
        case 'cue_strike':
          this.synthCueTipImpact(ev.impulseSpeed, tipHardness, pan, staggerSec);
          break;
        case 'miscue':
          this.synthMiscueScreech(ev.impulseSpeed, pan);
          break;
        case 'ball_ball':
          this.synthBallCollision(ev.impulseSpeed, pan, staggerSec);
          break;
        case 'ball_cushion':
          this.synthCushionThud(ev.impulseSpeed, false, pan, staggerSec);
          break;
        case 'ball_jaw':
          this.synthCushionThud(ev.impulseSpeed, true, pan, staggerSec);
          break;
        case 'ball_slate_bounce':
          this.synthSlateBounce(ev.impulseSpeed, pan, staggerSec);
          break;
        case 'ball_potted':
          this.synthPocketDrop(ev.impulseSpeed, pan, staggerSec);
          break;
      }
    });
  }

  public playChalkBrush(): void {
    if (!this.enabled) return;
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;

    const now = this.ctx.currentTime;
    for (let stroke = 0; stroke < 2; stroke++) {
      const t0 = now + stroke * 0.15;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1850 + stroke * 260, t0);
      bp.Q.value = 3.2;

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(0.11, t0 + 0.035);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.125);

      src.connect(bp);
      bp.connect(env);
      env.connect(this.masterGain);
      src.start(t0);
      src.stop(t0 + 0.14);
    }
  }

  private synthBallCollision(speedMs: number, pan: number, offsetSec: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const t0 = this.ctx.currentTime + offsetSec;
    const gainLevel = Math.min(0.92, Math.pow(Math.min(10, speedMs) / 5.2, 1.18) * 0.68 + 0.02);
    if (gainLevel < 0.022) return;

    const panner = this.createPanner(pan);

    // 1. Phenolic resin sphere vibrational modes (~2.42kHz, 4.35kHz, 6.95kHz)
    const modes = [
      { freq: 2380 + Math.min(260, speedMs * 35), amp: 0.58, decay: 0.032 },
      { freq: 4320 + Math.min(340, speedMs * 45), amp: 0.36, decay: 0.021 },
      { freq: 6880, amp: 0.2, decay: 0.013 },
    ];

    for (const m of modes) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(m.freq, t0);
      osc.frequency.exponentialRampToValueAtTime(m.freq * 0.94, t0 + m.decay);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(gainLevel * m.amp, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + m.decay);

      osc.connect(g);
      g.connect(panner);
      osc.start(t0);
      osc.stop(t0 + m.decay + 0.005);
    }

    // 2. Crisp 2.5ms Hertzian contact transient burst
    const click = this.ctx.createBufferSource();
    click.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 3400;
    hp.Q.value = 1.6;

    const cg = this.ctx.createGain();
    cg.gain.setValueAtTime(gainLevel * 0.85, t0);
    cg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.0065);

    click.connect(hp);
    hp.connect(cg);
    cg.connect(panner);
    click.start(t0);
    click.stop(t0 + 0.01);
  }

  private synthCueTipImpact(
    cueSpeedMs: number,
    hardness: TipHardness,
    pan: number,
    offsetSec: number
  ): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const t0 = this.ctx.currentTime + offsetSec;
    const brightness = TIP_PHYSICS[hardness].acousticBrightness;
    const amp = Math.min(0.85, Math.pow(Math.min(11, cueSpeedMs) / 6.0, 0.95) * 0.62 + 0.06);

    const panner = this.createPanner(pan);

    // Wood shaft / leather core punch
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const baseFreq = 260 + brightness * 390;
    osc.frequency.setValueAtTime(baseFreq * 1.45, t0);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.65, t0 + 0.036);

    const og = this.ctx.createGain();
    og.gain.setValueAtTime(amp * 0.72, t0);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.042);

    osc.connect(og);
    og.connect(panner);
    osc.start(t0);
    osc.stop(t0 + 0.048);

    // Tip snap transient (brighter for hard / phenolic break tips)
    const snap = this.ctx.createBufferSource();
    snap.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100 + brightness * 2900;
    bp.Q.value = 2.0;

    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(amp * (0.38 + brightness * 0.55), t0);
    sg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.014);

    snap.connect(bp);
    bp.connect(sg);
    sg.connect(panner);
    snap.start(t0);
    snap.stop(t0 + 0.02);
  }

  private synthMiscueScreech(speedMs: number, pan: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const t0 = this.ctx.currentTime;
    const panner = this.createPanner(pan);
    const amp = Math.min(0.7, 0.25 + speedMs * 0.08);

    // Slipping chalk/phenolic high-Q scrape
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1650, t0);
    osc.frequency.linearRampToValueAtTime(2450, t0 + 0.055);

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2100;
    bp.Q.value = 6.0;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(amp * 0.45, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.075);

    osc.connect(bp);
    bp.connect(g);
    g.connect(panner);
    osc.start(t0);
    osc.stop(t0 + 0.08);
  }

  private synthCushionThud(
    speedMs: number,
    isJaw: boolean,
    pan: number,
    offsetSec: number
  ): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const t0 = this.ctx.currentTime + offsetSec;
    const amp = Math.min(0.65, Math.pow(Math.min(8, speedMs) / 4.8, 1.1) * 0.45 + 0.015);
    if (amp < 0.018) return;

    const panner = this.createPanner(pan);

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const f0 = isJaw ? 215 : 138;
    osc.frequency.setValueAtTime(f0, t0);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.48, t0 + 0.055);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(amp, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + (isJaw ? 0.045 : 0.068));

    osc.connect(g);
    g.connect(panner);
    osc.start(t0);
    osc.stop(t0 + 0.075);
  }

  private synthSlateBounce(speedMs: number, pan: number, offsetSec: number): void {
    if (!this.ctx || !this.masterGain) return;
    const t0 = this.ctx.currentTime + offsetSec;
    const amp = Math.min(0.55, speedMs * 0.18);
    const panner = this.createPanner(pan);

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, t0);
    osc.frequency.exponentialRampToValueAtTime(145, t0 + 0.032);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(amp, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.036);

    osc.connect(g);
    g.connect(panner);
    osc.start(t0);
    osc.stop(t0 + 0.042);
  }

  private synthPocketDrop(speedMs: number, pan: number, offsetSec: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const t0 = this.ctx.currentTime + offsetSec;
    const panner = this.createPanner(pan);
    const amp = Math.min(0.75, 0.28 + Math.min(5, speedMs) * 0.08);

    // Stage 1: Leather pocket hood thwack
    const hood = this.ctx.createOscillator();
    hood.type = 'sine';
    hood.frequency.setValueAtTime(190, t0);
    hood.frequency.exponentialRampToValueAtTime(75, t0 + 0.07);

    const hg = this.ctx.createGain();
    hg.gain.setValueAtTime(amp * 0.72, t0);
    hg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);

    hood.connect(hg);
    hg.connect(panner);
    hood.start(t0);
    hood.stop(t0 + 0.09);

    // Stage 2: Basket bottom drop clunk (95 ms later)
    const tDrop = t0 + 0.095;
    const drop = this.ctx.createOscillator();
    drop.type = 'triangle';
    drop.frequency.setValueAtTime(320, tDrop);
    drop.frequency.exponentialRampToValueAtTime(115, tDrop + 0.085);

    const dg = this.ctx.createGain();
    dg.gain.setValueAtTime(amp * 0.65, tDrop);
    dg.gain.exponentialRampToValueAtTime(0.0001, tDrop + 0.095);

    drop.connect(dg);
    dg.connect(panner);
    drop.start(tDrop);
    drop.stop(tDrop + 0.105);
  }

  private createPanner(pan: number): StereoPannerNode | GainNode {
    if (!this.ctx || !this.masterGain) throw new Error('AudioContext not ready');
    if (typeof this.ctx.createStereoPanner === 'function') {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      p.connect(this.masterGain);
      if (this.reverbNode) p.connect(this.reverbNode);
      return p;
    }
    const g = this.ctx.createGain();
    g.connect(this.masterGain);
    if (this.reverbNode) g.connect(this.reverbNode);
    return g;
  }

  private computeStereoPan(pos: Vec3, camPos: Vec3, camRight: Vec3): number {
    const dx = pos.x - camPos.x;
    const dz = pos.z - camPos.z;
    const dist = Math.hypot(dx, dz) || 1;
    return ((dx * camRight.x + dz * camRight.z) / dist) * 0.75;
  }

  private createWhiteNoiseBuffer(durationSec: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private buildRoomImpulse(theme: HallThemeId): AudioBuffer {
    const ctx = this.ctx!;
    const duration =
      theme === 'crucible_arena' ? 0.85 : theme === 'classic_club' ? 0.55 : 0.35;
    const decay = theme === 'crucible_arena' ? 4.2 : theme === 'classic_club' ? 5.6 : 7.5;
    const len = Math.floor(ctx.sampleRate * duration);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / ctx.sampleRate;
        data[i] = (Math.random() * 2 - 1) * Math.exp(-decay * t);
      }
    }
    return buf;
  }
}
