import { BallState, HallThemeId, PhysicsEvent, TipHardness, Vec3 } from '../core/types';

/**
 * High-Definition 48kHz Multi-Velocity WAV Acoustic Sampler & Continuous Baize Roll Engine.
 *
 * Replaces simple oscillator beeps with 48kHz physical Hertzian elastodynamic WAV samples
 * (multi-velocity + round-robin anti-repetition), 3D Image-Source Stereo Room Impulse Responses,
 * and a continuous velocity-modulated stone-slate & worsted-cloth rolling rumble bed.
 */
export class BilliardAcousticSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbGain: GainNode | null = null;

  // Continuous rolling cloth loop nodes
  private rollSource: AudioBufferSourceNode | null = null;
  private rollFilter: BiquadFilterNode | null = null;
  private rollGain: GainNode | null = null;

  private buffers = new Map<string, AudioBuffer>();
  private loadingStarted = false;
  private roundRobinCounter = 0;

  public enabled = true;
  public masterVolume = 0.82;
  private currentHall: HallThemeId = 'crucible_arena';

  private static readonly SAMPLE_MANIFEST = [
    'ball_hit_soft_1',
    'ball_hit_soft_2',
    'ball_hit_soft_3',
    'ball_hit_med_1',
    'ball_hit_med_2',
    'ball_hit_med_3',
    'ball_hit_hard_1',
    'ball_hit_hard_2',
    'ball_hit_hard_3',
    'ball_hit_break_1',
    'ball_hit_break_2',
    'tip_soft_low',
    'tip_soft_high',
    'tip_med_low',
    'tip_med_high',
    'tip_hard_low',
    'tip_hard_high',
    'tip_phenolic_break',
    'miscue_slip',
    'cloth_roll_loop',
    'cushion_soft',
    'cushion_hard',
    'jaw_rattle',
    'pocket_drop_soft',
    'pocket_drop_fast',
    'pocket_slam_loud',
    'pocket_slam_loud_2',
    'slate_bounce',
    'wood_floor_bounce',
    'chalk_apply',
    'ir_arena',
    'ir_club',
    'ir_studio',
  ];

  public unlock(): void {
    if (!this.enabled) return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx({ sampleRate: 48000 });
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;
      this.masterGain.connect(this.ctx.destination);

      this.dryBus = this.ctx.createGain();
      this.dryBus.gain.value = 1.0;
      this.dryBus.connect(this.masterGain);

      this.reverbNode = this.ctx.createConvolver();
      this.reverbGain = this.ctx.createGain();
      this.reverbGain.gain.value = 0.04;
      this.reverbNode.connect(this.reverbGain);
      this.reverbGain.connect(this.masterGain);

      void this.preloadAllSamples();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private async preloadAllSamples(): Promise<void> {
    if (this.loadingStarted || !this.ctx) return;
    this.loadingStarted = true;

    await Promise.all(
      BilliardAcousticSynth.SAMPLE_MANIFEST.map(async (name) => {
        try {
          const res = await fetch(`./assets/audio/${name}.wav`);
          if (!res.ok || !this.ctx) return;
          const arr = await res.arrayBuffer();
          const decoded = await this.ctx.decodeAudioData(arr);
          this.buffers.set(name, decoded);
        } catch {
          // Ignore individual sample load error in headless tests
        }
      })
    );

    this.applyHallImpulseBuffer();
    this.startRollingClothLoopIfReady();
  }

  private startRollingClothLoopIfReady(): void {
    if (!this.ctx || !this.dryBus || this.rollSource) return;
    const loopBuf = this.buffers.get('cloth_roll_loop');
    if (!loopBuf) return;

    this.rollFilter = this.ctx.createBiquadFilter();
    this.rollFilter.type = 'lowpass';
    this.rollFilter.frequency.value = 280;

    this.rollGain = this.ctx.createGain();
    this.rollGain.gain.value = 0.0;

    this.rollSource = this.ctx.createBufferSource();
    this.rollSource.buffer = loopBuf;
    this.rollSource.loop = true;

    this.rollSource.connect(this.rollFilter);
    this.rollFilter.connect(this.rollGain);
    this.rollGain.connect(this.dryBus);
    this.rollSource.start();
  }

  /**
   * Called every frame to modulate continuous stone-slate & worsted-baize rolling rumble
   * according to the real-time speeds of all active rolling/sliding balls on the table.
   */
  public updateRollingClothAudio(balls: BallState[], pausedOrReplaying = false): void {
    if (!this.ctx || !this.rollGain || !this.rollFilter || !this.rollSource) return;

    if (!this.enabled || pausedOrReplaying) {
      this.rollGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
      return;
    }

    let sumSpeed = 0;
    let maxSpeed = 0;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if ((b.phase !== 'rolling' && b.phase !== 'sliding') || b.offTableSince !== undefined) {
        continue;
      }
      const spd = Math.hypot(b.vel.x, b.vel.z);
      if (spd > 0.02) {
        sumSpeed += spd;
        if (spd > maxSpeed) maxSpeed = spd;
      }
    }

    const now = this.ctx.currentTime;
    if (maxSpeed < 0.32) {
      this.rollGain.gain.setTargetAtTime(0.0, now, 0.03);
      return;
    }

    // Whisper-quiet worsted wool Strachan 6811 roll: practically inaudible on single slow balls,
    // barely a subtle physical slate murmur during multi-ball break scatter!
    const targetGain = Math.min(0.011, Math.pow(Math.min(7.5, sumSpeed) / 5.5, 1.35) * 0.0085);
    const targetCutoff = Math.min(340, 150 + maxSpeed * 32);
    const targetRate = Math.min(1.15, 0.92 + maxSpeed * 0.04);

    this.rollGain.gain.setTargetAtTime(targetGain, now, 0.025);
    this.rollFilter.frequency.setTargetAtTime(targetCutoff, now, 0.03);
    this.rollSource.playbackRate.setTargetAtTime(targetRate, now, 0.04);
  }

  public setVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.02);
    }
  }

  public setHallAcoustics(theme: HallThemeId): void {
    this.currentHall = theme;
    this.applyHallImpulseBuffer();
  }

  private applyHallImpulseBuffer(): void {
    if (!this.ctx || !this.reverbNode || !this.reverbGain) return;
    const irKey =
      this.currentHall === 'crucible_arena'
        ? 'ir_arena'
        : this.currentHall === 'classic_club'
          ? 'ir_club'
          : 'ir_studio';
    const irBuf = this.buffers.get(irKey);
    if (irBuf) {
      this.reverbNode.buffer = irBuf;
    }
    this.reverbGain.gain.value =
      this.currentHall === 'crucible_arena'
        ? 0.048
        : this.currentHall === 'classic_club'
          ? 0.035
          : 0.022;
  }

  public playEvents(
    events: PhysicsEvent[],
    cameraPos: Vec3,
    cameraRight: Vec3,
    tipHardness: TipHardness
  ): void {
    if (!this.enabled || events.length === 0) return;
    this.unlock();
    if (!this.ctx || !this.dryBus) return;

    const sorted =
      events.length > 10
        ? [...events].sort((a, b) => b.impulseSpeed - a.impulseSpeed).slice(0, 10)
        : events;

    sorted.forEach((ev, idx) => {
      const pan = this.computeStereoPan(ev.pos, cameraPos, cameraRight);
      const dist = Math.hypot(
        ev.pos.x - cameraPos.x,
        ev.pos.y - cameraPos.y,
        ev.pos.z - cameraPos.z
      );
      const distAtten = 1.0 / (1.0 + Math.max(0, dist - 0.8) * 0.14);
      const staggerSec = idx * 0.0022;

      switch (ev.type) {
        case 'cue_strike':
          this.triggerCueTipSample(ev.impulseSpeed, tipHardness, pan, distAtten, staggerSec);
          break;
        case 'miscue':
          this.triggerBuffer('miscue_slip', Math.min(0.9, 0.4 + ev.impulseSpeed * 0.08), 1.0, pan, 0);
          break;
        case 'ball_ball':
          this.triggerBallHitSample(ev.impulseSpeed, pan, distAtten, staggerSec);
          break;
        case 'ball_cushion':
          this.triggerCushionSample(ev.impulseSpeed, false, pan, distAtten, staggerSec);
          break;
        case 'ball_jaw':
          this.triggerCushionSample(ev.impulseSpeed, true, pan, distAtten, staggerSec);
          break;
        case 'ball_slate_bounce':
          this.triggerBuffer(
            'slate_bounce',
            Math.min(0.82, 0.14 + ev.impulseSpeed * 0.25) * distAtten,
            0.96 + Math.min(0.12, ev.impulseSpeed * 0.025),
            pan,
            staggerSec
          );
          break;
        case 'ball_floor_bounce':
          this.triggerBuffer(
            'wood_floor_bounce',
            Math.min(0.92, 0.22 + ev.impulseSpeed * 0.24) * distAtten,
            0.96 + Math.random() * 0.06,
            pan,
            staggerSec
          );
          break;
        case 'ball_wall_bounce':
          this.triggerBuffer(
            'wood_floor_bounce',
            Math.min(0.78, 0.16 + ev.impulseSpeed * 0.22) * distAtten,
            0.86,
            pan,
            staggerSec
          );
          break;
        case 'ball_potted': {
          // 3-tier real tournament pocket acoustics:
          // - >= 2.00 m/s: authoritative leather-shield & iron-rail "响袋" (`pocket_slam_loud` / `_2`)!
          // - >= 1.05 m/s: crisp firm Snooker/Pool pocket drop (`pocket_drop_fast`)
          // - <  1.05 m/s: gentle roll-in leather/net settle (`pocket_drop_soft`)
          this.roundRobinCounter = (this.roundRobinCounter + 1) % 3;
          let potKey: string;
          if (ev.impulseSpeed >= 2.0) {
            potKey =
              this.roundRobinCounter % 2 === 0 && this.buffers.has('pocket_slam_loud_2')
                ? 'pocket_slam_loud_2'
                : 'pocket_slam_loud';
          } else if (ev.impulseSpeed >= 1.05) {
            potKey = 'pocket_drop_fast';
          } else {
            potKey = 'pocket_drop_soft';
          }
          const potGain =
            ev.impulseSpeed >= 2.0
              ? Math.min(1.0, 0.78 + (ev.impulseSpeed - 2.0) * 0.08)
              : Math.min(0.9, 0.48 + ev.impulseSpeed * 0.18);
          this.triggerBuffer(
            potKey,
            potGain * distAtten,
            0.975 + Math.random() * 0.045,
            pan,
            staggerSec
          );
          break;
        }
      }
    });
  }

  public playChalkBrush(): void {
    if (!this.enabled) return;
    this.unlock();
    this.triggerBuffer('chalk_apply', 0.52, 0.96 + Math.random() * 0.08, 0, 0);
  }

  public playTacticalSelectTick(): void {
    if (!this.enabled) return;
    this.unlock();
    this.triggerBuffer('ball_hit_soft_1', 0.28, 1.18, 0, 0);
  }

  private triggerBallHitSample(
    speedMs: number,
    pan: number,
    distAtten: number,
    delaySec: number
  ): void {
    if (speedMs < 0.018) return;
    this.roundRobinCounter = (this.roundRobinCounter + 1) % 3;
    const rr = this.roundRobinCounter + 1;

    let key: string;
    if (speedMs >= 6.4) {
      key = `ball_hit_break_${(this.roundRobinCounter % 2) + 1}`;
    } else if (speedMs >= 2.8) {
      key = `ball_hit_hard_${rr}`;
    } else if (speedMs >= 0.95) {
      key = `ball_hit_med_${rr}`;
    } else {
      key = `ball_hit_soft_${rr}`;
    }

    const gain = Math.min(0.98, Math.pow(Math.min(10.5, speedMs) / 5.4, 1.08) * 0.86 + 0.03) * distAtten;
    const rate = 0.982 + Math.min(0.04, speedMs * 0.004) + (Math.random() - 0.5) * 0.018;
    this.triggerBuffer(key, gain, rate, pan, delaySec);
  }

  private triggerCueTipSample(
    speedMs: number,
    hardness: TipHardness,
    pan: number,
    distAtten: number,
    delaySec: number
  ): void {
    let key: string;
    if (hardness === 'phenolic') {
      key = 'tip_phenolic_break';
    } else {
      const hGroup = hardness === 'supersoft' || hardness === 'soft' ? 'soft' : hardness === 'medium' ? 'med' : 'hard';
      key = `tip_${hGroup}_${speedMs >= 3.2 ? 'high' : 'low'}`;
    }
    const gain = Math.min(0.95, Math.pow(Math.min(11, speedMs) / 5.8, 0.92) * 0.78 + 0.08) * distAtten;
    const rate = 0.98 + Math.min(0.05, speedMs * 0.005);
    this.triggerBuffer(key, gain, rate, pan, delaySec);
  }

  private triggerCushionSample(
    speedMs: number,
    isJaw: boolean,
    pan: number,
    distAtten: number,
    delaySec: number
  ): void {
    if (speedMs < 0.025) return;
    const key = isJaw ? 'jaw_rattle' : speedMs > 2.3 ? 'cushion_hard' : 'cushion_soft';
    const gain = Math.min(0.78, Math.pow(Math.min(8.5, speedMs) / 4.5, 1.05) * 0.58 + 0.025) * distAtten;
    const rate = 0.96 + Math.min(0.08, speedMs * 0.01);
    this.triggerBuffer(key, gain, rate, pan, delaySec);
  }

  private triggerBuffer(
    key: string,
    gainVal: number,
    playbackRate: number,
    pan: number,
    delaySec: number
  ): void {
    if (!this.ctx || !this.dryBus) return;
    const buf = this.buffers.get(key);
    if (!buf) return;

    const t0 = this.ctx.currentTime + delaySec;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(playbackRate, t0);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.001, gainVal), t0);

    src.connect(g);

    if (typeof this.ctx.createStereoPanner === 'function') {
      const p = this.ctx.createStereoPanner();
      p.pan.setValueAtTime(Math.max(-0.88, Math.min(0.88, pan)), t0);
      g.connect(p);
      p.connect(this.dryBus);
      if (this.reverbNode && this.reverbNode.buffer) p.connect(this.reverbNode);
    } else {
      g.connect(this.dryBus);
      if (this.reverbNode && this.reverbNode.buffer) g.connect(this.reverbNode);
    }

    src.start(t0);
  }

  private computeStereoPan(pos: Vec3, camPos: Vec3, camRight: Vec3): number {
    const dx = pos.x - camPos.x;
    const dz = pos.z - camPos.z;
    const dist = Math.hypot(dx, dz) || 1;
    return ((dx * camRight.x + dz * camRight.z) / dist) * 0.8;
  }
}
