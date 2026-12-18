import { buildTableBlueprint, createBallSpecsForDiscipline } from '../core/tables';
import { BallState, DisciplineId } from '../core/types';
import { getSnookerColorSpots, makeBallFromSpec } from './rackBuilder';

export interface DrillGoalSpec {
  type: 'clear_table' | 'snooker_break' | 'carom_points' | 'pyramid_points';
  targetValue?: number;
}

export interface TrainingDrill {
  id: string;
  titleZh: string;
  discipline: DisciplineId;
  difficultyStars: 1 | 2 | 3 | 4 | 5;
  descriptionZh: string;
  coachingTipZh: string;
  recommendedAimRad: number;
  goal: DrillGoalSpec;
  buildBalls: () => BallState[];
}

export const PRO_DRILLS: TrainingDrill[] = [
  {
    id: 'snooker_lineup',
    titleZh: '斯诺克经典蛇彩清台 (Line-Up Drill)',
    discipline: 'snooker15',
    difficultyStars: 3,
    descriptionZh: '10 颗红球沿中轴纵向排开（满分 107 分），训练围绕蓝/粉/黑球的小范围精细母球K位与连续破百节奏。',
    coachingTipZh: '保持 2-3 档中小力推杆/小低杆，遵循红球→指定彩球交替规则，始终保留 15°~25° 自然走位夹角冲击单杆破百。',
    recommendedAimRad: -0.755,
    goal: { type: 'snooker_break', targetValue: 100 },
    buildBalls: () => {
      const table = buildTableBlueprint('snooker15');
      const specs = createBallSpecsForDiscipline('snooker15');
      const byId = new Map(specs.map((s) => [s.id, s]));
      const spots = getSnookerColorSpots(table);
      const balls: BallState[] = [
        makeBallFromSpec(byId.get(0)!, 0.72, 0.28, table),
      ];
      for (const cid of [22, 23, 24, 25, 26, 27]) {
        balls.push(makeBallFromSpec(byId.get(cid)!, spots[cid].x, spots[cid].z, table));
      }
      // 10 Reds lined cleanly between Blue (0.00) & Pink (0.892) and Pink (0.892) & Black (1.461) -> 107 max points!
      const xs = [0.16, 0.28, 0.40, 0.52, 0.64, 0.76, 1.01, 1.12, 1.23, 1.34];
      xs.forEach((x, idx) => {
        balls.push(makeBallFromSpec(byId.get(idx + 1)!, x, 0, table));
      });
      return balls;
    },
  },
  {
    id: 'snooker_crucible_longpot',
    titleZh: '克鲁斯堡远台底袋长台特训 (12尺超远台)',
    discipline: 'snooker15',
    difficultyStars: 4,
    descriptionZh: '母球贴近开球区 D 区，挑战 3 米超远距离直球与薄球打进底袋红球并连续叫位黑球清台。',
    coachingTipZh: '按住 Shift 进入 0.14x 精密微调，按 Z 开启主视眼专注聚焦，红球与黑球交替击打直至清完最后一颗黑球。',
    recommendedAimRad: -0.32,
    goal: { type: 'clear_table' },
    buildBalls: () => {
      const table = buildTableBlueprint('snooker15');
      const specs = createBallSpecsForDiscipline('snooker15');
      const byId = new Map(specs.map((s) => [s.id, s]));
      const spots = getSnookerColorSpots(table);
      return [
        makeBallFromSpec(byId.get(0)!, table.headStringX - 0.1, 0.22, table),
        makeBallFromSpec(byId.get(1)!, 0.92, -0.44, table),
        makeBallFromSpec(byId.get(2)!, 0.85, 0.48, table),
        makeBallFromSpec(byId.get(27)!, spots[27].x, spots[27].z, table),
      ];
    },
  },
  {
    id: 'heyball_tight_rail_cut',
    titleZh: '中式八球贴库球紧袋口吃塞攻防',
    discipline: 'heyball',
    difficultyStars: 4,
    descriptionZh: '针对中式台球 85mm 弧形紧袋口，专项攻克 3 颗贴库目标球并走位收官黑八。',
    coachingTipZh: '中式弧形袋角对过快球速极易“晃袋吐球”，须先清完 1-3 号球再打进 8 号球收官。',
    recommendedAimRad: -0.745,
    goal: { type: 'clear_table' },
    buildBalls: () => {
      const table = buildTableBlueprint('heyball');
      const specs = createBallSpecsForDiscipline('heyball');
      const byId = new Map(specs.map((s) => [s.id, s]));
      return [
        makeBallFromSpec(byId.get(0)!, -0.35, 0.18, table),
        makeBallFromSpec(byId.get(1)!, 0.48, -0.585, table),
        makeBallFromSpec(byId.get(2)!, 0.52, 0.585, table),
        makeBallFromSpec(byId.get(3)!, -0.42, -0.585, table),
        makeBallFromSpec(byId.get(8)!, 0.62, 0.02, table),
      ];
    },
  },
  {
    id: 'nineball_3rail_position',
    titleZh: '美式九球顺塞三库绕台母球走位',
    discipline: 'american9',
    difficultyStars: 3,
    descriptionZh: '严格按最小号球顺序：打进底袋 1 号球后驱动母球顺塞三库绕台叫位 2 号球，最后打进 9 号球清台。',
    coachingTipZh: '右上方打点 (X: +0.55, Y: +0.45) + 5 档中强力；须按 1 → 2 → 9 号球顺序依次清台。',
    recommendedAimRad: -0.738,
    goal: { type: 'clear_table' },
    buildBalls: () => {
      const table = buildTableBlueprint('american9');
      const specs = createBallSpecsForDiscipline('american9');
      const byId = new Map(specs.map((s) => [s.id, s]));
      return [
        makeBallFromSpec(byId.get(0)!, 0.25, 0.18, table),
        makeBallFromSpec(byId.get(1)!, 0.88, -0.38, table),
        makeBallFromSpec(byId.get(2)!, -0.78, 0.26, table),
        makeBallFromSpec(byId.get(9)!, 0.64, 0.0, table),
      ];
    },
  },
  {
    id: 'carom_diamond_classic',
    titleZh: '三库开伦钻石颗星系统经典五零路线',
    discipline: 'carom3',
    difficultyStars: 4,
    descriptionZh: '薄切第一颗红球后，利用顺塞沿长-短-长三库钻石刻度精准制导双碰黄球，累计完成 3 分三库开伦通关。',
    coachingTipZh: '薄切红球右侧 1/3 厚度 + 右顺塞 (X: +0.65, Y: +0.20) + 5 档力度，在碰第二颗球前至少吃满 3 库。',
    recommendedAimRad: -0.356,
    goal: { type: 'carom_points', targetValue: 3 },
    buildBalls: () => {
      const table = buildTableBlueprint('carom3');
      const specs = createBallSpecsForDiscipline('carom3');
      const byId = new Map(specs.map((s) => [s.id, s]));
      return [
        makeBallFromSpec(byId.get(0)!, -0.71, 0.24, table),
        makeBallFromSpec(byId.get(2)!, 0.42, -0.22, table),
        makeBallFromSpec(byId.get(1)!, -0.82, -0.38, table),
      ];
    },
  },
  {
    id: 'pyramid_svoyak_mastery',
    titleZh: '俄式金字塔“自落球 (Свояк)”黄金切角特训',
    discipline: 'pyramid',
    difficultyStars: 5,
    descriptionZh: '面对 73mm 俄式魔鬼窄袋（68mm 重球仅余 5mm 间隙），通过母球借角“自落底袋”或紧袋进白球，累计得 3 分通关！',
    coachingTipZh: '利用中高杆自然分离角撞击目标球使本杆母球滑入底袋；按 Tab 或 F 俯视点选可任意切换下一杆母球。',
    recommendedAimRad: 0.045,
    goal: { type: 'pyramid_points', targetValue: 3 },
    buildBalls: () => {
      const table = buildTableBlueprint('pyramid');
      const specs = createBallSpecsForDiscipline('pyramid');
      const byId = new Map(specs.map((s) => [s.id, s]));
      return [
        makeBallFromSpec(byId.get(0)!, 0.12, 0.15, table),
        makeBallFromSpec(byId.get(1)!, 0.92, -0.22, table),
        makeBallFromSpec(byId.get(2)!, 0.92, 0.22, table),
        makeBallFromSpec(byId.get(3)!, 0.86, 0.0, table),
        makeBallFromSpec(byId.get(4)!, -0.45, -0.26, table),
      ];
    },
  },
];
