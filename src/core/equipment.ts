import {
  CameraErgonomicsConfig,
  ClothColorPreset,
  ClothSpeedPreset,
  CueSpec,
  CustomRuleConfig,
  DisciplineId,
  PowerPreset,
  TableConditionSpec,
  TipHardness,
  TrainingAidsConfig,
} from './types';

export interface TipPhysicsProfile {
  restitution: number; // e_tip (0.66 soft leather .. 0.87 phenolic)
  friction: number; // base chalked tip-ball friction
  maxSafeOffsetRatio: number; // fraction of ball radius R before miscue (0.50 .. 0.80)
  contactTimeMs: number;
  acousticBrightness: number; // 0..1 for procedural impact sound timbre
  labelZh: string;
}

export const TIP_PHYSICS: Record<TipHardness, TipPhysicsProfile> = {
  supersoft: {
    restitution: 0.68,
    friction: 0.82,
    maxSafeOffsetRatio: 0.8,
    contactTimeMs: 2.1,
    acousticBrightness: 0.22,
    labelZh: '超软皮头 (Elk Master 级 / 极强抓球)',
  },
  soft: {
    restitution: 0.72,
    friction: 0.78,
    maxSafeOffsetRatio: 0.77,
    contactTimeMs: 1.8,
    acousticBrightness: 0.38,
    labelZh: '软皮头 (Kamui S / 细腻控制)',
  },
  medium: {
    restitution: 0.76,
    friction: 0.74,
    maxSafeOffsetRatio: 0.74,
    contactTimeMs: 1.5,
    acousticBrightness: 0.56,
    labelZh: '中硬皮头 (Kamui M / 均衡通杆)',
  },
  hard: {
    restitution: 0.81,
    friction: 0.69,
    maxSafeOffsetRatio: 0.69,
    contactTimeMs: 1.2,
    acousticBrightness: 0.74,
    labelZh: '硬皮头 (Moori H / 扎实传力)',
  },
  phenolic: {
    restitution: 0.88,
    friction: 0.55,
    maxSafeOffsetRatio: 0.52,
    contactTimeMs: 0.8,
    acousticBrightness: 0.96,
    labelZh: '电木一体先角皮头 (冲球 / 跳球专用)',
  },
};

export interface ClothPhysicsProfile {
  slidingFriction: number; // mu_s (~0.16 fast worsted .. 0.24 slow humid wool)
  rollingFriction: number; // mu_r (~0.0055 heated carom .. 0.017 slow baize)
  spinDecayRadPerSec2: number; // vertical Z-spin / Y-spin friction torque rate
  napDriftAccel: number; // directional nap drift m/s^2 for Snooker baize
  slateRestitution: number; // vertical bounce restitution for jump shots (~0.50 .. 0.58)
  labelZh: string;
}

export const CLOTH_PHYSICS: Record<ClothSpeedPreset, ClothPhysicsProfile> = {
  slow_humid: {
    slidingFriction: 0.24,
    rollingFriction: 0.0265,
    spinDecayRadPerSec2: 15.5,
    napDriftAccel: 0.022,
    slateRestitution: 0.48,
    labelZh: '高湿慢速毛昵 (吃塞明显 / 强抓地)',
  },
  club_standard: {
    slidingFriction: 0.21,
    rollingFriction: 0.0205,
    spinDecayRadPerSec2: 12.2,
    napDriftAccel: 0.016,
    slateRestitution: 0.53,
    labelZh: '俱乐部日常台昵 (自然顺滑)',
  },
  tournament_fast: {
    slidingFriction: 0.185,
    rollingFriction: 0.016,
    spinDecayRadPerSec2: 10.2,
    napDriftAccel: 0.012,
    slateRestitution: 0.56,
    labelZh: '巡回赛全新高速台昵 (Strachan 6811 / Simonis 860)',
  },
  heated_carom: {
    slidingFriction: 0.15,
    rollingFriction: 0.0095,
    spinDecayRadPerSec2: 8.0,
    napDriftAccel: 0.0,
    slateRestitution: 0.58,
    labelZh: '37°C 恒温加热开伦比赛布 (超长五库延展)',
  },
};

export const CLOTH_COLORS: Record<
  ClothColorPreset,
  { mainHex: string; railHex: string; labelZh: string }
