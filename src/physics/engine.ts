import { CLOTH_PHYSICS } from '../core/equipment';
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
import {
  CushionEpisodeState,
  stepCushionViscoelasticContact,
} from './cushions';
import { stepPocketGravityAndCapture } from './pockets';
import { quatClone, v3Clone, v3Len } from './vec3';

export const PHYSICS_HZ = 2000;
export const FIXED_DT = 1 / PHYSICS_HZ; // 0.0005 s
export const CUSHION_MICRO_SUBSTEPS = 8; // 16000 Hz (0.0625 ms) continuous viscoelastic rail/jaw ODE

function isInCushionPocketBand(
  b: BallState,
  table: TableBlueprint,
  episodes: Map<number, CushionEpisodeState>
): boolean {
  if (b.phase === 'stationary' || b.phase === 'potted' || b.phase === 'off_table') {
    return false;
  }
  if (episodes.has(b.id) || b.phase === 'falling_pocket') return true;
  const bandMargin = b.radius * 2.25;
  return (
    Math.abs(b.pos.x) >= table.playLength * 0.5 - bandMargin ||
    Math.abs(b.pos.z) >= table.playWidth * 0.5 - bandMargin
  );
}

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
    pocketEntrySpeed: b.pocketEntrySpeed,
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
  private cushionEpisodes = new Map<number, CushionEpisodeState>();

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
    this.cushionEpisodes.clear();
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
    this.cushionEpisodes.clear();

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
    const previewEpisodes = new Map<number, CushionEpisodeState>();

    // Use exact 2000Hz FIXED_DT (0.0005 s) + 8000Hz rail/jaw micro-substeps so preview matches live shots 1:1!
    const previewDt = FIXED_DT;
    const maxPreviewSteps = 4400; // 2.2 seconds ahead at 2000 Hz
    const rollFriction = CLOTH_PHYSICS[this.conditions.clothSpeed].rollingFriction;
    let ballHits = 0;
    let railHits = 0;
    let targetPathLenM = 0;

    for (let step = 1; step <= maxPreviewSteps; step++) {
      const t = step * previewDt;
      const prevEvtLen = events.length;
      const prevCbX = cueBall.pos.x;
      const prevCbY = cueBall.pos.y;
      const prevCbZ = cueBall.pos.z;

      const baseT = (step - 1) * previewDt;
      const microDt = previewDt / CUSHION_MICRO_SUBSTEPS;
      for (let i = 0; i < simBalls.length; i++) {
        const b = simBalls[i];
        if (isInCushionPocketBand(b, this.table, previewEpisodes)) {
          for (let m = 1; m <= CUSHION_MICRO_SUBSTEPS; m++) {
            const tm = baseT + m * microDt;
            stepBallClothDynamics(
              b,
              microDt,
              this.table,
              this.conditions.clothSpeed,
              tm,
              events,
              this.conditions.hallTheme
            );
            stepCushionViscoelasticContact(
              b,
              microDt,
              this.table,
              this.conditions.cushionRestitutionScale,
              tm,
              events,
              cushionMap,
              previewEpisodes
            );
            stepPocketGravityAndCapture(
              b,
              microDt,
              this.table,
              tm,
              events,
              rollFriction
            );
          }
        } else {
          stepBallClothDynamics(
            b,
            previewDt,
            this.table,
            this.conditions.clothSpeed,
            t,
            events,
            this.conditions.hallTheme
          );
        }
      }

      // Compute exact sub-step sphere-sphere tangency TOI tau in [0, 1] BEFORE discrete collision separation!
      let pendingExactGhost: { x: number; y: number; z: number } | null = null;
      let pendingTargetPrePos: { id: number; x: number; y: number; z: number } | null = null;
      if (firstTargetBallId === null && cueBall.phase !== 'potted' && cueBall.phase !== 'off_table') {
        let bestAlpha = 2.0;
        for (let i = 0; i < simBalls.length; i++) {
          const ob = simBalls[i];
          if (ob.id === cueBall.id || ob.phase === 'potted' || ob.phase === 'off_table') continue;
          const minD = cueBall.radius + ob.radius;
          const dx1 = cueBall.pos.x - ob.pos.x;
          const dy1 = cueBall.pos.y - ob.pos.y;
          const dz1 = cueBall.pos.z - ob.pos.z;
          if (dx1 * dx1 + dy1 * dy1 + dz1 * dz1 > (minD + 0.00002) * (minD + 0.00002)) continue;
          // Linear interpolation between (prevCb, ob) and (cueBall.pos, ob)
          const mx = cueBall.pos.x - prevCbX;
          const my = cueBall.pos.y - prevCbY;
          const mz = cueBall.pos.z - prevCbZ;
          const px = prevCbX - ob.pos.x;
          const py = prevCbY - ob.pos.y;
          const pz = prevCbZ - ob.pos.z;
          const qa = mx * mx + my * my + mz * mz;
          let alpha = 1.0;
          if (qa > 1e-12) {
            const qb = 2 * (px * mx + py * my + pz * mz);
            const qc = px * px + py * py + pz * pz - minD * minD;
            const disc = qb * qb - 4 * qa * qc;
            if (disc >= 0) {
              const r = (-qb - Math.sqrt(disc)) / (2 * qa);
              alpha = Math.max(0, Math.min(1, r));
            }
          }
          if (alpha < bestAlpha) {
            bestAlpha = alpha;
            pendingExactGhost = {
              x: prevCbX + mx * alpha,
              y: prevCbY + my * alpha,
              z: prevCbZ + mz * alpha,
            };
            pendingTargetPrePos = { id: ob.id, x: ob.pos.x, y: ob.pos.y, z: ob.pos.z };
          }
        }
      }

      resolveBallCollisions(
        simBalls,
        this.conditions.ballFrictionCoeff,
        t,
        events,
        pairMap
      );

      let recordCbNow = false;
      let recordTbNow = false;
      for (let e = prevEvtLen; e < events.length; e++) {
        const ev = events[e];
        if (ev.type === 'ball_ball' && (ev.ballA === cueBall.id || ev.ballB === cueBall.id)) {
          ballHits++;
          recordCbNow = true;
          if (firstTargetBallId === null) {
            firstTargetBallId = ev.ballA === cueBall.id ? ev.ballB! : ev.ballA;
            ghostBallCenter =
              pendingExactGhost && pendingTargetPrePos?.id === firstTargetBallId
                ? pendingExactGhost
                : { x: cueBall.pos.x, y: cueBall.pos.y, z: cueBall.pos.z };
            cueBallPath.push({
              ballId: cueBall.id,
              t,
              x: ghostBallCenter.x,
              y: ghostBallCenter.y,
              z: ghostBallCenter.z,
              phase: cueBall.phase,
            });
            const tb = simBalls.find((b) => b.id === firstTargetBallId);
            if (tb) {
              const startX =
                pendingTargetPrePos?.id === tb.id ? pendingTargetPrePos.x : tb.pos.x;
              const startY =
                pendingTargetPrePos?.id === tb.id ? pendingTargetPrePos.y : tb.pos.y;
              const startZ =
                pendingTargetPrePos?.id === tb.id ? pendingTargetPrePos.z : tb.pos.z;
              targetBallPath.push({
                ballId: tb.id,
                t,
                x: startX,
                y: startY,
                z: startZ,
                phase: tb.phase,
              });
            }
          }
        } else if (ev.type === 'ball_cushion' || ev.type === 'ball_jaw') {
          if (ev.ballA === cueBall.id) {
            railHits++;
            recordCbNow = true;
          } else if (ev.ballA === firstTargetBallId) {
            recordTbNow = true;
          }
        } else if (ev.type === 'ball_potted' && ev.ballA === firstTargetBallId) {
          recordTbNow = true;
        }
      }

      if (recordCbNow || recordTbNow || step % 8 === 0) {
        if ((recordCbNow || step % 8 === 0) && ballHits < 2 && cueBall.phase !== 'potted') {
          cueBallPath.push({
            ballId: cueBall.id,
            t,
            x: cueBall.pos.x,
            y: cueBall.pos.y,
            z: cueBall.pos.z,
            phase: cueBall.phase,
          });
        }
        if (firstTargetBallId !== null && (recordTbNow || step % 8 === 0)) {
          const tb = simBalls.find((b) => b.id === firstTargetBallId);
          if (tb && (recordTbNow || (tb.phase !== 'potted' && tb.phase !== 'stationary'))) {
            const prevPt = targetBallPath[targetBallPath.length - 1];
            if (prevPt) {
              targetPathLenM += Math.hypot(tb.pos.x - prevPt.x, tb.pos.z - prevPt.z);
            }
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

      const tbActive =
        firstTargetBallId !== null
          ? simBalls.find((b) => b.id === firstTargetBallId)
          : null;
      const tbDone =
        !tbActive ||
        tbActive.phase === 'potted' ||
        tbActive.phase === 'stationary' ||
        targetPathLenM >= 3.4;

      if (
        (ballHits >= 2 && tbDone) ||
        (railHits >= 4 && tbDone) ||
        areAllBallsSettled(simBalls)
      ) {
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
    const baseTime = this.simTime;
    this.simTime += dt;
    const rollFriction = CLOTH_PHYSICS[this.conditions.clothSpeed].rollingFriction;
    const microDt = dt / CUSHION_MICRO_SUBSTEPS;

    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      if (isInCushionPocketBand(b, this.table, this.cushionEpisodes)) {
        for (let m = 1; m <= CUSHION_MICRO_SUBSTEPS; m++) {
          const tm = baseTime + m * microDt;
          stepBallClothDynamics(
            b,
            microDt,
            this.table,
            this.conditions.clothSpeed,
            tm,
            this.currentShotEvents,
            this.conditions.hallTheme
          );
          stepCushionViscoelasticContact(
            b,
            microDt,
            this.table,
            this.conditions.cushionRestitutionScale,
            tm,
            this.currentShotEvents,
            this.lastCushionEventTime,
            this.cushionEpisodes
          );
          stepPocketGravityAndCapture(
            b,
            microDt,
            this.table,
            tm,
            this.currentShotEvents,
            rollFriction
          );
        }
      } else {
        stepBallClothDynamics(
          b,
          dt,
          this.table,
          this.conditions.clothSpeed,
          this.simTime,
          this.currentShotEvents,
          this.conditions.hallTheme
        );
      }
    }

    resolveBallCollisions(
      this.balls,
      this.conditions.ballFrictionCoeff,
      this.simTime,
      this.currentShotEvents,
      this.lastPairEventTime
    );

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
