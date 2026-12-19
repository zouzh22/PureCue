export type DisciplineId =
  | 'heyball'
  | 'american8'
  | 'american9'
  | 'snooker15'
  | 'snooker6'
  | 'pyramid'
  | 'carom3'
  | 'carom1';

export type GameMode =
  | 'solo_match'
  | 'vs_ai'
  | 'free_sandbox'
  | 'hotseat_2p'
  | 'practice'
  | 'drill';

export type AIDifficulty = 'novice' | 'amateur' | 'semipro' | 'master';

export type PocketJawStyle = 'rounded_snooker' | 'angled_pool' | 'tight_pyramid' | 'none';

export type TipHardness = 'supersoft' | 'soft' | 'medium' | 'hard' | 'phenolic';
export type ShaftMaterial = 'ash' | 'maple' | 'carbon';
export type ButtWood = 'ebony' | 'rosewood' | 'birdseye' | 'walnut' | 'carbon_matte' | 'purpleheart' | 'tulipwood';
export type WrapStyle = 'linen' | 'leather' | 'wrapless' | 'rubber';
export type FerruleMaterial = 'brass' | 'titanium' | 'juma' | 'carbon';
export type CueInlayStyle =
  | 'classic_4pt_flame'
  | 'dragon_gold_abalone'
  | 'stealth_carbon_rings'
  | 'tulip_6pt_pearl'
  | 'french_butterfly'
  | 'royal_crown_8pt'
  | 'thunder_break_bands'
  | 'feather_jump_minimal';

export type AimAidPresetId =
  | 'off'
  | 'shooters_pro'
  | 'short_club'
  | 'standard_dual'
  | 'pro_master'
  | 'corridor_drill';
export type AimLineStyle = 'optical' | 'solid' | 'dashed' | 'dotted' | 'corridor';
export type GhostBallStyle = 'fresnel' | 'ring' | 'crystal' | 'off';
export type AimLineColorPreset = 'classic_white' | 'cyan_ice' | 'emerald_neon' | 'amber_gold';

export type ClothSpeedPreset = 'slow_humid' | 'club_standard' | 'tournament_fast' | 'heated_carom';
export type ClothColorPreset =
  | 'snooker_green'
  | 'tv_blue'
  | 'burgundy'
  | 'tournament_gray'
  | 'royal_purple';

export type HallThemeId = 'crucible_arena' | 'classic_club' | 'modern_studio';
export type QualityPresetId = 'competitive_160' | 'balanced_high' | 'ultra_cinema';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

/**
 * 2D Cushion wall segment in the XZ plane (with rounded capsule radius or line segment)
 * Used identically by both the 2000Hz physics engine and the 3D table rail mesh generator.
 */
export interface CushionSegment2D {
  id: string;
  cushionBankIndex: number; // 0..5 (or 0..3 for pocketless carom) for cushion count rules
  ax: number;
  az: number;
  bx: number;
  bz: number;
  nx: number; // unit normal pointing into playing surface
  nz: number;
  isJawFacing: boolean;
}

export interface CushionArc2D {
  id: string;
  cushionBankIndex: number;
  cx: number;
  cz: number;
  radius: number;
  startAngle: number; // radians in XZ plane (atan2(z, x))
  endAngle: number;
  isJawKnuckle: boolean;
}

export interface PocketSpec {
  id: string;
  index: number; // 0..5: TL, TM, TR, BL, BM, BR
  isMiddle: boolean;
  /** Mouth center on rail nose line */
  mouthX: number;
  mouthZ: number;
  /** Center of the pocket drop hole (beyond shelf) */
  fallCenterX: number;
  fallCenterZ: number;
  /** Radius of the pocket cup/fall hole */
  fallRadius: number;
  /** Radius of outer curved back wall of pocket basket */
  basketRadius: number;
  /** Effective mouth width (m) for UI telemetry & AI aiming target */
  mouthWidth: number;
  /** Optimal entry point for AI potting calculation */
  aimTargetX: number;
  aimTargetZ: number;
}