> = {
  snooker_green: {
    mainHex: '#1b6d39',
    railHex: '#175e31',
    labelZh: '经典锦标赛翠绿 (Tournament Green)',
  },
  tv_blue: {
    mainHex: '#1c5e8a',
    railHex: '#164d73',
    labelZh: '电视转播竞技蓝 (Simonis Tournament Blue)',
  },
  burgundy: {
    mainHex: '#6e1f2a',
    railHex: '#5a1822',
    labelZh: '大师赛勃艮第红 (Championship Burgundy)',
  },
  tournament_gray: {
    mainHex: '#434c56',
    railHex: '#373f47',
    labelZh: '鲨鱼灰直播配色 (Shark Grey)',
  },
  royal_purple: {
    mainHex: '#3f2a68',
    railHex: '#322054',
    labelZh: '紫荆荣耀紫 (Royal Violet)',
  },
};

export const CUE_PRESETS: CueSpec[] = [
  {
    id: 'snooker_ash_pro',
    name: '英式手工箭纹白蜡木通杆 (9.6mm 铜先角)',
    massOz: 17.8,
    lengthM: 1.47,
    tipDiameterMm: 9.6,
    tipHardness: 'medium',
    shaftMaterial: 'ash',
    shaftDeflectionFactor: 0.92,
    buttWood: 'ebony',
    wrapStyle: 'wrapless',
    ferruleMaterial: 'brass',
    hasExtension: false,
    chalkLevel: 1.0,
    chalkColor: '#1f8f5f',
    autoChalk: true,
  },
  {
    id: 'heyball_maple_pro',
    name: '中式八球职业小头枫木杆 (10.8mm 钛先角)',
    massOz: 18.6,
    lengthM: 1.47,
    tipDiameterMm: 10.8,
    tipHardness: 'medium',
    shaftMaterial: 'maple',
    shaftDeflectionFactor: 0.65,
    buttWood: 'rosewood',
    wrapStyle: 'wrapless',
    ferruleMaterial: 'titanium',
    hasExtension: false,
    chalkLevel: 1.0,
    chalkColor: '#1e6fd9',
    autoChalk: true,
  },
  {
    id: 'carbon_ld_pool',
    name: '黑科技碳纤维超低塞偏九球杆 (12.4mm LD 前肢)',
    massOz: 19.0,
    lengthM: 1.48,
    tipDiameterMm: 12.4,
    tipHardness: 'soft',
    shaftMaterial: 'carbon',
    shaftDeflectionFactor: 0.28,
    buttWood: 'carbon_matte',
    wrapStyle: 'leather',
    ferruleMaterial: 'juma',
    hasExtension: false,
    chalkLevel: 1.0,
    chalkColor: '#1e6fd9',
    autoChalk: true,
  },
  {
    id: 'heavy_break_cue',
    name: '重型电木冲球杆 (21.5oz / 13.2mm 炸球专用)',
    massOz: 21.5,
    lengthM: 1.48,
    tipDiameterMm: 13.2,
    tipHardness: 'phenolic',
    shaftMaterial: 'carbon',
    shaftDeflectionFactor: 0.5,
    buttWood: 'carbon_matte',
    wrapStyle: 'rubber',
    ferruleMaterial: 'carbon',
    hasExtension: false,
    chalkLevel: 1.0,
    chalkColor: '#1e6fd9',
    autoChalk: true,
  },
  {
    id: 'pro_jump_cue',
    name: '超轻短柄跳球杆 (9.8oz / 13.5mm 轻松合法跳球)',
    massOz: 9.8,
    lengthM: 1.06,
    tipDiameterMm: 13.5,
    tipHardness: 'phenolic',
    shaftMaterial: 'carbon',
    shaftDeflectionFactor: 0.4,
    buttWood: 'birdseye',
    wrapStyle: 'wrapless',
    ferruleMaterial: 'carbon',
    hasExtension: false,
    chalkLevel: 1.0,
    chalkColor: '#1e6fd9',
    autoChalk: true,
  },
  {
    id: 'russian_ebony_heavy',
    name: '俄式金字塔乌木重杆 (24.0oz / 12.5mm 抗重球冲击)',
    massOz: 24.0,
    lengthM: 1.6,
    tipDiameterMm: 12.5,
    tipHardness: 'hard',
    shaftMaterial: 'ash',
    shaftDeflectionFactor: 0.85,
    buttWood: 'ebony',
    wrapStyle: 'wrapless',
    ferruleMaterial: 'titanium',
    hasExtension: false,
    chalkLevel: 1.0,
    chalkColor: '#1e6fd9',
    autoChalk: true,
  },
  {
    id: 'carom_conical_pro',
    name: '三库开伦欧式硬锥度枫木杆 (11.8mm 强旋转)',
    massOz: 18.3,
    lengthM: 1.42,
    tipDiameterMm: 11.8,
    tipHardness: 'medium',
    shaftMaterial: 'maple',
    shaftDeflectionFactor: 0.58,
    buttWood: 'birdseye',
    wrapStyle: 'linen',
    ferruleMaterial: 'juma',
    hasExtension: false,
    chalkLevel: 1.0,
    chalkColor: '#1e6fd9',
    autoChalk: true,
  },
];

