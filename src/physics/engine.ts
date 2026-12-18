import {
  BallState,
  CueSpec,
  PhysicsEvent,
  ReplayFrame,
  StrikeInput,
  TableBlueprint,
  TableConditionSpec,
  TrajectorySample,
} from '../core/types';
import { stepBallClothDynamics } from './clothDynamics';
import { resolveBallCollisions } from './collisions';
import { applyCueStrike, StrikeResult } from './cueStrike';
import { resolveCushionCollisions } from './cushions';
import { stepPocketGravityAndCapture } from './pockets';
import { quatClone, v3Clone, v3Len } from './vec3';

export const PHYSICS_HZ = 2000;
export const FIXED_DT = 1 / PHYSICS_HZ; // 0.0005 s

export function cloneBallState(b: BallState): BallState {
  return {
    id: b.id,
    radius: b.radius,
    mass: b.mass,
    pos: v3Clone(b.pos),
    vel: v3Clone(b.vel),
    angVel: v3Clone(b.angVel),
    orientation: quatClone(b.orientation),
    phase: b.phase,
    pottedPocketId: b.pottedPocketId,
    offTableSince: b.offTableSince,
    spec: b.spec,
  };
}

export function cloneBalls(balls: BallState[]): BallState[] {
  return balls.map(cloneBallState);
}

export function areAllBallsSettled(balls: BallState[]): boolean {
  for (let i = 0; i < balls.length; i++) {
    const p = balls[i].phase;
    if (p !== 'stationary' && p !== 'potted' && p !== 'off_table') return false;
  }
  return true;
}

export interface AimPredictionResult {
  squirtAngleRad: number;
  isMiscueWarning: boolean;
  cueBallPath: TrajectorySample[];
  firstTargetBallId: number | null;
  ghostBallCenter: { x: number; y: number; z: number } | null;
  targetBallPath: TrajectorySample[];
}

export class BilliardPhysicsEngine {
  public table: TableBlueprint;
  public conditions: TableConditionSpec;
  public balls: BallState[] = [];

  public simTime = 0;
  private accumulator = 0;
  private isSimulatingShot = false;
  private activeCueBallId = 0;

  public currentShotEvents: PhysicsEvent[] = [];
  public currentCueBallRibbon: TrajectorySample[] = [];
  public currentReplayFrames: ReplayFrame[] = [];
  public lastStrikeResult: StrikeResult | null = null;

  private lastReplaySampleTime = -1;
  private lastRibbonSampleTime = -1;
  private lastPairEventTime = new Map<number, number>();
  private lastCushionEventTime = new Map<number, number>();

  constructor(table: TableBlueprint, conditions: TableConditionSpec) {
    this.table = table;
    this.conditions = conditions;
  }

  public setTableAndConditions(table: TableBlueprint, conditions: TableConditionSpec): void {
    this.table = table;
    this.conditions = conditions;
  }

  public setBalls(balls: BallState[]): void {
    this.balls = cloneBalls(balls);
    this.isSimulatingShot = !areAllBallsSettled(this.balls);
  }

  public isRunning(): boolean {
    return this.isSimulatingShot;
  }

  /**
   * Initiates a live shot from user or AI strike input.
   */
  public executeStrike(strike: StrikeInput, cue: CueSpec): StrikeResult {
    const cueBall = this.balls.find((b) => b.id === strike.cueBallId && b.phase !== 'potted');
    if (!cueBall) {
      throw new Error(`Active cue ball ${strike.cueBallId} not on table.`);
    }

    this.simTime = 0;
    this.accumulator = 0;
    this.activeCueBallId = strike.cueBallId;
    this.currentShotEvents = [];
    this.currentCueBallRibbon = [];
    this.currentReplayFrames = [];
    this.lastReplaySampleTime = -1;
    this.lastRibbonSampleTime = -1;
    this.lastPairEventTime.clear();
    this.lastCushionEventTime.clear();

    const res = applyCueStrike(cueBall, strike, cue, this.conditions.clothSpeed);
    this.lastStrikeResult = res;

    this.currentShotEvents.push({
      time: 0,
      type: res.isMiscue ? 'miscue' : 'cue_strike',
      ballA: cueBall.id,
      impulseSpeed: strike.cueSpeedMs,
      pos: v3Clone(res.contactPointWorld),
    });

    this.recordReplayFrame();
    this.recordRibbonSample();
    this.isSimulatingShot = true;

    return res;
  }

