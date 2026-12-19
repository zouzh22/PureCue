import {
  BallState,
  CustomRuleConfig,
  DisciplineId,
  GameMode,
  PhysicsEvent,
  TableBlueprint,
  Vec2,
} from '../core/types';
import { cloneBalls, isValidBallPlacement } from '../physics/engine';
import { quatIdentity } from '../physics/vec3';
import { DrillGoalSpec } from './drills';
import { buildOpeningRack, getSnookerColorSpots } from './rackBuilder';

export type PoolGroup = 'solids' | 'stripes' | null;

export interface FoulDecisionOption {
  id: 'play_on' | 'replay_here' | 'replay_opponent' | 'free_ball';
  hotkey?: '5' | '6' | '7';
  labelZh: string;
  descriptionZh: string;
}

export interface SnookerBreakTallyItem {
  key: string;
  colorHex: string;
  pointValue: number;
  count: number;
}

export type SnookerTimelineBead =
  | {
      kind: 'pot';
      player: 0 | 1;
      ballId: number;
      colorHex: string;
      pointValue: number;
    }
  | { kind: 'turn_switch'; player: 0 | 1 };

export interface ShotOutcomeSummary {
  isLegal: boolean;
  isFoul: boolean;
  foulReasonZh: string | null;
  pointsAwarded: number;
  foulPointsToOpponent: number;
  turnContinues: boolean;
  frameOver: boolean;
  matchOver: boolean;
  frameWinnerIndex: number | null;
  bannerTitleZh: string;
  bannerDetailZh: string;
  isSnookeredAfterFoul?: boolean;
  isFoulAndMiss?: boolean;
  foulDecisions?: FoulDecisionOption[];
}

export interface RuleEngineStateSnapshot {
  currentPlayer: 0 | 1;
  scores: [number, number];
  framesWon: [number, number];
  currentBreak: number;
  highestBreaks: [number, number];
  consecutiveFouls: [number, number];
  isBreakShot: boolean;
  activeCueBallId: number;
  ballInHand: false | 'anywhere' | 'behind_head_string' | 'd_zone';
  poolOpenTable: boolean;
  playerGroups: [PoolGroup, PoolGroup];
  calledPocketIndex: number | null;
  calledPocketLocked: boolean;
  pushOutAvailable: boolean;
  snookerOnRed: boolean;
  nominatedColorId: number;
  snookerNominationLocked: boolean;
  nominatedFreeBallId: number | null;
  freeBallNominationLocked: boolean;
  clearanceColorIndex: number;
  isInClearancePhase: boolean;
  isFreeBallActive: boolean;
  snookerBreakTallies: SnookerBreakTallyItem[];
  snookerFrameTimeline: SnookerTimelineBead[];
  frameOver: boolean;
  matchOver: boolean;
  winnerIndex: number | null;
  shotCount: number;
}

export class CueSportRuleEngine {
  public static readonly PYRAMID_FRAME_TARGET = 8;

  public discipline: DisciplineId;
  public mode: GameMode;
  public config: CustomRuleConfig;
  public table: TableBlueprint;
  public drillGoal: DrillGoalSpec | null = null;

  public playerNames: [string, string] = ['Alice', 'Bob'];
  public currentPlayer: 0 | 1 = 0;
  public scores: [number, number] = [0, 0]; // Points in Snooker/Carom/Pyramid, balls pocketed display in Pool
  public framesWon: [number, number] = [0, 0];
  public currentBreak = 0;
  public highestBreaks: [number, number] = [0, 0];
  public consecutiveFouls: [number, number] = [0, 0];

  public isBreakShot = true;
  public activeCueBallId = 0;
  public ballInHand: false | 'anywhere' | 'behind_head_string' | 'd_zone' = 'behind_head_string';

  // 8-Ball state
  public poolOpenTable = true;
  public playerGroups: [PoolGroup, PoolGroup] = [null, null];
  public calledPocketIndex: number | null = null;
  public calledPocketLocked = false;

  // 9-Ball state
  public pushOutAvailable = false;

  // Snooker state
  public snookerOnRed = true;
  public nominatedColorId = 27; // Default Black (27); auto-detected or user-locked
  public snookerNominationLocked = false;
  public nominatedFreeBallId: number | null = null;
  public freeBallNominationLocked = false;
  public clearanceColorIndex = 0; // 0..5 -> 22..27
  public isInClearancePhase = false;
  public isFreeBallActive = false;
  public snookerBreakTallies: SnookerBreakTallyItem[] = [];
  public snookerFrameTimeline: SnookerTimelineBead[] = [];
  public pendingFoulRestoreBalls: BallState[] | null = null;
  public pendingFoulOffender: 0 | 1 | null = null;
  public pendingFoulPreSnapshot: RuleEngineStateSnapshot | null = null;

  public frameOver = false;
  public matchOver = false;
  public winnerIndex: number | null = null;
  public shotCount = 0;

  constructor(
    discipline: DisciplineId,
    mode: GameMode,
    config: CustomRuleConfig,
    table: TableBlueprint
  ) {
    this.discipline = discipline;
    this.mode = mode;
    this.config = { ...config };
    this.table = table;
    this.resetMatch();
  }

  public resetMatch(): void {
    this.framesWon = [0, 0];
    this.highestBreaks = [0, 0];
    this.matchOver = false;
    this.winnerIndex = null;
    this.startNewFrame(0);
  }

  public startNewFrame(breaker: 0 | 1 = 0): BallState[] {
    this.currentPlayer = breaker;
    this.scores = [0, 0];
    this.currentBreak = 0;
    this.consecutiveFouls = [0, 0];
    this.isBreakShot = true;
    this.poolOpenTable = true;
    this.playerGroups = [null, null];
    this.calledPocketIndex = null;
    this.calledPocketLocked = false;
    this.pushOutAvailable = false;
    this.snookerOnRed = true;
    this.nominatedColorId = 27;
    this.snookerNominationLocked = false;
    this.nominatedFreeBallId = null;
    this.freeBallNominationLocked = false;
    this.clearanceColorIndex = 0;
    this.isInClearancePhase = false;
    this.isFreeBallActive = false;
    this.snookerBreakTallies = [];
    this.snookerFrameTimeline = [];
    this.pendingFoulRestoreBalls = null;
    this.pendingFoulOffender = null;
    this.pendingFoulPreSnapshot = null;
    this.frameOver = false;
    this.shotCount = 0;

    if (this.discipline === 'carom3' || this.discipline === 'carom1') {
      this.activeCueBallId = breaker === 0 ? 0 : 1;
      this.ballInHand = false;
    } else if (this.discipline === 'snooker15' || this.discipline === 'snooker6') {
      this.activeCueBallId = 0;
      this.ballInHand = 'd_zone';
    } else {
      this.activeCueBallId = 0;
      this.ballInHand = 'behind_head_string';
    }

    return buildOpeningRack(
      this.discipline,
      this.table,
      100 + this.framesWon[0] * 17 + this.framesWon[1] * 31,
      breaker
    );
  }

  public isRulelessMode(): boolean {
    return this.mode === 'free_sandbox' || this.mode === 'practice';
  }

  public captureSnapshot(): RuleEngineStateSnapshot {
    return {
      currentPlayer: this.currentPlayer,
      scores: [this.scores[0], this.scores[1]],
      framesWon: [this.framesWon[0], this.framesWon[1]],
      currentBreak: this.currentBreak,
      highestBreaks: [this.highestBreaks[0], this.highestBreaks[1]],
      consecutiveFouls: [this.consecutiveFouls[0], this.consecutiveFouls[1]],
      isBreakShot: this.isBreakShot,
      activeCueBallId: this.activeCueBallId,
      ballInHand: this.ballInHand,
      poolOpenTable: this.poolOpenTable,
      playerGroups: [this.playerGroups[0], this.playerGroups[1]],
      calledPocketIndex: this.calledPocketIndex,
      calledPocketLocked: this.calledPocketLocked,
      pushOutAvailable: this.pushOutAvailable,
      snookerOnRed: this.snookerOnRed,
      nominatedColorId: this.nominatedColorId,
      snookerNominationLocked: this.snookerNominationLocked,
      nominatedFreeBallId: this.nominatedFreeBallId,
      freeBallNominationLocked: this.freeBallNominationLocked,
      clearanceColorIndex: this.clearanceColorIndex,
      isInClearancePhase: this.isInClearancePhase,
      isFreeBallActive: this.isFreeBallActive,
      snookerBreakTallies: this.snookerBreakTallies.map((t) => ({ ...t })),
      snookerFrameTimeline: this.snookerFrameTimeline.map((b) => ({ ...b })),
      frameOver: this.frameOver,
      matchOver: this.matchOver,
      winnerIndex: this.winnerIndex,
      shotCount: this.shotCount,
    };
  }

  public restoreSnapshot(snap: RuleEngineStateSnapshot): void {
    this.currentPlayer = snap.currentPlayer;
    this.scores = [snap.scores[0], snap.scores[1]];
    this.framesWon = [snap.framesWon[0], snap.framesWon[1]];
    this.currentBreak = snap.currentBreak;
    this.highestBreaks = [snap.highestBreaks[0], snap.highestBreaks[1]];
    this.consecutiveFouls = [snap.consecutiveFouls[0], snap.consecutiveFouls[1]];
    this.isBreakShot = snap.isBreakShot;
    this.activeCueBallId = snap.activeCueBallId;
    this.ballInHand = snap.ballInHand;
    this.poolOpenTable = snap.poolOpenTable;
    this.playerGroups = [snap.playerGroups[0], snap.playerGroups[1]];
    this.calledPocketIndex = snap.calledPocketIndex;
    this.calledPocketLocked = snap.calledPocketLocked ?? false;
    this.pushOutAvailable = snap.pushOutAvailable;
    this.snookerOnRed = snap.snookerOnRed;
    this.nominatedColorId = snap.nominatedColorId;
    this.snookerNominationLocked = snap.snookerNominationLocked ?? false;
    this.nominatedFreeBallId = snap.nominatedFreeBallId ?? null;
    this.freeBallNominationLocked = snap.freeBallNominationLocked ?? false;
    this.clearanceColorIndex = snap.clearanceColorIndex;
    this.isInClearancePhase = snap.isInClearancePhase;
    this.isFreeBallActive = snap.isFreeBallActive;
    this.snookerBreakTallies = (snap.snookerBreakTallies ?? []).map((t) => ({ ...t }));
    this.snookerFrameTimeline = (snap.snookerFrameTimeline ?? []).map((b) => ({ ...b }));
    this.frameOver = snap.frameOver;
    this.matchOver = snap.matchOver;
    this.winnerIndex = snap.winnerIndex;
    this.shotCount = snap.shotCount;
  }

  /**
   * Returns list of currently legal target ball IDs for the active player (used by HUD & Tactical AI).
   */
  public getLegalTargetBallIds(balls: BallState[]): number[] {
    const active = balls.filter(
      (b) => b.phase !== 'potted' && b.phase !== 'off_table' && b.id !== this.activeCueBallId
    );
    if (active.length === 0) return [];

    if (this.isRulelessMode()) {
      return active.map((b) => b.id);
    }

    switch (this.discipline) {
      case 'heyball':
      case 'american8': {
        if (this.poolOpenTable) {
          const nonEight = active.filter((b) => b.id !== 8).map((b) => b.id);
          return nonEight.length > 0 ? nonEight : [8];
        }
        const grp = this.playerGroups[this.currentPlayer];
        const myBalls = active.filter((b) => b.spec.group === grp).map((b) => b.id);
        return myBalls.length > 0 ? myBalls : active.filter((b) => b.id === 8).map((b) => b.id);
      }

      case 'american9': {
        let lowest = Infinity;
        for (const b of active) {
          if (b.id < lowest) lowest = b.id;
        }
        return lowest < Infinity ? [lowest] : [];
      }

      case 'snooker15':
      case 'snooker6': {
        const reds = active.filter((b) => b.spec.group === 'red').map((b) => b.id);
        let realOnIds: number[];
        if (this.isInClearancePhase || (reds.length === 0 && this.snookerOnRed)) {
          this.isInClearancePhase = true;
          const colorsLeft = active
            .filter((b) => b.spec.group === 'color')
            .sort((a, b) => a.id - b.id);
          realOnIds = colorsLeft.length > 0 ? [colorsLeft[0].id] : [];
        } else if (this.snookerOnRed) {
          realOnIds = reds;
        } else {
          // Strictly only the nominated colour is "on" per WPBSA Section 3 Rule 6!
          const hasNom = active.some((b) => b.id === this.nominatedColorId);
          if (hasNom) {
            realOnIds = [this.nominatedColorId];
          } else {
            const colorsLeft = active
              .filter((b) => b.spec.group === 'color')
              .sort((a, b) => b.id - a.id);
            realOnIds = colorsLeft.length > 0 ? [colorsLeft[0].id] : [];
          }
        }

        if (this.isFreeBallActive) {
          if (
            this.nominatedFreeBallId !== null &&
            active.some((b) => b.id === this.nominatedFreeBallId)
          ) {
            return Array.from(new Set([this.nominatedFreeBallId, ...realOnIds]));
          }
          return active.map((b) => b.id);
        }
        return realOnIds;
      }

      case 'pyramid': {
        return active.map((b) => b.id);
      }

      case 'carom3':
      case 'carom1': {
        // Official UMB Article 13: Opening break MUST contact the Red ball (#2) first!
        if (this.isBreakShot) {
          return active.some((b) => b.id === 2) ? [2] : active.map((b) => b.id);
        }
        return active.map((b) => b.id);
      }
    }
  }

  /**
   * Computes WPBSA-exact Snooker broadcast scoreboard metrics:
   * - `remaining`: Exact maximum points remaining on the table (conserving `8*reds + 27` on Red,
   *   `8*reds + 34` when shooting a nominated colour after potting a Red, exact sum of remaining
   *   colours during clearance, plus Free Ball value when Free Ball is active).
   * - `diff`: Absolute score difference `|scores[0] - scores[1]|`.
   * - `isOver` / `overPoints`: Whether the leading player has passed the clinch line (`diff > remaining`)
   *   and by how many points (`diff - remaining`).
   * - `snookersRequired`: Minimum foul snookers required by the trailing player (`ceil(overPoints / minFoul)`
   *   where `minFoul = max(4, lowestActiveBallPoints)` -> 4, 5, 6, or 7).
   * - `pointsToClinch`: Exact discrete minimum points the current leader (or breaker at 0:0) needs to score
   *   along the legal table sequence so `newLead > opponentMaxRemainingAfterTurn`.
   */
  public computeSnookerScoreMetrics(balls: BallState[]): {
    remaining: number;
    diff: number;
    leaderIndex: 0 | 1 | null;
    isOver: boolean;
    overPoints: number;
    snookersRequired: number;
    minFoulPoints: number;
    pointsToClinch: number;
  } {
    const active = balls.filter(
      (b) => b.id !== 0 && b.phase !== 'potted' && b.phase !== 'off_table'
    );
    const redsLeft = active.filter((b) => b.spec.group === 'red').length;
    const activeColors = active
      .filter((b) => b.spec.group === 'color')
      .sort((a, b) => a.spec.pointValue - b.spec.pointValue);
    const colorsSum = activeColors.reduce((acc, b) => acc + b.spec.pointValue, 0);

    const inClearance = this.isInClearancePhase || (redsLeft === 0 && this.snookerOnRed);

    let remaining = 0;
    if (active.length === 0) {
      remaining = 0;
    } else if (inClearance) {
      const freeBonus =
        this.isFreeBallActive && activeColors.length > 0 ? activeColors[0].spec.pointValue : 0;
      remaining = colorsSum + freeBonus;
    } else if (this.snookerOnRed) {
      remaining = redsLeft * 8 + colorsSum + (this.isFreeBallActive ? 8 : 0);
    } else {
      // Currently shooting nominated colour after potting a red (7 max for this colour + 8*redsLeft + 27)!
      remaining = 7 + redsLeft * 8 + colorsSum;
    }

    const s0 = this.scores[0];
    const s1 = this.scores[1];
    const diff = Math.abs(s0 - s1);
    const leaderIndex: 0 | 1 | null = s0 > s1 ? 0 : s1 > s0 ? 1 : null;

    let lowestBallVal = 7;
    if (redsLeft > 0) {
      lowestBallVal = 1;
    } else if (activeColors.length > 0) {
      lowestBallVal = activeColors[0].spec.pointValue;
    }
    const minFoulPoints = Math.max(4, lowestBallVal);

    const isOver = diff > remaining;
    const overPoints = isOver ? diff - remaining : 0;
    const snookersRequired = isOver ? Math.ceil(overPoints / minFoulPoints) : 0;

    // Simulate exact discrete WPBSA maximum-efficiency scoring steps for the leader (or tied shooter)
    // until `simLead > opponentMaxRemainingIfTurnEndsNow`!
    let pointsToClinch = 0;
    if (!isOver && remaining > 0) {
      const steps: Array<{ gain: number; oppRemAfter: number }> = [];
      let simReds = redsLeft;
      if (!inClearance) {
        if (this.isFreeBallActive && this.snookerOnRed) {
          steps.push({ gain: 1, oppRemAfter: simReds * 8 + colorsSum });
          steps.push({ gain: 7, oppRemAfter: simReds * 8 + colorsSum });
        } else if (!this.snookerOnRed) {
          // Finish current nominated colour (max 7 = Black)
          steps.push({ gain: 7, oppRemAfter: simReds * 8 + colorsSum });
        }
        while (simReds > 0) {
          simReds--;
          const remAfterRed = simReds * 8 + colorsSum;
          steps.push({ gain: 1, oppRemAfter: remAfterRed });
          steps.push({ gain: 7, oppRemAfter: remAfterRed });
        }
        let remColors = colorsSum;
        for (const c of activeColors) {
          remColors -= c.spec.pointValue;
          steps.push({ gain: c.spec.pointValue, oppRemAfter: remColors });
        }
      } else {
        let remColors = colorsSum;
        if (this.isFreeBallActive && activeColors.length > 0) {
          steps.push({ gain: activeColors[0].spec.pointValue, oppRemAfter: remColors });
        }
        for (const c of activeColors) {
          remColors -= c.spec.pointValue;
          steps.push({ gain: c.spec.pointValue, oppRemAfter: remColors });
        }
      }

      let accGain = 0;
      for (const st of steps) {
        accGain += st.gain;
        if (diff + accGain > st.oppRemAfter) {
          pointsToClinch = accGain;
          break;
        }
      }
      if (pointsToClinch === 0) {
        pointsToClinch = Math.max(1, remaining - diff + 1);
      }
    }

    return {
      remaining,
      diff,
      leaderIndex,
      isOver,
      overPoints,
      snookersRequired,
      minFoulPoints,
      pointsToClinch,
    };
  }

