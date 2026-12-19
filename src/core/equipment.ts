import {
  AimAidPresetId,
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
    slidingFriction: 0.235,
    rollingFriction: 0.0205,
    spinDecayRadPerSec2: 15.0,
    napDriftAccel: 0.021,
    slateRestitution: 0.48,
    labelZh: '高湿慢速毛呢 (吃塞明显 / 强抓地)',
  },
  club_standard: {
    slidingFriction: 0.205,
    rollingFriction: 0.0148,
    spinDecayRadPerSec2: 11.8,
    napDriftAccel: 0.015,
    slateRestitution: 0.53,
    labelZh: '俱乐部日常台呢 (自然顺滑)',
  },
  tournament_fast: {
    slidingFriction: 0.185,
    rollingFriction: 0.0112,
    spinDecayRadPerSec2: 9.8,
    napDriftAccel: 0.0115,
    slateRestitution: 0.56,
    labelZh: '巡回赛全新高速台呢 (Strachan 6811 / Simonis 860)',
  },
  heated_carom: {
    slidingFriction: 0.145,
    rollingFriction: 0.0064,
    spinDecayRadPerSec2: 7.6,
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
    mainHex: '#136130',
    railHex: '#0f4e26',
    labelZh: '翠绿',
  },
  tv_blue: {
    mainHex: '#135480',
    railHex: '#0e4266',
    labelZh: '竞技蓝',
  },
  burgundy: {
    mainHex: '#631b25',
    railHex: '#4d141c',
    labelZh: '酒红',
  },
  tournament_gray: {
    mainHex: '#3d4754',
    railHex: '#303842',
    labelZh: '鲨鱼灰',
  },
  royal_purple: {
    mainHex: '#3c2666',
    railHex: '#2e1c4f',
    labelZh: '暗紫',
  },
};

