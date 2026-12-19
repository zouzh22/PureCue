import { describe, expect, it } from 'vitest';
import {
  CLOTH_PHYSICS,
  CUE_PRESETS,
  getDefaultCueForDiscipline,
  getDefaultTableConditions,
} from '../../core/equipment';
import { buildTableBlueprint, createBallSpecsForDiscipline } from '../../core/tables';
import { BallState } from '../../core/types';
import { BilliardPhysicsEngine } from '../engine';
import { quatIdentity } from '../vec3';

function makeBall(id: number, x: number, z: number, diameter: number, mass: number): BallState {
  const specs = createBallSpecsForDiscipline('heyball');
  return {
    id,
    radius: diameter / 2,
    mass,
    pos: { x, y: diameter / 2, z },
    vel: { x: 0, y: 0, z: 0 },
    angVel: { x: 0, y: 0, z: 0 },
    orientation: quatIdentity(),
    phase: 'stationary',
    pottedPocketId: null,
    spec: specs[id] ?? specs[0],
  };
}

describe('PureCue 2000Hz Rigid-Body Billiard Physics Engine', () => {
  it('1. Center-ball strike transitions smoothly from sliding to pure rolling (5/7 v0)', () => {
    const table = buildTableBlueprint('heyball');
    const cond = getDefaultTableConditions('heyball');
    const engine = new BilliardPhysicsEngine(table, cond);
    const cue = getDefaultCueForDiscipline('heyball');

    engine.setBalls([makeBall(0, -0.9, 0, table.ballDiameter, table.ballMass)]);
    const res = engine.simulateFullShotSync(
      {
        cueBallId: 0,
        aimAzimuthRad: 0,
        elevationDeg: 0,
        tipOffsetX: 0,
        tipOffsetY: 0,
        cueSpeedMs: 0.56,
      },
      cue,
      true
    );

    // Theoretical stopping distance: d = v0^2 * (12/(49*mu_s*g) + 25/(98*mu_r*g)), slightly shortened (~1.5%)
    // by C^1 low-speed viscoelastic wool dwell creep (< 0.10 m/s) and Reynolds aerodynamic drag (k_air * v^2)
    const v0 = res.strikeResult.initialSpeedMs;
    const cloth = CLOTH_PHYSICS[cond.clothSpeed];
    const idealLinearDist =
      v0 * v0 * (12 / (49 * cloth.slidingFriction * 9.81) + 25 / (98 * cloth.rollingFriction * 9.81));
    const actualDist = res.postBalls[0].pos.x - -0.9;

    expect(res.strikeResult.isMiscue).toBe(false);
    expect(res.strikeResult.squirtAngleRad).toBeCloseTo(0, 6);
    expect(res.events.some((e) => e.type === 'ball_cushion')).toBe(false);
    expect(actualDist).toBeGreaterThan(idealLinearDist * 0.96);
    expect(actualDist).toBeLessThan(idealLinearDist * 1.005);
    expect(Math.abs(res.postBalls[0].pos.z)).toBeLessThan(1e-5);
    expect(res.postBalls[0].phase).toBe('stationary');
  });

  it('2. Power draw (backspin) reverses cue ball backward after head-on impact with object ball', () => {
    const table = buildTableBlueprint('heyball');
    const cond = getDefaultTableConditions('heyball');
    const engine = new BilliardPhysicsEngine(table, cond);
    const cue = getDefaultCueForDiscipline('heyball');

    // Cue ball at x = -0.5, Object ball 1 at x = -0.15 (35 cm distance, strong backspin retained)
    engine.setBalls([
      makeBall(0, -0.5, 0, table.ballDiameter, table.ballMass),
      makeBall(1, -0.15, 0, table.ballDiameter, table.ballMass),
    ]);

    const res = engine.simulateFullShotSync(
      {
        cueBallId: 0,
        aimAzimuthRad: 0,
        elevationDeg: 2,
        tipOffsetX: 0,
        tipOffsetY: -0.78, // Deep draw!
        cueSpeedMs: 3.6,
      },
      cue
    );

    const finalCue = res.postBalls.find((b) => b.id === 0)!;
    // Cue ball struck object ball at x ≈ -0.207 and must draw back significantly (< -0.45)!
    expect(finalCue.pos.x).toBeLessThan(-0.45);
  });

  it('3. Top-spin follow drives cue ball forward past the collision point', () => {
    const table = buildTableBlueprint('heyball');
    const cond = getDefaultTableConditions('heyball');
    const engine = new BilliardPhysicsEngine(table, cond);
    const cue = getDefaultCueForDiscipline('heyball');

    engine.setBalls([
      makeBall(0, -0.6, 0, table.ballDiameter, table.ballMass),
      makeBall(1, -0.1, 0.0025, table.ballDiameter, table.ballMass),
    ]);

    const res = engine.simulateFullShotSync(
      {
        cueBallId: 0,
        aimAzimuthRad: 0,
        elevationDeg: 0,
        tipOffsetX: 0,
        tipOffsetY: 0.75, // Strong topspin follow
        cueSpeedMs: 1.55,
      },
      cue
    );

    const finalCue = res.postBalls.find((b) => b.id === 0)!;
    expect(finalCue.pos.x).toBeGreaterThan(0.25);
  });

  it('4. Alciatore Squirt: Traditional Ash shaft deflects significantly more than Carbon LD shaft', () => {
    const table = buildTableBlueprint('snooker15');
    const cond = getDefaultTableConditions('snooker15');
    const ashCue = CUE_PRESETS.find((c) => c.id === 'snooker_ash_pro')!;
    const carbonCue = CUE_PRESETS.find((c) => c.id === 'carbon_ld_pool')!;

    const engine1 = new BilliardPhysicsEngine(table, cond);
    engine1.setBalls([makeBall(0, -1.0, 0, table.ballDiameter, table.ballMass)]);
    const rAsh = engine1.executeStrike(
      {
        cueBallId: 0,
        aimAzimuthRad: 0,
        elevationDeg: 0,
        tipOffsetX: 0.7, // Right English
        tipOffsetY: 0,
        cueSpeedMs: 2.5,
      },
      ashCue
    );

    const engine2 = new BilliardPhysicsEngine(table, cond);
    engine2.setBalls([makeBall(0, -1.0, 0, table.ballDiameter, table.ballMass)]);
    const rCarbon = engine2.executeStrike(
      {
        cueBallId: 0,
        aimAzimuthRad: 0,
        elevationDeg: 0,
        tipOffsetX: 0.7,
        tipOffsetY: 0,
        cueSpeedMs: 2.5,
      },
      carbonCue
    );

    // Right English squirts LEFT (negative angle -> negative Z when facing +X)
    expect(rAsh.squirtAngleRad).toBeLessThan(0);
    expect(Math.abs(rAsh.squirtAngleRad)).toBeGreaterThan(Math.abs(rCarbon.squirtAngleRad) * 2.5);
  });

  it('5. Elevated Massé / Swerve curves cue ball back toward English side', () => {
    const table = buildTableBlueprint('carom3');
    const cond = getDefaultTableConditions('carom3');
    const engine = new BilliardPhysicsEngine(table, cond);
    const cue = getDefaultCueForDiscipline('carom3');

    engine.setBalls([makeBall(0, -0.5, -0.25, table.ballDiameter, table.ballMass)]);
    const res = engine.simulateFullShotSync(
      {
        cueBallId: 0,
        aimAzimuthRad: 0,
        elevationDeg: 52, // Steep massé elevation
        tipOffsetX: 0.72, // Right massé spin -> curves strongly toward RIGHT (+Z)
        tipOffsetY: -0.1,
        cueSpeedMs: 1.05,
      },
      cue
    );

    const finalCue = res.postBalls[0];
    expect(res.events.some((e) => e.type === 'ball_cushion')).toBe(false);
    // Starting from z = -0.25, strong right massé curves ball > +0.35 m toward +Z!
    expect(finalCue.pos.z - -0.25).toBeGreaterThan(0.3);
  });

  it('6. Jump cue elevated at 45 deg launches cue ball airborne over an obstructing height', () => {
    const table = buildTableBlueprint('american9');
    const cond = getDefaultTableConditions('american9');
    const engine = new BilliardPhysicsEngine(table, cond);
    const jumpCue = CUE_PRESETS.find((c) => c.id === 'pro_jump_cue')!;

    engine.setBalls([makeBall(0, -1.02, 0, table.ballDiameter, table.ballMass)]);
    const res = engine.simulateFullShotSync(
      {
        cueBallId: 0,
        aimAzimuthRad: 0,
        elevationDeg: 45,
        tipOffsetX: 0,
        tipOffsetY: 0,
        cueSpeedMs: 3.7,
      },
      jumpCue,
      true
    );

    const maxAirY = Math.max(...engine.currentCueBallRibbon.map((s) => s.y));
    // Ball radius is ~0.0286m; peak height during jump must exceed full ball diameter (> 0.06m)!
    expect(maxAirY).toBeGreaterThan(0.065);
    expect(res.events.some((e) => e.type === 'ball_slate_bounce')).toBe(true);
  });

  it('7. Cut-Induced Throw (CIT) & Cushion Running vs Check English behave physically', () => {
    const table = buildTableBlueprint('carom3');
    const cond = getDefaultTableConditions('carom3');
    const cue = getDefaultCueForDiscipline('carom3');

    // Shoot toward top rail (-Z, azimuth = -PI/4) with Running Side (+Right English) vs Check Side (-Left English)
    const engRun = new BilliardPhysicsEngine(table, cond);
    engRun.setBalls([makeBall(0, -0.4, 0.1, table.ballDiameter, table.ballMass)]);
    const rRun = engRun.simulateFullShotSync(
      {
        cueBallId: 0,
        aimAzimuthRad: -Math.PI / 2, // Straight into top rail (-Z)!
        elevationDeg: 0,
        tipOffsetX: 0.72, // Right English spinning CCW -> hits top rail and rebounds toward +X!
        tipOffsetY: 0,
        cueSpeedMs: 2.5,
      },
      cue
    );

    const engCheck = new BilliardPhysicsEngine(table, cond);
    engCheck.setBalls([makeBall(0, -0.4, 0.1, table.ballDiameter, table.ballMass)]);
    const rCheck = engCheck.simulateFullShotSync(
      {
        cueBallId: 0,
        aimAzimuthRad: -Math.PI / 2,
        elevationDeg: 0,
        tipOffsetX: -0.72, // Left English -> rebounds toward -X!
        tipOffsetY: 0,
        cueSpeedMs: 2.5,
      },
      cue
    );

    expect(rRun.postBalls[0].pos.x).toBeGreaterThan(-0.2);
    expect(rCheck.postBalls[0].pos.x).toBeLessThan(-0.6);
  });

  it('8. Clean corner pot drops smoothly over 3D circular slate shelf into pocket', () => {
    const table = buildTableBlueprint('heyball');
    const cond = getDefaultTableConditions('heyball');
    const engine = new BilliardPhysicsEngine(table, cond);
    const cue = getDefaultCueForDiscipline('heyball');

    const trPocket = table.pockets.find((p) => p.id === 'pocket_TR')!;
    const startX = 0.75;
    const startZ = -0.32;
    const aim = Math.atan2(trPocket.aimTargetZ - startZ, trPocket.aimTargetX - startX);

    engine.setBalls([makeBall(1, startX, startZ, table.ballDiameter, table.ballMass)]);
    const res = engine.simulateFullShotSync(
      {
        cueBallId: 1,
        aimAzimuthRad: aim,
        elevationDeg: 0,
        tipOffsetX: 0,
        tipOffsetY: 0,
        cueSpeedMs: 2.2,
      },
      cue
    );

    expect(res.postBalls[0].phase).toBe('potted');
    expect(res.events.some((e) => e.type === 'ball_potted' && e.pocketIndex === trPocket.index)).toBe(
      true
    );
  });

  it('9. C1-rounded pocket jaws cleanly accept playable pots across Heyball, Snooker, Pool & tight 68mm Pyramid', () => {
    for (const disc of ['heyball', 'snooker15', 'american9', 'pyramid'] as const) {
      const table = buildTableBlueprint(disc);
      const cond = getDefaultTableConditions(disc);
      const engine = new BilliardPhysicsEngine(table, cond);
      const cue = getDefaultCueForDiscipline(disc);

      const tr = table.pockets.find((p) => p.id === 'pocket_TR')!;
      const sx = table.playLength * 0.5 - 0.52;
      const sz = -table.playWidth * 0.5 + 0.52;
      const aim = Math.atan2(tr.aimTargetZ - sz, tr.aimTargetX - sx);

      engine.setBalls([makeBall(1, sx, sz, table.ballDiameter, table.ballMass)]);
      const res = engine.simulateFullShotSync(
        {
          cueBallId: 1,
          aimAzimuthRad: aim,
          elevationDeg: 0,
          tipOffsetX: 0,
          tipOffsetY: 0,
          cueSpeedMs: 1.85,
        },
        cue
      );
      expect(res.postBalls[0].phase).toBe('potted');
    }
  });

  it('10. Break shot allows 360° unrestricted backward shot and triggers empty-hit foul in ruled solo_match', async () => {
    const { CueSportRuleEngine } = await import('../../rules/ruleEngine');
    const { getDefaultRulesForDiscipline } = await import('../../core/equipment');

    const table = buildTableBlueprint('heyball');
    const cond = getDefaultTableConditions('heyball');
    const rules = new CueSportRuleEngine(
      'heyball',
      'solo_match',
      getDefaultRulesForDiscipline('heyball'),
      table
    );
    const preBalls = rules.startNewFrame(0);
    const engine = new BilliardPhysicsEngine(table, cond);
    engine.setBalls(preBalls);

    // Player aims backward toward head cushion (missing the rack) on the opening break shot!
    const res = engine.simulateFullShotSync(
      {
        cueBallId: 0,
        aimAzimuthRad: Math.PI * 0.86,
        elevationDeg: 0,
        tipOffsetX: 0,
        tipOffsetY: 0,
        cueSpeedMs: 0.68,
      },
      getDefaultCueForDiscipline('heyball')
    );

    const outcome = rules.evaluateCompletedShot(preBalls, res.postBalls, res.events);
    expect(outcome.isFoul).toBe(true);
    expect(rules.currentPlayer).toBe(1);
    expect(rules.ballInHand).toBe('anywhere');
  });

  it('11. Jumped off-table ball falls to parquet floor, bounces off floor/walls inside room, and settles promptly (< 2.2s)', () => {
    const table = buildTableBlueprint('heyball');
    const cond = getDefaultTableConditions('heyball');
    const engine = new BilliardPhysicsEngine(table, cond);
    const jumpCue = CUE_PRESETS.find((c) => c.id === 'pro_jump_cue')!;

    // Place cue ball 22cm from right rail (+X) and fire steep 48° jump shot over the cushion rail
    const hx = table.playLength * 0.5;
    engine.setBalls([makeBall(0, hx - 0.22, 0.05, table.ballDiameter, table.ballMass)]);

    const res = engine.simulateFullShotSync(
      {
        cueBallId: 0,
        aimAzimuthRad: 0,
        elevationDeg: 48,
        tipOffsetX: 0,
        tipOffsetY: 0.1,
        cueSpeedMs: 6.4,
      },
      jumpCue,
      true
    );

    const cb = res.postBalls[0];
    expect(res.events.some((e) => e.type === 'ball_off_table')).toBe(true);
    expect(res.events.some((e) => e.type === 'ball_floor_bounce')).toBe(true);
    expect(cb.phase).toBe('off_table');
    // Verify it physically dropped to floor height (-slateHeight + R) during replay frames!
    const minReplayY = Math.min(...engine.currentReplayFrames.map((f) => f.balls[0].y));
    expect(minReplayY).toBeLessThan(-table.slateHeight + cb.radius + 0.05);
    // Strictly contained within room walls (±6.62 x ±5.42)
    expect(Math.abs(cb.pos.x)).toBeLessThanOrEqual(6.62);
    expect(Math.abs(cb.pos.z)).toBeLessThanOrEqual(5.42);
    // Prompt reset window (< 2.2s, never rolling endlessly for 10+ seconds!)
    expect(res.duration).toBeLessThan(2.2);
  });

  it('12. Extreme high-speed off-table launch hits room wall and rebounds strictly inside room bounds', () => {
    const table = buildTableBlueprint('american9');
    const cond = getDefaultTableConditions('american9');
    const engine = new BilliardPhysicsEngine(table, cond);
    const jumpCue = CUE_PRESETS.find((c) => c.id === 'pro_jump_cue')!;

    const hz = table.playWidth * 0.5;
    // Offset x = 0.55 away from middle pocket (x = 0) so ball jumps cleanly over the side rail toward +Z room wall!
    engine.setBalls([makeBall(0, 0.55, hz - 0.18, table.ballDiameter, table.ballMass)]);

    const res = engine.simulateFullShotSync(
      {
        cueBallId: 0,
        aimAzimuthRad: Math.PI / 2, // Toward +Z wall (5.42m)
        elevationDeg: 36,
        tipOffsetX: 0,
        tipOffsetY: 0.15,
        cueSpeedMs: 11.2,
      },
      jumpCue
    );

    const cb = res.postBalls[0];
    expect(cb.phase).toBe('off_table');
    expect(res.events.some((e) => e.type === 'ball_wall_bounce')).toBe(true);
    expect(Math.abs(cb.pos.z)).toBeLessThanOrEqual(5.42);
  });

  it('13. Ball coming to rest on top of hardwood rail deck is ruled off_table (WPA/WPBSA rail-top OOB)', () => {
    const table = buildTableBlueprint('heyball');
    const cond = getDefaultTableConditions('heyball');
    const engine = new BilliardPhysicsEngine(table, cond);
    const R = table.ballDiameter * 0.5;
    const railTopY = table.cushionNoseHeightRatio * table.ballDiameter + 0.0115;

    // Place at x = 0.58 (mid-rail deck, away from middle pocket at x = 0)
    const b = makeBall(0, 0.58, table.playWidth * 0.5 + 0.065, table.ballDiameter, table.ballMass);
    b.pos.y = railTopY + R + 0.012;
    b.vel = { x: 0.04, y: -0.1, z: 0.01 };
    b.phase = 'airborne';
    engine.setBalls([b]);

    // Step 1.5 seconds
    for (let i = 0; i < 30; i++) {
      engine.stepRealtime(0.05);
    }

    expect(engine.balls[0].phase).toBe('off_table');
    expect(engine.currentShotEvents.some((e) => e.type === 'ball_off_table')).toBe(true);
  });

  it('14. Ball-in-hand placement guard rejects circular pocket drop holes and corner throats', async () => {
    const { isValidBallPlacement } = await import('../engine');
    const table = buildTableBlueprint('heyball');
    const tr = table.pockets.find((p) => p.id === 'pocket_TR')!;
    const balls = [makeBall(0, 0, 0, table.ballDiameter, table.ballMass)];

    expect(isValidBallPlacement(tr.fallCenterX, tr.fallCenterZ, 0, balls, table)).toBe(false);
    expect(isValidBallPlacement(0, 0, 0, balls, table)).toBe(true);
  });

  it('15. Stationary ball overhanging inside circular pocket cutout tips under gravity and drops', () => {
    const table = buildTableBlueprint('heyball');
    const cond = getDefaultTableConditions('heyball');
    const engine = new BilliardPhysicsEngine(table, cond);
    const tm = table.pockets.find((p) => p.id === 'pocket_TM')!;

    // Center placed 5mm inside circular hole rim from stationary state
    const hanger = makeBall(
      1,
      tm.fallCenterX,
      tm.fallCenterZ + (tm.fallRadius - 0.005),
      table.ballDiameter,
      table.ballMass
    );
    hanger.phase = 'sliding';
    hanger.vel = { x: 0, y: 0, z: -0.001 };
    engine.setBalls([hanger]);

    for (let i = 0; i < 25; i++) {
      engine.stepRealtime(0.05);
    }
    expect(engine.balls[0].phase).toBe('potted');
  });

  it('16. Tight Magic-Rack 15-ball power break propagates symmetrically across all 5 rows without index bias', async () => {
    const { buildOpeningRack } = await import('../../rules/rackBuilder');
    const table = buildTableBlueprint('heyball');
    const cond = getDefaultTableConditions('heyball');
    const engine = new BilliardPhysicsEngine(table, cond);
    const breakCue = CUE_PRESETS.find((c) => c.id === 'heavy_break_cue')!;

    const rack = buildOpeningRack('heyball', table, 100);
    // Align cue ball dead-center on X axis for a pure symmetric square break
    const cb = rack.find((b) => b.id === 0)!;
    cb.pos.z = 0;
    const prePositions = new Map(rack.map((b) => [b.id, { x: b.pos.x, z: b.pos.z }]));
    engine.setBalls(rack);

    engine.executeStrike(
      {
        cueBallId: 0,
        aimAzimuthRad: 0,
        elevationDeg: 1.5,
        tipOffsetX: 0,
        tipOffsetY: -0.1,
        cueSpeedMs: 8.2,
      },
      breakCue
    );

    // Step 0.16s (right after apex impact shockwave explodes the 15-ball triangle)
    for (let i = 0; i < 8; i++) {
      engine.stepRealtime(0.02);
    }
    const wingLeft = engine.balls.find((b) => b.id === 6)!;
    const wingRight = engine.balls.find((b) => b.id === 15)!;
    const spdLeft = Math.hypot(wingLeft.vel.x, wingLeft.vel.z);
    const spdRight = Math.hypot(wingRight.vel.x, wingRight.vel.z);

    // Both Row-4 wing balls must receive strong, symmetric outward impulses (< 8% left-right asymmetry!)
    expect(spdLeft).toBeGreaterThan(1.1);
    expect(spdRight).toBeGreaterThan(1.1);
    expect(Math.abs(spdLeft - spdRight) / Math.max(spdLeft, spdRight)).toBeLessThan(0.08);
    expect(wingLeft.vel.z).toBeLessThan(-0.3);
    expect(wingRight.vel.z).toBeGreaterThan(0.3);

    // Settle full break and ensure all 15 racked balls actually separated from their rack spots
    for (let i = 0; i < 200 && engine.isRunning(); i++) {
      engine.stepRealtime(0.05);
    }
    let movedCount = 0;
    for (const b of engine.balls) {
      if (b.id === 0) continue;
      const p0 = prePositions.get(b.id)!;
      if (b.phase === 'potted' || Math.hypot(b.pos.x - p0.x, b.pos.z - p0.z) > 0.045) {
        movedCount++;
      }
    }
    expect(movedCount).toBeGreaterThanOrEqual(14);
  });

  it('17. Authentic Pocket Jaw Rattle ("晃袋"): soft rail-hugging jaw shot drops, while slammed fat rail-jaw shot rattles 2+ times and spits out', () => {
    const table = buildTableBlueprint('heyball');
    const cond = getDefaultTableConditions('heyball');
    const cue = getDefaultCueForDiscipline('heyball');
    const R = table.ballDiameter * 0.5;

    // (A) Classic Chinese 8-Ball rail-hugging shot ("贴库球温柔顺库推底袋"):
    // Ball 2mm off top cushion rolling straight (+X, azimuth = 0) at soft pocket weight kisses far jaw and drops!
    const sx = table.playLength * 0.5 - 0.52;
    const szHugging = -table.playWidth * 0.5 + R + 0.002;
    const engSoft = new BilliardPhysicsEngine(table, cond);
    engSoft.setBalls([makeBall(1, sx, szHugging, table.ballDiameter, table.ballMass)]);
    const rSoft = engSoft.simulateFullShotSync(
      {
        cueBallId: 1,
        aimAzimuthRad: 0,
        elevationDeg: 0,
        tipOffsetX: 0,
        tipOffsetY: 0,
        cueSpeedMs: 1.45,
      },
      cue
    );
    expect(rSoft.postBalls[0].phase).toBe('potted');

    // (B) Hard slammed shot driven off-center into the far jaw inside the pocket mouth rattles between jaws (`ball_jaw >= 2`) and spits out!
    const tr = table.pockets.find((p) => p.id === 'pocket_TR')!;
    const sxHard = table.playLength * 0.5 - 0.52;
    const szHard = -table.playWidth * 0.5 + R + 0.009;
    // Aim slightly toward the top jaw inside the pocket throat so it slams Jaw 1 -> Jaw 2 -> spits out!
    const hardRattleAim = Math.atan2(
      tr.aimTargetZ - 0.019 - szHard,
      tr.aimTargetX - 0.018 - sxHard
    );
    const engHard = new BilliardPhysicsEngine(table, cond);
    engHard.setBalls([makeBall(1, sxHard, szHard, table.ballDiameter, table.ballMass)]);
    const rHard = engHard.simulateFullShotSync(
      {
        cueBallId: 1,
        aimAzimuthRad: hardRattleAim,
        elevationDeg: 0,
        tipOffsetX: 0,
        tipOffsetY: 0,
        cueSpeedMs: 6.0,
      },
      cue
    );
    const jawHits = rHard.events.filter((e) => e.type === 'ball_jaw').length;
    expect(jawHits).toBeGreaterThanOrEqual(2);
    expect(rHard.postBalls[0].phase).toBe('stationary');
  });

  it('18. Frozen-to-cushion cue clearance: applying Topspin ("打高杆") lowers forced cue butt elevation nearly flat', async () => {
    const THREE = await import('three');
    const { ErgonomicCameraController } = await import('../../camera/ergonomicCamera');
    const { DEFAULT_CAMERA_ERGONOMICS } = await import('../../core/equipment');

    const table = buildTableBlueprint('heyball');
    const R = table.ballDiameter * 0.5;
    // Cue ball frozen 2mm off the head cushion (-hx), shooting straight down-table (+X, azimuth = 0)
    const cb = makeBall(0, -table.playLength * 0.5 + R + 0.002, 0.12, table.ballDiameter, table.ballMass);

    const fakeDom = {
      addEventListener: () => {},
      requestPointerLock: () => {},
    } as unknown as HTMLElement;
    if (typeof globalThis.window === 'undefined') {
      (globalThis as unknown as Record<string, unknown>).window = { addEventListener: () => {} };
    }
    if (typeof globalThis.document === 'undefined') {
      (globalThis as unknown as Record<string, unknown>).document = {
        addEventListener: () => {},
        pointerLockElement: null,
      };
    }

    const ctrl = new ErgonomicCameraController(
      new THREE.PerspectiveCamera(41, 16 / 9, 0.01, 50),
      fakeDom,
      { ...DEFAULT_CAMERA_ERGONOMICS },
      {
        onExecuteShot: () => {},
        onChalkCue: () => {},
        onRetryLastShot: () => {},
        onCycleCueBall: () => {},
        onToggleReplay: () => {},
        onSwitchCueSlot: () => {},
        onTogglePauseMenu: () => {},
        onToggleCueArmory: () => {},
        onCycleAimAidPreset: () => {},
        onAimOrSpinChanged: () => {},
        isMenuOpen: () => false,
      }
    );

    const centerElev = ctrl.computeMinimumClearanceElevation(cb, [cb], table, 0, 0, 0);
    const highTopspinElev = ctrl.computeMinimumClearanceElevation(cb, [cb], table, 0, 0, 0.85);
    const lowDrawElev = ctrl.computeMinimumClearanceElevation(cb, [cb], table, 0, 0, -0.55);

    expect(centerElev).toBeGreaterThan(15.0);
    expect(highTopspinElev).toBeLessThan(5.6);
    expect(lowDrawElev).toBeGreaterThan(centerElev + 5.0);
  });

  it('19. Pocket entrance bevel & front-lip geometry: slow bevel entry drops in < 1.8s without stalling, and front lip has 0.000mm inward hood snap', () => {
    const table = buildTableBlueprint('heyball');
    const cond = getDefaultTableConditions('heyball');
    const tm = table.pockets.find((p) => p.id === 'pocket_TM')!;
    const tr = table.pockets.find((p) => p.id === 'pocket_TR')!;

    // (A) Slow ball crawling onto the 6.3 mm downhill pocket bevel must accelerate into the hole (< 1.8s, zero 26s freeze)
    const engBevel = new BilliardPhysicsEngine(table, cond);
    const slowBall = makeBall(
      1,
      tm.fallCenterX,
      tm.fallCenterZ + tm.fallRadius + 0.004,
      table.ballDiameter,
      table.ballMass
    );
    slowBall.phase = 'rolling';
    slowBall.vel = { x: 0, y: 0, z: -0.025 };
    engBevel.setBalls([slowBall]);
    let elapsed = 0;
    while (engBevel.isRunning() && elapsed < 3.0) {
      engBevel.stepRealtime(0.02);
      elapsed += 0.02;
    }
    expect(engBevel.balls[0].phase).toBe('potted');
    expect(elapsed).toBeLessThan(1.8);

    // (B) Ball resting on flat slate 8mm outside front corner fall lip must have 0.000 mm inward snap toward hood
    const outDx = tr.fallCenterX - tr.mouthX;
    const outDz = tr.fallCenterZ - tr.mouthZ;
    const outLen = Math.hypot(outDx, outDz) || 1;
    const ux = outDx / outLen;
    const uz = outDz / outLen;
    const lipX = tr.fallCenterX - ux * (tr.fallRadius + 0.008);
    const lipZ = tr.fallCenterZ - uz * (tr.fallRadius + 0.008);

    const engLip = new BilliardPhysicsEngine(table, cond);
    const lipBall = makeBall(1, lipX, lipZ, table.ballDiameter, table.ballMass);
    lipBall.phase = 'sliding';
    lipBall.vel = { x: 0, y: 0, z: 0 };
    engLip.setBalls([lipBall]);
    engLip.stepRealtime(0.005);

    const snapMm = Math.hypot(engLip.balls[0].pos.x - lipX, engLip.balls[0].pos.z - lipZ) * 1000;
    expect(snapMm).toBeLessThan(0.01);
    expect(engLip.balls[0].phase).not.toBe('potted');
  });

  it('20. Mathavan cushion rebound strictly obeys E_after < E_before while retaining > 38% rolling kinetic energy', () => {
    const table = buildTableBlueprint('carom3');
    const cond = getDefaultTableConditions('carom3');
    const engine = new BilliardPhysicsEngine(table, cond);
    const R = table.ballDiameter * 0.5;
    const M = table.ballMass;
    const I = 0.4 * M * R * R;

    const b = makeBall(0, 0.35, 0, table.ballDiameter, M);
    const v0 = 1.9;
    b.phase = 'rolling';
    b.vel = { x: v0, y: 0, z: 0 };
    // Pure rolling toward +X: omega_z = -v0 / R
    b.angVel = { x: 0, y: 0, z: -v0 / R };
    engine.setBalls([b]);

    const totalKE = (ball: BallState) => {
      const v2 = ball.vel.x ** 2 + ball.vel.y ** 2 + ball.vel.z ** 2;
      const w2 = ball.angVel.x ** 2 + ball.angVel.y ** 2 + ball.angVel.z ** 2;
      return 0.5 * M * v2 + 0.5 * I * w2;
    };

    let keBeforeCushion = totalKE(engine.balls[0]);
    let keAfterCushion = -1;

    for (let step = 0; step < 1200; step++) {
      const prevCount = engine.currentShotEvents.filter((e) => e.type === 'ball_cushion').length;
      const kePrev = totalKE(engine.balls[0]);
      engine.stepRealtime(0.0005);
      const nowCount = engine.currentShotEvents.filter((e) => e.type === 'ball_cushion').length;
      if (nowCount > prevCount) {
        keBeforeCushion = kePrev;
        // Advance a few substeps so contact separates cleanly
        for (let k = 0; k < 6; k++) engine.stepRealtime(0.0005);
        keAfterCushion = totalKE(engine.balls[0]);
        break;
      }
    }

    expect(keAfterCushion).toBeGreaterThan(0);
    expect(keAfterCushion).toBeLessThan(keBeforeCushion);
    expect(keAfterCushion / keBeforeCushion).toBeGreaterThan(0.38);
    expect(keAfterCushion / keBeforeCushion).toBeLessThan(0.82);
  });

  it('21. Mouth-calibrated ICP Russian Pyramid jaws yield exact 73.0mm corner / 83.0mm middle openings and accept off-axis corner pots', () => {
    const table = buildTableBlueprint('pyramid');
    const cond = getDefaultTableConditions('pyramid');
    const cue = getDefaultCueForDiscipline('pyramid');

    const tr = table.pockets.find((p) => p.id === 'pocket_TR')!;
    const tm = table.pockets.find((p) => p.id === 'pocket_TM')!;
    const jawsNear = (mx: number, mz: number) =>
      table.arcs
        .filter((a) => a.isJawKnuckle)
        .sort((a, b) => Math.hypot(a.cx - mx, a.cz - mz) - Math.hypot(b.cx - mx, b.cz - mz))
        .slice(0, 2);
    const trJaws = jawsNear(tr.mouthX, tr.mouthZ);
    const tmJaws = jawsNear(tm.mouthX, tm.mouthZ);
    const cornerMouthMm =
      (Math.hypot(trJaws[0].cx - trJaws[1].cx, trJaws[0].cz - trJaws[1].cz) -
        trJaws[0].radius -
        trJaws[1].radius) *
      1000;
    const midMouthMm =
      (Math.hypot(tmJaws[0].cx - tmJaws[1].cx, tmJaws[0].cz - tmJaws[1].cz) -
        tmJaws[0].radius -
        tmJaws[1].radius) *
      1000;

    expect(cornerMouthMm).toBeCloseTo(73.0, 0);
    expect(midMouthMm).toBeCloseTo(83.0, 0);

    // Off-axis corner approach (~9.5° off 45° corner bisector, inside 73mm/68mm 17.4° geometric cone) drops cleanly without back-throat jaw choke
    const sx = table.playLength * 0.5 - 0.40;
    const sz = -table.playWidth * 0.5 + 0.56;
    const aim = Math.atan2(tr.aimTargetZ - sz, tr.aimTargetX - sx);
    const engine = new BilliardPhysicsEngine(table, cond);
    engine.setBalls([makeBall(1, sx, sz, table.ballDiameter, table.ballMass)]);
    const res = engine.simulateFullShotSync(
      {
        cueBallId: 1,
        aimAzimuthRad: aim,
        elevationDeg: 0,
        tipOffsetX: 0,
        tipOffsetY: 0,
        cueSpeedMs: 1.45,
      },
      cue
    );
    expect(res.postBalls[0].phase).toBe('potted');
  });

  it('22. 2000Hz predictAimTrajectory computes sub-0.05mm exact 2R Ghost-Ball tangency and full post-impact object ball path', () => {
    const table = buildTableBlueprint('heyball');
    const cond = getDefaultTableConditions('heyball');
    const cue = getDefaultCueForDiscipline('heyball');
    const engine = new BilliardPhysicsEngine(table, cond);

    const b0 = makeBall(0, -0.58, 0, table.ballDiameter, table.ballMass);
    const b1 = makeBall(1, 0.06, 0.024, table.ballDiameter, table.ballMass);
    engine.setBalls([b0, b1]);

    const pred = engine.predictAimTrajectory(
      {
        cueBallId: 0,
        aimAzimuthRad: 0,
        elevationDeg: 0,
        tipOffsetX: 0.32,
        tipOffsetY: -0.22,
        cueSpeedMs: 2.35,
      },
      cue
    );

    expect(pred.firstTargetBallId).toBe(1);
    expect(pred.ghostBallCenter).not.toBeNull();
    const distAtImpact = Math.hypot(
      pred.ghostBallCenter!.x - b1.pos.x,
      pred.ghostBallCenter!.z - b1.pos.z
    );
    expect(Math.abs(distAtImpact - table.ballDiameter)).toBeLessThan(0.00005);
    expect(pred.targetBallPath.length).toBeGreaterThanOrEqual(4);
  });

  it('23. Experimental rolling tribology regimes (aerodynamic v^2, constant hysteretic p=0, viscoelastic dwell creep, directional nap), zero phantom miscue at full reticle spin, feather-contact events & pocket hood slam', () => {
    // (A) Measure rolling deceleration -dv/dt across high, mid, and ultra-low speed regimes on tournament worsted cloth
    const table = buildTableBlueprint('heyball');
    const cond = getDefaultTableConditions('heyball');
    const cloth = CLOTH_PHYSICS[cond.clothSpeed];
    const R = table.ballDiameter * 0.5;
    const measureDecelAtSpeed = (speed: number) => {
      const eng = new BilliardPhysicsEngine(table, cond);
      const b = makeBall(0, -0.5, 0, table.ballDiameter, table.ballMass);
      b.phase = 'rolling';
      b.vel = { x: speed, y: 0, z: 0 };
      b.angVel = { x: 0, y: 0, z: -speed / R };
      eng.setBalls([b]);
      eng.stepRealtime(0.0005);
      return (speed - eng.balls[0].vel.x) / 0.0005;
    };

    const decelMid = measureDecelAtSpeed(1.0); // Pure p = 0 regime (+ ~0.0028 m/s^2 air drag)
    const decelHigh = measureDecelAtSpeed(4.0); // High-speed Reynolds quadratic air drag adds ~0.045 m/s^2
    const decelCreep = measureDecelAtSpeed(0.03); // Low-speed viscoelastic wool dwell creep (< 0.10 m/s)

    expect(decelMid).toBeCloseTo(cloth.rollingFriction * 9.81 + 0.0028, 2);
    expect(decelHigh).toBeGreaterThan(decelMid + 0.03);
    expect(decelCreep).toBeGreaterThan(cloth.rollingFriction * 9.81 * 1.08);

    // Snooker Strachan 6811 directional nap: rolling down-nap (+X toward black) rolls farther than against-nap (-X toward baulk)
    const snkTable = buildTableBlueprint('snooker15');
    const snkCond = getDefaultTableConditions('snooker15');
    const snkCue = getDefaultCueForDiscipline('snooker15');
    const engDown = new BilliardPhysicsEngine(snkTable, snkCond);
    engDown.setBalls([makeBall(0, 0, 0, snkTable.ballDiameter, snkTable.ballMass)]);
    const downRes = engDown.simulateFullShotSync(
      { cueBallId: 0, aimAzimuthRad: 0, elevationDeg: 0, tipOffsetX: 0, tipOffsetY: 0, cueSpeedMs: 0.42 },
      snkCue
    );
    const engAgainst = new BilliardPhysicsEngine(snkTable, snkCond);
    engAgainst.setBalls([makeBall(0, 0, 0, snkTable.ballDiameter, snkTable.ballMass)]);
    const againstRes = engAgainst.simulateFullShotSync(
      { cueBallId: 0, aimAzimuthRad: Math.PI, elevationDeg: 0, tipOffsetX: 0, tipOffsetY: 0, cueSpeedMs: 0.42 },
      snkCue
    );
    expect(downRes.postBalls[0].pos.x).toBeGreaterThan(Math.abs(againstRes.postBalls[0].pos.x) * 1.08);

    // (B) 100%-chalked medium playing cue never triggers phantom miscue at full [-1, 1] spin reticle boundary
    const cue = getDefaultCueForDiscipline('heyball');
    cue.chalkLevel = 1.0;
    const engSpin = new BilliardPhysicsEngine(table, cond);
    engSpin.setBalls([makeBall(0, -0.4, 0, table.ballDiameter, table.ballMass)]);
    const fullDraw = engSpin.executeStrike(
      { cueBallId: 0, aimAzimuthRad: 0, elevationDeg: 0, tipOffsetX: 0, tipOffsetY: -0.99, cueSpeedMs: 3.2 },
      cue
    );
    expect(fullDraw.isMiscue).toBe(false);

    // (C) Sub-cm/s feather ball touch & gentle cushion touch ALWAYS emit referee events; fast pot emits pocket_hood_slam
    const engFeather = new BilliardPhysicsEngine(table, cond);
    const fb0 = makeBall(0, -table.playLength * 0.5 + R + 0.0002, 0, table.ballDiameter, table.ballMass);
    fb0.phase = 'rolling';
    fb0.vel = { x: -0.012, y: 0, z: 0 };
    fb0.angVel = { x: 0, y: 0, z: 0.012 / R };
    const fb1 = makeBall(1, 0, 0, table.ballDiameter, table.ballMass);
    const fb2 = makeBall(2, table.ballDiameter + 0.0002, 0, table.ballDiameter, table.ballMass);
    fb1.phase = 'rolling';
    fb1.vel = { x: 0.012, y: 0, z: 0 };
    fb1.angVel = { x: 0, y: 0, z: -0.012 / R };
    engFeather.setBalls([fb0, fb1, fb2]);
    for (let i = 0; i < 40; i++) engFeather.stepRealtime(0.001);
    expect(engFeather.currentShotEvents.some((e) => e.type === 'ball_cushion')).toBe(true);
    expect(engFeather.currentShotEvents.some((e) => e.type === 'ball_ball')).toBe(true);

    const tr = table.pockets.find((p) => p.id === 'pocket_TR')!;
    const engSlam = new BilliardPhysicsEngine(table, cond);
    const sx = tr.aimTargetX - 0.35;
    const sz = tr.aimTargetZ + 0.35;
    engSlam.setBalls([makeBall(1, sx, sz, table.ballDiameter, table.ballMass)]);
    const slamRes = engSlam.simulateFullShotSync(
      {
        cueBallId: 1,
        aimAzimuthRad: Math.atan2(tr.aimTargetZ - sz, tr.aimTargetX - sx),
        elevationDeg: 0,
        tipOffsetX: 0,
        tipOffsetY: 0,
        cueSpeedMs: 3.1,
      },
      cue
    );
    expect(slamRes.events.some((e) => e.type === 'pocket_hood_slam')).toBe(true);
    expect(slamRes.events.some((e) => e.type === 'ball_potted')).toBe(true);

    // (D) Compound non-circular pocket templates + deep visible slow roll-over-lip drop (ZERO premature vanish at -1.35*R!):
    const easeArcs = snkTable.arcs.filter((a) => !a.isJawKnuckle);
    const knuckleArcs = snkTable.arcs.filter((a) => a.isJawKnuckle);
    expect(easeArcs.length).toBe(12);
    expect(knuckleArcs.length).toBe(12);
    expect(easeArcs[0].radius).toBeGreaterThan(knuckleArcs[0].radius * 2.4);

    // WPA American 9ft corner throat facing is cut at official 142° (38° from rail -> |nx| = sin(38°) ≈ 0.6157)
    const wpaTable = buildTableBlueprint('american9');
    const wpaCornerFacing = wpaTable.segments.find((s) => s.id === 'throat_corner_TR_long')!;
    const cutAngleDeg = 180 - (Math.asin(Math.abs(wpaCornerFacing.nx)) * 180) / Math.PI;
    expect(cutAngleDeg).toBeCloseTo(142, 1);

    // Slow roll-in pot visibly descends deep into pocket well (< -0.10m) in recorded replayFrames with ZERO hood slam!
    const engSlowPot = new BilliardPhysicsEngine(table, cond);
    const slowX = tr.fallCenterX - 0.14;
    const slowZ = tr.fallCenterZ + 0.14;
    engSlowPot.setBalls([makeBall(1, slowX, slowZ, table.ballDiameter, table.ballMass)]);
    const slowPotRes = engSlowPot.simulateFullShotSync(
      {
        cueBallId: 1,
        aimAzimuthRad: Math.atan2(tr.fallCenterZ - slowZ, tr.fallCenterX - slowX),
        elevationDeg: 0,
        tipOffsetX: 0,
        tipOffsetY: 0,
        cueSpeedMs: 0.68,
      },
      cue,
      true
    );
    expect(slowPotRes.postBalls[0].phase).toBe('potted');
    expect(slowPotRes.events.some((e) => e.type === 'pocket_hood_slam')).toBe(false);
    const minVisibleReplayY = Math.min(
      ...engSlowPot.currentReplayFrames
        .map((f) => f.balls.find((b) => b.id === 1)!)
        .filter((b) => b.phase !== 'potted')
        .map((b) => b.y)
    );
    expect(minVisibleReplayY).toBeLessThan(-0.10);
  });

  it('21. Elevated-cue sightline is 100% horizontally centered (0.00mm left bias) and lower pitch stop never clips into 3D cue shaft', async () => {
    const THREE = await import('three');
    const { ErgonomicCameraController } = await import('../../camera/ergonomicCamera');
    const { CueRenderer } = await import('../../render/cueRenderer');
    const { DEFAULT_CAMERA_ERGONOMICS } = await import('../../core/equipment');

    const table = buildTableBlueprint('heyball');
    const R = table.ballDiameter * 0.5;
    // Cue ball frozen 2mm off head cushion -> forces ~19° cue butt elevation!
    const cb = makeBall(
      0,
      -table.playLength * 0.5 + R + 0.002,
      0.0,
      table.ballDiameter,
      table.ballMass
    );

    const fakeDom = {
      addEventListener: () => {},
      requestPointerLock: () => {},
    } as unknown as HTMLElement;
    if (typeof globalThis.window === 'undefined') {
      (globalThis as unknown as Record<string, unknown>).window = { addEventListener: () => {} };
    }
    if (typeof globalThis.document === 'undefined') {
      (globalThis as unknown as Record<string, unknown>).document = {
        addEventListener: () => {},
        pointerLockElement: null,
        body: { classList: { remove: () => {}, toggle: () => {}, add: () => {} } },
      };
    }

    const cam = new THREE.PerspectiveCamera(41, 16 / 9, 0.012, 38);
    const ctrl = new ErgonomicCameraController(
      cam,
      fakeDom,
      { ...DEFAULT_CAMERA_ERGONOMICS },
      {
        onExecuteShot: () => {},
        onChalkCue: () => {},
        onRetryLastShot: () => {},
        onCycleCueBall: () => {},
        onToggleReplay: () => {},
        onSwitchCueSlot: () => {},
        onTogglePauseMenu: () => {},
        onToggleCueArmory: () => {},
        onCycleAimAidPreset: () => {},
        onAimOrSpinChanged: () => {},
        isMenuOpen: () => false,
      }
    );

    ctrl.aimAzimuthRad = 0;
    ctrl.resetCameraToStandardStance();
    ctrl.snapOrbitNow();
    for (let i = 0; i < 15; i++) {
      ctrl.update(0.016, [cb], 0, table, true, false);
    }
    expect(ctrl.effectiveElevationDeg).toBeGreaterThan(15.0);

    // (A) Project cue ball center AND elevated cue shaft points (tip + 38cm back along shaft) to NDC:
    // Both MUST project to exact horizontal screen center NDC.x === 0.0000 (zero leftward bias!)
    const cueRenderer = new CueRenderer();
    cueRenderer.updatePose(cb.pos, R, ctrl.aimAzimuthRad, ctrl.effectiveElevationDeg, 0, 0, 0, true);
    cueRenderer.root.updateMatrixWorld(true);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();

    const cbNdc = new THREE.Vector3(cb.pos.x, cb.pos.y, cb.pos.z).project(cam);
    const shaftMidWorld = new THREE.Vector3(-0.38, 0, 0).applyMatrix4(cueRenderer.root.matrixWorld);
    const shaftMidNdc = shaftMidWorld.clone().project(cam);
    expect(Math.abs(cbNdc.x)).toBeLessThan(1e-4);
    expect(Math.abs(shaftMidNdc.x)).toBeLessThan(1e-4);

    // (B) Slam mouse downward (-5000 px) in aiming, with full topspin (+1.0) and close LMB dolly (0.34m),
    // PLUS S + LMB micro-look downward: camera eye must NEVER enter within 26mm of the 3D cue wood surface!
    for (const [elevUser, topY, dollyOff] of [
      [0, 0, 0],
      [0, 1.0, -0.36],
      [28, 0.85, -0.32],
      [52, 0, 0.45],
    ] as const) {
      ctrl.userElevationDeg = elevUser;
      ctrl.tipOffsetY = topY;
      ctrl.stanceDistanceOffsetM = dollyOff;
      ctrl.orbitPitchDeg = -50; // Try to force eye below shaft
      ctrl.beginManualStroke();
      ctrl.isLmbHeld = true;
      ctrl.isHeadMicroLooking = true;
      ctrl.handleMouseDelta(0, -4000);
      ctrl.isLmbHeld = false;
      ctrl.isHeadMicroLooking = false;
      ctrl.isStrokingMode = false;
      ctrl.snapOrbitNow();
      for (let k = 0; k < 8; k++) {
        ctrl.update(0.016, [cb], 0, table, true, false);
      }

      const eRad = (ctrl.effectiveElevationDeg * Math.PI) / 180;
      const dCue = new THREE.Vector3(Math.cos(eRad), -Math.sin(eRad), 0);
      const uCue = new THREE.Vector3(Math.sin(eRad), Math.cos(eRad), 0);
      const b = Math.min(1, Math.max(-1, topY)) * 0.8 * R;
      const c = Math.sqrt(Math.max(0.05 * R * R, R * R - b * b));
      const pTip = new THREE.Vector3(cb.pos.x, cb.pos.y, cb.pos.z)
        .addScaledVector(uCue, b)
        .addScaledVector(dCue, -(c + 0.003));
      const rel = cam.position.clone().sub(pTip);
      const s = Math.max(0, Math.min(1.5, -rel.dot(dCue)));
      const q = pTip.clone().addScaledVector(dCue, -s);
      const distToAxis = cam.position.distanceTo(q);
      const outerWoodR = 0.0072 + 0.0092 * Math.min(1, s / 1.45);
      const clearAirAboveWoodM = distToAxis - outerWoodR;
      expect(clearAirAboveWoodM).toBeGreaterThanOrEqual(0.025);
    }
  });

  it('22. Spinless cushion rebound angle shortening ("碰库反射角削减"): single-bank < 45°, harder banks shorten steeper, and 3-rail zig-zag attenuates progressively', () => {
    const table = buildTableBlueprint('carom3'); // Pocketless rails isolate pure cushion rebound geometry cleanly
    const cond = { ...getDefaultTableConditions('heyball') };
    const cue = getDefaultCueForDiscipline('heyball');

    // Measure settled post-bounce travel angle from top cushion normal (inward normal = (0, 0, +1))
    const measureBankAngleDeg = (cueSpeedMs: number): number => {
      const eng = new BilliardPhysicsEngine(table, cond);
      const cb = makeBall(0, -0.45, -table.playWidth * 0.5 + 0.48, table.ballDiameter, table.ballMass);
      eng.setBalls([cb]);
      // Aim at 45° toward top cushion (-Z, +X -> azimuth = -45° = -PI/4)
      eng.executeStrike(
        {
          cueBallId: 0,
          aimAzimuthRad: -Math.PI * 0.25,
          elevationDeg: 0,
          tipOffsetX: 0,
          tipOffsetY: 0,
          cueSpeedMs,
        },
        cue
      );
      let bounced = false;
      let postBounceTime = 0;
      for (let step = 0; step < 600 && eng.isRunning(); step++) {
        const evs = eng.stepRealtime(0.005);
        if (evs.some((e) => e.type === 'ball_cushion')) {
          bounced = true;
        }
        if (bounced) {
          postBounceTime += 0.005;
          // Sample settled rolling direction 0.22s after cushion rebound (before hitting next rail)
          if (postBounceTime >= 0.22 && eng.balls[0].vel.z > 0.05) {
            return (Math.atan2(eng.balls[0].vel.x, eng.balls[0].vel.z) * 180) / Math.PI;
          }
        }
      }
      return 45;
    };

    const softAngle = measureBankAngleDeg(1.35);
    const hardAngle = measureBankAngleDeg(3.95);
    expect(softAngle).toBeLessThan(44.6);
    expect(hardAngle).toBeLessThan(softAngle - 1.2);

    // Multi-rail zig-zag across parallel top & bottom long rails (`1库 -> 2库 -> 3库`, zero initial sidespin):
    // Reflection angle from normal must progressively attenuate on each successive rail!
    const engMulti = new BilliardPhysicsEngine(table, cond);
    const cbM = makeBall(0, -1.38, -0.52, table.ballDiameter, table.ballMass);
    engMulti.setBalls([cbM]);
    engMulti.executeStrike(
      {
        cueBallId: 0,
        aimAzimuthRad: (-42 * Math.PI) / 180, // 48° incidence angle from long-rail normal (3 pure long-rail bounces before +hx!)
        elevationDeg: 0,
        tipOffsetX: 0,
        tipOffsetY: 0,
        cueSpeedMs: 3.65,
      },
      cue
    );

    const railAngles: number[] = [];
    const R = table.ballDiameter * 0.5;
    for (let step = 0; step < 1600 && engMulti.isRunning() && railAngles.length < 3; step++) {
      const evs = engMulti.stepRealtime(0.004);
      const hitShortRail = evs.some(
        (e) => e.type === 'ball_cushion' && (e.cushionBankIndex === 0 || e.cushionBankIndex === 2)
      );
      if (hitShortRail) break;
      const hitLongRail = evs.some(
        (e) => e.type === 'ball_cushion' && (e.cushionBankIndex === 1 || e.cushionBankIndex === 3)
      );
      if (hitLongRail) {
        const b = engMulti.balls[0];
        // Asymptotic post-sliding pure-roll velocity vector on cloth: v_roll = (5*v - 2*v_slip)/7
        const vrx = (5 * b.vel.x - 2 * R * b.angVel.z) / 7;
        const vrz = (5 * b.vel.z + 2 * R * b.angVel.x) / 7;
        railAngles.push((Math.atan2(Math.abs(vrx), Math.abs(vrz)) * 180) / Math.PI);
      }
    }
    expect(railAngles.length).toBe(3);
    // Rail 1 shortens below 48° incoming; Rail 2 bites sharply with rail-1-induced check spin;
    // Rail 3 stays > 8° steeper than Rail 1 (both odd & even rail envelopes attenuate strictly toward normal!)
    expect(railAngles[0]).toBeLessThan(44.0);
    expect(railAngles[0]).toBeGreaterThan(32.0);
    expect(railAngles[1]).toBeLessThan(railAngles[0] - 3.5);
    expect(railAngles[2]).toBeLessThan(railAngles[0] - 2.5);
    expect(railAngles[2]).toBeGreaterThan(16.0);
  });

  it('23. Stribeck speed-dependent Collision-Induced Throw (CIT) & outside gearing English throw cancellation', () => {
    const table = buildTableBlueprint('heyball');
    const cond = getDefaultTableConditions('heyball');
    const D = table.ballDiameter;
    const R = D * 0.5;

    // Exact 30° half-ball stun cut (`dz = 0.5 * D` -> ideal line-of-centers object-ball angle = +30.0°)
    const measurePureStunThrowDeg = (impactSpeedMs: number, sideSpinRadPerSec = 0): number => {
      const eng = new BilliardPhysicsEngine(table, cond);
      const cb = makeBall(0, -(Math.sqrt(0.75) * D + 0.008), 0, D, table.ballMass);
      const ob = makeBall(1, 0, 0.5 * D, D, table.ballMass);
      cb.phase = 'sliding';
      cb.vel = { x: impactSpeedMs, y: 0, z: 0 };
      cb.angVel = { x: 0, y: sideSpinRadPerSec, z: 0 };
      eng.setBalls([cb, ob]);
      (eng as unknown as { isSimulatingShot: boolean }).isSimulatingShot = true;
      for (let i = 0; i < 60 && eng.isRunning(); i++) {
        const evs = eng.stepRealtime(0.001);
        if (evs.some((e) => e.type === 'ball_ball')) {
          const obVel = eng.balls[1].vel;
          const actualDeg = (Math.atan2(obVel.z, obVel.x) * 180) / Math.PI;
          return 30.0 - actualDeg;
        }
      }
      return 0;
    };

    const slowThrowDeg = measurePureStunThrowDeg(0.65, 0);
    const fastThrowDeg = measurePureStunThrowDeg(3.85, 0);
    // Outside gearing English: at 30° cut toward +Z, normal = (cos30, 0, sin30), rA = R*normal;
    // gearing spin requires zero tangential slip: omega_y = +(v * sin30) / R (or opposite sign per right-hand rule)
    // Check (omega x rA) along tangent (-sin30, 0, cos30): omega_y * rA_z * (-sin30) - omega_y * rA_x * cos30 = -omega_y * R
    // Since relVel = vB - vA = (-v, 0, 0), relVel · tangent = +v * sin30; to cancel relVel + (-vA_rot) -> omega_y = -(v * sin30) / R?
    // Let's test exact gearing sign (-0.65 * 0.5 / R):
    const gearingOmegaY = (0.65 * Math.sin(Math.PI / 6)) / R;
    const gearingThrowDeg = Math.min(
      Math.abs(measurePureStunThrowDeg(0.65, gearingOmegaY)),
      Math.abs(measurePureStunThrowDeg(0.65, -gearingOmegaY))
    );

    expect(slowThrowDeg).toBeGreaterThan(3.2);
    expect(slowThrowDeg).toBeLessThan(6.5);
    expect(slowThrowDeg).toBeGreaterThan(fastThrowDeg + 1.2);
    expect(gearingThrowDeg).toBeLessThan(0.45);
  });

  it('24. 16kHz two-layer viscoelastic cushion ODE attenuates shallow grazing angles (5°–12°) and keeps C0-continuous jaw compliance', async () => {
    const { findCushionContacts } = await import('../cushions');
    const caromTable = buildTableBlueprint('carom3');
    const cond = getDefaultTableConditions('heyball');
    const cue = getDefaultCueForDiscipline('heyball');

    const measureGrazingOutDeg = (inDeg: number): number => {
      const eng = new BilliardPhysicsEngine(caromTable, cond);
      eng.setBalls([
        makeBall(0, -0.75, -caromTable.playWidth * 0.5 + 0.14, caromTable.ballDiameter, caromTable.ballMass),
      ]);
      eng.executeStrike(
        {
          cueBallId: 0,
          aimAzimuthRad: (-inDeg * Math.PI) / 180,
          elevationDeg: 0,
          tipOffsetX: 0,
          tipOffsetY: 0,
          cueSpeedMs: 1.85,
        },
        cue
      );
      let bounced = false;
      let post = 0;
      for (let i = 0; i < 800 && eng.isRunning(); i++) {
        const evs = eng.stepRealtime(0.004);
        if (evs.some((e) => e.type === 'ball_cushion')) bounced = true;
        if (bounced) {
          post += 0.004;
          if (post >= 0.08 && eng.balls[0].vel.z > 0.01) {
            return (Math.atan2(eng.balls[0].vel.z, eng.balls[0].vel.x) * 180) / Math.PI;
          }
        }
      }
      return inDeg;
    };

    const out5 = measureGrazingOutDeg(5);
    const out8 = measureGrazingOutDeg(8);
    const out12 = measureGrazingOutDeg(12);
    expect(out5).toBeLessThan(5 * 0.65);
    expect(out8).toBeLessThan(8 * 0.65);
    expect(out12).toBeLessThan(12 * 0.86);

    // Verify continuous spatial stiffness kappa across straight rail -> ease_corner_TR_long -> arc_corner_TR_long
    const heyTable = buildTableBlueprint('heyball');
    const R = heyTable.ballDiameter * 0.5;
    const bank2 = heyTable.segments.find((s) => s.id === 'bank_2_tr')!;
    const cStraight = findCushionContacts(bank2.bx - 0.005, -heyTable.playWidth * 0.5 + R * 0.92, R, heyTable)[0];
    const cEaseStart = findCushionContacts(bank2.bx + 0.002, -heyTable.playWidth * 0.5 + R * 0.92, R, heyTable)[0];
    expect(cStraight.kappa).toBeCloseTo(1.0, 2);
    expect(cEaseStart.kappa).toBeGreaterThan(0.98);
  });

  it('25. Unified leather cue strike audio never switches to phenolic break pool on high-power shots', async () => {
    const { BilliardAcousticSynth } = await import('../../audio/acousticSynth');
    const synth = new BilliardAcousticSynth();
    const triggeredKeys: string[] = [];
    (synth as unknown as { triggerBuffer: (key: string) => void }).triggerBuffer = (key: string) => {
      triggeredKeys.push(key);
    };

    const triggerTip = (
      synth as unknown as {
        triggerCueTipSample: (
          spd: number,
          hard: 'supersoft' | 'soft' | 'medium' | 'hard' | 'phenolic',
          pan: number,
          atten: number,
          delay: number
        ) => void;
      }
    ).triggerCueTipSample.bind(synth);

    for (const hard of ['supersoft', 'soft', 'medium', 'hard'] as const) {
      for (const spd of [0.45, 1.5, 3.2, 4.8, 6.5]) {
        triggerTip(spd, hard, 0, 1.0, 0);
      }
    }
    expect(triggeredKeys.every((k) => k.startsWith('cue_v'))).toBe(true);
    expect(triggeredKeys.some((k) => k.startsWith('cue_break'))).toBe(false);

    triggeredKeys.length = 0;
    triggerTip(5.8, 'phenolic', 0, 1.0, 0);
    expect(triggeredKeys[0].startsWith('cue_break')).toBe(true);
  });

  it('26. Damped camera state machine has zero post-stop transition drift (< 0.02°), smooth Z-zoom, and smooth obstacle elevation settle', async () => {
    const THREE = await import('three');
    const { ErgonomicCameraController } = await import('../../camera/ergonomicCamera');
    const { DEFAULT_CAMERA_ERGONOMICS } = await import('../../core/equipment');

    const table = buildTableBlueprint('heyball');
    const R = table.ballDiameter * 0.5;
    const cb = makeBall(0, 0, 0, table.ballDiameter, table.ballMass);
    const rearOb = makeBall(1, -R * 2.2, 0, table.ballDiameter, table.ballMass);

    const fakeDom = {
      addEventListener: () => {},
      requestPointerLock: () => {},
    } as unknown as HTMLElement;
    const cam = new THREE.PerspectiveCamera(41, 16 / 9, 0.012, 38);
    const ctrl = new ErgonomicCameraController(cam, fakeDom, { ...DEFAULT_CAMERA_ERGONOMICS }, {
      onExecuteShot: () => {},
      onChalkCue: () => {},
      onRetryLastShot: () => {},
      onCycleCueBall: () => {},
      onToggleReplay: () => {},
      onSwitchCueSlot: () => {},
      onTogglePauseMenu: () => {},
      onToggleCueArmory: () => {},
      onCycleAimAidPreset: () => {},
      onAimOrSpinChanged: () => {},
      isMenuOpen: () => false,
    });

    // (A) Post-shot transition mouse takeover: zero coasting drift after mouse stops!
    cam.position.set(-0.9, 0.45, 0.2);
    cam.lookAt(0, R, 0);
    ctrl.beginPostShotCameraGlide([cb], 0, 1.15, true);
    ctrl.update(0.016, [cb], 0, table, true, false);
    ctrl.handleMouseDelta(42, 0);
    ctrl.handleMouseDelta(38, 0);
    const azRightAtMouseStop = ctrl.aimAzimuthRad;
    for (let i = 0; i < 16; i++) {
      ctrl.update(0.016, [cb], 0, table, true, false);
    }
    const postStopDriftDeg = (Math.abs(ctrl.aimAzimuthRad - azRightAtMouseStop) * 180) / Math.PI;
    expect(postStopDriftDeg).toBeLessThan(0.02);

    // (B) Smooth Z-zoom interpolation (no 1-frame 20° snap!)
    ctrl.snapOrbitNow();
    ctrl.update(0.016, [cb], 0, table, true, false);
    const baseFov = cam.fov;
    ctrl.zoomFovOffsetDeg = -20;
    ctrl.update(0.016, [cb], 0, table, true, false);
    const firstFrameDrop = baseFov - cam.fov;
    expect(firstFrameDrop).toBeGreaterThan(2.0);
    expect(firstFrameDrop).toBeLessThan(9.0);

    // (C) Smooth elevation settle when sweeping off rear obstacle ball (no 1-frame >15° drop!)
    ctrl.aimAzimuthRad = 0; // Rear ball directly behind cue ball -> elevated cue
    ctrl.update(0.016, [cb, rearOb], 0, table, true, false);
    ctrl.snapOrbitNow();
    const highElev = ctrl.effectiveElevationDeg;
    expect(highElev).toBeGreaterThan(15.0);
    ctrl.aimAzimuthRad = Math.PI * 0.5; // Rotate 90° clear of rear ball
    ctrl.update(0.016, [cb, rearOb], 0, table, true, false);
    expect(ctrl.effectiveElevationDeg).toBeGreaterThan(highElev * 0.55);
    expect(ctrl.effectiveElevationDeg).toBeLessThan(highElev - 1.5);
  });

  it('27. 8-Ball scoreboard renders neutral unassigned rack before group claim and official tournament target callouts after', async () => {
    const { CueSportRuleEngine } = await import('../../rules/ruleEngine');
    const { getDefaultRulesForDiscipline } = await import('../../core/equipment');
    const { createRoomForDiscipline } = await import('../../core/room');
    const { StudioHUDController } = await import('../../ui/hudController');

    const table = buildTableBlueprint('heyball');
    const room = createRoomForDiscipline({
      roomId: 't_hey',
      roomName: '中八测试',
      discipline: 'heyball',
      ruleMode: 'official_match',
    });
    const rules = new CueSportRuleEngine('heyball', 'solo_match', getDefaultRulesForDiscipline('heyball'), table);
    const balls = rules.startNewFrame(0);

    const buildHTML = (
      StudioHUDController.prototype as unknown as {
        buildTopCenterScoreboardHTML: (
          rm: typeof room,
          rl: typeof rules,
          bs: typeof balls,
          disc: 'heyball' | 'american8',
          md: 'solo_match'
        ) => string;
      }
    ).buildTopCenterScoreboardHTML;

    // 1. Opening break & open-table unassigned state: neutral rack, NO left/right player-bound groups!
    const breakHtml = buildHTML(room, rules, balls, 'heyball', 'solo_match');
    expect(breakHtml).toContain('sp-balls-bar unassigned');
    expect(breakHtml).toContain('sp-neutral-rack');
    expect(breakHtml).toContain('开球 · 未分球');
    expect(breakHtml).not.toContain('sp-ball-group left');

    rules.isBreakShot = false;
    const openHtml = buildHTML(room, rules, balls, 'heyball', 'solo_match');
    expect(openHtml).toContain('未分球 · 可打全色小号 (1-7) 或 花色大号 (9-15)');
    expect(openHtml).toContain('sp-neutral-rack');

    // 2. Claimed groups: Alice claims Stripes (9-15), Bob gets Solids (1-7)
    rules.poolOpenTable = false;
    rules.playerGroups = ['stripes', 'solids'];
    rules.currentPlayer = 0;
    const assignedHeyHtml = buildHTML(room, rules, balls, 'heyball', 'solo_match');
    expect(assignedHeyHtml).not.toContain('sp-neutral-rack');
    expect(assignedHeyHtml).toContain('sp-ball-group left shooter-group');
    expect(assignedHeyHtml).toContain('目标：花色·大号 (9-15)');

    // 3. American 8-Ball official terminology for Bob on Solids ("纯色·小号 (1-7)")
    rules.currentPlayer = 1;
    const assignedAm8Html = buildHTML(room, rules, balls, 'american8', 'solo_match');
    expect(assignedAm8Html).toContain('目标：纯色·小号 (1-7)');
  });

  it('28. Single-ball power collisions never trigger multi-ball rack-break pool, and all 16 cue WAVs carry crisp >=180ms overhead room pickup with zero-hiss roll loop', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { BilliardAcousticSynth } = await import('../../audio/acousticSynth');

    // (A) 1-on-1 or 2-ball power shots stay strictly on two-ball phenolic 'v5', never 'break'
    expect(BilliardAcousticSynth.selectBallImpactTier(4.5, 1)).toBe('v5');
    expect(BilliardAcousticSynth.selectBallImpactTier(6.8, 2)).toBe('v5');
    // Actual >= 3-ball rack scatter triggers 'break'
    expect(BilliardAcousticSynth.selectBallImpactTier(2.4, 3)).toBe('break');
    expect(BilliardAcousticSynth.selectBallImpactTier(5.2, 6)).toBe('break');

    // (B) Inspect PCM WAV headers & samples of all 16 cue_*.wav + cloth_roll_loop.wav
    const audioDir = path.resolve(process.cwd(), 'public/assets/audio');
    const readPcm16Mono = (wavPath: string): { sr: number; samples: Float64Array } => {
      const buf = fs.readFileSync(wavPath);
      const sr = buf.readUInt32LE(24);
      let offset = 12;
      while (offset + 8 <= buf.length) {
        const id = buf.toString('ascii', offset, offset + 4);
        const sz = buf.readUInt32LE(offset + 4);
        if (id === 'data') {
          const count = Math.floor(sz / 2);
          const out = new Float64Array(count);
          for (let i = 0; i < count; i++) {
            out[i] = buf.readInt16LE(offset + 8 + i * 2) / 32768.0;
          }
          return { sr, samples: out };
        }
        offset += 8 + sz + (sz % 2);
      }
      throw new Error(`Missing data chunk in ${wavPath}`);
    };

    const cueNames = BilliardAcousticSynth.SAMPLE_MANIFEST.filter((n) => n.startsWith('cue_'));
    expect(cueNames.length).toBe(16);
    for (const name of cueNames) {
      const { sr, samples } = readPcm16Mono(path.join(audioDir, `${name}.wav`));
      expect(sr).toBe(48000);
      const durMs = (samples.length / sr) * 1000;
      expect(durMs).toBeGreaterThanOrEqual(185);
      // First-difference high-frequency energy check on initial 40ms transient: rejects dull muffled thuds!
      const n40 = Math.min(samples.length, Math.floor(0.04 * sr));
      let eTot = 0;
      let eDiff = 0;
      for (let i = 1; i < n40; i++) {
        eTot += samples[i] * samples[i];
        const d = samples[i] - samples[i - 1];
        eDiff += d * d;
      }
      // First-difference high-frequency energy check on initial 40ms transient:
      // 0.065..0.14 for crisp ~2kHz+ overhead-miked cue strikes vs ~0.007 for dull wet-carpet thuds!
      expect(eDiff / (eTot + 1e-12)).toBeGreaterThan(0.05);
    }

    // (C) cloth_roll_loop.wav must have near-zero high-frequency difference energy (no wind/vacuum hiss)
    const roll = readPcm16Mono(path.join(audioDir, 'cloth_roll_loop.wav'));
    let rollDiffRms = 0;
    for (let i = 1; i < roll.samples.length; i++) {
      const d = roll.samples[i] - roll.samples[i - 1];
      rollDiffRms += d * d;
    }
    rollDiffRms = Math.sqrt(rollDiffRms / Math.max(1, roll.samples.length - 1));
    expect(rollDiffRms).toBeLessThan(0.0012);
  });

  it('29. Snooker pink-spot & straight high-power middle-pocket shots never fly off-table, pocket slam threshold requires >=2.45 m/s, and ball/pocket WAVs have dry zero-echo decay', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { BilliardAcousticSynth } = await import('../../audio/acousticSynth');

    const table = buildTableBlueprint('snooker15');
    const cond = getDefaultTableConditions('snooker15');
    const cue = getDefaultCueForDiscipline('snooker15');
    const R = table.ballDiameter * 0.5;
    const hx = table.playLength * 0.5;
    const hz = table.playWidth * 0.5;

    // (A) Exact Snooker Pink-Spot -> Middle-Pocket high-power cuts & straight-in power shots: 0 off-table flyouts!
    for (const pinkPos of [
      { x: hx * 0.5, z: 0 },
      { x: 0, z: 0.42 },
    ]) {
      for (const aimBiasX of [-0.032, -0.018, 0, 0.018, 0.032]) {
        for (const cueSpd of [5.5, 8.5]) {
          const eng = new BilliardPhysicsEngine(table, cond);
          const tx = aimBiasX - pinkPos.x;
          const tz = hz - pinkPos.z;
          const L = Math.hypot(tx, tz);
          const ux = tx / L;
          const uz = tz / L;
          const ghostX = pinkPos.x - ux * 2 * R;
          const ghostZ = pinkPos.z - uz * 2 * R;
          const cbX = ghostX - ux * 0.32;
          const cbZ = ghostZ - uz * 0.32;
          const az = Math.atan2(ghostZ - cbZ, ghostX - cbX);

          eng.setBalls([
            makeBall(0, cbX, cbZ, table.ballDiameter, table.ballMass),
            makeBall(6, pinkPos.x, pinkPos.z, table.ballDiameter, table.ballMass),
          ]);
          const res = eng.simulateFullShotSync(
            {
              cueBallId: 0,
              aimAzimuthRad: az,
              elevationDeg: 1.8,
              tipOffsetX: 0,
              tipOffsetY: 0,
              cueSpeedMs: cueSpd,
            },
            cue,
            false,
            4.0
          );
          const pink = res.postBalls[1];
          expect(pink.phase).not.toBe('off_table');
          expect(res.events.some((e) => e.ballA === 6 && e.type === 'ball_off_table')).toBe(false);
          if (pinkPos.x === 0 && aimBiasX === 0) {
            expect(pink.phase).toBe('potted');
            expect(res.events.some((e) => e.ballA === 6 && e.type === 'pocket_hood_slam')).toBe(true);
          }
        }
      }
    }

    // Gentle/medium 1.25 m/s straight middle-pocket pot must NOT emit loud `pocket_hood_slam`!
    const softEng = new BilliardPhysicsEngine(table, cond);
    const softPink = makeBall(6, 0, hz - 0.14, table.ballDiameter, table.ballMass);
    softPink.phase = 'rolling';
    softPink.vel = { x: 0, y: 0, z: 1.25 };
    softEng.setBalls([softPink]);
    (softEng as unknown as { isSimulatingShot: boolean }).isSimulatingShot = true;
    for (let i = 0; i < 600 && softEng.isRunning(); i++) {
      softEng.stepRealtime(0.004);
    }
    expect(softEng.balls[0].phase).toBe('potted');
    expect(softEng.currentShotEvents.some((e) => e.type === 'pocket_hood_slam')).toBe(false);

    // (B) Acoustic pocket-pot tier calibration & dry E98 tightness check on ball_v1..v5 + pocket_slam_1..3
    expect(BilliardAcousticSynth.selectPocketPotTier(0.65)).toBe('soft');
    expect(BilliardAcousticSynth.selectPocketPotTier(1.45)).toBe('med');
    expect(BilliardAcousticSynth.selectPocketPotTier(2.40)).toBe('med');
    expect(BilliardAcousticSynth.selectPocketPotTier(3.15)).toBe('slam');

    const audioDir = path.resolve(process.cwd(), 'public/assets/audio');
    const measureE98Ms = (wavName: string): number => {
      const buf = fs.readFileSync(path.join(audioDir, `${wavName}.wav`));
      const sr = buf.readUInt32LE(24);
      let offset = 12;
      while (offset + 8 <= buf.length) {
        const id = buf.toString('ascii', offset, offset + 4);
        const sz = buf.readUInt32LE(offset + 4);
        if (id === 'data') {
          const n = Math.floor(sz / 2);
          const cum = new Float64Array(n);
          let sum = 0;
          for (let i = 0; i < n; i++) {
            const v = buf.readInt16LE(offset + 8 + i * 2) / 32768.0;
            sum += v * v;
            cum[i] = sum;
          }
          const target = sum * 0.98;
          let idx = 0;
          while (idx < n && cum[idx] < target) idx++;
          return (idx / sr) * 1000;
        }
        offset += 8 + sz + (sz % 2);
      }
      return 999;
    };

    for (let t = 1; t <= 5; t++) {
      for (let k = 1; k <= 4; k++) {
        expect(measureE98Ms(`ball_v${t}_${k}`)).toBeLessThan(26.0);
      }
    }
    for (let k = 1; k <= 3; k++) {
      expect(measureE98Ms(`pocket_slam_${k}`)).toBeLessThan(22.0);
    }
  });
});