export interface TableBlueprint {
  id: string;
  nameZh: string;
  nameEn: string;
  /** Inner playing length along X between opposite cushion noses (meters) */
  playLength: number;
  /** Inner playing width along Z between opposite cushion noses (meters) */
  playWidth: number;
  /** Slate height above room floor (meters) */
  slateHeight: number;
  /** Ball diameter (meters) */
  ballDiameter: number;
  /** Ball mass (kg) */
  ballMass: number;
  /** Cushion nose contact height as fraction of ball diameter (typically 0.625 - 0.64) */
  cushionNoseHeightRatio: number;
  jawStyle: PocketJawStyle;
  hasPockets: boolean;
  /** Head/Baulk line X coordinate (negative X side) */
  headStringX: number;
  /** Foot spot X coordinate (positive X side) */
  footSpotX: number;
  /** Snooker D-zone radius (0 if no D-zone) */
  dZoneRadius: number;
  /** Directional nap (Snooker baize runs from Baulk -X toward Top +X) */
  hasDirectionalNap: boolean;
  /** Base corner mouth width (m) before user tightness adjustment */
  baseCornerMouth: number;
  /** Base middle mouth width (m) before user tightness adjustment */
  baseMiddleMouth: number;
  /** Generated exact physics/mesh geometry */
  segments: CushionSegment2D[];
  arcs: CushionArc2D[];
  pockets: PocketSpec[];
}

export interface BallVisualSpec {
  id: number; // 0 = Primary Cue Ball
  label: string;
  primaryColor: string;
  secondaryColor?: string;
  isStripe?: boolean;
  hasDots?: boolean; // Pro TV spotted cue ball / Carom dotted ball
  pointValue: number;
  group: 'cue' | 'solids' | 'stripes' | 'eight' | 'red' | 'color' | 'pyramid' | 'carom';
}

export type BallMotionPhase =
  | 'stationary'
  | 'sliding'
  | 'rolling'
  | 'spinning'
  | 'airborne'
  | 'falling_pocket'
  | 'potted'
  | 'off_table';

export interface BallState {
  id: number;
  radius: number;
  mass: number;
  pos: Vec3;
  vel: Vec3;
  angVel: Vec3; // rad/s in world coordinates
  orientation: Quat;
  phase: BallMotionPhase;
  pottedPocketId: number | null;
  pocketEntrySpeed?: number;
  offTableSince?: number;
  spec: BallVisualSpec;
}

export interface CueSpec {
  id: string;
  name: string;
  subtitleZh?: string;
  archetypeZh?: string;
  accentHex?: string;
  inlayStyle?: CueInlayStyle;
  massOz: number; // 9.5..25 oz
  lengthM: number; // 1.05..1.62 m
  tipDiameterMm: number; // 9.0..14.0 mm
  tipHardness: TipHardness;
  shaftMaterial: ShaftMaterial;
  /** 0.0 = zero squirt training shaft, 0.28 = Carbon LD, 0.65 = Maple, 0.92 = Classic Ash */
  shaftDeflectionFactor: number;
  buttWood: ButtWood;
  wrapStyle: WrapStyle;
  ferruleMaterial: FerruleMaterial;
  hasExtension: boolean;
  chalkLevel: number; // 0.0 .. 1.0
  chalkColor: string;
  autoChalk: boolean;
}

export interface PowerPreset {
  id: string;
  name: string;
  hotkey: string; // '1'..'7'
  cueSpeedMs: number; // Cue stick speed at impact (m/s), ~0.4 to 12.5 m/s
  description: string;
  savedTipOffsetX?: number; // -1..1 fraction of max safe offset
  savedTipOffsetY?: number; // -1..1
  savedElevationDeg?: number;
}

export interface TableConditionSpec {
  clothSpeed: ClothSpeedPreset;
  clothColor: ClothColorPreset;
  /** -0.006 (-6mm devil tight) to +0.010 (+10mm relaxed club) */
  pocketTightnessDeltaM: number;
  /** 0.85 .. 1.08 multiplier on cushion e_n */
  cushionRestitutionScale: number;
  /** Ball surface cleanliness: affects ball-ball throw friction (0.03 clean/waxed .. 0.09 dirty/chalky) */
  ballFrictionCoeff: number;
  hallTheme: HallThemeId;
}

export interface CustomRuleConfig {
  callPocket: 'none' | 'eight_only' | 'all_shots';
  breakFourBallsRail: boolean;
  eightOnBreak: 'win' | 'rerack' | 'loss_on_scratch_only';
  foulBallInHand: 'anywhere' | 'behind_head_string' | 'd_zone' | 'play_as_lies';
  threeFoulLoss: boolean;
  snookerMissRule: boolean;
  snookerFreeBall: boolean;
  pyramidAnyCueBall: boolean;
  pyramidOwnBallScores: boolean;
  caromRequiredCushions: number;
  raceTo: number;
  shotClockSeconds: number;
}

