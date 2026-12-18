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
import { buildOpeningRack, getSnookerColorSpots } from './rackBuilder';

export type PoolGroup = 'solids' | 'stripes' | null;

export interface FoulDecisionOption {
  id: 'play_on' | 'replay_opponent' | 'free_ball';
  labelZh: string;
  descriptionZh: string;
}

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
  pushOutAvailable: boolean;
  snookerOnRed: boolean;
  nominatedColorId: number;
  clearanceColorIndex: number;
  isInClearancePhase: boolean;
  isFreeBallActive: boolean;
  frameOver: boolean;
  matchOver: boolean;
  winnerIndex: number | null;
  shotCount: number;
}

export class CueSportRuleEngine {
  public discipline: DisciplineId;
  public mode: GameMode;
  public config: CustomRuleConfig;
  public table: TableBlueprint;

  public playerNames: [string, string] = ['玩家 1 (邹卓恒)', 'AI 对手'];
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

  // 9-Ball state
  public pushOutAvailable = false;

  // Snooker state
  public snookerOnRed = true;
  public nominatedColorId = 27; // Default Black (27); auto-detected or user-picked
  public clearanceColorIndex = 0; // 0..5 -> 22..27
  public isInClearancePhase = false;
  public isFreeBallActive = false;
  public pendingFoulRestoreBalls: BallState[] | null = null;
  public pendingFoulOffender: 0 | 1 | null = null;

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
    this.pushOutAvailable = false;
    this.snookerOnRed = true;
    this.nominatedColorId = 27;
    this.clearanceColorIndex = 0;
    this.isInClearancePhase = false;
    this.isFreeBallActive = false;
    this.pendingFoulRestoreBalls = null;
    this.pendingFoulOffender = null;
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

