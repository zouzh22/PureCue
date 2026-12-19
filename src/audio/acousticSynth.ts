import { BallState, HallThemeId, PhysicsEvent, ReplayFrameBall, TipHardness, Vec3 } from '../core/types';

/**
 * PureCue V6.8 Overhead-Table-Mic 48kHz Acoustic Engine:
 * - 72 ear-audited tournament & studio recordings across 6 ball-impact velocity tiers (24 takes),
 *   5 unified overhead-condenser cue-strike tiers + dedicated phenolic break cracks (16 takes, 195-210ms natural room pickup),
 *   5 viscoelastic rubber-cushion velocity tiers + pocket-jaw rattles (18 takes), and 3-tier leather back-hood slams & pocket drops (9 takes) + 5 foley takes.
 * - Strict separation between 1-on-1 hard ball collisions (`ball_v5`) and >=3-ball rack-break scatter (`ball_break`).
 * - Zero-noise discrete specular early-reflection hall bus (`ConvolverNode`) modeling slate, light-canopy, floor, and wall reflections per venue.
 */
export class BilliardAcousticSynth {
  private static readonly AUDIO_ASSET_REV = 'v68';

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private dryBus: GainNode | null = null;
  private earlyReflConvolver: ConvolverNode | null = null;
  private earlyReflFilter: BiquadFilterNode | null = null;
  private earlyReflGain: GainNode | null = null;
  private hallIrCache = new Map<HallThemeId, AudioBuffer>();

  private rollSource: AudioBufferSourceNode | null = null;
  private rollFilter: BiquadFilterNode | null = null;
  private rollGain: GainNode | null = null;

  private buffers = new Map<string, AudioBuffer>();
  private rawArrayBuffers = new Map<string, ArrayBuffer>();
  private rawPrefetchPromise: Promise<void> | null = null;
  private decodePromise: Promise<void> | null = null;
  private loadingStarted = false;
  private poolCursors = new Map<string, number>();
  private recentHoodSlamTimeByBall = new Map<number, number>();
  private lastCueStrikeAudioTime = -99;

  public enabled = true;
  public masterVolume = 0.85;
  private currentHall: HallThemeId = 'crucible_arena';

