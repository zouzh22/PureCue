import {
  AIDifficulty,
  BallState,
  CueSpec,
  StrikeInput,
  TableBlueprint,
  TableConditionSpec,
} from '../core/types';
import { BilliardPhysicsEngine, cloneBalls, isValidBallPlacement } from '../physics/engine';
import { CueSportRuleEngine } from '../rules/ruleEngine';

const DIFFICULTY_PARAMS: Record<
  AIDifficulty,
  { angleSigmaRad: number; speedSigmaFrac: number; rolloutBudget: number; labelZh: string }
> = {
  novice: {
    angleSigmaRad: 0.017, // ~1.0 deg angular human jitter
    speedSigmaFrac: 0.16,
    rolloutBudget: 8,
    labelZh: '球房新手 (Novice)',
  },
  amateur: {
    angleSigmaRad: 0.0085, // ~0.48 deg
    speedSigmaFrac: 0.09,
    rolloutBudget: 14,
    labelZh: '协会进阶 (Amateur)',
  },
  semipro: {
    angleSigmaRad: 0.0036, // ~0.20 deg
    speedSigmaFrac: 0.05,
    rolloutBudget: 22,
    labelZh: '省赛高手 (Semi-Pro)',
  },
  master: {
    angleSigmaRad: 0.0011, // ~0.06 deg Crucible / Heyball Masters precision!
    speedSigmaFrac: 0.022,
    rolloutBudget: 32,
    labelZh: '巡回赛宗师 (Master)',
  },
};