export const DEFAULT_POWER_PRESETS: PowerPreset[] = [
  {
    id: 'p1_touch',
    name: '1档 · 贴球轻推',
    hotkey: '1',
    cueSpeedMs: 0.65,
    description: '做斯诺克防守或袋口轻推 (0.65 m/s)',
  },
  {
    id: 'p2_slow',
    name: '2档 · 慢滚袋口',
    hotkey: '2',
    cueSpeedMs: 1.35,
    description: '精确利用袋口容错与自然走位 (1.35 m/s)',
  },
  {
    id: 'p3_control',
    name: '3档 · 中小力控制',
    hotkey: '3',
    cueSpeedMs: 2.15,
    description: '小范围围绕黑球/五分点精细叫位 (2.15 m/s)',
  },
  {
    id: 'p4_stun',
    name: '4档 · 标准中力定杆',
    hotkey: '4',
    cueSpeedMs: 3.05,
    description: '中距离定杆切线与一库走位基准速度 (3.05 m/s)',
  },
  {
    id: 'p5_draw',
    name: '5档 · 中强力缩杆/登杆',
    hotkey: '5',
    cueSpeedMs: 4.35,
    description: '远台清晰低杆拉回或两至三库绕台 (4.35 m/s)',
  },
  {
    id: 'p6_power',
    name: '6档 · 强力K球/穿透',
    hotkey: '6',
    cueSpeedMs: 6.1,
    description: '高能炸散球堆或长台极限强烈缩杆 (6.10 m/s)',
  },
  {
    id: 'p7_break',
    name: '7档 · 满弓暴力冲球',
    hotkey: '7',
    cueSpeedMs: 9.8,
    description: '八球/九球雷霆开球初速 (9.80 m/s)',
  },
];

export function getDefaultCueForDiscipline(discipline: DisciplineId): CueSpec {
  const idMap: Record<DisciplineId, string> = {
    heyball: 'heyball_maple_pro',
    american8: 'carbon_ld_pool',
    american9: 'carbon_ld_pool',
    snooker15: 'snooker_ash_pro',
    snooker6: 'snooker_ash_pro',
    pyramid: 'russian_ebony_heavy',
    carom3: 'carom_conical_pro',
    carom1: 'carom_conical_pro',
  };
  const found = CUE_PRESETS.find((c) => c.id === idMap[discipline]) ?? CUE_PRESETS[0];
  return { ...found };
}

export function getDefaultTableConditions(discipline: DisciplineId): TableConditionSpec {
  if (discipline === 'carom3' || discipline === 'carom1') {
    return {
      clothSpeed: 'heated_carom',
      clothColor: 'tv_blue',
      pocketTightnessDeltaM: 0,
      cushionRestitutionScale: 1.03,
      ballFrictionCoeff: 0.045,
      hallTheme: 'modern_studio',
    };
  }
  if (discipline === 'snooker15' || discipline === 'snooker6') {
    return {
      clothSpeed: 'tournament_fast',
      clothColor: 'snooker_green',
      pocketTightnessDeltaM: 0,
      cushionRestitutionScale: 1.0,
      ballFrictionCoeff: 0.055,
      hallTheme: 'crucible_arena',
    };
  }
  if (discipline === 'american8' || discipline === 'american9') {
    return {
      clothSpeed: 'tournament_fast',
      clothColor: 'tv_blue',
      pocketTightnessDeltaM: 0,
      cushionRestitutionScale: 1.0,
      ballFrictionCoeff: 0.055,
      hallTheme: 'classic_club',
    };
  }
  return {
    clothSpeed: 'tournament_fast',
    clothColor: 'snooker_green',
    pocketTightnessDeltaM: 0,
    cushionRestitutionScale: 1.0,
    ballFrictionCoeff: 0.055,
    hallTheme: 'classic_club',
  };
}