export const CUE_PRESETS: CueSpec[] = [
  {
    id: 'heyball_maple_pro',
    name: '黑金龙纹 · 镶鲍鱼贝中式大师杆',
    subtitleZh: '北美硬枫前肢 · 乌木金丝鲍鱼贝菱形镶嵌 · 10.6mm 多层皮头',
    archetypeZh: '均衡控球',
    accentHex: '#eab308',
    inlayStyle: 'dragon_gold_abalone',
    massOz: 18.5,
    lengthM: 1.47,
    tipDiameterMm: 10.6,
    tipHardness: 'medium',
    shaftMaterial: 'maple',
    shaftDeflectionFactor: 0.58,
    buttWood: 'ebony',
    wrapStyle: 'wrapless',
    ferruleMaterial: 'titanium',
    hasExtension: false,
    chalkLevel: 1.0,
    chalkColor: '#1e6fd9',
    autoChalk: true,
  },
  {
    id: 'snooker_ash_pro',
    name: '英伦宗师 · 手工四插火焰纹白蜡通杆',
    subtitleZh: '严选笔直箭纹白蜡木 · 印度紫檀/红枫四插蝴蝶花 · 9.6mm 黄铜先角',
    archetypeZh: '古典准度',
    accentHex: '#f59e0b',
    inlayStyle: 'classic_4pt_flame',
    massOz: 17.8,
    lengthM: 1.47,
    tipDiameterMm: 9.6,
    tipHardness: 'medium',
    shaftMaterial: 'ash',
    shaftDeflectionFactor: 0.88,
    buttWood: 'rosewood',
    wrapStyle: 'wrapless',
    ferruleMaterial: 'brass',
    hasExtension: false,
    chalkLevel: 1.0,
    chalkColor: '#1f8f5f',
    autoChalk: true,
  },
  {
    id: 'carbon_ld_pool',
    name: '幻影 REVO · 3K 碳纤维超低塞偏战杆',
    subtitleZh: '航空级斜纹 3K 碳纤前肢 · 钴蓝阳极氧化双环 · 压纹小牛皮握把',
    archetypeZh: '黑科技低塞偏',
    accentHex: '#38bdf8',
    inlayStyle: 'stealth_carbon_rings',
    massOz: 19.0,
    lengthM: 1.48,
    tipDiameterMm: 12.4,
    tipHardness: 'soft',
    shaftMaterial: 'carbon',
    shaftDeflectionFactor: 0.25,
    buttWood: 'carbon_matte',
    wrapStyle: 'leather',
    ferruleMaterial: 'juma',
    hasExtension: false,
    chalkLevel: 1.0,
    chalkColor: '#1e6fd9',
    autoChalk: true,
  },
  {
    id: 'royal_tulip_nine',
    name: '皇室郁金香 · 六插珍珠母贝九球名杆',
    subtitleZh: '鸟眼枫木底木 · 巴西郁金香木六插浮雕点 · 爱尔兰亚麻缠线握把',
    archetypeZh: '细腻吃塞',
    accentHex: '#fb7185',
    inlayStyle: 'tulip_6pt_pearl',
    massOz: 18.8,
    lengthM: 1.48,
    tipDiameterMm: 12.2,
    tipHardness: 'soft',
    shaftMaterial: 'maple',
    shaftDeflectionFactor: 0.46,
    buttWood: 'tulipwood',
    wrapStyle: 'linen',
    ferruleMaterial: 'juma',
    hasExtension: false,
    chalkLevel: 1.0,
    chalkColor: '#1e6fd9',
    autoChalk: true,
  },
  {
    id: 'heavy_break_cue',
    name: '雷霆紫芯 · 21.5oz 重型电木冲球杆',
    subtitleZh: '南美紫芯硬木高刚性后把 · 一体黑电木先角皮头 · 竞技防滑胶把',
    archetypeZh: '暴力开球',
    accentHex: '#a855f7',
    inlayStyle: 'thunder_break_bands',
    massOz: 21.5,
    lengthM: 1.48,
    tipDiameterMm: 13.2,
    tipHardness: 'phenolic',
    shaftMaterial: 'carbon',
    shaftDeflectionFactor: 0.5,
    buttWood: 'purpleheart',
    wrapStyle: 'rubber',
    ferruleMaterial: 'carbon',
    hasExtension: false,
    chalkLevel: 1.0,
    chalkColor: '#1e6fd9',
    autoChalk: true,
  },
  {
    id: 'pro_jump_cue',
    name: '疾风羽量 · 9.8oz 短柄碳纤跳球杆',
    subtitleZh: '106cm 超短高弹前肢 · 快拆黄铜中轮 · 轻松越过贴身障碍球',
    archetypeZh: '凌空跳球',
    accentHex: '#34d399',
    inlayStyle: 'feather_jump_minimal',
    massOz: 9.8,
    lengthM: 1.06,
    tipDiameterMm: 13.5,
    tipHardness: 'phenolic',
    shaftMaterial: 'carbon',
    shaftDeflectionFactor: 0.38,
    buttWood: 'birdseye',
    wrapStyle: 'wrapless',
    ferruleMaterial: 'carbon',
    hasExtension: false,
    chalkLevel: 1.0,
    chalkColor: '#1e6fd9',
    autoChalk: true,
  },
  {
    id: 'carom_conical_pro',
    name: '凡尔赛蝴蝶 · 千层彩木插角开伦大师杆',
    subtitleZh: '142cm 欧式粗锥度硬枫前肢 · 法式多色斜切蝴蝶插角 · 强绕台旋转',
    archetypeZh: '三库强旋',
    accentHex: '#f97316',
    inlayStyle: 'french_butterfly',
    massOz: 18.3,
    lengthM: 1.42,
    tipDiameterMm: 11.8,
    tipHardness: 'medium',
    shaftMaterial: 'maple',
    shaftDeflectionFactor: 0.54,
    buttWood: 'walnut',
    wrapStyle: 'wrapless',
    ferruleMaterial: 'juma',
    hasExtension: false,
    chalkLevel: 1.0,
    chalkColor: '#1e6fd9',
    autoChalk: true,
  },
  {
    id: 'russian_ebony_heavy',
    name: '莫斯科皇冠 · 24oz 八插乌木俄式重杆',
    subtitleZh: '160cm 加长全实木八插皇冠花纹 · 专为 68mm 俄式重球调校',
    archetypeZh: '重球穿云',
    accentHex: '#fcd34d',
    inlayStyle: 'royal_crown_8pt',
    massOz: 24.0,
    lengthM: 1.6,
    tipDiameterMm: 12.5,
    tipHardness: 'hard',
    shaftMaterial: 'ash',
    shaftDeflectionFactor: 0.82,
    buttWood: 'ebony',
    wrapStyle: 'wrapless',
    ferruleMaterial: 'titanium',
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
    american9: 'royal_tulip_nine',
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
    case 'american8':
      return {
        callPocket: 'all_shots',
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
        raceTo: 3,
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
  stanceFovDeg: 41,
  surveyFovDeg: 50,
  aimYawSensitivity: 1.0,
  aimPitchSensitivity: 1.0,
  lockPitchInStance: false,
  fineAimMultiplier: 0.16,
  spinAdjustSensitivity: 1.0,
  elevationAdjustSensitivity: 1.0,
  strokeSpeedSensitivity: 1.0,
  strokePowerCurveGamma: 0.66,
  freeLookSensitivity: 1.0,
  zoomSensitivity: 1.0,
  invertAimY: false,
  invertPullDirection: false,
  invertLmbDolly: false,
  invertElevationB: false,
  strictStrokeDeviation: false,
  hudMinimalOpacity: 0.85,
};

export const DEFAULT_TRAINING_AIDS: TrainingAidsConfig = {
  aimPreset: 'shooters_pro',
  ghostBall: true,
  ghostBallStyle: 'fresnel',
  geometricAimLine: true,
  aimLineStyle: 'optical',
  aimLineLengthM: 2.6,
  realDeflectedPath: true,
  cuePathLengthM: 0.72,
  objectBallPath: true,
  objectLineLengthM: 1.45,
  cushionBounces: 1,
  lineThicknessScale: 1.0,
  lineOpacity: 0.88,
  lineColorPreset: 'classic_white',
  postShotRibbon: false,
  speedSpinTelemetry: true,
};

export function buildAimAidPreset(preset: AimAidPresetId, current?: TrainingAidsConfig): TrainingAidsConfig {
  const base = current ? { ...current } : { ...DEFAULT_TRAINING_AIDS };
  base.aimPreset = preset;
  switch (preset) {
    case 'shooters_pro':
      return {
        ...base,
        ghostBall: true,
        ghostBallStyle: 'fresnel',
        geometricAimLine: true,
        aimLineStyle: 'optical',
        aimLineLengthM: 2.6,
        realDeflectedPath: true,
        cuePathLengthM: 0.72,
        objectBallPath: true,
        objectLineLengthM: 1.45,
        cushionBounces: 1,
        lineOpacity: 0.88,
      };
    case 'off':
      return {
        ...base,
        ghostBall: false,
        ghostBallStyle: 'off',
        geometricAimLine: false,
        realDeflectedPath: false,
        objectBallPath: false,
        cushionBounces: 0,
      };
    case 'short_club':
      return {
        ...base,
        ghostBall: true,
        ghostBallStyle: 'ring',
        geometricAimLine: true,
        aimLineStyle: 'dashed',
        aimLineLengthM: 0.95,
        realDeflectedPath: false,
        cuePathLengthM: 0,
        objectBallPath: true,
        objectLineLengthM: 0.45,
        cushionBounces: 0,
      };
    case 'standard_dual':
      return {
        ...base,
        ghostBall: true,
        ghostBallStyle: 'ring',
        geometricAimLine: true,
        aimLineStyle: 'solid',
        aimLineLengthM: 2.5,
        realDeflectedPath: true,
        cuePathLengthM: 0.65,
        objectBallPath: true,
        objectLineLengthM: 1.25,
        cushionBounces: 1,
      };
    case 'pro_master':
      return {
        ...base,
        ghostBall: true,
        ghostBallStyle: 'crystal',
        geometricAimLine: true,
        aimLineStyle: 'solid',
        aimLineLengthM: 4.0,
        realDeflectedPath: true,
        cuePathLengthM: 2.8,
        objectBallPath: true,
        objectLineLengthM: 3.2,
        cushionBounces: 2,
      };
    case 'corridor_drill':
      return {
        ...base,
        ghostBall: true,
        ghostBallStyle: 'crystal',
        geometricAimLine: true,
        aimLineStyle: 'corridor',
        aimLineLengthM: 3.2,
        realDeflectedPath: true,
        cuePathLengthM: 1.4,
        objectBallPath: true,
        objectLineLengthM: 1.8,
        cushionBounces: 1,
      };
  }
}