  /**
   * Advances real-time simulation by frameDeltaSec (clamped against spiral-of-death),
   * returning newly emitted PhysicsEvents during this render frame for low-latency audio.
   */
  public stepRealtime(frameDeltaSec: number, speedMultiplier = 1.0): PhysicsEvent[] {
    if (!this.isSimulatingShot) return [];

    const clampedDelta = Math.min(0.08, Math.max(0, frameDeltaSec)) * speedMultiplier;
    this.accumulator += clampedDelta;

    const prevEventCount = this.currentShotEvents.length;
    let substeps = 0;
    const maxSubsteps = Math.ceil(0.1 * PHYSICS_HZ * Math.max(1, speedMultiplier));

    while (this.accumulator >= FIXED_DT && substeps < maxSubsteps) {
      this.stepSingleSubstep(FIXED_DT, true);
      this.accumulator -= FIXED_DT;
      substeps++;

      if (areAllBallsSettled(this.balls) || this.simTime > 28.0) {
        this.forceSettleRemaining();
        this.recordReplayFrame();
        this.recordRibbonSample();
        this.isSimulatingShot = false;
        this.accumulator = 0;
        break;
      }
    }

    return this.currentShotEvents.slice(prevEventCount);
  }

  /**
   * Runs an entire shot synchronously to completion (used by Tactical AI rollouts & unit tests).
   */
  public simulateFullShotSync(
    strike: StrikeInput,
    cue: CueSpec,
    recordReplay = false,
    maxSimSeconds = 22.0
  ): {
    strikeResult: StrikeResult;
    events: PhysicsEvent[];
    postBalls: BallState[];
    duration: number;
  } {
    const strikeResult = this.executeStrike(strike, cue);
    const maxSteps = Math.ceil(maxSimSeconds * PHYSICS_HZ);

    for (let step = 0; step < maxSteps; step++) {
      this.stepSingleSubstep(FIXED_DT, recordReplay);
      if ((step & 7) === 0 && areAllBallsSettled(this.balls)) {
        break;
      }
    }
    this.forceSettleRemaining();
    if (recordReplay) {
      this.recordReplayFrame();
      this.recordRibbonSample();
    }
    this.isSimulatingShot = false;

    return {
      strikeResult,
      events: [...this.currentShotEvents],
      postBalls: cloneBalls(this.balls),
      duration: this.simTime,
    };
  }