export interface TrainingAidsConfig {
  aimPreset: AimAidPresetId;
  ghostBall: boolean;
  ghostBallStyle: GhostBallStyle;
  geometricAimLine: boolean;
  aimLineStyle: AimLineStyle;
  aimLineLengthM: number; // 0.35 .. 4.0 m
  realDeflectedPath: boolean;
  cuePathLengthM: number; // 0.0 .. 3.0 m
  objectBallPath: boolean;
  objectLineLengthM: number; // 0.0 .. 3.2 m
  cushionBounces: 0 | 1 | 2;
  lineThicknessScale: number; // 0.6 .. 2.0
  lineOpacity: number; // 0.2 .. 1.0
  lineColorPreset: AimLineColorPreset;
  postShotRibbon: boolean;
  speedSpinTelemetry: boolean;
}

export interface CameraErgonomicsConfig {
  chinHeightCm: number; // 3.0 .. 22.0 cm above cue shaft
  dominantEyeOffsetMm: number; // -30 .. +30 mm lateral Vision Center offset
  stanceFovDeg: number; // 36 .. 58 deg (default 42 deg natural rectilinear)
  surveyFovDeg: number; // 48 .. 65 deg
  aimYawSensitivity: number; // 0.1 .. 3.0 (Mouse X aiming)
  aimPitchSensitivity: number; // 0.0 .. 2.0 (Mouse Y head tilt)
  lockPitchInStance: boolean;
  fineAimMultiplier: number; // default 0.18 when holding Shift
  spinAdjustSensitivity: number; // 0.2 .. 2.5 (Hold E + Mouse)
  elevationAdjustSensitivity: number; // 0.2 .. 2.5 (Hold B + Mouse)
  strokeSpeedSensitivity: number; // 0.3 .. 2.5 (Hold S + Mouse)
  strokePowerCurveGamma: number; // 0.7 .. 1.8 non-linear stroke feel curve
  freeLookSensitivity: number; // 0.2 .. 2.5 (Hold V + Mouse)
  zoomSensitivity: number; // 0.2 .. 2.5 (Hold LMB + Mouse Y or Wheel)
  invertAimY: boolean;
  invertPullDirection: boolean;
  invertLmbDolly?: boolean;
  invertElevationB?: boolean;
  strictStrokeDeviation: boolean;
  hudMinimalOpacity: number; // 0.15 .. 1.0
}

export interface StrikeInput {
  cueBallId: number;
  aimAzimuthRad: number; // horizontal direction in XZ plane: 0 = +X, PI/2 = +Z
  elevationDeg: number; // 0..78 deg
  /** Horizontal tip offset in normalized range [-1, 1] (-1 = Left English, +1 = Right English) */
  tipOffsetX: number;
  /** Vertical tip offset in normalized range [-1, 1] (+1 = Top/Follow, -1 = Bottom/Draw) */
  tipOffsetY: number;
  /** Forward cue velocity at impact (m/s) */
  cueSpeedMs: number;
  /** Optional stroke lateral straightness error in radians (when strictStrokeDeviation = true) */
  strokeAngleErrorRad?: number;
}

export type PhysicsEventType =
  | 'cue_strike'
  | 'miscue'
  | 'ball_ball'
  | 'ball_cushion'
  | 'ball_jaw'
  | 'pocket_hood_slam'
  | 'ball_slate_bounce'
  | 'ball_floor_bounce'
  | 'ball_wall_bounce'
  | 'ball_off_table'
  | 'ball_potted';

export interface PhysicsEvent {
  time: number;
  type: PhysicsEventType;
  ballA: number;
  ballB?: number;
  cushionBankIndex?: number;
  pocketIndex?: number;
  impulseSpeed: number; // m/s normal speed for sound synthesis & rule validation
  pos: Vec3;
}

export interface TrajectorySample {
  ballId: number;
  t: number;
  x: number;
  y: number;
  z: number;
  phase: BallMotionPhase;
}

export interface ReplayFrameBall {
  id: number;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  phase: BallMotionPhase;
  wx: number;
  wy: number;
  wz: number;
  speed: number;
}

export interface ReplayFrame {
  time: number;
  balls: ReplayFrameBall[];
}

export interface ShotRecord {
  shotNumber: number;
  playerName: string;
  discipline: DisciplineId;
  strike: StrikeInput;
  cueSpec: CueSpec;
  preShotBalls: BallState[];
  postShotBalls: BallState[];
  events: PhysicsEvent[];
  cueBallRibbon: TrajectorySample[];
  replayFrames: ReplayFrame[];
  duration: number;
  squirtAngleDeg: number;
  initialBallSpeedMs: number;
  initialSpinRpm: number;
  isMiscue: boolean;
  summaryText: string;
  isFoul?: boolean;
  foulReasonZh?: string | null;
  foulTimeSec?: number | null;
  foulPos?: Vec3 | null;
  foulBallId?: number | null;
  refereeAuditZh?: string;
}