  /**
   * Returns selectable cue balls (vital for Free Russian Pyramid where ANY ball can be used as striker!).
   */
  public getSelectableCueBallIds(balls: BallState[]): number[] {
    const active = balls.filter((b) => b.phase !== 'potted' && b.phase !== 'off_table');
    if (this.isRulelessMode()) {
      if (this.discipline === 'pyramid') {
        return active.map((b) => b.id);
      }
      if (this.discipline === 'carom3' || this.discipline === 'carom1') {
        const caromCues = active.filter((b) => b.id === 0 || b.id === 1).map((b) => b.id);
        return caromCues.length > 0 ? caromCues : active.map((b) => b.id);
      }
      const cb = active.find((b) => b.id === 0);
      return cb ? [0] : active.map((b) => b.id);
    }
    if (
      this.discipline === 'pyramid' &&
      this.config.pyramidAnyCueBall &&
      (!this.isBreakShot || this.mode === 'drill')
    ) {
      return active.map((b) => b.id);
    }
    if (this.discipline === 'carom3' || this.discipline === 'carom1') {
      if (this.mode === 'drill') return [0];
      return [this.currentPlayer === 0 ? 0 : 1];
    }
    return [0];
  }

  public getSnookerBallNameZh(ballId: number): string {
    switch (ballId) {
      case 22:
        return '黄球(2分)';
      case 23:
        return '绿球(3分)';
      case 24:
        return '棕球(4分)';
      case 25:
        return '蓝球(5分)';
      case 26:
        return '粉球(6分)';
      case 27:
        return '黑球(7分)';
      default:
        return ballId === 0 ? '母球' : '红球(1分)';
    }
  }

  /**
   * Explicitly locks a Snooker nominated colour (22..27) or Free Ball target when clicked by the player.
   */
  public nominateSnookerColor(ballId: number, balls?: BallState[]): void {
    if (this.discipline !== 'snooker15' && this.discipline !== 'snooker6') return;
    if (this.isFreeBallActive && ballId !== 0) {
      if (this.snookerOnRed && !this.isInClearancePhase && ballId >= 1 && ballId <= 21) {
        return;
      }
      if (balls) {
        const targetBall = balls.find(
          (b) => b.id === ballId && b.phase !== 'potted' && b.phase !== 'off_table'
        );
        if (!targetBall) return;
        const savedFree = this.isFreeBallActive;
        this.isFreeBallActive = false;
        const realOn = this.getLegalTargetBallIds(balls);
        this.isFreeBallActive = savedFree;
        if (realOn.includes(ballId)) return;
      }
      this.nominatedFreeBallId = ballId;
      this.freeBallNominationLocked = true;
      return;
    }
    if (!this.snookerOnRed && !this.isInClearancePhase && ballId >= 22 && ballId <= 27) {
      this.nominatedColorId = ballId;
      this.snookerNominationLocked = true;
    }
  }

  /**
   * Explicitly selects/locks a called pocket (`0..5`) in 8-Ball / Heyball / Pyramid.
   */
  public selectCalledPocket(pocketIndex: number | null): void {
    if (!this.table.hasPockets) return;
    this.calledPocketIndex = pocketIndex;
    this.calledPocketLocked = pocketIndex !== null;
  }

  public isCallPocketRequiredNow(balls: BallState[]): boolean {
    if (!this.table.hasPockets || this.isRulelessMode() || this.isBreakShot) return false;
    if (this.discipline === 'heyball' || this.discipline === 'american8') {
      if (this.config.callPocket === 'all_shots') return true;
      if (this.config.callPocket === 'eight_only') {
        const legal = this.getLegalTargetBallIds(balls);
        return legal.length === 1 && legal[0] === 8;
      }
      return false;
    }
    if (this.discipline === 'pyramid') {
      return this.config.callPocket === 'all_shots';
    }
    return false;
  }

  public autoUpdateCalledPocketFromAim(
    balls: BallState[],
    aimAzimuthRad: number,
    predictedObjectPath?: Array<{ x: number; z: number }>,
    predictedFirstTargetId?: number | null
  ): void {
    if (!this.table.hasPockets || this.table.pockets.length === 0) return;
    if (this.calledPocketLocked && this.calledPocketIndex !== null) return;
    if (!this.isCallPocketRequiredNow(balls)) {
      if (!this.calledPocketLocked) {
        this.calledPocketIndex = null;
      }
      return;
    }

    const legal = this.getLegalTargetBallIds(balls);

    // 1. Exact 2000Hz physics rollout path (accounts for squirt, swerve, CIT/SIT throw, and multi-rail bank shots!):
    if (
      predictedObjectPath &&
      predictedObjectPath.length >= 2 &&
      (predictedFirstTargetId === undefined ||
        predictedFirstTargetId === null ||
        legal.includes(predictedFirstTargetId))
    ) {
      let closestPocketIdx = -1;
      let closestPocketRatio = 2.6;
      for (let k = Math.max(1, predictedObjectPath.length - 14); k < predictedObjectPath.length; k++) {
        const pt = predictedObjectPath[k];
        for (let i = 0; i < this.table.pockets.length; i++) {
          const p = this.table.pockets[i];
          const ratio =
            Math.hypot(pt.x - p.fallCenterX, pt.z - p.fallCenterZ) / Math.max(0.03, p.fallRadius);
          if (ratio < closestPocketRatio) {
            closestPocketRatio = ratio;
            closestPocketIdx = i;
          }
        }
      }
      if (closestPocketIdx >= 0) {
        this.calledPocketIndex = closestPocketIdx;
        return;
      }

      // Otherwise align with the final post-bank / post-impact velocity vector of `predictedObjectPath`
      const tailB = predictedObjectPath[predictedObjectPath.length - 1];
      const tailA = predictedObjectPath[Math.max(0, predictedObjectPath.length - 4)];
      const tdx = tailB.x - tailA.x;
      const tdz = tailB.z - tailA.z;
      const tLen = Math.hypot(tdx, tdz);
      if (tLen > 0.006) {
        const ux = tdx / tLen;
        const uz = tdz / tLen;
        let bestBankIdx = this.calledPocketIndex ?? 0;
        let bestBankAlign = -Infinity;
        for (let i = 0; i < this.table.pockets.length; i++) {
          const p = this.table.pockets[i];
          const px = p.mouthX - tailA.x;
          const pz = p.mouthZ - tailA.z;
          const d = Math.hypot(px, pz) || 1;
          const align = (px * ux + pz * uz) / d;
          if (align > bestBankAlign) {
            bestBankAlign = align;
            bestBankIdx = i;
          }
        }
        this.calledPocketIndex = bestBankIdx;
        return;
      }
    }

    const cb = balls.find(
      (b) => b.id === this.activeCueBallId && b.phase !== 'potted' && b.phase !== 'off_table'
    );
    if (!cb) return;

    const fx = Math.cos(aimAzimuthRad);
    const fz = Math.sin(aimAzimuthRad);

    // 2. Geometric fallback: find aimed legal object ball first; if found, pick pocket aligned with ghost-ball cut direction
    let aimedOb: BallState | null = null;
    let bestObPerp = 0.22;
    let bestObDist = Infinity;
    for (const b of balls) {
      if (b.phase === 'potted' || b.phase === 'off_table' || !legal.includes(b.id)) continue;
      const dx = b.pos.x - cb.pos.x;
      const dz = b.pos.z - cb.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1e-4) continue;
      const dot = (dx * fx + dz * fz) / dist;
      if (dot > 0.92) {
        const perp = Math.abs(dx * fz - dz * fx);
        if (perp < bestObPerp || (Math.abs(perp - bestObPerp) < 0.025 && dist < bestObDist)) {
          bestObPerp = perp;
          bestObDist = dist;
          aimedOb = b;
        }
      }
    }

    const refPos = aimedOb ? aimedOb.pos : cb.pos;
    let refFx = fx;
    let refFz = fz;
    if (aimedOb) {
      // Approximate ghost-ball impact vector onto aimed object ball
      const dx = aimedOb.pos.x - cb.pos.x;
      const dz = aimedOb.pos.z - cb.pos.z;
      const along = dx * fx + dz * fz;
      const signedPerp = dx * -fz + dz * fx;
      const D = this.table.ballDiameter;
      if (Math.abs(signedPerp) < D * 0.98 && along > 0) {
        const contactBack = Math.sqrt(Math.max(0, D * D - signedPerp * signedPerp));
        const gx = cb.pos.x + fx * (along - contactBack);
        const gz = cb.pos.z + fz * (along - contactBack);
        const cutX = aimedOb.pos.x - gx;
        const cutZ = aimedOb.pos.z - gz;
        const cutLen = Math.hypot(cutX, cutZ);
        if (cutLen > 1e-5) {
          refFx = cutX / cutLen;
          refFz = cutZ / cutLen;
        }
      }
    }