  /**
   * Non-mutating physics rollout for Training Mode trajectory & throw/squirt/swerve preview.
   */
  public predictAimTrajectory(strike: StrikeInput, cue: CueSpec): AimPredictionResult {
    const simBalls = cloneBalls(this.balls);
    const cueBall = simBalls.find((b) => b.id === strike.cueBallId && b.phase !== 'potted');
    if (!cueBall) {
      return {
        squirtAngleRad: 0,
        isMiscueWarning: false,
        cueBallPath: [],
        firstTargetBallId: null,
        ghostBallCenter: null,
        targetBallPath: [],
      };
    }

    const res = applyCueStrike(cueBall, strike, cue, this.conditions.clothSpeed);
    const cueBallPath: TrajectorySample[] = [
      {
        ballId: cueBall.id,
        t: 0,
        x: cueBall.pos.x,
        y: cueBall.pos.y,
        z: cueBall.pos.z,
        phase: cueBall.phase,
      },
    ];
    const targetBallPath: TrajectorySample[] = [];
    let firstTargetBallId: number | null = null;
    let ghostBallCenter: { x: number; y: number; z: number } | null = null;

    const events: PhysicsEvent[] = [];
    const pairMap = new Map<number, number>();
    const cushionMap = new Map<number, number>();

    // Use 1000Hz preview step for ultra-fast (< 0.8 ms) live HUD update at 160 FPS
    const previewDt = 0.001;
    const maxPreviewSteps = 2200; // 2.2 seconds ahead
    let ballHits = 0;
    let railHits = 0;

    for (let step = 1; step <= maxPreviewSteps; step++) {
      const t = step * previewDt;
      const prevEvtLen = events.length;

      for (let i = 0; i < simBalls.length; i++) {
        stepBallClothDynamics(
          simBalls[i],
          previewDt,
          this.table,
          this.conditions.clothSpeed,
          t,
          events
        );
      }
      resolveBallCollisions(
        simBalls,
        this.conditions.ballFrictionCoeff,
        t,
        events,
        pairMap
      );
      for (let i = 0; i < simBalls.length; i++) {
        resolveCushionCollisions(
          simBalls[i],
          this.table,
          this.conditions.cushionRestitutionScale,
          t,
          events,
          cushionMap
        );
        stepPocketGravityAndCapture(simBalls[i], previewDt, this.table, t, events);
      }

      for (let e = prevEvtLen; e < events.length; e++) {
        const ev = events[e];
        if (ev.type === 'ball_ball' && (ev.ballA === cueBall.id || ev.ballB === cueBall.id)) {
          ballHits++;
          if (firstTargetBallId === null) {
            firstTargetBallId = ev.ballA === cueBall.id ? ev.ballB! : ev.ballA;
            ghostBallCenter = { x: cueBall.pos.x, y: cueBall.pos.y, z: cueBall.pos.z };
            const tb = simBalls.find((b) => b.id === firstTargetBallId);
            if (tb) {
              targetBallPath.push({
                ballId: tb.id,
                t,
                x: tb.pos.x,
                y: tb.pos.y,
                z: tb.pos.z,
                phase: tb.phase,
              });
            }
          }
        } else if (ev.type === 'ball_cushion' && ev.ballA === cueBall.id) {
          railHits++;
        }
      }

      if (step % 12 === 0) {
        if (cueBall.phase !== 'potted') {
          cueBallPath.push({
            ballId: cueBall.id,
            t,
            x: cueBall.pos.x,
            y: cueBall.pos.y,
            z: cueBall.pos.z,
            phase: cueBall.phase,
          });
        }
        if (firstTargetBallId !== null) {
          const tb = simBalls.find((b) => b.id === firstTargetBallId);
          if (tb && tb.phase !== 'potted' && tb.phase !== 'stationary') {
            targetBallPath.push({
              ballId: tb.id,
              t,
              x: tb.pos.x,
              y: tb.pos.y,
              z: tb.pos.z,
              phase: tb.phase,
            });
          }
        }
      }

      if (ballHits >= 2 || railHits >= 4 || areAllBallsSettled(simBalls)) {
        break;
      }
    }

    return {
      squirtAngleRad: res.squirtAngleRad,
      isMiscueWarning: res.isMiscue,
      cueBallPath,
      firstTargetBallId,
      ghostBallCenter,
      targetBallPath,
    };
  }

  private stepSingleSubstep(dt: number, recordFrames: boolean): void {
    this.simTime += dt;

    for (let i = 0; i < this.balls.length; i++) {
      stepBallClothDynamics(
        this.balls[i],
        dt,
        this.table,
        this.conditions.clothSpeed,
        this.simTime,
        this.currentShotEvents
      );
    }

    resolveBallCollisions(
      this.balls,
      this.conditions.ballFrictionCoeff,
      this.simTime,
      this.currentShotEvents,
      this.lastPairEventTime
    );

    for (let i = 0; i < this.balls.length; i++) {
      resolveCushionCollisions(
        this.balls[i],
        this.table,
        this.conditions.cushionRestitutionScale,
        this.simTime,
        this.currentShotEvents,
        this.lastCushionEventTime
      );
      stepPocketGravityAndCapture(
        this.balls[i],
        dt,
        this.table,
        this.simTime,
        this.currentShotEvents
      );
    }

    if (recordFrames) {
      // 120 Hz replay capture
      if (this.simTime - this.lastReplaySampleTime >= 1 / 120) {
        this.recordReplayFrame();
      }
      // 100 Hz cue-ball trajectory ribbon
      if (this.simTime - this.lastRibbonSampleTime >= 0.01) {
        this.recordRibbonSample();
      }
    }
  }