export function getDefaultRulesForDiscipline(discipline: DisciplineId): CustomRuleConfig {
  switch (discipline) {
    case 'heyball':
      return {
        callPocket: 'none',
        breakFourBallsRail: true,
        eightOnBreak: 'rerack',
        foulBallInHand: 'anywhere',
        threeFoulLoss: false,
        snookerMissRule: false,
        snookerFreeBall: false,
        pyramidAnyCueBall: false,
        pyramidOwnBallScores: false,
        caromRequiredCushions: 0,
        raceTo: 3,
        shotClockSeconds: 0,
      };
    case 'american8':
      return {
        callPocket: 'eight_only',
        breakFourBallsRail: true,
        eightOnBreak: 'rerack',
        foulBallInHand: 'anywhere',
        threeFoulLoss: false,
        snookerMissRule: false,
        snookerFreeBall: false,
        pyramidAnyCueBall: false,
        pyramidOwnBallScores: false,
        caromRequiredCushions: 0,
        raceTo: 3,
        shotClockSeconds: 0,
      };
    case 'american9':
      return {
        callPocket: 'none',
        breakFourBallsRail: true,
        eightOnBreak: 'win',
        foulBallInHand: 'anywhere',
        threeFoulLoss: true,
        snookerMissRule: false,
        snookerFreeBall: false,
        pyramidAnyCueBall: false,
        pyramidOwnBallScores: false,
        caromRequiredCushions: 0,
        raceTo: 5,
        shotClockSeconds: 0,
      };
    case 'snooker15':
    case 'snooker6':
      return {
        callPocket: 'none',
        breakFourBallsRail: false,
        eightOnBreak: 'rerack',
        foulBallInHand: 'd_zone',
        threeFoulLoss: false,
        snookerMissRule: true,
        snookerFreeBall: true,
        pyramidAnyCueBall: false,
        pyramidOwnBallScores: false,
        caromRequiredCushions: 0,
        raceTo: 1,
        shotClockSeconds: 0,
      };
    case 'pyramid':
      return {
        callPocket: 'none',
        breakFourBallsRail: true,
        eightOnBreak: 'win',
        foulBallInHand: 'behind_head_string',
        threeFoulLoss: false,
        snookerMissRule: false,
        snookerFreeBall: false,
        pyramidAnyCueBall: true,
        pyramidOwnBallScores: true,
        caromRequiredCushions: 0,
        raceTo: 8,
        shotClockSeconds: 0,
      };
    case 'carom3':
      return {
        callPocket: 'none',
        breakFourBallsRail: false,
        eightOnBreak: 'win',
        foulBallInHand: 'play_as_lies',
        threeFoulLoss: false,
        snookerMissRule: false,
        snookerFreeBall: false,
        pyramidAnyCueBall: false,
        pyramidOwnBallScores: false,
        caromRequiredCushions: 3,
        raceTo: 15,
        shotClockSeconds: 0,
      };
    case 'carom1':
      return {
        callPocket: 'none',
        breakFourBallsRail: false,
        eightOnBreak: 'win',
        foulBallInHand: 'play_as_lies',
        threeFoulLoss: false,
        snookerMissRule: false,
        snookerFreeBall: false,
        pyramidAnyCueBall: false,
        pyramidOwnBallScores: false,
        caromRequiredCushions: 1,
        raceTo: 20,
        shotClockSeconds: 0,
      };
  }
}

export const DEFAULT_CAMERA_ERGONOMICS: CameraErgonomicsConfig = {
  chinHeightCm: 7.8,
  dominantEyeOffsetMm: 0,
  stanceFovDeg: 42,
  surveyFovDeg: 52,
  aimYawSensitivity: 1.0,
  aimPitchSensitivity: 0.55,
  lockPitchInStance: false,
  fineAimMultiplier: 0.16,
  spinAdjustSensitivity: 1.0,
  elevationAdjustSensitivity: 1.0,
  strokeSpeedSensitivity: 1.0,
  strokePowerCurveGamma: 1.12,
  freeLookSensitivity: 1.0,
  zoomSensitivity: 1.0,
  invertAimY: false,
  invertPullDirection: false,
  strictStrokeDeviation: false,
  hudMinimalOpacity: 0.85,
};

export const DEFAULT_TRAINING_AIDS: TrainingAidsConfig = {
  ghostBall: false,
  geometricAimLine: false,
  realDeflectedPath: false,
  objectBallPath: false,
  postShotRibbon: true,
  speedSpinTelemetry: true,
};
