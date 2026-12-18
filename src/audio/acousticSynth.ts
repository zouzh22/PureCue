import { BallState, HallThemeId, PhysicsEvent, ReplayFrameBall, TipHardness, Vec3 } from '../core/types';

/**
 * PureCue V6.3 Pure Real Multi-Velocity 48kHz Acoustic Sampler (Zero Synthesis, Zero Comb-Filtering):
 * - 63 unadulterated studio & match microphone recordings across 6 ball-impact velocity tiers (24 takes),
 *   5 cue-strike velocity tiers + dedicated phenolic break cracks (16 takes), 5 rubber-cushion velocity
 *   tiers + pocket-jaw rattles (12 takes), and 3-tier tournament pocket drops & slams (11 foley takes).
 * - Zero synthetic oscillators, zero synthetic noise ConvolverNode reverb, and zero uniform 2.2ms
 *   multi-voice comb-filter buzzing on break/cluster smashes!
 */
export class BilliardAcousticSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;

  private rollSource: AudioBufferSourceNode | null = null;
  private rollFilter: BiquadFilterNode | null = null;
  private rollGain: GainNode | null = null;

  private buffers = new Map<string, AudioBuffer>();
  private loadingStarted = false;
  private poolCursors = new Map<string, number>();

  public enabled = true;
  public masterVolume = 0.85;
  private currentHall: HallThemeId = 'crucible_arena';

  private static readonly BALL_POOLS: Record<string, readonly string[]> = {
    v1: ['ball_v1_1', 'ball_v1_2', 'ball_v1_3', 'ball_v1_4'],
    v2: ['ball_v2_1', 'ball_v2_2', 'ball_v2_3', 'ball_v2_4'],
    v3: ['ball_v3_1', 'ball_v3_2', 'ball_v3_3', 'ball_v3_4'],
    v4: ['ball_v4_1', 'ball_v4_2', 'ball_v4_3', 'ball_v4_4'],
    v5: ['ball_v5_1', 'ball_v5_2', 'ball_v5_3', 'ball_v5_4'],
    break: ['ball_break_1', 'ball_break_2', 'ball_break_3', 'ball_break_4'],
  };

  private static readonly CUE_POOLS: Record<string, readonly string[]> = {
    v1: ['cue_v1_1', 'cue_v1_2', 'cue_v1_3'],
    v2: ['cue_v2_1', 'cue_v2_2', 'cue_v2_3'],
    v3: ['cue_v3_1', 'cue_v3_2', 'cue_v3_3'],
    v4: ['cue_v4_1', 'cue_v4_2', 'cue_v4_3'],
    v5: ['cue_v5_1', 'cue_v5_2'],
    break: ['cue_break_1', 'cue_break_2'],
  };

  private static readonly CUSHION_POOLS: Record<string, readonly string[]> = {
    v1: ['cushion_v1_1', 'cushion_v1_2'],
    v2: ['cushion_v2_1', 'cushion_v2_2'],
    v3: ['cushion_v3_1', 'cushion_v3_2'],
    v4: ['cushion_v4_1', 'cushion_v4_2'],
    v5: ['cushion_v5_1', 'cushion_v5_2'],
    jaw: ['jaw_1', 'jaw_2'],
  };

  private static readonly POCKET_POOLS: Record<string, readonly string[]> = {
    soft: ['pocket_soft_1', 'pocket_soft_2'],
    med: ['pocket_med_1', 'pocket_med_2'],
    slam: ['pocket_slam_1', 'pocket_slam_2'],
  };

  public static readonly SAMPLE_MANIFEST: readonly string[] = [
    ...BilliardAcousticSynth.BALL_POOLS.v1,
    ...BilliardAcousticSynth.BALL_POOLS.v2,
    ...BilliardAcousticSynth.BALL_POOLS.v3,
    ...BilliardAcousticSynth.BALL_POOLS.v4,
    ...BilliardAcousticSynth.BALL_POOLS.v5,
    ...BilliardAcousticSynth.BALL_POOLS.break,
    ...BilliardAcousticSynth.CUE_POOLS.v1,
    ...BilliardAcousticSynth.CUE_POOLS.v2,
    ...BilliardAcousticSynth.CUE_POOLS.v3,
    ...BilliardAcousticSynth.CUE_POOLS.v4,
    ...BilliardAcousticSynth.CUE_POOLS.v5,
    ...BilliardAcousticSynth.CUE_POOLS.break,
    ...BilliardAcousticSynth.CUSHION_POOLS.v1,
    ...BilliardAcousticSynth.CUSHION_POOLS.v2,
    ...BilliardAcousticSynth.CUSHION_POOLS.v3,
    ...BilliardAcousticSynth.CUSHION_POOLS.v4,
    ...BilliardAcousticSynth.CUSHION_POOLS.v5,
    ...BilliardAcousticSynth.CUSHION_POOLS.jaw,
    ...BilliardAcousticSynth.POCKET_POOLS.soft,
    ...BilliardAcousticSynth.POCKET_POOLS.med,
    ...BilliardAcousticSynth.POCKET_POOLS.slam,
    'slate_bounce',
    'wood_floor_bounce',
    'miscue_slip',
    'chalk_apply',
    'cloth_roll_loop',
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

    this.startRollingClothLoopIfReady();
  }

  private startRollingClothLoopIfReady(): void {
    if (!this.ctx || !this.dryBus || this.rollSource) return;
    const loopBuf = this.buffers.get('cloth_roll_loop');
    if (!loopBuf) return;

    this.rollFilter = this.ctx.createBiquadFilter();
    this.rollFilter.type = 'lowpass';
    this.rollFilter.frequency.value = 260;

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
      if (spd > 0.03) {
        sumSpeed += spd;
        if (spd > maxSpeed) maxSpeed = spd;
      }
    }

    const now = this.ctx.currentTime;
    if (maxSpeed < 0.45) {
      this.rollGain.gain.setTargetAtTime(0.0, now, 0.03);
      return;
    }

    const targetGain = Math.min(0.0055, Math.pow(Math.min(8.0, sumSpeed) / 6.0, 1.4) * 0.0045);
    const targetCutoff = Math.min(320, 160 + maxSpeed * 28);
    this.rollGain.gain.setTargetAtTime(targetGain, now, 0.025);
    this.rollFilter.frequency.setTargetAtTime(targetCutoff, now, 0.03);
  }

  public updateReplayRollingClothAudio(
    frameBalls: ReplayFrameBall[] | null,
    paused: boolean
  ): void {
    if (!this.ctx || !this.rollGain || !this.rollFilter || !this.rollSource) return;
    const now = this.ctx.currentTime;
    if (!this.enabled || paused || !frameBalls) {
      this.rollGain.gain.setTargetAtTime(0, now, 0.03);
      return;
    }

    let sumSpeed = 0;
    let maxSpeed = 0;
    for (let i = 0; i < frameBalls.length; i++) {
      const b = frameBalls[i];
      if (b.phase !== 'rolling' && b.phase !== 'sliding') continue;
      if (b.speed > 0.03) {
        sumSpeed += b.speed;
        if (b.speed > maxSpeed) maxSpeed = b.speed;
      }
    }
    if (maxSpeed < 0.45) {
      this.rollGain.gain.setTargetAtTime(0.0, now, 0.03);
      return;
    }
    const targetGain = Math.min(0.0055, Math.pow(Math.min(8.0, sumSpeed) / 6.0, 1.4) * 0.0045);
    const targetCutoff = Math.min(320, 160 + maxSpeed * 28);
    this.rollGain.gain.setTargetAtTime(targetGain, now, 0.025);
    this.rollFilter.frequency.setTargetAtTime(targetCutoff, now, 0.03);
  }

  public setVolume(vol: number): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.02);
    }
  }

  public setHallAcoustics(theme: HallThemeId): void {
    this.currentHall = theme;
    void this.currentHall;
  }

  private nextFromPool(poolId: string, list: readonly string[], excludeKeys?: Set<string>): string {
    const prev = this.poolCursors.get(poolId) ?? -1;
    for (let offset = 1; offset <= list.length; offset++) {
      const idx = (prev + offset) % list.length;
      const cand = list[idx];
      if (!excludeKeys || !excludeKeys.has(cand)) {
        this.poolCursors.set(poolId, idx);
        return cand;
      }
    }
    const fallbackIdx = (prev + 1) % list.length;
    this.poolCursors.set(poolId, fallbackIdx);
    return list[fallbackIdx];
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

    let minSimTime = Infinity;
    for (let i = 0; i < events.length; i++) {
      if (events[i].time < minSimTime) minSimTime = events[i].time;
    }
    if (!Number.isFinite(minSimTime)) minSimTime = 0;

    const ballEvents: PhysicsEvent[] = [];
    const otherEvents: PhysicsEvent[] = [];
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'ball_ball') {
        if (ev.impulseSpeed >= 0.018) ballEvents.push(ev);
      } else {
        otherEvents.push(ev);
      }
    }

    // 1. Trigger non-ball-cluster events at their exact sub-frame 2000Hz physical timestamps!
    for (const ev of otherEvents) {
      const pan = this.computeStereoPan(ev.pos, cameraPos, cameraRight);
      const dist = Math.hypot(
        ev.pos.x - cameraPos.x,
        ev.pos.y - cameraPos.y,
        ev.pos.z - cameraPos.z
      );
      const distAtten = 1.0 / (1.0 + Math.max(0, dist - 0.9) * 0.12);
      const exactDelaySec = Math.max(0, Math.min(0.06, ev.time - minSimTime));

      switch (ev.type) {
        case 'cue_strike':
          this.triggerCueTipSample(ev.impulseSpeed, tipHardness, pan, distAtten, exactDelaySec);
          break;
        case 'miscue':
          this.triggerBuffer('miscue_slip', Math.min(0.92, 0.45 + ev.impulseSpeed * 0.08), 1.0, pan, exactDelaySec);
          break;
        case 'ball_cushion':
          this.triggerCushionSample(ev.impulseSpeed, false, pan, distAtten, exactDelaySec);
          break;
        case 'ball_jaw':
          this.triggerCushionSample(ev.impulseSpeed, true, pan, distAtten, exactDelaySec);
          break;
        case 'ball_slate_bounce':
          this.triggerBuffer(
            'slate_bounce',
            Math.min(0.84, 0.16 + ev.impulseSpeed * 0.25) * distAtten,
            0.99 + Math.min(0.03, ev.impulseSpeed * 0.008),
            pan,
            exactDelaySec
          );
          break;
        case 'ball_floor_bounce':
          this.triggerBuffer(
            'wood_floor_bounce',
            Math.min(0.92, 0.24 + ev.impulseSpeed * 0.24) * distAtten,
            0.99 + (Math.random() - 0.5) * 0.02,
            pan,
            exactDelaySec
          );
          break;
        case 'ball_wall_bounce':
          this.triggerBuffer(
            'wood_floor_bounce',
            Math.min(0.78, 0.18 + ev.impulseSpeed * 0.22) * distAtten,
            0.94,
            pan,
            exactDelaySec
          );
          break;
        case 'ball_potted': {
          const tier = ev.impulseSpeed >= 2.05 ? 'slam' : ev.impulseSpeed >= 1.05 ? 'med' : 'soft';
          const potKey = this.nextFromPool(`pocket_${tier}`, BilliardAcousticSynth.POCKET_POOLS[tier]);
          const potGain =
            tier === 'slam'
              ? Math.min(1.0, 0.84 + (ev.impulseSpeed - 2.05) * 0.06)
              : Math.min(0.92, 0.52 + ev.impulseSpeed * 0.18);
          this.triggerBuffer(potKey, potGain * distAtten, 0.99 + Math.random() * 0.02, pan, exactDelaySec);
          break;
        }
      }
    }

    // 2. Ball-to-Ball Collisions: Zero-Comb-Filter Rack Break & Multi-Velocity Crisp Phenolic Engine!
    if (ballEvents.length === 0) return;

    ballEvents.sort((a, b) => b.impulseSpeed - a.impulseSpeed);
    const leadEv = ballEvents[0];
    const isRackBreakOrPowerSmash =
      leadEv.impulseSpeed >= 3.85 || (ballEvents.length >= 4 && leadEv.impulseSpeed >= 1.85);

    const usedInFrame = new Set<string>();

    if (isRackBreakOrPowerSmash) {
      // Authoritative single razor-crisp real Break Crack ("啪！！！") + max 2 non-periodic distinct scatter clicks
      // (completely eliminates the 10-tap 2.2ms = 454Hz comb-filter buzz!)
      const pan0 = this.computeStereoPan(leadEv.pos, cameraPos, cameraRight);
      const dist0 = Math.hypot(
        leadEv.pos.x - cameraPos.x,
        leadEv.pos.y - cameraPos.y,
        leadEv.pos.z - cameraPos.z
      );
      const atten0 = 1.0 / (1.0 + Math.max(0, dist0 - 0.9) * 0.11);
      const d0 = Math.max(0, Math.min(0.04, leadEv.time - minSimTime));

      const brkKey = this.nextFromPool('ball_break', BilliardAcousticSynth.BALL_POOLS.break, usedInFrame);
      usedInFrame.add(brkKey);
      const brkGain = Math.min(1.0, 0.86 + Math.min(0.14, (leadEv.impulseSpeed - 1.85) * 0.04)) * atten0;
      this.triggerBuffer(brkKey, brkGain, 1.0, pan0, d0);

      if (ballEvents.length >= 3) {
        const secOffsets = [0.027, 0.063];
        for (let sIdx = 0; sIdx < Math.min(2, ballEvents.length - 1); sIdx++) {
          const secEv = ballEvents[sIdx + 1];
          if (secEv.impulseSpeed < 0.35) continue;
          const panS = this.computeStereoPan(secEv.pos, cameraPos, cameraRight);
          this.triggerBallHitSample(
            Math.min(2.8, secEv.impulseSpeed),
            panS,
            atten0 * 0.62,
            d0 + secOffsets[sIdx],
            usedInFrame
          );
        }
      }
      return;
    }

    // Normal 1..3 ball collisions: trigger up to 3 distinct buffers at exact physical timestamps
    const maxVoices = Math.min(3, ballEvents.length);
    let prevTriggerDelay = -1;
    for (let i = 0; i < maxVoices; i++) {
      const ev = ballEvents[i];
      const pan = this.computeStereoPan(ev.pos, cameraPos, cameraRight);
      const dist = Math.hypot(
        ev.pos.x - cameraPos.x,
        ev.pos.y - cameraPos.y,
        ev.pos.z - cameraPos.z
      );
      const distAtten = 1.0 / (1.0 + Math.max(0, dist - 0.9) * 0.12);
      let delaySec = Math.max(0, Math.min(0.06, ev.time - minSimTime));
      // Prevent sub-3ms simultaneous phase cancellation if two separate pairs touch at identical substep
      if (prevTriggerDelay >= 0 && Math.abs(delaySec - prevTriggerDelay) < 0.009) {
        delaySec = prevTriggerDelay + 0.017 * (i + 0.37);
      }
      prevTriggerDelay = delaySec;
      this.triggerBallHitSample(ev.impulseSpeed, pan, distAtten, delaySec, usedInFrame);
    }
  }

  public playChalkBrush(): void {
    if (!this.enabled) return;
    this.unlock();
    this.triggerBuffer('chalk_apply', 0.5, 0.99 + Math.random() * 0.02, 0, 0);
  }

  public playTacticalSelectTick(): void {
    if (!this.enabled) return;
    this.unlock();
    this.triggerBuffer('ball_v1_1', 0.3, 1.04, 0, 0);
  }

  private triggerBallHitSample(
    speedMs: number,
    pan: number,
    distAtten: number,
    delaySec: number,
    usedKeys?: Set<string>
  ): void {
    if (speedMs < 0.018) return;

    let tier: keyof typeof BilliardAcousticSynth.BALL_POOLS;
    if (speedMs >= 3.85) {
      tier = 'break';
    } else if (speedMs >= 2.95) {
      tier = 'v5';
    } else if (speedMs >= 1.85) {
      tier = 'v4';
    } else if (speedMs >= 1.0) {
      tier = 'v3';
    } else if (speedMs >= 0.42) {
      tier = 'v2';
    } else {
      tier = 'v1';
    }

    const key = this.nextFromPool(`ball_${tier}`, BilliardAcousticSynth.BALL_POOLS[tier], usedKeys);
    usedKeys?.add(key);

    const norm = Math.min(1.0, speedMs / 4.4);
    const gain = Math.min(0.99, (0.20 + 0.79 * Math.pow(norm, 0.72)) * distAtten);
    const rate = 0.994 + Math.random() * 0.012;
    this.triggerBuffer(key, gain, rate, pan, delaySec);
  }

  private triggerCueTipSample(
    speedMs: number,
    hardness: TipHardness,
    pan: number,
    distAtten: number,
    delaySec: number
  ): void {
    let tier: keyof typeof BilliardAcousticSynth.CUE_POOLS;
    if (hardness === 'phenolic' || speedMs >= 4.35) {
      tier = 'break';
    } else {
      const hardBias =
        hardness === 'hard'
          ? 0.45
          : hardness === 'soft'
            ? -0.3
            : hardness === 'supersoft'
              ? -0.55
              : 0.0;
      const effSpd = Math.max(0.1, speedMs + hardBias);
      if (effSpd >= 3.55) {
        tier = 'v5';
      } else if (effSpd >= 2.45) {
        tier = 'v4';
      } else if (effSpd >= 1.5) {
        tier = 'v3';
      } else if (effSpd >= 0.78) {
        tier = 'v2';
      } else {
        tier = 'v1';
      }
    }

    const key = this.nextFromPool(`cue_${tier}`, BilliardAcousticSynth.CUE_POOLS[tier]);
    const norm = Math.min(1.0, speedMs / 5.2);
    const gain = Math.min(0.96, (0.24 + 0.72 * Math.pow(norm, 0.75)) * distAtten);
    this.triggerBuffer(key, gain, 0.995 + Math.random() * 0.01, pan, delaySec);
  }

  private triggerCushionSample(
    speedMs: number,
    isJaw: boolean,
    pan: number,
    distAtten: number,
    delaySec: number
  ): void {
    if (speedMs < 0.025) return;

    let tier: keyof typeof BilliardAcousticSynth.CUSHION_POOLS;
    if (isJaw) {
      tier = 'jaw';
    } else if (speedMs >= 3.4) {
      tier = 'v5';
    } else if (speedMs >= 2.25) {
      tier = 'v4';
    } else if (speedMs >= 1.25) {
      tier = 'v3';
    } else if (speedMs >= 0.55) {
      tier = 'v2';
    } else {
      tier = 'v1';
    }

    const key = this.nextFromPool(`cush_${tier}`, BilliardAcousticSynth.CUSHION_POOLS[tier]);
    const norm = Math.min(1.0, speedMs / 4.2);
    const gain = Math.min(0.86, (0.16 + 0.68 * Math.pow(norm, 0.78)) * distAtten);
    this.triggerBuffer(key, gain, 0.99 + Math.random() * 0.02, pan, delaySec);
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
    g.gain.setValueAtTime(Math.max(0.0005, gainVal), t0);

    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, t0);

    src.connect(g);
    g.connect(panner);
    panner.connect(this.dryBus);

    src.onended = () => {
      try {
        src.disconnect();
        g.disconnect();
        panner.disconnect();
      } catch {
        // Ignore already disconnected nodes
      }
    };

    src.start(t0);
  }

  private computeStereoPan(pos: Vec3, camPos: Vec3, camRight: Vec3): number {
    const dx = pos.x - camPos.x;
    const dz = pos.z - camPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) return 0;
    const dotRight = (dx * camRight.x + dz * camRight.z) / dist;
    return Math.max(-0.82, Math.min(0.82, dotRight * 0.75));
  }
}