  private forceSettleRemaining(): void {
    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      if (b.phase !== 'potted' && b.phase !== 'off_table') {
        if (b.offTableSince !== undefined) {
          b.phase = 'off_table';
        } else if (b.phase === 'falling_pocket') {
          b.phase = 'potted';
          this.currentShotEvents.push({
            time: this.simTime,
            type: 'ball_potted',
            ballA: b.id,
            pocketIndex: b.pottedPocketId ?? 0,
            impulseSpeed: v3Len(b.vel),
            pos: v3Clone(b.pos),
          });
        } else {
          b.pos.y = b.radius;
          b.phase = 'stationary';
        }
        b.vel = { x: 0, y: 0, z: 0 };
        b.angVel = { x: 0, y: 0, z: 0 };
      }
    }
  }

  private recordReplayFrame(): void {
    this.lastReplaySampleTime = this.simTime;
    this.currentReplayFrames.push({
      time: this.simTime,
      balls: this.balls.map((b) => ({
        id: b.id,
        x: b.pos.x,
        y: b.pos.y,
        z: b.pos.z,
        qx: b.orientation.x,
        qy: b.orientation.y,
        qz: b.orientation.z,
        qw: b.orientation.w,
        phase: b.phase,
        wx: b.angVel.x,
        wy: b.angVel.y,
        wz: b.angVel.z,
        speed: v3Len(b.vel),
      })),
    });
  }

  private recordRibbonSample(): void {
    const cb = this.balls.find((b) => b.id === this.activeCueBallId);
    if (!cb || cb.phase === 'potted') return;
    this.lastRibbonSampleTime = this.simTime;
    this.currentCueBallRibbon.push({
      ballId: cb.id,
      t: this.simTime,
      x: cb.pos.x,
      y: cb.pos.y,
      z: cb.pos.z,
      phase: cb.phase,
    });
  }
}

/**
 * Validates whether a ball of given radius can be legally placed at (x, z)
 * without overlapping cushions, pocket holes, or any other active ball,
 * plus optional zone restriction (anywhere, behind_head_string, d_zone).
 */
export function isValidBallPlacement(
  x: number,
  z: number,
  ballId: number,
  balls: BallState[],
  table: TableBlueprint,
  zone: 'anywhere' | 'behind_head_string' | 'd_zone' = 'anywhere'
): boolean {
  const R = table.ballDiameter / 2;
  const hx = table.playLength / 2 - R - 0.002;
  const hz = table.playWidth / 2 - R - 0.002;

  if (x < -hx || x > hx || z < -hz || z > hz) return false;

  // Must not sit inside any circular pocket drop hole (prevents ball-in-hand dropping into corner throat!)
  if (table.hasPockets) {
    for (let i = 0; i < table.pockets.length; i++) {
      const p = table.pockets[i];
      const dx = x - p.fallCenterX;
      const dz = z - p.fallCenterZ;
      const safeR = p.fallRadius + R * 0.28;
      if (dx * dx + dz * dz < safeR * safeR) return false;
    }
  }

  if (zone === 'behind_head_string') {
    if (x > table.headStringX + 1e-4) return false;
  } else if (zone === 'd_zone' && table.dZoneRadius > 0) {
    // Snooker D-Zone: x <= headStringX AND (x - headStringX)^2 + z^2 <= dZoneRadius^2
    if (x > table.headStringX + 1e-4) return false;
    const dx = x - table.headStringX;
    if (dx * dx + z * z > table.dZoneRadius * table.dZoneRadius + 1e-5) return false;
  }

  // Must not overlap any active ball
  const minSep = table.ballDiameter + 0.0008;
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.id === ballId || b.phase === 'potted' || b.phase === 'off_table') continue;
    const dx = x - b.pos.x;
    const dz = z - b.pos.z;
    if (dx * dx + dz * dz < minSep * minSep) return false;
  }

  return true;
}
