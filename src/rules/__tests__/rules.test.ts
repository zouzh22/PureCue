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

  it('6. Default solo_match enforces full 8-ball rules (group assignment, jaw-knuckle legal rail, wrong-group foul & undo snapshot)', () => {
    const table = buildTableBlueprint('heyball');
    const rules = new CueSportRuleEngine(
      'heyball',
      'solo_match',
      getDefaultRulesForDiscipline('heyball'),
      table
    );
    const preBreak = rules.startNewFrame(0);
    rules.isBreakShot = false; // Post-break open table

    const snapBefore = rules.captureSnapshot();

    // Player 1 legally hits & pots Solid #1 -> establishes Solids for P1, Stripes for P2!
    const post1 = cloneBalls(preBreak);
    post1.find((b) => b.id === 1)!.phase = 'potted';
    const out1 = rules.evaluateCompletedShot(preBreak, post1, [
      { time: 0.1, type: 'ball_ball', ballA: 0, ballB: 1, impulseSpeed: 2, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.4, type: 'ball_potted', ballA: 1, pocketIndex: 2, impulseSpeed: 1, pos: { x: 0, y: 0, z: 0 } },
    ]);
    expect(out1.isFoul).toBe(false);
    expect(rules.poolOpenTable).toBe(false);
    expect(rules.playerGroups).toEqual(['solids', 'stripes']);
    expect(rules.currentPlayer).toBe(0);

    // Player 1 hits Solid #2, misses pot, but ball rattles off pocket jaw ('ball_jaw') -> legal rail contact, turn passes to P2!
    const post2 = cloneBalls(post1);
    const out2 = rules.evaluateCompletedShot(post1, post2, [
      { time: 0.1, type: 'ball_ball', ballA: 0, ballB: 2, impulseSpeed: 1.5, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.35, type: 'ball_jaw', ballA: 2, cushionBankIndex: 1, impulseSpeed: 0.8, pos: { x: 0, y: 0, z: 0 } },
    ]);
    expect(out2.isFoul).toBe(false);
    expect(rules.currentPlayer).toBe(1); // Switched to Player 2!

    // Player 2 (Stripes) accidentally hits Solid #3 first -> FOUL & ball-in-hand for Player 1!
    const post3 = cloneBalls(post2);
    const out3 = rules.evaluateCompletedShot(post2, post3, [
      { time: 0.1, type: 'ball_ball', ballA: 0, ballB: 3, impulseSpeed: 1.8, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.3, type: 'ball_cushion', ballA: 3, cushionBankIndex: 0, impulseSpeed: 1.0, pos: { x: 0, y: 0, z: 0 } },
    ]);
    expect(out3.isFoul).toBe(true);
    expect(rules.currentPlayer).toBe(0);
    expect(rules.ballInHand).toBe('anywhere');

    // Atomic undo snapshot restores full pre-assignment open-table state!
    rules.restoreSnapshot(snapBefore);
    expect(rules.poolOpenTable).toBe(true);
    expect(rules.playerGroups).toEqual([null, null]);
    expect(rules.currentPlayer).toBe(0);
  });

  it('7. Multi-discipline off_table rulings respot cue/key balls and enforce fouls across Heyball, 9-Ball, Snooker & Carom', () => {
    // (A) Heyball: cue ball & object ball #3 jump off table -> foul, both safely respotted on slate (y == R); 8-ball jump -> loss!
    const hbTable = buildTableBlueprint('heyball');
    const hbRules = new CueSportRuleEngine(
      'heyball',
      'solo_match',
      getDefaultRulesForDiscipline('heyball'),
      hbTable
    );
    const hbPre = hbRules.startNewFrame(0);
    hbRules.isBreakShot = false;
    const hbPost = cloneBalls(hbPre);
    hbPost.find((b) => b.id === 0)!.phase = 'off_table';
    hbPost.find((b) => b.id === 3)!.phase = 'off_table';
    const hbOut = hbRules.evaluateCompletedShot(hbPre, hbPost, [
      { time: 0.2, type: 'ball_off_table', ballA: 0, impulseSpeed: 3, pos: { x: 2, y: -0.5, z: 0 } },
      { time: 0.3, type: 'ball_off_table', ballA: 3, impulseSpeed: 2, pos: { x: 2, y: -0.5, z: 0.2 } },
    ]);
    expect(hbOut.isFoul).toBe(true);
    expect(hbRules.ballInHand).toBe('anywhere');
    expect(hbPost.find((b) => b.id === 0)!.phase).toBe('stationary');
    expect(hbPost.find((b) => b.id === 0)!.pos.y).toBeCloseTo(hbTable.ballDiameter * 0.5, 5);
    expect(hbPost.find((b) => b.id === 3)!.phase).toBe('stationary');

    // 8-ball jumped off mid-frame -> immediate frame loss
    const hbPost8 = cloneBalls(hbPost);
    hbPost8.find((b) => b.id === 8)!.phase = 'off_table';
    const hbOut8 = hbRules.evaluateCompletedShot(hbPost, hbPost8, [
      { time: 0.2, type: 'ball_off_table', ballA: 8, impulseSpeed: 3, pos: { x: 2, y: -0.5, z: 0 } },
    ]);
    expect(hbOut8.frameOver).toBe(true);
    expect(hbOut8.frameWinnerIndex).toBe(0); // Player 1 fouled, so Player 0 wins!

    // (B) 9-Ball: 9-ball jumped off table -> foul + 9-ball respotted on foot spot!
    const nTable = buildTableBlueprint('american9');
    const nRules = new CueSportRuleEngine(
      'american9',
      'solo_match',
      getDefaultRulesForDiscipline('american9'),
      nTable
    );
    const nPre = nRules.startNewFrame(0);
    nRules.isBreakShot = false;
    const nPost = cloneBalls(nPre);
    nPost.find((b) => b.id === 9)!.phase = 'off_table';
    const nOut = nRules.evaluateCompletedShot(nPre, nPost, [
      { time: 0.1, type: 'ball_ball', ballA: 0, ballB: 1, impulseSpeed: 3, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.3, type: 'ball_off_table', ballA: 9, impulseSpeed: 2, pos: { x: 2, y: -0.5, z: 0 } },
    ]);
    expect(nOut.isFoul).toBe(true);
    expect(nPost.find((b) => b.id === 9)!.phase).toBe('stationary');

    // (C) Snooker: Blue (25, 5pts) jumped off table -> 5pt foul penalty + Blue respotted!
    const sTable = buildTableBlueprint('snooker15');
    const sRules = new CueSportRuleEngine(
      'snooker15',
      'solo_match',
      getDefaultRulesForDiscipline('snooker15'),
      sTable
    );
    const sPre = sRules.startNewFrame(0);
    const sPost = cloneBalls(sPre);
    sPost.find((b) => b.id === 25)!.phase = 'off_table';
    const sOut = sRules.evaluateCompletedShot(sPre, sPost, [
      { time: 0.2, type: 'ball_off_table', ballA: 25, impulseSpeed: 2.5, pos: { x: 2, y: -0.5, z: 0 } },
    ]);
    expect(sOut.isFoul).toBe(true);
    expect(sOut.foulPointsToOpponent).toBe(5);
    expect(sPost.find((b) => b.id === 25)!.phase).toBe('stationary');

    // (D) 3-Cushion Carom: Red ball (#2) jumped off table -> foul + all 3 balls preserved on table!
    const cTable = buildTableBlueprint('carom3');
    const cRules = new CueSportRuleEngine(
      'carom3',
      'solo_match',
      getDefaultRulesForDiscipline('carom3'),
      cTable
    );
    const cPre = cRules.startNewFrame(0);
    const cPost = cloneBalls(cPre);
    cPost.find((b) => b.id === 2)!.phase = 'off_table';
    const cOut = cRules.evaluateCompletedShot(cPre, cPost, [
      { time: 0.2, type: 'ball_off_table', ballA: 2, impulseSpeed: 3, pos: { x: 2, y: -0.5, z: 0 } },
    ]);
    expect(cOut.isFoul).toBe(true);
    expect(cPost.every((b) => b.phase === 'stationary')).toBe(true);
  });

  it('8. WPBSA Snooker locked colour nomination: nominating Yellow (22) and hitting Green (23) first is a 4-pt foul & respots Green', () => {
    const table = buildTableBlueprint('snooker15');
    const rules = new CueSportRuleEngine(
      'snooker15',
      'solo_match',
      getDefaultRulesForDiscipline('snooker15'),
      table
    );
    const pre = rules.startNewFrame(0);
    const post1 = cloneBalls(pre);
    post1.find((b) => b.id === 1)!.phase = 'potted';
    rules.evaluateCompletedShot(pre, post1, [
      { time: 0.1, type: 'ball_ball', ballA: 0, ballB: 1, impulseSpeed: 2, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.4, type: 'ball_potted', ballA: 1, pocketIndex: 2, impulseSpeed: 1.2, pos: { x: 0, y: 0, z: 0 } },
    ]);
    expect(rules.snookerOnRed).toBe(false);

    // Player explicitly nominates Yellow (22, 2 pts)
    rules.nominateSnookerColor(22);
    expect(rules.snookerNominationLocked).toBe(true);
    // Aiming toward Green (23) must NOT overwrite locked Yellow (22)!
    const cb = post1.find((b) => b.id === 0)!;
    const green = post1.find((b) => b.id === 23)!;
    const aimToGreen = Math.atan2(green.pos.z - cb.pos.z, green.pos.x - cb.pos.x);
    rules.autoDetectSnookerNomination(post1, aimToGreen);
    expect(rules.nominatedColorId).toBe(22);

    // Fluke pot Green (23, 3 pts) after hitting Green first -> 4-point WPBSA foul & Green respots!
    const post2 = cloneBalls(post1);
    post2.find((b) => b.id === 23)!.phase = 'potted';
    const outFoul = rules.evaluateCompletedShot(post1, post2, [
      { time: 0.15, type: 'ball_ball', ballA: 0, ballB: 23, impulseSpeed: 2.1, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.5, type: 'ball_potted', ballA: 23, pocketIndex: 0, impulseSpeed: 1.1, pos: { x: 0, y: 0, z: 0 } },
    ]);
    expect(outFoul.isFoul).toBe(true);
    expect(outFoul.foulPointsToOpponent).toBe(4);
    expect(rules.scores[1]).toBe(4);
    expect(post2.find((b) => b.id === 23)!.phase).toBe('stationary');
    expect(rules.currentPlayer).toBe(1);
  });

  it('9. WPBSA Two-Extreme-Edge Snooker Geometry gates Free Ball, supports replay_here/replay_opponent, and scores Free Ball as ball-on', () => {
    const table = buildTableBlueprint('snooker6');
    const rules = new CueSportRuleEngine(
      'snooker6',
      'solo_match',
      getDefaultRulesForDiscipline('snooker6'),
      table
    );
    const balls = rules.startNewFrame(0);
    // Leave only Red #1 on table so we can test open vs snookered cleanly
    for (const b of balls) {
      if (b.spec.group === 'red' && b.id !== 1) b.phase = 'potted';
    }
    const cb = balls.find((b) => b.id === 0)!;
    const red1 = balls.find((b) => b.id === 1)!;
    const black = balls.find((b) => b.id === 27)!;

    // (A) Wide open shot at Red #1 (z = 0.25 clear of Blue on (0,0)!) -> NOT snookered -> foul must NOT offer 'free_ball'
    cb.pos = { x: -0.6, y: cb.radius, z: 0.25 };
    red1.pos = { x: 0.2, y: red1.radius, z: 0.25 };
    black.pos = { x: 1.2, y: black.radius, z: -0.4 };
    expect(rules.isCueBallSnookered(balls)).toBe(false);

    const openFoulOut = rules.evaluateCompletedShot(cloneBalls(balls), balls, []);
    expect(openFoulOut.isFoul).toBe(true);
    expect(openFoulOut.isSnookeredAfterFoul).toBe(false);
    expect(openFoulOut.foulDecisions?.some((d) => d.id === 'free_ball')).toBe(false);
    expect(openFoulOut.foulDecisions?.some((d) => d.id === 'replay_here')).toBe(true);
    expect(openFoulOut.foulDecisions?.some((d) => d.id === 'replay_opponent')).toBe(true);

    // Test [5] 'replay_here': hands turn back to offending Player 0 at current resting positions
    rules.applySnookerFoulDecision('replay_here', balls);
    expect(rules.currentPlayer).toBe(0);

    // (B) Place Black directly blocking Red #1 at z = 0.25 so cue ball cannot hit BOTH extreme edges -> SNOOKERED!
    const preSnk = cloneBalls(balls);
    const postSnk = cloneBalls(balls);
    postSnk.find((b) => b.id === 27)!.pos = { x: -0.25, y: black.radius, z: 0.255 };
    expect(rules.isCueBallSnookered(postSnk)).toBe(true);

    const snkFoulOut = rules.evaluateCompletedShot(preSnk, postSnk, []);
    expect(snkFoulOut.isSnookeredAfterFoul).toBe(true);
    expect(snkFoulOut.foulDecisions?.some((d) => d.id === 'free_ball')).toBe(true);

    // Incoming Player 1 declares Free Ball ([7]), nominates Yellow (22), and pots Yellow -> +1 pt, Yellow respots, next on Colour!
    rules.applySnookerFoulDecision('free_ball', postSnk);
    expect(rules.isFreeBallActive).toBe(true);
    rules.nominateSnookerColor(22);
    expect(rules.nominatedFreeBallId).toBe(22);

    const preFree = cloneBalls(postSnk);
    postSnk.find((b) => b.id === 22)!.phase = 'potted';
    const freeOut = rules.evaluateCompletedShot(preFree, postSnk, [
      { time: 0.12, type: 'ball_ball', ballA: 0, ballB: 22, impulseSpeed: 1.9, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.48, type: 'ball_potted', ballA: 22, pocketIndex: 1, impulseSpeed: 1.0, pos: { x: 0, y: 0, z: 0 } },
    ]);
    expect(freeOut.isFoul).toBe(false);
    expect(freeOut.pointsAwarded).toBe(1);
    expect(postSnk.find((b) => b.id === 22)!.phase).toBe('stationary'); // Free ball colour respotted!
    expect(rules.snookerOnRed).toBe(false); // Advances to normal colour turn!
  });

  it('10. Snooker break tally groups multiple Reds into counted sphere, inserts white-ball turn switches, and ends frame on Final Black foul', () => {
    const table = buildTableBlueprint('snooker6');
    const rules = new CueSportRuleEngine(
      'snooker6',
      'solo_match',
      getDefaultRulesForDiscipline('snooker6'),
      table
    );
    const b0 = rules.startNewFrame(0);
    // Pot 2 Reds on one shot -> break tally shows 1 Red sphere with count === 2
    const b1 = cloneBalls(b0);
    b1.find((b) => b.id === 1)!.phase = 'potted';
    b1.find((b) => b.id === 2)!.phase = 'potted';
    rules.evaluateCompletedShot(b0, b1, [
      { time: 0.1, type: 'ball_ball', ballA: 0, ballB: 1, impulseSpeed: 2.5, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.3, type: 'ball_potted', ballA: 1, pocketIndex: 2, impulseSpeed: 1.2, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.35, type: 'ball_potted', ballA: 2, pocketIndex: 5, impulseSpeed: 1.1, pos: { x: 0, y: 0, z: 0 } },
    ]);
    expect(rules.snookerBreakTallies).toHaveLength(1);
    expect(rules.snookerBreakTallies[0].key).toBe('red');
    expect(rules.snookerBreakTallies[0].count).toBe(2);

    // Safety miss on colour -> break resets, White Ball ('turn_switch') appended to frame timeline!
    rules.nominateSnookerColor(27);
    rules.evaluateCompletedShot(b1, cloneBalls(b1), [
      { time: 0.15, type: 'ball_ball', ballA: 0, ballB: 27, impulseSpeed: 1.2, pos: { x: 0, y: 0, z: 0 } },
    ]);
    expect(rules.snookerBreakTallies).toHaveLength(0);
    expect(rules.snookerFrameTimeline.at(-1)?.kind).toBe('turn_switch');
    expect(rules.snookerFrameTimeline.at(-1)?.player).toBe(0);

    // Final Black only remaining: committing a foul ends the frame immediately (WPBSA Rule 5)
    const finalBalls = cloneBalls(b1);
    for (const b of finalBalls) {
      if (b.id !== 0 && b.id !== 27) b.phase = 'potted';
    }
    rules.isInClearancePhase = true;
    rules.snookerOnRed = false;
    rules.scores = [42, 30];
    const finalFoul = rules.evaluateCompletedShot(finalBalls, cloneBalls(finalBalls), []);
    expect(finalFoul.isFoul).toBe(true);
    expect(finalFoul.frameOver).toBe(true);
  });

  it('11. Snooker auto-nomination & remaining/clinch metrics: cutting Blue (#25) with Pink (#26) behind it ALWAYS nominates Blue, and points remaining conserves 147 -> 146 -> 139', () => {
    const table = buildTableBlueprint('snooker15');
    const rules = new CueSportRuleEngine(
      'snooker15',
      'solo_match',
      getDefaultRulesForDiscipline('snooker15'),
      table
    );
    const balls = rules.startNewFrame(0);

    // At 0:0 with 15 reds on table: remaining === 147, diff === 0, not over
    const m0 = rules.computeSnookerScoreMetrics(balls);
    expect(m0.remaining).toBe(147);
    expect(m0.diff).toBe(0);
    expect(m0.isOver).toBe(false);
    expect(m0.pointsToClinch).toBe(73);

    // Pot 1 Red (+1 pt) -> now shooting nominated colour with 14 reds left: remaining MUST be 14*8 + 34 = 146!
    const afterRed = cloneBalls(balls);
    afterRed[0].pos = { x: -0.22, y: afterRed[0].radius, z: 0.0 }; // Cue ball 22cm behind Blue (0,0), with Pink (+0.89,0) directly behind Blue!
    afterRed.find((b) => b.id === 1)!.phase = 'potted';
    rules.evaluateCompletedShot(balls, afterRed, [
      { time: 0.1, type: 'ball_ball', ballA: 0, ballB: 1, impulseSpeed: 2.0, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.25, type: 'ball_potted', ballA: 1, pocketIndex: 2, impulseSpeed: 1.2, pos: { x: 0, y: 0, z: 0 } },
    ]);

    const mAfterRed = rules.computeSnookerScoreMetrics(afterRed);
    expect(rules.scores[0]).toBe(1);
    expect(mAfterRed.remaining).toBe(146);

    // Even if nominatedColorId started on Pink (26) and player aims a 68° thin cut on Blue (25) from 22cm away
    // (where angular perp/dist = 0.22 > old 0.175 cone AND Pink sits directly behind along +X!),
    // swept-sphere collision MUST auto-nominate Blue (25), NEVER Pink (26)!
    rules.nominatedColorId = 26;
    const blue = afterRed.find((b) => b.id === 25)!;
    const thinCutOffset = afterRed[0].radius * 1.82; // 91% of 2R -> ~66° thin cut on Blue!
    const thinCutAzimuth = Math.atan2(
      blue.pos.z + thinCutOffset - afterRed[0].pos.z,
      blue.pos.x - afterRed[0].pos.x
    );
    const detected = rules.autoDetectSnookerNomination(afterRed, thinCutAzimuth);
    expect(detected).toBe(25);
    expect(rules.nominatedColorId).toBe(25);

    // Verify snookers-required calculation in clearance when only Blue(5), Pink(6), Black(7) remain (= 18 pts, minFoul = 5)
    const endBalls = cloneBalls(afterRed);
    for (const b of endBalls) {
      if (b.id !== 0 && b.id < 25) b.phase = 'potted';
    }
    rules.isInClearancePhase = true;
    rules.snookerOnRed = false;
    rules.scores = [72, 43]; // Diff = 29, Remaining = 18 -> Over by 11 pts, minFoul = 5 -> 3 snookers required!
    const mOver = rules.computeSnookerScoreMetrics(endBalls);
    expect(mOver.remaining).toBe(18);
    expect(mOver.diff).toBe(29);
    expect(mOver.isOver).toBe(true);
    expect(mOver.overPoints).toBe(11);
    expect(mOver.minFoulPoints).toBe(5);
    expect(mOver.snookersRequired).toBe(3);
  });

  it('12. UMB Three-Cushion Carom & ICP Free Pyramid international rules: Carom break must hit Red (#2) first; Pyramid fouls respot pocketed balls', () => {
    // (A) UMB 3-Cushion Carom opening break hitting Yellow (#1) first is an illegal break foul!
    const caromTable = buildTableBlueprint('carom3');
    const caromRules = new CueSportRuleEngine(
      'carom3',
      'solo_match',
      getDefaultRulesForDiscipline('carom3'),
      caromTable
    );
    const cBalls = caromRules.startNewFrame(0);
    expect(caromRules.getLegalTargetBallIds(cBalls)).toEqual([2]);

    const badBreak = caromRules.evaluateCompletedShot(cBalls, cloneBalls(cBalls), [
      { time: 0.05, type: 'ball_ball', ballA: 0, ballB: 1, impulseSpeed: 2.4, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.2, type: 'ball_cushion', ballA: 0, cushionBankIndex: 0, impulseSpeed: 2.0, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.4, type: 'ball_cushion', ballA: 0, cushionBankIndex: 1, impulseSpeed: 1.7, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.6, type: 'ball_cushion', ballA: 0, cushionBankIndex: 2, impulseSpeed: 1.4, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.8, type: 'ball_ball', ballA: 0, ballB: 2, impulseSpeed: 1.1, pos: { x: 0, y: 0, z: 0 } },
    ]);
    expect(badBreak.isFoul).toBe(true);
    expect(caromRules.scores[0]).toBe(0);
    expect(caromRules.currentPlayer).toBe(1);
    expect(caromRules.activeCueBallId).toBe(1);

    // (B) ICP Free Pyramid: balls pocketed on a foul shot (e.g. jump/miscue) are respotted onto the table
    const pyrTable = buildTableBlueprint('pyramid');
    const pyrRules = new CueSportRuleEngine(
      'pyramid',
      'solo_match',
      getDefaultRulesForDiscipline('pyramid'),
      pyrTable
    );
    const pBalls = pyrRules.startNewFrame(0);
    const pPost = cloneBalls(pBalls);
    pPost.find((b) => b.id === 3)!.phase = 'potted';
    const pFoul = pyrRules.evaluateCompletedShot(pBalls, pPost, [
      { time: 0.01, type: 'miscue', ballA: 0, impulseSpeed: 1.8, pos: { x: 0, y: 0, z: 0 } },
      { time: 0.2, type: 'ball_potted', ballA: 3, pocketIndex: 0, impulseSpeed: 1.2, pos: { x: 0, y: 0, z: 0 } },
    ]);
    expect(pFoul.isFoul).toBe(true);
    expect(pPost.find((b) => b.id === 3)!.phase).toBe('stationary');
    expect(pyrRules.scores[1]).toBe(1);
  });
});