    let bestIdx = this.calledPocketIndex ?? 0;
    let bestScore = -Infinity;
    for (let i = 0; i < this.table.pockets.length; i++) {
      const p = this.table.pockets[i];
      const px = p.mouthX - refPos.x;
      const pz = p.mouthZ - refPos.z;
      const d = Math.hypot(px, pz) || 1;
      const align = (px * refFx + pz * refFz) / d;
      if (align > bestScore) {
        bestScore = align;
        bestIdx = i;
      }
    }
    this.calledPocketIndex = bestIdx;
  }

  /**
   * Official WPBSA Section 2 Rule 17 Two-Extreme-Edge Snooker Geometry Check:
   * Returns `true` if and only if EVERY ball currently "on" has at least one extreme straight-line
   * cutting edge (or its direct center path) obstructed by a ball NOT "on".
   */
  public isCueBallSnookered(balls: BallState[], explicitOnIds?: number[]): boolean {
    const cb = balls.find(
      (b) => b.id === 0 && b.phase !== 'potted' && b.phase !== 'off_table'
    );
    if (!cb) return false;

    let onIds = explicitOnIds;
    if (!onIds) {
      const savedFree = this.isFreeBallActive;
      this.isFreeBallActive = false;
      onIds = this.getLegalTargetBallIds(balls);
      this.isFreeBallActive = savedFree;
    }
    if (onIds.length === 0) return false;

    const activeObjects = balls.filter(
      (b) => b.id !== 0 && b.phase !== 'potted' && b.phase !== 'off_table'
    );
    const blockers = activeObjects.filter((b) => !onIds!.includes(b.id));
    if (blockers.length === 0) return false;

    const D = this.table.ballDiameter;
    const blockThresh = D - 0.0003;

    const isSegmentBlocked = (ux: number, uz: number, maxLen: number): boolean => {
      if (maxLen <= 1e-5) return false;
      for (let i = 0; i < blockers.length; i++) {
        const blk = blockers[i];
        const vx = blk.pos.x - cb.pos.x;
        const vz = blk.pos.z - cb.pos.z;
        const proj = vx * ux + vz * uz;
        if (proj <= 0 || proj >= maxLen + D) continue;
        const clamped = Math.max(0, Math.min(maxLen, proj));
        const perpX = vx - ux * clamped;
        const perpZ = vz - uz * clamped;
        if (Math.hypot(perpX, perpZ) < blockThresh) {
          return true;
        }
      }
      return false;
    };

    for (const tid of onIds) {
      const target = activeObjects.find((b) => b.id === tid);
      if (!target) continue;
      const dx = target.pos.x - cb.pos.x;
      const dz = target.pos.z - cb.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1e-5) continue;

      const baseAng = Math.atan2(dz, dx);
      const ratio = Math.min(0.9995, D / dist);
      const edgeAngle = Math.asin(ratio);
      const edgeTravelLen = dist > D ? Math.sqrt(dist * dist - D * D) : 0.002;
      const centerTravelLen = Math.max(0.001, dist - D);

      const leftBlocked = isSegmentBlocked(
        Math.cos(baseAng - edgeAngle),
        Math.sin(baseAng - edgeAngle),
        edgeTravelLen
      );
      if (leftBlocked) continue;

      const rightBlocked = isSegmentBlocked(
        Math.cos(baseAng + edgeAngle),
        Math.sin(baseAng + edgeAngle),
        edgeTravelLen
      );
      if (rightBlocked) continue;

      const centerBlocked = isSegmentBlocked(
        Math.cos(baseAng),
        Math.sin(baseAng),
        centerTravelLen
      );
      if (centerBlocked) continue;

      // At least one legal ball "on" can be struck cleanly across BOTH extreme edges -> NOT snookered!
      return false;
    }

    return true;
  }

  /**
   * Auto-infers Snooker nominated color (or Free Ball target) from physical trajectory & swept-sphere (`2R`)
   * collision geometry ONLY when the player has NOT manually locked a nomination (`snookerNominationLocked === false`):
   * 1. If `predictedFirstHitBallId` (from 1000Hz physics trajectory rollout including cut angle, squirt, swerve & cushion banks)
   *    hits a legal colour (or any ball during Free Ball), immediately nominate that exact ball!
   * 2. Otherwise, compute exact 2D swept-sphere (`radius = 2R`) earliest impact distance `t_hit` across ALL active balls
   *    so closer balls properly occlude distant colours behind them (e.g., aiming a cut on Blue #25 can NEVER nominate
   *    Pink #26 sitting behind Blue!).
   * 3. If the aim ray currently passes between balls without touching any ball, pick the unoccluded colour with the
   *    smallest physical edge-miss gap `(perp - 2R) * (1 + 0.45 * along)` within a 110mm alignment corridor.
   */
  public autoDetectSnookerNomination(
    balls: BallState[],
    aimAzimuthRad: number,
    predictedFirstHitBallId?: number | null
  ): number {
    if (this.discipline !== 'snooker15' && this.discipline !== 'snooker6') {
      return this.nominatedColorId;
    }
    const cb = balls.find((b) => b.id === 0 && b.phase !== 'potted' && b.phase !== 'off_table');
    if (!cb) return this.nominatedColorId;

    const activeObjects = balls.filter(
      (b) => b.id !== 0 && b.phase !== 'potted' && b.phase !== 'off_table'
    );
    const fx = Math.cos(aimAzimuthRad);
    const fz = Math.sin(aimAzimuthRad);
    const hitDiam = cb.radius * 2;

    // Helper: finds earliest physical swept-sphere collision (`t_hit`) across ALL active object balls
    const findEarliestRayCollision = (): BallState | null => {
      let earliestBall: BallState | null = null;
      let earliestT = Infinity;
      for (const b of activeObjects) {
        const dx = b.pos.x - cb.pos.x;
        const dz = b.pos.z - cb.pos.z;
        const along = dx * fx + dz * fz;
        if (along <= 0) continue;
        const sumR = cb.radius + b.radius;
        const perp = Math.abs(dx * fz - dz * fx);
        if (perp <= sumR) {
          const tHit = along - Math.sqrt(Math.max(0, sumR * sumR - perp * perp));
          if (tHit < earliestT) {
            earliestT = tHit;
            earliestBall = b;
          }
        }
      }
      return earliestBall;
    };

    // Helper: checks if ball `cand` is physically shadowed along cue->cand segment by any closer ball
    const isShadowedByCloserBall = (cand: BallState): boolean => {
      const tx = cand.pos.x - cb.pos.x;
      const tz = cand.pos.z - cb.pos.z;
      const dist = Math.hypot(tx, tz);
      if (dist < 1e-4) return false;
      const ux = tx / dist;
      const uz = tz / dist;
      const blockR = (cb.radius + cand.radius) * 0.92;
      for (const ob of activeObjects) {
        if (ob.id === cand.id) continue;
        const ox = ob.pos.x - cb.pos.x;
        const oz = ob.pos.z - cb.pos.z;
        const proj = ox * ux + oz * uz;
        if (proj <= 0 || proj >= dist - 0.002) continue;
        const perp = Math.abs(ox * uz - oz * ux);
        if (perp < blockR) return true;
      }
      return false;
    };

    if (this.isFreeBallActive) {
      this.isFreeBallActive = false;
      const realOnForFree = this.getLegalTargetBallIds(balls);
      this.isFreeBallActive = true;
      const freePool = activeObjects.filter((b) => !realOnForFree.includes(b.id));
      const validPool = freePool.length > 0 ? freePool : activeObjects;

      if (
        this.freeBallNominationLocked &&
        this.nominatedFreeBallId !== null &&
        validPool.some((b) => b.id === this.nominatedFreeBallId)
      ) {
        return this.nominatedFreeBallId;
      }

      if (
        predictedFirstHitBallId !== undefined &&
        predictedFirstHitBallId !== null &&
        validPool.some((b) => b.id === predictedFirstHitBallId)
      ) {
        this.nominatedFreeBallId = predictedFirstHitBallId;
        return predictedFirstHitBallId;
      }

      const directHit = findEarliestRayCollision();
      if (directHit && validPool.some((b) => b.id === directHit.id)) {
        this.nominatedFreeBallId = directHit.id;
        return directHit.id;
      }

      let bestId = this.nominatedFreeBallId;
      let bestScore = 0.14;
      for (const b of validPool) {
        const dx = b.pos.x - cb.pos.x;
        const dz = b.pos.z - cb.pos.z;
        const along = dx * fx + dz * fz;
        if (along <= 0 || isShadowedByCloserBall(b)) continue;
        const perp = Math.abs(dx * fz - dz * fx);
        const edgeGap = Math.max(0, perp - hitDiam);
        const score = edgeGap * (1 + 0.4 * along);
        if (score < bestScore) {
          bestScore = score;
          bestId = b.id;
        }
      }
      if (bestId === null || !validPool.some((b) => b.id === bestId)) {
        bestId = validPool[0]?.id ?? null;
      }
      this.nominatedFreeBallId = bestId;
      return bestId ?? this.nominatedColorId;
    }

    if (this.snookerOnRed || this.isInClearancePhase || this.snookerNominationLocked) {
      return this.nominatedColorId;
    }

    // 1. Exact physics trajectory first-contact colour (handles thin cuts, English squirt, swerve & cushion kicks!)
    if (predictedFirstHitBallId !== undefined && predictedFirstHitBallId !== null) {
      const hitObj = activeObjects.find(
        (b) => b.id === predictedFirstHitBallId && b.spec.group === 'color'
      );
      if (hitObj) {
        this.nominatedColorId = hitObj.id;
        return hitObj.id;
      }
    }

    // 2. Earliest swept-sphere (`2R`) ray collision (if ray hits Blue first, Pink behind Blue can NEVER win!)
    const directHit = findEarliestRayCollision();
    if (directHit && directHit.spec.group === 'color') {
      this.nominatedColorId = directHit.id;
      return directHit.id;
    }

    // 3. Nearest unoccluded colour within a 110mm physical edge corridor (while player is sweeping aim onto a colour)
    let bestColor = this.nominatedColorId;
    let bestScore = 0.125;
    for (const b of activeObjects) {
      if (b.spec.group !== 'color') continue;
      const dx = b.pos.x - cb.pos.x;
      const dz = b.pos.z - cb.pos.z;
      const along = dx * fx + dz * fz;
      if (along <= 0 || isShadowedByCloserBall(b)) continue;
      const perp = Math.abs(dx * fz - dz * fx);
      const edgeGap = Math.max(0, perp - hitDiam);
      if (edgeGap > 0.11) continue;
      const score = edgeGap * (1 + 0.45 * along);
      if (score < bestScore) {
        bestScore = score;
        bestColor = b.id;
      }
    }
    this.nominatedColorId = bestColor;
    return bestColor;
  }

  /**
   * Evaluates a completed shot from its pre-shot balls, post-shot balls, and chronological physics events,
   * mutating postBalls in-place when rules require respotting (cue ball scratch, Snooker colors, 9-ball foul spot, etc.).
   */
  public evaluateCompletedShot(
    preBalls: BallState[],
    postBalls: BallState[],
    events: PhysicsEvent[]
  ): ShotOutcomeSummary {
    const preSnap = this.captureSnapshot();
    this.shotCount++;
    this.ballInHand = false;
    this.pendingFoulRestoreBalls = null;
    this.pendingFoulOffender = null;

    if (this.isRulelessMode()) {
      return this.evaluatePracticeShot(postBalls, events);
    }
    if (this.mode === 'drill') {
      return this.evaluateDrillShot(preBalls, postBalls, events);
    }

    switch (this.discipline) {
      case 'heyball':
      case 'american8':
        return this.evaluateEightBallShot(preBalls, postBalls, events);
      case 'american9':
        return this.evaluateNineBallShot(preBalls, postBalls, events);
      case 'snooker15':
      case 'snooker6':
        return this.evaluateSnookerShot(preBalls, postBalls, events, preSnap);
      case 'pyramid':
        return this.evaluatePyramidShot(preBalls, postBalls, events);
      case 'carom3':
      case 'carom1':
        return this.evaluateCaromShot(preBalls, postBalls, events);
    }
  }

  /**
   * Evaluates a Shot-Clock Timeout foul (`shotClockSeconds` expired before striking).
   */
  public evaluateTimeoutFoul(balls: BallState[]): ShotOutcomeSummary {
    this.shotCount++;
    this.pendingFoulRestoreBalls = null;
    this.pendingFoulOffender = null;
    this.pendingFoulPreSnapshot = null;

    if (this.isRulelessMode() || this.mode === 'drill') {
      this.currentBreak = 0;
      this.snookerBreakTallies = [];
      return {
        isLegal: false,
        isFoul: true,
        foulReasonZh: '出杆超时违例',
        pointsAwarded: 0,
        foulPointsToOpponent: 0,
        turnContinues: true,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: '出杆计时超时 · 连杆清零',
        bannerDetailZh: '单人训练模式继续击球',
      };
    }

    const p = this.currentPlayer;
    const opp = (1 - p) as 0 | 1;
    const reason = `出杆超时犯规 (${this.config.shotClockSeconds}s)`;

    if (this.discipline === 'snooker15' || this.discipline === 'snooker6') {
      const preSnap = this.captureSnapshot();
      this.isFreeBallActive = false;
      this.nominatedFreeBallId = null;
      this.freeBallNominationLocked = false;
      this.snookerNominationLocked = false;
      const realOn = this.getLegalTargetBallIds(balls);
      const targetVal =
        this.snookerOnRed && !this.isInClearancePhase
          ? 1
          : balls.find((b) => b.id === realOn[0])?.spec.pointValue ?? 4;
      const foulPts = Math.max(4, targetVal);
      const activeObjects = balls.filter(
        (b) => b.id !== 0 && b.phase !== 'potted' && b.phase !== 'off_table'
      );
      const onlyBlack = activeObjects.length === 1 && activeObjects[0].id === 27;

      this.scores[opp] += foulPts;
      this.currentBreak = 0;
      this.snookerBreakTallies = [];
      this.snookerFrameTimeline.push({ kind: 'turn_switch', player: p });

      if (onlyBlack) {
        if (this.scores[0] === this.scores[1]) {
          const black = balls.find((b) => b.id === 27)!;
          this.respotSnookerColor(black, balls);
          const cb = balls.find((b) => b.id === 0)!;
          this.respotBallSafely(cb, balls, { x: this.table.headStringX - 0.12, z: 0 });
          this.ballInHand = 'd_zone';
          this.currentPlayer = opp;
          this.isInClearancePhase = true;
          this.snookerOnRed = false;
          return {
            isLegal: false,
            isFoul: true,
            foulReasonZh: reason,
            pointsAwarded: 0,
            foulPointsToOpponent: foulPts,
            turnContinues: false,
            frameOver: false,
            matchOver: false,
            frameWinnerIndex: null,
            bannerTitleZh: `黑球超时罚 ${foulPts} 分 · 平分重置黑球决胜！`,
            bannerDetailZh: reason,
          };
        }
        const winIdx = this.scores[0] > this.scores[1] ? 0 : 1;
        return this.finishFrame(
          winIdx,
          `最后黑球超时罚 ${foulPts} 分 · 本局结束`,
          `${reason} · ${this.playerNames[winIdx]} 获胜`,
          true,
          reason,
          foulPts
        );
      }

      this.pendingFoulRestoreBalls = cloneBalls(balls);
      this.pendingFoulOffender = p;
      this.pendingFoulPreSnapshot = preSnap;
      this.currentPlayer = opp;
      const redsRemaining = balls.some((b) => b.spec.group === 'red' && b.phase !== 'potted');
      this.snookerOnRed = redsRemaining;
      this.isInClearancePhase = !redsRemaining;
      const isSnookeredNow = !this.ballInHand && this.isCueBallSnookered(balls);
      const decisions: FoulDecisionOption[] = [
        {
          id: 'replay_here',
          hotkey: '5',
          labelZh: '让对方接着打',
          descriptionZh: '保持当前台面，要求犯规方继续击球',
        },
      ];
      if (this.config.snookerFreeBall && isSnookeredNow) {
        decisions.push({
          id: 'free_ball',
          hotkey: '7',
          labelZh: '声明自由球',
          descriptionZh: '形成斯诺克遮挡，任选一颗球视作目标球',
        });
      }
      return {
        isLegal: false,
        isFoul: true,
        foulReasonZh: reason,
        pointsAwarded: 0,
        foulPointsToOpponent: foulPts,
        turnContinues: false,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: `超时犯规 · 罚 ${foulPts} 分`,
        bannerDetailZh: `${reason} · 轮到 ${this.playerNames[opp]}`,
        isSnookeredAfterFoul: isSnookeredNow,
        isFoulAndMiss: false,
        foulDecisions: decisions,
      };
    }

    if (this.discipline === 'pyramid') {
      this.scores[opp] += 1;
      this.currentBreak = 0;
      this.currentPlayer = opp;
      this.ensureValidPyramidCueBall(balls);
      if (this.scores[opp] >= CueSportRuleEngine.PYRAMID_FRAME_TARGET) {
        return this.finishFrame(
          opp,
          `对手超时罚分达标 · ${this.playerNames[opp]} 获胜！`,
          `俄式金字塔比分 ${this.scores[0]} : ${this.scores[1]}`,
          true,
          reason,
          1
        );
      }
      return {
        isLegal: false,
        isFoul: true,
        foulReasonZh: reason,
        pointsAwarded: 0,
        foulPointsToOpponent: 1,
        turnContinues: false,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: `超时违例 · ${this.playerNames[opp]} +1 分`,
        bannerDetailZh: reason,
      };
    }

    if (this.discipline === 'carom3' || this.discipline === 'carom1') {
      this.currentBreak = 0;
      this.currentPlayer = opp;
      this.activeCueBallId = opp === 0 ? 0 : 1;
      return {
        isLegal: false,
        isFoul: true,
        foulReasonZh: reason,
        pointsAwarded: 0,
        foulPointsToOpponent: 0,
        turnContinues: false,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: `超时违例 · 轮到 ${this.playerNames[opp]}`,
        bannerDetailZh: reason,
      };
    }

    // Pool (8-Ball / Heyball / 9-Ball)
    this.consecutiveFouls[p]++;
    this.currentBreak = 0;
    if (this.config.threeFoulLoss && this.consecutiveFouls[p] >= 3) {
      return this.finishFrame(opp, '连续三次犯规 · 判负', `${this.playerNames[opp]} 赢得本局`, true, reason);
    }
    const twoFoulWarn =
      this.config.threeFoulLoss && this.consecutiveFouls[p] === 2
        ? ' · 两犯警告（下一杆再犯直接判负）'
        : '';
    this.currentPlayer = opp;
    this.applyPoolBallInHand(this.isBreakShot);
    return {
      isLegal: false,
      isFoul: true,
      foulReasonZh: reason,
      pointsAwarded: 0,
      foulPointsToOpponent: 0,
      turnContinues: false,
      frameOver: false,
      matchOver: false,
      frameWinnerIndex: null,
      bannerTitleZh: `超时犯规 · ${this.playerNames[opp]} 自由球`,
      bannerDetailZh: `${reason}${twoFoulWarn}`,
    };
  }

  /**
   * Handles Snooker incoming player's non-blocking hotkey decision after an opponent's foul:
   * - `play_on`: incoming player plays from where balls lie (already default!)
   * - `replay_here` (`[5]`): ask offending player to play again from where balls currently lie (WPBSA Rule 10f)
   * - `replay_opponent` (`[6]`): restore pre-foul positions & make offending player replay (Foul and a Miss, Rule 14)
   * - `free_ball` (`[7]`): declare Free Ball when snookered after a foul (WPBSA Rule 12)
   */
  public applySnookerFoulDecision(
    decision: 'play_on' | 'replay_here' | 'replay_opponent' | 'free_ball',
    currentBalls: BallState[]
  ): BallState[] {
    if (decision === 'replay_here' && this.pendingFoulOffender !== null) {
      this.currentPlayer = this.pendingFoulOffender;
      this.currentBreak = 0;
      this.snookerBreakTallies = [];
      this.isFreeBallActive = false;
      this.nominatedFreeBallId = null;
      this.freeBallNominationLocked = false;
      this.pendingFoulRestoreBalls = null;
      this.pendingFoulPreSnapshot = null;
      return currentBalls;
    }
    if (
      decision === 'replay_opponent' &&
      this.pendingFoulRestoreBalls &&
      this.pendingFoulOffender !== null
    ) {
      const restored = cloneBalls(this.pendingFoulRestoreBalls);
      const keepScores: [number, number] = [this.scores[0], this.scores[1]];
      const keepShots = this.shotCount;
      const offenderHadBreakPots = (this.pendingFoulPreSnapshot?.currentBreak ?? 0) > 0;
      if (this.pendingFoulPreSnapshot) {
        this.restoreSnapshot(this.pendingFoulPreSnapshot);
      }
      this.scores = keepScores;
      this.shotCount = keepShots;
      this.currentPlayer = this.pendingFoulOffender;
      this.currentBreak = 0;
      this.snookerBreakTallies = [];
      this.snookerNominationLocked = false;
      if (offenderHadBreakPots) {
        this.snookerFrameTimeline.push({ kind: 'turn_switch', player: this.pendingFoulOffender });
      }
      this.isFreeBallActive = false;
      this.nominatedFreeBallId = null;
      this.freeBallNominationLocked = false;
      this.pendingFoulRestoreBalls = null;
      this.pendingFoulPreSnapshot = null;
      return restored;
    }
    if (decision === 'free_ball') {
      this.isFreeBallActive = true;
      this.freeBallNominationLocked = false;
      const savedFree = this.isFreeBallActive;
      this.isFreeBallActive = false;
      const realOn = this.getLegalTargetBallIds(currentBalls);
      this.isFreeBallActive = savedFree;
      const firstCand = currentBalls.find(
        (b) =>
          b.id !== 0 &&
          b.phase !== 'potted' &&
          b.phase !== 'off_table' &&
          !realOn.includes(b.id)
      );
      this.nominatedFreeBallId = firstCand ? firstCand.id : null;
    } else {
      this.isFreeBallActive = false;
      this.nominatedFreeBallId = null;
      this.freeBallNominationLocked = false;
    }
    this.pendingFoulRestoreBalls = null;
    this.pendingFoulPreSnapshot = null;
    return currentBalls;
  }

  private collectOffTableBallIds(postBalls: BallState[], events: PhysicsEvent[]): Set<number> {
    const ids = new Set<number>();
    for (const b of postBalls) {
      if (b.phase === 'off_table' || b.offTableSince !== undefined) {
        ids.add(b.id);
      }
    }
    for (const e of events) {
      if (e.type === 'ball_off_table') {
        ids.add(e.ballA);
      }
    }
    return ids;
  }

  private evaluatePracticeShot(postBalls: BallState[], events: PhysicsEvent[]): ShotOutcomeSummary {
    this.isBreakShot = false;
    const offIds = this.collectOffTableBallIds(postBalls, events);
    const cueBall = postBalls.find((b) => b.id === this.activeCueBallId);
    const potted = events.filter((e) => e.type === 'ball_potted');
    const cueJumped = offIds.has(this.activeCueBallId);
    const cueScratched = cueBall?.phase === 'potted' || cueJumped;
    const jumpedObjects = postBalls.filter(
      (b) => b.id !== this.activeCueBallId && offIds.has(b.id)
    );
    const firstHit = this.findFirstCueBallContact(this.activeCueBallId, events);
    const noHitFoul = !this.isRulelessMode() && !cueScratched && firstHit === null;

    if (cueScratched && cueBall) {
      this.respotBallSafely(cueBall, postBalls, { x: this.table.headStringX - 0.12, z: 0 });
      this.ballInHand = this.table.dZoneRadius > 0 ? 'd_zone' : 'anywhere';
    } else if (noHitFoul || jumpedObjects.length > 0) {
      this.ballInHand = this.table.dZoneRadius > 0 ? 'd_zone' : 'anywhere';
    }

    // Always respot jumped-off object balls cleanly back onto the table in sandbox/drill!
    for (const jb of jumpedObjects) {
      if (
        (this.discipline === 'snooker15' || this.discipline === 'snooker6') &&
        jb.spec.group === 'color'
      ) {
        this.respotSnookerColor(jb, postBalls);
      } else {
        this.respotBallSafely(jb, postBalls, { x: this.table.footSpotX, z: 0 });
      }
    }

    if (this.discipline === 'snooker15' || this.discipline === 'snooker6') {
      const redsLeft = postBalls.some((b) => b.spec.group === 'red' && b.phase !== 'potted');
      if (redsLeft) {
        for (const ev of potted) {
          const b = postBalls.find((x) => x.id === ev.ballA);
          if (b && b.spec.group === 'color') {
            this.respotSnookerColor(b, postBalls);
          }
        }
      }
    }

    const pottedObjects = potted.filter((p) => p.ballA !== this.activeCueBallId);
    const isFoul = Boolean(cueScratched || noHitFoul || jumpedObjects.length > 0);
    if (pottedObjects.length > 0 && !isFoul) {
      this.currentBreak += pottedObjects.length;
      this.scores[0] += pottedObjects.length;
    } else if (isFoul || pottedObjects.length === 0) {
      this.currentBreak = 0;
    }

    const remainingObjects = postBalls.filter(
      (b) => b.id !== this.activeCueBallId && b.phase !== 'potted'
    );
    const clearedAll =
      remainingObjects.length === 0 &&
      this.discipline !== 'carom3' &&
      this.discipline !== 'carom1';
    if (clearedAll) {
      this.frameOver = true;
    }

    const foulTitle = cueJumped
      ? '母球跳出球台 · 自由球'
      : cueScratched
        ? '母球落袋 · 自由球'
        : jumpedObjects.length > 0
          ? '目标球跳出球台 · 已置回置球点'
          : noHitFoul
            ? '未碰目标球 · 自由球'
            : '';

    return {
      isLegal: !isFoul,
      isFoul,
      foulReasonZh: foulTitle || null,
      pointsAwarded: isFoul ? 0 : pottedObjects.length,
      foulPointsToOpponent: 0,
      turnContinues: true,
      frameOver: clearedAll,
      matchOver: false,
      frameWinnerIndex: clearedAll ? 0 : null,
      bannerTitleZh: clearedAll
        ? '清台完成'
        : foulTitle
          ? foulTitle
          : pottedObjects.length > 0
            ? `进球 +${pottedObjects.length}`
            : '',
      bannerDetailZh: isFoul ? '按住 M 放置自由球' : '',
    };
  }

  /**
   * Discipline-authentic evaluator for all 6 Endgame Drills (`this.mode === 'drill'`).
   * Enforces true Snooker Red/Colour alternation & century scoring, UMB 3-Cushion Carom
   * deduplicated cushion counts, ICP Free Pyramid Svoyak scoring, 8-Ball final-8 order,
   * and 9-Ball lowest-ball-first sequence while keeping single-player continuous control.
   */
  private evaluateDrillShot(
    preBalls: BallState[],
    postBalls: BallState[],
    events: PhysicsEvent[]
  ): ShotOutcomeSummary {
    this.isBreakShot = false;
    this.calledPocketLocked = false;
    const offIds = this.collectOffTableBallIds(postBalls, events);
    const miscued = events.some((e) => e.type === 'miscue');

    // 1. Carom 3-Cushion / 1-Cushion Drill
    if (this.discipline === 'carom3' || this.discipline === 'carom1') {
      const cbId = 0;
      this.activeCueBallId = 0;
      const reqCushions = this.config.caromRequiredCushions;
      const targetPts = this.drillGoal?.targetValue ?? 3;

      if (offIds.size > 0 || miscued) {
        for (const jid of offIds) {
          const jb = postBalls.find((b) => b.id === jid);
          if (jb) {
            const spot =
              jid === 2
                ? { x: this.table.footSpotX, z: 0 }
                : jid === 0
                  ? { x: this.table.headStringX, z: 0.1825 }
                  : { x: this.table.headStringX, z: 0 };
            this.respotBallSafely(jb, postBalls, spot);
          }
        }
        this.currentBreak = 0;
        const reason = miscued ? '滑杆违例' : '台球出界违例 · 已置回';
        return {
          isLegal: false,
          isFoul: true,
          foulReasonZh: reason,
          pointsAwarded: 0,
          foulPointsToOpponent: 0,
          turnContinues: true,
          frameOver: false,
          matchOver: false,
          frameWinnerIndex: null,
          bannerTitleZh: reason,
          bannerDetailZh: `特训进度 ${this.scores[0]} / ${targetPts} 分`,
        };
      }

      const hitObjects = new Set<number>();
      let cushionsBeforeSecondBall = 0;
      let totalCueCushions = 0;
      let lastCushionBank: number | undefined;
      let completedCarom = false;

      for (const ev of events) {
        if (ev.type === 'ball_cushion' && ev.ballA === cbId) {
          if (ev.cushionBankIndex !== undefined && ev.cushionBankIndex === lastCushionBank) {
            continue;
          }
          lastCushionBank = ev.cushionBankIndex;
          totalCueCushions++;
          if (hitObjects.size < 2) {
            cushionsBeforeSecondBall++;
          }
        } else if (ev.type === 'ball_ball' && (ev.ballA === cbId || ev.ballB === cbId)) {
          const other = ev.ballA === cbId ? ev.ballB! : ev.ballA;
          lastCushionBank = undefined;
          hitObjects.add(other);
          if (hitObjects.size === 2 && !completedCarom && cushionsBeforeSecondBall >= reqCushions) {
            completedCarom = true;
          }
        }
      }

      if (completedCarom) {
        this.scores[0] += 1;
        this.currentBreak += 1;
        this.highestBreaks[0] = Math.max(this.highestBreaks[0], this.currentBreak);
        const done = this.scores[0] >= targetPts;
        if (done) {
          this.frameOver = true;
          this.winnerIndex = 0;
        }
        return {
          isLegal: true,
          isFoul: false,
          foulReasonZh: null,
          pointsAwarded: 1,
          foulPointsToOpponent: 0,
          turnContinues: !done,
          frameOver: done,
          matchOver: false,
          frameWinnerIndex: done ? 0 : null,
          bannerTitleZh: done
            ? `三库开伦特训通关！(${this.scores[0]} / ${targetPts} 分)`
            : `精彩 ${cushionsBeforeSecondBall} 库开伦得分！(+1 · 进度 ${this.scores[0]} / ${targetPts})`,
          bannerDetailZh: done
            ? `最高连杆 ${this.highestBreaks[0]} 分`
            : `母球有效吃满 ${cushionsBeforeSecondBall} 库双碰得分`,
        };
      }

      this.currentBreak = 0;
      return {
        isLegal: true,
        isFoul: false,
        foulReasonZh: null,
        pointsAwarded: 0,
        foulPointsToOpponent: 0,
        turnContinues: true,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh:
          hitObjects.size < 2
            ? `未双碰 (${hitObjects.size}/2 球 · 吃 ${totalCueCushions} 库)`
            : `库数不足 (${cushionsBeforeSecondBall}/${reqCushions} 库)`,
        bannerDetailZh: `特训进度 ${this.scores[0]} / ${targetPts} 分 · 继续尝试`,
      };
    }

    // 2. Russian Pyramid Svoyak / Tight-Pocket Drill
    if (this.discipline === 'pyramid') {
      const strikerId = this.activeCueBallId;
      const firstHit = this.findFirstCueBallContact(strikerId, events);
      const pottedIds = events.filter((e) => e.type === 'ball_potted').map((e) => e.ballA);
      const strikerPotted = pottedIds.includes(strikerId);
      const otherPotted = pottedIds.filter((id) => id !== strikerId);
      const railAfterContact = this.didAnyBallHitCushionAfterContact(events);
      const targetPts = this.drillGoal?.targetValue ?? 3;

      let foulReason: string | null = null;
      if (miscued) foulReason = '滑杆违例';
      else if (offIds.size > 0) foulReason = '球跳出球台违例 · 已置回';
      else if (firstHit === null) foulReason = '空杆未碰触目标球违例';
      else if (strikerPotted && !this.config.pyramidOwnBallScores) foulReason = '传统模式母球落袋违例';
      else if (pottedIds.length === 0 && !railAfterContact) foulReason = '撞击后无球落袋且无球吃库违例';

      for (const jid of offIds) {
        const jb = postBalls.find((b) => b.id === jid);
        if (jb) this.respotBallSafely(jb, postBalls, { x: this.table.footSpotX, z: 0 });
      }
      if (!this.config.pyramidAnyCueBall && strikerPotted) {
        const cb = postBalls.find((b) => b.id === 0)!;
        this.respotBallSafely(cb, postBalls, { x: this.table.headStringX - 0.14, z: 0 });
        this.ballInHand = 'behind_head_string';
      }

      if (foulReason) {
        for (const pid of pottedIds) {
          if (pid === 0 && !this.config.pyramidAnyCueBall) continue;
          const pb = postBalls.find((b) => b.id === pid);
          if (pb) this.respotBallSafely(pb, postBalls, { x: this.table.footSpotX, z: 0 });
        }
        this.currentBreak = 0;
        this.ensureValidPyramidCueBall(postBalls);
        return {
          isLegal: false,
          isFoul: true,
          foulReasonZh: foulReason,
          pointsAwarded: 0,
          foulPointsToOpponent: 0,
          turnContinues: true,
          frameOver: false,
          matchOver: false,
          frameWinnerIndex: null,
          bannerTitleZh: foulReason,
          bannerDetailZh: `特训进度 ${this.scores[0]} / ${targetPts} 分`,
        };
      }

      const validPots = otherPotted.length + (strikerPotted && this.config.pyramidOwnBallScores ? 1 : 0);
      this.ensureValidPyramidCueBall(postBalls);
      if (validPots > 0) {
        this.scores[0] += validPots;
        this.currentBreak += validPots;
        this.highestBreaks[0] = Math.max(this.highestBreaks[0], this.currentBreak);
        const activeLeft = postBalls.filter((b) => b.phase !== 'potted').length;
        const done = this.scores[0] >= targetPts || activeLeft <= 1;
        if (done) {
          this.frameOver = true;
          this.winnerIndex = 0;
        }
        return {
          isLegal: true,
          isFoul: false,
          foulReasonZh: null,
          pointsAwarded: validPots,
          foulPointsToOpponent: 0,
          turnContinues: !done,
          frameOver: done,
          matchOver: false,
          frameWinnerIndex: done ? 0 : null,
          bannerTitleZh: done
            ? `俄式自落特训通关！(${this.scores[0]} / ${targetPts} 分)`
            : strikerPotted
              ? `精彩俄式自落球 (Свояк) +${validPots} 分！(进度 ${this.scores[0]} / ${targetPts})`
              : `俄式紧袋进球 +${validPots} 分！(进度 ${this.scores[0]} / ${targetPts})`,
          bannerDetailZh: '按 Tab 或 F 俯视点选可任意切换下一杆母球',
        };
      }

      this.currentBreak = 0;
      return {
        isLegal: true,
        isFoul: false,
        foulReasonZh: null,
        pointsAwarded: 0,
        foulPointsToOpponent: 0,
        turnContinues: true,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: `未进球 · 进度 ${this.scores[0]} / ${targetPts} 分`,
        bannerDetailZh: '按 Tab 或 F 俯视点选可切换母球继续特训',
      };
    }

    // 3. Snooker Line-Up / Long-Pot Drill (strict Red -> Colour alternation + Century Break tracking)
    if (this.discipline === 'snooker15' || this.discipline === 'snooker6') {
      const realOnTargets = this.getLegalTargetBallIds(preBalls);
      const lockedColorForShot = this.nominatedColorId;
      this.snookerNominationLocked = false;

      const firstHitId = this.findFirstCueBallContact(0, events);
      const firstHitBall = preBalls.find((b) => b.id === firstHitId);
      const pottedBalls = events
        .filter((e) => e.type === 'ball_potted')
        .map((e) => preBalls.find((b) => b.id === e.ballA)!);
      const jumpedObjects = preBalls.filter((b) => b.id !== 0 && offIds.has(b.id));
      const cueJumped = offIds.has(0);
      const cueScratched = pottedBalls.some((b) => b.id === 0) || cueJumped;
      const objectPotted = pottedBalls.filter((b) => b.id !== 0);

      let foulReason: string | null = null;
      if (miscued) foulReason = '滑杆犯规';
      else if (cueJumped) foulReason = '母球跳出球台犯规';
      else if (cueScratched) foulReason = '母球落袋犯规';
      else if (jumpedObjects.length > 0) foulReason = '目标球跳出球台犯规';
      else if (!firstHitBall) foulReason = '空杆未触球犯规';
      else if (!realOnTargets.includes(firstHitBall.id)) {
        foulReason = `首碰非当前目标球犯规（误碰${this.getSnookerBallNameZh(firstHitBall.id)}）`;
      } else if (this.snookerOnRed && !this.isInClearancePhase) {
        const illegalColor = objectPotted.find((b) => b.spec.group === 'color');
        if (illegalColor) foulReason = `红球回合${this.getSnookerBallNameZh(illegalColor.id)}落袋犯规`;
      } else if (!this.isInClearancePhase) {
        if (objectPotted.length > 1) foulReason = '彩球回合多颗球落袋犯规';
        else if (objectPotted.length === 1 && objectPotted[0].id !== lockedColorForShot) {
          foulReason = `非指定彩球落袋犯规`;
        }
      } else {
        const reqId = realOnTargets[0];
        const illegalPot = objectPotted.find((b) => b.id !== reqId);
        if (illegalPot) foulReason = `清彩回合${this.getSnookerBallNameZh(illegalPot.id)}违规落袋`;
      }

      if (cueScratched) {
        const cb = postBalls.find((b) => b.id === 0)!;
        this.respotBallSafely(cb, postBalls, {
          x: this.table.headStringX - this.table.dZoneRadius * 0.4,
          z: 0,
        });
        this.ballInHand = 'd_zone';
      }

      const sortedJumpedColors = jumpedObjects
        .filter((b) => b.spec.group === 'color')
        .sort((a, b) => b.id - a.id);
      for (const jbPre of sortedJumpedColors) {
        const jbPost = postBalls.find((x) => x.id === jbPre.id);
        if (jbPost) this.respotSnookerColor(jbPost, postBalls);
      }
      for (const jbPre of jumpedObjects.filter((b) => b.spec.group !== 'color')) {
        const jbPost = postBalls.find((x) => x.id === jbPre.id);
        if (jbPost) {
          jbPost.phase = 'potted';
          jbPost.offTableSince = undefined;
        }
      }

      const sortedPottedColors = objectPotted
        .filter((b) => b.spec.group === 'color')
        .sort((a, b) => b.id - a.id);
      for (const bPre of sortedPottedColors) {
        if (Boolean(foulReason) || !this.isInClearancePhase) {
          const bPost = postBalls.find((x) => x.id === bPre.id)!;
          this.respotSnookerColor(bPost, postBalls);
        }
      }

      if (foulReason) {
        this.currentBreak = 0;
        this.snookerBreakTallies = [];
        const redsRemaining = postBalls.some((b) => b.spec.group === 'red' && b.phase !== 'potted');
        this.snookerOnRed = redsRemaining;
        this.isInClearancePhase = !redsRemaining;
        return {
          isLegal: false,
          isFoul: true,
          foulReasonZh: foulReason,
          pointsAwarded: 0,
          foulPointsToOpponent: 0,
          turnContinues: true,
          frameOver: false,
          matchOver: false,
          frameWinnerIndex: null,
          bannerTitleZh: `${foulReason} · 单杆连分清零`,
          bannerDetailZh: this.ballInHand ? '按住 M 在 D 区放置母球继续特训' : '继续特训',
        };
      }

      if (objectPotted.length > 0) {
        let pts = 0;
        if (this.snookerOnRed && !this.isInClearancePhase) {
          pts = objectPotted.length;
          for (const bPre of objectPotted) this.recordSnookerPotToScoreboard(bPre, 1);
          this.snookerOnRed = false;
        } else if (!this.isInClearancePhase) {
          pts = objectPotted[0].spec.pointValue;
          this.recordSnookerPotToScoreboard(objectPotted[0], pts);
          const redsStillLeft = postBalls.some((b) => b.spec.group === 'red' && b.phase !== 'potted');
          this.snookerOnRed = redsStillLeft;
          this.isInClearancePhase = !redsStillLeft;
        } else {
          pts = objectPotted[0].spec.pointValue;
          this.recordSnookerPotToScoreboard(objectPotted[0], pts);
        }

        this.scores[0] += pts;
        this.currentBreak += pts;
        this.highestBreaks[0] = Math.max(this.highestBreaks[0], this.currentBreak);

        const anyObjectLeft = postBalls.some((b) => b.id !== 0 && b.phase !== 'potted');
        if (!anyObjectLeft) {
          this.frameOver = true;
          this.winnerIndex = 0;
          const century = this.highestBreaks[0] >= 100;
          return {
            isLegal: true,
            isFoul: false,
            foulReasonZh: null,
            pointsAwarded: pts,
            foulPointsToOpponent: 0,
            turnContinues: false,
            frameOver: true,
            matchOver: false,
            frameWinnerIndex: 0,
            bannerTitleZh: century
              ? `单杆破百清台通关！(${this.highestBreaks[0]} 分)`
              : `斯诺克残局清台完成！(最高单杆 ${this.highestBreaks[0]} 分)`,
            bannerDetailZh: `特训总得分 ${this.scores[0]} 分`,
          };
        }

        return {
          isLegal: true,
          isFoul: false,
          foulReasonZh: null,
          pointsAwarded: pts,
          foulPointsToOpponent: 0,
          turnContinues: true,
          frameOver: false,
          matchOver: false,
          frameWinnerIndex: null,
          bannerTitleZh: `得分 +${pts} (当前单杆 ${this.currentBreak} 分)`,
          bannerDetailZh: this.isInClearancePhase
            ? `清彩目标：${this.getSnookerBallNameZh(this.getLegalTargetBallIds(postBalls)[0] ?? 22)}`
            : this.snookerOnRed
              ? '下一杆目标：红球 (1 分)'
              : '下一杆目标：彩球',
        };
      }

      this.currentBreak = 0;
      this.snookerBreakTallies = [];
      const redsLeft = postBalls.some((b) => b.spec.group === 'red' && b.phase !== 'potted');
      this.snookerOnRed = redsLeft;
      this.isInClearancePhase = !redsLeft;
      return {
        isLegal: true,
        isFoul: false,
        foulReasonZh: null,
        pointsAwarded: 0,
        foulPointsToOpponent: 0,
        turnContinues: true,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: '未进球 · 单杆连分清零',
        bannerDetailZh: '继续残局特训',
      };
    }

    // 4. 8-Ball / Heyball & 9-Ball Endgame Clearance Drills
    const legalTargets = this.getLegalTargetBallIds(preBalls);
    const firstHit = this.findFirstCueBallContact(0, events);
    const pottedIds = events.filter((e) => e.type === 'ball_potted').map((e) => e.ballA);
    const cueJumped = offIds.has(0);
    const cueScratched = pottedIds.includes(0) || cueJumped;
    const jumpedObjects = [...offIds].filter((id) => id !== 0);
    const railAfterContact = this.didAnyBallHitCushionAfterContact(events);

    const keyBallId = this.discipline === 'american9' ? 9 : 8;
    const nonKeyRemainedBefore = preBalls.some(
      (b) => b.id !== 0 && b.id !== keyBallId && b.phase !== 'potted' && b.phase !== 'off_table'
    );
    const earlyKeyPot = pottedIds.includes(keyBallId) && nonKeyRemainedBefore;

    let foulReason: string | null = null;
    if (miscued) foulReason = '滑杆犯规';
    else if (cueJumped) foulReason = '母球跳出球台犯规';
    else if (cueScratched) foulReason = '母球落袋犯规';
    else if (jumpedObjects.length > 0) foulReason = '目标球跳出球台犯规 · 已置回';
    else if (firstHit === null) foulReason = '空杆未碰触目标球犯规';
    else if (!legalTargets.includes(firstHit)) {
      foulReason =
        this.discipline === 'american9'
          ? `未先触碰最小号球 (${legalTargets[0]} 号球) 犯规`
          : `过早首碰 ${keyBallId} 号球犯规`;
    } else if (earlyKeyPot) {
      foulReason = `须先清完其余目标球再打进 ${keyBallId} 号球 · 已重置`;
    } else if (pottedIds.length === 0 && !railAfterContact) {
      foulReason = '撞击后无球落袋且无球吃库犯规';
    }

    if (cueScratched) {
      const cb = postBalls.find((b) => b.id === 0)!;
      this.respotBallSafely(cb, postBalls, { x: this.table.headStringX - 0.14, z: 0 });
      this.ballInHand = 'anywhere';
    } else if (foulReason) {
      this.ballInHand = 'anywhere';
    }

    for (const jid of jumpedObjects) {
      const jb = postBalls.find((b) => b.id === jid);
      if (jb) this.respotBallSafely(jb, postBalls, { x: this.table.footSpotX, z: 0 });
    }
    if (foulReason && pottedIds.includes(keyBallId)) {
      const kb = postBalls.find((b) => b.id === keyBallId);
      if (kb) this.respotBallSafely(kb, postBalls, { x: this.table.footSpotX, z: 0 });
    }

    const objectPotted = pottedIds.filter((id) => id !== 0);
    if (foulReason) {
      this.currentBreak = 0;
      return {
        isLegal: false,
        isFoul: true,
        foulReasonZh: foulReason,
        pointsAwarded: 0,
        foulPointsToOpponent: 0,
        turnContinues: true,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: foulReason,
        bannerDetailZh: '按住 M 可放置母球继续特训',
      };
    }

    if (objectPotted.length > 0) {
      this.currentBreak += objectPotted.length;
      this.scores[0] += objectPotted.length;
      this.highestBreaks[0] = Math.max(this.highestBreaks[0], this.currentBreak);
    } else {
      this.currentBreak = 0;
    }

    const remainingObjects = postBalls.filter((b) => b.id !== 0 && b.phase !== 'potted');
    const cleared = remainingObjects.length === 0;
    if (cleared) {
      this.frameOver = true;
      this.winnerIndex = 0;
    }

    return {
      isLegal: true,
      isFoul: false,
      foulReasonZh: null,
      pointsAwarded: objectPotted.length,
      foulPointsToOpponent: 0,
      turnContinues: !cleared,
      frameOver: cleared,
      matchOver: false,
      frameWinnerIndex: cleared ? 0 : null,
      bannerTitleZh: cleared
        ? '残局清台特训通关！'
        : objectPotted.length > 0
          ? `进球 +${objectPotted.length} (还剩 ${remainingObjects.length} 颗目标球)`
          : '未进球 · 继续特训',
      bannerDetailZh: cleared
        ? `最高连杆 ${this.highestBreaks[0]} 颗`
        : this.discipline === 'american9'
          ? `下一颗目标球：${this.getLegalTargetBallIds(postBalls)[0] ?? 9} 号球`
          : '',
    };
  }

  private evaluateEightBallShot(
    preBalls: BallState[],
    postBalls: BallState[],
    events: PhysicsEvent[]
  ): ShotOutcomeSummary {
    const p = this.currentPlayer;
    const opp = (1 - p) as 0 | 1;
    const wasBreak = this.isBreakShot;
    const activeCalledPocket = this.calledPocketIndex;
    this.isBreakShot = false;
    this.calledPocketLocked = false;

    const offIds = this.collectOffTableBallIds(postBalls, events);
    const legalTargets = this.getLegalTargetBallIds(preBalls);
    const firstHit = this.findFirstCueBallContact(0, events);
    const pottedEvents = events.filter((e) => e.type === 'ball_potted');
    const pottedIds = pottedEvents.map((e) => e.ballA);
    const cueJumped = offIds.has(0);
    const cueScratched = pottedIds.includes(0) || cueJumped;
    const eightJumped = offIds.has(8);
    const eightPotted = pottedIds.includes(8);
    const jumpedObjects = [...offIds].filter((id) => id !== 0 && id !== 8);
    const railAfterContact = this.didAnyBallHitCushionAfterContact(events);
    const miscued = events.some((e) => e.type === 'miscue');

    let foulReason: string | null = null;

    if (miscued) {
      foulReason = '滑杆犯规 (Miscue)';
    } else if (cueJumped) {
      foulReason = '母球跳出球台犯规';
    } else if (cueScratched) {
      foulReason = '母球洗袋犯规';
    } else if (eightJumped || jumpedObjects.length > 0) {
      foulReason = eightJumped ? '8 号球跳出球台犯规' : '目标球跳出球台犯规';
    } else if (firstHit === null) {
      foulReason = '母球未碰触任何目标球 (空杆犯规)';
    } else if (!wasBreak && !legalTargets.includes(firstHit)) {
      foulReason = '首碰非本方合法目标球犯规';
    } else if (wasBreak && this.config.breakFourBallsRail && pottedIds.length === 0) {
      const distinctDrivenBalls = new Set(
        events
          .filter((e) => (e.type === 'ball_cushion' || e.type === 'ball_jaw') && e.ballA !== 0)
          .map((e) => e.ballA)
      );
      // Official CBSA / ICEA Chinese 8-Ball (Heyball) break rule also credits object balls driven across the center/head line!
      if (this.discipline === 'heyball') {
        for (const pb of postBalls) {
          if (pb.id !== 0 && pb.phase !== 'potted' && pb.pos.x <= 0.02) {
            distinctDrivenBalls.add(pb.id);
          }
        }
      }
      if (distinctDrivenBalls.size < 4) {
        foulReason =
          this.discipline === 'heyball'
            ? `开球违例 (无球落袋且吃库/过中线目标球仅 ${distinctDrivenBalls.size} 颗，不足 4 颗)`
            : `开球违例 (无球落袋且仅有 ${distinctDrivenBalls.size} 颗目标球吃库，不足 4 颗)`;
      }
    } else if (!wasBreak && pottedIds.length === 0 && !railAfterContact) {
      foulReason = '撞击后无球落袋且无任何球吃库犯规';
    }

    // Respot cue ball if scratched or jumped off table
    if (cueScratched) {
      const cb = postBalls.find((b) => b.id === 0)!;
      this.respotBallSafely(cb, postBalls, { x: this.table.headStringX - 0.14, z: 0 });
    }

    // Handle jumped-off non-8 object balls (CBSA Heyball respots on foot spot; WPA 8-ball spots in pocket)
    for (const jid of jumpedObjects) {
      const jb = postBalls.find((b) => b.id === jid);
      if (!jb) continue;
      if (this.discipline === 'heyball') {
        this.respotBallSafely(jb, postBalls, { x: this.table.footSpotX, z: 0 });
      } else {
        jb.phase = 'potted';
        jb.offTableSince = undefined;
      }
    }

    // Handle 8-ball jumped off table
    if (eightJumped) {
      const b8 = postBalls.find((b) => b.id === 8)!;
      if (wasBreak) {
        if (cueScratched && this.config.eightOnBreak !== 'rerack') {
          b8.phase = 'potted';
          b8.offTableSince = undefined;
          return this.finishFrame(opp, '开球黑八出界且母球洗袋 · 判负', `${this.playerNames[opp]} 赢得本局`, true, foulReason);
        }
        if (this.config.eightOnBreak === 'rerack') {
          this.respotBallSafely(b8, postBalls, { x: this.table.footSpotX, z: 0 });
        } else {
          b8.phase = 'potted';
          b8.offTableSince = undefined;
          return this.finishFrame(opp, '8 号球跳出球台 · 直接判负', `${this.playerNames[opp]} 赢得本局`, true, foulReason);
        }
      } else {
        b8.phase = 'potted';
        b8.offTableSince = undefined;
        return this.finishFrame(opp, '8 号球跳出球台 · 直接判负', `${this.playerNames[opp]} 赢得本局`, true, foulReason);
      }
    }

    // Handle 8-ball potted scenarios
    if (eightPotted) {
      if (wasBreak) {
        if (cueScratched && this.config.eightOnBreak !== 'rerack') {
          return this.finishFrame(opp, '开球进黑八且母球洗袋 · 判负', `${this.playerNames[opp]} 赢得本局`, true, foulReason);
        }
        if (this.config.eightOnBreak === 'win' && !cueScratched) {
          return this.finishFrame(p, '黄金开球进 8 号球！', `${this.playerNames[p]} 直接赢得本局`);
        }
        // Spot the 8-ball back on foot spot
        const b8 = postBalls.find((b) => b.id === 8)!;
        this.respotBallSafely(b8, postBalls, { x: this.table.footSpotX, z: 0 });
      } else {
        const wasOnEight = legalTargets.length === 1 && legalTargets[0] === 8;
        const eightPocketEvt = pottedEvents.find((e) => e.ballA === 8)!;
        const wrongCalledPocket =
          this.config.callPocket !== 'none' &&
          (activeCalledPocket === null || eightPocketEvt.pocketIndex !== activeCalledPocket);

        if (!wasOnEight) {
          return this.finishFrame(opp, '误进 8 号球 · 直接判负', `${this.playerNames[opp]} 赢得本局`);
        }
        if (foulReason) {
          return this.finishFrame(
            opp,
            `打进 8 号球同时犯规 (${foulReason}) · 判负`,
            `${this.playerNames[opp]} 赢得本局`,
            true,
            foulReason
          );
        }
        if (wrongCalledPocket) {
          return this.finishFrame(opp, '8 号球未进指定袋口 · 判负', `${this.playerNames[opp]} 赢得本局`);
        }
        return this.finishFrame(p, '清台绝杀 8 号球！', `${this.playerNames[p]} 赢得本局胜利`);
      }
    }

    if (foulReason) {
      this.consecutiveFouls[p]++;
      this.currentBreak = 0;
      if (this.config.threeFoulLoss && this.consecutiveFouls[p] >= 3) {
        return this.finishFrame(opp, '连续三次犯规 · 判负', `${this.playerNames[opp]} 赢得本局`, true, foulReason);
      }
      const twoFoulWarn =
        this.config.threeFoulLoss && this.consecutiveFouls[p] === 2
          ? ' · 两犯警告（下一杆再犯直接判负）'
          : '';
      this.currentPlayer = opp;
      this.applyPoolBallInHand(wasBreak);
      this.updateEightBallCounts(postBalls);
      return {
        isLegal: false,
        isFoul: true,
        foulReasonZh: foulReason,
        pointsAwarded: 0,
        foulPointsToOpponent: 0,
        turnContinues: false,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: `犯规 · 交换球权 (${this.playerNames[opp]} 自由球)`,
        bannerDetailZh: `${foulReason}${twoFoulWarn}`,
      };
    }

    this.consecutiveFouls[p] = 0;

    // In WPA call-pocket ('all_shots'), ONLY balls pocketed into activeCalledPocket can claim an open-table group or continue the turn!
    const eligiblePotIds =
      !wasBreak && this.config.callPocket === 'all_shots'
        ? activeCalledPocket !== null
          ? pottedEvents
              .filter((e) => e.ballA !== 0 && e.ballA !== 8 && e.pocketIndex === activeCalledPocket)
              .map((e) => e.ballA)
          : []
        : pottedIds;

    // Assign groups if table was open (not on break shot per standard CBSA/WPA rules!)
    const pottedSolids = eligiblePotIds.filter((id) => id >= 1 && id <= 7);
    const pottedStripes = eligiblePotIds.filter((id) => id >= 9 && id <= 15);
    let newlyAssignedText = '';

    if (!wasBreak && this.poolOpenTable) {
      if (pottedSolids.length > 0 && pottedStripes.length > 0) {
        newlyAssignedText = ' · 双色同进继续开放球台';
      } else if (pottedSolids.length > 0 && pottedStripes.length === 0) {
        this.poolOpenTable = false;
        this.playerGroups[p] = 'solids';
        this.playerGroups[opp] = 'stripes';
        newlyAssignedText = ' · 确立花色：全色球 (1-7)';
      } else if (pottedStripes.length > 0 && pottedSolids.length === 0) {
        this.poolOpenTable = false;
        this.playerGroups[p] = 'stripes';
        this.playerGroups[opp] = 'solids';
        newlyAssignedText = ' · 确立花色：花色球 (9-15)';
      }
    }

    // Determine if player legally potted an eligible ball to continue turn
    let scoredOwnBall = false;
    let ownPottedCount = 0;
    if (wasBreak) {
      ownPottedCount = pottedIds.filter((id) => id !== 0 && id !== 8).length;
      scoredOwnBall = ownPottedCount > 0;
    } else if (this.poolOpenTable) {
      ownPottedCount = pottedSolids.length + pottedStripes.length;
      scoredOwnBall = ownPottedCount > 0;
    } else {
      const myGrp = this.playerGroups[p];
      ownPottedCount = myGrp === 'solids' ? pottedSolids.length : pottedStripes.length;
      scoredOwnBall = ownPottedCount > 0;
    }

    this.updateEightBallCounts(postBalls);

    if (scoredOwnBall) {
      const count = Math.max(1, ownPottedCount);
      this.currentBreak += count;
      this.highestBreaks[p] = Math.max(this.highestBreaks[p], this.currentBreak);
      return {
        isLegal: true,
        isFoul: false,
        foulReasonZh: null,
        pointsAwarded: count,
        foulPointsToOpponent: 0,
        turnContinues: true,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: `${this.playerNames[p]} 进球连杆 (+${count})${newlyAssignedText}`,
        bannerDetailZh: `当前连续进球 ${this.currentBreak} 颗，继续出杆`,
      };
    } else {
      this.currentBreak = 0;
      this.currentPlayer = opp;
      return {
        isLegal: true,
        isFoul: false,
        foulReasonZh: null,
        pointsAwarded: 0,
        foulPointsToOpponent: 0,
        turnContinues: false,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: `未进本方球 · 轮到 ${this.playerNames[opp]}`,
        bannerDetailZh: '合法击球但无本方目标球落袋，交换出杆权',
      };
    }
  }

  private updateEightBallCounts(balls: BallState[]): void {
    if (this.poolOpenTable) {
      this.scores = [0, 0];
      return;
    }
    for (const idx of [0, 1] as const) {
      const grp = this.playerGroups[idx];
      if (!grp) continue;
      const pottedCount = balls.filter((b) => b.spec.group === grp && b.phase === 'potted').length;
      this.scores[idx] = pottedCount;
    }
  }

  private evaluateNineBallShot(
    preBalls: BallState[],
    postBalls: BallState[],
    events: PhysicsEvent[]
  ): ShotOutcomeSummary {
    const p = this.currentPlayer;
    const opp = (1 - p) as 0 | 1;
    const wasBreak = this.isBreakShot;
    this.isBreakShot = false;
    this.calledPocketLocked = false;

    const offIds = this.collectOffTableBallIds(postBalls, events);
    const legalTargets = this.getLegalTargetBallIds(preBalls);
    const lowestId = legalTargets[0] ?? 9;
    const firstHit = this.findFirstCueBallContact(0, events);
    const pottedIds = events.filter((e) => e.type === 'ball_potted').map((e) => e.ballA);
    const cueJumped = offIds.has(0);
    const cueScratched = pottedIds.includes(0) || cueJumped;
    const nineJumped = offIds.has(9);
    const ninePotted = pottedIds.includes(9);
    const jumpedObjects = [...offIds].filter((id) => id !== 0);
    const railAfterContact = this.didAnyBallHitCushionAfterContact(events);

    let foulReason: string | null = null;
    if (events.some((e) => e.type === 'miscue')) foulReason = '滑杆犯规';
    else if (cueJumped) foulReason = '母球跳出球台犯规';
    else if (cueScratched) foulReason = '母球洗袋犯规';
    else if (jumpedObjects.length > 0) foulReason = '目标球跳出球台犯规';
    else if (firstHit === null) foulReason = '空杆未碰球犯规';
    else if (firstHit !== lowestId) foulReason = `未先触碰台面最小号球 (${lowestId} 号球) 犯规`;
    else if (wasBreak && this.config.breakFourBallsRail && pottedIds.length === 0) {
      const distinctCushionBalls = new Set(
        events
          .filter((e) => (e.type === 'ball_cushion' || e.type === 'ball_jaw') && e.ballA !== 0)
          .map((e) => e.ballA)
      );
      if (distinctCushionBalls.size < 4) {
        foulReason = `九球开球违例 (无球落袋且仅有 ${distinctCushionBalls.size} 颗目标球碰库，不足 4 颗)`;
      }
    } else if (!railAfterContact && pottedIds.length === 0) foulReason = '撞击后无球落袋且无球吃库犯规';

    if (cueScratched) {
      const cb = postBalls.find((b) => b.id === 0)!;
      this.respotBallSafely(cb, postBalls, { x: this.table.headStringX - 0.14, z: 0 });
    }

    for (const jid of jumpedObjects) {
      if (jid === 9) continue;
      const jb = postBalls.find((b) => b.id === jid);
      if (jb) {
        jb.phase = 'potted';
        jb.offTableSince = undefined;
      }
    }

    if (foulReason) {
      if (ninePotted || nineJumped) {
        // Respot 9-ball on foot spot on foul!
        const b9 = postBalls.find((b) => b.id === 9)!;
        this.respotBallSafely(b9, postBalls, { x: this.table.footSpotX, z: 0 });
      }
      this.consecutiveFouls[p]++;
      this.currentBreak = 0;
      if (this.config.threeFoulLoss && this.consecutiveFouls[p] >= 3) {
        return this.finishFrame(opp, '九球连续三次犯规 · 判负', `${this.playerNames[opp]} 赢得本局`, true, foulReason);
      }
      const twoFoulWarn =
        this.config.threeFoulLoss && this.consecutiveFouls[p] === 2
          ? ' · 两犯警告（下一杆再犯直接判负）'
          : '';
      this.currentPlayer = opp;
      this.applyPoolBallInHand(false);
      return {
        isLegal: false,
        isFoul: true,
        foulReasonZh: foulReason,
        pointsAwarded: 0,
        foulPointsToOpponent: 0,
        turnContinues: false,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: `犯规 · ${this.playerNames[opp]} 自由球`,
        bannerDetailZh: `${foulReason}${twoFoulWarn}`,
      };
    }

    this.consecutiveFouls[p] = 0;
    this.pushOutAvailable = wasBreak;

    if (ninePotted) {
      return this.finishFrame(
        p,
        wasBreak ? '黄金开球直接进 9 号球！' : '传球/清台打进 9 号球获胜！',
        `${this.playerNames[p]} 赢得本局九球胜利`
      );
    }

    const objectPotted = pottedIds.filter((id) => id !== 0);
    if (objectPotted.length > 0) {
      this.currentBreak += objectPotted.length;
      this.scores[p] += objectPotted.length;
      this.highestBreaks[p] = Math.max(this.highestBreaks[p], this.currentBreak);
      return {
        isLegal: true,
        isFoul: false,
        foulReasonZh: null,
        pointsAwarded: objectPotted.length,
        foulPointsToOpponent: 0,
        turnContinues: true,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: `${this.playerNames[p]} 进球继续 (+${objectPotted.length})`,
        bannerDetailZh: `下一颗目标球：台面最小号球`,
      };
    }

    this.currentBreak = 0;
    this.currentPlayer = opp;
    return {
      isLegal: true,
      isFoul: false,
      foulReasonZh: null,
      pointsAwarded: 0,
      foulPointsToOpponent: 0,
      turnContinues: false,
      frameOver: false,
      matchOver: false,
      frameWinnerIndex: null,
      bannerTitleZh: `交换球权 · 轮到 ${this.playerNames[opp]}`,
      bannerDetailZh: '未有球落袋',
    };
  }

  private recordSnookerPotToScoreboard(ball: BallState, awardedPointValue: number): void {
    const isRedGroup = ball.spec.group === 'red';
    const key = isRedGroup ? 'red' : `color_${ball.id}`;
    const existing = this.snookerBreakTallies.find((t) => t.key === key);
    if (existing) {
      existing.count += 1;
    } else {
      this.snookerBreakTallies.push({
        key,
        colorHex: ball.spec.primaryColor,
        pointValue: awardedPointValue,
        count: 1,
      });
    }
    this.snookerFrameTimeline.push({
      kind: 'pot',
      player: this.currentPlayer,
      ballId: ball.id,
      colorHex: ball.spec.primaryColor,
      pointValue: awardedPointValue,
    });
  }

  private evaluateSnookerShot(
    preBalls: BallState[],
    postBalls: BallState[],
    events: PhysicsEvent[],
    preSnap: RuleEngineStateSnapshot
  ): ShotOutcomeSummary {
    const p = this.currentPlayer;
    const opp = (1 - p) as 0 | 1;
    this.isBreakShot = false;
    this.pendingFoulPreSnapshot = null;

    const preMetrics = this.computeSnookerScoreMetrics(preBalls);

    const wasFreeBall = this.isFreeBallActive;
    const freeBallIdUsed = wasFreeBall ? this.nominatedFreeBallId : null;
    this.isFreeBallActive = false;
    this.nominatedFreeBallId = null;
    this.freeBallNominationLocked = false;

    const realOnTargets = this.getLegalTargetBallIds(preBalls);
    const legalTargets = wasFreeBall
      ? freeBallIdUsed !== null
        ? [freeBallIdUsed]
        : preBalls.filter((b) => b.id !== 0 && b.phase !== 'potted').map((b) => b.id)
      : realOnTargets;

    const lockedColorForShot = this.nominatedColorId;
    this.snookerNominationLocked = false;

    const activePreObjects = preBalls.filter(
      (b) => b.id !== 0 && b.phase !== 'potted' && b.phase !== 'off_table'
    );
    const onlyBlackRemainedBefore =
      activePreObjects.length === 1 && activePreObjects[0].id === 27;

    const targetDefaultVal =
      this.snookerOnRed && !this.isInClearancePhase
        ? 1
        : preBalls.find((b) => b.id === realOnTargets[0])?.spec.pointValue ?? 4;

    const offIds = this.collectOffTableBallIds(postBalls, events);
    // True simultaneous first contact at 2000Hz (dt = 0.5ms): strictly same substep (<= 0.25ms),
    // NEVER lumping a secondary pack-split collision 1-2ms (~6-10mm) AFTER a legal Red impact!
    const firstHitIds = this.findInitialSimultaneousCueBallContacts(0, events, 0.00025);
    const firstHitId = firstHitIds[0] ?? null;
    const firstHitBall = preBalls.find((b) => b.id === firstHitId);
    const pottedBalls = events
      .filter((e) => e.type === 'ball_potted')
      .map((e) => preBalls.find((b) => b.id === e.ballA)!);
    const jumpedObjects = preBalls.filter((b) => b.id !== 0 && offIds.has(b.id));

    const cueJumped = offIds.has(0);
    const cueScratched = pottedBalls.some((b) => b.id === 0) || cueJumped;
    const objectPotted = pottedBalls.filter((b) => b.id !== 0);

    // Official WPBSA Section 3 Rule 12 & Rule 11:
    // A nominated Free Ball takes the foul value of the ball "on" (`targetDefaultVal`, minimum 4 pts),
    // while any un-nominated third ball involved carries its own natural point value!
    const ballFoulValue = (b: BallState): number =>
      wasFreeBall && freeBallIdUsed !== null && b.id === freeBallIdUsed
        ? targetDefaultVal
        : b.spec.pointValue;

    let maxFoulVal = Math.max(4, targetDefaultVal);
    for (const hid of firstHitIds) {
      const hb = preBalls.find((b) => b.id === hid);
      if (hb) maxFoulVal = Math.max(maxFoulVal, ballFoulValue(hb));
    }
    for (const b of objectPotted) maxFoulVal = Math.max(maxFoulVal, ballFoulValue(b));
    for (const b of jumpedObjects) maxFoulVal = Math.max(maxFoulVal, ballFoulValue(b));

    // Check first-contact legality (including WPBSA Rule 12 simultaneous Free Ball + Ball On contact!)
    const allowedSimultaneousSet =
      wasFreeBall && freeBallIdUsed !== null
        ? new Set([freeBallIdUsed, ...realOnTargets])
        : new Set(legalTargets);
    const firstHitWasLegal =
      firstHitIds.length > 0 &&
      (wasFreeBall && freeBallIdUsed !== null
        ? firstHitIds.includes(freeBallIdUsed) &&
          firstHitIds.every((id) => allowedSimultaneousSet.has(id))
        : firstHitIds.every((id) => legalTargets.includes(id)));

    let foulReason: string | null = null;
    if (events.some((e) => e.type === 'miscue')) {
      foulReason = '滑杆犯规 (Miscue)';
    } else if (cueJumped) {
      foulReason = '母球跳出球台犯规';
    } else if (cueScratched) {
      foulReason = '母球落袋犯规 (In-Off)';
    } else if (jumpedObjects.length > 0) {
      foulReason = '目标球跳出球台犯规';
    } else if (!firstHitBall) {
      foulReason = '空杆未触球犯规 (Miss)';
    } else if (!firstHitWasLegal) {
      if (wasFreeBall && freeBallIdUsed !== null) {
        foulReason = `首碰非指定自由球犯规（指定${this.getSnookerBallNameZh(freeBallIdUsed)}，误碰${this.getSnookerBallNameZh(firstHitBall.id)}）`;
      } else if (!this.snookerOnRed && !this.isInClearancePhase && !wasFreeBall) {
        foulReason = `首碰非指定彩球犯规（指定${this.getSnookerBallNameZh(lockedColorForShot)}，误碰${this.getSnookerBallNameZh(firstHitBall.id)}）`;
      } else if (this.isInClearancePhase && !wasFreeBall) {
        const reqId = realOnTargets[0] ?? 22;
        foulReason = `清彩顺序犯规（应击${this.getSnookerBallNameZh(reqId)}，误碰${this.getSnookerBallNameZh(firstHitBall.id)}）`;
      } else {
        foulReason = `首碰错误目标球犯规（误碰${this.getSnookerBallNameZh(firstHitBall.id)}）`;
      }
    } else {
      // Check potted balls legality (WPBSA Section 3 Rule 10 & Rule 12 Free Ball)
      const effectiveFreeId =
        wasFreeBall && !realOnTargets.includes(firstHitBall.id) ? firstHitBall.id : freeBallIdUsed;
      if (this.snookerOnRed && !this.isInClearancePhase) {
        const illegalColor = objectPotted.find(
          (b) => b.spec.group === 'color' && (!wasFreeBall || b.id !== effectiveFreeId)
        );
        if (illegalColor) {
          foulReason = `红球回合${this.getSnookerBallNameZh(illegalColor.id)}落袋犯规`;
        }
      } else if (!this.isInClearancePhase) {
        // Nominated colour after a red
        if (objectPotted.length > 1) {
          foulReason = '彩球回合多颗球同时落袋犯规';
        } else if (objectPotted.length === 1 && objectPotted[0].id !== lockedColorForShot) {
          foulReason = `非指定彩球落袋犯规（指定${this.getSnookerBallNameZh(lockedColorForShot)}，进${this.getSnookerBallNameZh(objectPotted[0].id)}）`;
        }
      } else {
        // Clearance phase (2 -> 3 -> 4 -> 5 -> 6 -> 7)
        const reqClearId = realOnTargets[0];
        const allowedClearIds =
          wasFreeBall && effectiveFreeId !== null
            ? [reqClearId, effectiveFreeId]
            : [reqClearId];
        const illegalPot = objectPotted.find((b) => !allowedClearIds.includes(b.id));
        if (illegalPot) {
          foulReason = `清彩回合${this.getSnookerBallNameZh(illegalPot.id)}违规落袋`;
        }
      }

      // WPBSA Rule 12(e): Snookering behind nominated Free Ball is a foul (unless only Pink & Black remain)
      if (!foulReason && wasFreeBall && effectiveFreeId !== null && objectPotted.length === 0) {
        const nonCueLeft = postBalls.filter((b) => b.id !== 0 && b.phase !== 'potted');
        const onlyPinkAndBlack =
          nonCueLeft.length === 2 &&
          nonCueLeft.every((b) => b.id === 26 || b.id === 27);
        if (!onlyPinkAndBlack && this.isCueBallSnookered(postBalls, realOnTargets)) {
          // Verify whether removing the free ball alone lifts the snooker
          const withoutFree = postBalls.filter((b) => b.id !== effectiveFreeId);
          if (!this.isCueBallSnookered(withoutFree, realOnTargets)) {
            foulReason = '自由球击球后利用该自由球做斯诺克违例';
          }
        }
      }
    }

    // Respot cue ball into D-zone on scratch or jump off table
    if (cueScratched) {
      const cb = postBalls.find((b) => b.id === 0)!;
      this.respotBallSafely(cb, postBalls, {
        x: this.table.headStringX - this.table.dZoneRadius * 0.4,
        z: 0,
      });
      this.ballInHand = 'd_zone';
    }

    // Handle jumped-off Snooker balls: Reds stay off ('potted'), Colors respot highest-value first (WPBSA Rule 8a)!
    const sortedJumpedObjects = [...jumpedObjects].sort((a, b) => b.id - a.id);
    for (const jbPre of sortedJumpedObjects) {
      const jbPost = postBalls.find((x) => x.id === jbPre.id);
      if (!jbPost) continue;
      if (jbPre.spec.group === 'color') {
        this.respotSnookerColor(jbPost, postBalls);
      } else {
        jbPost.phase = 'potted';
        jbPost.offTableSince = undefined;
      }
    }

    // Always respot potted colors highest-value first (WPBSA Rule 8a) on foul, when on Red, or before clearance phase;
    // in clearance phase on a Free Ball, respot the Free Ball colour if potted!
    const sortedPottedColors = objectPotted
      .filter((b) => b.spec.group === 'color')
      .sort((a, b) => b.id - a.id);
    for (const bPre of sortedPottedColors) {
      const isClearanceFreeBallColor =
        this.isInClearancePhase && wasFreeBall && !realOnTargets.includes(bPre.id);
      if (Boolean(foulReason) || !this.isInClearancePhase || isClearanceFreeBallColor) {
        const bPost = postBalls.find((x) => x.id === bPre.id)!;
        this.respotSnookerColor(bPost, postBalls);
      }
    }

    if (foulReason) {
      this.scores[opp] += maxFoulVal;
      this.currentBreak = 0;
      this.snookerBreakTallies = [];
      this.snookerFrameTimeline.push({ kind: 'turn_switch', player: p });

      // Official WPBSA Section 3 Rule 5: When only Black remains, the first score OR FOUL ends the frame
      // (unless scores are tied -> Respotted Black!)
      if (onlyBlackRemainedBefore) {
        if (this.scores[0] === this.scores[1]) {
          const black = postBalls.find((b) => b.id === 27)!;
          this.respotSnookerColor(black, postBalls);
          const cb = postBalls.find((b) => b.id === 0)!;
          this.respotBallSafely(cb, postBalls, { x: this.table.headStringX - 0.12, z: 0 });
          this.ballInHand = 'd_zone';
          this.currentPlayer = opp;
          this.isInClearancePhase = true;
          this.snookerOnRed = false;
          return {
            isLegal: false,
            isFoul: true,
            foulReasonZh: foulReason,
            pointsAwarded: 0,
            foulPointsToOpponent: maxFoulVal,
            turnContinues: false,
            frameOver: false,
            matchOver: false,
            frameWinnerIndex: null,
            bannerTitleZh: `黑球犯规罚 ${maxFoulVal} 分 · 平分重置黑球决胜！`,
            bannerDetailZh: `${foulReason} (${this.playerNames[opp]} +${maxFoulVal} 分)`,
          };
        }
        const winIdx = this.scores[0] > this.scores[1] ? 0 : 1;
        return this.finishFrame(
          winIdx,
          `最后黑球犯规罚 ${maxFoulVal} 分 · 本局结束`,
          `${foulReason} · ${this.playerNames[winIdx]} 以 ${this.scores[0]} : ${this.scores[1]} 获胜`,
          true,
          foulReason,
          maxFoulVal
        );
      }

      this.pendingFoulRestoreBalls = cloneBalls(preBalls);
      this.pendingFoulOffender = p;
      this.pendingFoulPreSnapshot = preSnap;
      this.currentPlayer = opp;

      // Reset next player's target: if reds remain on table, next player starts on Red!
      const redsRemaining = postBalls.some((b) => b.spec.group === 'red' && b.phase !== 'potted');
      if (redsRemaining) {
        this.snookerOnRed = true;
        this.isInClearancePhase = false;
      } else {
        this.snookerOnRed = false;
        this.isInClearancePhase = true;
      }

      // Official WPBSA Rule 12: Free Ball is ONLY offered when cue ball is genuinely snookered!
      const isSnookeredNow = !cueScratched && this.isCueBallSnookered(postBalls);

      // Official WPBSA Section 3 Rule 14: Foul AND a Miss (`replay_opponent`) is ONLY called when:
      // 1) `snookerMissRule` is enabled,
      // 2) the striker failed to first contact a ball "on" (`!firstHitBall || !firstHitWasLegal`), AND
      // 3) snookers were NOT required before or after the stroke (`!preMetrics.isOver && !postMetrics.isOver`)!
      const postMetrics = this.computeSnookerScoreMetrics(postBalls);
      const isFoulAndMiss =
        this.config.snookerMissRule &&
        (!firstHitBall || !firstHitWasLegal) &&
        !preMetrics.isOver &&
        !postMetrics.isOver;

      const decisions: FoulDecisionOption[] = [
        {
          id: 'replay_here',
          hotkey: '5',
          labelZh: '让对方接着打',
          descriptionZh: '保持当前台面，要求犯规方继续击球',
        },
      ];
      if (isFoulAndMiss) {
        decisions.push({
          id: 'replay_opponent',
          hotkey: '6',
          labelZh: '复位让对方重打',
          descriptionZh: '未解到目标球 (Miss)，恢复球型由犯规方重打',
        });
      }
      if (this.config.snookerFreeBall && isSnookeredNow) {
        decisions.push({
          id: 'free_ball',
          hotkey: '7',
          labelZh: '声明自由球',
          descriptionZh: '形成斯诺克遮挡，任选一颗球视作目标球',
        });
      }

      const freeNotice = isSnookeredNow && this.config.snookerFreeBall ? ' · 形成斯诺克（可声明自由球）' : '';

      return {
        isLegal: false,
        isFoul: true,
        foulReasonZh: foulReason,
        pointsAwarded: 0,
        foulPointsToOpponent: maxFoulVal,
        turnContinues: false,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: isFoulAndMiss
          ? `犯规并形成未解到 (Miss) · 罚 ${maxFoulVal} 分`
          : `犯规 · 罚 ${maxFoulVal} 分`,
        bannerDetailZh: `${foulReason}${freeNotice}`,
        isSnookeredAfterFoul: isSnookeredNow,
        isFoulAndMiss,
        foulDecisions: decisions,
      };
    }

    // Legal shot!
    if (objectPotted.length > 0) {
      let pts = 0;
      if (this.snookerOnRed && !this.isInClearancePhase) {
        // Each red (or free-ball colour acting as red) = 1 point
        pts = objectPotted.length * 1;
        for (const bPre of objectPotted) {
          this.recordSnookerPotToScoreboard(bPre, 1);
        }
        this.snookerOnRed = false; // Next shot is a nominated color!
      } else if (!this.isInClearancePhase) {
        // Potted nominated color after a red -> respot color, return to red (or enter clearance if 0 reds left!)
        pts = objectPotted[0].spec.pointValue;
        this.recordSnookerPotToScoreboard(objectPotted[0], pts);
        const redsStillLeft = postBalls.some((b) => b.spec.group === 'red' && b.phase !== 'potted');
        if (redsStillLeft) {
          this.snookerOnRed = true;
        } else {
          this.snookerOnRed = false;
          this.isInClearancePhase = true;
        }
      } else {
        // Clearance phase: score the ball "on" value once (even if Free Ball + real clearance ball both dropped!)
        const onVal = preBalls.find((b) => b.id === realOnTargets[0])?.spec.pointValue ?? objectPotted[0].spec.pointValue;
        pts = onVal;
        this.recordSnookerPotToScoreboard(objectPotted[0], pts);
      }

      this.scores[p] += pts;
      this.currentBreak += pts;
      this.highestBreaks[p] = Math.max(this.highestBreaks[p], this.currentBreak);

      // Check if all balls (reds + all 6 colors) are cleared!
      const anyObjectLeft = postBalls.some((b) => b.id !== 0 && b.phase !== 'potted');
      if (!anyObjectLeft) {
        if (this.scores[0] === this.scores[1]) {
          // Official WPBSA Respotted Black tie-breaker!
          const black = postBalls.find((b) => b.id === 27)!;
          this.respotSnookerColor(black, postBalls);
          const cb = postBalls.find((b) => b.id === 0)!;
          this.respotBallSafely(cb, postBalls, { x: this.table.headStringX - 0.12, z: 0 });
          this.ballInHand = 'd_zone';
          this.isInClearancePhase = true;
          this.currentBreak = 0;
          this.snookerBreakTallies = [];
          this.snookerFrameTimeline.push({ kind: 'turn_switch', player: p });
          return {
            isLegal: true,
            isFoul: false,
            foulReasonZh: null,
            pointsAwarded: pts,
            foulPointsToOpponent: 0,
            turnContinues: true,
            frameOver: false,
            matchOver: false,
            frameWinnerIndex: null,
            bannerTitleZh: '平分延分决胜 · 重置黑球 (Respotted Black)！',
            bannerDetailZh: '双方总分相同，置黑球于置球点、母球置于 D 区进行一球决胜',
          };
        }
        const winIdx = this.scores[0] > this.scores[1] ? 0 : 1;
        return this.finishFrame(
          winIdx,
          `清台收官！单杆 ${this.currentBreak} 分`,
          `${this.playerNames[winIdx]} 以 ${this.scores[0]} : ${this.scores[1]} 赢得本局斯诺克`
        );
      }

      return {
        isLegal: true,
        isFoul: false,
        foulReasonZh: null,
        pointsAwarded: pts,
        foulPointsToOpponent: 0,
        turnContinues: true,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: `${this.playerNames[p]} 得分 +${pts} (单杆 ${this.currentBreak})`,
        bannerDetailZh: this.isInClearancePhase
          ? `清彩目标：${this.getSnookerBallNameZh(this.getLegalTargetBallIds(postBalls)[0] ?? 22)}`
          : this.snookerOnRed
            ? '下一杆目标：红球 (1 分)'
            : '下一杆目标：彩球（按 F 俯视点选指定彩球）',
      };
    }

    // Legal safety / miss pot -> Turn Switch (insert White Ball bead into player's corner timeline!)
    this.currentBreak = 0;
    this.snookerBreakTallies = [];
    this.snookerFrameTimeline.push({ kind: 'turn_switch', player: p });
    this.currentPlayer = opp;
    const redsStillOnTable = postBalls.some((b) => b.spec.group === 'red' && b.phase !== 'potted');
    if (redsStillOnTable) {
      this.snookerOnRed = true;
      this.isInClearancePhase = false;
    } else {
      this.snookerOnRed = false;
      this.isInClearancePhase = true;
    }

    return {
      isLegal: true,
      isFoul: false,
      foulReasonZh: null,
      pointsAwarded: 0,
      foulPointsToOpponent: 0,
      turnContinues: false,
      frameOver: false,
      matchOver: false,
      frameWinnerIndex: null,
      bannerTitleZh: `安全球 / 未进 · 轮到 ${this.playerNames[opp]}`,
      bannerDetailZh: `当前比分 ${this.scores[0]} : ${this.scores[1]}`,
    };
  }

  private evaluatePyramidShot(
    _preBalls: BallState[],
    postBalls: BallState[],
    events: PhysicsEvent[]
  ): ShotOutcomeSummary {
    const p = this.currentPlayer;
    const opp = (1 - p) as 0 | 1;
    const wasBreak = this.isBreakShot;
    const activeCalledPocket = this.calledPocketIndex;
    this.isBreakShot = false;
    this.calledPocketLocked = false;
    const frameTarget = CueSportRuleEngine.PYRAMID_FRAME_TARGET;

    const offIds = this.collectOffTableBallIds(postBalls, events);
    const strikerId = this.activeCueBallId;
    const firstHit = this.findFirstCueBallContact(strikerId, events);
    const pottedEvents = events.filter((e) => e.type === 'ball_potted');
    const pottedIds = pottedEvents.map((e) => e.ballA);
    const strikerPotted = pottedIds.includes(strikerId);
    const otherPotted = pottedIds.filter((id) => id !== strikerId);
    const railAfterContact = this.didAnyBallHitCushionAfterContact(events);

    let foulReason: string | null = null;
    if (events.some((e) => e.type === 'miscue')) foulReason = '滑杆犯规';
    else if (offIds.size > 0) foulReason = '球跳出球台违例';
    else if (firstHit === null) foulReason = '母球未碰触任何球犯规';
    else if (strikerPotted && !this.config.pyramidOwnBallScores) {
      foulReason = '传统模式母球落袋犯规';
    } else if (wasBreak && this.config.breakFourBallsRail && pottedIds.length === 0) {
      const distinctCushionBalls = new Set(
        events
          .filter((e) => (e.type === 'ball_cushion' || e.type === 'ball_jaw') && e.ballA !== strikerId)
          .map((e) => e.ballA)
      );
      if (distinctCushionBalls.size < 3) {
        foulReason = `俄式开球违例 (无球落袋且仅有 ${distinctCushionBalls.size} 颗目标球吃库，不足 3 颗)`;
      }
    } else if (pottedIds.length === 0 && !railAfterContact) {
      foulReason = '撞击后无球落袋且无球吃库违例';
    }

    // Respot any jumped-off Pyramid balls onto foot spot / head string
    for (const jid of offIds) {
      const jb = postBalls.find((b) => b.id === jid);
      if (jb) {
        const pref =
          jid === 0 && !this.config.pyramidAnyCueBall
            ? { x: this.table.headStringX - 0.14, z: 0 }
            : { x: this.table.footSpotX, z: 0 };
        this.respotBallSafely(jb, postBalls, pref);
      }
    }

    // If fixed cue ball mode and striker 0 potted, respot behind head string
    if (!this.config.pyramidAnyCueBall && strikerPotted) {
      const cb = postBalls.find((b) => b.id === 0)!;
      this.respotBallSafely(cb, postBalls, { x: this.table.headStringX - 0.14, z: 0 });
      this.ballInHand = 'behind_head_string';
    }

    if (foulReason) {
      // Official ICP Russian Pyramid Rule: any balls pocketed on a foul shot are respotted onto the foot spot!
      for (const pid of pottedIds) {
        if (pid === 0 && !this.config.pyramidAnyCueBall) continue;
        const pb = postBalls.find((b) => b.id === pid);
        if (pb) {
          this.respotBallSafely(pb, postBalls, { x: this.table.footSpotX, z: 0 });
        }
      }
      this.scores[opp] += 1; // ICP Russian Pyramid penalty point to opponent!
      this.currentBreak = 0;
      this.currentPlayer = opp;
      this.ensureValidPyramidCueBall(postBalls);

      if (this.scores[opp] >= frameTarget) {
        return this.finishFrame(
          opp,
          `对手犯规罚分满 ${frameTarget} 分 · ${this.playerNames[opp]} 赢下本局！`,
          `俄式金字塔单局比分 ${this.scores[0]} : ${this.scores[1]}`,
          true,
          foulReason,
          1
        );
      }

      return {
        isLegal: false,
        isFoul: true,
        foulReasonZh: foulReason,
        pointsAwarded: 0,
        foulPointsToOpponent: 1,
        turnContinues: false,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: `俄式违例 · 对手 +1 分`,
        bannerDetailZh: foulReason,
      };
    }

    let validPotEvents = pottedEvents.filter(
      (e) => e.ballA !== strikerId || this.config.pyramidOwnBallScores
    );
    if (!wasBreak && this.config.callPocket === 'all_shots') {
      const calledMatches =
        activeCalledPocket !== null
          ? validPotEvents.filter((e) => e.pocketIndex === activeCalledPocket)
          : [];
      if (calledMatches.length === 0) {
        // Respot uncalled pocketed balls onto foot spot and end turn
        for (const ev of validPotEvents) {
          if (ev.ballA === 0 && !this.config.pyramidAnyCueBall) continue;
          const pb = postBalls.find((b) => b.id === ev.ballA);
          if (pb) this.respotBallSafely(pb, postBalls, { x: this.table.footSpotX, z: 0 });
        }
        validPotEvents = [];
      } else {
        validPotEvents = calledMatches;
      }
    }

    const validPots =
      !wasBreak && this.config.callPocket === 'all_shots'
        ? validPotEvents.length
        : otherPotted.length + (strikerPotted && this.config.pyramidOwnBallScores ? 1 : 0);
    this.ensureValidPyramidCueBall(postBalls);

    if (validPots > 0) {
      this.scores[p] += validPots;
      this.currentBreak += validPots;
      this.highestBreaks[p] = Math.max(this.highestBreaks[p], this.currentBreak);

      if (
        this.scores[p] >= frameTarget ||
        postBalls.filter((b) => b.phase !== 'potted').length <= 1
      ) {
        const winIdx = this.scores[0] >= this.scores[1] ? 0 : 1;
        return this.finishFrame(
          winIdx,
          strikerPotted ? '精彩俄式“自落球”制胜本局！' : `俄式金字塔满 ${frameTarget} 球获胜！`,
          `单局比分 ${this.scores[0]} : ${this.scores[1]}`
        );
      }

      return {
        isLegal: true,
        isFoul: false,
        foulReasonZh: null,
        pointsAwarded: validPots,
        foulPointsToOpponent: 0,
        turnContinues: true,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: strikerPotted
          ? `精彩俄式自落球 (Свояк) +${validPots} 分！`
          : `${this.playerNames[p]} 紧袋进球 +${validPots} 分！`,
        bannerDetailZh: this.config.pyramidAnyCueBall
          ? `本局 ${this.scores[0]} : ${this.scores[1]} (抢 ${frameTarget} 球) · 按 Tab 或 F 可切换母球`
          : `本局 ${this.scores[0]} : ${this.scores[1]} (抢 ${frameTarget} 球)`,
      };
    }

    this.currentBreak = 0;
    this.currentPlayer = opp;
    return {
      isLegal: true,
      isFoul: false,
      foulReasonZh: null,
      pointsAwarded: 0,
      foulPointsToOpponent: 0,
      turnContinues: false,
      frameOver: false,
      matchOver: false,
      frameWinnerIndex: null,
      bannerTitleZh: `未进球 · 轮到 ${this.playerNames[opp]}`,
      bannerDetailZh: this.config.pyramidAnyCueBall ? '可任选台面球作为母球击打' : '交换出杆权',
    };
  }

  private ensureValidPyramidCueBall(balls: BallState[]): void {
    const cur = balls.find((b) => b.id === this.activeCueBallId && b.phase !== 'potted');
    if (cur) return;
    const firstActive = balls.find((b) => b.phase !== 'potted');
    if (firstActive) this.activeCueBallId = firstActive.id;
  }

  private evaluateCaromShot(
    _preBalls: BallState[],
    postBalls: BallState[],
    events: PhysicsEvent[]
  ): ShotOutcomeSummary {
    const p = this.currentPlayer;
    const opp = (1 - p) as 0 | 1;
    const wasBreak = this.isBreakShot;
    this.isBreakShot = false;

    const cbId = p === 0 ? 0 : 1;
    const reqCushions = this.config.caromRequiredCushions;
    const miscued = events.some((e) => e.type === 'miscue');
    const offIds = this.collectOffTableBallIds(postBalls, events);
    if (offIds.size > 0) {
      // Official UMB Article 17.2 longitudinal spotting:
      // Red (#2) -> Foot Spot; Incoming striker's cue ball -> Head Spot; Partner's cue ball -> Center Spot (0, 0)
      const incomingCueId = opp === 0 ? 0 : 1;
      for (const jid of offIds) {
        const jb = postBalls.find((b) => b.id === jid);
        if (jb) {
          const spot =
            jid === 2
              ? { x: this.table.footSpotX, z: 0 }
              : jid === incomingCueId
                ? { x: this.table.headStringX, z: 0 }
                : { x: 0, z: 0 };
          this.respotBallSafely(jb, postBalls, spot);
        }
      }
      this.currentBreak = 0;
      this.currentPlayer = opp;
      this.activeCueBallId = incomingCueId;
      return {
        isLegal: false,
        isFoul: true,
        foulReasonZh: '台球跳出球台违例',
        pointsAwarded: 0,
        foulPointsToOpponent: 0,
        turnContinues: false,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: `台球出界违例 · 轮到 ${this.playerNames[opp]}`,
        bannerDetailZh: '出界球已按 UMB 规则置回中轴置球点并交换出杆权',
      };
    }

    const hitObjects = new Set<number>();
    let firstObjectHit: number | null = null;
    let cushionsBeforeSecondBall = 0;
    let totalCueCushions = 0;
    let lastCushionBank: number | undefined;
    let completedCarom = false;

    for (const ev of events) {
      if (ev.type === 'ball_cushion' && ev.ballA === cbId) {
        // Official UMB Article 15: Multiple consecutive contacts on the SAME cushion bank without an
        // intervening ball contact count as ONE single cushion!
        if (ev.cushionBankIndex !== undefined && ev.cushionBankIndex === lastCushionBank) {
          continue;
        }
        lastCushionBank = ev.cushionBankIndex;
        totalCueCushions++;
        if (hitObjects.size < 2) {
          cushionsBeforeSecondBall++;
        }
      } else if (ev.type === 'ball_ball' && (ev.ballA === cbId || ev.ballB === cbId)) {
        const other = ev.ballA === cbId ? ev.ballB! : ev.ballA;
        if (firstObjectHit === null) {
          firstObjectHit = other;
        }
        lastCushionBank = undefined; // Intervening ball contact resets same-cushion state
        hitObjects.add(other);
        if (hitObjects.size === 2 && !completedCarom) {
          if (cushionsBeforeSecondBall >= reqCushions) {
            completedCarom = true;
          }
        }
      }
    }

    // Official UMB Article 13: Opening break shot MUST contact the Red ball (#2) first!
    if (wasBreak && firstObjectHit !== null && firstObjectHit !== 2) {
      this.currentBreak = 0;
      this.currentPlayer = opp;
      this.activeCueBallId = opp === 0 ? 0 : 1;
      return {
        isLegal: false,
        isFoul: true,
        foulReasonZh: '开伦开球违例（开球须首碰红球）',
        pointsAwarded: 0,
        foulPointsToOpponent: 0,
        turnContinues: false,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: `开球违例 · 轮到 ${this.playerNames[opp]} (${opp === 0 ? '白球' : '黄球'})`,
        bannerDetailZh: '国际开伦规则：开球必须首先撞击远端置球点红球',
      };
    }

    if (miscued) {
      this.currentBreak = 0;
      this.currentPlayer = opp;
      this.activeCueBallId = opp === 0 ? 0 : 1;
      return {
        isLegal: false,
        isFoul: true,
        foulReasonZh: '滑杆违例 (Miscue)',
        pointsAwarded: 0,
        foulPointsToOpponent: 0,
        turnContinues: false,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: `滑杆违例 · 轮到 ${this.playerNames[opp]}`,
        bannerDetailZh: '交换母球与出杆权',
      };
    }

    if (completedCarom) {
      this.scores[p] += 1;
      this.currentBreak += 1;
      this.highestBreaks[p] = Math.max(this.highestBreaks[p], this.currentBreak);

      if (this.scores[p] >= this.config.raceTo) {
        return this.finishFrame(
          p,
          `开伦达标 ${this.scores[p]} 分获胜！`,
          `${this.playerNames[p]} 最高连杆 ${this.highestBreaks[p]} 分`
        );
      }

      return {
        isLegal: true,
        isFoul: false,
        foulReasonZh: null,
        pointsAwarded: 1,
        foulPointsToOpponent: 0,
        turnContinues: true,
        frameOver: false,
        matchOver: false,
        frameWinnerIndex: null,
        bannerTitleZh: `精彩 ${cushionsBeforeSecondBall} 库开伦得分！(+1 · 连杆 ${this.currentBreak})`,
        bannerDetailZh: `母球完成 ${cushionsBeforeSecondBall} 次有效吃库并双碰两颗目标球，继续击球`,
      };
    }

    this.currentBreak = 0;
    this.currentPlayer = opp;
    this.activeCueBallId = opp === 0 ? 0 : 1;

    const detail =
      hitObjects.size < 2
        ? `仅碰触 ${hitObjects.size}/2 颗目标球 (共吃 ${totalCueCushions} 库)`
        : `碰触第二颗球前仅吃 ${cushionsBeforeSecondBall}/${reqCushions} 库，差 ${reqCushions - cushionsBeforeSecondBall} 库`;

    return {
      isLegal: true,
      isFoul: false,
      foulReasonZh: null,
      pointsAwarded: 0,
      foulPointsToOpponent: 0,
      turnContinues: false,
      frameOver: false,
      matchOver: false,
      frameWinnerIndex: null,
      bannerTitleZh: `开伦未得分 · 轮到 ${this.playerNames[opp]} (${opp === 0 ? '白球' : '黄点球'})`,
      bannerDetailZh: detail,
    };
  }

  private finishFrame(
    winner: 0 | 1,
    titleZh: string,
    detailZh: string,
    isFoul = false,
    foulReasonZh: string | null = null,
    foulPointsToOpponent = 0
  ): ShotOutcomeSummary {
    this.frameOver = true;
    this.framesWon[winner]++;
    const targetFrames =
      this.discipline === 'carom3' || this.discipline === 'carom1'
        ? 1
        : Math.max(1, this.config.raceTo);

    if (this.framesWon[winner] >= targetFrames) {
      this.matchOver = true;
      this.winnerIndex = winner;
    }

    return {
      isLegal: !isFoul,
      isFoul,
      foulReasonZh,
      pointsAwarded: 0,
      foulPointsToOpponent,
      turnContinues: false,
      frameOver: true,
      matchOver: this.matchOver,
      frameWinnerIndex: winner,
      bannerTitleZh: titleZh,
      bannerDetailZh: `${detailZh} · 大比分 ${this.framesWon[0]} : ${this.framesWon[1]}`,
    };
  }

  private applyPoolBallInHand(wasBreak: boolean): void {
    if (this.config.foulBallInHand === 'play_as_lies') {
      this.ballInHand = false;
    } else if (this.config.foulBallInHand === 'behind_head_string' || (wasBreak && this.discipline === 'american8')) {
      this.ballInHand = 'behind_head_string';
    } else {
      this.ballInHand = 'anywhere';
    }
  }

  private findFirstCueBallContact(cueBallId: number, events: PhysicsEvent[]): number | null {
    for (const e of events) {
      if (e.type === 'ball_ball' && (e.ballA === cueBallId || e.ballB === cueBallId)) {
        return e.ballA === cueBallId ? e.ballB! : e.ballA;
      }
    }
    return null;
  }

  private findInitialSimultaneousCueBallContacts(
    cueBallId: number,
    events: PhysicsEvent[],
    windowSec = 0.002
  ): number[] {
    const ids: number[] = [];
    let firstTime: number | null = null;
    for (const e of events) {
      if (e.type === 'ball_ball' && (e.ballA === cueBallId || e.ballB === cueBallId)) {
        if (firstTime === null) {
          firstTime = e.time;
        } else if (e.time - firstTime > windowSec) {
          break;
        }
        const other = e.ballA === cueBallId ? e.ballB! : e.ballA;
        if (!ids.includes(other)) ids.push(other);
      }
    }
    return ids;
  }

  private didAnyBallHitCushionAfterContact(events: PhysicsEvent[]): boolean {
    let firstContactTime = Infinity;
    for (const e of events) {
      if (e.type === 'ball_ball' && e.time < firstContactTime) {
        firstContactTime = e.time;
      }
    }
    if (!Number.isFinite(firstContactTime)) return false;
    for (const e of events) {
      if (
        e.time >= firstContactTime - 1e-6 &&
        (e.type === 'ball_cushion' || e.type === 'ball_jaw' || e.type === 'ball_potted')
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * Official WPBSA Color Respotting Rule:
   * 1. Own spot if free;
   * 2. Otherwise highest-value unoccupied color spot (27 -> 26 -> 25 -> 24 -> 23 -> 22);
   * 3. Otherwise along +X center line behind own spot toward top cushion as close as possible.
   */
  public respotSnookerColor(colorBall: BallState, allBalls: BallState[]): void {
    const spots = getSnookerColorSpots(this.table);
    const ownSpot = spots[colorBall.id];
    colorBall.phase = 'stationary';
    colorBall.pottedPocketId = null;
    colorBall.offTableSince = undefined;
    colorBall.vel = { x: 0, y: 0, z: 0 };
    colorBall.angVel = { x: 0, y: 0, z: 0 };
    colorBall.orientation = quatIdentity();

    if (isValidBallPlacement(ownSpot.x, ownSpot.z, colorBall.id, allBalls, this.table)) {
      colorBall.pos = { x: ownSpot.x, y: colorBall.radius, z: ownSpot.z };
      return;
    }

    for (const candidateId of [27, 26, 25, 24, 23, 22]) {
      const sp = spots[candidateId];
      if (isValidBallPlacement(sp.x, sp.z, colorBall.id, allBalls, this.table)) {
        colorBall.pos = { x: sp.x, y: colorBall.radius, z: sp.z };
        return;
      }
    }

    // Official WPBSA Rule 8(c): place as near own spot as possible in a straight line toward top cushion (+X);
    // if no space exists up to top cushion (e.g. Pink/Black blocked to rail), search straight toward baulk (-X).
    const maxTopX = this.table.playLength * 0.5 - colorBall.radius - 0.004;
    const minBaulkX = -this.table.playLength * 0.5 + colorBall.radius + 0.004;
    for (let cx = ownSpot.x + 0.002; cx <= maxTopX; cx += 0.002) {
      if (isValidBallPlacement(cx, ownSpot.z, colorBall.id, allBalls, this.table)) {
        colorBall.pos = { x: cx, y: colorBall.radius, z: ownSpot.z };
        return;
      }
    }
    for (let cx = ownSpot.x - 0.002; cx >= minBaulkX; cx -= 0.002) {
      if (isValidBallPlacement(cx, ownSpot.z, colorBall.id, allBalls, this.table)) {
        colorBall.pos = { x: cx, y: colorBall.radius, z: ownSpot.z };
        return;
      }
    }

    this.respotBallSafely(colorBall, allBalls, ownSpot);
  }

  public respotBallSafely(ball: BallState, allBalls: BallState[], preferred: Vec2): void {
    ball.phase = 'stationary';
    ball.pottedPocketId = null;
    ball.offTableSince = undefined;
    ball.vel = { x: 0, y: 0, z: 0 };
    ball.angVel = { x: 0, y: 0, z: 0 };

    if (isValidBallPlacement(preferred.x, preferred.z, ball.id, allBalls, this.table)) {
      ball.pos = { x: preferred.x, y: ball.radius, z: preferred.z };
      return;
    }

    // Official WPA Rule 1.4 / ICP / UMB longitudinal string spotting:
    // First scan straight toward the foot/top rail (+X) at 1.5mm resolution so spotted balls freeze cleanly behind blockers,
    // then scan toward the head/baulk rail (-X) along preferred.z if the foot end is full, before falling back to radial rings.
    const maxX = this.table.playLength * 0.5 - ball.radius - 0.003;
    const minX = -this.table.playLength * 0.5 + ball.radius + 0.003;
    for (let cx = preferred.x + 0.0015; cx <= maxX; cx += 0.0015) {
      if (isValidBallPlacement(cx, preferred.z, ball.id, allBalls, this.table)) {
        ball.pos = { x: cx, y: ball.radius, z: preferred.z };
        return;
      }
    }
    for (let cx = preferred.x - 0.0015; cx >= minX; cx -= 0.0015) {
      if (isValidBallPlacement(cx, preferred.z, ball.id, allBalls, this.table)) {
        ball.pos = { x: cx, y: ball.radius, z: preferred.z };
        return;
      }
    }

    for (let step = 1; step <= 80; step++) {
      const delta = step * 0.015;
      for (let a = 0; a < 12; a++) {
        const ang = (a * Math.PI) / 6;
        const cx = preferred.x + Math.cos(ang) * delta;
        const cz = preferred.z + Math.sin(ang) * delta;
        if (isValidBallPlacement(cx, cz, ball.id, allBalls, this.table)) {
          ball.pos = { x: cx, y: ball.radius, z: cz };
          return;
        }
      }
    }
    ball.pos = { x: preferred.x, y: ball.radius, z: preferred.z };
  }
}