  constructor() {
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      this.rawPrefetchPromise = this.prefetchRawWavBytes();
    }
  }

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
    v1: ['cushion_v1_1', 'cushion_v1_2', 'cushion_v1_3'],
    v2: ['cushion_v2_1', 'cushion_v2_2', 'cushion_v2_3'],
    v3: ['cushion_v3_1', 'cushion_v3_2', 'cushion_v3_3'],
    v4: ['cushion_v4_1', 'cushion_v4_2', 'cushion_v4_3'],
    v5: ['cushion_v5_1', 'cushion_v5_2', 'cushion_v5_3'],
    jaw: ['jaw_1', 'jaw_2', 'jaw_3'],
  };

  private static readonly POCKET_POOLS: Record<string, readonly string[]> = {
    soft: ['pocket_soft_1', 'pocket_soft_2', 'pocket_soft_3'],
    med: ['pocket_med_1', 'pocket_med_2', 'pocket_med_3'],
    slam: ['pocket_slam_1', 'pocket_slam_2', 'pocket_slam_3'],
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

      this.earlyReflConvolver = this.ctx.createConvolver();
      this.earlyReflConvolver.normalize = false;
      this.earlyReflFilter = this.ctx.createBiquadFilter();
      this.earlyReflFilter.type = 'lowpass';
      this.earlyReflGain = this.ctx.createGain();

      this.earlyReflConvolver.connect(this.earlyReflFilter);
      this.earlyReflFilter.connect(this.earlyReflGain);
      this.earlyReflGain.connect(this.masterGain);
      this.applyHallEarlyReflections(this.currentHall);

      void this.preloadAllSamples();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private async prefetchRawWavBytes(): Promise<void> {
    await Promise.all(
      BilliardAcousticSynth.SAMPLE_MANIFEST.map(async (name) => {
        try {
          const res = await fetch(`./assets/audio/${name}.wav?r=${BilliardAcousticSynth.AUDIO_ASSET_REV}`);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          this.rawArrayBuffers.set(name, arr);
        } catch {
          // Ignore individual sample prefetch error in headless unit tests
        }
      })
    );
  }

  private preloadAllSamples(): Promise<void> {
    if (this.decodePromise) return this.decodePromise;
    if (this.loadingStarted || !this.ctx) return Promise.resolve();
    this.loadingStarted = true;

    this.decodePromise = (async () => {
      if (this.rawPrefetchPromise) {
        await this.rawPrefetchPromise;
      }
      await Promise.all(
        BilliardAcousticSynth.SAMPLE_MANIFEST.map(async (name) => {
          try {
            if (!this.ctx) return;
            let arr = this.rawArrayBuffers.get(name);
            if (!arr) {
              const res = await fetch(`./assets/audio/${name}.wav?r=${BilliardAcousticSynth.AUDIO_ASSET_REV}`);
              if (!res.ok || !this.ctx) return;
              arr = await res.arrayBuffer();
            } else {
              // Slice copy in case decodeAudioData detaches underlying ArrayBuffer
              arr = arr.slice(0);
            }
            const decoded = await this.ctx.decodeAudioData(arr);
            this.buffers.set(name, decoded);
          } catch {
            // Ignore individual sample load error in headless tests
          }
        })
      );
      this.startRollingClothLoopIfReady();
    })();

    return this.decodePromise;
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
    // Keep felt loop completely silent for 135ms after cue strike and below 0.85 m/s so zero hiss ever leaks
    if (maxSpeed < 0.85 || now - this.lastCueStrikeAudioTime < 0.135) {
      this.rollGain.gain.setTargetAtTime(0.0, now, 0.025);
      return;
    }

    const targetGain = Math.min(0.00075, Math.pow(Math.min(8.0, sumSpeed) / 6.0, 1.55) * 0.0006);
    const targetCutoff = Math.min(185, 120 + maxSpeed * 12);
    this.rollGain.gain.setTargetAtTime(targetGain, now, 0.03);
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
    if (maxSpeed < 0.85) {
      this.rollGain.gain.setTargetAtTime(0.0, now, 0.025);
      return;
    }
    const targetGain = Math.min(0.00075, Math.pow(Math.min(8.0, sumSpeed) / 6.0, 1.55) * 0.0006);
    const targetCutoff = Math.min(185, 120 + maxSpeed * 12);
    this.rollGain.gain.setTargetAtTime(targetGain, now, 0.03);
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
    this.applyHallEarlyReflections(theme);
  }

  /**
   * Builds a strictly sparse, zero-noise discrete specular early-reflection impulse response
   * representing 1st- and 2nd-order reflections off the overhead luminaire canopy, hardwood floor,
   * wainscoting, and room walls. Contains ZERO random white noise so it never adds hiss/"嗖".
   */
  private applyHallEarlyReflections(theme: HallThemeId): void {
    if (!this.ctx || !this.earlyReflConvolver || !this.earlyReflFilter || !this.earlyReflGain) {
      return;
    }

    const preset =
      theme === 'crucible_arena'
        ? { timeScale: 1.18, sendGain: 0.105, dampingHz: 3450 }
        : theme === 'classic_club'
          ? { timeScale: 0.96, sendGain: 0.088, dampingHz: 3100 }
          : { timeScale: 0.78, sendGain: 0.068, dampingHz: 3800 };

    let ir = this.hallIrCache.get(theme);
    if (!ir) {
      const sr = this.ctx.sampleRate;
      const durSec = 0.185;
      const len = Math.ceil(sr * durSec);
      ir = this.ctx.createBuffer(2, len, sr);
      const chL = ir.getChannelData(0);
      const chR = ir.getChannelData(1);

      // Prime-spaced physical specular reflection taps (ms, amp, stereo balance, polarity)
      const taps: ReadonlyArray<readonly [number, number, number, number]> = [
        [6.7, 0.34, -0.18, 1],   // Overhead light canopy specular bounce (~1.15m)
        [10.9, 0.27, 0.24, 1],   // Under-table floor rim diffraction (~1.85m)
        [16.3, 0.23, -0.42, -1], // Near side wall / scoreboard panel
        [21.1, 0.20, 0.46, 1],   // Opposite side wall
        [27.7, 0.17, -0.31, 1],  // Baulk end wall
        [33.1, 0.15, 0.35, -1],  // Top end wall
        [40.9, 0.13, -0.52, 1],  // Canopy -> floor 2nd order
        [48.7, 0.11, 0.48, -1],  // Corner dihedral L/R
        [57.1, 0.095, -0.38, 1],
        [66.1, 0.082, 0.41, 1],
        [76.9, 0.068, -0.45, -1],
        [88.3, 0.056, 0.36, 1],
        [101.3, 0.044, -0.29, -1],
        [115.1, 0.034, 0.32, 1],
        [130.7, 0.024, -0.25, 1],
        [147.1, 0.016, 0.22, -1],
      ];

      for (const [baseMs, amp, panBias, sign] of taps) {
        const idxL = Math.min(len - 2, Math.max(1, Math.round(((baseMs * preset.timeScale) / 1000) * sr)));
        const idxR = Math.min(
          len - 2,
          Math.max(1, Math.round((((baseMs + panBias * 0.85) * preset.timeScale) / 1000) * sr))
        );
        const wL = Math.sqrt(0.5 * (1 - panBias * 0.55));
        const wR = Math.sqrt(0.5 * (1 + panBias * 0.55));
        chL[idxL] += sign * amp * wL;
        chR[idxR] += sign * amp * wR;
      }
      this.hallIrCache.set(theme, ir);
    }

    this.earlyReflConvolver.buffer = ir;
    this.earlyReflFilter.frequency.setValueAtTime(preset.dampingHz, this.ctx.currentTime);
    this.earlyReflGain.gain.setValueAtTime(preset.sendGain, this.ctx.currentTime);
  }

  public static selectBallImpactTier(
    speedMs: number,
    clusterCollisionCount: number
  ): keyof typeof BilliardAcousticSynth.BALL_POOLS {
    // Only an actual multi-ball cluster / rack break (>= 3 ball-ball impacts in the frame) routes to 'break';
    // 1-on-1 or 2-ball power shots ALWAYS stay on crisp two-ball phenolic 'v5' cracks!
    if (clusterCollisionCount >= 3 && speedMs >= 1.75) {
      return 'break';
    }
    if (speedMs >= 2.95) return 'v5';
    if (speedMs >= 1.85) return 'v4';
    if (speedMs >= 1.0) return 'v3';
    if (speedMs >= 0.42) return 'v2';
    return 'v1';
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
          this.lastCueStrikeAudioTime = this.ctx.currentTime + exactDelaySec;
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
        case 'pocket_hood_slam': {
          const slamKey = this.nextFromPool('pocket_slam', BilliardAcousticSynth.POCKET_POOLS.slam);
          const slamGain =
            Math.min(1.0, 0.52 + Math.min(0.48, Math.max(0, ev.impulseSpeed - 0.9) * 0.18)) *
            distAtten;
          this.recentHoodSlamTimeByBall.set(ev.ballA, this.ctx.currentTime + exactDelaySec);
          this.triggerBuffer(
            slamKey,
            slamGain,
            0.992 + Math.random() * 0.016,
            pan,
            exactDelaySec
          );
          break;
        }
        case 'ball_potted': {
          const lastSlamT = this.recentHoodSlamTimeByBall.get(ev.ballA) ?? -99;
          const hadRecentHoodSlam = this.ctx.currentTime + exactDelaySec - lastSlamT < 0.55;
          if (hadRecentHoodSlam) {
            // Back-hood leather slap ("响袋硬邦") already fired on top-hood impact;
            // play only the quiet bottom pocket-bag settle as the ball lands in the net!
            const settleKey = this.nextFromPool(
              'pocket_soft',
              BilliardAcousticSynth.POCKET_POOLS.soft
            );
            this.triggerBuffer(
              settleKey,
              Math.min(0.32, 0.14 + ev.impulseSpeed * 0.045) * distAtten,
              0.985 + Math.random() * 0.02,
              pan,
              exactDelaySec
            );
          } else if (ev.impulseSpeed < 0.78) {
            // Gentle slow roll-in ("轻推慢滚进袋"): ZERO top-lip slap, ONLY a whisper-quiet
            // ball-in-pocket leather/net bag rustle & gentle wobble at the bottom of the pocket!
            const softKey = this.nextFromPool(
              'pocket_soft',
              BilliardAcousticSynth.POCKET_POOLS.soft
            );
            const slowNorm = Math.max(0, Math.min(1, ev.impulseSpeed / 0.78));
            const softGain = (0.045 + 0.18 * Math.pow(slowNorm, 1.15)) * distAtten;
            this.triggerBuffer(
              softKey,
              softGain,
              0.98 + Math.random() * 0.03,
              pan,
              exactDelaySec,
              1850
            );
          } else {
            const tier = ev.impulseSpeed >= 2.25 ? 'slam' : 'med';
            const potKey = this.nextFromPool(
              `pocket_${tier}`,
              BilliardAcousticSynth.POCKET_POOLS[tier]
            );
            const potGain =
              tier === 'slam'
                ? Math.min(0.95, 0.7 + (ev.impulseSpeed - 2.25) * 0.08)
                : Math.min(0.62, 0.22 + (ev.impulseSpeed - 0.78) * 0.24);
            this.triggerBuffer(
              potKey,
              potGain * distAtten,
              0.99 + Math.random() * 0.02,
              pan,
              exactDelaySec
            );
          }
          break;
        }
      }
    }

    // 2. Ball-to-Ball Collisions: Zero-Comb-Filter Rack Break & Multi-Velocity Crisp Phenolic Engine!
    if (ballEvents.length === 0) return;

    ballEvents.sort((a, b) => b.impulseSpeed - a.impulseSpeed);
    const leadEv = ballEvents[0];
    const isRackBreakOrPowerSmash =
      BilliardAcousticSynth.selectBallImpactTier(leadEv.impulseSpeed, ballEvents.length) === 'break';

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

    const tier = BilliardAcousticSynth.selectBallImpactTier(speedMs, 1);

    const key = this.nextFromPool(`ball_${tier}`, BilliardAcousticSynth.BALL_POOLS[tier], usedKeys);
    usedKeys?.add(key);

    const norm = Math.min(1.0, Math.max(0, (speedMs - 0.014) / 4.25));
    const gain = Math.min(0.99, (0.016 + 0.974 * Math.pow(norm, 1.03)) * distAtten);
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
    // Phenolic break/jump tip click fires ONLY when a phenolic break/jump cue is actually equipped;
    // leather-tip playing cues keep 100% unified crisp single-cue timbre from feather touch up to full power!
    if (hardness === 'phenolic') {
      tier = 'break';
    } else {
      const hardBias =
        hardness === 'hard'
          ? 0.35
          : hardness === 'soft'
            ? -0.2
            : hardness === 'supersoft'
              ? -0.35
              : 0.0;
      const effSpd = Math.max(0.1, speedMs + hardBias);
      if (effSpd >= 3.25) {
        tier = 'v5';
      } else if (effSpd >= 2.15) {
        tier = 'v4';
      } else if (effSpd >= 1.3) {
        tier = 'v3';
      } else if (effSpd >= 0.7) {
        tier = 'v2';
      } else {
        tier = 'v1';
      }
    }

    const key = this.nextFromPool(`cue_${tier}`, BilliardAcousticSynth.CUE_POOLS[tier]);
    // First-person close-field cue-tip clarity (~70cm right in front of shooter's ears):
    // Even gentle 0.38 m/s touch strokes produce a clearly audible, crystalline leather-on-phenolic "嗒" (~0.42 gain),
    // scaling smoothly up to 0.98 on power breaks with FULL 24kHz bandwidth (zero lowpass dulling!).
    const norm = Math.min(1.0, Math.max(0, (speedMs - 0.06) / 4.6));
    const nearEarBoost = Math.max(0.92, distAtten);
    const gain = Math.min(0.99, (0.38 + 0.61 * Math.pow(norm, 0.56)) * nearEarBoost);
    const hardnessRate =
      hardness === 'phenolic'
        ? 1.035
        : hardness === 'hard'
          ? 1.018
          : hardness === 'soft'
            ? 0.988
            : hardness === 'supersoft'
              ? 0.976
              : 1.0;
    this.triggerBuffer(key, gain, hardnessRate * (0.995 + Math.random() * 0.01), pan, delaySec);
  }

  private triggerCushionSample(
    speedMs: number,
    isJaw: boolean,
    pan: number,
    distAtten: number,
    delaySec: number
  ): void {
    if (speedMs < 0.032) return;

    let tier: keyof typeof BilliardAcousticSynth.CUSHION_POOLS;
    if (isJaw) {
      tier = 'jaw';
    } else if (speedMs >= 3.25) {
      tier = 'v5';
    } else if (speedMs >= 2.1) {
      tier = 'v4';
    } else if (speedMs >= 1.15) {
      tier = 'v3';
    } else if (speedMs >= 0.5) {
      tier = 'v2';
    } else {
      tier = 'v1';
    }

    const key = this.nextFromPool(`cush_${tier}`, BilliardAcousticSynth.CUSHION_POOLS[tier]);
    if (isJaw) {
      // Vulcanized rubber + thick folded wool pocket jaw ("袋角晃袋"): quiet, dull rubber thud, never crisp!
      const normJaw = Math.min(1.0, Math.max(0, (speedMs - 0.035) / 3.6));
      const gainJaw = Math.min(0.32, 0.32 * Math.pow(normJaw, 1.25) * distAtten);
      if (gainJaw < 0.001) return;
      const jawLp = Math.round(280 + Math.pow(normJaw, 0.95) * 820);
      this.triggerBuffer(key, gainJaw, 0.985 + Math.random() * 0.025, pan, delaySec, jawLp);
      return;
    }

    // Real wool-covered vulcanized rubber cushion rebound ("库边反弹声音非常小且绝不清脆"):
    // 3-6 ms viscoelastic contact duration radiates ~15-22 dB less acoustic pressure than 0.12 ms phenolic ball clicks,
    // strictly concentrated in 75-480 Hz muffled thump with ZERO high-frequency snap!
    const norm = Math.min(1.0, Math.max(0, (speedMs - 0.035) / 4.0));
    const gain = Math.min(0.24, 0.24 * Math.pow(norm, 1.42) * distAtten);
    if (gain < 0.0008) return;
    const lowpassHz = Math.round(175 + Math.pow(norm, 1.05) * 640);
    this.triggerBuffer(key, gain, 0.98 + Math.random() * 0.03, pan, delaySec, lowpassHz);
  }

  private triggerBuffer(
    key: string,
    gainVal: number,
    playbackRate: number,
    pan: number,
    delaySec: number,
    lowpassHz?: number
  ): void {
    if (!this.ctx || !this.dryBus) return;
    const buf = this.buffers.get(key);
    if (!buf) {
      if (this.decodePromise) {
        void this.decodePromise.then(() => {
          if (this.buffers.has(key)) {
            this.triggerBuffer(key, gainVal, playbackRate, pan, 0, lowpassHz);
          }
        });
      }
      return;
    }

    const t0 = this.ctx.currentTime + delaySec;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(playbackRate, t0);

    let filterNode: BiquadFilterNode | null = null;
    if (lowpassHz !== undefined && lowpassHz > 80 && lowpassHz < 16000) {
      filterNode = this.ctx.createBiquadFilter();
      filterNode.type = 'lowpass';
      filterNode.frequency.setValueAtTime(lowpassHz, t0);
      filterNode.Q.setValueAtTime(0.55, t0);
    }

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0004, gainVal), t0);

    const panner = this.ctx.createStereoPanner();
    panner.pan.setValueAtTime(pan, t0);

    if (filterNode) {
      src.connect(filterNode);
      filterNode.connect(g);
    } else {
      src.connect(g);
    }
    g.connect(panner);
    panner.connect(this.dryBus);
    if (this.earlyReflConvolver) {
      panner.connect(this.earlyReflConvolver);
    }

    src.onended = () => {
      try {
        src.disconnect();
        filterNode?.disconnect();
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
