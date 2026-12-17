import { describe, expect, it } from 'vitest';
import { TacticalBilliardAI } from '../../ai/tacticalAI';
import {
  getDefaultCueForDiscipline,
  getDefaultRulesForDiscipline,
  getDefaultTableConditions,
} from '../../core/equipment';
import { buildTableBlueprint } from '../../core/tables';
import { DisciplineId, PhysicsEvent } from '../../core/types';
import { BilliardPhysicsEngine, cloneBalls } from '../../physics/engine';
import { buildOpeningRack, getSnookerColorSpots } from '../rackBuilder';
import { CueSportRuleEngine } from '../ruleEngine';

describe('PureCue Multi-Discipline Rule Engines & Tactical AI', () => {
  it('1. Official racks build valid collision-free ball sets across all 8 disciplines', () => {
    const disciplines: DisciplineId[] = [
      'heyball',
      'american8',
      'american9',
      'snooker15',
      'snooker6',
      'pyramid',
      'carom3',
      'carom1',
    ];

    for (const d of disciplines) {
      const table = buildTableBlueprint(d);
      const balls = buildOpeningRack(d, table);
      expect(balls.length).toBeGreaterThanOrEqual(3);

      // Verify zero severe sphere overlap in opening rack
      for (let i = 0; i < balls.length; i++) {
        for (let j = i + 1; j < balls.length; j++) {
          const dist = Math.hypot(
            balls[i].pos.x - balls[j].pos.x,
            balls[i].pos.z - balls[j].pos.z
          );
          expect(dist).toBeGreaterThanOrEqual(table.ballDiameter * 0.995);
        }
      }
    }
  });

  it('2. WPBSA Snooker enforces God-Bless-You spots, Red -> Color alternation, respotting, and 4-7pt fouls', () => {
    const table = buildTableBlueprint('snooker15');
    const spots = getSnookerColorSpots(table);
    // Green (-Z), Brown (0), Yellow (+Z)
    expect(spots[23].z).toBeLessThan(0);
    expect(spots[24].z).toBe(0);
    expect(spots[22].z).toBeGreaterThan(0);

    const rules = new CueSportRuleEngine(
      'snooker15',
      'hotseat_2p',
      getDefaultRulesForDiscipline('snooker15'),
      table
    );
    const preBalls = rules.startNewFrame(0);
    const postBalls = cloneBalls(preBalls);

    // Legally hit Red 1 and pot Red 1 into corner pocket
    postBalls.find((b) => b.id === 1)!.phase = 'potted';
    const evRed: PhysicsEvent[] = [
      { time: 0.2, type: 'ball_ball', ballA: 0, ballB: 1, impulseSpeed: 2, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.7, type: 'ball_potted', ballA: 1, pocketIndex: 2, impulseSpeed: 1, pos: { x: 0, y: 0, z: 0 } },
    ];
    const out1 = rules.evaluateCompletedShot(preBalls, postBalls, evRed);
    expect(out1.isFoul).toBe(false);
    expect(out1.pointsAwarded).toBe(1);
    expect(out1.turnContinues).toBe(true);
    expect(rules.snookerOnRed).toBe(false);

    // Next shot: nominate Black (27), hit & pot Black -> +7 points, Black automatically respotted!
    rules.nominatedColorId = 27;
    const preColor = cloneBalls(postBalls);
    postBalls.find((b) => b.id === 27)!.phase = 'potted';
    const evBlack: PhysicsEvent[] = [
      { time: 0.2, type: 'ball_ball', ballA: 0, ballB: 27, impulseSpeed: 2, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.6, type: 'ball_potted', ballA: 27, pocketIndex: 5, impulseSpeed: 1.5, pos: { x: 0, y: 0, z: 0 } },
    ];
    const out2 = rules.evaluateCompletedShot(preColor, postBalls, evBlack);
    expect(out2.isFoul).toBe(false);
    expect(out2.pointsAwarded).toBe(7);
    expect(rules.scores[0]).toBe(8);
    expect(rules.currentBreak).toBe(8);
    expect(postBalls.find((b) => b.id === 27)!.phase).toBe('stationary'); // Respotted!
    expect(rules.snookerOnRed).toBe(true);

    // Foul test: hit Pink (6 pts) while on Red -> 6 foul points awarded to Player 2!
    const preFoul = cloneBalls(postBalls);
    const evFoul: PhysicsEvent[] = [
      { time: 0.2, type: 'ball_ball', ballA: 0, ballB: 26, impulseSpeed: 1.5, pos: { x: 0, y: 0, z: 0 } },
    ];
    const outFoul = rules.evaluateCompletedShot(preFoul, postBalls, evFoul);
    expect(outFoul.isFoul).toBe(true);
    expect(outFoul.foulPointsToOpponent).toBe(6);
    expect(rules.scores[1]).toBe(6);
    expect(rules.currentPlayer).toBe(1);
  });

  it('3. UMB 3-Cushion Carom distinguishes <3 cushions miss vs >=3 cushions valid carom', () => {
    const table = buildTableBlueprint('carom3');
    const rules = new CueSportRuleEngine(
      'carom3',
      'hotseat_2p',
      getDefaultRulesForDiscipline('carom3'),
      table
    );
    const balls = rules.startNewFrame(0);

    // Only 2 cushions before 2nd object ball -> no score, turn switches to Player 2 (cue ball 1)
    const missEvents: PhysicsEvent[] = [
      { time: 0.1, type: 'ball_ball', ballA: 0, ballB: 2, impulseSpeed: 2, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.3, type: 'ball_cushion', ballA: 0, cushionBankIndex: 1, impulseSpeed: 1.5, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.6, type: 'ball_cushion', ballA: 0, cushionBankIndex: 2, impulseSpeed: 1.2, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.9, type: 'ball_ball', ballA: 0, ballB: 1, impulseSpeed: 1.0, pos: { x: 0, y: 0, z: 0 } },
    ];
    const outMiss = rules.evaluateCompletedShot(balls, balls, missEvents);
    expect(outMiss.pointsAwarded).toBe(0);
    expect(outMiss.turnContinues).toBe(false);
    expect(rules.currentPlayer).toBe(1);
    expect(rules.activeCueBallId).toBe(1);

    // Player 2 (cue ball 1) hits 1 cushion -> Red(2) -> 2 cushions -> White(0) = 3 cushions before 2nd ball -> +1 point!
    const scoreEvents: PhysicsEvent[] = [
      { time: 0.2, type: 'ball_cushion', ballA: 1, cushionBankIndex: 1, impulseSpeed: 2, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.4, type: 'ball_ball', ballA: 1, ballB: 2, impulseSpeed: 1.8, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.7, type: 'ball_cushion', ballA: 1, cushionBankIndex: 2, impulseSpeed: 1.5, pos: { x: 0, y: 0, z: 0 } },
      { time: 1.0, type: 'ball_cushion', ballA: 1, cushionBankIndex: 3, impulseSpeed: 1.2, pos: { x: 0, y: 0, z: 0 } },
      { time: 1.3, type: 'ball_ball', ballA: 1, ballB: 0, impulseSpeed: 0.8, pos: { x: 0, y: 0, z: 0 } },
    ];
    const outScore = rules.evaluateCompletedShot(balls, balls, scoreEvents);
    expect(outScore.pointsAwarded).toBe(1);
    expect(outScore.turnContinues).toBe(true);
    expect(rules.scores[1]).toBe(1);
  });

  it('4. Russian Free Pyramid awards point on legal Svoyak (own striker ball potted off object ball)', () => {
    const table = buildTableBlueprint('pyramid');
    const rules = new CueSportRuleEngine(
      'pyramid',
      'hotseat_2p',
      getDefaultRulesForDiscipline('pyramid'),
      table
    );
    const pre = rules.startNewFrame(0);
    rules.isBreakShot = false;
    rules.activeCueBallId = 5; // Free pyramid: player chose ball #5 as striker!

    const post = cloneBalls(pre);
    post.find((b) => b.id === 5)!.phase = 'potted';

    const events: PhysicsEvent[] = [
      { time: 0.2, type: 'ball_ball', ballA: 5, ballB: 12, impulseSpeed: 2.2, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.6, type: 'ball_potted', ballA: 5, pocketIndex: 2, impulseSpeed: 1.4, pos: { x: 0, y: 0, z: 0 } },
    ];
    const out = rules.evaluateCompletedShot(pre, post, events);
    expect(out.isFoul).toBe(false);
    expect(out.pointsAwarded).toBe(1);
    expect(out.turnContinues).toBe(true);
    expect(rules.scores[0]).toBe(1);
  });

  it('5. Tactical AI plans and executes a real winning pot via 2000Hz physics rollout', () => {
    const table = buildTableBlueprint('heyball');
    const cond = getDefaultTableConditions('heyball');
    const cue = getDefaultCueForDiscipline('heyball');
    const rules = new CueSportRuleEngine(
      'heyball',
      'vs_ai',
      getDefaultRulesForDiscipline('heyball'),
      table
    );
    const allBalls = rules.startNewFrame(1);
    rules.isBreakShot = false;
    rules.ballInHand = false;

    // Keep only cue ball (0) and 8-ball placed right in front of top-right corner pocket!
    const balls = allBalls.filter((b) => b.id === 0 || b.id === 8);
    rules.poolOpenTable = false;
    rules.playerGroups = ['solids', 'stripes'];

    balls[0].pos = { x: 0.35, y: balls[0].radius, z: -0.15 };
    balls[1].pos = { x: 0.92, y: balls[1].radius, z: -0.44 };

    const plan = TacticalBilliardAI.planShot(balls, rules, table, cond, cue, 'master');
    const engine = new BilliardPhysicsEngine(table, cond);
    engine.setBalls(balls);
    const res = engine.simulateFullShotSync(plan.strike, cue);

    expect(res.postBalls.find((b) => b.id === 8)!.phase).toBe('potted');
    expect(res.postBalls.find((b) => b.id === 0)!.phase).toBe('stationary');
  });
});
