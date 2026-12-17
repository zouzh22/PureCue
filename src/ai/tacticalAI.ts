import {
  AIDifficulty,
  BallState,
  CueSpec,
  StrikeInput,
  TableBlueprint,
  TableConditionSpec,
} from '../core/types';
import { BilliardPhysicsEngine, cloneBalls } from '../physics/engine';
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

export class TacticalBilliardAI {
  /**
   * Computes a physically validated tactical shot (break, pot + position, 3-cushion carom,
   * Russian svoyak, or safety containment) using fast 2000Hz forward rollouts.
   */
  public static planShot(
    balls: BallState[],
    rules: CueSportRuleEngine,
    table: TableBlueprint,
    conditions: TableConditionSpec,
    cue: CueSpec,
    difficulty: AIDifficulty
  ): { strike: StrikeInput; placedCueBallPos?: { x: number; z: number }; nominatedColorId?: number } {
    const params = DIFFICULTY_PARAMS[difficulty];
    const cueBallId = rules.activeCueBallId;
    let workingBalls = cloneBalls(balls);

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

    const cb = workingBalls.find((b) => b.id === cueBallId && b.phase !== 'potted');
    if (!cb) {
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
      let breakSpeed = 8.8;
      let aim = 0;
      let tipX = 0;
      let tipY = -0.15;

      if (rules.discipline === 'snooker15' || rules.discipline === 'snooker6') {
        // Classic Snooker safety break-off: glance outer red thinly and return cue ball to Baulk!
        const reds = workingBalls.filter((b) => b.spec.group === 'red');
        const outerRed = reds.reduce((best, r) => (r.pos.z > best.pos.z ? r : best), reds[0]);
        if (outerRed) {
          const ghostZ = outerRed.pos.z + table.ballDiameter * 0.86;
          aim = Math.atan2(ghostZ - cb.pos.z, outerRed.pos.x - cb.pos.x);
          breakSpeed = 3.55;
          tipX = 0.45;
          tipY = 0.25;
        }
      } else if (rules.discipline === 'carom3' || rules.discipline === 'carom1') {
        // Official UMB 3-cushion break off red ball
        const red = workingBalls.find((b) => b.id === 2)!;
        const ghostZ = red.pos.z + table.ballDiameter * 0.48 * Math.sign(cb.pos.z || 1);
        aim = Math.atan2(ghostZ - cb.pos.z, red.pos.x - cb.pos.x);
        breakSpeed = 4.3;
        tipX = Math.sign(cb.pos.z || 1) * 0.62;
        tipY = 0.2;
      } else {
        // Power Pool / Pyramid break at apex ball
        const apex = workingBalls.find((b) => b.id === 1);
        if (apex) {
          aim = Math.atan2(apex.pos.z - cb.pos.z, apex.pos.x - cb.pos.x);
        }
        breakSpeed = rules.discipline === 'pyramid' ? 7.2 : 9.4;
      }

      return {
        placedCueBallPos,
        strike: this.injectHumanNoise(
          {
            cueBallId,
            aimAzimuthRad: aim,
            elevationDeg: 1.5,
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
        cb,
        rules,
        table,
        conditions,
        cue,
        params.rolloutBudget
      );
      return {
        placedCueBallPos,
        strike: this.injectHumanNoise(caromStrike, params),
      };
    }

    // 4. Pocket Billiards Geometric Candidate Generation + 2000Hz Physics Rollout Verification
    let legalIds = rules.getLegalTargetBallIds(workingBalls);
    if (
      (rules.discipline === 'snooker15' || rules.discipline === 'snooker6') &&
      !rules.snookerOnRed &&
      !rules.isInClearancePhase
    ) {
      // AI can pick ANY of the 6 colors when nominating!
      legalIds = workingBalls
        .filter((b) => b.spec.group === 'color' && b.phase !== 'potted')
        .map((b) => b.id);
    }

    interface Candidate {
      targetId: number;
      pocketIndex: number;
      aimRad: number;
      cutCos: number;
      distTotal: number;
      pointVal: number;
    }

    const candidates: Candidate[] = [];
    const D = table.ballDiameter;

    for (const tid of legalIds) {
      const ob = workingBalls.find((b) => b.id === tid && b.phase !== 'potted');
      if (!ob) continue;

      for (const pocket of table.pockets) {
        const toPocketX = pocket.aimTargetX - ob.pos.x;
        const toPocketZ = pocket.aimTargetZ - ob.pos.z;
        const obToPocketDist = Math.hypot(toPocketX, toPocketZ);
        if (obToPocketDist < 1e-4) continue;

        const dirX = toPocketX / obToPocketDist;
        const dirZ = toPocketZ / obToPocketDist;

        // Ghost ball center for clean contact
        const ghostX = ob.pos.x - dirX * D;
        const ghostZ = ob.pos.z - dirZ * D;

        const cbToGhostX = ghostX - cb.pos.x;
        const cbToGhostZ = ghostZ - cb.pos.z;
        const cbToGhostDist = Math.hypot(cbToGhostX, cbToGhostZ);
        if (cbToGhostDist < D * 0.55) continue;

        const cbDirX = cbToGhostX / cbToGhostDist;
        const cbDirZ = cbToGhostZ / cbToGhostDist;

        // Cut angle cosine (must be > 0.18, i.e., < ~79 deg cut)
        const cutCos = cbDirX * dirX + cbDirZ * dirZ;
        if (cutCos < 0.2) continue;

        // Quick line-of-sight obstruction check for CB -> Ghost and OB -> Pocket
        if (
          this.isPathBlocked(cb.pos.x, cb.pos.z, ghostX, ghostZ, workingBalls, D * 0.94, [
            cb.id,
            ob.id,
          ])
        ) {
          continue;
        }
        if (
          this.isPathBlocked(
            ob.pos.x,
            ob.pos.z,
            pocket.aimTargetX,
            pocket.aimTargetZ,
            workingBalls,
            D * 0.92,
            [ob.id, cb.id]
          )
        ) {
          continue;
        }

        // Slightly compensate Cut-Induced Throw (~0.7 deg toward thinner cut!)
        const crossSin = cbDirX * dirZ - cbDirZ * dirX;
        const throwCompRad = Math.sign(crossSin) * 0.011 * Math.sqrt(Math.max(0, 1 - cutCos * cutCos));
        const aimRad = Math.atan2(cbToGhostZ, cbToGhostX) - throwCompRad;

        candidates.push({
          targetId: tid,
          pocketIndex: pocket.index,
          aimRad,
          cutCos,
          distTotal: cbToGhostDist + obToPocketDist,
          pointVal: ob.spec.pointValue || 1,
        });
      }
    }

    // Sort candidates by geometric quality & point value
    candidates.sort((a, b) => {
      const scoreA = (a.cutCos * a.cutCos * (1 + a.pointVal * 0.14)) / (0.6 + a.distTotal);
      const scoreB = (b.cutCos * b.cutCos * (1 + b.pointVal * 0.14)) / (0.6 + b.distTotal);
      return scoreB - scoreA;
    });

    // Test top candidates with spin/speed variants in real 2000Hz physics engine!
    const simEngine = new BilliardPhysicsEngine(table, conditions);
    let bestStrike: StrikeInput | null = null;
    let bestScore = -1e9;
    let bestTargetId = legalIds[0] ?? 1;

    const spinVariants: Array<{ speedScale: number; ty: number }> = [
      { speedScale: 1.0, ty: 0.0 }, // Natural stun-roll
      { speedScale: 1.18, ty: -0.58 }, // Controlled draw
      { speedScale: 0.92, ty: 0.48 }, // Smooth topspin follow
    ];

    let rolloutsUsed = 0;
    for (const cand of candidates) {
      if (rolloutsUsed >= params.rolloutBudget) break;
      const baseSpeed = Math.min(5.2, Math.max(1.45, 1.15 + cand.distTotal * 0.85 / Math.sqrt(cand.cutCos)));

      for (const sv of spinVariants) {
        if (rolloutsUsed >= params.rolloutBudget) break;
        rolloutsUsed++;

        const trial: StrikeInput = {
          cueBallId,
          aimAzimuthRad: cand.aimRad,
          elevationDeg: 0,
          tipOffsetX: 0,
          tipOffsetY: sv.ty,
          cueSpeedMs: baseSpeed * sv.speedScale,
        };

        simEngine.setBalls(workingBalls);
        const simRes = simEngine.simulateFullShotSync(trial, cue, false, 12.0);
        const pottedTarget = simRes.events.some(
          (e) => e.type === 'ball_potted' && e.ballA === cand.targetId
        );
        const scratched = simRes.events.some(
          (e) => e.type === 'ball_potted' && e.ballA === cueBallId
        );
        const firstHit = simRes.events.find(
          (e) => e.type === 'ball_ball' && (e.ballA === cueBallId || e.ballB === cueBallId)
        );
        const hitCorrectFirst =
          firstHit &&
          (firstHit.ballA === cand.targetId || firstHit.ballB === cand.targetId);

        if (pottedTarget && !scratched && hitCorrectFirst) {
          // Evaluate post-shot cue ball central table position!
          const postCb = simRes.postBalls.find((b) => b.id === cueBallId)!;
          const centerPenalty =
            Math.abs(postCb.pos.x) / (table.playLength * 0.5) +
            Math.abs(postCb.pos.z) / (table.playWidth * 0.5);
          const rolloutScore = 100 + cand.pointVal * 8 - centerPenalty * 18;

          if (rolloutScore > bestScore) {
            bestScore = rolloutScore;
            bestStrike = trial;
            bestTargetId = cand.targetId;
          }
        }
      }
    }

    if (bestStrike) {
      let nominatedColorId: number | undefined;
      if (
        (rules.discipline === 'snooker15' || rules.discipline === 'snooker6') &&
        !rules.snookerOnRed &&
        !rules.isInClearancePhase
      ) {
        nominatedColorId = bestTargetId;
      }
      if (rules.config.callPocket !== 'none') {
        const chosenCand = candidates.find((c) => c.targetId === bestTargetId);
        if (chosenCand) rules.calledPocketIndex = chosenCand.pocketIndex;
      }

      return {
        placedCueBallPos,
        nominatedColorId,
        strike: this.injectHumanNoise(bestStrike, params),
      };
    }

    // 5. Fallback Safety / Containment Shot (thin glancing contact on closest legal target ball + return to cushion)
    const fallbackTarget =
      workingBalls.find((b) => legalIds.includes(b.id) && b.phase !== 'potted') ??
      workingBalls.find((b) => b.id !== cueBallId && b.phase !== 'potted')!;

    let safetyAim = 0;
    let safetySpeed = 2.2;
    if (fallbackTarget) {
      const dx = fallbackTarget.pos.x - cb.pos.x;
      const dz = fallbackTarget.pos.z - cb.pos.z;
      const dist = Math.hypot(dx, dz) || 1;
      // Aim at thin edge of legal target ball so cue ball reaches a rail legally
      const edgeOffsetAngle = Math.asin(Math.min(0.85, (D * 0.72) / dist));
      safetyAim = Math.atan2(dz, dx) + edgeOffsetAngle;
      safetySpeed = Math.min(3.8, Math.max(1.8, 1.3 + dist * 0.85));
    }

    return {
      placedCueBallPos,
      nominatedColorId:
        (rules.discipline === 'snooker15' || rules.discipline === 'snooker6') &&
        !rules.snookerOnRed &&
        !rules.isInClearancePhase
          ? fallbackTarget?.id
          : undefined,
      strike: this.injectHumanNoise(
        {
          cueBallId,
          aimAzimuthRad: safetyAim,
          elevationDeg: 0,
          tipOffsetX: 0,
          tipOffsetY: -0.2,
          cueSpeedMs: safetySpeed,
        },
        params
      ),
    };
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

    const trials: StrikeInput[] = [];
    for (const ob1 of others) {
      const baseAng = Math.atan2(ob1.pos.z - cb.pos.z, ob1.pos.x - cb.pos.x);
      const dist = Math.hypot(ob1.pos.x - cb.pos.x, ob1.pos.z - cb.pos.z) || 1;
      for (const cutSide of [-1, 1]) {
        for (const cutFrac of [0.35, 0.55, 0.75]) {
          const offset = Math.asin(Math.min(0.95, (D * cutFrac) / dist)) * cutSide;
          trials.push({
            cueBallId: cb.id,
            aimAzimuthRad: baseAng + offset,
            elevationDeg: 0,
            tipOffsetX: cutSide * 0.62,
            tipOffsetY: 0.25,
            cueSpeedMs: reqCush >= 3 ? 4.4 : 2.9,
          });
        }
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
      const hitSet = new Set<number>();
      let cushBefore2nd = 0;
      let scored = false;

      for (const ev of res.events) {
        if (ev.type === 'ball_cushion' && ev.ballA === cb.id && hitSet.size < 2) {
          cushBefore2nd++;
        } else if (ev.type === 'ball_ball' && (ev.ballA === cb.id || ev.ballB === cb.id)) {
          const other = ev.ballA === cb.id ? ev.ballB! : ev.ballA;
          hitSet.add(other);
          if (hitSet.size === 2 && cushBefore2nd >= reqCush) {
            scored = true;
          }
        }
      }

      if (scored) return tr;

      // Utility: reward hitting 1st ball + approaching 2nd ball after required cushions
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
    const legalIds = rules.getLegalTargetBallIds(balls);
    const target = balls.find((b) => legalIds.includes(b.id) && b.phase !== 'potted');

    const candidates: Array<{ x: number; z: number }> = [];
    if (zone === 'd_zone') {
      const bx = table.headStringX;
      const rD = table.dZoneRadius * 0.75;
      candidates.push(
        { x: bx - rD * 0.5, z: rD * 0.6 },
        { x: bx - rD * 0.5, z: -rD * 0.6 },
        { x: bx - rD * 0.8, z: 0 }
      );
    } else if (zone === 'behind_head_string') {
      const hx = table.headStringX - 0.14;
      candidates.push({ x: hx, z: 0 }, { x: hx, z: 0.28 }, { x: hx, z: -0.28 });
    } else if (target && table.hasPockets) {
      // Place cue ball directly in line behind target ball toward its closest pocket!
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
        { x: target.pos.x - dx * 0.36, z: target.pos.z - dz * 0.36 },
        { x: target.pos.x - dx * 0.52, z: target.pos.z - dz * 0.52 },
        { x: 0, z: 0 }
      );
    } else {
      candidates.push({ x: table.headStringX - 0.12, z: 0 });
    }

    const R = table.ballDiameter / 2;
    const maxX = table.playLength / 2 - R * 2.2;
    const maxZ = table.playWidth / 2 - R * 2.2;

    for (const c of candidates) {
      const cx = Math.max(-maxX, Math.min(maxX, c.x));
      const cz = Math.max(-maxZ, Math.min(maxZ, c.z));
      const overlaps = balls.some(
        (b) =>
          b.id !== rules.activeCueBallId &&
          b.phase !== 'potted' &&
          Math.hypot(b.pos.x - cx, b.pos.z - cz) < table.ballDiameter * 1.15
      );
      if (!overlaps) return { x: cx, z: cz };
    }

    return { x: table.headStringX - 0.14, z: 0 };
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