function gaussianRandom(): number {
  const u = Math.max(1e-7, Math.random());
  const v = Math.max(1e-7, Math.random());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export interface AIPlannedTurn {
  strike: StrikeInput;
  placedCueBallPos?: { x: number; z: number };
  nominatedColorId?: number;
  calledPocketIndex?: number;
  selectedCueBallId?: number;
}

export class TacticalBilliardAI {
  /**
   * Computes a physically validated tactical shot (break, pot + position, 3-cushion carom,
   * Russian svoyak / selectable cue ball, Snooker Free Ball, or safety containment) using
   * fast 2000Hz forward rollouts.
   */
  public static planShot(
    balls: BallState[],
    rules: CueSportRuleEngine,
    table: TableBlueprint,
    conditions: TableConditionSpec,
    cue: CueSpec,
    difficulty: AIDifficulty
  ): AIPlannedTurn {
    const params = DIFFICULTY_PARAMS[difficulty] ?? DIFFICULTY_PARAMS.semipro;
    let cueBallId = rules.activeCueBallId;
    const workingBalls = cloneBalls(balls);

    // 1. Handle Ball-in-Hand placement if active
    let placedCueBallPos: { x: number; z: number } | undefined;
    if (rules.ballInHand) {
      placedCueBallPos = this.chooseBestBallInHandSpot(workingBalls, rules, table);
      const cb = workingBalls.find((b) => b.id === cueBallId);
      if (cb) {
        cb.pos.x = placedCueBallPos.x;
        cb.pos.z = placedCueBallPos.z;
        cb.pos.y = cb.radius;
        cb.phase = 'stationary';
      }
    }

    const selectableCueIds = rules.getSelectableCueBallIds(workingBalls);
    if (!selectableCueIds.includes(cueBallId) && selectableCueIds.length > 0) {
      cueBallId = selectableCueIds[0];
    }

    const primaryCb = workingBalls.find((b) => b.id === cueBallId && b.phase !== 'potted');
    if (!primaryCb) {
      return {
        strike: {
          cueBallId,
          aimAzimuthRad: 0,
          elevationDeg: 0,
          tipOffsetX: 0,
          tipOffsetY: 0,
          cueSpeedMs: 2.0,
        },
      };
    }

    // 2. Break shot logic
    if (rules.isBreakShot) {
      let breakSpeed = 5.8;
      let aim = 0;
      let tipX = 0;
      let tipY = -0.12;

      if (rules.discipline === 'snooker15' || rules.discipline === 'snooker6') {
        // Classic Snooker safety break-off: glance outer red thinly and return cue ball to Baulk!
        const reds = workingBalls.filter((b) => b.spec.group === 'red');
        const outerRed = reds.reduce((best, r) => (r.pos.z > best.pos.z ? r : best), reds[0]);
        if (outerRed) {
          const ghostZ = outerRed.pos.z + table.ballDiameter * 0.86;
          aim = Math.atan2(ghostZ - primaryCb.pos.z, outerRed.pos.x - primaryCb.pos.x);
          breakSpeed = 3.45;
          tipX = 0.45;
          tipY = 0.25;
        }
      } else if (rules.discipline === 'carom3' || rules.discipline === 'carom1') {
        // Official UMB 3-cushion break off Red (#2)
        const red = workingBalls.find((b) => b.id === 2)!;
        const sideSign = Math.sign(primaryCb.pos.z || 1);
        const ghostZ = red.pos.z + table.ballDiameter * 0.48 * sideSign;
        aim = Math.atan2(ghostZ - primaryCb.pos.z, red.pos.x - primaryCb.pos.x);
        breakSpeed = 4.25;
        tipX = sideSign * 0.62;
        tipY = 0.2;
      } else {
        // Power Pool / Pyramid break at apex ball (clamped within realistic 0.38..6.60 m/s cue velocity)
        const apex = workingBalls.find((b) => b.id === 1);
        if (apex) {
          aim = Math.atan2(apex.pos.z - primaryCb.pos.z, apex.pos.x - primaryCb.pos.x);
        }
        breakSpeed = rules.discipline === 'pyramid' ? 5.6 : 6.35;
      }

      const minElev = this.estimateMinCueElevationDeg(primaryCb, aim, workingBalls, table);
      return {
        placedCueBallPos,
        selectedCueBallId: cueBallId,
        strike: this.injectHumanNoise(
          {
            cueBallId,
            aimAzimuthRad: aim,
            elevationDeg: Math.max(1.2, minElev),
            tipOffsetX: tipX,
            tipOffsetY: tipY,
            cueSpeedMs: breakSpeed,
          },
          params
        ),
      };
    }

    // 3. Carom 3-Cushion / 1-Cushion physics rollout search
    if (rules.discipline === 'carom3' || rules.discipline === 'carom1') {
      const caromStrike = this.searchCaromShot(
        workingBalls,
        primaryCb,
        rules,
        table,
        conditions,
        cue,
        params.rolloutBudget
      );
      return {
        placedCueBallPos,
        selectedCueBallId: primaryCb.id,
        strike: this.injectHumanNoise(caromStrike, params),
      };
    }

    // 4. Pocket Billiards Geometric Candidate Generation + 2000Hz Physics Rollout Verification
    const isSnooker = rules.discipline === 'snooker15' || rules.discipline === 'snooker6';
    let realOnIds = rules.getLegalTargetBallIds(workingBalls);
    if (isSnooker && rules.isFreeBallActive) {
      const savedFree = rules.isFreeBallActive;
      rules.isFreeBallActive = false;
      realOnIds = rules.getLegalTargetBallIds(workingBalls);
      rules.isFreeBallActive = savedFree;
    }

    let baseLegalIds = rules.getLegalTargetBallIds(workingBalls);
    if (isSnooker) {
      if (rules.isFreeBallActive) {
        // AI evaluates any unobstructed active non-"on" ball as a Free Ball nomination!
        const freeCandidates = workingBalls
          .filter((b) => b.id !== 0 && b.phase !== 'potted' && !realOnIds.includes(b.id))
          .map((b) => b.id);
        baseLegalIds = freeCandidates.length > 0 ? freeCandidates : realOnIds;
      } else if (!rules.snookerOnRed && !rules.isInClearancePhase) {
        // AI can pick ANY of the 6 colors when nominating!
        baseLegalIds = workingBalls
          .filter((b) => b.spec.group === 'color' && b.phase !== 'potted')
          .map((b) => b.id);
      }
    }

    interface Candidate {
      cueBallId: number;
      targetId: number;
      pocketIndex: number;
      aimRad: number;
      cutCos: number;
      distTotal: number;
      pointVal: number;
      kind: 'object_pot' | 'svoyak';
    }

    const candidates: Candidate[] = [];
    const D = table.ballDiameter;
    const candidateCueIds =
      rules.discipline === 'pyramid' && selectableCueIds.length > 1
        ? selectableCueIds
        : [cueBallId];

    for (const candCueId of candidateCueIds) {
      const cb = workingBalls.find((b) => b.id === candCueId && b.phase !== 'potted');
      if (!cb) continue;

      const targetPool =
        rules.discipline === 'pyramid'
          ? workingBalls
              .filter((b) => b.id !== candCueId && b.phase !== 'potted')
              .map((b) => b.id)
          : baseLegalIds;

      for (const tid of targetPool) {
        const ob = workingBalls.find((b) => b.id === tid && b.phase !== 'potted');
        if (!ob) continue;

        for (const pocket of table.pockets) {
          // A. Direct Object-Ball Pot candidate (`cb -> ghost -> ob -> pocket`)
          const toPocketX = pocket.aimTargetX - ob.pos.x;
          const toPocketZ = pocket.aimTargetZ - ob.pos.z;
          const obToPocketDist = Math.hypot(toPocketX, toPocketZ);
          if (obToPocketDist > 1e-4) {
            const dirX = toPocketX / obToPocketDist;
            const dirZ = toPocketZ / obToPocketDist;
            const ghostX = ob.pos.x - dirX * D;
            const ghostZ = ob.pos.z - dirZ * D;
            const cbToGhostX = ghostX - cb.pos.x;
            const cbToGhostZ = ghostZ - cb.pos.z;
            const cbToGhostDist = Math.hypot(cbToGhostX, cbToGhostZ);

            if (cbToGhostDist >= D * 0.55) {
              const cbDirX = cbToGhostX / cbToGhostDist;
              const cbDirZ = cbToGhostZ / cbToGhostDist;
              const cutCos = cbDirX * dirX + cbDirZ * dirZ;
              if (
                cutCos >= 0.2 &&
                !this.isPathBlocked(cb.pos.x, cb.pos.z, ghostX, ghostZ, workingBalls, D * 0.94, [
                  cb.id,
                  ob.id,
                ]) &&
                !this.isPathBlocked(
                  ob.pos.x,
                  ob.pos.z,
                  pocket.aimTargetX,
                  pocket.aimTargetZ,
                  workingBalls,
                  D * 0.92,
                  [ob.id, cb.id]
                )
              ) {
                const crossSin = cbDirX * dirZ - cbDirZ * dirX;
                const throwCompRad =
                  Math.sign(crossSin) * 0.011 * Math.sqrt(Math.max(0, 1 - cutCos * cutCos));
                const aimRad = Math.atan2(cbToGhostZ, cbToGhostX) - throwCompRad;

                candidates.push({
                  cueBallId: candCueId,
                  targetId: tid,
                  pocketIndex: pocket.index,
                  aimRad,
                  cutCos,
                  distTotal: cbToGhostDist + obToPocketDist,
                  pointVal: isSnooker && rules.isFreeBallActive ? (rules.snookerOnRed ? 1 : ob.spec.pointValue) : ob.spec.pointValue || 1,
                  kind: 'object_pot',
                });
              }
            }
          }

          // B. Russian Pyramid Svoyak (carom striker ball off object ball into pocket via ~90 deg tangent line)
          if (rules.discipline === 'pyramid' && rules.config.pyramidOwnBallScores) {
            const cbToObX = ob.pos.x - cb.pos.x;
            const cbToObZ = ob.pos.z - cb.pos.z;
            const cbToObDist = Math.hypot(cbToObX, cbToObZ);
            const obToPktDist = Math.hypot(pocket.aimTargetX - ob.pos.x, pocket.aimTargetZ - ob.pos.z);
            if (cbToObDist > D * 1.3 && obToPktDist > D * 1.3) {
              const u1x = cbToObX / cbToObDist;
              const u1z = cbToObZ / cbToObDist;
              const u2x = (pocket.aimTargetX - ob.pos.x) / obToPktDist;
              const u2z = (pocket.aimTargetZ - ob.pos.z) / obToPktDist;
              // Ideal stun/roll Svoyak deflection angle between incoming CB->OB and outgoing OB->Pocket is ~32..68 deg
              const deflCos = u1x * u2x + u1z * u2z;
              if (deflCos > 0.35 && deflCos < 0.88) {
                const cross = u1x * u2z - u1z * u2x;
                // Cut OB on the opposite side of the pocket so CB glances toward the pocket!
                const ghostX = ob.pos.x + u2z * Math.sign(cross) * D * 0.56 - u1x * D * 0.72;
                const ghostZ = ob.pos.z - u2x * Math.sign(cross) * D * 0.56 - u1z * D * 0.72;
                if (
                  !this.isPathBlocked(cb.pos.x, cb.pos.z, ghostX, ghostZ, workingBalls, D * 0.92, [
                    cb.id,
                    ob.id,
                  ]) &&
                  !this.isPathBlocked(
                    ghostX,
                    ghostZ,
                    pocket.aimTargetX,
                    pocket.aimTargetZ,
                    workingBalls,
                    D * 0.92,
                    [cb.id, ob.id]
                  )
                ) {
                  candidates.push({
                    cueBallId: candCueId,
                    targetId: tid,
                    pocketIndex: pocket.index,
                    aimRad: Math.atan2(ghostZ - cb.pos.z, ghostX - cb.pos.x),
                    cutCos: deflCos,
                    distTotal: cbToObDist + obToPktDist,
                    pointVal: 1,
                    kind: 'svoyak',
                  });
                }
              }
            }
          }
        }
      }
    }

    // Sort candidates by geometric quality & point value
    candidates.sort((a, b) => {
      const bonusA = a.kind === 'svoyak' ? 0.86 : 1.0;
      const bonusB = b.kind === 'svoyak' ? 0.86 : 1.0;
      const scoreA = (bonusA * a.cutCos * a.cutCos * (1 + a.pointVal * 0.14)) / (0.6 + a.distTotal);
      const scoreB = (bonusB * b.cutCos * b.cutCos * (1 + b.pointVal * 0.14)) / (0.6 + b.distTotal);
      return scoreB - scoreA;
    });

    // Test top candidates with spin/speed variants in real 2000Hz physics engine!
    const simEngine = new BilliardPhysicsEngine(table, conditions);
    let bestStrike: StrikeInput | null = null;
    let bestScore = -1e9;
    let bestTargetId = baseLegalIds[0] ?? 1;
    let bestPocketIndex: number | undefined;
    let bestCueBallId = cueBallId;

    const spinVariants: Array<{ speedScale: number; ty: number }> = [
      { speedScale: 1.0, ty: 0.0 }, // Natural stun-roll
      { speedScale: 1.16, ty: -0.52 }, // Controlled draw
      { speedScale: 0.92, ty: 0.46 }, // Smooth topspin follow
    ];

    let rolloutsUsed = 0;
    for (const cand of candidates) {
      if (rolloutsUsed >= params.rolloutBudget) break;
      const candCb = workingBalls.find((b) => b.id === cand.cueBallId)!;
      const minElevDeg = this.estimateMinCueElevationDeg(candCb, cand.aimRad, workingBalls, table);
      const baseSpeed = Math.min(
        5.1,
        Math.max(1.42, 1.12 + (cand.distTotal * 0.84) / Math.sqrt(Math.max(0.2, cand.cutCos)))
      );

      for (const sv of spinVariants) {
        if (rolloutsUsed >= params.rolloutBudget) break;
        // Skip steep draw when cue butt is forced high to prevent unintended jump fouls!
        if (minElevDeg > 11 && sv.ty < -0.25) continue;
        rolloutsUsed++;

        const trial: StrikeInput = {
          cueBallId: cand.cueBallId,
          aimAzimuthRad: cand.aimRad,
          elevationDeg: minElevDeg,
          tipOffsetX: 0,
          tipOffsetY: cand.kind === 'svoyak' ? 0.22 : sv.ty,
          cueSpeedMs: baseSpeed * sv.speedScale,
        };

        simEngine.setBalls(workingBalls);
        const simRes = simEngine.simulateFullShotSync(trial, cue, false, 12.0);

        const anyOffTable = simRes.events.some((e) => e.type === 'ball_off_table');
        const anyMiscue = simRes.events.some((e) => e.type === 'miscue');
        if (anyOffTable || anyMiscue) continue;

        const firstHit = simRes.events.find(
          (e) =>
            e.type === 'ball_ball' &&
            (e.ballA === cand.cueBallId || e.ballB === cand.cueBallId)
        );
        const hitCorrectFirst =
          firstHit && (firstHit.ballA === cand.targetId || firstHit.ballB === cand.targetId);
        if (!hitCorrectFirst) continue;

        const pottedEvents = simRes.events.filter((e) => e.type === 'ball_potted');
        const cuePotted = pottedEvents.some((e) => e.ballA === cand.cueBallId);

        let legalPotSuccess = false;
        if (cand.kind === 'svoyak') {
          legalPotSuccess = pottedEvents.some(
            (e) =>
              e.ballA === cand.cueBallId &&
              (rules.config.callPocket === 'none' || e.pocketIndex === cand.pocketIndex)
          );
        } else {
          if (cuePotted && !(rules.discipline === 'pyramid' && rules.config.pyramidOwnBallScores)) {
            continue;
          }
          legalPotSuccess = pottedEvents.some(
            (e) =>
              e.ballA === cand.targetId &&
              (rules.config.callPocket === 'none' || e.pocketIndex === cand.pocketIndex)
          );
        }
        if (!legalPotSuccess) continue;

        // Guard against illegal secondary pots (early 8-ball forfeit or Snooker wrong colour pot!)
        if (
          (rules.discipline === 'heyball' || rules.discipline === 'american8') &&
          cand.targetId !== 8 &&
          pottedEvents.some((e) => e.ballA === 8)
        ) {
          continue;
        }
        if (isSnooker) {
          const pottedObjects = pottedEvents.filter((e) => e.ballA !== 0);
          if (rules.snookerOnRed && !rules.isInClearancePhase) {
            const illegalColor = pottedObjects.some((e) => {
              const b = workingBalls.find((x) => x.id === e.ballA);
              return (
                b?.spec.group === 'color' &&
                !(rules.isFreeBallActive && e.ballA === cand.targetId)
              );
            });
            if (illegalColor) continue;
          } else if (!rules.isInClearancePhase) {
            if (pottedObjects.length > 1 || pottedObjects.some((e) => e.ballA !== cand.targetId)) {
              continue;
            }
          } else {
            const reqId = realOnIds[0];
            const allowedIds = rules.isFreeBallActive ? [reqId, cand.targetId] : [reqId];
            if (pottedObjects.some((e) => !allowedIds.includes(e.ballA))) continue;
          }
        }

        // Evaluate post-shot cue ball central table position!
        const postCb = simRes.postBalls.find((b) => b.id === cand.cueBallId);
        const centerPenalty =
          postCb && postCb.phase !== 'potted'
            ? Math.abs(postCb.pos.x) / (table.playLength * 0.5) +
              Math.abs(postCb.pos.z) / (table.playWidth * 0.5)
            : 0.45;
        const rolloutScore = 100 + cand.pointVal * 8 - centerPenalty * 18;

        if (rolloutScore > bestScore) {
          bestScore = rolloutScore;
          bestStrike = trial;
          bestTargetId = cand.targetId;
          bestPocketIndex = cand.pocketIndex;
          bestCueBallId = cand.cueBallId;
        }
      }
    }

    if (bestStrike) {
      let nominatedColorId: number | undefined;
      if (isSnooker && (rules.isFreeBallActive || (!rules.snookerOnRed && !rules.isInClearancePhase))) {
        nominatedColorId = bestTargetId;
      }
      if (rules.config.callPocket !== 'none' && bestPocketIndex !== undefined) {
        rules.selectCalledPocket(bestPocketIndex);
      }

      return {
        placedCueBallPos,
        nominatedColorId,
        calledPocketIndex: bestPocketIndex,
        selectedCueBallId: bestCueBallId,
        strike: this.injectHumanNoise(bestStrike, params),
      };
    }

    // 5. Fallback Safety / Containment Shot (thin glancing contact on legal target ball + return to cushion)
    const fallbackTarget =
      workingBalls.find((b) => baseLegalIds.includes(b.id) && b.phase !== 'potted') ??
      workingBalls.find((b) => b.id !== primaryCb.id && b.phase !== 'potted')!;

    let safetyAim = 0;
    let safetySpeed = 2.2;
    if (fallbackTarget) {
      const dx = fallbackTarget.pos.x - primaryCb.pos.x;
      const dz = fallbackTarget.pos.z - primaryCb.pos.z;
      const dist = Math.hypot(dx, dz) || 1;
      const edgeOffsetAngle = Math.asin(Math.min(0.85, (D * 0.72) / dist));
      safetyAim = Math.atan2(dz, dx) + edgeOffsetAngle;
      safetySpeed = Math.min(3.8, Math.max(1.8, 1.3 + dist * 0.85));
    }
    const safetyElev = this.estimateMinCueElevationDeg(primaryCb, safetyAim, workingBalls, table);
    const fallbackPocket =
      rules.config.callPocket !== 'none' && table.pockets.length > 0 ? 0 : undefined;
    if (fallbackPocket !== undefined) {
      rules.selectCalledPocket(fallbackPocket);
    }

    return {
      placedCueBallPos,
      nominatedColorId:
        isSnooker && (rules.isFreeBallActive || (!rules.snookerOnRed && !rules.isInClearancePhase))
          ? fallbackTarget?.id
          : undefined,
      calledPocketIndex: fallbackPocket,
      selectedCueBallId: primaryCb.id,
      strike: this.injectHumanNoise(
        {
          cueBallId: primaryCb.id,
          aimAzimuthRad: safetyAim,
          elevationDeg: safetyElev,
          tipOffsetX: 0,
          tipOffsetY: safetyElev > 10 ? 0 : -0.18,
          cueSpeedMs: safetySpeed,
        },
        params
      ),
    };
  }

  private static estimateMinCueElevationDeg(
    cb: BallState,
    aimRad: number,
    balls: BallState[],
    table: TableBlueprint
  ): number {
    const backX = -Math.cos(aimRad);
    const backZ = -Math.sin(aimRad);
    const R = cb.radius;
    let minDeg = 0;

    // Check rear rail nose obstruction
    const hx = table.playLength * 0.5;
    const hz = table.playWidth * 0.5;
    const tRailX = backX > 1e-4 ? (hx - cb.pos.x) / backX : backX < -1e-4 ? (-hx - cb.pos.x) / backX : Infinity;
    const tRailZ = backZ > 1e-4 ? (hz - cb.pos.z) / backZ : backZ < -1e-4 ? (-hz - cb.pos.z) / backZ : Infinity;
    const dRail = Math.min(tRailX, tRailZ);
    if (dRail > 0.008 && dRail < 0.45) {
      const noseHeight = table.cushionNoseHeightRatio * table.ballDiameter;
      const rise = Math.max(0, noseHeight + 0.014 - R);
      minDeg = Math.max(minDeg, (Math.atan2(rise, dRail) * 180) / Math.PI);
    }

    // Check rear interfering balls within 0.45m behind cue ball
    for (const b of balls) {
      if (b.id === cb.id || b.phase === 'potted' || b.phase === 'off_table') continue;
      const dx = b.pos.x - cb.pos.x;
      const dz = b.pos.z - cb.pos.z;
      const along = dx * backX + dz * backZ;
      if (along <= 0.01 || along >= 0.45) continue;
      const perp = Math.abs(dx * backZ - dz * backX);
      if (perp < R * 1.35) {
        const chord = Math.sqrt(Math.max(0, R * R - perp * perp));
        const rise = R + chord + 0.009 - R;
        minDeg = Math.max(minDeg, (Math.atan2(rise, Math.max(0.018, along - R * 0.4)) * 180) / Math.PI);
      }
    }

    return Math.min(45, minDeg);
  }

  private static searchCaromShot(
    balls: BallState[],
    cb: BallState,
    rules: CueSportRuleEngine,
    table: TableBlueprint,
    conditions: TableConditionSpec,
    cue: CueSpec,
    budget: number
  ): StrikeInput {
    const others = balls.filter((b) => b.id !== cb.id && b.phase !== 'potted');
    const sim = new BilliardPhysicsEngine(table, conditions);
    const D = table.ballDiameter;
    const reqCush = rules.config.caromRequiredCushions;
    const speeds = reqCush >= 3 ? [4.25, 5.15] : [2.8, 3.65];

    const trials: StrikeInput[] = [];
    // 1. Direct cut-and-spin trials across both object balls
    for (const ob1 of others) {
      const baseAng = Math.atan2(ob1.pos.z - cb.pos.z, ob1.pos.x - cb.pos.x);
      const dist = Math.hypot(ob1.pos.x - cb.pos.x, ob1.pos.z - cb.pos.z) || 1;
      for (const spd of speeds) {
        for (const cutSide of [-1, 1]) {
          for (const cutFrac of [0.28, 0.48, 0.68, 0.84]) {
            const offset = Math.asin(Math.min(0.95, (D * cutFrac) / dist)) * cutSide;
            trials.push({
              cueBallId: cb.id,
              aimAzimuthRad: baseAng + offset,
              elevationDeg: 0,
              tipOffsetX: cutSide * 0.62,
              tipOffsetY: 0.24,
              cueSpeedMs: spd,
            });
          }
        }
      }
    }

    // 2. 1-Rail Bank-First (Kick) trials via +/-Z long cushions
    const hz = table.playWidth * 0.5 - cb.radius;
    for (const ob1 of others) {
      for (const mirrorSign of [-1, 1]) {
        const mirrorZ = mirrorSign * 2 * hz - ob1.pos.z;
        const aim = Math.atan2(mirrorZ - cb.pos.z, ob1.pos.x - cb.pos.x);
        trials.push({
          cueBallId: cb.id,
          aimAzimuthRad: aim,
          elevationDeg: 0,
          tipOffsetX: mirrorSign * 0.45,
          tipOffsetY: 0.2,
          cueSpeedMs: speeds[0] * 1.05,
        });
      }
    }

    let bestTrial = trials[0] ?? {
      cueBallId: cb.id,
      aimAzimuthRad: 0,
      elevationDeg: 0,
      tipOffsetX: 0.5,
      tipOffsetY: 0.2,
      cueSpeedMs: 4.0,
    };
    let bestUtility = -1e9;

    const maxRuns = Math.min(budget, trials.length);
    for (let i = 0; i < maxRuns; i++) {
      const tr = trials[i];
      sim.setBalls(balls);
      const res = sim.simulateFullShotSync(tr, cue, false, 14.0);
      if (res.events.some((e) => e.type === 'ball_off_table' || e.type === 'miscue')) {
        continue;
      }

      const hitSet = new Set<number>();
      let cushBefore2nd = 0;
      let lastBank: number | undefined;
      let scored = false;

      for (const ev of res.events) {
        if (ev.type === 'ball_cushion' && ev.ballA === cb.id && hitSet.size < 2) {
          // Official UMB Article 15 unconditional consecutive same-bank deduplication
          if (ev.cushionBankIndex !== undefined && ev.cushionBankIndex === lastBank) {
            continue;
          }
          lastBank = ev.cushionBankIndex;
          cushBefore2nd++;
        } else if (ev.type === 'ball_ball' && (ev.ballA === cb.id || ev.ballB === cb.id)) {
          const other = ev.ballA === cb.id ? ev.ballB! : ev.ballA;
          lastBank = undefined;
          hitSet.add(other);
          if (hitSet.size === 2 && cushBefore2nd >= reqCush) {
            scored = true;
          }
        }
      }

      if (scored) return tr;

      const postCb = res.postBalls.find((b) => b.id === cb.id)!;
      const unhitted = others.find((o) => !hitSet.has(o.id)) ?? others[0];
      const postDist = unhitted
        ? Math.hypot(postCb.pos.x - unhitted.pos.x, postCb.pos.z - unhitted.pos.z)
        : 2;
      const utility = hitSet.size * 25 + Math.min(reqCush, cushBefore2nd) * 10 - postDist * 6;
      if (utility > bestUtility) {
        bestUtility = utility;
        bestTrial = tr;
      }
    }

    return bestTrial;
  }

  private static chooseBestBallInHandSpot(
    balls: BallState[],
    rules: CueSportRuleEngine,
    table: TableBlueprint
  ): { x: number; z: number } {
    const zone = rules.ballInHand || 'anywhere';
    const cueId = rules.activeCueBallId;
    const legalIds = rules.getLegalTargetBallIds(balls);
    const target = balls.find((b) => legalIds.includes(b.id) && b.phase !== 'potted');

    const candidates: Array<{ x: number; z: number }> = [];
    if (zone === 'd_zone') {
      const bx = table.headStringX;
      const rD = table.dZoneRadius;
      candidates.push(
        { x: bx - rD * 0.36, z: rD * 0.45 },
        { x: bx - rD * 0.36, z: -rD * 0.45 },
        { x: bx - rD * 0.62, z: 0 },
        { x: bx - rD * 0.22, z: rD * 0.68 },
        { x: bx - rD * 0.22, z: -rD * 0.68 }
      );
      for (let rx = 0.15; rx <= 0.88; rx += 0.18) {
        for (let rz = -0.8; rz <= 0.8; rz += 0.2) {
          if (rx * rx + rz * rz <= 0.92) {
            candidates.push({ x: bx - rD * rx, z: rD * rz });
          }
        }
      }
    } else if (zone === 'behind_head_string') {
      const hx = table.headStringX - 0.14;
      candidates.push({ x: hx, z: 0 }, { x: hx, z: 0.26 }, { x: hx, z: -0.26 });
      const minX = -table.playLength * 0.5 + table.ballDiameter;
      const maxZ = table.playWidth * 0.5 - table.ballDiameter;
      for (let cx = table.headStringX - 0.04; cx >= minX; cx -= 0.1) {
        for (let cz = -maxZ; cz <= maxZ; cz += 0.12) {
          candidates.push({ x: cx, z: cz });
        }
      }
    } else {
      if (target && table.hasPockets) {
        let bestP = table.pockets[0];
        let bestDist = Infinity;
        for (const p of table.pockets) {
          const d = Math.hypot(p.aimTargetX - target.pos.x, p.aimTargetZ - target.pos.z);
          if (d < bestDist) {
            bestDist = d;
            bestP = p;
          }
        }
        const dx = (bestP.aimTargetX - target.pos.x) / (bestDist || 1);
        const dz = (bestP.aimTargetZ - target.pos.z) / (bestDist || 1);
        candidates.push(
          { x: target.pos.x - dx * 0.34, z: target.pos.z - dz * 0.34 },
          { x: target.pos.x - dx * 0.52, z: target.pos.z - dz * 0.52 },
          { x: target.pos.x - dx * 0.7, z: target.pos.z - dz * 0.7 }
        );
      }
      candidates.push({ x: 0, z: 0 }, { x: table.headStringX - 0.12, z: 0 });
      const maxX = table.playLength * 0.5 - table.ballDiameter;
      const maxZ = table.playWidth * 0.5 - table.ballDiameter;
      for (let cx = -maxX * 0.8; cx <= maxX * 0.8; cx += 0.2) {
        for (let cz = -maxZ * 0.8; cz <= maxZ * 0.8; cz += 0.2) {
          candidates.push({ x: cx, z: cz });
        }
      }
    }

    for (const c of candidates) {
      if (isValidBallPlacement(c.x, c.z, cueId, balls, table, zone)) {
        return { x: c.x, z: c.z };
      }
    }

    return zone === 'd_zone'
      ? { x: table.headStringX - table.dZoneRadius * 0.45, z: 0 }
      : { x: table.headStringX - 0.14, z: 0 };
  }

  private static isPathBlocked(
    ax: number,
    az: number,
    bx: number,
    bz: number,
    balls: BallState[],
    clearanceDist: number,
    ignoreIds: number[]
  ): boolean {
    const abx = bx - ax;
    const abz = bz - az;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 1e-8) return false;

    for (const b of balls) {
      if (b.phase === 'potted' || ignoreIds.includes(b.id)) continue;
      const t = ((b.pos.x - ax) * abx + (b.pos.z - az) * abz) / lenSq;
      if (t <= 0.02 || t >= 0.98) continue;
      const px = ax + t * abx;
      const pz = az + t * abz;
      if (Math.hypot(b.pos.x - px, b.pos.z - pz) < clearanceDist) {
        return true;
      }
    }
    return false;
  }

  private static injectHumanNoise(
    strike: StrikeInput,
    params: { angleSigmaRad: number; speedSigmaFrac: number }
  ): StrikeInput {
    const angleErr = gaussianRandom() * params.angleSigmaRad;
    const speedMult = Math.max(0.7, Math.min(1.3, 1 + gaussianRandom() * params.speedSigmaFrac));
    return {
      ...strike,
      aimAzimuthRad: strike.aimAzimuthRad + angleErr,
      cueSpeedMs: strike.cueSpeedMs * speedMult,
    };
  }
}