    return buildOpeningRack(this.discipline, this.table, 100 + this.framesWon[0] * 17 + this.framesWon[1] * 31);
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
      pushOutAvailable: this.pushOutAvailable,
      snookerOnRed: this.snookerOnRed,
      nominatedColorId: this.nominatedColorId,
      clearanceColorIndex: this.clearanceColorIndex,
      isInClearancePhase: this.isInClearancePhase,
      isFreeBallActive: this.isFreeBallActive,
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
    this.pushOutAvailable = snap.pushOutAvailable;
    this.snookerOnRed = snap.snookerOnRed;
    this.nominatedColorId = snap.nominatedColorId;
    this.clearanceColorIndex = snap.clearanceColorIndex;
    this.isInClearancePhase = snap.isInClearancePhase;
    this.isFreeBallActive = snap.isFreeBallActive;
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
        if (this.isFreeBallActive) {
          return active.map((b) => b.id);
        }
        const reds = active.filter((b) => b.spec.group === 'red').map((b) => b.id);
        if (this.isInClearancePhase || (reds.length === 0 && this.snookerOnRed)) {
          this.isInClearancePhase = true;
          const colorsLeft = active
            .filter((b) => b.spec.group === 'color')
            .sort((a, b) => a.id - b.id);
          return colorsLeft.length > 0 ? [colorsLeft[0].id] : [];
        }
        if (this.snookerOnRed) {
          return reds;
        } else {
          // Nominated color (or any color on table if auto-nominate)
          const hasNom = active.some((b) => b.id === this.nominatedColorId);
          return hasNom
            ? [this.nominatedColorId]
            : active.filter((b) => b.spec.group === 'color').map((b) => b.id);
        }
      }

      case 'pyramid': {
        return active.map((b) => b.id);
      }

      case 'carom3':
      case 'carom1': {
        return active.map((b) => b.id);
      }
    }
  }

  /**
   * Returns selectable cue balls (vital for Free Russian Pyramid where ANY ball can be used as striker!).
   */
  public getSelectableCueBallIds(balls: BallState[]): number[] {
    if (this.isRulelessMode()) {
      const cb = balls.find((b) => b.id === 0 && b.phase !== 'potted' && b.phase !== 'off_table');
      return cb
        ? [0]
        : balls.filter((b) => b.phase !== 'potted' && b.phase !== 'off_table').map((b) => b.id);
    }
    if (this.discipline === 'pyramid' && this.config.pyramidAnyCueBall && !this.isBreakShot) {
      return balls.filter((b) => b.phase !== 'potted' && b.phase !== 'off_table').map((b) => b.id);
    }
    if (this.discipline === 'carom3' || this.discipline === 'carom1') {
      return [this.currentPlayer === 0 ? 0 : 1];
    }
    return [0];
  }

  /**
   * Auto-infers Snooker nominated color from aim direction when player hasn't manually locked one.
   */
  public autoDetectSnookerNomination(balls: BallState[], aimAzimuthRad: number): number {
    if (
      (this.discipline !== 'snooker15' && this.discipline !== 'snooker6') ||
      this.snookerOnRed ||
      this.isInClearancePhase
    ) {
      return this.nominatedColorId;
    }
    const cb = balls.find((b) => b.id === 0 && b.phase !== 'potted');
    if (!cb) return this.nominatedColorId;

    const fx = Math.cos(aimAzimuthRad);
    const fz = Math.sin(aimAzimuthRad);
    let bestColor = this.nominatedColorId;
    let bestSin = 0.35; // within ~20 deg cone

    for (const b of balls) {
      if (b.phase === 'potted' || b.spec.group !== 'color') continue;
      const dx = b.pos.x - cb.pos.x;
      const dz = b.pos.z - cb.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 1e-4) continue;
      const dot = (dx * fx + dz * fz) / dist;
      if (dot > 0.85) {
        const perp = Math.abs(dx * fz - dz * fx) / dist;
        if (perp < bestSin) {
          bestSin = perp;
          bestColor = b.id;
        }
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
    this.shotCount++;
    this.ballInHand = false;
    this.pendingFoulRestoreBalls = null;
    this.pendingFoulOffender = null;

    if (this.isRulelessMode() || this.mode === 'drill') {
      return this.evaluatePracticeShot(postBalls, events);
    }

    switch (this.discipline) {
      case 'heyball':
      case 'american8':
        return this.evaluateEightBallShot(preBalls, postBalls, events);
      case 'american9':
        return this.evaluateNineBallShot(preBalls, postBalls, events);
      case 'snooker15':
      case 'snooker6':
        return this.evaluateSnookerShot(preBalls, postBalls, events);
      case 'pyramid':
        return this.evaluatePyramidShot(preBalls, postBalls, events);
      case 'carom3':
      case 'carom1':
        return this.evaluateCaromShot(preBalls, postBalls, events);
    }
  }

  /**
   * Handles Snooker incoming player's decision after an opponent's foul ("Play On", "Opponent Replay / Miss", "Free Ball").
   */
  public applySnookerFoulDecision(
    decision: 'play_on' | 'replay_opponent' | 'free_ball',
    currentBalls: BallState[]
  ): BallState[] {
    if (decision === 'replay_opponent' && this.pendingFoulRestoreBalls && this.pendingFoulOffender !== null) {
      const restored = cloneBalls(this.pendingFoulRestoreBalls);
      this.currentPlayer = this.pendingFoulOffender;
      this.currentBreak = 0;
      this.isFreeBallActive = false;
      this.pendingFoulRestoreBalls = null;
      const cb = restored.find((b) => b.id === 0);
      this.ballInHand = cb && cb.phase === 'potted' ? 'd_zone' : false;
      return restored;
    }
    if (decision === 'free_ball') {
      this.isFreeBallActive = true;
    } else {
      this.isFreeBallActive = false;
    }
    this.pendingFoulRestoreBalls = null;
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

  private evaluateEightBallShot(
    preBalls: BallState[],
    postBalls: BallState[],
    events: PhysicsEvent[]
  ): ShotOutcomeSummary {
    const p = this.currentPlayer;
    const opp = (1 - p) as 0 | 1;
    const wasBreak = this.isBreakShot;
    this.isBreakShot = false;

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
      const distinctCushionBalls = new Set(
        events
          .filter((e) => (e.type === 'ball_cushion' || e.type === 'ball_jaw') && e.ballA !== 0)
          .map((e) => e.ballA)
      );
      if (distinctCushionBalls.size < 4) {
        foulReason = `开球违例 (无球落袋且仅有 ${distinctCushionBalls.size} 颗目标球吃库，不足 4 颗)`;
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
      if (wasBreak && this.config.eightOnBreak === 'rerack' && !cueScratched) {
        this.respotBallSafely(b8, postBalls, { x: this.table.footSpotX, z: 0 });
      } else {
        b8.phase = 'potted';
        b8.offTableSince = undefined;
        return this.finishFrame(opp, '8 号球跳出球台 · 直接判负', `${this.playerNames[opp]} 赢得本局`);
      }
    }

    // Handle 8-ball potted scenarios
    if (eightPotted) {
      if (wasBreak) {
        if (cueScratched && this.config.eightOnBreak !== 'rerack') {
          return this.finishFrame(opp, '开球进黑八且母球洗袋 · 判负', `${this.playerNames[opp]} 赢得本局`);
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
          this.calledPocketIndex !== null &&
          eightPocketEvt.pocketIndex !== this.calledPocketIndex;

        if (!wasOnEight) {
          return this.finishFrame(opp, '误进 8 号球 · 直接判负', `${this.playerNames[opp]} 赢得本局`);
        }
        if (foulReason) {
          return this.finishFrame(
            opp,
            `打进 8 号球同时犯规 (${foulReason}) · 判负`,
            `${this.playerNames[opp]} 赢得本局`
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
        return this.finishFrame(opp, '连续三次犯规 · 判负', `${this.playerNames[opp]} 赢得本局`);
      }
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
        bannerDetailZh: foulReason,
      };
    }

    this.consecutiveFouls[p] = 0;

    // Assign groups if table was open (not on break shot per standard CBSA/WPA rules!)
    const pottedSolids = pottedIds.filter((id) => id >= 1 && id <= 7);
    const pottedStripes = pottedIds.filter((id) => id >= 9 && id <= 15);
    let newlyAssignedText = '';

    if (!wasBreak && this.poolOpenTable) {
      if (pottedSolids.length > 0 && pottedStripes.length === 0) {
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
    if (wasBreak || this.poolOpenTable) {
      scoredOwnBall = pottedSolids.length > 0 || pottedStripes.length > 0;
    } else {
      const myGrp = this.playerGroups[p];
      scoredOwnBall = myGrp === 'solids' ? pottedSolids.length > 0 : pottedStripes.length > 0;
    }

    // Call pocket check for all_shots mode
    if (
      scoredOwnBall &&
      !wasBreak &&
      this.config.callPocket === 'all_shots' &&
      this.calledPocketIndex !== null
    ) {
      const hitCalled = pottedEvents.some(
        (e) => e.ballA !== 0 && e.pocketIndex === this.calledPocketIndex
      );
      if (!hitCalled) scoredOwnBall = false;
    }

    this.updateEightBallCounts(postBalls);

    if (scoredOwnBall) {
      const count = pottedSolids.length + pottedStripes.length;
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
    else if (!railAfterContact && pottedIds.length === 0) foulReason = '撞击后无球落袋且无球吃库犯规';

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
        return this.finishFrame(opp, '九球连续三次犯规 · 判负', `${this.playerNames[opp]} 赢得本局`);
      }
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
        bannerDetailZh: foulReason,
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

  private evaluateSnookerShot(
    preBalls: BallState[],
    postBalls: BallState[],
    events: PhysicsEvent[]
  ): ShotOutcomeSummary {
    const p = this.currentPlayer;
    const opp = (1 - p) as 0 | 1;
    this.isBreakShot = false;

    const wasFreeBall = this.isFreeBallActive;
    this.isFreeBallActive = false;

    const redsBefore = preBalls.filter((b) => b.spec.group === 'red' && b.phase !== 'potted');
    const legalTargets = wasFreeBall
      ? preBalls.filter((b) => b.id !== 0 && b.phase !== 'potted').map((b) => b.id)
      : this.getLegalTargetBallIds(preBalls);

    const targetDefaultVal =
      this.snookerOnRed && !this.isInClearancePhase
        ? 1
        : preBalls.find((b) => b.id === legalTargets[0])?.spec.pointValue ?? 4;

    const offIds = this.collectOffTableBallIds(postBalls, events);
    const firstHitId = this.findFirstCueBallContact(0, events);
    const firstHitBall = preBalls.find((b) => b.id === firstHitId);
    const pottedBalls = events
      .filter((e) => e.type === 'ball_potted')
      .map((e) => preBalls.find((b) => b.id === e.ballA)!);
    const jumpedObjects = preBalls.filter((b) => b.id !== 0 && offIds.has(b.id));

    const cueJumped = offIds.has(0);
    const cueScratched = pottedBalls.some((b) => b.id === 0) || cueJumped;
    const objectPotted = pottedBalls.filter((b) => b.id !== 0);

    let maxFoulVal = Math.max(4, targetDefaultVal);
    if (firstHitBall) maxFoulVal = Math.max(maxFoulVal, firstHitBall.spec.pointValue);
    for (const b of objectPotted) maxFoulVal = Math.max(maxFoulVal, b.spec.pointValue);
    for (const b of jumpedObjects) maxFoulVal = Math.max(maxFoulVal, b.spec.pointValue);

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
    } else if (!legalTargets.includes(firstHitBall.id)) {
      foulReason = `首碰错误目标球犯规 (误碰 ${firstHitBall.spec.pointValue} 分球)`;
    } else {
      // Check potted balls legality
      if (this.snookerOnRed && !this.isInClearancePhase) {
        const illegalColor = objectPotted.find(
          (b) => b.spec.group === 'color' && (!wasFreeBall || b.id !== firstHitBall.id)
        );
        if (illegalColor) {
          foulReason = `击打红球回合彩球 (${illegalColor.spec.pointValue} 分) 落袋犯规`;
        }
      } else {
        // On a specific color
        if (objectPotted.length > 1) {
          foulReason = '击打彩球回合多颗球同时落袋犯规';
        } else if (objectPotted.length === 1 && objectPotted[0].id !== firstHitBall.id) {
          foulReason = '非指定彩球落袋犯规';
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

    // Handle jumped-off Snooker balls: Reds stay off ('potted'), Colors respot!
    for (const jbPre of jumpedObjects) {
      const jbPost = postBalls.find((x) => x.id === jbPre.id);
      if (!jbPost) continue;
      if (jbPre.spec.group === 'color') {
        this.respotSnookerColor(jbPost, postBalls);
      } else {
        jbPost.phase = 'potted';
        jbPost.offTableSince = undefined;
      }
    }

    // Always respot potted colors when on red, on foul, or before clearance phase
    const shouldRespotColors = Boolean(foulReason) || !this.isInClearancePhase;
    if (shouldRespotColors) {
      for (const bPre of objectPotted) {
        if (bPre.spec.group === 'color') {
          const bPost = postBalls.find((x) => x.id === bPre.id)!;
          this.respotSnookerColor(bPost, postBalls);
        }
      }
    }

    if (foulReason) {
      this.scores[opp] += maxFoulVal;
      this.currentBreak = 0;
      this.pendingFoulRestoreBalls = cloneBalls(preBalls);
      this.pendingFoulOffender = p;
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

      const decisions: FoulDecisionOption[] = [
        {
          id: 'play_on',
          labelZh: '接手继续击球 (Play On)',
          descriptionZh: '接受当前台面位置，由本方直接出杆',
        },
      ];
      if (this.config.snookerMissRule) {
        decisions.push({
          id: 'replay_opponent',
          labelZh: '复位重打 (Foul & a Miss)',
          descriptionZh: '恢复犯规前球型，要求犯规方重新解球',
        });
      }
      if (this.config.snookerFreeBall && !cueScratched) {
        decisions.push({
          id: 'free_ball',
          labelZh: '指定自由球 (Free Ball)',
          descriptionZh: '若形成斯诺克遮挡，可任选一颗球视作当前目标球击打',
        });
      }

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
        bannerTitleZh: `斯诺克犯规 · 罚 ${maxFoulVal} 分！`,
        bannerDetailZh: `${foulReason} (${this.playerNames[opp]} +${maxFoulVal} 分)`,
        foulDecisions: this.mode === 'vs_ai' && opp === 1 ? undefined : decisions,
      };
    }

    // Legal shot!
    if (objectPotted.length > 0) {
      let pts = 0;
      if (this.snookerOnRed && !this.isInClearancePhase) {
        // Each red (or free-ball acting as red) = 1 point
        pts = objectPotted.length * 1;
        // If free ball color was potted as a red, respot it!
        if (wasFreeBall) {
          for (const bPre of objectPotted) {
            if (bPre.spec.group === 'color') {
              this.respotSnookerColor(postBalls.find((x) => x.id === bPre.id)!, postBalls);
            }
          }
        }
        this.snookerOnRed = false; // Next shot is a nominated color!
      } else if (!this.isInClearancePhase) {
        // Potted nominated color after a red -> respot color, return to red (or enter clearance if 0 reds left!)
        pts = objectPotted[0].spec.pointValue;
        const redsStillLeft = postBalls.some((b) => b.spec.group === 'red' && b.phase !== 'potted');
        if (redsStillLeft) {
          this.snookerOnRed = true;
        } else {
          this.snookerOnRed = false;
          this.isInClearancePhase = true;
        }
      } else {
        // Clearance phase: potted lowest color stays potted!
        pts = wasFreeBall
          ? preBalls.find((b) => b.id === legalTargets[0])?.spec.pointValue ?? 2
          : objectPotted[0].spec.pointValue;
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
          cb.pos = { x: this.table.headStringX - 0.12, y: cb.radius, z: 0 };
          this.ballInHand = 'd_zone';
          this.isInClearancePhase = true;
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
          ? '进入清彩阶段：按黄(2)→绿(3)→棕(4)→蓝(5)→粉(6)→黑(7)顺序击打'
          : this.snookerOnRed
            ? '下一杆目标：任意红球 (1 分)'
            : '下一杆目标：任选彩球 (可在界面点选或直接瞄准自动提名)',
      };
    }

    // Legal safety / miss pot
    this.currentBreak = 0;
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
    preBalls: BallState[],
    postBalls: BallState[],
    events: PhysicsEvent[]
  ): ShotOutcomeSummary {
    const p = this.currentPlayer;
    const opp = (1 - p) as 0 | 1;
    this.isBreakShot = false;

    const offIds = this.collectOffTableBallIds(postBalls, events);
    const strikerId = this.activeCueBallId;
    const firstHit = this.findFirstCueBallContact(strikerId, events);
    const pottedIds = events.filter((e) => e.type === 'ball_potted').map((e) => e.ballA);
    const strikerPotted = pottedIds.includes(strikerId);
    const otherPotted = pottedIds.filter((id) => id !== strikerId);
    const railAfterContact = this.didAnyBallHitCushionAfterContact(events);

    let foulReason: string | null = null;
    if (events.some((e) => e.type === 'miscue')) foulReason = '滑杆犯规';
    else if (offIds.size > 0) foulReason = '球跳出球台违例';
    else if (firstHit === null) foulReason = '母球未碰触任何球犯规';
    else if (strikerPotted && !this.config.pyramidOwnBallScores) {
      foulReason = '传统模式母球落袋犯规';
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
      this.scores[opp] += 1; // ICP Russian Pyramid penalty point to opponent!
      this.currentBreak = 0;
      this.currentPlayer = opp;
      this.ensureValidPyramidCueBall(postBalls);

      if (this.scores[opp] >= this.config.raceTo) {
        return this.finishFrame(
          opp,
          `对手犯规罚分达标 · ${this.playerNames[opp]} 获胜！`,
          `俄式金字塔比分 ${this.scores[0]} : ${this.scores[1]}`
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

    const validPots = otherPotted.length + (strikerPotted && this.config.pyramidOwnBallScores ? 1 : 0);
    this.ensureValidPyramidCueBall(postBalls);

    if (validPots > 0) {
      this.scores[p] += validPots;
      this.currentBreak += validPots;
      this.highestBreaks[p] = Math.max(this.highestBreaks[p], this.currentBreak);

      if (this.scores[p] >= this.config.raceTo || postBalls.filter((b) => b.phase !== 'potted').length <= 1) {
        const winIdx = this.scores[0] >= this.scores[1] ? 0 : 1;
        return this.finishFrame(
          winIdx,
          strikerPotted ? '精彩俄式“自落球”制胜！' : '俄式金字塔达标获胜！',
          `最终比分 ${this.scores[0]} : ${this.scores[1]}`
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
          ? '自由金字塔规则：按 Tab 或点击台面任意球即可切换本杆母球'
          : '继续击球',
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
    this.isBreakShot = false;

    const cbId = p === 0 ? 0 : 1;
    const reqCushions = this.config.caromRequiredCushions;
    const miscued = events.some((e) => e.type === 'miscue');
    const offIds = this.collectOffTableBallIds(postBalls, events);
    if (offIds.size > 0) {
      for (const jid of offIds) {
        const jb = postBalls.find((b) => b.id === jid);
        if (jb) {
          const spot =
            jid === 2
              ? { x: this.table.footSpotX, z: 0 }
              : jid === 0
                ? { x: this.table.headStringX, z: 0 }
                : { x: 0, z: 0 };
          this.respotBallSafely(jb, postBalls, spot);
        }
      }
      this.currentBreak = 0;
      this.currentPlayer = opp;
      this.activeCueBallId = opp === 0 ? 0 : 1;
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
        bannerDetailZh: '出界球已置回置球点并交换出杆权',
      };
    }

    const hitObjects = new Set<number>();
    let cushionsBeforeSecondBall = 0;
    let totalCueCushions = 0;
    let completedCarom = false;

    for (const ev of events) {
      if (ev.type === 'ball_cushion' && ev.ballA === cbId) {
        totalCueCushions++;
        if (hitObjects.size < 2) {
          cushionsBeforeSecondBall++;
        }
      } else if (ev.type === 'ball_ball' && (ev.ballA === cbId || ev.ballB === cbId)) {
        const other = ev.ballA === cbId ? ev.ballB! : ev.ballA;
        hitObjects.add(other);
        if (hitObjects.size === 2 && !completedCarom) {
          if (cushionsBeforeSecondBall >= reqCushions) {
            completedCarom = true;
          }
        }
      }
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

  private finishFrame(winner: 0 | 1, titleZh: string, detailZh: string): ShotOutcomeSummary {
    this.frameOver = true;
    this.framesWon[winner]++;
    const targetFrames =
      this.discipline === 'pyramid' || this.discipline === 'carom3' || this.discipline === 'carom1'
        ? 1
        : Math.max(1, this.config.raceTo);

    if (this.framesWon[winner] >= targetFrames) {
      this.matchOver = true;
      this.winnerIndex = winner;
    }

    return {
      isLegal: true,
      isFoul: false,
      foulReasonZh: null,
      pointsAwarded: 0,
      foulPointsToOpponent: 0,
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

  private didAnyBallHitCushionAfterContact(events: PhysicsEvent[]): boolean {
    let seenContact = false;
    for (const e of events) {
      if (e.type === 'ball_ball') seenContact = true;
      if (
        seenContact &&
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

    // Search outward along +X then -X then spiral
    for (let step = 1; step <= 80; step++) {
      const delta = step * 0.015;
      for (const sign of [1, -1]) {
        const cx = preferred.x + sign * delta;
        if (isValidBallPlacement(cx, preferred.z, ball.id, allBalls, this.table)) {
          ball.pos = { x: cx, y: ball.radius, z: preferred.z };
          return;
        }
      }
      for (let a = 0; a < 8; a++) {
        const ang = (a * Math.PI) / 4;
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
