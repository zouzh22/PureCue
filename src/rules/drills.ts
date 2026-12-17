import { buildTableBlueprint, createBallSpecsForDiscipline } from '../core/tables';
import { BallState, DisciplineId } from '../core/types';
import { getSnookerColorSpots, makeBallFromSpec } from './rackBuilder';

export interface TrainingDrill {
  id: string;
  titleZh: string;
  discipline: DisciplineId;
  difficultyStars: 1 | 2 | 3 | 4 | 5;
  descriptionZh: string;
  coachingTipZh: string;
  recommendedAimRad: number;
  buildBalls: () => BallState[];
}

export const PRO_DRILLS: TrainingDrill[] = [
  {
    id: 'snooker_lineup',
    titleZh: '斯诺克经典蛇彩清台 (Line-Up Drill)',
    discipline: 'snooker15',
    difficultyStars: 3,
    descriptionZh: '红球沿中轴纵向排开，训练围绕蓝/粉/黑球的小范围精细母球K位与连续破百节奏。',
    coachingTipZh: '保持 2-3 档中小力推杆/小低杆，始终让母球保留 15°~25° 自然向上或向下走位夹角。',
    recommendedAimRad: 0.15,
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
      // 8 Reds lined cleanly between Blue & Pink and Pink & Black
      const xs = [0.22, 0.36, 0.5, 0.64, 1.03, 1.16, 1.29];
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
    descriptionZh: '母球贴近开球区 D 区，挑战 3 米超远距离直球与薄球打进底袋红球并叫位黑球。',
    coachingTipZh: '按住 Shift 进入 0.14x 精密微调，按 Z 开启主视眼专注聚焦，体会白蜡木球杆纯正中心点出杆。',
    recommendedAimRad: -0.18,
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
    descriptionZh: '针对中式台球 85mm 弧形紧袋口，专项攻克长台贴库球与打进后借库叫黑八路线。',
    coachingTipZh: '中式弧形袋角对过快球速极易“晃袋吐球”，建议用 2-3 档柔和球速配合微顺塞切入。',
    recommendedAimRad: -0.26,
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
    descriptionZh: '打进底袋 1 号球后，利用中高杆右顺塞驱动母球吃三库大范围绕台，精准叫到另一端 2 号球。',
    coachingTipZh: '右上方打点 (X: +0.55, Y: +0.45) + 5 档中强力；可在“辅助面板”同时打开几何线与塞偏弧线观察低塞偏前肢优势。',
    recommendedAimRad: -0.42,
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
    descriptionZh: '薄切第一颗红球后，利用顺塞沿长-短-长三库钻石刻度精准制导双碰黄球得分。',
    coachingTipZh: '薄切红球右侧 1/3 厚度 + 右顺塞 (X: +0.65, Y: +0.20) + 5 档力度，观察恒温加热台布的五库延展能力。',
    recommendedAimRad: -0.22,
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
    descriptionZh: '面对仅 73mm 宽的魔鬼窄袋（68mm 重球仅余 5mm 缝隙），利用母球切击中台白球借分离角“自落底袋”得分！',
    coachingTipZh: '利用中高杆自然 30° 和平手势法则 (Peace-Sign Rule)，以 4 档扎实球速撞击目标球使母球自身滑入右上底袋。',
    recommendedAimRad: -0.14,
    buildBalls: () => {
      const table = buildTableBlueprint('pyramid');
      const specs = createBallSpecsForDiscipline('pyramid');
      const byId = new Map(specs.map((s) => [s.id, s]));
      return [
        makeBallFromSpec(byId.get(0)!, 0.12, 0.15, table),
        makeBallFromSpec(byId.get(1)!, 0.92, -0.22, table),
        makeBallFromSpec(byId.get(2)!, 0.92, 0.22, table),
      ];
    },
  },
];
